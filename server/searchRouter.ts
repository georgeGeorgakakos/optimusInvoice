/** searchRouter.ts — finds invoices of this and the other locations: first by words, then by meaning. */
import { z } from "zod";
import { match, parts, terms, type FieldKey, type Reason, type SearchDoc, type SearchLine } from "@shared/search";
import { protectedProcedure, router } from "./_core/trpc";
import { getInvoicesByUserId, getLineItemsOfInvoices } from "./invoiceDb";
import { normaliseVat } from "./layoutTemplateRouter";
import { meaning, similar, vectorId } from "./searchIndex";
import { getSite, listSharedInvoices, normaliseDate } from "./sharedInvoices";

export interface Found {
    /** Null for an invoice of another location, which has `shared` instead. */ id: number | null; shared: string | null;
    number: string | null; date: string | null; supplier: string | null; location: string | null; total: number | null; currency: string; file: string | null;
    kind: "words" | "meaning"; similarity: number | null; why: Reason[];
}
type Doc = SearchDoc & Pick<Found, "id" | "shared" | "currency"> & { total: number | null };

const s = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : typeof v === "number" ? String(v) : null);
const n = (v: unknown): number | null => { const x = v === null || v === undefined || v === "" ? NaN : Number(v); return Number.isFinite(x) ? x : null; };
const some = (list: (number | null)[]) => list.filter((x): x is number => x !== null && x !== 0);

async function load(userId: number): Promise<{ docs: Doc[]; note: string | null }> {
    const own = await getInvoicesByUserId(userId), lines = new Map<number, SearchLine[]>(), site = getSite();
    for (let at = 0; at < own.length; at += 500) for (const l of await getLineItemsOfInvoices(own.slice(at, at + 500).map(r => r.id))) {
        const list = lines.get(l.invoiceId) ?? [];
        list.push({ n: l.lineNumber ?? list.length + 1, code: l.supplierCode, erpCode: l.erpCode, description: l.description });
        lines.set(l.invoiceId, list);
    }
    for (const list of lines.values()) list.sort((a, b) => a.n - b.n);
    const docs: Doc[] = own.map(r => {
        let d: any = {};
        try { d = JSON.parse(r.extractedData || "{}") ?? {}; } catch { /* the columns only */ }
        const total = n(d.totalAmount) ?? n(r.totalAmount);
        return {
            id: r.id, shared: null, number: s(d.invoiceNumber) ?? s(r.invoiceNumber) ?? s(d.cmrNumber) ?? s(d.documentNumber), mark: s(d.mark), supplier: s(d.issuer?.name) ?? s(d.supplierName) ?? s(r.supplierName), customer: s(d.recipient?.name) ?? s(d.customerName),
            vats: [normaliseVat(d.issuer?.vatNumber ?? d.supplierVatNumber), normaliseVat(d.recipient?.vatNumber ?? d.customerVatNumber)].filter(Boolean), date: normaliseDate(d.invoiceDate ?? r.invoiceDate),
            amounts: some([n(d.subtotal), n(d.vatAmount), total, n(d.payableAmount), n(d.withholdingTax)]), total, currency: s(d.currency) ?? r.currency ?? "EUR", location: site?.name ?? null,
            file: r.pdfFileKey?.split("/").pop()?.replace(/^\d{13}-/, "") ?? null, status: r.status.replace(/_/g, " "), uploader: r.uploaderName,
            lines: lines.get(r.id) ?? (Array.isArray(d.lineItems) ? d.lineItems.map((l: any, i: number) => ({ n: i + 1, code: s(l?.supplierCode), erpCode: null, description: s(l?.description) })) : []),
        };
    });
    let note: string | null = null;
    if (site) try {
        for (const x of await listSharedInvoices()) if (x.siteId !== site.id) docs.push({
            id: null, shared: x._id, number: x.invoiceNumber, mark: null, supplier: x.supplierName, customer: null, vats: x.supplierVat ? [x.supplierVat] : [], date: x.invoiceDate, amounts: some([n(x.netAmount), n(x.vatAmount), n(x.totalAmount)]),
            total: n(x.totalAmount), currency: x.currency || "EUR", location: x.siteName, file: null, status: "approved", uploader: x.approvedBy, lines: x.lineItems.map((l, i) => ({ n: i + 1, code: l.supplierCode, erpCode: l.erpCode, description: l.description })),
        });
    } catch { note = "The other locations could not be reached. Only invoices of this location were searched."; }
    return { docs, note };
}

/** Somebody who types starts a search with each letter: the invoices are loaded once in a few seconds. */
const cache = new Map<number, { at: number; data: ReturnType<typeof load> }>();
function loaded(userId: number) {
    const c = cache.get(userId);
    if (c && Date.now() - c.at < 4000) return c.data;
    const data = load(userId);
    cache.set(userId, { at: Date.now(), data });
    data.catch(() => cache.delete(userId));
    return data;
}

const LIMIT = 200, SIMILAR = 20;
const show = (d: Doc, more: Pick<Found, "kind" | "similarity" | "why">): Found => ({ id: d.id, shared: d.shared, number: d.number, date: d.date, supplier: d.supplier, location: d.location, total: d.total, currency: d.currency, file: d.file, ...more });

export async function findInvoices(query: string, userId: number, fresh = false) {
    if (fresh) cache.delete(userId);
    const { docs, note } = await loaded(userId), asked = terms(query), words: { d: Doc; score: number; why: Reason[] }[] = [], rest: Doc[] = [];
    for (const d of docs) { const m = match(asked, d); if (m) words.push({ d, ...m }); else rest.push(d); }
    words.sort((a, b) => b.score - a.score || (b.d.date ?? "").localeCompare(a.d.date ?? "") || (b.d.id ?? 0) - (a.d.id ?? 0));

    const { fixed, free } = parts(asked, docs), alike: { d: Doc; similarity: number; why: Reason[] }[] = [];
    if (free && rest.length) try {
        const near = await similar(free);
        if (near?.of.size) for (const d of rest) {
            const base = fixed.length ? match(fixed, d) : { why: [] as Reason[] };
            if (!base) continue;
            let best: { l: SearchLine; similarity: number } | null = null;
            for (const l of d.lines) { const x = l.description ? near.of.get(vectorId(near.model, l.description)) : undefined; if (x !== undefined && (!best || x > best.similarity)) best = { l, similarity: x }; }
            if (best) alike.push({ d, similarity: best.similarity, why: [{ field: "line" as FieldKey, text: best.l.description!, line: best.l.n }, ...base.why] });
        }
        alike.sort((a, b) => b.similarity - a.similarity || (b.d.date ?? "").localeCompare(a.d.date ?? ""));
    } catch (e: any) { console.warn(`[Search] meaning: ${e?.message ?? e}`); }       // the words are still found
    const results = [
        ...words.slice(0, LIMIT).map(w => show(w.d, { kind: "words", similarity: null, why: w.why })),
        ...alike.slice(0, SIMILAR).map(a => show(a.d, { kind: "meaning", similarity: Math.round(a.similarity * 100) / 100, why: a.why })),
    ];
    return { results, count: words.length, searched: docs.length, note, meaning: { ...meaning(), used: !!free }, sharing: !!getSite() };
}

export const searchRouter = router({
    find: protectedProcedure.input(z.object({ q: z.string().trim().min(1).max(200) })).query(({ input, ctx }) => findInvoices(input.q, ctx.user.id)),
});
