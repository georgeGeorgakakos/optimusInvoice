/**
 * productListDb.ts — the ERP product list: search, edit, import, export
 *
 * An import is planned first (what is new, what changes, which rows are wrong),
 * shown to the clerk and only then written, in groups of 100 rows.
 */
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { productMappings, products, type Product } from "../drizzle/schema";
import { getDb } from "./db";
import { DEFAULT_PRODUCTS } from "./defaultProducts";
import { normCode } from "./productMatching";

const CHUNK = 100;
const FIELDS = ["description", "category", "unit", "vatRate", "price", "active"] as const;
type Field = (typeof FIELDS)[number];
export interface ProductInput {
    erpCode: string;
    description?: string;
    category?: string;
    unit?: string;
    vatRate?: string;
    price?: string;
    active?: number;
}

export async function database() {
    const db = await getDb();
    if (!db) throw new Error("The database is not available.");
    return db;
}
export const chunks = <T,>(all: T[], n = CHUNK): T[][] =>
    Array.from({ length: Math.ceil(all.length / n) }, (_, i) => all.slice(i * n, (i + 1) * n));

export async function allProducts(): Promise<Product[]> {
    return (await database()).select().from(products).orderBy(asc(products.erpCode));
}

const SORTS = {
    erpCode: products.erpCode, description: products.description,
    category: products.category, updatedAt: products.updatedAt,
};
export type SortField = keyof typeof SORTS;

export async function listProducts(o: {
    search?: string; category?: string; status?: "active" | "inactive"; sort?: SortField; desc?: boolean;
    page?: number; pageSize?: number;
}) {
    const db = await database();
    const { page = 1, pageSize = 50 } = o;
    // Searched here, not in SQL: SQLite does not ignore case or accents in Greek.
    const all = await db.select().from(products)
        .where(and(
            o.category ? eq(products.category, o.category) : undefined,
            o.status ? eq(products.active, o.status === "active" ? 1 : 0) : undefined
        ))
        .orderBy((o.desc ? desc : asc)(SORTS[o.sort ?? "erpCode"]), asc(products.id));
    const rows = o.search ? all.filter(p => matches(p, o.search!)) : all;
    return { rows: rows.slice((page - 1) * pageSize, page * pageSize), total: rows.length, ids: rows.map(r => r.id) };
}

const matches = (p: Product, search: string) => {
    const hay = normCode(`${p.erpCode} ${p.description ?? ""} ${p.category ?? ""}`);
    return normCode(search).split(" ").every(w => hay.includes(w));
};

/** For pickers: active products only, codes that start with the text first. */
export async function searchProducts(query: string, limit = 30) {
    const q = normCode(query);
    if (!q) return [];
    return (await allProducts())
        .filter(p => p.active !== 0 && matches(p, query))
        .sort((a, b) => Number(normCode(b.erpCode).startsWith(q)) - Number(normCode(a.erpCode).startsWith(q)))
        .slice(0, limit);
}

export async function getCategories(): Promise<string[]> {
    const rows = await (await database()).selectDistinct({ c: products.category }).from(products);
    return rows.map(r => r.c).filter((c): c is string => !!c).sort((a, b) => a.localeCompare(b, "el"));
}

// ── One product ─────────────────────────────────────────────────────────────

function clean(p: Partial<ProductInput>): Partial<ProductInput> {
    const out: Record<string, unknown> = {};
    if (p.erpCode !== undefined) {
        const code = p.erpCode.trim();
        if (!code) throw new Error("The product code is empty.");
        if (code.length > 128) throw new Error("The product code is longer than 128 characters.");
        out.erpCode = code;
    }
    for (const f of FIELDS) if (p[f] !== undefined) out[f] = typeof p[f] === "string" ? (p[f] as string).trim() : p[f];
    for (const f of ["price", "vatRate"] as const) {
        const v = out[f];
        if (typeof v !== "string" || !v) continue;
        const n = toNumber(v, true);
        if (n === null || n < 0) throw new Error(`"${v}" is not a valid ${f === "price" ? "price" : "VAT rate"}.`);
        out[f] = f === "vatRate" ? percent(n) : String(n);
    }
    return out;
}

