/**
 * localSql.ts — the database of the desktop app: one SQLite file, no server
 *
 * OPTIMUSDB_URL=local:/path/optimus.db makes sqlClient.ts call this instead of an
 * OptimusDB node. The statements are the same ones a node would get, so tables and
 * code are shared by both. Sharing between locations still needs a real node.
 */
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

// Loaded with require: bundlers do not know the "sqlite" builtin yet.
type DatabaseSync = import("node:sqlite").DatabaseSync;
const open = new Map<string, DatabaseSync>();

function database(file: string): DatabaseSync {
    let db = open.get(file);
    if (!db) {
        const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");
        fs.mkdirSync(path.dirname(file), { recursive: true });
        db = new DatabaseSync(file);
        db.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000");
        open.set(file, db);
    }
    return db;
}

/** Same answer as OptimusDB's `sqldml` command: { records } or { status }. */
export function runLocalSql(url: string, statement: string): unknown {
    const query = database(url.slice("local:".length)).prepare(statement);
    if (/^\s*select/i.test(statement)) return { records: query.all().map(r => ({ ...(r as object) })) };
    query.run();
    return { status: "success" };
}

/** A consistent copy of the database. Keeps the newest five. */
export function backupLocalDb(url: string, label: string) {
    const file = url.slice("local:".length);
    if (!fs.existsSync(file)) return;
    const dir = path.join(path.dirname(file), "backups"), target = path.join(dir, `optimus-${label}.db`);
    if (fs.existsSync(target)) return;
    fs.mkdirSync(dir, { recursive: true });
    database(file).exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
    const old = fs.readdirSync(dir).map(f => path.join(dir, f)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
    for (const f of old.slice(5)) fs.rmSync(f, { force: true });
}

export function closeLocalDb() {
    for (const db of open.values()) db.close();
    open.clear();
}
