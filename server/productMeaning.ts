/**
 * productMeaning.ts — products that mean the same, although the words are different
 *
 *   1  the nearest products of our list, by the vectors in OptimusDB (searchIndex.ts)
 *   2  the nearest descriptions that somebody matched before: of any supplier, here or at another location
 *   3  the same item of the same supplier, chosen at another location
 *
 * Then the sizes are compared (shared/measures.ts), because "A3" and "A4" mean almost the same to
 * a model. Results are only suggestions: autoPick() never accepts them, whatever limit is set.
 */
import { and, desc, eq, inArray, isNotNull } from "drizzle-orm";
import { fit } from "@shared/measures";
import { invoiceLineItems, productMappings, suppliers, type Product } from "../drizzle/schema";
import { normaliseVat } from "./layoutTemplateRouter";
import { chunks, database } from "./productListDb";
import { normCode, normText, type Suggestion } from "./productMatching";
import { clean, LINES, nearestTo, PRODUCTS, vectorId } from "./searchIndex";
import { getSite, listSharedInvoices } from "./sharedInvoices";

/** Below the default limit for accepting (90), so that the number also says "please look". */
const MOST = 89;

export interface Chosen { erpCode: string; description: string; code: string; vat: string; supplier: string; /** Null: here. */ place: string | null; mappingId?: number }

/** Every item that a person or a certain rule matched to a product, here and at the other locations. */
export async function chosenBefore(others = true): Promise<Chosen[]> {
    const db = await database();
    const [pairs, sup] = await Promise.all([db.select().from(productMappings), db.select().from(suppliers)]);
    const of = new Map(sup.map(s => [s.id, s])), out: Chosen[] = pairs.map(m => ({ erpCode: m.erpCode, description: m.description ?? "", code: m.supplierCode, vat: normaliseVat(of.get(m.supplierId)?.taxId), supplier: of.get(m.supplierId)?.name ?? "", place: null, mappingId: m.id }));
    const site = getSite();
    if (site && others) try {
        for (const s of await listSharedInvoices()) if (s.siteId !== site.id) for (const l of s.lineItems) if (l.erpCode) out.push({ erpCode: l.erpCode, description: l.description ?? "", code: l.supplierCode ?? "", vat: normaliseVat(s.supplierVat), supplier: s.supplierName ?? "", place: s.siteName });
    } catch { /* without the other locations */ }
    return out;
}

export interface MeaningLine { code?: string | null; description?: string | null; unitPrice?: string | null }
export class MeaningMatcher {
    private byText = new Map<string, Product[]>();
    private byCode = new Map<string, Product>();
    private ids: { model: string; texts: Map<string, string>; chosen: Map<Chosen, string> } | null = null;
    constructor(list: Product[], private chosen: Chosen[]) {
        for (const p of list) if (p.active !== 0) {
            this.byCode.set(normCode(p.erpCode), p);
            const t = clean(p.description);
            if (t) this.byText.set(t, [...(this.byText.get(t) ?? []), p]);
        }
    }

    /** The place of each text among the vectors, worked out once for many lines. */
    private places(model: string) {
        if (this.ids?.model !== model) this.ids = { model, texts: new Map([...this.byText.keys()].map(t => [vectorId(model, t), t])), chosen: new Map(this.chosen.filter(c => c.description).map(c => [c, vectorId(model, c.description)])) };
        return this.ids;
    }

