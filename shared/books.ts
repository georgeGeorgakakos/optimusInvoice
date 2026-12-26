/**
 * books.ts — ledger, supplier accounts, payments and tax, calculated from the approved invoices
 *
 * Nothing here is stored. The ledger follows from three things that are: the approved invoices, the
 * payments that a person entered, and the kind chosen for each item. So debit and credit are always
 * equal, and a corrected choice corrects the ledger too. All amounts are whole cents.
 *
 * It prepares the work of the accountant. It is not the official books.
 */
import { ACCOUNTS, type KindId, type Plan } from "./kinds";

export interface BookLine { id: number; description: string | null; code: string | null; erpCode: string | null; net: number | null; vatRate: number | null; kind: KindId | null; /** person = confirmed for this supplier, else a suggestion. */ how: "person" | "suggested" | null }
export interface Due { date: string | null; basis: "person" | "printed" | "terms" | "supplier" | "usual" | "cash" | null; days: number | null }
export interface BookInvoice {
    id: number; number: string | null; date: string | null; supplierKey: string; supplier: string; vatNumber: string | null; currency: string; credit: boolean; approved: boolean;
    net: number | null; vat: number | null; total: number | null; withheld: number | null; iban: string | null; due: Due; lines: BookLine[];
}
export interface Payment { id: number; invoiceId: number; date: string; amount: number; how: "bank" | "cash" }
export interface Row { account: string; name: string; debit: number; credit: number }
export interface Entry { key: string; date: string; document: string; kind: "invoice" | "credit_note" | "payment"; invoiceId: number; supplierKey: string; supplier: string; rows: Row[]; /** Lines whose kind nobody confirmed. */ open: number; note: string | null }
export interface Problem { invoiceId: number; number: string | null; supplier: string; why: string }

const DAY = 86400000;
export const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY);
export const addMonths = (month: string, n: number) => { const [y, m] = month.split("-").map(Number), t = y * 12 + m - 1 + n; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`; };
export const lastDay = (month: string) => addDays(`${addMonths(month, 1)}-01`, -1);
const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
const euro = (c: number) => (c / 100).toFixed(2).replace(".", ",");

/** Shares an amount by weight. The cents that are left go to the largest part, so nothing is lost. */
export function share(amount: number, weights: number[]): number[] {
    const all = sum(weights);
    if (!weights.length) return [];
    const parts = weights.map(w => (all ? Math.round((amount * w) / all) : 0)), at = weights.indexOf(Math.max(...weights));
    parts[at] += amount - sum(parts);
    return parts;
}

export interface Amounts { net: number; vat: number; withheld: number; /** What the supplier gets. */ payable: number }
/** The amounts of an invoice, or why they can't be used. */
export function amounts(i: Pick<BookInvoice, "net" | "vat" | "total" | "withheld">): Amounts | string {
    const withheld = Math.abs(i.withheld ?? 0);
    let { net, vat, total } = i;
    if (total === null) return "The total was not read.";
    if (net === null && vat === null) return "The net amount was not read.";
    if (net === null) net = total - vat!;
    if (vat === null) vat = total - net;
    [net, vat, total] = [Math.abs(net), Math.abs(vat), Math.abs(total)];
    if (Math.abs(net + vat - total) > 2) {
        if (withheld && Math.abs(net + vat - withheld - total) <= 2) total = net + vat;            // the printed total is what is paid
        else return `Net ${euro(net)} and VAT ${euro(vat)} don't give the total ${euro(total)}.`;
    }
    net = total - vat;                                                                              // a rounded cent
    if (withheld > net) return "The withheld tax is larger than the net amount.";
    return { net, vat, withheld, payable: total - withheld };
}

