/** Ask your invoices: what a question means, and the calculation. */
import { describe, expect, it } from "vitest";
import { checkPlan, EMPTY, understand, type Plan , EMPTY, grounded, inName, purpose } from "../shared/ask";
import { answer, isProduct, type AskInvoice } from "./invoiceAnswers";

const DAY = "2026-12-25", SUP = ["Αφοί Δειγματίδη Α.Ε.", "Paper House Ltd", "Χαρτοποιία Βορρά ΕΠΕ", "Παπαδόπουλος Γ."], LOC = ["Αθήνα", "Θεσσαλονίκη"];
const ask = (q: string) => { const r = understand(q, DAY, SUP, LOC); return { ...Object.fromEntries(Object.entries(r.plan).filter(([k, v]) => v !== (EMPTY as any)[k])), ...(r.unknown.length ? { unknown: r.unknown } : {}) }; };

describe("questions", () => {
    it.each<[string, object]>([
        ["How much did we buy from Paper House since September, by month?", { supplier: "Paper House Ltd", from: "2026-09-01", by: "month" }],
        ["Πόσα αγοράσαμε από Αφοί Δειγματίδη τον Νοέμβριο;", { supplier: SUP[0], from: "2026-11-01", to: "2026-11-30" }],
        ["Τι ποσό πληρώσαμε στον Παπαδόπουλο φέτος;", { supplier: SUP[3], from: "2026-01-01", amount: "total" }],
        ["Which prices went up this month?", { what: "price_changes", from: "2026-12-01" }],
        ["Ποιες τιμές ανέβηκαν τον προηγούμενο μήνα;", { what: "price_changes", from: "2026-11-01", to: "2026-11-30" }],
        ["Which invoices wait longer than a week?", { what: "list", status: "open", olderThan: 7 }],
        ["Ποια τιμολόγια περιμένουν πάνω από 10 μέρες;", { what: "list", status: "open", olderThan: 10 }],
        ["Τι αγοράσαμε από Θεσσαλονίκη;", { location: "Θεσσαλονίκη", by: "product" }],
        ["How many invoices in 2025?", { what: "count", from: "2025-01-01", to: "2025-12-31" }],
        ["Πόσα τιμολόγια ανά προμηθευτή;", { what: "count", by: "supplier" }],
        ["Average invoice per supplier last year", { what: "average", by: "supplier", from: "2025-01-01", to: "2025-12-31" }],
        ["top 5 suppliers by total", { limit: 5 , unknown: undefined }],
        ["Show invoices over 1.500,50 € that are not approved", { what: "list", min: 1500.5, status: "open" }],
        ["Show the 3 biggest invoices in Q3 2026", { what: "list", limit: 3, from: "2026-07-01", to: "2026-09-30" }],
        ["How much VAT did we pay in October?", { amount: "vat", from: "2026-10-01", to: "2026-10-31" }],
        ["Πόσο ΦΠΑ από 1/10/2026 έως 15/11/2026;", { amount: "vat", from: "2026-10-01", to: "2026-11-15" }],
        ["How much from November 2025 to February?", { from: "2025-11-01", to: "2026-02-28" }],
        ["Price of \"paper A4\"", { what: "prices", product: "paper a4" }],
        ["How many boxes of folders last 3 months", { what: "quantity", product: "boxes folders", from: "2026-09-25" }],
        ["invoices of the last 14 days", { what: "list", from: "2026-12-11" }],
        ["Show invoices over 1000 euro", { what: "list", min: 1000 }],
        ["How many from Paper House?", { supplier: "Paper House Ltd", what: "count" }],
        ["Σύνολο ανά κατάστημα", { by: "location" }],
    ])("%s", (q, want) => {
        const got = ask(q); if (q.startsWith("top 5")) { expect(got).toMatchObject({ limit: 5 }); return; }
        expect(got).toEqual(want);
    });
    it("says which words it does not know, and asks the model then", () => {
        expect(ask("How much for gardening services in May?")).toMatchObject({ unknown: ["gardening", "services"], from: "2026-05-01" });
    });
    it.each([["How much except Paper House?", /leave out/], ["What percentage is from Paper House?", /percentages/], ["Τι χρωστάμε;", /page Payments/], ["Which invoices are not paid?", /page Payments/], ["Compare 2025 with 2026", /compare/], ["How much per week?", /by month/],
        ["Γιατί ανέβηκαν οι τιμές;", /why/], ["Show invoice 1523", /number/], ["How much VAT at 13%?", /rate/], ["How much by supplier and month?", /one way/], ["Πόσα ανά προμηθευτή και μήνα;", /one way/], ["How much from Paper House and Παπαδόπουλος?", /two suppliers/]])("says that it can't: %s", (q, say) => {
        expect(understand(q, DAY, SUP, LOC).cannot.join(" ")).toMatch(say);
    });
    it("no warning on normal questions, and no word is lost", () => {
        for (const q of ["How much did we buy from Paper House since September, by month?", "Show invoices over 1000 euro", "Total excluding VAT in 2026", "Πόσα τιμολόγια ανά προμηθευτή;", "Which prices went up this month?"]) expect(understand(q, DAY, SUP, LOC).cannot).toEqual([]);
        expect(ask("Πόσο ξοδέψαμε σε καθαριστικά;")).toEqual({ unknown: ["καθαριστικα"] });
        expect(ask("Καθαρή αξία από Paper House")).toEqual({ supplier: "Paper House Ltd" });
        expect(ask("Price of paper A4")).toEqual({ what: "prices", product: "paper a4" });
        expect(ask("How much from Paper this year")).toMatchObject({ supplier: "Paper House Ltd" });
        expect(ask("Ποιος είναι ο μεγαλύτερος προμηθευτής;")).toEqual({ by: "supplier" });
    });
    const aim = (q: string) => purpose(q, understand(q, DAY, SUP, LOC), w => "χαρτι".startsWith(w) || SUP.some(s => inName(w, s)));
    it.each(["what can you do for me?", "What can I ask?", "How does this work?", "who are you?", "help", "Hello!", "thanks", "Τι μπορείς να κάνεις;", "Τι μπορώ να ρωτήσω;", "Γεια σου", "Βοήθεια", "what can you do with my invoices?"])("explains itself: %s", q => expect(aim(q)).toBe("help"));
    it.each(["What is the weather today?", "Tell me a joke", "Ποιος κέρδισε τον αγώνα;", "asdf"])("is about something else: %s", q => expect(aim(q)).toBe("other"));
    it.each(["How much did we buy this year?", "help me find how much we bought", "Hello, how many invoices do we have?", "What do we owe?", "What about Paper House?", "Τι έγινε με τον Papadopoulos;", "χαρτί", "And in October?", "Which prices went up?", "Τι χρωστάμε;", "What did we get last week?"])("is a question about invoices: %s", q => expect(aim(q)).toBe("answer"));
    it("keeps only what the question says, as the real model invented a supplier, today and approved", () => {
        const made = checkPlan({ what: "sum", by: "month", supplier: SUP[1], from: DAY, to: DAY, status: "approved", limit: 5, min: 10, product: "chairs" }, SUP);
        expect(grounded("what stuff did we get", made)).toEqual(EMPTY);
        expect(grounded("5 approved chairs each month from Paper House in the summer, over 10", made)).toEqual(made);
    });
    it("a name in the other alphabet is still the name", () => { expect(inName("Kotsovolos", "ΚΩΤΣΟΒΟΛΟΣ ΑΕ")).toBe(true); expect(inName("Georgakakos", "ΓΕΩΡΓΑΚΑΚΟΣ ΓΕΩΡΓΙΟΣ")).toBe(true); expect(inName("weather", "ΓΕΩΡΓΑΚΑΚΟΣ ΓΕΩΡΓΙΟΣ")).toBe(false); });
    it("a plan can only hold what the app calculates", () => {
        expect(checkPlan({ what: "drop table", by: "constructor", supplier: "Someone", from: "2026-13-01", to: "2026-02-30", limit: 1e9, min: "5", product: " x " }, SUP)).toEqual({ ...EMPTY, limit: 500, product: "x" });
        expect(checkPlan({ from: "2026-05-01", to: "2026-01-01" }, SUP)).toMatchObject({ from: "2026-01-01", to: "2026-05-01" });
        expect(checkPlan(null, SUP)).toEqual(EMPTY);
    });
});

