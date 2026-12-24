/**
 * sqlClient.ts — minimal HTTP client for OptimusDB's `sqldml` command.
 *
 *   POST {OPTIMUSDB_URL}/{OPTIMUSDB_CONTEXT}/command
 *   { "method": { "cmd": "sqldml", "argcnt": 1 }, "sqldml": "<one SQL statement>" }
 *
 * Response contract — the `sqldml` command is served by SQLDMLWithPeerFallback()
 * (optimusdb app/service.go), which wraps SqlDML() (app/app.go):
 *
 *   SELECT  → { "status": 200, "data": { "records": [ {col: value, …}, … ] } }
 *   other   → { "status": 200, "data": { "status": "success", "message": "…" } }
 *             (the affected-row count from SQLite is NOT returned)
 *   failure → { "status": 200, "data": "ERROR! #120 Failed to execute SQL statement: …" }
 *             (still HTTP 200 — the error is in the payload)
 *   Older builds returned the bare row array / "affected rows: N" string; both
 *   shapes are accepted.
 *
 * ⚠ PEER FALLBACK: when a SELECT returns 0 rows locally, OptimusDB re-runs it on
 *   every peer's SQLite and merges their rows. For an application store that is
 *   wrong — "is the queue empty?", duplicate checks or user look-ups could pick
 *   up rows from OTHER nodes. Every SELECT is therefore wrapped so it always
 *   yields ≥ 1 row locally (a sentinel LEFT JOIN, see guardSelect) and the
 *   sentinel is stripped here. Peer fallback never triggers.
 *
 * ROW COUNTS: because writes return no count, UPDATE/DELETE statements carry a
 *   matching `SELECT COUNT(*)` (built by the translator) that runs immediately
 *   before the write, inside the same serialised section. With one app instance
 *   per table prefix this is exact, which is what the queue claim relies on.
 *
 * OptimusDB classifies a statement as a query only when it starts with SELECT,
 * so reads must start with SELECT and everything else is sent as a write.
 */

import { runLocalSql } from "../desktop/localSql";
import type { OptimusDbSqlConfig } from "./config";

export class OptimusDbError extends Error {
    constructor(message: string, public readonly statement?: string) {
        super(message);
        this.name = "OptimusDbError";
    }
}

const AFFECTED_RE = /affected rows:\s*(\d+)/i;
const ROW_MARK = "__oi_row";
const ROW_NUM = "__oi_n";

/**
 * Wraps a SELECT so it always returns at least one row on the local node
 * (defeats OptimusDB's empty-result peer fallback) while preserving the inner
 * query's rows and order:
 *
 *   SELECT r.* FROM (SELECT 1 AS __s) s
 *   LEFT JOIN (SELECT 1 AS __oi_row, ROW_NUMBER() OVER () AS __oi_n, q.* FROM (<sql>) q) r ON 1
 *   ORDER BY r.__oi_n
 *
 * An empty inner result yields one row whose __oi_row is NULL → dropped client-side.
 */
export function guardSelect(sql: string): string {
    const inner = sql.trim().replace(/;\s*$/, "");
    return (
        `SELECT r.* FROM (SELECT 1 AS __s) s LEFT JOIN ` +
        `(SELECT 1 AS ${ROW_MARK}, ROW_NUMBER() OVER () AS ${ROW_NUM}, q.* FROM (${inner}) q) r ON 1 ` +
        `ORDER BY r.${ROW_NUM}`
    );
}

function unguardRows(rows: Record<string, unknown>[]): Record<string, unknown>[] {
    const out: Record<string, unknown>[] = [];
    for (const r of rows) {
        if (r[ROW_MARK] === null || r[ROW_MARK] === undefined) continue;
        const { [ROW_MARK]: _m, [ROW_NUM]: _n, ...rest } = r;
        out.push(rest);
    }
    return out;
}

function extractRows(data: unknown, sql: string): Record<string, unknown>[] {
    if (data === null || data === undefined) return [];
    if (Array.isArray(data)) return data as Record<string, unknown>[];
    if (typeof data === "object" && data && Array.isArray((data as any).records)) {
        return (data as any).records as Record<string, unknown>[];
    }
    if (typeof data === "object" && data && (data as any).records === null) return [];
    throw new OptimusDbError(`Unexpected SELECT response: ${JSON.stringify(data).slice(0, 300)}`, sql);
}

export class OptimusDbSqlClient {
    private writeChain: Promise<unknown> = Promise.resolve();

    constructor(private readonly cfg: OptimusDbSqlConfig) {}

    get endpoint(): string {
        return `${this.cfg.url}/${this.cfg.context}/command`;
    }

