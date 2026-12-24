/**
 * schemaBootstrap.ts — creates / evolves the OptimusInvoice tables inside
 * OptimusDB's SQLite knowledge base, and owns client-side id allocation.
 *
 * SINGLE SOURCE OF TRUTH
 *   The DDL is DERIVED from drizzle/schema.ts at runtime (getTableConfig), so a
 *   column added to schema.ts appears in OptimusDB on the next app start — no
 *   second schema to maintain. drizzle-kit (`pnpm db:push`) keeps owning MySQL.
 *
 *   Type mapping (MySQL → SQLite):
 *     int                      → INTEGER          (autoincrement PK → INTEGER PRIMARY KEY)
 *     varchar / text / enum    → TEXT
 *     timestamp                → TEXT  'YYYY-MM-DD HH:MM:SS.sss' UTC
 *                                (declared TEXT on purpose: go-sqlite3 converts
 *                                TIMESTAMP/DATETIME columns to time.Time, which would
 *                                come back as RFC3339 and break Drizzle's decoder)
 *     defaultNow()             → DEFAULT (strftime('%Y-%m-%d %H:%M:%f','now'))
 *     onUpdateNow()            → AFTER UPDATE trigger that touches the column
 *     unique()                 → UNIQUE (also the ON CONFLICT target for upserts)
 *
 *   Columns that invoiceDb.ts adds at runtime via ALTER TABLE on MySQL
 *   (products.unit/vatRate/active/source, productMappings.source) are declared
 *   here as EXTRA_COLUMNS, because those ALTERs are no-ops on OptimusDB.
 *
 * ID ALLOCATION
 *   OptimusDB's DML response carries no insert id, so ids are allocated here:
 *   MAX(id) per table is read once at startup and incremented in-process.
 *   ⇒ Exactly ONE OptimusInvoice app instance may write to a given OptimusDB
 *     node/prefix. (Run several apps against OptimusDB with different
 *     OPTIMUSDB_TABLE_PREFIX values, or keep MySQL for multi-instance setups.)
 */

import { SQL } from "drizzle-orm";
import { getTableConfig, type MySqlTable } from "drizzle-orm/mysql-core";
import * as schema from "../../drizzle/schema";
import type { OptimusDbSqlClient } from "./sqlClient";

const NOW_SQLITE = "(strftime('%Y-%m-%d %H:%M:%f','now'))";

/** Every application table, in creation order. */
export const APP_TABLES: MySqlTable[] = [
    schema.users,
    schema.suppliers,
    schema.products,
    schema.invoices,
    schema.invoiceLineItems,
    schema.productMappings,
    schema.transformationRules,
    schema.configuration,
    schema.notifications,
    schema.approvals,
    schema.supplierTemplates,
];

/** Columns created by invoiceDb.ensureErpProductColumns() on MySQL. */
const EXTRA_COLUMNS: Record<string, Array<[string, string]>> = {
    products: [
        ["unit", "TEXT DEFAULT 'ΤΕΜ'"],
        ["vatRate", "TEXT DEFAULT '24'"],
        ["active", "INTEGER DEFAULT 1"],
        ["source", "TEXT DEFAULT 'manual'"],
    ],
    productMappings: [["source", "TEXT DEFAULT 'manual'"]],
};

/** Secondary indexes worth having on SQLite (queue claim, per-user lists, joins). */
const INDEXES: Record<string, string[][]> = {
    invoices: [["status", "priority", "queuedAt"], ["userId", "createdAt"], ["supplierId"], ["batchId"]],
    invoiceLineItems: [["invoiceId"], ["matchStatus", "createdAt"]],
    productMappings: [["supplierId", "supplierCode"], ["erpCode"]],
    transformationRules: [["supplierId"]],
    notifications: [["userId", "read"]],
    approvals: [["invoiceId"], ["status"]],
};

/** Conflict targets for INSERT … ON DUPLICATE KEY UPDATE translation. */
export const UPSERT_KEYS: Record<string, string> = {
    users: "openId",
    suppliers: "code",
    products: "erpCode",
    configuration: "userId",
};

function literalDefault(v: unknown): string {
    if (typeof v === "number") return String(v);
    if (typeof v === "boolean") return v ? "1" : "0";
    return `'${String(v).replace(/'/g, "''")}'`;
}

interface ColumnDdl {
    name: string;
    ddl: string;
}