/** The accounts that carry the cost of an invoice, and the VAT that can be deducted. */
function costs(i: BookInvoice, a: Amounts, plan: Plan): { rows: Map<string, number>; vat: number; open: number; note: string | null } {
    const lines = i.lines.filter(l => l.net), nets = lines.map(l => Math.abs(l.net!)), total = sum(nets), open = i.lines.filter(l => l.how !== "person").length;
    const kindOf = (l: BookLine): KindId => l.kind ?? "other";
    let note: string | null = null, parts: number[], list = lines;
    if (!lines.length) { list = [{ id: 0, description: null, code: null, erpCode: null, net: a.net, vatRate: null, kind: null, how: null }]; parts = [a.net]; note = "No line amounts were read, so the whole amount is on one account."; }
    else {
        parts = share(a.net, nets);
        if (Math.abs(total - a.net) > Math.max(2, lines.length)) note = `The lines add up to ${euro(total)}. The net amount ${euro(a.net)} was shared between them.`;
    }
    const rate = (l: BookLine) => (l.vatRate === null ? 1 : l.vatRate), weights = parts.map((p, k) => p * rate(list[k])), vats = share(a.vat, sum(weights) ? weights : parts);
    const rows = new Map<string, number>();
    let vat = 0;
    list.forEach((l, k) => {
        const kind = plan[kindOf(l)], lost = kind.noVat ? vats[k] : 0;
        vat += vats[k] - lost;
        rows.set(kind.account, (rows.get(kind.account) ?? 0) + parts[k] + lost);
    });
    return { rows, vat, open: Math.max(open, i.lines.length ? 0 : 1), note };
}

const SUPPLIER = "50.01", VAT = "54.02.02", WITHHELD = "54.03.02", MONEY = { bank: "38.02", cash: "38.01" } as const;
const nameOf = (account: string) => ACCOUNTS[account] ?? "";

/** One entry for each approved invoice and each payment, oldest first. */
export function ledger(invoices: BookInvoice[], payments: Payment[], plan: Plan): { entries: Entry[]; problems: Problem[] } {
    const entries: Entry[] = [], problems: Problem[] = [], used = new Map<number, BookInvoice>();
    for (const i of invoices) {
        if (!i.approved) continue;
        const refuse = (why: string) => problems.push({ invoiceId: i.id, number: i.number, supplier: i.supplier, why });
        if (i.currency !== "EUR") { refuse(`It is in ${i.currency}. The ledger needs the amount in euro.`); continue; }
        if (!i.date) { refuse("The date was not read."); continue; }
        const a = amounts(i);
        if (typeof a === "string") { refuse(a); continue; }
        used.set(i.id, i);
        const c = costs(i, a, plan), rows: Row[] = [...c.rows].filter(([, v]) => v).map(([account, v]) => ({ account, name: nameOf(account), debit: v, credit: 0 }));
        if (c.vat) rows.push({ account: VAT, name: nameOf(VAT), debit: c.vat, credit: 0 });
        if (a.payable) rows.push({ account: SUPPLIER, name: i.supplier, debit: 0, credit: a.payable });
        if (a.withheld) rows.push({ account: WITHHELD, name: nameOf(WITHHELD), debit: 0, credit: a.withheld });
        // A credit note is the same entry with the two sides changed.
        if (i.credit) for (const r of rows) [r.debit, r.credit] = [r.credit, r.debit];
        if (rows.length) entries.push({ key: `i${i.id}`, date: i.date, document: i.number ?? `#${i.id}`, kind: i.credit ? "credit_note" : "invoice", invoiceId: i.id, supplierKey: i.supplierKey, supplier: i.supplier, rows, open: c.open, note: c.note });
    }
    for (const p of payments) {
        const i = used.get(p.invoiceId);
        if (!i || !p.amount) continue;
        entries.push({
            key: `p${p.id}`, date: p.date, document: `${i.credit ? "Refund" : "Payment"} ${i.number ?? `#${i.id}`}`, kind: "payment", invoiceId: i.id, supplierKey: i.supplierKey, supplier: i.supplier, open: 0, note: null,
            rows: i.credit ? [{ account: MONEY[p.how], name: nameOf(MONEY[p.how]), debit: p.amount, credit: 0 }, { account: SUPPLIER, name: i.supplier, debit: 0, credit: p.amount }]
                : [{ account: SUPPLIER, name: i.supplier, debit: p.amount, credit: 0 }, { account: MONEY[p.how], name: nameOf(MONEY[p.how]), debit: 0, credit: p.amount }],
        });
    }
    entries.sort((a, b) => a.date.localeCompare(b.date) || a.invoiceId - b.invoiceId || a.key.localeCompare(b.key));
    return { entries, problems };
}

