/**
 * searchIndex.ts — the meaning of the line descriptions, stored and compared in OptimusDB
 *
 *   every 20 s     each new description, of invoice lines here and at the other locations and of our
 *                  own products, gets a vector from the reading service (embeddings.py) and is
 *                  stored in oi_searchVectors
 *   for a search   the question gets a vector, and OptimusDB returns the nearest descriptions
 *                  with sqlite-vec's vec_distance_cosine(). Product matching asks in the same way
 *                  (productMeaning.ts)
 *
 * One vector per different text: a product that is on 500 invoices is stored once. A vector is
 * derived from its text, so it is not copied between locations: each one makes its own, only
 * from approved invoices that it can already see.
 *
 * vec_distance_cosine compares with every vector. That is what sqlite-vec's vec0 tables do, too,
 * and an ordinary table needs no OptimusDB change. Where sqlite-vec is missing (the desktop
 * app's own SQLite file), the same comparison runs here.
 */
import { createHash } from "node:crypto";
import { isNotNull } from "drizzle-orm";
import { invoiceLineItems, products } from "../drizzle/schema";
import { queueBusy } from "./benchDb";
import { getDb } from "./db";
import { callService } from "./layoutTemplateRouter";
import { getOptimusDbSqlConfig, isOptimusDbBackend } from "./optimusdb/config";
import { OptimusDbSqlClient } from "./optimusdb/sqlClient";
import { getSite, listSharedInvoices } from "./sharedInvoices";

const EVERY = Math.max(200, Number(process.env.SEARCH_INDEX_MS) || 20000), BATCH = 16, NEAREST = 400;
/** Between 0 and 1. Texts below it are not shown as similar. */
const MIN = Math.min(1, Math.max(0, Number(process.env.SEARCH_MIN_SIMILARITY) || 0.5));
/** Only texts that are nearly as similar as the best one. */
const NEAR_BEST = 0.15;

export type MeaningState = "ready" | "loading" | "failed" | "off";
interface Embedded { state: MeaningState; model: string; vectors: string[]; message?: string }

let client: OptimusDbSqlClient | null = null;
const sql = () => (client ??= new OptimusDbSqlClient(getOptimusDbSqlConfig()));
const table = () => `\`${getOptimusDbSqlConfig().tablePrefix}searchVectors\``;
const q = (t: string) => `'${t.replace(/\0/g, "").replace(/'/g, "''")}'`;
const blob = (base64: string) => `x'${Buffer.from(base64, "base64").toString("hex")}'`;

export const clean = (t: string | null | undefined) => (t ?? "").replace(/\s+/g, " ").trim().slice(0, 1000);
export const vectorId = (model: string, text: string) => createHash("sha256").update(`${model}|${clean(text)}`).digest("hex").slice(0, 40);

let state: MeaningState = "loading", message: string | null = null, model = "", waiting = 0;
/** The vectors in the database, and what each one is used for. */
let stored: Map<string, number> | null = null;
export const LINES = 1, PRODUCTS = 2;

async function embed(texts: string[], timeout: number): Promise<string[] | null> {
    let got: Embedded;
    try { got = await callService<Embedded>("embed", { texts }, timeout); }
    catch (e: any) { state = e?.code === "NOT_IMPLEMENTED" ? "failed" : "loading"; message = e?.message ?? String(e); return null; }
    if (got.model !== model) { model = got.model; stored = null; recent.clear(); copy = null; }
    state = got.state; message = got.message ?? null;
    return got.state === "ready" ? got.vectors : null;
}

/** All descriptions that a search or the matching can find. `complete` is false when the other locations can't be reached. */
async function descriptions(): Promise<{ texts: Map<string, number>; complete: boolean }> {
    const db = await getDb();
    if (!db) throw new Error("Database not available");
    const texts = new Map<string, number>(), add = (t: string | null, use: number) => { const c = clean(t); if (c) texts.set(c, (texts.get(c) ?? 0) | use); };
    for (const r of await db.selectDistinct({ d: invoiceLineItems.description }).from(invoiceLineItems).where(isNotNull(invoiceLineItems.description))) add(r.d, LINES);
    const site = getSite();
    let complete = true;
    if (site) try { for (const s of await listSharedInvoices()) if (s.siteId !== site.id) for (const l of s.lineItems) add(l.description, LINES); }
    catch { complete = false; }
    // Products last: a long list takes a while, and the search should not wait for it.
    for (const r of await db.select({ d: products.description, active: products.active }).from(products)) if (r.active !== 0) add(r.d, PRODUCTS);
    return { texts, complete };
}