async function byCode(erpCode: string) {
    const code = normCode(erpCode);
    return (await allProducts()).find(p => normCode(p.erpCode) === code);
}

export async function addProduct(input: ProductInput, source = "manual"): Promise<number> {
    const p = clean(input) as ProductInput;
    const clash = await byCode(p.erpCode);
    if (clash) throw new Error(`The code ${clash.erpCode} is already in the list.`);
    const [r] = await (await database()).insert(products).values({ ...p, source });
    return r.insertId;
}

/** Changes a product. A new code is also changed in the supplier codes that use it. */
export async function updateProduct(id: number, input: Partial<ProductInput>): Promise<void> {
    const db = await database();
    const [old] = await db.select().from(products).where(eq(products.id, id)).limit(1);
    if (!old) throw new Error("This product is no longer in the list.");
    const p = clean(input);
    const renamed = p.erpCode !== undefined && p.erpCode !== old.erpCode;
    if (renamed) {
        const clash = await byCode(p.erpCode!);
        if (clash && clash.id !== id) throw new Error(`The code ${clash.erpCode} is already in the list.`);
    }
    if (!Object.keys(p).length) return;
    await db.update(products).set(p).where(eq(products.id, id));
    if (renamed) await db.update(productMappings).set({ erpCode: p.erpCode! }).where(eq(productMappings.erpCode, old.erpCode));
}

export async function bulkUpdate(ids: number[], change: { active?: number; category?: string }) {
    const db = await database();
    if (!Object.keys(change).length) return;
    for (const part of chunks(ids)) await db.update(products).set(change).where(inArray(products.id, part));
}

export async function deleteProducts(ids: number[]) {
    const db = await database();
    for (const part of chunks(ids)) await db.delete(products).where(inArray(products.id, part));
}

// ── Import ──────────────────────────────────────────────────────────────────

/** 1.234,56 · 1,234.56 · 1234.5 · €. `greek`: a lone "1.234" is one thousand… */
export function toNumber(text: string, greek: boolean): number | null {
    let t = text.replace(/[€%\s\u00a0]|EUR/gi, "");
    if (!t) return null;
    const dot = t.lastIndexOf("."), comma = t.lastIndexOf(",");
    if (dot >= 0 && comma >= 0) t = dot > comma ? t.replace(/,/g, "") : t.replace(/\./g, "").replace(",", ".");
    else if (comma >= 0) t = !greek && /^-?\d{1,3}(,\d{3})+$/.test(t) ? t.replace(/,/g, "") : t.replace(",", ".");
    else if (/^-?\d{1,3}(\.\d{3}){2,}$/.test(t)) t = t.replace(/\./g, "");
    return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : null;
}

/** 0.24 from a percent cell in Excel means 24. */
const percent = (n: number) => String(n > 0 && n < 1 ? Math.round(n * 10000) / 100 : n);

const YES = /^(1|true|yes|y|active|ναι|ενεργό|ενεργο|ν)$/i, NO = /^(0|false|no|n|inactive|όχι|οχι|ανενεργό|ανενεργο|ο)$/i;

export interface RawProduct {
    row: number;
    erpCode?: string; description?: string; category?: string; unit?: string; vatRate?: string; price?: string; active?: string;
}
interface Planned { row: number; product: ProductInput; status: "new" | "changed" | "same"; changes: Field[] }

