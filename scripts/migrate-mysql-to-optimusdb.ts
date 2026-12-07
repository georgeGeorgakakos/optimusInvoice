/**
 * migrate-mysql-to-optimusdb.ts — copy OptimusInvoice data from MySQL into OptimusDB.
 *
 * Usage (from the repo root):
 *   MYSQL_URL="mysql://root:optimus123@localhost:3306/invoice_automation" \
 *   OPTIMUSDB_URL="http://localhost:8089" OPTIMUSDB_CONTEXT=swarmkb OPTIMUSDB_TABLE_PREFIX=oi_ \
 *   pnpm db:migrate:optimusdb [--force] [--dry-run]
 *
 *   --force    delete existing rows in the OptimusDB tables first (default: refuse if not empty)
 *   --dry-run  only report row counts
 *
 * Ids are copied verbatim, so invoice/line-item/approval relations are preserved
 * and the app continues numbering after the highest id on its next start.
 * Stop the app (or the queue worker) while migrating.
 */

import mysql from "mysql2/promise";
import { getOptimusDbSqlConfig } from "../server/optimusdb/config";
import { OptimusDbSqlClient } from "../server/optimusdb/sqlClient";
import { OptimusSchema } from "../server/optimusdb/schemaBootstrap";
import { sqlLiteral } from "../server/optimusdb/sqlTranslator";

const BATCH = 100;

async function main() {
    const args = new Set(process.argv.slice(2));
    const force = args.has("--force");
    const dryRun = args.has("--dry-run");
    const mysqlUrl = process.env.MYSQL_URL || process.env.DATABASE_URL;
    if (!mysqlUrl) throw new Error("Set MYSQL_URL (or DATABASE_URL) to the source MySQL database");

    const cfg = getOptimusDbSqlConfig();
    const client = new OptimusDbSqlClient(cfg);
    const ping = await client.ping();
    if (!ping.ok) throw new Error(`OptimusDB not reachable at ${client.endpoint}: ${ping.error}`);

    const schema = new OptimusSchema(client, cfg.tablePrefix);
    // dateStrings: copy timestamps exactly as stored ('YYYY-MM-DD HH:MM:SS[.fff]', UTC by convention)
    const src = await mysql.createConnection({ uri: mysqlUrl, dateStrings: true });

    console.log(`Source : ${mysqlUrl.replace(/:[^:@/]+@/, ":***@")}`);
    console.log(`Target : ${client.endpoint}  (prefix "${cfg.tablePrefix}")${dryRun ? "  [dry run]" : ""}\n`);

    if (!dryRun) await schema.ensure();

    for (const logical of schema.tableNames) {
        const phys = schema.physical(logical);
        let rows: any[] = [];
        try {
            [rows] = (await src.query(`SELECT * FROM \`${logical}\``)) as any;
        } catch (e: any) {
            console.log(`  ${logical.padEnd(22)} skipped (${e.code ?? e.message})`);
            continue;
        }
        if (dryRun) {
            console.log(`  ${logical.padEnd(22)} ${rows.length} rows`);
            continue;
        }

        const existing = Number((await client.select(`SELECT COUNT(*) AS n FROM \`${phys}\``))[0]?.n ?? 0);
        if (existing > 0) {
            if (!force) throw new Error(`${phys} already has ${existing} rows — rerun with --force to replace them`);
            await client.exec(`DELETE FROM \`${phys}\``);
        }

        const targetCols = new Set(
            (await client.select(`SELECT name AS name FROM pragma_table_info('${phys}')`)).map(r => String(r.name))
        );
        let copied = 0;
        for (let i = 0; i < rows.length; i += BATCH) {
            const chunk = rows.slice(i, i + BATCH);
            const cols = Object.keys(chunk[0]).filter(c => targetCols.has(c));
            const values = chunk
                .map(r => `(${cols.map(c => sqlLiteral(r[c] instanceof Buffer ? r[c].toString("utf8") : r[c])).join(", ")})`)
                .join(",\n");
            await client.exec(
                `INSERT INTO \`${phys}\` (${cols.map(c => "`" + c + "`").join(", ")}) VALUES\n${values}`
            );
            copied += chunk.length;
        }
        console.log(`  ${logical.padEnd(22)} ${copied} rows copied`);
    }

    await src.end();
    console.log("\nDone. Set DB_BACKEND=optimusdb and restart the app.");
}

main().catch(err => {
    console.error(`\n✖ ${err.message}`);
    process.exit(1);
});
