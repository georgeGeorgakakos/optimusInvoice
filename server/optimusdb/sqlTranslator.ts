/**
 * sqlTranslator.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Translates the MySQL-dialect SQL that Drizzle (mysql-core) and the raw
 * `sql\`…\`` fragments in invoiceDb.ts emit into SQLite SQL that OptimusDB's
 * `sqldml` command can execute on its node-local SQLite knowledge base.
 *
 * WHY A TRANSLATOR (instead of a second hand-written data layer)
 *   invoiceDb.ts is ~1,800 lines / 80 functions written against Drizzle's MySQL
 *   query builder. Drizzle's `mysql-proxy` driver hands every generated query to
 *   a callback, so we keep ALL of that code unchanged and only translate the
 *   statements on the way out. The set of MySQL-only constructs actually used by
 *   this codebase is small and closed:
 *
 *     NOW()                               → strftime('%Y-%m-%d %H:%M:%f','now')
 *     DATE_SUB(NOW(), INTERVAL n UNIT)    → strftime(…, 'now', '-n units')
 *     DATE_FORMAT(expr, 'fmt')            → strftime('fmt', expr)
 *     GREATEST(a, b)                      → MAX(a, b)
 *     FIELD(expr, 'a', 'b', …)            → CASE expr WHEN 'a' THEN 1 … END
 *     … FOR UPDATE [SKIP LOCKED]          → removed (SQLite has no row locks)
 *     INSERT … VALUES (default, …)        → column dropped (SQLite has no DEFAULT keyword)
 *     INSERT … ON DUPLICATE KEY UPDATE    → INSERT … ON CONFLICT(<unique>) DO UPDATE SET
 *     VALUES(col) inside that update      → excluded.col
 *     CREATE TABLE … AUTO_INCREMENT/ENUM  → no-op (schema is bootstrapped separately)
 *     ALTER TABLE … ADD COLUMN IF NOT EXISTS → no-op (bootstrapped separately)
 *
 * OPTIMUSDB-SPECIFIC CONSTRAINTS HANDLED HERE
 *   1. No parameter binding: `sqldml` takes one SQL string. Parameters are
 *      inlined as literals by `inlineParams()` — numbers are validated, strings
 *      are quoted with '' escaping, and any string that could be mangled by
 *      OptimusDB's server-side rewriting (sanitizeSQLQuery / fixTuplegetterQuotes,
 *      see app/app.go) or that contains quotes/control characters is emitted as
 *      a hex blob cast to TEXT: CAST(X'…' AS TEXT). This makes injection
 *      impossible and the server-side rewrites inert.
 *   2. No insert id: the DML path only reports "affected rows: N", and
 *      last_insert_rowid() is unreliable across HTTP requests. Ids are therefore
 *      allocated by the caller (see `allocId`) and injected into the INSERT.
 *   3. Table prefix: OptimusDB's SQLite already has its own tables (datacatalog,
 *      metadata_catalog, sample `products`…). Our tables get a configurable
 *      prefix (default `oi_`) to avoid collisions.
 *   4. Column order: SELECT results come back as JSON objects (Go maps → keys
 *      re-ordered). Drizzle's proxy driver needs arrays in select-list order, so
 *      every select item gets a stable output name we can read back by name.
 *
 * Everything here is pure (no I/O) so it is unit-tested in sqlTranslator.test.ts.
 */

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────

export interface TranslateOptions {
    /** Prefix applied to every application table name (e.g. "oi_"). May be "". */
    tablePrefix: string;
    /** Logical (unprefixed) application table names that must be prefixed. */
    tables: readonly string[];
    /** Tables whose `id` column is an app-allocated INTEGER PRIMARY KEY. */
    autoIdTables: readonly string[];
    /** Conflict target used to translate ON DUPLICATE KEY UPDATE, per logical table. */
    upsertKeys: Readonly<Record<string, string>>;
    /** Allocates the next id for a logical table name. */
    allocId: (logicalTable: string) => number;
}

