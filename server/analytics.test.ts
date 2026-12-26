/** The calculations of the page Analytics: known answers, and properties that must always hold. */
import { describe, expect, it } from "vitest";
import { addUp, ALPHA, band, changeOf, exactQuantile, forecast, matrix, mergeSketches, monthsTo, nextMonth, once, overview, priceIndex, quantile, robustScore, sketch, spearman, spreads, together, unusual, whyChanged, type AInvoice } from "@shared/analytics";

let n = 0;
const inv = (location: string, date: string, supplier: string, lines: [string | null, string, number, number, string?][], o: Partial<AInvoice> = {}): AInvoice => ({ id: `i${++n}`, link: n, key: `k${n}`, number: String(n), date, supplier, location, net: lines.reduce((s, l) => s + l[2] * l[3], 0), lines: lines.map(([erpCode, description, quantity, price, unit]) => ({ erpCode, code: null, description, unit: unit ?? null, quantity, amount: quantity * price })), ...o });
/** A fixed sequence, so that a failure can be repeated. */
const random = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };

describe("months and duplicates", () => {
    it("counts over the end of a year", () => { expect(nextMonth("2026-12")).toBe("2027-01"); expect(nextMonth("2026-01", -1)).toBe("2025-12"); expect(monthsTo("2026-02", 3)).toEqual(["2025-12", "2026-01", "2026-02"]); });
    it("counts an invoice of two locations once, the same at every location", () => {
        const a = inv("Πάτρα", "2026-11-02", "S", [["1", "x", 1, 5]], { key: "same" }), b = inv("Αθήνα", "2026-11-02", "S", [["1", "x", 1, 5]], { key: "same" }), c = inv("Αθήνα", "2026-11-03", "S", [], { key: null });
        expect(once([a, b, c])).toEqual([b, c]); expect(once([c, b, a])).toEqual([c, b]);
    });
});

describe("overview", () => {
    it("adds the months, and finds the suppliers that all locations use", () => {
        const o = overview([inv("A", "2026-10-05", "S", [["1", "x", 1, 100]]), inv("A", "2026-11-05", "S", [["1", "x", 1, 150]]), inv("B", "2026-11-06", "S", [["1", "x", 1, 40]]), inv("B", "2026-11-07", "T", [["2", "y", 1, 10]])], "2026-11", ["A", "B", "C"]);
        expect(o).toMatchObject({ spend: 200, before: 100, invoices: 3, suppliers: 2, shared: { suppliers: 1, part: 0.95 } }); expect(o.locations.map(l => l.change)).toEqual([50, null, null]); expect(o.locations[0].spend.slice(-2)).toEqual([100, 150]);
    });
});

describe("why the spending changed", () => {
    it("divides a price change and a quantity change", () => {
        const c = whyChanged([inv("A", "2026-10-05", "S", [["1", "x", 10, 4], ["2", "old", 1, 30]]), inv("A", "2026-11-05", "S", [["1", "x", 14, 5], ["3", "new", 2, 50]])], "2026-10", "2026-11");
        // (5−4)·12 = 12 and (14−10)·4,5 = 18
        expect(c.parts).toEqual({ prices: 12, quantities: 18, added: 100, stopped: -30, other: 0 }); expect(c.after - c.before).toBe(100); expect(c.causes[0]).toMatchObject({ kind: "added", product: "new", amount: 100 });
    });
    it("always adds up to the whole difference, also with credit notes and costs without a line", () => {
        const r = random(7);
        for (let t = 0; t < 200; t++) {
            const list = Array.from({ length: 30 }, () => { const i = inv(["A", "B"][+(r() > 0.5)], `2026-${r() > 0.5 ? "10" : "11"}-0${1 + Math.floor(r() * 9)}`, "S" + Math.floor(r() * 3), Array.from({ length: 1 + Math.floor(r() * 4) }, () => [String(Math.floor(r() * 8)), "p", 1 + Math.floor(r() * 9), Math.round(r() * 1000) / 100] as [string, string, number, number])); i.net += r() > 0.7 ? 7.5 : 0; if (r() > 0.85) i.net = -i.net; return i; });
            const c = whyChanged(list, "2026-10", "2026-11"), parts = Object.values(c.parts).reduce((a, b) => a + b, 0);
            expect(Math.abs(parts - (c.after - c.before))).toBeLessThan(0.1);
            for (const l of c.locations) expect(Math.abs(l.prices + l.quantities + l.added + l.stopped + l.other - l.total)).toBeLessThan(0.05);
        }
    });
});

describe("suppliers and locations", () => {
    it("measures how much depends on a few suppliers", () => {
        const m = matrix([inv("A", "2026-11-01", "S", [["1", "x", 1, 60]]), inv("B", "2026-11-01", "T", [["1", "x", 1, 20]]), inv("B", "2026-11-01", "U", [["2", "only", 1, 20]])], ["A", "B"], "suppliers");
        expect(m.rows[0]).toMatchObject({ name: "S", values: [60, 0], total: 60 }); expect(m.hhi).toBeCloseTo(0.44); expect(m.equal).toBeCloseTo(2.27, 2); expect(m.top3).toBe(1); expect(m.single).toEqual([{ code: "2", name: "only", supplier: "U", amount: 20, locations: 1 }]);
        expect(matrix([inv("A", "2026-11-01", "S", [["1", "x", 1, 60], ["2", "y", 1, 5]])], ["A"], "products", 1)).toMatchObject({ rest: [5], total: 65 });
    });
});

