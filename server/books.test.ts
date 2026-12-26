/** Ledger, payments, tax, statements and missing invoices: arithmetic without a database. */
import { describe, expect, it } from "vitest";
import { accountOf, amounts, balances, compareStatement, dueOf, ledger, openInvoices, regularSuppliers, share, usualDays, vatByMonth, weeks, withheldTax, withoutWithheld, type BookInvoice, type Payment, type StatementRow } from "@shared/books";
import { groupByWords, carbonSettings, GROUPS, perEuro } from "@shared/carbon";
import { ACCOUNTS, kindByWords, KIND_IDS, KINDS, planWith } from "@shared/kinds";
import { fit, measures } from "@shared/measures";

const plan = planWith({});
let id = 0;
const inv = (o: Partial<BookInvoice> & { lineKinds?: [number, any, any?][] } = {}): BookInvoice => {
    const { lineKinds, ...rest } = o;
    return { id: ++id, number: "A 62", date: "2026-11-30", supplierKey: "S", supplier: "Sample", vatNumber: "123456783", currency: "EUR", credit: false, approved: true, net: 110000, vat: 26400, total: 136400, withheld: null, iban: null, due: { date: null, basis: null, days: null },
        lines: (lineKinds ?? [[110000, "goods"]]).map(([net, kind, vatRate], k) => ({ id: k, description: "x", code: null, erpCode: null, net, vatRate: vatRate ?? 24, kind, how: "person" as const })), ...rest };
};
const pay = (i: BookInvoice, amount: number, date: string, n = ++id): Payment => ({ id: n, invoiceId: i.id, amount, date, how: "bank" });
const rows = (i: BookInvoice, p: Payment[] = []) => ledger([i], p, plan).entries.map(e => e.rows.map(r => `${r.account} ${r.debit}/${r.credit}`));

