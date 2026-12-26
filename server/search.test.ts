/** Search: words, numbers, meaning. */
import { describe, expect, it } from "vitest";
import { match, parts, terms, type SearchDoc } from "../shared/search";

const A: SearchDoc = {
    number: "Α 40", mark: "400012403019041", supplier: "ΓΕΩΡΓΑΚΑΚΟΣ ΓΕΩΡΓΙΟΣ ΠΕΤΡΟΣ", customer: "ΕΡΕΥΝΗΤΙΚΟ ΠΑΝΕΠΙΣΤΗΜΙΑΚΟ ΙΝΣΤΙΤΟΥΤΟ", vats: ["121194734", "090162593"], date: "2026-01-26", amounts: [1512, 0, 1512, 1209.6],
    location: "Αθήνα", file: "TPY_SWARMCHESTRATE_012026.pdf", status: "review_needed", uploader: "Optimus Admin", lines: [{ n: 1, code: null, erpCode: "SRV-01", description: "ΣΥΜΜΕΤΟΧΗ ΣΕ ΕΡΕΥΝΗΤΙΚΟ ΠΡΟΓΡΑΜΜΑ" }],
};
const B: SearchDoc = { ...A, number: "TIM-1540", mark: null, supplier: "Paper House Ltd", customer: null, vats: ["123456783"], date: "2026-11-03", amounts: [1540, 369.6, 1909.6], location: "Θεσσαλονίκη", file: "x.pdf",
    lines: [{ n: 1, code: "297503", erpCode: null, description: "Χαρτί Α4 80gr λευκό" }, { n: 2, code: "INK-40", erpCode: null, description: "Μελάνι μαύρο 40ml" }] };
const why = (q: string, d = A) => match(terms(q), d)?.why.map(r => `${r.field}${r.line ?? ""}`).join(" ") ?? null;

describe("words", () => {
    it.each<[string, string | null, string | null]>([
        ["Α 40", "number", null], ["A 40", "number", null], ["α40", "number", null], ["40", "number", null], ["TIM1540", null, "number"], ["1540", null, "number"],
        ["Γεωργακάκος", "supplier", null], ["γεωργακακου", "supplier", null], ["paper", null, "supplier"], ["121194734", "vat", null], ["400012403019041", "mark", null], ["4000", "mark", null],
        ["πρόγραμμα", "line1", null], ["ερευν προγρ", "line1", null], ["χαρτι α4", null, "line1"], ["80gr", null, "line1"], ["297503", null, "code1"], ["SRV-01", "code1", null],
        ["1512", "amount", null], ["1.512,00", "amount", null], ["1512.00 €", "amount", null], ["1209", "amount", null], ["1.209,61", null, null], ["1.909,60", null, "amount"], ["369", null, "amount"],
        ["26/01/2026", "date", null], ["01/2026", "date", null], ["2026-11-03", null, "date"], ["2026", "date", "date"], ["θεσσαλονίκη", null, "location"], ["swarm", "file", null], ["review", "status", "status"],
        ["γεωργακάκος πρόγραμμα 01/2026", "supplier line1 date", null], ["γεωργακάκος μελάνι", null, null], ["", null, null], ["  - / ", null, null], ["ρο", null, null],
    ])("%s", (q, a, b) => expect([why(q), why(q, B)]).toEqual([a, b]));
    it("a short number is not found inside a longer one", () => { expect(match(terms("154"), B)).toBeNull(); expect(match(terms("12"), A)).toBeNull(); expect(match(terms("503"), B)).toBeNull(); });
    it("the number of an invoice counts more than a file name", () => expect(match(terms("α 40"), A)!.score).toBeGreaterThan(match(terms("swarm"), A)!.score));
    it("the line with all the words is shown", () => expect(match(terms("μαύρο μελάνι"), B)!.why).toEqual([{ field: "line", text: "Μελάνι μαύρο 40ml", line: 2 }]));
});

describe("what the meaning may replace", () => {
    const p = (q: string) => { const r = parts(terms(q), [A, B]); return [r.fixed.map(t => t.raw).join(" "), r.free]; };
    it("numbers, dates and names stay as they are", () => {
        expect(p("copy sheets 2026")).toEqual(["2026", "copy sheets"]);
        expect(p("γεωργακάκος έρευνα 1512")).toEqual(["γεωργακάκος 1512", "έρευνα"]);
        expect(p("φύλλα Α4 Θεσσαλονίκη")).toEqual(["Θεσσαλονίκη", "φύλλα Α4"]);
        expect(p("α40")).toEqual(["α40", ""]);
        expect(p("1512")).toEqual(["1512", ""]);
    });
});