export type Translated =
    | { kind: "noop"; reason: string }
    | { kind: "select"; sql: string; columns: string[] }
    | {
          kind: "write";
          statements: string[];
          /** Per statement: SELECT COUNT(*) AS n that predicts the affected rows (UPDATE/DELETE), else null. */
          counts: (string | null)[];
          /** Per statement: affected rows to report when there is no count query (INSERT = rows inserted). */
          fallbackCounts: number[];
          insertIds: number[];
          table?: string;
      };

// ─────────────────────────────────────────────────────────────────────────────
// Lexing helpers — operate on code only, never inside string literals
// ─────────────────────────────────────────────────────────────────────────────

interface Segment {
    code: boolean;
    text: string;
}

/**
 * Splits SQL into code segments and single-quoted string literal segments.
 * Handles '' escapes inside literals. Backtick / double-quoted identifiers stay
 * inside code segments (they never contain user data in this codebase).
 */
export function splitLiterals(sql: string): Segment[] {
    const out: Segment[] = [];
    let i = 0;
    let buf = "";
    while (i < sql.length) {
        const ch = sql[i];
        if (ch === "'") {
            if (buf) out.push({ code: true, text: buf });
            buf = "";
            let j = i + 1;
            let lit = "'";
            while (j < sql.length) {
                if (sql[j] === "'" && sql[j + 1] === "'") {
                    lit += "''";
                    j += 2;
                    continue;
                }
                if (sql[j] === "'") {
                    lit += "'";
                    j++;
                    break;
                }
                lit += sql[j];
                j++;
            }
            out.push({ code: false, text: lit });
            i = j;
            continue;
        }
        buf += ch;
        i++;
    }
    if (buf) out.push({ code: true, text: buf });
    return out;
}

/** Applies `fn` to code segments only and re-joins. */
export function mapCode(sql: string, fn: (code: string) => string): string {
    return splitLiterals(sql)
        .map(s => (s.code ? fn(s.text) : s.text))
        .join("");
}

/**
 * Splits `text` on `sep` (a single character) at paren depth 0, outside quotes
 * ('…', `…`, "…").
 */
export function splitTopLevel(text: string, sep: string): string[] {
    const parts: string[] = [];
    let depth = 0;
    let quote: string | null = null;
    let cur = "";
    for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (quote) {
            cur += ch;
            if (ch === quote) {
                if (quote === "'" && text[i + 1] === "'") {
                    cur += "'";
                    i++;
                } else {
                    quote = null;
                }
            }
            continue;
        }
        if (ch === "'" || ch === "`" || ch === '"') {
            quote = ch;
            cur += ch;
            continue;
        }
        if (ch === "(") depth++;
        if (ch === ")") depth--;
        if (ch === sep && depth === 0) {
            parts.push(cur);
            cur = "";
            continue;
        }
        cur += ch;
    }
    parts.push(cur);
    return parts;
}

/**
 * Finds the index of the first occurrence of keyword `kw` (case-insensitive,
 * word-bounded) at paren depth 0 outside quotes, starting from `from`.
 */
