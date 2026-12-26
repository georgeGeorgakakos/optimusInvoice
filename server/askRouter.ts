/** askRouter.ts — questions about invoices: understand, load the data, calculate. */
import { eq } from "drizzle-orm";
import { z } from "zod";
import { invoices } from "../drizzle/schema";
import { checkPlan, fold, grounded, inName, purpose, understand, type Plan } from "@shared/ask";
import { protectedProcedure, router } from "./_core/trpc";
import { getDb } from "./db";
import { getLineItemsOfInvoices } from "./invoiceDb";
import { answer, type AskInvoice } from "./invoiceAnswers";
import { normaliseVat } from "./layoutTemplateRouter";
import { getSite, invoiceKey, listSharedInvoices, normaliseDate } from "./sharedInvoices";

const n = (v: unknown): number | null => { const x = v === null || v === undefined || v === "" ? NaN : Number(v); return Number.isFinite(x) ? x : null; };
const t = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

/** Every invoice that was read here, and the approved ones of the other locations. */
export async function loadInvoices(userId: number): Promise<{ rows: AskInvoice[]; note: string | null }> {
    const db = await getDb();
    if (!db) throw new Error("Database not available");
    const own = (await db.select().from(invoices).where(eq(invoices.userId, userId))).filter(r => r.extractedData && (r.status === "completed" || r.status === "review_needed") && (r.documentType === "invoice" || r.documentType === "credit_note"));
    const lines = new Map<number, Awaited<ReturnType<typeof getLineItemsOfInvoices>>>();
    for (let at = 0; at < own.length; at += 500) for (const l of await getLineItemsOfInvoices(own.slice(at, at + 500).map(r => r.id))) lines.set(l.invoiceId, [...(lines.get(l.invoiceId) ?? []), l]);
    const site = getSite();
    const vats = new Map<AskInvoice, string>();
    const rows: AskInvoice[] = own.map(r => {
        let d: any = {};
        try { d = JSON.parse(r.extractedData!); } catch { /* the columns only */ }
        const number = t(d.invoiceNumber) ?? r.invoiceNumber, date = normaliseDate(d.invoiceDate ?? r.invoiceDate);
        const row: AskInvoice = {
            id: r.id, link: r.id, key: invoiceKey(d.issuer?.vatNumber ?? d.supplierVatNumber, number, date), number, date, supplier: t(d.supplierName) ?? t(d.issuer?.name), location: site?.name ?? null,
            net: n(d.subtotal), vat: n(d.vatAmount), total: n(d.totalAmount), currency: t(d.currency) ?? r.currency ?? "EUR", credit: (d.documentType ?? r.documentType) === "credit_note", approved: !!r.approvedAt, arrived: new Date(r.createdAt).toISOString(),
            lines: (lines.get(r.id) ?? []).map(l => ({ code: l.supplierCode, description: l.description, erpCode: l.erpCode, unit: l.unit, quantity: n(l.quantity), price: n(l.unitPrice), amount: n(l.netAmount) })),
        };
        vats.set(row, normaliseVat(d.issuer?.vatNumber ?? d.supplierVatNumber));
        return row;
    });
    let note: string | null = null;
    if (site) try {
        for (const s of await listSharedInvoices()) if (s.siteId !== site.id) {
            const row: AskInvoice = {
            id: -s.invoiceId, link: null, key: s.key, number: s.invoiceNumber, date: s.invoiceDate, supplier: s.supplierName, location: s.siteName, net: n(s.netAmount), vat: n(s.vatAmount), total: n(s.totalAmount),
            currency: s.currency || "EUR", credit: s.documentType === "credit_note", approved: true, arrived: s.approvedAt,
            lines: s.lineItems.map(l => ({ code: l.supplierCode, description: l.description, erpCode: l.erpCode, unit: l.unit, quantity: n(l.quantity), price: n(l.unitPrice), amount: n(l.netAmount) })),
            };
            rows.push(row);
            vats.set(row, normaliseVat(s.supplierVat));
        }
    } catch { note = "The other locations could not be reached. Only invoices of this location are counted."; }
    // A name is not always read in the same way. The VAT number says that it is one supplier.
    const known = new Map<string, Map<string, number>>();
    for (const r of rows) { const v = vats.get(r); if (v && r.supplier) { const m = known.get(v) ?? new Map(); m.set(r.supplier, (m.get(r.supplier) ?? 0) + 1); known.set(v, m); } }
    for (const r of rows) { const m = known.get(vats.get(r) || ""); if (m) r.supplier = [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0]; else if (!r.supplier && vats.get(r)) r.supplier = `ΑΦΜ ${vats.get(r)}`; }
    return { rows, note };
}

