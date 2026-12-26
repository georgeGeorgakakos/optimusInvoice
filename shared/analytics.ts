/**
 * analytics.ts — the calculations behind the page Analytics
 *
 * Every location calculates them itself, from its own approved invoices and from the approved invoices
 * that OptimusDB copied from the others. There is no central server. The methods and their papers are in
 * docs/ANALYTICS.md. Amounts are euros without VAT.
 */
import { plain } from "./search";

export interface ALine { erpCode: string | null; code: string | null; description: string | null; unit: string | null; quantity: number | null; amount: number | null }
export interface AInvoice { id: string; /** Null for an invoice of another location. */ link: number | null; key: string | null; number: string | null; date: string; supplier: string; location: string; net: number; lines: ALine[] }

const DAY = 86400000;
export const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
export const between = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY);
export const nextMonth = (m: string, n = 1) => { const t = Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1 + n; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`; };
export const monthsTo = (last: string, count: number) => Array.from({ length: count }, (_, i) => nextMonth(last, i - count + 1));
const sum = (x: number[]) => x.reduce((a, b) => a + b, 0), cents = (n: number) => Math.round(n * 100) / 100;
export const median = (x: number[]) => { const s = [...x].sort((a, b) => a - b), k = Math.floor(s.length / 2); return s.length ? (s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2) : NaN; };
const text = (t: string | null) => plain(t ?? "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const PIECE = new Set(["", "TEM", "TMX", "TEMAXIA", "PCS", "PC", "PIECE", "EA", "UNIT", "UNITS"]);
/** "ΤΕΜ." and "pcs" are one unit. A price per kilo is never compared with one per box. */
export const unitOf = (u: string | null) => { const n = text(u).replace(/ /g, ""); return PIECE.has(n) ? "" : n; };
/** The same product: our own code, or else the supplier's code or description. */
export const productOf = (i: AInvoice, l: ALine) => (l.erpCode ? `e|${text(l.erpCode)}` : `s|${text(i.supplier)}|${text(l.code) || text(l.description)}`) + `|${unitOf(l.unit)}`;

/** One invoice that two locations approved counts once: at the location that is first in the alphabet. */
export function once(invoices: AInvoice[]): AInvoice[] {
    const seen = new Map<string, AInvoice>();
    for (const i of invoices) if (i.key) { const o = seen.get(i.key); if (!o || i.location.localeCompare(o.location, "el") < 0) seen.set(i.key, i); }
    return invoices.filter(i => !i.key || seen.get(i.key) === i);
}

// ── 1. All locations ────────────────────────────────────────────────────────

export interface Overview { months: string[]; locations: { location: string; spend: number[]; invoices: number; change: number | null }[]; spend: number; before: number; invoices: number; suppliers: number; shared: { suppliers: number; part: number } }
export function overview(invoices: AInvoice[], month: string, locations: string[]): Overview {
    const months = monthsTo(month, 12), now = invoices.filter(i => i.date.startsWith(month)), was = invoices.filter(i => i.date.startsWith(nextMonth(month, -1))), of = (list: AInvoice[]) => cents(sum(list.map(i => i.net)));
    const by = new Map<string, Set<string>>();
    for (const i of now) by.set(i.supplier, (by.get(i.supplier) ?? new Set()).add(i.location));
    const active = new Set(now.map(i => i.location)), all = active.size > 1 ? [...by].filter(([, l]) => l.size === active.size).map(([s]) => s) : [], spend = of(now);
    return {
        months, spend, before: of(was), invoices: now.length, suppliers: by.size, shared: { suppliers: all.length, part: spend ? of(now.filter(i => all.includes(i.supplier))) / spend : 0 },
        locations: locations.map(location => { const own = invoices.filter(i => i.location === location), s = months.map(m => of(own.filter(i => i.date.startsWith(m)))), b = s[10]; return { location, spend: s, invoices: now.filter(i => i.location === location).length, change: b ? cents(s[11] - b) : null }; }),
    };
}

// ── 2. Why did the spending change? (Bennet's decomposition) ────────────────

export interface Parts { prices: number; quantities: number; added: number; stopped: number; other: number }
export interface Cause { product: string; supplier: string; location: string; kind: "prices" | "quantities" | "added" | "stopped"; amount: number; from: number | null; to: number | null; link: number | null }
export interface Change { from: string; to: string; before: number; after: number; parts: Parts; locations: ({ location: string; total: number } & Parts)[]; causes: Cause[] }
/**
 * p1·q1 − p0·q0 = (p1 − p0)·(q0 + q1)/2 + (q1 − q0)·(p0 + p1)/2, for each product at each location.
 * The two parts add up exactly, without a rest that nobody can explain.
 */
export function whyChanged(invoices: AInvoice[], from: string, to: string): Change {
    interface Sum { q: number; a: number; name: string; supplier: string; link: number | null }
    const at = (m: string) => { const out = new Map<string, Map<string, Sum>>(); let rest = new Map<string, number>(), total = new Map<string, number>();
        for (const i of invoices) if (i.date.startsWith(m)) {
            const own = out.get(i.location) ?? new Map<string, Sum>(); out.set(i.location, own); total.set(i.location, (total.get(i.location) ?? 0) + i.net);
            let counted = 0;
            for (const l of i.lines) if (l.amount !== null && l.quantity) { const k = productOf(i, l), s = own.get(k) ?? { q: 0, a: 0, name: l.description || l.code || l.erpCode || "–", supplier: i.supplier, link: i.link }; s.q += Math.sign(i.net || 1) * Math.abs(l.quantity); s.a += Math.sign(i.net || 1) * Math.abs(l.amount); own.set(k, s); counted += Math.sign(i.net || 1) * Math.abs(l.amount); }
            rest.set(i.location, (rest.get(i.location) ?? 0) + i.net - counted);
        }
        return { out, rest, total }; };
    const a = at(from), b = at(to), names = [...new Set([...a.total.keys(), ...b.total.keys()])].sort((x, y) => x.localeCompare(y, "el")), causes: Cause[] = [], none = (): Parts => ({ prices: 0, quantities: 0, added: 0, stopped: 0, other: 0 });
    const locations = names.map(location => {
        const p = none(), x = a.out.get(location) ?? new Map<string, Sum>(), y = b.out.get(location) ?? new Map<string, Sum>();
        for (const k of new Set([...x.keys(), ...y.keys()])) {
            const u = x.get(k), v = y.get(k), add = (kind: Cause["kind"], amount: number, f: number | null, t: number | null) => { p[kind] += amount; if (Math.abs(amount) >= 0.005) causes.push({ product: (v ?? u)!.name, supplier: (v ?? u)!.supplier, location, kind, amount: cents(amount), from: f, to: t, link: (v ?? u)!.link }); };
            if (u && v && u.q > 0 && v.q > 0) { const p0 = u.a / u.q, p1 = v.a / v.q; add("prices", (p1 - p0) * (u.q + v.q) / 2, cents(p0), cents(p1)); add("quantities", (v.q - u.q) * (p0 + p1) / 2, u.q, v.q); }
            else { if (u) add("stopped", -u.a, null, null); if (v) add("added", v.a, null, null); }
        }
        p.other = (b.rest.get(location) ?? 0) - (a.rest.get(location) ?? 0);
        return { location, total: cents((b.total.get(location) ?? 0) - (a.total.get(location) ?? 0)), ...(Object.fromEntries(Object.entries(p).map(([k, v]) => [k, cents(v)])) as unknown as Parts) };
    });
    const all = (k: keyof Parts) => cents(sum(locations.map(l => l[k])));
    return { from, to, before: cents(sum([...a.total.values()])), after: cents(sum([...b.total.values()])), parts: { prices: all("prices"), quantities: all("quantities"), added: all("added"), stopped: all("stopped"), other: all("other") }, locations, causes: causes.sort((x, y) => Math.abs(y.amount) - Math.abs(x.amount)).slice(0, 12) };
}

// ── 3. Who buys from whom? ──────────────────────────────────────────────────

export interface Matrix { rows: { name: string; code: string | null; values: number[]; total: number }[]; rest: number[]; locations: string[]; total: number; top3: number; /** Herfindahl-Hirschman index, 0 to 1. */ hhi: number; /** As if so many suppliers had equal parts. */ equal: number; single: { code: string; name: string; supplier: string; amount: number; locations: number }[] }
export function matrix(invoices: AInvoice[], locations: string[], by: "suppliers" | "products", most = 15): Matrix {
    const cells = new Map<string, { name: string; code: string | null; values: number[] }>(), suppliers = new Map<string, number>(), sources = new Map<string, { name: string; amount: number; of: Set<string>; at: Set<string> }>();
    for (const i of invoices) {
        const at = locations.indexOf(i.location);
        suppliers.set(i.supplier, (suppliers.get(i.supplier) ?? 0) + i.net);
        const put = (k: string, name: string, code: string | null, v: number) => { const c = cells.get(k) ?? { name, code, values: locations.map(() => 0) }; if (at >= 0) c.values[at] += v; cells.set(k, c); };
        if (by === "suppliers") put(i.supplier, i.supplier, null, i.net);
        for (const l of i.lines) if (l.amount !== null) {
            const v = Math.sign(i.net || 1) * Math.abs(l.amount);
            if (by === "products") put(productOf(i, l), l.description || l.code || "–", l.erpCode, v);
            if (l.erpCode) { const s = sources.get(l.erpCode) ?? { name: l.description || l.erpCode, amount: 0, of: new Set<string>(), at: new Set<string>() }; s.amount += v; s.of.add(i.supplier); s.at.add(i.location); sources.set(l.erpCode, s); }
        }
    }
    const list = [...cells.values()].map(c => ({ ...c, values: c.values.map(cents), total: cents(sum(c.values)) })).sort((a, b) => b.total - a.total), parts = [...suppliers.values()].filter(v => v > 0).sort((a, b) => b - a), all = sum(parts), hhi = all ? sum(parts.map(p => (p / all) ** 2)) : 0;
    return { rows: list.slice(0, most), rest: locations.map((_, k) => cents(sum(list.slice(most).map(r => r.values[k])))), locations, total: cents(sum(invoices.map(i => i.net))), top3: all ? sum(parts.slice(0, 3)) / all : 0, hhi, equal: hhi ? 1 / hhi : 0,
        single: [...sources].filter(([, s]) => s.of.size === 1 && s.amount > 0).map(([code, s]) => ({ code, name: s.name, supplier: [...s.of][0], amount: cents(s.amount), locations: s.at.size })).sort((a, b) => b.amount - a.amount).slice(0, 8) };
}

// ── 4. One product, several prices ──────────────────────────────────────────

export interface Spread { erpCode: string; name: string; unit: string; prices: { location: string; price: number; quantity: number; suppliers: string[]; above: number }[]; lowest: number; saving: number }
/** The average price that each location paid, weighted by quantity. Needs our own codes, because each supplier has other ones. */
export function spreads(invoices: AInvoice[], names: Map<string, string>): Spread[] {
    const by = new Map<string, { erpCode: string; unit: string; at: Map<string, { a: number; q: number; s: Set<string> }>; name: string }>();
    for (const i of invoices) if (i.net > 0) for (const l of i.lines) if (l.erpCode && l.amount && l.quantity && l.amount > 0 && l.quantity > 0) {
        const k = `${text(l.erpCode)}|${unitOf(l.unit)}`, p = by.get(k) ?? { erpCode: l.erpCode, unit: unitOf(l.unit), at: new Map(), name: names.get(text(l.erpCode)) ?? l.description ?? l.erpCode }, c = p.at.get(i.location) ?? { a: 0, q: 0, s: new Set<string>() };
        c.a += l.amount; c.q += l.quantity; c.s.add(i.supplier); p.at.set(i.location, c); by.set(k, p);
    }
    return [...by.values()].filter(p => p.at.size > 1).map(p => {
        const lowest = Math.min(...[...p.at.values()].map(c => c.a / c.q)), prices = [...p.at].map(([location, c]) => ({ location, price: Math.round((c.a / c.q) * 10000) / 10000, quantity: c.q, suppliers: [...c.s], above: c.a / c.q / lowest - 1 })).sort((a, b) => a.price - b.price);
        return { erpCode: p.erpCode, name: p.name, unit: p.unit, prices, lowest: prices[0].price, saving: cents(sum([...p.at.values()].map(c => c.a - lowest * c.q))) };
    }).sort((a, b) => b.saving - a.saving || a.name.localeCompare(b.name, "el"));
}
export const productKey = (erpCode: string) => text(erpCode);

// ── 5. Your own inflation (weighted time-product dummy index) ───────────────

export interface Index { months: string[]; /** 100 in the first month. Null when no product connects the month with the others. */ values: (number | null)[]; products: number; /** Products bought in each month, that were also bought in another one. */ used: number[] }
/**
 * ln p(product, month) = a(product) + d(month), each observation weighted by its part of the month's spending.
 * All months are compared at once, so a product may be missing in some of them, and the result doesn't drift
 * as a chain of monthly comparisons does. Solved by improving a and d in turn.
 */
export function priceIndex(invoices: AInvoice[], months: string[], only: (i: AInvoice, l: ALine) => boolean = () => true): Index {
    const obs = new Map<string, Map<number, { a: number; q: number }>>();
    for (const i of invoices) { const t = months.indexOf(i.date.slice(0, 7)); if (t < 0 || i.net <= 0) continue; for (const l of i.lines) if (l.amount && l.quantity && l.amount > 0 && l.quantity > 0 && only(i, l)) { const k = `${i.location}|${productOf(i, l)}`, p = obs.get(k) ?? new Map(), o = p.get(t) ?? { a: 0, q: 0 }; o.a += l.amount; o.q += l.quantity; p.set(t, o); obs.set(k, p); } }
    const goodsOf = [...obs].filter(([, p]) => p.size > 1), goods = goodsOf.map(([, p]) => p), kinds = (have: (p: Map<number, unknown>) => boolean) => new Set(goodsOf.filter(([, p]) => have(p)).map(([k]) => k.slice(k.indexOf("|") + 1))).size, none = { months, values: months.map(() => null), products: 0, used: months.map(() => 0) };
    if (!goods.length) return none;
    // Months that share products, directly or through other months, can be compared with each other.
    const group = months.map((_, t) => t), root = (t: number): number => (group[t] === t ? t : (group[t] = root(group[t])));
    for (const p of goods) { const [f, ...r] = [...p.keys()]; for (const t of r) group[root(t)] = root(f); }
    const seen = new Set(goods.flatMap(p => [...p.keys()])), sizes = new Map<number, number>();
    for (const t of seen) sizes.set(root(t), (sizes.get(root(t)) ?? 0) + 1);
    const main = [...sizes].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0], inside = goods.filter(p => root([...p.keys()][0]) === main), spend = months.map((_, t) => sum(inside.map(p => p.get(t)?.a ?? 0)));
    const list = inside.map(p => [...p].map(([t, o]) => ({ t, y: Math.log(o.a / o.q), w: o.a / spend[t] }))), d = months.map(() => 0);
    for (let round = 0; round < 5000; round++) {
        const num = months.map(() => 0), den = months.map(() => 0);
        for (const p of list) { const w = sum(p.map(o => o.w)), a = sum(p.map(o => o.w * (o.y - d[o.t]))) / w; for (const o of p) { num[o.t] += o.w * (o.y - a); den[o.t] += o.w; } }
        let step = 0;
        for (let t = 0; t < d.length; t++) if (den[t]) { const n = num[t] / den[t]; step = Math.max(step, Math.abs(n - d[t])); d[t] = n; }
        if (step < 1e-11) break;
    }
    const first = months.findIndex((_, t) => seen.has(t) && root(t) === main), within = new Set<Map<number, unknown>>(inside);
    return { months, values: months.map((_, t) => (seen.has(t) && root(t) === main ? 100 * Math.exp(d[t] - d[first]) : null)), products: kinds(p => within.has(p)), used: months.map((_, t) => kinds(p => p.has(t) && within.has(p))) };
}
/** The change from the first to the last month that has a value. */
export const changeOf = (i: Index): number | null => { const v = i.values.filter((x): x is number => x !== null); return v.length > 1 ? v[v.length - 1] / v[0] - 1 : null; };

// ── 6. Buy together ─────────────────────────────────────────────────────────

export interface Order { date: string; location: string; quantity: number; price: number; number: string | null; link: number | null }
export interface Together { erpCode: string; name: string; unit: string; supplier: string; orders: Order[]; groups: { from: string; to: string; quantity: number; locations: string[]; orders: number; best: number | null; saving: number }[]; saving: number; /** Rank correlation of quantity and price: −1 = a larger order always cost less. */ rank: number | null }
const ranks = (x: number[]) => { const s = x.map((v, k) => [v, k]).sort((a, b) => a[0] - b[0]), r = new Array<number>(x.length); for (let i = 0; i < s.length; ) { let j = i; while (j + 1 < s.length && s[j + 1][0] === s[i][0]) j++; for (let k = i; k <= j; k++) r[s[k][1]] = (i + j) / 2; i = j + 1; } return r; };
export function spearman(x: number[], y: number[]): number | null { if (x.length < 5) return null; const a = ranks(x), b = ranks(y), m = (x.length - 1) / 2, c = sum(a.map((v, k) => (v - m) * (b[k] - m))), s = Math.sqrt(sum(a.map(v => (v - m) ** 2)) * sum(b.map(v => (v - m) ** 2))); return s ? c / s : null; }
/** Orders of one product, from one supplier, that several locations placed within a few days. */
export function together(invoices: AInvoice[], names: Map<string, string>, days = 10): Together[] {
    const by = new Map<string, Together>();
    for (const i of invoices) if (i.net > 0) for (const l of i.lines) if (l.erpCode && l.amount && l.quantity && l.amount > 0 && l.quantity > 0) {
        const k = `${text(l.erpCode)}|${unitOf(l.unit)}|${text(i.supplier)}`, t = by.get(k) ?? { erpCode: l.erpCode, name: names.get(text(l.erpCode)) ?? l.description ?? l.erpCode, unit: unitOf(l.unit), supplier: i.supplier, orders: [], groups: [], saving: 0, rank: null }, same = t.orders.find(o => o.date === i.date && o.location === i.location && o.number === i.number);
        if (same) { same.price = (same.price * same.quantity + l.amount) / (same.quantity + l.quantity); same.quantity += l.quantity; } else t.orders.push({ date: i.date, location: i.location, quantity: l.quantity, price: l.amount / l.quantity, number: i.number, link: i.link });
        by.set(k, t);
    }
    for (const t of by.values()) {
        t.orders.sort((a, b) => a.date.localeCompare(b.date));
        for (let a = 0; a < t.orders.length; ) {
            let b = a; while (b + 1 < t.orders.length && between(t.orders[a].date, t.orders[b + 1].date) <= days) b++;
            const g = t.orders.slice(a, b + 1), locations = [...new Set(g.map(o => o.location))];
            if (locations.length > 1) {
                // Only a price that this supplier already gave for an order of this size or a smaller one.
                const quantity = sum(g.map(o => o.quantity)), largest = Math.max(...g.map(o => o.quantity)), proof = t.orders.filter(o => o.quantity > largest && o.quantity <= quantity), known = proof.length ? Math.min(...proof.map(o => o.price)) : null, saving = known === null ? 0 : cents(sum(g.map(o => Math.max(0, o.price - known) * o.quantity)));
                t.groups.push({ from: g[0].date, to: g[g.length - 1].date, quantity, locations, orders: g.length, best: known, saving });
            }
            a = b + 1;
        }
        t.saving = cents(sum(t.groups.map(g => g.saving))); t.rank = spearman(t.orders.map(o => o.quantity), t.orders.map(o => o.price));
    }
    return [...by.values()].filter(t => t.groups.length).sort((a, b) => b.saving - a.saving || b.groups.length - a.groups.length || a.name.localeCompare(b.name, "el"));
}

// ── 7. What comes next? ─────────────────────────────────────────────────────

export const METHODS = { last: "The last month", mean3: "The average of three months", smooth: "Exponential smoothing", season: "The same month a year ago" } as const;
export type Method = keyof typeof METHODS;
const PREDICT: Record<Method, (x: number[], h: number) => number | null> = {
    last: x => x[x.length - 1] ?? null, mean3: x => (x.length >= 3 ? sum(x.slice(-3)) / 3 : null),
    smooth: x => (x.length >= 3 ? x.slice(1).reduce((l, v) => 0.3 * v + 0.7 * l, x[0]) : null), season: (x, h) => (x.length >= 12 ? x[x.length - 12 + ((h - 1) % 12)] : null),
};
export interface Forecast { months: string[]; history: number[]; next: { month: string; value: number; low: number; high: number }[]; method: Method | null; tests: { method: Method; error: number; count: number }[]; /** Months whose real value was inside the range that was known before. */ inside: { hits: number; of: number }; past: { month: string; real: number; value: number }[] }
/** The smallest range that holds 80% of the errors seen so far, with the correction for a small number of them. */
export function band(errors: number[], share = 0.8): number { const s = [...errors].map(Math.abs).sort((a, b) => a - b); return s.length ? s[Math.min(s.length, Math.ceil((s.length + 1) * share)) - 1] : NaN; }
export function forecast(months: string[], history: number[], ahead = 3): Forecast {
    const out: Forecast = { months, history, next: [], method: null, tests: [], inside: { hits: 0, of: 0 }, past: [] };
    if (history.length < 6) return out;
    // Each month is hidden in turn and predicted from the earlier ones. All methods are tested on the same months.
    const start = 3, errors = (m: Method, h: number) => { const e: { t: number; e: number; v: number }[] = []; for (let t = start + h - 1; t < history.length; t++) { const v = PREDICT[m](history.slice(0, t - h + 1), h); if (v !== null) e.push({ t, e: history[t] - v, v }); } return e; };
    const run = (Object.keys(PREDICT) as Method[]).map(m => ({ m, e: errors(m, 1) })), base = run.filter(r => r.m !== "season"), season = run.find(r => r.m === "season")!, able = season.e.length >= 6 ? run : base, from = Math.max(...able.map(r => r.e[0]?.t ?? Infinity));
    out.tests = able.map(r => { const e = r.e.filter(x => x.t >= from); return { method: r.m, error: sum(e.map(x => Math.abs(x.e))) / e.length, count: e.length }; }).sort((a, b) => a.error - b.error);
    const m = (out.method = out.tests[0].method), own = run.find(r => r.m === m)!.e;
    for (let k = 3; k < own.length; k++) { out.inside.of++; if (Math.abs(own[k].e) <= band(own.slice(0, k).map(x => x.e))) out.inside.hits++; }
    out.past = own.map(x => ({ month: months[x.t], real: history[x.t], value: cents(x.v) }));
    let wide = 0;
    for (let h = 1; h <= ahead; h++) { const v = PREDICT[m](history, h), e = errors(m, h).map(x => x.e); if (v === null || e.length < 3) break; wide = Math.max(wide, band(e)); out.next.push({ month: nextMonth(months[months.length - 1], h), value: cents(v), low: cents(Math.max(0, v - wide)), high: cents(v + wide) }); }
    return out;
}

// ── 8. Unusual invoices ─────────────────────────────────────────────────────

export type Why = "amount" | "twice" | "split" | "price" | "first";
export interface Unusual { id: string; why: Why; invoices: string[]; says: string; score: number }
/** Iglewicz and Hoaglin: 0.6745 · distance from the median ÷ median absolute deviation. */
export function robustScore(value: number, usual: number[], floor = 0): number { const m = median(usual), mad = Math.max(floor, median(usual.map(v => Math.abs(v - m)))); return mad ? (0.6745 * (value - m)) / mad : value === m ? 0 : Infinity; }
const LIMIT = 3.5, times = (r: number) => (r >= 1 ? `${r.toLocaleString("el-GR", { maximumFractionDigits: 1 })} times the usual amount` : `${Math.round(100 * r)}% of the usual amount`);
/** `all` also has invoices that two locations approved, so that they can be found. `limit`: from this amount a second person approves. */
export function unusual(all: AInvoice[], month: string, limit: number | null): { points: { id: string; date: string; ratio: number; odd: boolean }[]; found: Unusual[]; checked: number } {
    const found: Unusual[] = [], own = all.filter(i => i.date.startsWith(month)), bySupplier = new Map<string, AInvoice[]>(), points: { id: string; date: string; ratio: number; odd: boolean }[] = [], euro = (n: number) => `${n.toLocaleString("el-GR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
    for (const i of all) if (i.net > 0) { const l = bySupplier.get(i.supplier); if (l) l.push(i); else bySupplier.set(i.supplier, [i]); }
    const paid = new Map<string, { date: string; price: number; of: AInvoice }[]>();
    for (const o of all) if (o.net > 0) for (const x of o.lines) if (x.erpCode && x.amount && x.quantity && x.amount > 0) { const k = productOf(o, x), l = paid.get(k), p = { date: o.date, price: x.amount / x.quantity, of: o }; if (l) l.push(p); else paid.set(k, [p]); }
    const firsts = [...bySupplier.values()].map(l => l.reduce((a, b) => (a.date <= b.date ? a : b))), large = all.filter(i => i.net > 0).map(i => i.net).sort((a, b) => a - b), top = large.length >= 20 ? large[Math.floor(large.length * 0.95)] : Infinity, start = all.reduce((m, i) => (i.date < m ? i.date : m), "9");
    for (const i of own) if (i.net > 0) {
        const others = bySupplier.get(i.supplier)!.filter(o => o !== i && o.date <= addDays(`${month}-28`, 3)).map(o => o.net);
        if (others.length >= 4) {
            // On a logarithmic scale half and double are equally far. A tenth is the least that counts as normal variation.
            const usual = median(others), z = robustScore(Math.log(i.net), others.map(Math.log), 0.1), ratio = i.net / usual, odd = Math.abs(z) > LIMIT && (ratio >= 1.5 || ratio <= 1 / 1.5);
            points.push({ id: i.id, date: i.date, ratio, odd }); if (odd) found.push({ id: `amount|${i.id}`, why: "amount", invoices: [i.id], says: `${times(ratio)}. Usual: ${euro(usual)}, from ${others.length} invoices`, score: Math.abs(z) });
        }
        if (i.net >= top && firsts.includes(i) && i.date > addDays(start, 60)) found.push({ id: `first|${i.id}`, why: "first", invoices: [i.id], says: "The first invoice of a new supplier, and among the largest 5%", score: 6 });
        for (const l of i.lines) if (l.erpCode && l.amount && l.quantity && l.amount > 0) {
            const k = productOf(i, l), p = l.amount / l.quantity, was = (paid.get(k) ?? []).filter(o => o.of !== i && o.date <= i.date).map(o => o.price);
            if (was.length >= 4) { const z = robustScore(Math.log(p), was.map(Math.log), 0.05), r = p / median(was); if (Math.abs(z) > LIMIT && (r >= 1.3 || r <= 1 / 1.3)) found.push({ id: `price|${i.id}|${k}`, why: "price", invoices: [i.id], says: `${l.description || l.erpCode}: ${euro(p)} for one, usually ${euro(median(was))}`, score: Math.abs(z) }); }
        }
    }
    const keys = new Map<string, AInvoice[]>();
    for (const i of all) if (i.key) keys.set(i.key, [...(keys.get(i.key) ?? []), i]);
    for (const [k, l] of keys) if (l.length > 1 && l.some(i => i.date.startsWith(month))) found.push({ id: `twice|${k}`, why: "twice", invoices: l.map(i => i.id), says: `The same supplier, number and date ${new Set(l.map(i => i.location)).size > 1 ? `at ${[...new Set(l.map(i => i.location))].join(" and ")}` : "twice"}`, score: 100 });
    if (limit) for (const list of bySupplier.values()) {
        const by = new Map<string, AInvoice[]>();
        for (const i of list) if (i.net < limit && i.net >= limit / 2) by.set(i.location, [...(by.get(i.location) ?? []), i]);
        for (const l of by.values()) { l.sort((a, b) => a.date.localeCompare(b.date)); for (let a = 0; a < l.length; ) { let b = a; while (b + 1 < l.length && between(l[a].date, l[b + 1].date) <= 3) b++; const g = l.slice(a, b + 1).filter((x, k, all_) => !x.key || all_.findIndex(y => y.key === x.key) === k); if (g.length > 1 && g.some(i => i.date.startsWith(month)) && sum(g.map(i => i.net)) >= limit) found.push({ id: `split|${g.map(i => i.id).join("|")}`, why: "split", invoices: g.map(i => i.id), says: `${g.length} invoices within 3 days, each below the limit of ${euro(limit)}, together ${euro(sum(g.map(i => i.net)))}`, score: 50 }); a = b + 1; } }
    }
    return { points, found: found.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id)), checked: own.length };
}

