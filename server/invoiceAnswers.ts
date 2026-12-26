/**
 * invoiceAnswers.ts — calculates the answer to a plan (shared/ask.ts)
 *
 * Plain arithmetic on the app's own data: no model takes part, so the same plan always gives
 * the same answer. What could not be counted is said in `notes`.
 */
import { BY, fold, type Plan } from "@shared/ask";

export interface AskLine { code: string | null; description: string | null; erpCode: string | null; unit?: string | null; quantity: number | null; price: number | null; amount: number | null }
export interface AskInvoice {
    id: number; /** Null for an invoice of another location. */ link: number | null; key: string | null; number: string | null; date: string | null; supplier: string | null; location: string | null;
    net: number | null; vat: number | null; total: number | null; currency: string; credit: boolean; approved: boolean; arrived: string; lines: AskLine[];
}
export interface Group { label: string; currency: string; value: number; count: number }
export interface PriceRow { product: string; supplier: string | null; currency: string; before: number | null; now: number; change: number | null; date: string; invoice: string | null; link: number | null }
export interface Answer {
    unit: "money" | "count" | "quantity"; totals: { currency: string; value: number }[]; groups: Group[]; prices: PriceRow[];
    invoices: Omit<AskInvoice, "lines" | "key">[]; count: number; notes: string[];
}
const LIST = 500;
const cents = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const plural = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
const words = (t: string | null) => fold(t ?? "").split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** Every word of the question starts a word of the line, or it is its code. */
export function isProduct(line: AskLine, want: string): boolean {
    const asked = words(want), code = (c: string | null) => words(c).join(""), all = asked.join("");
    if (!asked.length) return false;
    if (code(line.code) === all || code(line.erpCode) === all) return true;
    const own = words(line.description), root = (w: string) => (w.length > 5 ? w.slice(0, -2) : w);
    return asked.every(a => own.some(o => o.startsWith(root(a))));
}

