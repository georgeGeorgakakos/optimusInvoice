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
 * It also has the document commands `crudput` and `crudget` and GET agent/status.
 * linkNodes(a, b) connects two mock nodes: documents are copied between them, SQL
 * rows are not. A cut link is brought up to date when it is linked again. Like
 * OrbitDB, a later document with the same `_id` replaces the earlier one.
 *
 * Used by optimusdb.integration.test.ts, sharedInvoices.test.ts and the vitest.optimusdb.config.ts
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
    peerId: string;
    /** Store name → `_id` → document. */
    docs: Map<string, Map<string, Record<string, unknown>>>;
    links: Set<MockOptimusDb>;
    close(): Promise<void>;
}

function storeDoc(node: MockOptimusDb, store: string, doc: Record<string, unknown>) {
    if (!node.docs.has(store)) node.docs.set(store, new Map());
    const docs = node.docs.get(store)!;
    const old = docs.get(String(doc._id));
    if (old && Number(old._clock) >= Number(doc._clock)) return;
    docs.set(String(doc._id), doc);
    for (const peer of Array.from(node.links)) storeDoc(peer, store, doc);
}

export function linkNodes(a: MockOptimusDb, b: MockOptimusDb) {
    a.links.add(b);
    b.links.add(a);
    for (const [from, to] of [[a, b], [b, a]]) {
        for (const [store, docs] of Array.from(from.docs)) {
            for (const doc of Array.from(docs.values())) storeDoc(to, store, doc);
        }
    }
}

export function unlinkNodes(a: MockOptimusDb, b: MockOptimusDb) {
    a.links.delete(b);
    b.links.delete(a);
}

let clock = 0;
let nodeCount = 0;

export async function startMockOptimusDb(opts: { context?: string; port?: number } = {}): Promise<MockOptimusDb> {
    const context = opts.context ?? "swarmkb";
    // SQLITE_VEC=/path/vec0.so gives this node the same extension that OptimusDB loads on every connection.
    const db = new DatabaseSync(":memory:", { allowExtension: !!process.env.SQLITE_VEC });
    if (process.env.SQLITE_VEC) db.loadExtension(process.env.SQLITE_VEC);
    // Mimic OptimusDB's own pre-existing tables to prove the table prefix avoids collisions.
    db.exec("CREATE TABLE products (id INTEGER, name TEXT, category TEXT, price REAL, stock INTEGER)");
    db.exec("CREATE TABLE datacatalog (_id TEXT, name TEXT)");
    const statements: string[] = [];
    // A "peer" node that also runs OptimusInvoice with the same table prefix —
    // the worst case for OptimusDB's empty-result peer fallback.
    const peerDb = new DatabaseSync(":memory:");
    let peerFallbacks = 0;

    const server = http.createServer((req, res) => {
        if (req.method === "GET" && req.url === `/${context}/agent/status`) {
            const peers = Array.from(handle.links, l => ({ peer_id: l.peerId, connected: true }));
            res.writeHead(200, { "Content-Type": "application/json" }).end(
                JSON.stringify({ status: "success", agent: { peer_id: handle.peerId }, peers })
            );
            return;
        }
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
            const cmd = payload?.method?.cmd;
            const store = String(payload?.dstype || "dsswres");
            const criteria: Record<string, unknown>[] = payload?.criteria ?? [];
            if (cmd === "crudput") {
                const valid = criteria.filter(d => Object.keys(d).length);
                if (!valid.length) return send("ERROR! #112 Failed to insert records");
                for (const d of valid) {
                    const _id = d._id ?? `${store}_${Date.now()}_${clock}`;
                    storeDoc(handle, store, { ...d, _id, _created_at: new Date().toISOString(), _clock: ++clock });
                }
                return send("OK: Successfully inserted records");
            }
            if (cmd === "crudget") {
                const where = Object.entries(criteria[0] ?? {});
                const found = Array.from(handle.docs.get(store)?.values() ?? [])
                    .filter(d => where.every(([k, v]) => d[k] === v))
                    .map(({ _clock, ...d }) => d);
                return send(found.length ? found : null); // an empty Go slice is encoded as null
            }
            if (cmd !== "sqldml") {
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
        peerId: `QmMockPeer${++nodeCount}p${port}`,
        docs: new Map(),
        links: new Set(),
        close: () => new Promise<void>(r => server.close(() => r())),
    };
    return handle;
}