// ── 9. How the work runs: totals that can be added ──────────────────────────

/** DDSketch: values go into buckets whose width grows by GAMMA, so every quantile is right to within ALPHA. Two sketches are merged by adding their counts. */
export const ALPHA = 0.02, GAMMA = (1 + ALPHA) / (1 - ALPHA);
const LEAST = 1e-3;
export type Sketch = Record<string, number>;
export const bucketOf = (v: number) => String(Math.ceil(Math.log(Math.max(v, LEAST)) / Math.log(GAMMA)));
export function sketch(values: number[]): Sketch { const s: Sketch = {}; for (const v of values) if (Number.isFinite(v) && v >= 0) { const b = bucketOf(v); s[b] = (s[b] ?? 0) + 1; } return s; }
export function mergeSketches(list: Sketch[]): Sketch { const out: Sketch = {}; for (const s of list) for (const [b, n] of Object.entries(s)) out[b] = (out[b] ?? 0) + n; return out; }
export function quantile(s: Sketch, q: number): number | null {
    const b = Object.entries(s).map(([k, n]) => [Number(k), n]).sort((x, y) => x[0] - y[0]), n = sum(b.map(x => x[1]));
    if (!n) return null;
    let seen = 0; const rank = Math.floor(q * (n - 1));
    for (const [k, c] of b) { seen += c; if (seen > rank) return (2 * GAMMA ** k) / (GAMMA + 1); }
    return null;
}
/** The same quantile from all values, to compare. */
export function exactQuantile(values: number[], q: number): number | null { const s = [...values].sort((a, b) => a - b); return s.length ? s[Math.floor(q * (s.length - 1))] : null; }
export const WAYS = { rules: "Without a model", text: "Text model", vision: "Vision model or OCR" } as const;
export type Way = keyof typeof WAYS;
export interface DayTotals { day: string; count: number; ways: Record<Way, number>; /** Seconds of reading. */ reading: Sketch; /** Hours from receiving to approving. */ approving: Sketch }
export interface WorkOf { count: number; ways: Record<Way, number>; reading: (number | null)[]; approving: (number | null)[] }
/** 10%, 50% and 90%. */
export const QUANTILES = [0.1, 0.5, 0.9];
export function addUp(days: DayTotals[]): WorkOf {
    const ways = { rules: 0, text: 0, vision: 0 }; for (const d of days) for (const w of Object.keys(ways) as Way[]) ways[w] += d.ways[w] ?? 0;
    const r = mergeSketches(days.map(d => d.reading)), a = mergeSketches(days.map(d => d.approving)); return { count: sum(days.map(d => d.count)), ways, reading: QUANTILES.map(q => quantile(r, q)), approving: QUANTILES.map(q => quantile(a, q)) };
}