describe("one product, several prices", () => {
    it("weights by quantity, and never compares other units", () => {
        const [s, ...more] = spreads([inv("A", "2026-11-01", "S", [["10", "paper", 10, 4], ["10", "paper", 30, 3.6]]), inv("B", "2026-11-01", "T", [["10", "χαρτί", 20, 4.2, "ΤΕΜ."], ["10", "box", 1, 20, "BOX"]])], new Map([["10", "Copy paper"]]));
        expect(more).toEqual([]); expect(s).toMatchObject({ name: "Copy paper", lowest: 3.7, saving: 10 }); expect(s.prices.map(p => [p.location, p.price])).toEqual([["A", 3.7], ["B", 4.2]]); expect(s.prices[1].above).toBeCloseTo(4.2 / 3.7 - 1);
    });
});

describe("own price index", () => {
    const M = monthsTo("2026-12", 12);
    it("finds the common price change although products are missing in many months", () => {
        const r = random(3), level = M.map((_, t) => 1.01 ** t), list = M.flatMap((m, t) => Array.from({ length: 12 }, (_, p) => p).filter(() => r() > 0.4).map(p => inv("A", `${m}-05`, "S", [[String(p), "p", 1 + Math.floor(r() * 50), (p + 2) * level[t]]])));
        const x = priceIndex(list, M); x.values.forEach((v, t) => expect(v).toBeCloseTo(100 * level[t], 6)); expect(changeOf(x)).toBeCloseTo(1.01 ** 11 - 1, 8);
    });
    it("comes back to 100 after an offer, where a chain of months does not", () => {
        // A price falls for one month, and much more is bought. Then everything is as before.
        const P = [[4, 4], [2, 4], [4, 4], [4, 4]], Q = [[10, 10], [100, 5], [1, 10], [10, 10]], m = M.slice(0, 4), list = P.map((p, t) => inv("A", `${m[t]}-05`, "S", [["1", "a", Q[t][0], p[0]], ["2", "b", Q[t][1], p[1]]]));
        const x = priceIndex(list, m); expect(x.values[3]).toBeCloseTo(100, 6);
        // Month 3 has the prices of month 1 but other quantities. The weights then move this index a little: a known property of the method.
        expect(Math.abs(x.values[2]! - 100)).toBeGreaterThan(1); expect(Math.abs(x.values[2]! - 100)).toBeLessThan(5);
        const w = (t: number) => { const a = P[t].map((p, i) => p * Q[t][i]), s = a[0] + a[1]; return a.map(v => v / s); }, chain = [1, 2, 3].reduce((c, t) => c * Math.exp(P[t].reduce((s, p, i) => s + ((w(t)[i] + w(t - 1)[i]) / 2) * Math.log(p / P[t - 1][i]), 0)), 100);
        expect(chain).toBeCloseTo(86.8, 1);
    });
    it("doesn't join months that no product connects", () => {
        const x = priceIndex([inv("A", "2026-01-05", "S", [["1", "a", 1, 5]]), inv("A", "2026-02-05", "S", [["1", "a", 1, 6], ["1", "a", 1, 6]]), inv("A", "2026-05-05", "S", [["2", "b", 1, 9]]), inv("A", "2026-06-05", "S", [["3", "c", 1, 9]])], M);
        expect(x.values.slice(0, 6)).toEqual([100, expect.closeTo(120), null, null, null, null]); expect(priceIndex([], M).values.every(v => v === null)).toBe(true);
    });
});

describe("buy together", () => {
    it("finds orders of several locations close to each other, and counts only prices that were really paid", () => {
        const list = [inv("A", "2026-11-03", "S", [["1", "x", 40, 4.2]]), inv("B", "2026-11-08", "S", [["1", "x", 90, 4.15]]), inv("A", "2026-05-10", "S", [["1", "x", 120, 3.6]]), inv("A", "2026-02-01", "S", [["1", "x", 300, 3.1]])];
        const [t] = together(list, new Map(), 10); expect(t.groups).toHaveLength(1);
        // Together 130: the price for 120 is known, the one for 300 would be a promise.
        expect(t.groups[0]).toMatchObject({ quantity: 130, best: 3.6, locations: ["A", "B"], saving: 73.5 }); expect(together(list, new Map(), 2)).toEqual([]);
    });
    it("correlates ranks", () => { expect(spearman([1, 2, 3, 4, 5], [9, 7, 5, 3, 1])).toBeCloseTo(-1); expect(spearman([1, 2], [1, 2])).toBeNull(); expect(spearman([1, 1, 1, 1, 1], [1, 2, 3, 4, 5])).toBeNull(); });
});

