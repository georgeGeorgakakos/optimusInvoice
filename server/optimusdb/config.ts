/**
 * config.ts — database-backend selection for OptimusInvoice.
 *
 *   DB_BACKEND=mysql       (default) Drizzle → mysql2 → MySQL 8 (DATABASE_URL)
 *   DB_BACKEND=optimusdb   Drizzle → mysql-proxy → OptimusDB `sqldml` (node-local SQLite)
 *
 * OptimusDB settings (only read when DB_BACKEND=optimusdb):
 *   OPTIMUSDB_URL           http://optimusdb:8089   OptimusDB HTTP API (no trailing slash)
 *                           local:/path/file.db     One SQLite file, no node (desktop app)
 *   OPTIMUSDB_SHARE_URL     (empty)                 Node only for sharing between locations. Empty: OPTIMUSDB_URL.
 *                                                   The desktop app keeps its own file and shares through this one
 *   OPTIMUSDB_CONTEXT       swarmkb                 HTTP context path (-swarmkb flag)
 *   OPTIMUSDB_TOKEN         (empty)                 Optional bearer token (sent if set)
 *   OPTIMUSDB_TABLE_PREFIX  oi_                     Prefix for OptimusInvoice tables
 *   OPTIMUSDB_TIMEOUT_MS    30000                   Per-request timeout
 *   OPTIMUSDB_LOG_SQL       0                       1 = log every translated statement
 */

export type DbBackend = "mysql" | "optimusdb";

export function getDbBackend(): DbBackend {
    const raw = (process.env.DB_BACKEND || "mysql").trim().toLowerCase();
    if (raw === "optimusdb" || raw === "optimus") return "optimusdb";
    if (raw !== "mysql") {
        console.warn(`[Database] Unknown DB_BACKEND="${process.env.DB_BACKEND}" — falling back to mysql`);
    }
    return "mysql";
}

export function isOptimusDbBackend(): boolean {
    return getDbBackend() === "optimusdb";
}

/** The node that shares between locations. Null when there is only the desktop app's own file. */
export function shareUrl(): string | null {
    const own = getOptimusDbSqlConfig().url, url = (process.env.OPTIMUSDB_SHARE_URL || own).trim().replace(/\/+$/, "");
    return url.startsWith("local:") ? null : url;
}

export interface OptimusDbSqlConfig {
    url: string;
    context: string;
    token?: string;
    tablePrefix: string;
    timeoutMs: number;
    logSql: boolean;
}

export function getOptimusDbSqlConfig(): OptimusDbSqlConfig {
    const prefix = process.env.OPTIMUSDB_TABLE_PREFIX ?? "oi_";
    if (!/^[A-Za-z0-9_]*$/.test(prefix)) {
        throw new Error(`OPTIMUSDB_TABLE_PREFIX must match [A-Za-z0-9_]* (got "${prefix}")`);
    }
    const context = (process.env.OPTIMUSDB_CONTEXT || "swarmkb").replace(/^\/+|\/+$/g, "");
    return {
        url: (process.env.OPTIMUSDB_URL || "http://optimusdb:8089").replace(/\/+$/, ""),
        context,
        token: process.env.OPTIMUSDB_TOKEN || undefined,
        tablePrefix: prefix,
        timeoutMs: Math.max(1000, parseInt(process.env.OPTIMUSDB_TIMEOUT_MS || "30000", 10)),
        logSql: process.env.OPTIMUSDB_LOG_SQL === "1",
    };
}