export interface Balance { account: string; name: string; debit: number; credit: number }
export function balances(entries: Entry[]): Balance[] {
    const by = new Map<string, Balance>();
    for (const e of entries) for (const r of e.rows) {
        const b = by.get(r.account) ?? { account: r.account, name: nameOf(r.account) || r.name, debit: 0, credit: 0 };
        b.debit += r.debit; b.credit += r.credit; by.set(r.account, b);
    }
    return [...by.values()].sort((a, b) => a.account.localeCompare(b.account));
}

// ── Payments ────────────────────────────────────────────────────────────────

export interface Open { invoice: BookInvoice; /** Negative for a credit note. */ payable: number; paid: number; left: number; late: number | null }
/** Approved invoices that are not fully paid. The earliest due date first, those without one at the end. */
export function openInvoices(invoices: BookInvoice[], payments: Payment[], today: string): Open[] {
    const paid = new Map<number, number>();
    for (const p of payments) paid.set(p.invoiceId, (paid.get(p.invoiceId) ?? 0) + p.amount);
    return invoices.flatMap(invoice => {
        if (!invoice.approved) return [];
        const a = amounts(invoice);
        if (typeof a === "string") return [];
        const sign = invoice.credit ? -1 : 1, done = paid.get(invoice.id) ?? 0, left = a.payable - done;
        if (left <= 0) return [];
        return [{ invoice, payable: sign * a.payable, paid: sign * done, left: sign * left, late: invoice.due.date && !invoice.credit ? Math.max(0, daysBetween(invoice.due.date, today)) : null }];
    }).sort((a, b) => (a.invoice.due.date ?? "9").localeCompare(b.invoice.due.date ?? "9") || a.invoice.id - b.invoice.id);
}
export interface Week { from: string; to: string; amount: number; late: number }
/** Monday to Sunday. The first week also holds everything that is late. */
export function weeks(open: Open[], today: string, count = 4): { weeks: Week[]; later: number; undated: number } {
    const monday = addDays(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7)), out: Week[] = Array.from({ length: count }, (_, i) => ({ from: addDays(monday, 7 * i), to: addDays(monday, 7 * i + 6), amount: 0, late: 0 }));
    let later = 0, undated = 0;
    for (const o of open) {
        if (o.invoice.currency !== "EUR" || o.left < 0) continue;
        const d = o.invoice.due.date;
        if (!d) { undated += o.left; continue; }
        const w = d < monday ? out[0] : out.find(x => d >= x.from && d <= x.to);
        if (!w) { later += o.left; continue; }
        w.amount += o.left;
        if (d < today) w.late += o.left;
    }
    return { weeks: out, later, undated };
}

/** Printed on the invoice, else from the printed terms, the supplier's agreed days, or its usual ones. */
export function dueOf(i: { date: string | null; person: string | null; printed: string | null; terms: number | null; agreed: number | null; usual: number | null }): Due {
    if (i.person) return { date: i.person, basis: "person", days: null };
    if (i.printed && (!i.date || i.printed >= i.date)) return { date: i.printed, basis: "printed", days: i.date ? daysBetween(i.date, i.printed) : null };
    if (i.date) for (const [basis, days] of [[i.terms === 0 ? "cash" : "terms", i.terms], ["supplier", i.agreed], ["usual", i.usual]] as [Due["basis"], number | null][]) if (days !== null) return { date: addDays(i.date, days), basis, days };
    return { date: null, basis: null, days: null };
}
/** The most frequent number of days, when at least three invoices show it. */
export function usualDays(days: number[]): number | null {
    const n = new Map<number, number>();
    for (const d of days) n.set(d, (n.get(d) ?? 0) + 1);
    const best = [...n].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
    return best && best[1] >= 3 && best[1] * 2 > days.length ? best[0] : null;
}

// ── Tax ─────────────────────────────────────────────────────────────────────