function columnsFor(table: MySqlTable): { name: string; columns: ColumnDdl[]; touch: string[]; autoId: boolean } {
    const cfg = getTableConfig(table);
    const columns: ColumnDdl[] = [];
    const touch: string[] = [];
    let autoId = false;

    for (const c of cfg.columns) {
        const anyC = c as any;
        let type: string;
        switch (c.columnType) {
            case "MySqlInt":
            case "MySqlBigInt53":
            case "MySqlBigInt64":
            case "MySqlSmallInt":
            case "MySqlTinyInt":
            case "MySqlMediumInt":
            case "MySqlBoolean":
                type = "INTEGER";
                break;
            case "MySqlDouble":
            case "MySqlFloat":
            case "MySqlReal":
                type = "REAL";
                break;
            default:
                type = "TEXT"; // varchar, text, enum, timestamp, datetime, decimal, json …
        }

        if (c.primary && anyC.autoIncrement) {
            columns.push({ name: c.name, ddl: `\`${c.name}\` INTEGER PRIMARY KEY` });
            autoId = true;
            continue;
        }

        let ddl = `\`${c.name}\` ${type}`;
        if (c.primary) ddl += " PRIMARY KEY";
        if (c.notNull && !c.primary) ddl += " NOT NULL";
        if (c.hasDefault && c.default !== undefined) {
            ddl += c.default instanceof SQL ? ` DEFAULT ${NOW_SQLITE}` : ` DEFAULT ${literalDefault(c.default)}`;
        }
        if (c.isUnique) ddl += " UNIQUE";
        if (anyC.hasOnUpdateNow) touch.push(c.name);
        columns.push({ name: c.name, ddl });
    }

    for (const [name, def] of EXTRA_COLUMNS[cfg.name] ?? []) {
        if (!columns.some(c => c.name === name)) columns.push({ name, ddl: `\`${name}\` ${def}` });
    }
    return { name: cfg.name, columns, touch, autoId };
}

export class OptimusSchema {
    private nextId = new Map<string, number>();
    readonly tableNames: string[];
    readonly autoIdTables: string[];

    constructor(private readonly client: OptimusDbSqlClient, readonly prefix: string) {
        const meta = APP_TABLES.map(columnsFor);
        this.tableNames = meta.map(m => m.name);
        this.autoIdTables = meta.filter(m => m.autoId).map(m => m.name);
    }

    physical(logical: string): string {
        return this.prefix + logical;
    }

    /** Idempotent: CREATE IF NOT EXISTS, add missing columns, indexes, triggers, id seeds. */
    async ensure(): Promise<void> {
        for (const table of APP_TABLES) {
            const { name, columns, touch } = columnsFor(table);
            const phys = this.physical(name);

            await this.client.exec(
                `CREATE TABLE IF NOT EXISTS \`${phys}\` (\n  ${columns.map(c => c.ddl).join(",\n  ")}\n)`
            );

            // Forward-compatible: add columns that schema.ts gained since creation.
            const existing = new Set(
                (await this.client.select(`SELECT name AS name FROM pragma_table_info('${phys}')`)).map(r =>
                    String(r.name)
                )
            );
            for (const c of columns) {
                if (existing.has(c.name)) continue;
                // SQLite cannot ADD a column that is NOT NULL without a default, nor UNIQUE.
                let ddl = c.ddl.replace(/\sUNIQUE$/, "");
                if (/NOT NULL/.test(ddl) && !/DEFAULT/.test(ddl)) ddl = ddl.replace(" NOT NULL", "");
                await this.client.exec(`ALTER TABLE \`${phys}\` ADD COLUMN ${ddl}`);
                console.log(`[OptimusDB] Added column ${phys}.${c.name}`);
            }

            for (const cols of INDEXES[name] ?? []) {
                const idx = `${phys}_${cols.join("_")}_idx`;
                await this.client.exec(
                    `CREATE INDEX IF NOT EXISTS \`${idx}\` ON \`${phys}\` (${cols.map(c => "`" + c + "`").join(", ")})`
                );
            }

            for (const col of touch) {
                await this.client.exec(
                    `CREATE TRIGGER IF NOT EXISTS \`${phys}_${col}_touch\` AFTER UPDATE ON \`${phys}\` ` +
                        `FOR EACH ROW WHEN NEW.\`${col}\` IS OLD.\`${col}\` ` +
                        `BEGIN UPDATE \`${phys}\` SET \`${col}\` = ${NOW_SQLITE} WHERE rowid = NEW.rowid; END`
                );
            }
        }
        await this.seedIds();
    }

    /** Reads MAX(id) for every auto-id table. */
    async seedIds(): Promise<void> {
        for (const t of this.autoIdTables) {
            const rows = await this.client.select(`SELECT MAX(id) AS m FROM \`${this.physical(t)}\``);
            this.nextId.set(t, Number(rows[0]?.m ?? 0) + 1);
        }
    }

    allocId(logical: string): number {
        const n = this.nextId.get(logical);
        if (n === undefined) throw new Error(`[OptimusDB] No id sequence for table "${logical}"`);
        this.nextId.set(logical, n + 1);
        return n;
    }

    /** Raises a sequence (used by the MySQL → OptimusDB migration after copying explicit ids). */
    bumpId(logical: string, atLeast: number): void {
        const n = this.nextId.get(logical) ?? 1;
        if (atLeast >= n) this.nextId.set(logical, atLeast + 1);
    }
}