export async function planImport(rows: RawProduct[], replace: boolean) {
    const current = await allProducts();
    const have = new Map(current.map(p => [normCode(p.erpCode), p]));
    // "1.234" alone is unclear. Other prices of the file with both signs settle it.
    const english = rows.some(r => /\d,\d{3}\.\d/.test(r.price ?? ""));
    const greekThousands = rows.some(r => /\d\.\d{3},\d/.test(r.price ?? "") || /\d,\d{1,2}$/.test(r.price ?? ""));
    const problems: { row: number; reason: string }[] = [];
    const planned = new Map<string, Planned>();
    for (const r of rows) {
        const bad = (reason: string) => problems.push({ row: r.row, reason });
        const code = (r.erpCode ?? "").trim(), k = normCode(code);
        if (!k) { bad("No product code"); continue; }
        if (code.length > 128) { bad("The product code is longer than 128 characters"); continue; }
        const p: ProductInput = { erpCode: code };
        for (const f of ["description", "category", "unit"] as const) if (r[f]?.trim()) p[f] = r[f]!.trim();
        if (r.price?.trim()) {
            const raw = r.price.trim();
            const n = greekThousands && /^\d{1,3}\.\d{3}$/.test(raw) ? Number(raw.replace(".", "")) : toNumber(raw, !english);
            if (n === null || n < 0) { bad(`"${raw}" is not a price`); continue; }
            p.price = String(n);
        }
        if (r.vatRate?.trim()) {
            const n = toNumber(r.vatRate, true);
            if (n === null || n < 0 || n > 100) { bad(`"${r.vatRate.trim()}" is not a VAT rate`); continue; }
            p.vatRate = percent(n);
        }
        const a = r.active?.trim();
        if (a) {
            if (!YES.test(a) && !NO.test(a)) { bad(`"${a}" is not yes or no`); continue; }
            p.active = YES.test(a) ? 1 : 0;
        }
        const old = have.get(k);
        if (old) p.erpCode = old.erpCode;
        const changes = old ? FIELDS.filter(f => p[f] !== undefined && String(p[f]) !== String(old[f] ?? "")) : [];
        const twice = planned.get(k);
        if (twice) problems.push({ row: twice.row, reason: `${code} is also in row ${r.row}, which is used instead` });
        planned.set(k, { row: r.row, product: p, status: !old ? "new" : changes.length ? "changed" : "same", changes });
    }
    const list = [...planned.values()];
    const removed = replace && list.length ? current.filter(p => !planned.has(normCode(p.erpCode))) : [];
    return { list, removed, problems: problems.sort((a, b) => a.row - b.row) };
}

export async function writeImport(plan: Awaited<ReturnType<typeof planImport>>, source: string) {
    const db = await database();
    const have = new Map((await allProducts()).map(p => [p.erpCode, p]));
    const values = plan.list.filter(x => x.status !== "same").map(({ product: p }) => {
        const old = have.get(p.erpCode);
        // Empty cells keep what the list already has.
        return {
            erpCode: p.erpCode,
            description: p.description ?? old?.description ?? null,
            category: p.category ?? old?.category ?? null,
            unit: p.unit ?? old?.unit ?? "ΤΕΜ",
            vatRate: p.vatRate ?? old?.vatRate ?? "24",
            price: p.price ?? old?.price ?? null,
            active: p.active ?? old?.active ?? 1,
            source,
        };
    });
    for (const part of chunks(values))
        await db.insert(products).values(part).onDuplicateKeyUpdate({
            set: {
                description: sql`VALUES(description)`, category: sql`VALUES(category)`, unit: sql`VALUES(unit)`,
                vatRate: sql`VALUES(vatRate)`, price: sql`VALUES(price)`, active: sql`VALUES(active)`, source: sql`VALUES(source)`,
            },
        });
    await deleteProducts(plan.removed.map(p => p.id));
}

/** Adds the products of the default list that are missing. Existing ones stay as they are. */
export async function addDefaultList(): Promise<number> {
    const plan = await planImport(DEFAULT_PRODUCTS.map((p, i) => ({ ...p, row: i + 1 })), false);
    plan.list = plan.list.filter(x => x.status === "new");
    await writeImport(plan, "default");
    return plan.list.length;
}
export async function removeDefaultList(): Promise<number> {
    const ids = (await allProducts()).filter(p => p.source === "default").map(p => p.id);
    await deleteProducts(ids);
    return ids.length;
}