export interface Withheld { invoiceId: number; number: string | null; supplier: string; paidOn: string | null; rate: number | null; amount: number; /** End of the second month after the payment (AADE). */ by: string | null }
export function withheldTax(invoices: BookInvoice[], payments: Payment[]): Withheld[] {
    const out: Withheld[] = [];
    for (const i of invoices) {
        const a = i.approved && i.currency === "EUR" ? amounts(i) : "";
        if (typeof a === "string" || !a.withheld || i.credit) continue;
        const base = { invoiceId: i.id, number: i.number, supplier: i.supplier, rate: a.net ? Math.round((1000 * a.withheld) / a.net) / 10 : null };
        let paid = 0, given = 0;
        for (const p of payments.filter(x => x.invoiceId === i.id).sort((x, y) => x.date.localeCompare(y.date) || x.id - y.id)) {
            paid = Math.min(a.payable, paid + p.amount);
            const until = a.payable ? Math.round((a.withheld * paid) / a.payable) : a.withheld, part = until - given;
            given = until;
            if (part) out.push({ ...base, paidOn: p.date, amount: part, by: lastDay(addMonths(p.date.slice(0, 7), 2)) });
        }
        if (a.withheld - given) out.push({ ...base, paidOn: null, amount: a.withheld - given, by: null });
    }
    return out.sort((x, y) => (x.by ?? "9").localeCompare(y.by ?? "9") || x.invoiceId - y.invoiceId);
}
/** VAT that can be deducted, for each month of the invoice date. It is what the ledger has on its VAT account. */
export function vatByMonth(entries: Entry[]): { month: string; net: number; vat: number; notDeducted: number }[] {
    const by = new Map<string, { month: string; net: number; vat: number; notDeducted: number }>();
    for (const e of entries) if (e.kind !== "payment") {
        const m = e.date.slice(0, 7), x = by.get(m) ?? { month: m, net: 0, vat: 0, notDeducted: 0 };
        for (const r of e.rows) if (r.account === VAT) x.vat += r.debit - r.credit; else if (r.account !== SUPPLIER && r.account !== WITHHELD) x.net += r.debit - r.credit;
        by.set(m, x);
    }
    return [...by.values()].sort((a, b) => b.month.localeCompare(a.month));
}
/** Invoices without withheld tax, although the supplier's other invoices have it. */
export function withoutWithheld(invoices: BookInvoice[]): BookInvoice[] {
    const has = new Set(invoices.filter(i => i.withheld).map(i => i.supplierKey));
    return invoices.filter(i => i.approved && !i.credit && !i.withheld && has.has(i.supplierKey));
}

// ── A supplier's account and statement ──────────────────────────────────────

export interface StatementRow { date: string | null; document: string; debit: number; credit: number; balance: number | null }
export interface AccountRow { date: string; document: string; invoiceId: number; kind: "invoice" | "credit_note" | "payment"; /** + we owe more, − we owe less. */ amount: number; balance: number; approved: boolean; paymentId?: number }
/** Everything that changes what we owe one supplier. Invoices that wait for approval are listed but don't count yet. */
export function accountOf(key: string, invoices: BookInvoice[], payments: Payment[]): AccountRow[] {
    const own = new Map(invoices.filter(i => i.supplierKey === key && i.date && i.currency === "EUR").map(i => [i.id, i])), rows: AccountRow[] = [];
    for (const i of own.values()) { const a = amounts(i); if (typeof a !== "string") rows.push({ date: i.date!, document: i.number ?? `#${i.id}`, invoiceId: i.id, kind: i.credit ? "credit_note" : "invoice", amount: (i.credit ? -1 : 1) * a.payable, balance: 0, approved: i.approved }); }
    for (const p of payments) { const i = own.get(p.invoiceId); if (i?.approved) rows.push({ date: p.date, document: i.number ?? `#${i.id}`, invoiceId: i.id, kind: "payment", amount: (i.credit ? 1 : -1) * p.amount, balance: 0, approved: true, paymentId: p.id }); }
    rows.sort((a, b) => a.date.localeCompare(b.date) || Number(a.kind === "payment") - Number(b.kind === "payment") || a.invoiceId - b.invoiceId);
    let balance = 0;
    for (const r of rows) { if (r.approved) balance += r.amount; r.balance = balance; }
    return rows;
}

