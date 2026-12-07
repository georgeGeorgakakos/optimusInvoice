/**
 * mockOptimusDbServer.ts — test double for OptimusDB's `sqldml` HTTP command.
 *
 * Reproduces the behaviour of optimusdb's `sqldml` command — SQLDMLWithPeerFallback
 * (app/service.go) over SqlDML (app/app.go), served by commandHandler /
 * writeServiceResult (api/http.go) — closely enough to test the adapter against
 * a real SQLite engine (node:sqlite):
 *
 *   • POST /{context}/command with { method:{cmd:"sqldml"}, sqldml }
 *   • statements starting with SELECT → sanitizeSQLQuery() rewrite (ported
 *     verbatim — it blindly quotes some capitalised words) → { records: [...] }
 *   • a SELECT with 0 local rows is re-run on "peers" and their rows are merged
 *     (simulated with a second SQLite database: `peerDb`)
 *   • anything else → Exec → { status: "success", message: "…" } (no row count)
 *   • any SQLite error → HTTP 200 with data "ERROR! #120 Failed to execute SQL statement: …"
 *
 * Used by optimusdb.integration.test.ts and the vitest.optimusdb.config.ts
 * global setup. Not imported by production code.
 */

import http from "node:http";
import type { AddressInfo } from "node:net";
import { createRequire } from "node:module";
// node:sqlite (Node ≥ 22.5) is loaded via require so Vite/Vitest's resolver
// doesn't try to bundle the "sqlite" builtin it doesn't know about.
type DatabaseSync = import("node:sqlite").DatabaseSync;
const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");

/** Port of optimusdb app/app.go sanitizeSQLQuery (case-sensitive string replaces). */
export function sanitizeSQLQuery(query: string): string {
    const reserved = ["Alias", "Component", "Status", "Type", "Name", "Group", "Order", "Index", "Key", "Value", "Table", "Column"];
    let result = query;
    for (const word of reserved) {
        result = result.split(` ${word},`).join(` "${word}",`);
        result = result.split(` ${word} `).join(` "${word}" `);
        result = result.split(` ${word})`).join(` "${word}")`);
        if (result.trim().toUpperCase().startsWith(`SELECT ${word.toUpperCase()}`)) {
            result = result.replace(`SELECT ${word}`, `SELECT "${word}"`).replace(`select ${word}`, `select "${word}"`);
        }
    }
    return result;
}

export interface MockOptimusDb {
    url: string;
    context: string;
    db: DatabaseSync;
    /** Simulated remote peer. Rows it returns are merged into empty local SELECTs. */
    peerDb: DatabaseSync;
    /** How many SELECTs fell back to the peer (should stay 0 with the adapter's guard). */
    peerFallbacks: number;
    statements: string[];
    close(): Promise<void>;
}

export async function startMockOptimusDb(opts: { context?: string; port?: number } = {}): Promise<MockOptimusDb> {
    const context = opts.context ?? "swarmkb";
    const db = new DatabaseSync(":memory:");
    // Mimic OptimusDB's own pre-existing tables to prove the table prefix avoids collisions.
    db.exec("CREATE TABLE products (id INTEGER, name TEXT, category TEXT, price REAL, stock INTEGER)");
    db.exec("CREATE TABLE datacatalog (_id TEXT, name TEXT)");
    const statements: string[] = [];
    // A "peer" node that also runs OptimusInvoice with the same table prefix —
    // the worst case for OptimusDB's empty-result peer fallback.
    const peerDb = new DatabaseSync(":memory:");
    let peerFallbacks = 0;

    const server = http.createServer((req, res) => {
        if (req.method !== "POST" || req.url !== `/${context}/command`) {
            res.writeHead(404).end();
            return;
        }
        let body = "";
        req.on("data", c => (body += c));
        req.on("end", () => {
            let payload: any;
            try {
                payload = JSON.parse(body);
            } catch {
                res.writeHead(400, { "Content-Type": "application/json" }).end(JSON.stringify({ error: "Invalid JSON payload" }));
                return;
            }
            const send = (data: unknown) =>
                res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ status: 200, data }));
            if (payload?.method?.cmd !== "sqldml") {
                send("ERROR! unsupported command in mock");
                return;
            }
            let stmt: string = String(payload.sqldml ?? "");
            statements.push(stmt);
            try {
                if (stmt.trim().toUpperCase().startsWith("SELECT")) {
                    stmt = sanitizeSQLQuery(stmt);
                    let rows = db.prepare(stmt).all() as Record<string, unknown>[];
                    if (rows.length === 0) {
                        // SQLDMLWithPeerFallback: "No local results — querying remote SQLite peers"
                        try {
                            const peerRows = peerDb.prepare(stmt).all() as Record<string, unknown>[];
                            if (peerRows.length) {
                                peerFallbacks++;
                                handle.peerFallbacks = peerFallbacks;
                                rows = peerRows;
                            }
                        } catch {
                            /* peer lacks the table → ignored, like the Go code */
                        }
                    }
                    send({ records: rows.map(r => ({ ...r })) });
                } else {
                    db.prepare(stmt).run();
                    send({ status: "success", message: "SQL statement executed successfully" });
                }
            } catch (e: any) {
                send(`ERROR! #120 Failed to execute SQL statement: ${e?.message ?? e}`);
            }
        });
    });

    await new Promise<void>(resolve => server.listen(opts.port ?? 0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    const handle: MockOptimusDb = {
        url: `http://127.0.0.1:${port}`,
        context,
        db,
        peerDb,
        peerFallbacks,
        statements,
        close: () => new Promise<void>(r => server.close(() => r())),
    };
    return handle;
}