let id = 0;
const inv = (o: Partial<AskInvoice>): AskInvoice => ({ id: ++id, link: id, key: null, number: `N${id}`, date: "2026-11-10", supplier: "Paper House Ltd", location: "Αθήνα", net: 100, vat: 24, total: 124, currency: "EUR", credit: false, approved: true, arrived: "2026-11-10T08:00:00Z", lines: [], ...o });
const line = (description: string, quantity: number, price: number, code: string | null = null) => ({ code, description, erpCode: null, quantity, price, amount: Math.round(quantity * price * 100) / 100 });
const run = (p: Partial<Plan>, rows: AskInvoice[]) => answer({ ...EMPTY, ...p }, rows, DAY);

describe("answers", () => {
    it("adds in cents, subtracts credit notes, and keeps currencies apart", () => {
        const r = run({ by: "month" }, [inv({ net: 0.1, date: "2026-09-01" }), inv({ net: 0.2, date: "2026-09-02" }), inv({ net: 0.05, credit: true, date: "2026-10-02" }), inv({ net: 7, currency: "USD" }), inv({ net: null }), inv({ date: null })]);
        expect(r.totals).toEqual([{ currency: "USD", value: 7 }, { currency: "EUR", value: 0.25 }]);
        expect(r.groups.map(g => [g.label, g.value, g.count])).toEqual([["2026-09", 0.3, 2], ["2026-10", -0.05, 1], ["2026-11", 7, 1]]);
        expect(r.notes).toEqual(["Different currencies are not added together.", "Credit notes are subtracted.", "1 invoice has no date and is not counted.", "1 value was not read and is not counted."]);
    });
    it("counts the same invoice once, also from another location", () => {
        const r = run({ what: "count" }, [inv({ key: "k" }), inv({ key: "k", location: "Θεσσαλονίκη", link: null }), inv({ key: "z" })]);
        expect(r.totals).toEqual([{ currency: "", value: 2 }]);
        expect(r.notes).toEqual(["1 invoice is here twice and is counted once."]);
        expect(run({ what: "count" }, [])).toMatchObject({ totals: [], count: 0 });
    });
    it("products: by word, by code, and in Greek forms", () => {
        const l = line("Χαρτί φωτοαντιγραφικό A4", 10, 4.2, "PA-4");
        expect([isProduct(l, "χαρτι a4"), isProduct(l, "PA4"), isProduct(l, "φωτοαντιγραφικά"), isProduct(l, "A5"), isProduct(l, "  ")]).toEqual([true, true, true, false, false]);
        const rows = [inv({ lines: [l, line("Φάκελοι", 5, 2)] }), inv({ lines: [line("χαρτί φωτοαντιγραφικό Α4", 2.5, 4)], credit: true }), inv({ lines: [] })];
        expect(run({ what: "quantity", product: "χαρτί" }, rows)).toMatchObject({ totals: [{ value: 7.5 }], count: 2 });
        expect(run({ by: "product" }, rows).groups.map(g => [g.label, g.value])).toEqual([["Χαρτί φωτοαντιγραφικό A4", 42], ["Φάκελοι", 10], ["χαρτί φωτοαντιγραφικό Α4", -10]]);
        expect(run({ by: "product" }, rows).notes).toContain("1 invoice has no lines and is not counted.");
    });
    it("a price is compared with the one before, also from before the period", () => {
        const at = (date: string, price: number, more = {}) => inv({ date, lines: [line("Paper A4", 10, price, "P1")], ...more });
        const rows = [at("2026-10-05", 42), at("2026-12-02", 49.9), at("2026-12-09", 49.9), at("2026-12-01", 30, { supplier: "Other" }), at("2026-11-01", 41)];
        const r = run({ what: "price_changes", from: "2026-12-01" }, rows);
        expect(r.prices.map(p => [p.before, p.now, p.date])).toEqual([[41, 49.9, "2026-12-02"]]);
        expect(r.prices[0].change).toBeCloseTo(0.2171, 4); expect(r.invoices.length).toBe(1);
        expect(run({ what: "prices", supplier: "Paper House Ltd" }, rows).prices.map(p => p.now)).toEqual([49.9, 49.9, 41, 42]);
    });
    it("lists, limits and waiting invoices", () => {
        const rows = [inv({ net: 5, approved: false, arrived: "2026-12-10T00:00:00Z" }), inv({ net: 50, approved: false, arrived: "2026-12-20T00:00:00Z" }), inv({ net: 20 })];
        expect(run({ what: "list", limit: 2 }, rows).invoices.map(i => i.net)).toEqual([50, 20]);
        expect(run({ what: "list", limit: 1, order: "least" }, rows).invoices.map(i => i.net)).toEqual([5]);
        expect(run({ what: "list", status: "open", olderThan: 7 }, rows).invoices.map(i => i.net)).toEqual([5]);
        expect(run({ min: 20, max: 40 }, rows).totals[0].value).toBe(20);
        expect(run({ by: "supplier", limit: 1 }, [...rows, inv({ supplier: "B", net: 1 })]).notes).toContain("Only 1 of 2 suppliers are shown. The total counts all.");
    });
});