const LOOK: Record<string, string> = { Α: "A", Β: "B", Ε: "E", Ζ: "Z", Η: "H", Ι: "I", Κ: "K", Μ: "M", Ν: "N", Ο: "O", Ρ: "P", Τ: "T", Υ: "Y", Χ: "X" };
/** The digits decide: a statement often leaves out the series, or writes "ΤΙΜ Α 62" for "A62". */
const digits = (t: string) => (t.match(/\d+/g) ?? []).map(d => d.replace(/^0+(?=\d)/, ""));
const letters = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[Α-Ω]/g, c => LOOK[c] ?? c).replace(/[^\p{L}]+/gu, " ").trim().split(" ").filter(Boolean);
function sameNumber(statement: string, own: string): boolean {
    const a = digits(statement), b = digits(own);
    if (!b.length || !a.join("|").includes(b.join("|")) || !b.every(d => a.includes(d))) return false;
    const la = letters(statement), lb = letters(own).filter(w => w.length <= 3);
    return !lb.length || !la.some(w => w.length <= 2) || lb.some(w => la.includes(w));
}

export type Compared = "same" | "amount" | "theirs" | "ours" | "waiting";
export interface CompareRow { state: Compared; date: string; document: string; theirs: number | null; ours: number | null; invoiceId: number | null; withheld?: boolean }
export interface Comparison { rows: CompareRow[]; from: string; to: string; theirBalance: number; ourBalance: number; difference: number; /** Of the difference, what the rows explain. */ explained: number; before: number }

/** The supplier's statement beside our account. On a statement, debit is what we owe. */
export function compareStatement(statement: StatementRow[], account: AccountRow[], invoices: BookInvoice[]): Comparison | null {
    const theirs = statement.filter((r): r is StatementRow & { date: string } => !!r.date && (r.debit !== 0 || r.credit !== 0));
    if (!theirs.length) return null;
    const dates = theirs.map(r => r.date).sort(), from = dates[0], to = dates[dates.length - 1], gross = new Map(invoices.map(i => [i.id, i]));
    const left = account.filter(r => r.date <= addDays(to, 10)), rows: CompareRow[] = [];
    const take = (r: AccountRow) => { left.splice(left.indexOf(r), 1); return r; };
    const add = (t: (typeof theirs)[number], v: number, r: AccountRow | undefined) => {
        if (!r) { rows.push({ state: "theirs", date: t.date, document: t.document, theirs: v, ours: null, invoiceId: null }); return; }
        take(r);
        const i = gross.get(r.invoiceId), whole = r.kind === "invoice" && i?.withheld && i.total !== null && Math.abs(v - r.amount - Math.abs(i.withheld)) <= 2;
        rows.push({ state: !r.approved ? "waiting" : Math.abs(v - r.amount) <= 2 ? "same" : "amount", date: t.date, document: t.document, theirs: v, ours: r.amount, invoiceId: r.invoiceId, ...(whole ? { withheld: true } : {}) });
    };
    const rest: typeof theirs = [];
    for (const t of theirs) {
        const v = t.debit - t.credit, near = left.filter(r => (r.kind === "payment") === (v < 0 && r.kind !== "credit_note"));
        const hit = near.filter(r => r.kind !== "payment" && Math.sign(r.amount) === Math.sign(v) && sameNumber(t.document, r.document)).sort((a, b) => Math.abs(a.amount - v) - Math.abs(b.amount - v) || Math.abs(daysBetween(a.date, t.date)) - Math.abs(daysBetween(b.date, t.date)))[0]
            ?? left.filter(r => r.kind === "credit_note" && v < 0 && sameNumber(t.document, r.document) && Math.abs(r.amount - v) <= 2)[0];
        if (hit) add(t, v, hit); else rest.push(t);
    }
    // Without a number in common: the same amount within ten days.
    for (const t of rest) {
        const v = t.debit - t.credit;
        add(t, v, left.filter(r => Math.abs(r.amount - v) <= 2 && Math.abs(daysBetween(r.date, t.date)) <= 10).sort((a, b) => Math.abs(daysBetween(a.date, t.date)) - Math.abs(daysBetween(b.date, t.date)))[0]);
    }
    for (const r of left) if (r.date >= from && r.date <= to) rows.push({ state: r.approved ? "ours" : "waiting", date: r.date, document: r.kind === "payment" ? `Payment ${r.document}` : r.document, theirs: null, ours: r.amount, invoiceId: r.invoiceId });
    rows.sort((a, b) => a.date.localeCompare(b.date));
    const last = [...statement].reverse().find(r => r.balance !== null)?.balance, theirBalance = last ?? sum(statement.map(r => r.debit - r.credit));
    const matchedLater = rows.filter(r => r.ours !== null && r.theirs !== null).map(r => r.invoiceId), ours = account.filter(r => r.approved && (r.date <= to || r.kind === "payment" && matchedLater.includes(r.invoiceId) && !left.includes(r)));
    const ourBalance = sum(ours.map(r => r.amount)), difference = theirBalance - ourBalance;
    const explained = sum(rows.map(r => (r.state === "same" ? r.theirs! - r.ours! : r.state === "waiting" ? r.theirs ?? 0 : (r.theirs ?? 0) - (r.ours ?? 0))));
    return { rows, from, to, theirBalance, ourBalance, difference, explained, before: difference - explained };
}

