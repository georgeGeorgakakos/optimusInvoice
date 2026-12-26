/**
 * booksDb.ts — loads what the ledger, the payments and the estimates need, and saves what a person decides
 *
 * The arithmetic is in shared/books.ts. Only invoices of this location are in the books: every
 * location has its own.
 */
import { and, eq } from "drizzle-orm";
import { dueOf, usualDays, type BookInvoice, type BookLine, type Payment } from "@shared/books";
import { GROUP_IDS, GROUPS, groupByWords, type GroupId } from "@shared/carbon";
import { kindByWords, KIND_IDS, planWith, type KindId } from "@shared/kinds";
import { bookSettings, invoices, itemChoices, payments, suppliers } from "../drizzle/schema";
import type { Printed } from "./dueDates";
import { getLineItemsOfInvoices } from "./invoiceDb";
import { normaliseVat } from "./layoutTemplateRouter";
import { chunks, database } from "./productListDb";
import { normCode, normText } from "./productMatching";
import { clean, closeness, vectorsOf } from "./searchIndex";
import { normaliseDate } from "./sharedInvoices";

const cents = (v: unknown): number | null => { const n = v === null || v === undefined || v === "" ? NaN : Number(v); return Number.isFinite(n) ? Math.round(n * 100) : null; };
const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const parse = (v: string | null | undefined): any => { try { return JSON.parse(v || "{}") ?? {}; } catch { return {}; } };
/** Suppliers are the same when the VAT number is the same, else when the name is. */
export const supplierKeyOf = (vat: string, name: string | null) => (vat || (name ? `=${normText(name).slice(0, 76)}` : "?"));
export const itemKeyOf = (l: { description: string | null; code: string | null }) => (normText(l.description) || `#${normCode(l.code)}`).slice(0, 255);

// ── Settings ────────────────────────────────────────────────────────────────

export async function setting<T>(userId: number, topic: string, none: T): Promise<T> {
    const [r] = await (await database()).select().from(bookSettings).where(and(eq(bookSettings.userId, userId), eq(bookSettings.topic, topic))).limit(1);
    if (!r) return none;
    try { return JSON.parse(r.valueJson) as T; } catch { return none; }
}
export async function saveSetting(userId: number, topic: string, value: unknown): Promise<void> {
    const db = await database(), valueJson = JSON.stringify(value), where = and(eq(bookSettings.userId, userId), eq(bookSettings.topic, topic));
    if ((await db.select({ id: bookSettings.id }).from(bookSettings).where(where).limit(1)).length) await db.update(bookSettings).set({ valueJson }).where(where);
    else await db.insert(bookSettings).values({ userId, topic, valueJson });
}
export const planOf = async (userId: number) => planWith(await setting(userId, "plan", {}));

// ── Loading ─────────────────────────────────────────────────────────────────