    /** `skip` leaves out one remembered choice: to measure how well its answer would be found without it. */
    async suggest(line: MeaningLine, vat: string | null, o: { skip?: number; others?: boolean } = {}): Promise<{ ready: boolean; list: Suggestion[] }> {
        const text = clean(line.description), best = new Map<string, Suggestion>(), chosen = this.chosen.filter(c => (o.skip === undefined || c.mappingId !== o.skip) && (o.others !== false || !c.place));
        const put = (code: string, similarity: number, method: Suggestion["method"], reason: string) => {
            const p = this.byCode.get(normCode(code));
            if (!p) return;                                     // the other location has a product that we don't have
            const f = fit(text, p.description), confidence = Math.min(MOST, Math.round(100 * similarity * f.factor)), old = best.get(p.erpCode);
            if (!old || old.confidence < confidence) best.set(p.erpCode, { erpCode: p.erpCode, description: p.description ?? "", confidence, method, reason });
        };
        let ready = true;
        if (text) {
            const products = await nearestTo(text, PRODUCTS, 40), lines = products && await nearestTo(text, LINES, 60);
            ready = !!products && !!lines;
            if (products && lines) {
                const { texts, chosen: at } = this.places(products.model);
                for (const n of products.near) for (const p of this.byText.get(texts.get(n.id) ?? "") ?? []) put(p.erpCode, n.similarity, "meaning", "Similar meaning");
                const before = new Map<string, Chosen[]>();
                for (const c of chosen) if (c.description) { const id = at.get(c)!; before.set(id, [...(before.get(id) ?? []), c]); }
                for (const n of lines.near) for (const c of before.get(n.id) ?? []) put(c.erpCode, n.similarity, "meaning", `You matched “${c.description}”${c.supplier ? ` of ${c.supplier}` : ""} to it`.replace("You matched", c.place ? `${c.place} matched` : "You matched"));
            }
        }
        // The same item of the same supplier, at another location.
        const code = normCode(line.code), plain = normText(line.description), votes = new Map<string, Map<string, number>>();
        if (vat) for (const c of chosen) if (c.place && c.vat === vat && (code ? normCode(c.code) === code : !normCode(c.code) && !!plain && normText(c.description) === plain)) {
            const v = votes.get(normCode(c.erpCode)) ?? new Map<string, number>();
            v.set(c.place, (v.get(c.place) ?? 0) + 1); votes.set(normCode(c.erpCode), v);
        }
        for (const [erp, places] of votes) {
            const p = this.byCode.get(erp);
            if (!p) continue;
            const said = [...places].map(([place, n]) => `${place} chose it ${n === 1 ? "once" : `${n} times`}`).join(", ");
            best.set(p.erpCode, { erpCode: p.erpCode, description: p.description ?? "", confidence: votes.size === 1 ? Math.max(88, best.get(p.erpCode)?.confidence ?? 0) : 75, method: "elsewhere", reason: `Same item of the same supplier: ${said}` });
        }
        return { ready, list: [...best.values()].sort((a, b) => b.confidence - a.confidence || a.erpCode.localeCompare(b.erpCode)) };
    }
}

/** What speaks for and against each suggestion, for the person who decides: sizes and the usual price. */
export async function withEvidence(line: MeaningLine, list: Suggestion[]): Promise<Suggestion[]> {
    if (!list.length) return list;
    const db = await database(), paid = new Map<string, number[]>(), price = Number(line.unitPrice);
    for (const part of chunks(list.map(s => s.erpCode))) for (const l of await db.select({ erpCode: invoiceLineItems.erpCode, price: invoiceLineItems.unitPrice }).from(invoiceLineItems)
        .where(and(inArray(invoiceLineItems.erpCode, part), inArray(invoiceLineItems.matchStatus, ["matched", "manual"]), isNotNull(invoiceLineItems.unitPrice))).orderBy(desc(invoiceLineItems.id)).limit(500)) {
        const n = Number(l.price), k = l.erpCode!;
        if (n > 0 && (paid.get(k)?.length ?? 0) < 15) paid.set(k, [...(paid.get(k) ?? []), n]);
    }
    return list.map(s => {
        const f = fit(line.description, s.description), before = (paid.get(s.erpCode) ?? []).sort((a, b) => a - b), usual = before[Math.floor(before.length / 2)];
        return { ...s, fits: f.fits, differs: f.differs, price: usual && price > 0 ? (price > usual * 1.5 ? "higher" : price < usual / 1.5 ? "lower" : "usual") : null };
    });
}

/** Both kinds of suggestions in one list. A product that both found keeps the better reason. */
export function merge(a: Suggestion[], b: Suggestion[], most: number): Suggestion[] {
    const out = new Map(a.map(s => [s.erpCode, s]));
    for (const s of b) if ((out.get(s.erpCode)?.confidence ?? -1) < s.confidence) out.set(s.erpCode, s);
    return [...out.values()].sort((x, y) => y.confidence - x.confidence || x.erpCode.localeCompare(y.erpCode)).slice(0, most);
}

/** Lines without a product that mean the same as this one: the clerk may want to match them, too. */
export async function similarLines(erpCode: string, list: Product[]) {
    const p = list.find(x => normCode(x.erpCode) === normCode(erpCode));
    if (!p?.description) return { ready: true, rows: [] };
    const got = await nearestTo(p.description, LINES, 80);
    if (!got) return { ready: false, rows: [] };
    const near = new Map(got.near.filter(n => n.similarity >= 0.65).map(n => [n.id, n.similarity])), db = await database();
    const open = await db.select().from(invoiceLineItems).where(eq(invoiceLineItems.matchStatus, "pending")).orderBy(desc(invoiceLineItems.id)).limit(5000);
    const rows = open.flatMap(l => { const s = near.get(vectorId(got.model, l.description ?? "")), f = fit(l.description, p.description); return s && !f.differs.length ? [{ lineItemId: l.id, invoiceId: l.invoiceId, description: l.description!, similarity: Math.round(100 * s) / 100 }] : []; });
    return { ready: true, rows: rows.sort((a, b) => b.similarity - a.similarity).slice(0, 10) };
}