describe("forecast", () => {
    it("needs six months, and says nothing before", () => { expect(forecast(monthsTo("2026-11", 5), [1, 2, 3, 4, 5]).next).toEqual([]); });
    it("chooses the method that was best on the past", () => {
        const M = monthsTo("2026-11", 30), season = M.map((_, t) => 1000 + 500 * Math.sin((t % 12) / 2)); expect(forecast(M, season)).toMatchObject({ method: "season" });
        const f = forecast(M, M.map(() => 500)); expect(f.next.map(x => [x.month, x.value, x.low, x.high])).toEqual([["2026-12", 500, 500, 500], ["2027-01", 500, 500, 500], ["2027-02", 500, 500, 500]]);
    });
    it("uses only what was known before, and the range holds about what it promises", () => {
        const r = random(11); let hits = 0, of = 0;
        for (let k = 0; k < 300; k++) { const M = monthsTo("2026-11", 24), y = M.map(() => 1000 + 300 * (r() + r() + r() - 1.5)); const f = forecast(M, y); hits += f.inside.hits; of += f.inside.of; const f2 = forecast(M.slice(0, 20), y.slice(0, 20)); if (f.method === f2.method) expect(f.past.slice(0, f2.past.length)).toEqual(f2.past); }
        expect(hits / of).toBeGreaterThan(0.76); expect(hits / of).toBeLessThan(0.9);
    });
    it("takes the corrected quantile", () => { expect(band([1, 2, 3, 4, 5, 6, 7, 8, 9])).toBe(8); expect(band([1, 2, 3])).toBe(3); });
});

describe("unusual invoices", () => {
    const usual = (net: number, d: string, o: Partial<AInvoice> = {}, s = "S", l = "A") => inv(l, d, s, [[null, "x", 1, net]], o);
    const base = [90, 100, 105, 110, 95, 100].map((v, i) => usual(v, `2026-0${i + 3}-05`));
    it("compares with the usual amount of the supplier", () => {
        const big = usual(720, "2026-11-05"), u = unusual([...base, usual(108, "2026-11-02"), big], "2026-11", null);
        expect(u.found).toMatchObject([{ why: "amount", invoices: [big.id] }]); expect(u.points.map(p => p.odd)).toEqual([false, true]); expect(u.found[0].says).toContain("7,2 times"); expect(u.checked).toBe(2);
        expect(unusual([...base.slice(0, 3), usual(720, "2026-11-05")], "2026-11", null).points).toEqual([]);
    });
    it("finds one invoice at two locations, and a purchase divided below the limit", () => {
        const a = usual(100, "2026-11-05", { key: "z" }), b = usual(100, "2026-11-05", { key: "z" }, "S", "B"), c = usual(495, "2026-11-10", {}, "T"), d = usual(498, "2026-11-11", {}, "T"), u = unusual([...base, a, b, c, d], "2026-11", 500);
        expect(u.found.map(f => f.why)).toEqual(["twice", "split"]); expect(u.found[0].says).toContain("A and B"); expect(u.found[1].invoices).toEqual([c.id, d.id]);
        expect(unusual([...base, c, d], "2026-11", null).found).toEqual([]); expect(unusual([c, usual(200, "2026-11-11", {}, "T")], "2026-11", 500).found).toEqual([]);
    });
    it("finds a price that is far from the usual one", () => { const l = ["2026-05-01", "2026-06-01", "2026-07-01", "2026-08-01"].map(d => inv("A", d, "S", [["1", "paper", 10, 4]])); expect(unusual([...l, inv("A", "2026-11-01", "S", [["1", "paper", 10, 40]])], "2026-11", null).found.map(f => f.why).sort()).toEqual(["amount", "price"]); });
    it("is not moved by the outliers themselves", () => { expect(Math.abs(robustScore(100, [10, 10.5, 11, 9.5, 10, 100, 100]))).toBeGreaterThan(3.5); });
});

describe("totals that can be added", () => {
    it("gives the same result when the locations add their sketches, and stays inside the promised error", () => {
        const r = random(5), sites = [0, 1, 2].map(s => Array.from({ length: 400 * (s + 1) }, () => Math.exp(3 * r() + s) * (1 + r()))), all = sites.flat(), merged = mergeSketches(sites.map(sketch));
        expect(merged).toEqual(sketch(all));
        for (const q of [0, 0.1, 0.5, 0.9, 0.99, 1]) { const e = exactQuantile(all, q)!; expect(Math.abs(quantile(merged, q)! - e) / e).toBeLessThanOrEqual(ALPHA + 1e-9); }
        expect(quantile({}, 0.5)).toBeNull();
    });
    it("adds the days", () => { const d = (k: number) => ({ day: `2026-11-0${k}`, count: 2, ways: { rules: 1, text: 1, vision: 0 }, reading: sketch([k]), approving: sketch([k * 10]) }), t = addUp([d(1), d(2), d(3)]); expect(t).toMatchObject({ count: 6, ways: { rules: 3, text: 3, vision: 0 } }); expect(Math.abs(t.reading[1]! - 2)).toBeLessThanOrEqual(0.04); });
});