    /** Runs a SELECT and returns rows as objects (empty array when no rows). Local node only. */
    async select(sql: string): Promise<Record<string, unknown>[]> {
        const data = await this.post(guardSelect(sql), /*retrySafe*/ true);
        return unguardRows(extractRows(data, sql));
    }

    /**
     * Runs a non-SELECT statement (serialised) and returns the affected row count.
     * `countSql` (a SELECT COUNT(*) AS n with the statement's WHERE) runs first in
     * the same serialised section; `fallbackCount` is used when there is none
     * (e.g. 1 for a single-row INSERT, 0 for DDL).
     */
    exec(sql: string, countSql?: string | null, fallbackCount = 0): Promise<number> {
        const run = async () => {
            let counted: number | null = null;
            if (countSql) {
                const rows = await this.select(countSql);
                counted = Number(rows[0]?.n ?? 0);
            }
            const data = await this.post(sql, /*retrySafe*/ false);
            if (typeof data === "string") {
                const m = AFFECTED_RE.exec(data);
                if (m) return Number(m[1]); // older OptimusDB builds report it
            }
            return counted ?? fallbackCount;
        };
        const next = this.writeChain.then(run, run);
        // Keep the chain alive even if this write fails.
        this.writeChain = next.catch(() => undefined);
        return next;
    }

    /** Liveness: OptimusDB has no /health route, so run a trivial SELECT. */
    async ping(): Promise<{ ok: boolean; error?: string; ms: number }> {
        const t0 = Date.now();
        try {
            const rows = await this.select("SELECT 1 AS ok");
            return { ok: Number(rows[0]?.ok) === 1, ms: Date.now() - t0 };
        } catch (e: any) {
            return { ok: false, error: e?.message ?? String(e), ms: Date.now() - t0 };
        }
    }

    private async post(sql: string, retrySafe: boolean): Promise<unknown> {
        if (this.cfg.logSql) console.log(`[OptimusDB SQL] ${sql.length > 600 ? sql.slice(0, 600) + "…" : sql}`);
        if (this.cfg.url.startsWith("local:")) {        // desktop app: one SQLite file
            try {
                return runLocalSql(this.cfg.url, sql);
            } catch (e: any) {
                throw new OptimusDbError(`${e?.message ?? e}  ⟵  ${sql.slice(0, 300)}`, sql);
            }
        }
        const headers: Record<string, string> = { "Content-Type": "application/json" };
        if (this.cfg.token) headers.Authorization = `Bearer ${this.cfg.token}`;
        const body = JSON.stringify({ method: { cmd: "sqldml", argcnt: 1 }, sqldml: sql });

        const maxAttempts = retrySafe ? 3 : 2;
        let lastErr: unknown;
        for (let attempt = 1; attempt <= maxAttempts; attempt++) {
            let res: Response;
            try {
                res = await fetch(this.endpoint, {
                    method: "POST",
                    headers,
                    body,
                    signal: AbortSignal.timeout(this.cfg.timeoutMs),
                });
            } catch (e: any) {
                lastErr = e;
                // Writes are only retried when the request provably never reached the
                // server (connection refused / DNS) — never after a timeout.
                const code = e?.cause?.code;
                const neverSent = code === "ECONNREFUSED" || code === "ENOTFOUND" || code === "EAI_AGAIN";
                if (attempt < maxAttempts && (retrySafe || neverSent)) {
                    await new Promise(r => setTimeout(r, 300 * attempt));
                    continue;
                }
                throw new OptimusDbError(
                    `OptimusDB unreachable at ${this.endpoint}: ${e?.cause?.code ?? e?.message ?? e}`,
                    sql
                );
            }

            const text = await res.text();
            if (!res.ok) {
                if (retrySafe && res.status >= 500 && attempt < maxAttempts) {
                    await new Promise(r => setTimeout(r, 300 * attempt));
                    continue;
                }
                throw new OptimusDbError(`OptimusDB HTTP ${res.status}: ${text.slice(0, 300)}`, sql);
            }

            let json: any;
            try {
                json = JSON.parse(text);
            } catch {
                throw new OptimusDbError(`OptimusDB returned non-JSON: ${text.slice(0, 300)}`, sql);
            }
            const data = json?.data;
            if (typeof data === "string" && /^ERROR!?/i.test(data.trim())) {
                throw new OptimusDbError(`${data.trim()}  ⟵  ${sql.slice(0, 300)}`, sql);
            }
            if (json?.error) {
                throw new OptimusDbError(`OptimusDB error: ${json.error}`, sql);
            }
            return data;
        }
        throw new OptimusDbError(`OptimusDB request failed: ${String(lastErr)}`, sql);
    }
}