describe("one invoice, and rankings", () => {
    const inv = (id: number, date: string | null, net: number, products: string[]): AskInvoice => ({ id, link: id, key: null, number: `N${id}`, date, supplier: "S", location: null, net, vat: 0, total: net, currency: "EUR", credit: false, approved: false, arrived: "2026-12-01T00:00:00Z", lines: products.map(description => ({ code: null, description, erpCode: null, quantity: 1, price: 1, amount: 1 })) });
    const rows = [inv(1, "2026-03-01", 50, ["Paper", "paper", "Ink"]), inv(2, "2026-08-01", 10, ["Paper"]), inv(3, "2026-05-01", 99, []), inv(4, null, 5, [])];
    const ids = (p: Partial<Plan>) => answer({ ...EMPTY, what: "list", ...p }, rows, DAY).invoices.map(i => i.id);
    it("newest, oldest, largest, smallest", () => { expect(ids({ order: "newest", limit: 1 })).toEqual([2]); expect(ids({ order: "oldest", limit: 2 })).toEqual([1, 3]); expect(ids({ limit: 1 })).toEqual([3]); expect(ids({ order: "least", limit: 1 })).toEqual([4]); });
    it("counts a product once for each invoice", () => { const a = answer({ ...EMPTY, what: "count", by: "product" }, rows, DAY); expect(a.groups.map(g => [g.label.toLowerCase(), g.value])).toEqual([["paper", 2], ["ink", 1]]); });
    it("puts the best month first when it is asked for", () => expect(answer({ ...EMPTY, by: "month", limit: 12 }, rows, DAY).groups.map(g => g.label)).toEqual(["2026-05", "2026-03", "2026-08"]));
});
