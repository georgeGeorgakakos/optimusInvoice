/**
 * priceCompare.ts — the same product at different suppliers
 *
 * Suppliers give a product different names and codes. Once their lines are matched to one ERP code,
 * their prices can be compared: the latest price of each supplier, per unit, after discounts, without VAT.
 */
import type { AskInvoice } from "./invoiceAnswers";
import { loadInvoices } from "./askRouter";
import { allProducts } from "./productListDb";
import { normCode } from "./productMatching";

const PIECE = new Set(["", "TEM", "TMX", "TEMAXIA", "PCS", "PC", "PIECE", "EA", "UNIT", "UNITS"]);
/** "ΤΕΜ." and "pcs" are the same unit. A price per kilo and one per box are not compared. */
export const unitOf = (u: string | null | undefined) => { const n = normCode(u).replace(/[^\p{L}\p{N}]/gu, ""); return PIECE.has(n) ? "" : n; };

export interface SupplierPrice { supplier: string; descriptions: string[]; locations: string[]; quantity: number; price: number; date: string; link: number | null; invoice: string | null }
export interface ProductPrices { erpCode: string; description: string; unit: string; suppliers: SupplierPrice[]; lowest: number; highest: number; /** For what was bought in the last 12 months. */ saving: number }

export function comparePrices(invoices: AskInvoice[], names: Map<string, string>, today: string): ProductPrices[] {
    const year = new Date(Date.parse(today) - 365 * 86400000).toISOString().slice(0, 10), seen = new Set<string>(), by = new Map<string, { erpCode: string; unit: string; of: Map<string, SupplierPrice> }>();
    for (const i of [...invoices].sort((a, b) => (a.date ?? "").localeCompare(b.date ?? ""))) {
        if (i.credit || !i.date || i.date < year || i.currency !== "EUR" || !i.supplier) continue;
        if (i.key) { if (seen.has(i.key)) continue; seen.add(i.key); }
        for (const l of i.lines) {
            if (!l.erpCode) continue;
            const price = l.amount !== null && l.quantity ? l.amount / l.quantity : l.price;
            if (price === null || !(price > 0)) continue;
            const unit = unitOf(l.unit), k = `${normCode(l.erpCode)}|${unit}`, p = by.get(k) ?? { erpCode: l.erpCode, unit, of: new Map<string, SupplierPrice>() }, old = p.of.get(i.supplier);
            const s: SupplierPrice = { supplier: i.supplier, descriptions: old?.descriptions ?? [], locations: old?.locations ?? [], quantity: (old?.quantity ?? 0) + (l.quantity ?? 0), price: Math.round(price * 10000) / 10000, date: i.date, link: i.link, invoice: i.number };
            if (l.description && !s.descriptions.includes(l.description)) s.descriptions.push(l.description);
            if (i.location && !s.locations.includes(i.location)) s.locations.push(i.location);
            p.of.set(i.supplier, s); by.set(k, p);
        }
    }
    return [...by.values()].filter(p => p.of.size > 1).map(p => {
        const suppliers = [...p.of.values()].sort((a, b) => a.price - b.price || a.supplier.localeCompare(b.supplier, "el")), lowest = suppliers[0].price;
        return { erpCode: p.erpCode, description: names.get(normCode(p.erpCode)) ?? suppliers[0].descriptions[0] ?? "", unit: p.unit, suppliers, lowest, highest: suppliers[suppliers.length - 1].price, saving: Math.round(100 * suppliers.reduce((s, x) => s + (x.price - lowest) * x.quantity, 0)) / 100 };
    }).sort((a, b) => b.saving - a.saving || a.erpCode.localeCompare(b.erpCode));
}

export async function pricesBySupplier(userId: number) {
    const { rows, note } = await loadInvoices(userId), names = new Map((await allProducts()).map(p => [normCode(p.erpCode), p.description ?? ""])), lines = rows.flatMap(r => r.lines);
    return { products: comparePrices(rows, names, new Date().toISOString().slice(0, 10)), matched: lines.filter(l => l.erpCode).length, lines: lines.length, note };
}