const names = (rows: (string | null)[]) => [...new Set(rows.filter((x): x is string => !!x))].sort((a, b) => a.localeCompare(b, "el"));
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

export async function askInvoices(input: { question?: string; plan?: unknown }, userId: number) {
    const { rows, note } = await loadInvoices(userId), suppliers = names(rows.map(r => r.supplier)), locations = names(rows.map(r => r.location)), day = today();
    let plan: Plan, by: "rules" | "model" | "person" = "person", unknown: string[] = [], cannot: string[] = [], seconds: number | null = null;
    if (input.plan) plan = checkPlan(input.plan, suppliers, locations);
    else {
        const got = understand(input.question!, day, suppliers, locations);
        // "What can you do for me?" is no question about invoices. It must never get an amount as its answer.
        const words = new Set(rows.flatMap(r => r.lines.flatMap(l => fold(`${l.description ?? ""} ${l.code ?? ""}`).split(/[^\p{L}\p{N}]+/u))));
        const why = purpose(input.question!, got, w => suppliers.some(s => inName(w, s)) || w.length > 2 && [...words].some(x => x.startsWith(w.length > 5 ? w.slice(0, -2) : w)));
        if (why !== "answer") return { kind: why, greek: /[α-ω]/.test(fold(input.question!)), supplier: suppliers[0] ?? null };
        [plan, by, unknown, cannot] = [got.plan, "rules", got.unknown, got.cannot];
        if (unknown.length) try {       // only then the model, which needs some seconds
            const { callService } = await import("./layoutTemplateRouter");
            const answered = await callService<{ plan: Record<string, unknown>; seconds: number }>("question", { question: input.question, today: day, suppliers: suppliers.slice(0, 60) }, 200000);
            const theirs = grounded(input.question!, checkPlan(answered.plan, suppliers, locations)), before = JSON.stringify(plan);
            // Dates, names and limits that the rules recognised are certain. The model fills in the rest.
            plan = checkPlan({
                ...theirs, what: got.clear ? plan.what : theirs.what, amount: got.clear && plan.amount !== "net" ? plan.amount : theirs.amount, supplier: plan.supplier ?? theirs.supplier, location: plan.location, product: plan.product ?? theirs.product, from: plan.from ?? (plan.to ? null : theirs.from), to: plan.to ?? (plan.from ? null : theirs.to),
                min: plan.min ?? theirs.min, max: plan.max ?? theirs.max, olderThan: plan.olderThan, status: plan.status !== "any" ? plan.status : theirs.status, by: plan.by !== "none" ? plan.by : theirs.by, limit: plan.limit ?? theirs.limit, order: plan.order,
            }, suppliers, locations);
            [by, unknown, seconds] = ["model", JSON.stringify(plan) === before ? unknown : [], answered.seconds];
        } catch (e: any) { console.warn(`[Ask] model: ${e?.message ?? e}`); }
    }
    const got = answer(plan, rows, day);
    if (note) got.notes.unshift(note);
    return { kind: "answer" as const, plan, by, unknown, cannot, seconds, answer: got, suppliers, locations, all: rows.length };
}

export const askRouter = router({
    question: protectedProcedure
        .input(z.object({ question: z.string().trim().min(2).max(500).optional(), plan: z.record(z.string(), z.unknown()).optional() }).refine(v => v.question || v.plan, "Write a question."))
        .mutation(({ input, ctx }) => askInvoices(input, ctx.user.id)),
});