export interface Books { invoices: BookInvoice[]; payments: Payment[]; /** Not looked for a due date yet. */ unread: number }
export async function loadBooks(userId: number): Promise<Books> {
    const db = await database();
    const [all, choices, paid, sup] = await Promise.all([
        db.select().from(invoices).where(eq(invoices.userId, userId)), db.select().from(itemChoices).where(eq(itemChoices.userId, userId)),
        db.select().from(payments).where(eq(payments.userId, userId)), db.select().from(suppliers),
    ]);
    const rows = all.filter(r => r.extractedData && (r.status === "completed" || r.status === "review_needed") && (r.documentType === "invoice" || r.documentType === "credit_note"));
    const lines = new Map<number, Awaited<ReturnType<typeof getLineItemsOfInvoices>>>();
    for (const part of chunks(rows.map(r => r.id))) for (const l of await getLineItemsOfInvoices(part)) lines.set(l.invoiceId, [...(lines.get(l.invoiceId) ?? []), l]);
    const agreed = new Map(sup.map(s => [s.id, s.paymentDays])), decided = new Map(choices.filter(c => c.expense).map(c => [`${c.supplierKey}|${c.itemKey}`, c.expense as KindId]));
    // A supplier whose confirmed items are all of one kind probably sells the same again.
    const kinds = new Map<string, Set<string>>();
    for (const c of choices) if (c.expense) kinds.set(c.supplierKey, (kinds.get(c.supplierKey) ?? new Set()).add(c.expense));
    const names = new Map<string, Map<string, number>>(), printed = new Map<number, Printed>(), days = new Map<string, number[]>();
    let unread = 0;
    const out = rows.map(r => {
        const d = parse(r.extractedData), vat = normaliseVat(d.issuer?.vatNumber ?? d.supplierVatNumber), name = text(d.supplierName) ?? text(d.issuer?.name), key = supplierKeyOf(vat, name), date = normaliseDate(d.invoiceDate ?? r.invoiceDate);
        if (name) { const n = names.get(key) ?? new Map<string, number>(); n.set(name, (n.get(name) ?? 0) + 1); names.set(key, n); }
        if (r.printedTerms) { const p = parse(r.printedTerms) as Printed; printed.set(r.id, p); const n = p.date && date ? Math.round((Date.parse(p.date) - Date.parse(date)) / 86400000) : p.days; if (n !== null && n !== undefined && n > 0) days.set(key, [...(days.get(key) ?? []), n]); }
        else unread++;
        const held = !!cents(d.withholdingTax), only = kinds.get(key)?.size === 1 ? ([...kinds.get(key)!][0] as KindId) : null;
        const own: BookLine[] = (lines.get(r.id) ?? []).sort((a, b) => (a.lineNumber ?? 0) - (b.lineNumber ?? 0) || a.id - b.id).map(l => {
            const line = { id: l.id, description: l.description, code: l.supplierCode, erpCode: l.erpCode, net: cents(l.netAmount), vatRate: l.vatRate === null || l.vatRate === "" || !Number.isFinite(Number(l.vatRate)) ? null : Number(l.vatRate) };
            const sure = decided.get(`${key}|${itemKeyOf({ description: l.description, code: l.supplierCode })}`);
            const kind = sure ?? kindByWords(l.description) ?? only ?? (held ? "services" as const : l.erpCode ? "goods" as const : null);
            return { ...line, kind: kind && KIND_IDS.includes(kind) ? kind : null, how: sure ? "person" as const : kind ? "suggested" as const : null };
        });
        const invoice: BookInvoice & { supplierId: number | null; person: string | null } = {
            id: r.id, number: text(d.invoiceNumber) ?? r.invoiceNumber, date, supplierKey: key, supplier: name ?? (vat ? sup.find(s => normaliseVat(s.taxId) === vat)?.name ?? `ΑΦΜ ${vat}` : "Unknown supplier"), vatNumber: vat || null, currency: text(d.currency) ?? r.currency ?? "EUR", credit: (d.documentType ?? r.documentType) === "credit_note", approved: !!r.approvedAt,
            net: cents(d.subtotal), vat: cents(d.vatAmount), total: cents(d.totalAmount), withheld: cents(d.withholdingTax), iban: text(d.issuer?.banking?.iban) ?? text(d.issuer?.iban), due: { date: null, basis: null, days: null }, lines: own, supplierId: r.supplierId, person: r.dueDate,
        };
        return invoice;
    });
    for (const i of out) {
        const best = [...(names.get(i.supplierKey) ?? [])].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0], p = printed.get(i.id);
        if (best) i.supplier = best;
        i.due = dueOf({ date: i.date, person: i.person, printed: p?.date ?? null, terms: p?.days ?? null, agreed: (i.supplierId ? agreed.get(i.supplierId) : null) ?? null, usual: usualDays(days.get(i.supplierKey) ?? []) });
    }
    return { unread, invoices: out.map(({ supplierId: _s, person: _p, ...i }) => i), payments: paid.map(p => ({ id: p.id, invoiceId: p.invoiceId, date: p.paidOn, amount: p.cents, how: p.how === "cash" ? "cash" as const : "bank" as const })) };
}

// ── Items: the kind of expense and the group for the estimate ───────────────

