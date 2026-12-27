/**
 * approvalsDb.ts — the invoices that wait for approval, and approving many of them at once
 *
 * "Submit for approval" can be pressed more than once. Such requests are one row here, and are decided together.
 */
import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { approvals, invoices, suppliers } from "../drizzle/schema";
import { actionFor, parseData } from "./actionNeeded";
import { getDb } from "./db";
import { createNotification, decideApproval, getInvoiceById, getLineItemsOfInvoices, updateInvoiceStatus } from "./invoiceDb";
import { approveAndShare, findDuplicates, getSite, invoiceKey } from "./sharedInvoices";

const mine = (user: number) => and(eq(approvals.status, "pending"), sql`(${approvals.assignedToId} = ${user} OR ${approvals.assignedToId} IS NULL)`);
const some = <T>(list: T[], n = 500) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));
async function database() { const db = await getDb(); if (!db) throw new Error("Database not available"); return db; }

const keyOf = (r: { extractedData?: string | null; invoiceNumber?: string | null; invoiceDate?: unknown }) => { const d = parseData(r.extractedData); return invoiceKey(d.issuer?.vatNumber ?? d.supplierVatNumber, d.invoiceNumber ?? r.invoiceNumber, d.invoiceDate ?? r.invoiceDate); };
/** The invoices that were approved here, by supplier, number and date. */
async function approvedKeys(): Promise<Map<string, number>> {
    const rows = await (await database()).select({ id: invoices.id, extractedData: invoices.extractedData, invoiceNumber: invoices.invoiceNumber, invoiceDate: invoices.invoiceDate }).from(invoices).where(isNotNull(invoices.approvedAt));
    const out = new Map<string, number>(); for (const r of rows) { const k = keyOf(r); if (k) out.set(k, r.id); } return out;
}

export interface Waiting { approvalId: number; invoiceId: number; step: number; requests: number; comment: string | null; createdAt: Date; documentType: string; number: string | null; date: string | null; supplier: string | null; total: number | null; currency: string; /** What a person should look at first. */ open: string[]; /** Lines without a product. */ unmatched: number; duplicateOf: number | null }
export async function waitingApprovals(user: number): Promise<Waiting[]> {
    const db = await database(), rows = await db.select().from(approvals).where(mine(user)), first = new Map<number, { a: (typeof rows)[number]; n: number }>();
    for (const a of rows.sort((x, y) => y.id - x.id)) { const f = first.get(a.invoiceId); if (f) f.n++; else first.set(a.invoiceId, { a, n: 1 }); }
    const ids = [...first.keys()], found = [], lines = new Map<number, any[]>();
    for (const part of some(ids)) { found.push(...await db.select().from(invoices).where(inArray(invoices.id, part))); for (const l of await getLineItemsOfInvoices(part)) lines.set(l.invoiceId, [...(lines.get(l.invoiceId) ?? []), l]); }
    const names = new Map((await db.select({ id: suppliers.id, name: suppliers.name }).from(suppliers)).map(s => [s.id, s.name])), done = await approvedKeys(), num = (v: unknown) => { const n = Number(v); return v !== null && v !== undefined && v !== "" && Number.isFinite(n) ? n : null; };
    return found.map(r => {
        const { a, n } = first.get(r.id)!, d = parseData(r.extractedData), own = lines.get(r.id) ?? [], todo = actionFor(r as any, own), key = keyOf(r), same = key ? done.get(key) : undefined, text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
        const open = !todo ? [] : r.status === "failed" ? ["Reading or posting failed"] : r.status === "pending" ? ["Not read yet"] : todo.facts.filter(f => f.state !== "found").map(f => (f.state === "missing" ? `${f.label} is missing` : f.note ?? `Check ${f.label}`));
        if (r.status === "queued" || r.status === "processing") open.push("Is being read");
        return { approvalId: a.id, invoiceId: r.id, step: a.step, requests: n, comment: a.comment, createdAt: a.createdAt, documentType: r.documentType, number: text(d.invoiceNumber) ?? r.invoiceNumber, date: text(d.invoiceDate)?.slice(0, 10) ?? null, supplier: text(d.issuer?.name) ?? text(d.supplierName) ?? names.get(r.supplierId ?? 0) ?? null,
            total: num(d.totalAmount) ?? num(r.totalAmount), currency: d.currency ?? r.currency ?? "EUR", open: [...new Set(open)], unmatched: own.filter(l => l.matchStatus === "pending" || l.matchStatus === "failed").length, duplicateOf: same && same !== r.id ? same : null };
    }).sort((x, y) => y.approvalId - x.approvalId);
}
export async function waitingCount(user: number): Promise<number> {
    const [r] = await (await database()).select({ n: sql<number>`COUNT(DISTINCT ${approvals.invoiceId})` }).from(approvals).innerJoin(invoices, eq(approvals.invoiceId, invoices.id)).where(mine(user));
    return Number(r?.n ?? 0);
}
export const isWaiting = async (invoice: number) => (await (await database()).select({ id: approvals.id }).from(approvals).where(and(eq(approvals.invoiceId, invoice), eq(approvals.status, "pending"))).limit(1)).length > 0;
/** Every open request of this invoice gets the same answer. */
export async function decideAll(invoice: number, status: "approved" | "rejected", comment: string): Promise<number> {
    const rows = await (await database()).select({ id: approvals.id }).from(approvals).where(and(eq(approvals.invoiceId, invoice), eq(approvals.status, "pending")));
    for (const r of rows) await decideApproval(r.id, status, comment); return rows.length;
}

/** One after the other. An invoice that can't be approved doesn't stop the others. */
export async function approveMany(user: number, ids: number[], clerk: string | null, comment: string) {
    const approved: number[] = [], names: string[] = [], skipped: { invoiceId: number; why: string }[] = [], done = await approvedKeys(), site = getSite(), allowed = new Set((await (await database()).select({ id: approvals.invoiceId }).from(approvals).where(mine(user))).map(r => r.id));
    for (const id of [...new Set(ids)]) try {
        const row = await getInvoiceById(id), no = (why: string) => { skipped.push({ invoiceId: id, why }); };
        if (!row || !allowed.has(id)) { no("It is not waiting for approval any more"); continue; }
        if (row.status === "queued" || row.status === "processing") { no("It is being read"); continue; }
        if (row.status === "pending" || !row.extractedData) { no("It was not read yet"); continue; }
        const key = keyOf(row), same = key ? done.get(key) : undefined;
        if (same && same !== id) { no(`The same invoice was already approved: #${same}`); continue; }
        const there = site ? await findDuplicates(row) : null;
        if (there?.length) { no(`Already approved at ${[...new Set(there.map(d => d.siteName))].join(", ")}`); continue; }
        await decideAll(id, "approved", comment); await updateInvoiceStatus(id, "completed"); await approveAndShare(id, clerk);
        const label = parseData(row.extractedData).invoiceNumber || row.invoiceNumber || `#${id}`;
        names.push(String(label));
        if (key) done.set(key, id); approved.push(id);
    } catch (e: any) { skipped.push({ invoiceId: id, why: e?.message ?? String(e) }); }
    // One message for all of them.
    if (approved.length) await createNotification(user, "approval_granted", approved.length === 1 ? `Invoice ${names[0]} approved` : `${approved.length} invoices approved`, comment || names.join(", ").slice(0, 500), approved.length === 1 ? approved[0] : undefined);
    return { approved, skipped };
}
