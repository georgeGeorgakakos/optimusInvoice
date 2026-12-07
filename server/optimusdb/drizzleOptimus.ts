/**
 * drizzleOptimus.ts — Drizzle database backed by OptimusDB.
 *
 * Uses Drizzle's `mysql-proxy` driver so the existing MySQL schema
 * (drizzle/schema.ts) and every query in invoiceDb.ts run unchanged. Each
 * statement Drizzle produces is translated to SQLite (sqlTranslator.ts) and sent
 * to OptimusDB's `sqldml` command (sqlClient.ts).
 *
 * The proxy callback must honour three result shapes that mysql-proxy expects
 * (see drizzle-orm/mysql-proxy/session.js):
 *
 *   method "all"      (query-builder SELECT)  → { rows: any[][] }   arrays in select order
 *   method "execute"  raw SELECT              → { rows: [objects[], []] }   (timestamps stay strings, as on mysql2)
 *                                               (mimics mysql2's [rows, fields] so code
 *                                               doing `(result as any)[0]` keeps working)
 *   method "execute"  INSERT/UPDATE/DELETE    → { rows: [{ insertId, affectedRows }] }
 *                                               (mimics mysql2's ResultSetHeader)
 *
 * Transactions are not supported by mysql-proxy (and OptimusDB executes one
 * statement per request), so the single transactional path — the queue claim —
 * has an OptimusDB-specific branch in invoiceDb.ts.
 */

import { drizzle, type MySqlRemoteDatabase } from "drizzle-orm/mysql-proxy";
import type { OptimusDbSqlConfig } from "./config";
import { OptimusDbSqlClient } from "./sqlClient";
import { OptimusSchema, UPSERT_KEYS } from "./schemaBootstrap";
import { translate } from "./sqlTranslator";


export interface OptimusDrizzle {
    db: MySqlRemoteDatabase<Record<string, never>>;
    client: OptimusDbSqlClient;
    schema: OptimusSchema;
}

export async function createOptimusDrizzle(cfg: OptimusDbSqlConfig): Promise<OptimusDrizzle> {
    const client = new OptimusDbSqlClient(cfg);
    const schema = new OptimusSchema(client, cfg.tablePrefix);

    const ping = await client.ping();
    if (!ping.ok) {
        throw new Error(`OptimusDB not reachable at ${client.endpoint}: ${ping.error ?? "SELECT 1 failed"}`);
    }
    await schema.ensure();
    console.log(
        `[Database] OptimusDB backend ready — ${client.endpoint} · tables ${cfg.tablePrefix}* · ping ${ping.ms} ms`
    );

    const opts = {
        tablePrefix: cfg.tablePrefix,
        tables: schema.tableNames,
        autoIdTables: schema.autoIdTables,
        upsertKeys: UPSERT_KEYS,
        allocId: (t: string) => schema.allocId(t),
    };

    const db = drizzle(async (sqlText: string, params: unknown[], method: "all" | "execute") => {
        const t = translate(sqlText, params, opts, method === "all");

        if (t.kind === "noop") {
            return method === "all" ? { rows: [] } : { rows: [{ insertId: 0, affectedRows: 0 }] };
        }

        if (t.kind === "select") {
            const rows = await client.select(t.sql);
            if (method === "all") {
                return { rows: rows.map(r => t.columns.map(c => (r[c] === undefined ? null : r[c]))) };
            }
            // Raw rows are returned as-is: on MySQL, Drizzle's mysql2 driver also hands
            // raw-execute timestamps back as 'YYYY-MM-DD HH:MM:SS' strings (verified).
            return { rows: [rows, []] as any };
        }

        let w = t;
        let affectedRows = 0;
        try {
            for (let i = 0; i < w.statements.length; i++) {
                affectedRows += await client.exec(w.statements[i], w.counts[i], w.fallbackCounts[i]);
            }
        } catch (e: any) {
            // Id sequences are seeded from MAX(id) at startup. If something else
            // inserted rows since (a migration run, a second app instance), the
            // allocated id can collide: re-seed from the database and retry once.
            if (!w.insertIds.length || !/UNIQUE constraint failed: [\w`"]+\.id\b/i.test(String(e?.message))) throw e;
            console.warn(`[OptimusDB] id collision on ${w.table} — re-seeding sequences and retrying once`);
            await schema.seedIds();
            const again = translate(sqlText, params, opts, false);
            if (again.kind !== "write") throw e;
            w = again;
            affectedRows = 0;
            for (let i = 0; i < w.statements.length; i++) {
                affectedRows += await client.exec(w.statements[i], w.counts[i], w.fallbackCounts[i]);
            }
        }
        const header = { insertId: w.insertIds[0] ?? 0, affectedRows };
        // A write issued through the query-builder "all" path (e.g. insert … returning)
        // is not used in this codebase; return the header either way.
        return { rows: [header] };
    });

    return { db, client, schema };
}