export interface Item {
    supplierKey: string; supplier: string; itemKey: string; text: string; count: number; net: number; lastInvoice: number; approved: boolean;
    kind: KindId | null; kindHow: "person" | "words" | "meaning" | "supplier" | "product" | "tax" | null; kindLike: string | null;
    group: GroupId | "none" | null; groupHow: "person" | "words" | "meaning" | null;
}
export async function items(userId: number, books: Books, month?: string): Promise<{ items: Item[]; ready: boolean }> {
    const db = await database(), choices = await db.select().from(itemChoices).where(eq(itemChoices.userId, userId)), of = new Map(choices.map(c => [`${c.supplierKey}|${c.itemKey}`, c])), by = new Map<string, Item>();
    for (const i of books.invoices) {
        if (month && !i.date?.startsWith(month)) continue;
        for (const l of i.lines) {
            const itemKey = itemKeyOf(l), k = `${i.supplierKey}|${itemKey}`, c = of.get(k), old = by.get(k);
            if (old) { old.count++; old.net += (i.credit ? -1 : 1) * (l.net ?? 0); old.approved ||= i.approved; if (i.id > old.lastInvoice) old.lastInvoice = i.id; continue; }
            const kind = (c?.expense ?? l.kind) as KindId | null, words = kindByWords(l.description);
            const group = (c?.carbon ?? groupByWords(l.description)) as Item["group"];
            by.set(k, {
                supplierKey: i.supplierKey, supplier: i.supplier, itemKey, text: l.description || l.code || "No description", count: 1, net: (i.credit ? -1 : 1) * (l.net ?? 0), lastInvoice: i.id, approved: i.approved,
                kind, kindHow: c?.expense ? "person" : !kind ? null : kind === words ? "words" : l.erpCode && kind === "goods" ? "product" : i.withheld && kind === "services" ? "tax" : "supplier", kindLike: null, group, groupHow: c?.carbon ? "person" : group ? "words" : null,
            });
        }
    }
    const list = [...by.values()], open = list.filter(x => !x.kind || !x.group).slice(0, 300);
    let ready = true;
    if (open.length) try {
        // The rest by meaning: beside items that a person decided, and beside the description of each group.
        const examples = choices.filter(c => c.expense && c.itemText).slice(-400), v = await vectorsOf([...open.map(x => x.text), ...examples.map(c => c.itemText!), ...GROUP_IDS.map(g => GROUPS[g].about)]);
        ready = !!v;
        if (v) for (const x of open) {
            const own = v.get(clean(x.text));
            if (!own) continue;
            if (!x.kind) {
                let best = 0.7;
                for (const c of examples) { const s = closeness(own, v.get(clean(c.itemText))!); if (s > best) { best = s; x.kind = c.expense as KindId; x.kindHow = "meaning"; x.kindLike = c.itemText; } }
            }
            if (!x.group) {
                const near = GROUP_IDS.map(g => ({ g, s: closeness(own, v.get(clean(GROUPS[g].about))!) })).sort((a, b) => b.s - a.s);
                if (near[0].s >= 0.55 && near[0].s - near[1].s >= 0.02) { x.group = near[0].g; x.groupHow = "meaning"; }
            }
        }
    } catch (e: any) { ready = false; console.warn(`[Books] meaning: ${e?.message ?? e}`); }
    return { items: list.sort((a, b) => Number(!!a.kind) - Number(!!b.kind) || b.net - a.net), ready };
}

export async function choose(userId: number, list: { supplierKey: string; itemKey: string; text: string }[], change: { expense?: KindId | null; carbon?: GroupId | "none" | null }): Promise<void> {
    const db = await database(), have = new Map((await db.select().from(itemChoices).where(eq(itemChoices.userId, userId))).map(c => [`${c.supplierKey}|${c.itemKey}`, c]));
    for (const x of list) {
        const old = have.get(`${x.supplierKey}|${x.itemKey}`);
        if (!old && !change.expense && !change.carbon) continue;            // nothing to forget
        if (!old) await db.insert(itemChoices).values({ userId, supplierKey: x.supplierKey, itemKey: x.itemKey, itemText: x.text.slice(0, 1000), ...change });
        else if ((change.expense === undefined ? old.carbon && change.carbon === null && !old.expense : change.expense === null && !old.carbon)) await db.delete(itemChoices).where(eq(itemChoices.id, old.id));
        else await db.update(itemChoices).set(change).where(eq(itemChoices.id, old.id));
    }
}