export function indexOfTopLevelKeyword(text: string, kw: string, from = 0): number {
    const lower = text.toLowerCase();
    const k = kw.toLowerCase();
    let depth = 0;
    let quote: string | null = null;
    for (let i = from; i < text.length; i++) {
        const ch = text[i];
        if (quote) {
            if (ch === quote) {
                if (quote === "'" && text[i + 1] === "'") i++;
                else quote = null;
            }
            continue;
        }
        if (ch === "'" || ch === "`" || ch === '"') {
            quote = ch;
            continue;
        }
        if (ch === "(") depth++;
        else if (ch === ")") depth--;
        else if (depth === 0 && lower.startsWith(k, i)) {
            const before = i === 0 ? " " : text[i - 1];
            const after = text[i + k.length] ?? " ";
            if (!/[\w`"]/.test(before) && !/[\w`"]/.test(after)) return i;
        }
    }
    return -1;
}

/** Finds the matching ')' for the '(' at `openIdx`, quote-aware. */
function matchParen(text: string, openIdx: number): number {
    let depth = 0;
    let quote: string | null = null;
    for (let i = openIdx; i < text.length; i++) {
        const ch = text[i];
        if (quote) {
            if (ch === quote) {
                if (quote === "'" && text[i + 1] === "'") i++;
                else quote = null;
            }
            continue;
        }
        if (ch === "'" || ch === "`" || ch === '"') {
            quote = ch;
            continue;
        }
        if (ch === "(") depth++;
        if (ch === ")") {
            depth--;
            if (depth === 0) return i;
        }
    }
    return -1;
}

/**
 * Replaces every call `NAME( … )` (case-insensitive) in `sql` using `fn(args)`,
 * where `args` are the top-level comma-separated argument strings. Works with
 * nested calls because replacement restarts after each substitution.
 */
function replaceCalls(sql: string, name: string, fn: (args: string[]) => string): string {
    const re = new RegExp(`\\b${name}\\s*\\(`, "i");
    let out = sql;
    let guard = 0;
    while (guard++ < 1000) {
        const m = re.exec(out);
        if (!m) break;
        const open = m.index + m[0].length - 1;
        const close = matchParen(out, open);
        if (close < 0) break;
        const inner = out.slice(open + 1, close);
        const args = splitTopLevel(inner, ",").map(a => a.trim());
        out = out.slice(0, m.index) + fn(args) + out.slice(close + 1);
    }
    return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// Dialect rewrites (MySQL → SQLite)
// ─────────────────────────────────────────────────────────────────────────────

const SQLITE_NOW = "strftime('%Y-%m-%d %H:%M:%f','now')";

/** Timestamps are stored as 'YYYY-MM-DD HH:MM:SS.sss' (UTC) — Drizzle's MySQL format. */
export function rewriteDialect(sql: string): string {
    // These rewrites only ever touch code, but DATE_FORMAT/FIELD/DATE_SUB carry
    // literal arguments, so they run on the full text with a quote-aware parser.
    let out = sql;

    // DATE_SUB(NOW(), INTERVAL n UNIT) → strftime(…,'now','-n unit')
    out = replaceCalls(out, "DATE_SUB", args => {
        const base = args[0];
        const m = /^INTERVAL\s+(\d+)\s+(SECOND|MINUTE|HOUR|DAY|MONTH|YEAR)S?$/i.exec(args[1] ?? "");
        if (!m) return `DATE_SUB(${args.join(", ")})`;
        const unit = m[2].toLowerCase() + "s";
        const baseExpr = /^NOW\(\)$/i.test(base) ? "'now'" : base;
        return `strftime('%Y-%m-%d %H:%M:%f',${baseExpr},'-${m[1]} ${unit}')`;
    });
    out = replaceCalls(out, "DATE_ADD", args => {
        const base = args[0];
        const m = /^INTERVAL\s+(\d+)\s+(SECOND|MINUTE|HOUR|DAY|MONTH|YEAR)S?$/i.exec(args[1] ?? "");
        if (!m) return `DATE_ADD(${args.join(", ")})`;
        const unit = m[2].toLowerCase() + "s";
        const baseExpr = /^NOW\(\)$/i.test(base) ? "'now'" : base;
        return `strftime('%Y-%m-%d %H:%M:%f',${baseExpr},'+${m[1]} ${unit}')`;
    });

    // DATE_FORMAT(expr, 'fmt') → strftime('fmt', expr)  (MySQL %i = minutes → %M; %s seconds same)
    out = replaceCalls(out, "DATE_FORMAT", args => {
        const fmt = (args[1] ?? "'%Y-%m-%d'").replace(/%i/g, "%M");
        return `strftime(${fmt}, ${args[0]})`;
    });

    // GREATEST(a, b, …) / LEAST(a, b, …) → scalar MAX / MIN
    out = replaceCalls(out, "GREATEST", args => `MAX(${args.join(", ")})`);
    out = replaceCalls(out, "LEAST", args => `MIN(${args.join(", ")})`);

    // FIELD(expr, v1, v2, …) → CASE expr WHEN v1 THEN 1 … ELSE n+1 END
    out = replaceCalls(out, "FIELD", args => {
        const [expr, ...vals] = args;
        const whens = vals.map((v, i) => `WHEN ${v} THEN ${i + 1}`).join(" ");
        return `(CASE ${expr} ${whens} ELSE ${vals.length + 1} END)`;
    });

    // NOW() / CURRENT_TIMESTAMP() → strftime(...)   (code segments only)
    out = mapCode(out, code =>
        code
            .replace(/\bNOW\s*\(\s*\)/gi, SQLITE_NOW)
            .replace(/\bCURRENT_TIMESTAMP\s*\(\s*\)/gi, SQLITE_NOW)
            // Row locks do not exist in SQLite; the queue claim is handled separately.
            .replace(/\bFOR\s+UPDATE(\s+SKIP\s+LOCKED|\s+NOWAIT)?\b/gi, "")
    );

    return out;
}

/** Prefixes application table names in code segments (backticked or bare). */
export function prefixTables(sql: string, prefix: string, tables: readonly string[]): string {
    if (!prefix) return sql;
    const names = [...tables].sort((a, b) => b.length - a.length).join("|");
    const backticked = new RegExp("`(" + names + ")`", "g");
    // Bare identifier: not preceded by a word char, '.', '`' or the prefix itself;
    // not followed by a word char or '`'. Column refs like invoiceLineItems.invoiceId
    // keep working because FROM/JOIN get the same prefixed name.
    const bare = new RegExp("(^|[^\\w.`])(" + names + ")(?![\\w`])", "g");
    return mapCode(sql, code =>
        code
            .replace(backticked, (_m, t) => "`" + prefix + t + "`")
            .replace(bare, (_m, pre, t) => pre + prefix + t)
    );
}

// ─────────────────────────────────────────────────────────────────────────────
// Literal inlining (OptimusDB has no parameter binding)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Words that OptimusDB's sanitizeSQLQuery() blindly quotes inside SELECT text
 * (case-sensitive " Word ", " Word,", " Word)"), plus the _tuplegetter fixer.
 * A string literal containing any of these is hex-encoded so it reaches SQLite
 * byte-for-byte.
 */
const OPTIMUSDB_REWRITE_HAZARD =
    /(?:^|\s)(Alias|Component|Status|Type|Name|Group|Order|Index|Key|Value|Table|Column)(?=[\s,)])|_tuplegetter/;

/** ASCII characters that are safe to emit inside a plain '…' literal. */
const ASCII_SAFE = /[A-Za-z0-9 _.,:;@#%&+\-\/()\[\]{}=<>!*|~^$]/;

/** True when `s` can be written as '…' verbatim (no quotes, backslashes, ?, control chars). */
function isPlainSafe(s: string): boolean {
    for (const ch of s) {
        const code = ch.codePointAt(0)!;
        if (code < 0x80) {
            if (!ASCII_SAFE.test(ch)) return false;
        } else if (code === 0x2028 || code === 0x2029) {
            return false;
        }
    }
    return true;
}

function hexOfUtf8(s: string): string {
    return Buffer.from(s, "utf8").toString("hex").toUpperCase();
}

/** Formats a JS value as a SQLite literal. */
export function sqlLiteral(v: unknown): string {
    if (v === null || v === undefined) return "NULL";
    if (typeof v === "boolean") return v ? "1" : "0";
    if (typeof v === "bigint") return v.toString();
    if (typeof v === "number") {
        return Number.isFinite(v) ? String(v) : "NULL";
    }
    if (v instanceof Date) {
        if (Number.isNaN(v.getTime())) return "NULL";
        return sqlLiteral(v.toISOString().slice(0, -1).replace("T", " "));
    }
    if (v instanceof Uint8Array) {
        return `X'${Buffer.from(v).toString("hex").toUpperCase()}'`;
    }
    if (typeof v === "object") {
        return sqlLiteral(JSON.stringify(v));
    }
    // string
    const s = String(v).replace(/\u0000/g, "");
    if (s.length === 0) return "''";
    if (isPlainSafe(s) && !OPTIMUSDB_REWRITE_HAZARD.test(s)) {
        return `'${s}'`;
    }
    return `CAST(X'${hexOfUtf8(s)}' AS TEXT)`;
}

/** Replaces `?` placeholders (outside literals and quoted identifiers) with literals. */
export function inlineParams(sql: string, params: readonly unknown[]): string {
    let idx = 0;
    let out = "";
    let quote: string | null = null;
    for (let i = 0; i < sql.length; i++) {
        const ch = sql[i];
        if (quote) {
            out += ch;
            if (ch === quote) {
                if (quote === "'" && sql[i + 1] === "'") {
                    out += "'";
                    i++;
                } else {
                    quote = null;
                }
            }
            continue;
        }
        if (ch === "'" || ch === "`" || ch === '"') {
            quote = ch;
            out += ch;
            continue;
        }
        if (ch === "?") {
            if (idx >= params.length) {
                throw new Error(`[OptimusDB] SQL has more placeholders than params (${params.length})`);
            }
            out += sqlLiteral(params[idx++]);
            continue;
        }
        out += ch;
    }
    if (idx !== params.length) {
        throw new Error(`[OptimusDB] SQL used ${idx} placeholders but ${params.length} params were given`);
    }
    return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// Statement-level translation
// ─────────────────────────────────────────────────────────────────────────────

function stripIdent(s: string): string {
    return s.trim().replace(/^[`"]|[`"]$/g, "");
}

/**
 * SELECT: gives every select-list item a stable output name so rows (returned
 * by OptimusDB as JSON objects) can be turned back into arrays in select order.
 * Items that already carry an alias keep it (ORDER BY may reference it);
 * others get `__c<i>`.
 */
export function aliasSelectList(sql: string): { sql: string; columns: string[] } {
    const trimmed = sql.replace(/^\s+/, "");
    const lead = sql.length - trimmed.length;
    const m = /^select\s+(distinct\s+)?/i.exec(trimmed);
    if (!m) return { sql, columns: [] };
    const listStart = lead + m[0].length;
    const fromIdx = indexOfTopLevelKeyword(sql, "from", listStart);
    const listEnd = fromIdx < 0 ? sql.length : fromIdx;
    const list = sql.slice(listStart, listEnd);
    const items = splitTopLevel(list, ",");
    const columns: string[] = [];
    const rebuilt = items.map((raw, i) => {
        const item = raw.trim();
        if (item === "*" || /\.\*$/.test(item)) {
            throw new Error("[OptimusDB] SELECT * is not supported through the proxy driver");
        }
        const asIdx = (() => {
            // last top-level " as " in the item
            let last = -1;
            let pos = 0;
            while (true) {
                const k = indexOfTopLevelKeyword(item, "as", pos);
                if (k < 0) break;
                last = k;
                pos = k + 2;
            }
            return last;
        })();
        if (asIdx > 0) {
            const alias = stripIdent(item.slice(asIdx + 2));
            columns.push(alias);
            return `${item.slice(0, asIdx).trim()} AS "${alias}"`;
        }
        const name = `__c${i}`;
        columns.push(name);
        return `${item} AS "${name}"`;
    });
    return {
        sql: sql.slice(0, listStart) + rebuilt.join(", ") + (fromIdx < 0 ? "" : " " + sql.slice(listEnd)),
        columns,
    };
}

interface ParsedInsert {
    table: string; // logical (unprefixed) name
    columns: string[];
    rows: string[][];
    tail: string; // e.g. "on duplicate key update …"
}

/** Parses `INSERT INTO t (c1, c2) VALUES (…), (…) [tail]` (prefix already stripped). */
export function parseInsert(sql: string): ParsedInsert | null {
    const m = /^\s*insert\s+(?:ignore\s+)?into\s+[`"]?(\w+)[`"]?\s*\(/i.exec(sql);
    if (!m) return null;
    const colOpen = m.index + m[0].length - 1;
    const colClose = matchParen(sql, colOpen);
    if (colClose < 0) return null;
    const columns = splitTopLevel(sql.slice(colOpen + 1, colClose), ",").map(stripIdent);
    let rest = sql.slice(colClose + 1);
    const v = /^\s*values\s*/i.exec(rest);
    if (!v) return null;
    rest = rest.slice(v[0].length);
    const rows: string[][] = [];
    let pos = 0;
    while (true) {
        while (pos < rest.length && /[\s,]/.test(rest[pos])) pos++;
        if (rest[pos] !== "(") break;
        const close = matchParen(rest, pos);
        if (close < 0) return null;
        rows.push(splitTopLevel(rest.slice(pos + 1, close), ",").map(s => s.trim()));
        pos = close + 1;
    }
    return { table: m[1], columns, rows, tail: rest.slice(pos).trim() };
}

/** Counts `?` placeholders in a fragment (outside quotes). */
function countPlaceholders(fragment: string): number {
    let n = 0;
    let quote: string | null = null;
    for (let i = 0; i < fragment.length; i++) {
        const ch = fragment[i];
        if (quote) {
            if (ch === quote) {
                if (quote === "'" && fragment[i + 1] === "'") i++;
                else quote = null;
            }
            continue;
        }
        if (ch === "'" || ch === "`" || ch === '"') {
            quote = ch;
            continue;
        }
        if (ch === "?") n++;
    }
    return n;
}

/**
 * Builds `SELECT COUNT(*) AS n FROM <table> [WHERE …]` for a final (literal-inlined)
 * UPDATE or DELETE, so the caller can report affected rows — OptimusDB's sqldml
 * response does not include them. Returns null for other statements.
 */
export function buildCountSql(finalSql: string): string | null {
    const upd = /^\s*update\s+([`"]?[\w]+[`"]?)\s+set\s/i.exec(finalSql);
    const del = /^\s*delete\s+from\s+([`"]?[\w]+[`"]?)/i.exec(finalSql);
    const m = upd ?? del;
    if (!m) return null;
    const whereIdx = indexOfTopLevelKeyword(finalSql, "where", m[0].length);
    const where = whereIdx < 0 ? "" : " " + finalSql.slice(whereIdx);
    return `SELECT COUNT(*) AS n FROM ${m[1]}${where}`;
}

/**
 * Translates one statement. `sql` is the MySQL text with `?` placeholders;
 * `params` are Drizzle's driver-mapped params.
 *
 * `rowsAsArrays` = true for Drizzle query-builder SELECTs (method "all"), whose
 * rows must be rebuilt as arrays in select-list order → every item gets a
 * stable output name. Raw `db.execute(sql\`SELECT …\`)` calls keep SQLite's
 * natural column names because their callers read rows by name.
 */
export function translate(
    sql: string,
    params: readonly unknown[],
    opts: TranslateOptions,
    rowsAsArrays = true
): Translated {
    const head = sql.trim().slice(0, 64).toLowerCase();

    // ── DDL emitted at runtime by invoiceDb.ts → schema is bootstrapped instead ──
    if (/^create\s+table/.test(head)) return { kind: "noop", reason: "CREATE TABLE handled by schema bootstrap" };
    if (/^alter\s+table/.test(head) && /add\s+column\s+if\s+not\s+exists/i.test(sql)) {
        return { kind: "noop", reason: "ALTER … ADD COLUMN IF NOT EXISTS handled by schema bootstrap" };
    }

    // ── INSERT ──
    if (/^insert\s/.test(head)) {
        const parsed = parseInsert(sql);
        if (!parsed) throw new Error(`[OptimusDB] Unsupported INSERT form: ${sql.slice(0, 200)}`);
        const logical = parsed.table.startsWith(opts.tablePrefix) && opts.tablePrefix
            ? parsed.table.slice(opts.tablePrefix.length)
            : parsed.table;
        const table = opts.tablePrefix + logical;
        const statements: string[] = [];
        const counts: (string | null)[] = [];
        const fallbackCounts: number[] = [];
        const insertIds: number[] = [];

        // Params are consumed row by row, then by the tail (ON DUPLICATE KEY UPDATE …).
        let pIdx = 0;
        const rowParams: unknown[][] = parsed.rows.map(row => {
            const n = row.reduce((acc, v) => acc + countPlaceholders(v), 0);
            const slice = params.slice(pIdx, pIdx + n);
            pIdx += n;
            return slice;
        });
        const tailParams = params.slice(pIdx);

        // ON DUPLICATE KEY UPDATE → ON CONFLICT(<key>) DO UPDATE SET …
        let tailSql = "";
        if (parsed.tail) {
            const dup = /^on\s+duplicate\s+key\s+update\s+([\s\S]*)$/i.exec(parsed.tail);
            if (!dup) throw new Error(`[OptimusDB] Unsupported INSERT tail: ${parsed.tail.slice(0, 120)}`);
            const key = opts.upsertKeys[logical];
            if (!key) throw new Error(`[OptimusDB] No upsert key configured for table "${logical}"`);
            const setList = dup[1].replace(/\bvalues\s*\(\s*([`"]?\w+[`"]?)\s*\)/gi, (_m, c) => `excluded.${c}`);
            tailSql = ` ON CONFLICT(\`${key}\`) DO UPDATE SET ${setList}`;
        }

        parsed.rows.forEach((row, r) => {
            const cols: string[] = [];
            const vals: string[] = [];
            row.forEach((val, c) => {
                if (/^default$/i.test(val)) return; // SQLite: omit → column default applies
                cols.push(parsed.columns[c]);
                vals.push(val);
            });
            let id: number | undefined;
            if (opts.autoIdTables.includes(logical)) {
                const idPos = cols.indexOf("id");
                if (idPos < 0) {
                    id = opts.allocId(logical);
                    cols.unshift("id");
                    vals.unshift(String(id));
                }
            }
            let stmt =
                `INSERT INTO \`${table}\` (${cols.map(c => "`" + c + "`").join(", ")}) VALUES (${vals.join(", ")})`;
            let stmtParams = rowParams[r];
            if (tailSql) {
                stmt += tailSql;
                stmtParams = [...stmtParams, ...tailParams];
            }
            const finalSql = inlineParams(prefixTables(rewriteDialect(stmt), opts.tablePrefix, opts.tables), stmtParams);
            statements.push(finalSql);
            counts.push(null);
            fallbackCounts.push(1);
            if (id !== undefined) insertIds.push(id);
        });
        return { kind: "write", statements, counts, fallbackCounts, insertIds, table: logical };
    }

    const rewritten = prefixTables(rewriteDialect(sql), opts.tablePrefix, opts.tables);

    // ── SELECT ──
    if (/^\(?\s*select\s/.test(head) || /^with\s/.test(head)) {
        if (!rowsAsArrays) return { kind: "select", sql: inlineParams(rewritten, params), columns: [] };
        const { sql: aliased, columns } = aliasSelectList(rewritten);
        return { kind: "select", sql: inlineParams(aliased, params), columns };
    }

    // ── UPDATE / DELETE / anything else (DDL from the bootstrap passes through) ──
    const finalSql = inlineParams(rewritten, params);
    return { kind: "write", statements: [finalSql], counts: [buildCountSql(finalSql)], fallbackCounts: [0], insertIds: [] };
}