/** Stores what is new, removes what no invoice has any more. True when everything is stored. */
export async function updateIndex(): Promise<boolean> {
    if (!isOptimusDbBackend()) { state = "off"; message = "The search by meaning needs OptimusDB."; return true; }
    if (!(await embed([], 10000))) return false;                    // also starts the download
    await getDb();                                                  // creates the table
    stored ??= new Map((await sql().select(`SELECT id, usedFor FROM ${table()} WHERE model = ${q(model)}`)).map(r => [String(r.id), Number(r.usedFor)]));
    const { texts, complete } = await descriptions(), known = stored, now = model;
    const wanted = new Map(Array.from(texts, ([t, use]) => [vectorId(now, t), { t, use }]));
    const missing = Array.from(wanted).filter(([id]) => !known.has(id));
    waiting = missing.length;
    for (let at = 0; at < missing.length; at += BATCH) {
        if (await queueBusy()) return false;                        // reading invoices goes first
        const part = missing.slice(at, at + BATCH), vectors = await embed(part.map(p => p[1].t), 120000);
        if (!vectors || vectors.length !== part.length || model !== now) return false;
        // REPLACE and not INSERT: OptimusDB writes an entry in its shared catalogue for each INSERT.
        await sql().exec(`REPLACE INTO ${table()} (id, model, usedFor, content, vector) VALUES ${part.map(([id, x], i) => `(${q(id)}, ${q(now)}, ${x.use}, ${q(x.t)}, ${blob(vectors[i])})`).join(", ")}`);
        for (const [id, x] of part) known.set(id, x.use);
        waiting -= part.length; copy = null;
    }
    // The same text can become a product, or stop being one.
    for (const use of [1, 2, 3]) {
        const other = Array.from(wanted).filter(([id, x]) => x.use === use && known.get(id) !== use && (complete || !(known.get(id)! & LINES & ~use))).map(([id]) => id);
        for (let at = 0; at < other.length; at += 200) await sql().exec(`UPDATE ${table()} SET usedFor = ${use} WHERE id IN (${other.slice(at, at + 200).map(q).join(", ")})`);
        for (const id of other) known.set(id, use);
        if (other.length) copy = null;
    }
    if (complete) {
        const old = Array.from(known.keys()).filter(id => !wanted.has(id));
        for (let at = 0; at < old.length; at += 200) await sql().exec(`DELETE FROM ${table()} WHERE id IN (${old.slice(at, at + 200).map(q).join(", ")})`);
        for (const id of old) known.delete(id);
        if (old.length) copy = null;
        await sql().exec(`DELETE FROM ${table()} WHERE model <> ${q(now)}`);
    }
    if (missing.length) console.log(`[Search] ${missing.length} descriptions added, ${known.size} in OptimusDB (${now})`);
    return true;
}

// ── Comparing ───────────────────────────────────────────────────────────────

let inDatabase = true;
/** For a database without sqlite-vec: the vectors, until they change. */
let copy: { id: string; use: number; v: Int8Array; length: number }[] | null = null;
const size = (v: Int8Array) => { let s = 0; for (const x of v) s += x * x; return Math.sqrt(s); };

async function nearest(vector: string, use = LINES, limit = NEAREST): Promise<{ id: string; similarity: number }[]> {
    if (inDatabase) try {
        return (await sql().select(`SELECT id, d FROM (SELECT id, vec_distance_cosine(vec_int8(vector), vec_int8(${blob(vector)})) AS d FROM ${table()} WHERE model = ${q(model)} AND usedFor & ${use}) WHERE d <= ${1 - MIN} ORDER BY d LIMIT ${limit}`))
            .map(r => ({ id: String(r.id), similarity: 1 - Number(r.d) }));
    } catch (e: any) {
        if (!/no such function/i.test(String(e?.message))) throw e;
        inDatabase = false;
        console.warn("[Search] This database has no sqlite-vec: the app compares the vectors itself.");
    }
    copy ??= (await sql().select(`SELECT id, usedFor, hex(vector) AS v FROM ${table()} WHERE model = ${q(model)}`)).map(r => { const v = new Int8Array(Buffer.from(String(r.v), "hex")); return { id: String(r.id), use: Number(r.usedFor), v, length: size(v) }; });
    const a = new Int8Array(Buffer.from(vector, "base64")), length = size(a);
    return copy.filter(c => c.use & use && c.v.length === a.length).map(c => { let dot = 0; for (let i = 0; i < a.length; i++) dot += a[i] * c.v[i]; return { id: c.id, similarity: dot / (length * c.length || 1) }; })
        .filter(c => c.similarity >= MIN).sort((x, y) => y.similarity - x.similarity).slice(0, limit);
}