export function answer(plan: Plan, all: AskInvoice[], today: string): Answer {
    const notes: string[] = [], seen = new Set<string>();
    let twice = 0, undated = 0, empty = 0, noLines = 0;
    const dated = !!(plan.from || plan.to) || plan.by === "month" || plan.what === "prices" || plan.what === "price_changes" || plan.order === "newest" || plan.order === "oldest";
    const valueOf = (i: AskInvoice) => i[plan.amount];
    const rows = all.filter(i => {
        if (plan.supplier && i.supplier !== plan.supplier || plan.location && i.location !== plan.location) return false;
        if (plan.status === "approved" && !i.approved || plan.status === "open" && i.approved) return false;
        if (plan.olderThan !== null && Date.parse(today) - Date.parse(i.arrived.slice(0, 10)) <= plan.olderThan * 86400000) return false;
        const v = valueOf(i);
        if (plan.min !== null && (v === null || v < plan.min) || plan.max !== null && (v === null || v > plan.max)) return false;
        // The change of a price needs the price before the period.
        if (plan.from && i.date && i.date < plan.from && plan.what !== "price_changes" || plan.to && i.date && i.date > plan.to) return false;
        if (plan.product && !i.lines.some(l => isProduct(l, plan.product!))) return false;
        if (dated && !i.date) { undated++; return false; }
        if (i.key) { if (seen.has(i.key)) { twice++; return false; } seen.add(i.key); }
        return true;
    });
    const pieces = rows.flatMap(i => i.lines.filter(l => !plan.product || isProduct(l, plan.product)).map(l => ({ i, l })));
    const sign = (i: AskInvoice) => (i.credit ? -1 : 1);
    const bare = (i: AskInvoice): Answer["invoices"][number] => { const { lines: _l, key: _k, ...rest } = i; return rest; };
    const out: Answer = { unit: "money", totals: [], groups: [], prices: [], invoices: [], count: rows.length, notes };

    // ── Prices ──
    if (plan.what === "prices" || plan.what === "price_changes") {
        const by = new Map<string, { i: AskInvoice; l: AskLine }[]>();
        for (const x of pieces) if (x.l.price !== null && x.l.price > 0 && !x.i.credit) {
            const k = `${x.i.supplier}|${x.i.currency}|${words(x.l.code).join("") || words(x.l.description).join(" ")}`;
            by.set(k, [...(by.get(k) ?? []), x]);
        }
        for (const list of by.values()) {
            list.sort((a, b) => a.i.date!.localeCompare(b.i.date!) || a.i.id - b.i.id);
            const row = (at: number): PriceRow => {
                const { i, l } = list[at], before = at ? list[at - 1].l.price! : null;
                return { product: l.description || l.code || "No description", supplier: i.supplier, currency: i.currency, before, now: l.price!, change: before ? l.price! / before - 1 : null, date: i.date!, invoice: i.number, link: i.link };
            };
            for (let at = 0; at < list.length; at++) {
                const r = row(at);
                if (plan.what === "prices" || r.change !== null && Math.abs(r.change) >= 0.005 && (!plan.from || r.date >= plan.from)) out.prices.push(r);
            }
        }
        out.prices.sort(plan.what === "prices" ? (a, b) => b.date.localeCompare(a.date) : (a, b) => (plan.order === "least" ? a.change! - b.change! : b.change! - a.change!));
        out.prices = out.prices.slice(0, plan.limit ?? 100);
        out.count = new Set(out.prices.map(p => p.invoice)).size;
    } else {
        // ── Amounts, numbers and quantities ──
        const byLine = plan.what === "quantity" || plan.by === "product" || !!plan.product && plan.what !== "list" && plan.what !== "count";
        if (byLine && plan.what !== "quantity" && plan.amount !== "net") notes.push("Amounts of single products are without VAT.");
        interface Piece { i: AskInvoice; label: string; value: number }
        const label = (i: AskInvoice, l?: AskLine) =>
            plan.by === "month" ? i.date!.slice(0, 7) : plan.by === "supplier" ? i.supplier ?? "Unknown supplier" : plan.by === "location" ? i.location ?? "This location" : plan.by === "product" ? l?.description || l?.code || "No description" : "";
        const list: Piece[] = [];
        if (plan.what === "count") for (const i of rows) {
            // An invoice with two lines of the same product counts once for it.
            const of = plan.by === "product" ? new Map(i.lines.filter(l => !plan.product || isProduct(l, plan.product)).map(l => [fold(label(i, l)), label(i, l)])).values() : [label(i)];
            for (const l of of) list.push({ i, label: l, value: 1 });
        }
        else if (byLine) for (const { i, l } of pieces) {
            const v = plan.what === "quantity" ? l.quantity : l.amount;
            if (v === null) { empty++; continue; }
            list.push({ i, label: label(i, l), value: sign(i) * v });
        } else for (const i of rows) {
            const v = valueOf(i);
            if (v === null) { empty++; continue; }
            list.push({ i, label: label(i), value: sign(i) * v });
        }
        if (byLine) noLines = rows.filter(i => !i.lines.length).length;
        out.unit = plan.what === "count" ? "count" : plan.what === "quantity" ? "quantity" : "money";
        const cur = (i: AskInvoice) => (out.unit === "money" ? i.currency : "");
        const totals = new Map<string, { value: number; ids: Set<AskInvoice> }>(), groups = new Map<string, Group & { ids: Set<AskInvoice> }>();
        for (const p of list) {
            const c = cur(p.i), t = totals.get(c) ?? { value: 0, ids: new Set() }, k = `${fold(p.label)}|${c}`, g = groups.get(k) ?? { label: p.label, currency: c, value: 0, count: 0, ids: new Set<AskInvoice>() };
            t.value += p.value; t.ids.add(p.i); totals.set(c, t);
            g.value += p.value; g.ids.add(p.i); groups.set(k, g);
        }
        const mean = plan.what === "average", round = (v: number) => (out.unit === "money" ? cents(v) : Math.round(v * 1000) / 1000);
        out.totals = [...totals].map(([currency, t]) => ({ currency, value: round(mean ? t.value / t.ids.size : plan.what === "count" ? t.ids.size : t.value) })).sort((a, b) => b.value - a.value);
        if (plan.by !== "none") {
            out.groups = [...groups.values()].map(g => ({ label: g.label, currency: g.currency, value: round(mean ? g.value / g.ids.size : g.value), count: g.ids.size }));
            if (plan.by !== "month") notes.push(`${plural(new Set(out.groups.map(g => fold(g.label))).size, BY[plan.by].replace("By ", ""))} in total.`);
            out.groups.sort(plan.by === "month" && !plan.limit ? (a, b) => a.label.localeCompare(b.label) : (a, b) => (plan.order === "least" ? a.value - b.value : b.value - a.value));
            const n = plan.limit ?? 100;
            if (out.groups.length > n) { notes.push(`Only ${n} of ${out.groups.length} ${BY[plan.by].replace("By ", "")}s are shown. The total counts all.`); out.groups = out.groups.slice(0, n); }
        }
        if (out.totals.length > 1) notes.push("Different currencies are not added together.");
        if (rows.some(i => i.credit) && out.unit !== "count") notes.push("Credit notes are subtracted.");
    }
    const sorted = [...rows].sort((a, b) => plan.order === "oldest" ? (a.date ?? "").localeCompare(b.date ?? "") || a.id - b.id : plan.order === "newest" ? (b.date ?? "").localeCompare(a.date ?? "") || b.id - a.id : plan.what === "list" && plan.limit && plan.olderThan === null ? (plan.order === "least" ? 1 : -1) * ((valueOf(a) ?? 0) - (valueOf(b) ?? 0)) : (b.date ?? "").localeCompare(a.date ?? "") || b.id - a.id);
    const shown = plan.what === "list" && plan.limit ? plan.limit : LIST;
    out.invoices = (plan.what === "price_changes" ? sorted.filter(i => out.prices.some(p => p.link === i.link && p.invoice === i.number)) : sorted).slice(0, shown).map(bare);
    if (rows.length > LIST && shown === LIST) notes.push(`The list shows ${LIST} of ${rows.length} invoices. The calculation counts all.`);
    if (undated) notes.push(`${plural(undated, "invoice has", "invoices have")} no date and ${undated === 1 ? "is" : "are"} not counted.`);
    if (empty) notes.push(`${plural(empty, "value was", "values were")} not read and ${empty === 1 ? "is" : "are"} not counted.`);
    if (noLines) notes.push(`${plural(noLines, "invoice has", "invoices have")} no lines and ${noLines === 1 ? "is" : "are"} not counted.`);
    if (twice) notes.push(`${plural(twice, "invoice is", "invoices are")} here twice and ${twice === 1 ? "is" : "are"} counted once.`);
    return out;
}