describe("ledger", () => {
    it("writes the entry of an invoice", () => { expect(rows(inv())).toEqual([["20.02 110000/0", "54.02.02 26400/0", "50.01 0/136400"]]); });
    it("puts withheld tax aside, whichever total is printed", () => {
        const want = [["64.01 151200/0", "50.01 0/120960", "54.03.02 0/30240"]], o = { net: 151200, vat: 0, withheld: 30240, lineKinds: [[151200, "services", 0]] as any };
        expect(rows(inv({ ...o, total: 151200 }))).toEqual(want); expect(rows(inv({ ...o, total: 120960 }))).toEqual(want);
    });
    it("turns a credit note around, and a payment closes the supplier", () => {
        expect(rows(inv({ credit: true }))).toEqual([["20.02 0/110000", "54.02.02 0/26400", "50.01 136400/0"]]);
        const i = inv(); expect(rows(i, [pay(i, 136400, "2026-12-10")])[1]).toEqual(["50.01 136400/0", "38.02 0/136400"]);
    });
    it("adds VAT that can't be deducted to the cost", () => {
        expect(rows(inv({ net: 30000, vat: 7200, total: 37200, lineKinds: [[10000, "hospitality"], [20000, "goods"]] }))).toEqual([["64.12 12400/0", "20.02 20000/0", "54.02.02 4800/0", "50.01 0/37200"]]);
    });
    it("shares VAT by the rate of each line", () => {
        expect(rows(inv({ net: 20000, vat: 1300, total: 21300, lineKinds: [[10000, "hospitality", 13], [10000, "goods", 0]] }))[0]).toEqual(["64.12 11300/0", "20.02 10000/0", "50.01 0/21300"]);
    });
    it("is always in balance, also with strange amounts", () => {
        for (let k = 0; k < 400; k++) {
            const r = (n: number) => Math.floor(Math.random() * n), net = r(99999) + 1, vat = r(net), kinds = Array.from({ length: r(6) }, () => [r(50000), KIND_IDS[r(KIND_IDS.length)], [0, 6, 13, 24][r(4)]] as [number, any, any]);
            const i = inv({ net, vat, total: net + vat + r(5) - 2, withheld: r(3) ? null : r(net), credit: !r(4), lineKinds: kinds });
            for (const e of ledger([i], [pay(i, r(1000) + 1, "2026-12-01")], plan).entries) {
                expect(e.rows.reduce((s, x) => s + x.debit - x.credit, 0)).toBe(0);
                expect(e.rows.every(x => x.debit >= 0 && x.credit >= 0 && Number.isInteger(x.debit + x.credit))).toBe(true);
            }
        }
    });
    it("leaves out what can't be right, and says why", () => {
        const { entries, problems } = ledger([inv({ total: 1 }), inv({ currency: "USD" }), inv({ date: null }), inv({ total: null }), inv({ approved: false })], [], plan);
        expect(entries).toEqual([]); expect(problems.map(p => p.why)).toEqual(["Net 1100,00 and VAT 264,00 don't give the total 0,01.", "It is in USD. The ledger needs the amount in euro.", "The date was not read.", "The total was not read."]);
    });
    it("counts lines that nobody confirmed, and shares when lines are missing", () => {
        const i = inv({ lineKinds: [[50000, "goods"], [50000, null]] }); i.lines[1].how = null;
        const [e] = ledger([i], [], plan).entries;
        expect([e.open, e.note, e.rows.map(r => r.debit)]).toEqual([1, "The lines add up to 1000,00. The net amount 1100,00 was shared between them.", [55000, 55000, 26400, 0]]);
        expect(ledger([inv({ lineKinds: [] })], [], plan).entries[0]).toMatchObject({ open: 1, rows: [{ account: "64.12", debit: 110000 }, {}, {}] });
    });
    it("sums the accounts, and follows the accountant's plan", () => {
        const i = inv(), b = balances(ledger([i], [pay(i, 36400, "2026-12-01")], planWith({ goods: { account: "24.02", category: "nonsense" } })).entries);
        expect(b.map(x => [x.account, x.debit - x.credit])).toEqual([["24.02", 110000], ["38.02", -36400], ["50.01", -100000], ["54.02.02", 26400]]);
    });
});
describe("payments", () => {
    it("lists what is left, late ones first", () => {
        const a = inv({ due: { date: "2026-12-20", basis: "printed", days: 20 } }), b = inv({ due: { date: "2027-01-06", basis: "printed", days: 30 } }), c = inv(), d = inv({ due: { date: "2026-12-30", basis: "usual", days: 30 } }), n = inv({ credit: true });
        const open = openInvoices([c, b, a, d, n], [pay(a, 100000, "2026-12-01"), pay(d, 136400, "2026-12-02")], "2026-12-26");
        expect(open.map(o => [o.invoice.id, o.left, o.late])).toEqual([[a.id, 36400, 6], [b.id, 136400, 0], [c.id, 136400, null], [n.id, -136400, null]]);
        const w = weeks(open, "2026-12-26"); expect(w.weeks.map(x => [x.from, x.amount, x.late])).toEqual([["2026-12-21", 36400, 36400], ["2026-12-28", 0, 0], ["2027-01-04", 136400, 0], ["2027-01-11", 0, 0]]); expect([w.later, w.undated]).toEqual([0, 136400]);
    });
    it("knows where a due date comes from", () => {
        const o = { date: "2026-11-30", person: null, printed: null, terms: null, agreed: null, usual: null };
        expect(dueOf({ ...o, printed: "2026-12-30", terms: 60 })).toEqual({ date: "2026-12-30", basis: "printed", days: 30 }); expect(dueOf({ ...o, terms: 60, agreed: 10 })).toMatchObject({ date: "2027-01-29", basis: "terms" });
        expect(dueOf({ ...o, printed: "2025-01-01", usual: 30 })).toMatchObject({ basis: "usual" }); expect(dueOf({ ...o, terms: 0 })).toMatchObject({ date: "2026-11-30", basis: "cash" }); expect(dueOf(o).date).toBeNull(); expect(dueOf({ ...o, person: "2027-01-01", printed: "2026-12-30" }).basis).toBe("person");
        expect([usualDays([30, 30, 30, 60]), usualDays([30, 30]), usualDays([30, 30, 30, 60, 60, 60])]).toEqual([30, null, null]);
    });
    it("loses no cent when it shares", () => { expect(share(100, [1, 1, 1])).toEqual([34, 33, 33]); expect(share(5, [0, 0])).toEqual([5, 0]); });
});
describe("tax", () => {
    it("is due at the end of the second month after each payment", () => {
        const o = { net: 151200, vat: 0, total: 151200, withheld: 30240, lineKinds: [[151200, "services", 0]] as any }, a = inv(o), b = inv(o), c = inv({ ...o, approved: false });
        expect(withheldTax([a, b, c], [pay(a, 60480, "2026-12-10"), pay(a, 60480, "2026-10-20")]).map(w => [w.invoiceId, w.amount, w.by, w.rate])).toEqual([[a.id, 15120, "2026-12-31", 20], [a.id, 15120, "2027-02-28", 20], [b.id, 30240, null, 20]]);
        expect(withoutWithheld([a, inv(), inv({ supplierKey: "T" })]).map(x => x.supplierKey)).toEqual(["S"]);
    });
    it("adds up VAT by month", () => { expect(vatByMonth(ledger([inv(), inv({ credit: true, net: 10000, vat: 2400, total: 12400 }), inv({ date: "2026-10-01" })], [], plan).entries)).toEqual([{ month: "2026-11", net: 100000, vat: 24000, notDeducted: 0 }, { month: "2026-10", net: 110000, vat: 26400, notDeducted: 0 }]); });
});
describe("supplier statement", () => {
    const st = (date: string, document: string, debit: number, credit = 0, balance: number | null = null): StatementRow => ({ date, document, debit, credit, balance });
    it("finds the invoice that explains the difference", () => {
        const a = inv({ number: "A 58", date: "2026-11-05", net: 50000, vat: 12000, total: 62000 }), b = inv(), pays = [pay(a, 62000, "2026-12-10")];
        const c = compareStatement([st("2026-11-05", "ΤΙΜ Α58", 62000, 0, 62000), st("2026-11-30", "ΤΙΜ Α62", 136400, 0, 198400), st("2026-12-08", "ΤΙΜ Α63", 24800, 0, 223200), st("2026-12-11", "ΕΙΣΠΡΑΞΗ 991", 0, 62000, 161200)], accountOf("S", [a, b], pays), [a, b])!;
        expect(c.rows.map(r => r.state)).toEqual(["same", "same", "theirs", "same"]); expect([c.ourBalance, c.theirBalance, c.difference, c.explained, c.before]).toEqual([136400, 161200, 24800, 24800, 0]);
    });
    it("tells a wrong amount, one that waits for approval, one that they forgot, and older balances", () => {
        const a = inv({ number: "10", date: "2026-11-05" }), b = inv({ number: "11", date: "2026-11-06", approved: false }), c = inv({ number: "12", date: "2026-11-07" });
        const r = compareStatement([{ date: null, document: "Από μεταφορά", debit: 5000, credit: 0, balance: 5000 }, st("2026-11-05", "10", 134600, 0, 139600), st("2026-11-06", "11", 136400, 0, 276000), st("2026-11-09", "13", 100, 0, 276100)], accountOf("S", [a, b, c], []), [a, b, c])!;
        expect(r.rows.map(x => [x.document, x.state])).toEqual([["10", "amount"], ["11", "waiting"], ["12", "ours"], ["13", "theirs"]]); expect(r.before).toBe(5000);
    });
    it("explains withheld tax, which a supplier may not have taken off", () => {
        const a = inv({ number: "Α 40", net: 151200, vat: 0, total: 151200, withheld: 30240 }), r = compareStatement([st("2026-11-30", "Α 40", 151200)], accountOf("S", [a], []), [a])!;
        expect(r.rows[0]).toMatchObject({ state: "amount", withheld: true }); expect([r.difference, r.before]).toEqual([30240, 0]);
    });
    it("doesn't take another number for the same one", () => {
        const a = inv({ number: "A 62" }), r = compareStatement([st("2026-10-01", "Β 62", 5000), st("2026-10-01", "1620", 5000)], accountOf("S", [a], []), [a])!; expect(r.rows.map(x => x.state)).toEqual(["theirs", "theirs"]);
    });
});
describe("invoices that did not arrive", () => {
    const at = (key: string, dates: string[], total = 18600) => dates.map(date => ({ supplierKey: key, supplier: key, date, total }));
    it("finds a missing month, one that is expected, and leaves out irregular suppliers", () => {
        const r = regularSuppliers([...at("clean", ["2026-07-03", "2026-08-04", "2026-09-02", "2026-11-03", "2026-12-04"]), ...at("net", ["2026-07-24", "2026-08-25", "2026-09-24", "2026-10-26", "2026-11-24"]), ...at("odd", ["2026-01-03", "2026-02-04", "2026-07-02", "2026-12-03"]), ...at("few", ["2026-10-01", "2026-11-01"]), ...at("daily", ["2026-10-01", "2026-10-02", "2026-10-05", "2026-11-01", "2026-11-04", "2026-09-01", "2026-09-02", "2026-08-01", "2026-08-05"])], "2026-12-26");
        expect(r.map(x => [x.supplierKey, x.every, x.missing, x.expected?.month ?? null])).toEqual([["clean", 1, ["2026-10"], null], ["net", 1, [], "2026-12"]]);
    });
    it("knows a rhythm of two months, and asks once when the invoices stopped", () => {
        const [p] = regularSuppliers(at("power", ["2026-02-10", "2026-04-11", "2026-06-10", "2026-08-10", "2026-10-12"]), "2026-12-26"); expect([p.every, p.missing, p.ended]).toEqual([2, ["2026-12"], false]);
        const [q] = regularSuppliers(at("old", ["2026-01-10", "2026-02-10", "2026-03-10", "2026-04-10"]), "2026-12-26"); expect([q.ended, q.missing, q.expected]).toEqual([true, [], null]);
    });
});
describe("sizes", () => {
    const m = (t: string) => measures(t).map(x => `${x.kind} ${x.value}`);
    it("reads Greek and English", () => {
        expect(m("Χαρτί Α4 80γρ λευκό")).toEqual(["paper A4", "weight 80"]); expect(m("Copy paper A4 80gr/m2")).toEqual(["paper A4", "weight 80"]); expect(m("Χλώριο 5 λίτρα")).toEqual(["volume 5000"]); expect(m("Λαμπτήρας LED 9,5W 230V")).toEqual(["power 9.5", "voltage 230"]);
        expect(m("Σακούλες 80x110 10τεμ.")).toEqual(["size 80X110", "count 10"]); expect(m("Toner HP 305 black")).toEqual(["number 305"]); expect(m("Καλώδιο 1,5 m")).toEqual(["length 1500"]); expect(m("Συμβουλευτικές υπηρεσίες")).toEqual([]); expect(m("1kg")).toEqual(m("1000 γρ."));
    });
    it("compares only what both say", () => {
        expect(fit("Copy paper A4 80gr white", "Χαρτί Α4 80gr λευκό")).toEqual({ fits: ["A4", "80gr"], differs: [], factor: 1 }); expect(fit("Copy paper A4", "Χαρτί Α3 80gr")).toEqual({ fits: [], differs: [{ asked: "A4", has: "Α3" }], factor: 0.75 });
        expect(fit("Paper", "Χαρτί Α4")).toEqual({ fits: [], differs: [], factor: 1 }); expect(fit("Lamp 50W", "Λάμπα 100W 2τεμ").differs).toEqual([{ asked: "50W", has: "100W" }]); expect(fit("Olive oil 1L", "Ελαιόλαδο 1000ml").fits).toEqual(["1L"]);
    });
});
describe("kinds and carbon", () => {
    it("uses only known codes", () => { for (const k of Object.values(KINDS)) { expect(ACCOUNTS[k.account]).toBeTruthy(); expect(k.category).toMatch(/^category2_\d$/); } expect(new Set(Object.values(GROUPS).map(g => g.naics)).size).toBe(Object.keys(GROUPS).length); });
    it("decides by clear words only", () => {
        expect(["Ηλεκτρικό ρεύμα Νοεμβρίου", "Συμμετοχή σε ερευνητικό πρόγραμμα", "Internet connection", "Ενοίκιο Δεκεμβρίου", "Χαρτί Α4", "Διάφορα"].map(kindByWords)).toEqual(["energy", "services", "telecom", "rent", null, null]);
        expect(["Χαρτί Α4 80gr", "Χαρτί υγείας", "Χλωρίνη 5L", "Toner HP 305", "Διάφορα", "Ηλεκτρικό ρεύμα"].map(groupByWords)).toEqual(["paper", "tissue", "cleaning", "ink", null, "electricity"]);
    });
    it("converts the factors, and takes the person's own", () => {
        const s = carbonSettings({ own: { paper: 0.5, electricity: 9999, nonsense: 1 }, usdPerEur: "x" }); expect(perEuro("paper", s)).toBe(0.5); expect(perEuro("electricity", s)).toBeNull(); expect(perEuro("ink", s)).toBeCloseTo(0.386 * 1.053, 6);
    });
});
it("refuses amounts that contradict each other", () => { expect(amounts({ net: 100, vat: null, total: 124, withheld: null })).toEqual({ net: 100, vat: 24, withheld: 0, payable: 124 }); expect(typeof amounts({ net: 10, vat: 0, total: 10, withheld: 20 })).toBe("string"); });