const recent = new Map<string, string>();       // the last questions, so that a repeated search needs no model

const keep = (text: string, vector: string) => { recent.set(text, vector); if (recent.size > 500) recent.delete(recent.keys().next().value!); };

/** The vectors of some texts, by text: from OptimusDB where they are stored, else from the model. Null when it is not ready. */
export async function vectorsOf(list: string[]): Promise<Map<string, string> | null> {
    if (!isOptimusDbBackend() || state === "off") return null;
    const out = new Map<string, string>(), texts = [...new Set(list.map(clean))].filter(Boolean);
    if (!model && !(await embed([], 8000))) return null;
    await getDb();
    const need = () => texts.filter(t => !out.has(t));
    for (const t of texts) { const v = recent.get(t); if (v) out.set(t, v); }
    const rest = need(), ids = new Map(rest.map(t => [vectorId(model, t), t]));
    for (let at = 0; at < rest.length; at += 200) for (const r of await sql().select(`SELECT id, hex(vector) AS v FROM ${table()} WHERE id IN (${[...ids.keys()].slice(at, at + 200).map(q).join(", ")})`)) out.set(ids.get(String(r.id))!, Buffer.from(String(r.v), "hex").toString("base64"));
    const now = model, missing = need();
    for (let at = 0; at < missing.length; at += BATCH) {
        const part = missing.slice(at, at + BATCH), got = await embed(part, 30000);
        if (!got || got.length !== part.length || model !== now) return null;
        part.forEach((t, i) => { out.set(t, got[i]); keep(t, got[i]); });
    }
    return out;
}
/** Cosine similarity of two vectors as they come from vectorsOf(). */
export function closeness(a: string, b: string): number {
    const x = new Int8Array(Buffer.from(a, "base64")), y = new Int8Array(Buffer.from(b, "base64"));
    if (x.length !== y.length) return 0;
    let dot = 0; for (let i = 0; i < x.length; i++) dot += x[i] * y[i];
    return dot / (size(x) * size(y) || 1);
}
/** The nearest stored descriptions of one text, by vectorId(). Null when the model is not ready. */
export async function nearestTo(text: string, use: number, limit = 30): Promise<{ model: string; near: { id: string; similarity: number }[] } | null> {
    const v = (await vectorsOf([text]))?.get(clean(text));
    return v ? { model, near: await nearest(v, use, limit) } : null;
}

/** Similarity of each description, by vectorId(). Null when the model is not ready: `meaning()` says why. */
export async function similar(question: string): Promise<{ model: string; of: Map<string, number> } | null> {
    if (!isOptimusDbBackend() || state === "off") return null;
    const text = clean(question);
    let vector = recent.get(text);
    if (!vector) {
        const got = await embed([text], 8000);
        if (!got?.[0]) return null;
        keep(text, (vector = got[0]));
    }
    await getDb();
    const near = await nearest(vector), best = near[0]?.similarity ?? 0;
    return { model, of: new Map(near.filter(n => n.similarity >= best - NEAR_BEST).map(n => [n.id, n.similarity])) };
}

export const meaning = () => ({ state, message, waiting, inDatabase });

// ── In the background ───────────────────────────────────────────────────────

let timer: NodeJS.Timeout | null = null;
export function startSearchIndex(): void {
    if (timer) return;
    const turn = async () => {
        try { if (!(await queueBusy())) await updateIndex(); } catch (e: any) { console.warn(`[Search] ${e?.message ?? e}`); }
        timer = setTimeout(turn, state === "off" ? 10 * 60000 : EVERY);
        timer.unref();
    };
    timer = setTimeout(turn, 1000);
    timer.unref();
}
/** For tests. */
export function resetSearchIndex() { client = null; stored = null; copy = null; model = ""; state = "loading"; inDatabase = true; recent.clear(); }
