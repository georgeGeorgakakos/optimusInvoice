/**
 * knowledgeDb.ts — what people taught the app about how invoices are printed
 *
 * An entry is first used only for the supplier it was confirmed for. When the same
 * thing was confirmed for PROMOTE_AT suppliers, the app suggests using it for all; a
 * person decides. The reading service gets the active entries with every request
 * (server/python/reading_knowledge.py), so nothing has to be restarted.
 */
import { desc, eq, inArray, sql } from "drizzle-orm";
import { readingKnowledge, type ReadingKnowledge } from "../drizzle/schema";
import { getDb } from "./db";

export const PROMOTE_AT = 3;
export const KINDS = ["date", "money", "supplier", "word", "heading"] as const;
export type Kind = (typeof KINDS)[number];

/** What the reading service makes from an example. */
export interface Learned { kind: Kind; key: string; value: Record<string, unknown>; says: string }
export interface Supplier { vat: string; name: string }

export interface Knowledge extends Learned {
    id: number;
    suppliers: Supplier[];
    forAll: boolean;
    active: boolean;
    source: string;
    usageCount: number;
    lastUsed: Date | null;
    /** Confirmed for enough suppliers to suggest it for all. */
    ready: boolean;
}

function json<T>(text: string | null, fallback: T): T {
    try {
        return text ? (JSON.parse(text) as T) : fallback;
    } catch {
        return fallback;
    }
}

function view(r: ReadingKnowledge): Knowledge {
    const suppliers = json<Supplier[]>(r.suppliers, []);
    return {
        id: r.id, kind: r.kind as Kind, key: r.entryKey, value: json(r.valueJson, {}), says: r.says ?? "",
        suppliers, forAll: r.forAll === 1 || r.kind === "supplier", active: r.status === "active", source: r.source,
        usageCount: r.usageCount, lastUsed: r.lastUsed,
        ready: r.kind !== "supplier" && r.forAll !== 1 && suppliers.length >= PROMOTE_AT,
    };
}

async function database() {
    const db = await getDb();
    if (!db) throw new Error("Database not available");
    return db;
}

export async function listKnowledge(): Promise<Knowledge[]> {
    const db = await getDb();
    if (!db) return [];
    return (await db.select().from(readingKnowledge).orderBy(desc(readingKnowledge.id))).map(view);
}

const same = (a: Pick<Learned, "kind" | "key" | "value">, b: Pick<Learned, "kind" | "key" | "value">) =>
    a.kind === b.kind && a.key.toLowerCase() === b.key.toLowerCase() && JSON.stringify(a.value) === JSON.stringify(b.value);

/** Remembers an entry for a supplier. The same entry for another supplier is counted, not stored twice. */
export async function remember(entry: Learned, supplier: Supplier | null, source = "person"): Promise<Knowledge> {
    const db = await database();
    const all = await listKnowledge();
    const old = all.find(k => same(k, entry));
    if (entry.kind === "supplier") {
        // One text cannot stand for two suppliers.
        const other = all.find(k => k.kind === "supplier" && k.key.toLowerCase() === entry.key.toLowerCase() && !same(k, entry));
        if (other) await db.delete(readingKnowledge).where(eq(readingKnowledge.id, other.id));
    }
    const suppliers = [...(old?.suppliers ?? []).filter(s => s.vat !== supplier?.vat), ...(supplier?.vat ? [supplier] : [])];
    if (old) {
        await db.update(readingKnowledge)
            .set({ suppliers: JSON.stringify(suppliers), status: "active", says: entry.says || old.says })
            .where(eq(readingKnowledge.id, old.id));
    } else {
        await db.insert(readingKnowledge).values({
            kind: entry.kind, entryKey: entry.key.slice(0, 128), valueJson: JSON.stringify(entry.value), says: entry.says,
            suppliers: JSON.stringify(suppliers), source,
        });
    }
    return (await listKnowledge()).find(k => same(k, { ...entry, key: entry.key.slice(0, 128) }))!;
}

export async function changeKnowledge(id: number, change: { active?: boolean; forAll?: boolean }): Promise<void> {
    const db = await database();
    await db.update(readingKnowledge).set({
        ...(change.active === undefined ? {} : { status: change.active ? "active" as const : "off" as const }),
        ...(change.forAll === undefined ? {} : { forAll: change.forAll ? 1 : 0 }),
    }).where(eq(readingKnowledge.id, id));
}

/** A supplier's name as confirmed on a template replaces the one that was read at first. */
export async function nameSupplier(vat: string, name: string): Promise<void> {
    if (!name) return;
    const db = await database();
    for (const k of await listKnowledge()) {
        if (!k.suppliers.some(s => s.vat === vat && s.name !== name)) continue;
        await db.update(readingKnowledge)
            .set({ suppliers: JSON.stringify(k.suppliers.map(s => (s.vat === vat ? { vat, name } : s))) })
            .where(eq(readingKnowledge.id, k.id));
    }
}

export async function forget(id: number): Promise<void> {
    const db = await database();
    await db.delete(readingKnowledge).where(eq(readingKnowledge.id, id));
}

/** The active entries, as the reading service expects them. Never throws. */
export async function knowledgePayload(): Promise<object[]> {
    try {
        return (await listKnowledge()).filter(k => k.active).map(k => ({
            id: k.id, kind: k.kind, key: k.key, value: k.value, all: k.forAll, vats: k.suppliers.map(s => s.vat),
        }));
    } catch (err) {
        console.warn("[Knowledge] Could not load:", (err as Error).message);
        return [];
    }
}

export async function recordKnowledgeUse(ids: unknown): Promise<void> {
    const list = Array.isArray(ids) ? ids.filter((n): n is number => Number.isInteger(n)) : [];
    if (!list.length) return;
    try {
        const db = await database();
        await db.update(readingKnowledge)
            .set({ usageCount: sql`${readingKnowledge.usageCount} + 1`, lastUsed: new Date() })
            .where(inArray(readingKnowledge.id, list));
    } catch (err) {
        console.warn("[Knowledge] Could not record use:", (err as Error).message);
    }
}