// ── Invoices that did not arrive ────────────────────────────────────────────

export interface Regular {
    supplierKey: string; supplier: string; /** Months from one invoice to the next. */ every: number; day: number; usual: number; last: string;
    /** Months in which one should have come. */ missing: string[]; expected: { month: string; by: string } | null; ended: boolean; months: Record<string, number>;
}
/**
 * Suppliers that send an invoice at a regular distance. Only dates are used, no model.
 * Regular: at least four invoices, and three of four distances are the same number of months.
 */
export function regularSuppliers(list: { supplierKey: string; supplier: string; date: string | null; total: number | null }[], today: string): Regular[] {
    const by = new Map<string, typeof list>();
    for (const i of list) if (i.date && i.date <= today) by.set(i.supplierKey, [...(by.get(i.supplierKey) ?? []), i]);
    const out: Regular[] = [], median = (n: number[]) => [...n].sort((a, b) => a - b)[Math.floor(n.length / 2)];
    for (const [supplierKey, all] of by) {
        const months = new Map<string, number>();
        for (const i of all) months.set(i.date!.slice(0, 7), (months.get(i.date!.slice(0, 7)) ?? 0) + (i.total ?? 0));
        const have = [...months.keys()].sort();
        if (have.length < 4 || all.length > have.length * 1.5) continue;                 // several a month: no rhythm that could be missed
        const index = (m: string) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5)), gaps = have.slice(1).map((m, k) => index(m) - index(have[k]));
        const every = median(gaps);
        if (every < 1 || every > 12 || gaps.filter(g => g === every).length < 0.75 * gaps.length && !(gaps.every(g => g % every === 0) && gaps.filter(g => g === every).length >= 0.6 * gaps.length)) continue;
        const days = all.map(i => Number(i.date!.slice(8))), day = median(days), late = Math.min(14, Math.max(5, ...days.map(d => d - day + 2)));
        const by_ = (m: string) => addDays(`${m}-${String(Math.min(day, Number(lastDay(m).slice(8)))).padStart(2, "0")}`, late), last = have[have.length - 1], missing: string[] = [];
        for (let m = have[0]; m <= last; m = addMonths(m, 1)) if (!months.has(m) && (index(m) - index(have[0])) % every === 0) missing.push(m);
        let next = addMonths(last, every), expected: Regular["expected"] = null;
        const gone: string[] = [];
        while (by_(next) < today) { gone.push(next); next = addMonths(next, every); }
        if (next <= today.slice(0, 7)) expected = { month: next, by: by_(next) };
        // Nothing for three times in a row: probably the contract ended. One question, not ten.
        const ended = gone.length >= 3;
        out.push({ supplierKey, supplier: all[all.length - 1].supplier, every, day, usual: median([...months.values()]), last, missing: [...missing, ...(ended ? [] : gone)], expected: ended ? null : expected, ended, months: Object.fromEntries(months) });
    }
    return out.sort((a, b) => b.missing.length - a.missing.length || a.supplier.localeCompare(b.supplier, "el"));
}
