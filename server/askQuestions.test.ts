/** Everyday questions, Greek and English. Each one must be understood without the model. */
import { describe, expect, it } from "vitest";
import { inName, purpose, understand } from "../shared/ask";
const S = ["ΓΕΩΡΓΑΚΑΚΟΣ ΓΕΩΡΓΙΟΣ ΠΕΤΡΟΣ", "Paper House Ltd"], [G, P] = S;
const newest = { what: "list", order: "newest", limit: 1 }, oldest = { what: "list", order: "oldest", limit: 1 }, big = { what: "list", limit: 1 }, small = { what: "list", order: "least", limit: 1 };
const jul = { from: "2026-07-01", to: "2026-07-31" }, jun = { from: "2026-06-01", to: "2026-06-30" }, aug = { from: "2026-08-01", to: "2026-08-31" }, lastWeek = { from: "2026-12-14", to: "2026-12-20" }, yesterday = { from: "2026-12-25", to: "2026-12-25" };
const Q: [string, Record<string, unknown>][] = [
    ["Ποιο τιμολόγιο είναι πιο πρόσφατο;", newest], ["Ποιο ειναι το πιο προσφατο τιμολογιο;", newest], ["Ποιο είναι το τελευταίο τιμολόγιο;", newest], ["Ποιο είναι το πιο παλιό τιμολόγιο;", oldest], ["Ποιο είναι το μεγαλύτερο τιμολόγιο;", big], ["Ποιο είναι το πιο ακριβό τιμολόγιο;", big],
    ["Ποιο τιμολόγιο έχει το μικρότερο ποσό;", small], ["Δείξε μου τα τελευταία 3 τιμολόγια", { ...newest, limit: 3 }], ["Τα 5 μεγαλύτερα τιμολόγια", { ...big, limit: 5 }], ["Δείξε μου όλα τα τιμολόγια", { what: "list" }],
    ["Πόσα τιμολόγια έχω;", { what: "count" }], ["Πόσα τιμολόγια έχουμε συνολικά;", { what: "count" }], ["Πόσο πληρώσαμε συνολικά;", { amount: "total" }], ["Πόσα τιμολόγια ήρθαν τον Αύγουστο;", { what: "count", ...aug }],
    ["Πόσα λεφτά δώσαμε στον Γεωργακάκο;", { amount: "total", supplier: G }], ["Πότε ήταν το τελευταίο τιμολόγιο από τον Γεωργακάκο;", { ...newest, supplier: G }], ["Ποιοι είναι οι προμηθευτές μου;", { by: "supplier" }], ["Πόσους προμηθευτές έχουμε;", { by: "supplier" }],
    ["Ποια τιμολόγια δεν έχουν εγκριθεί;", { what: "list", status: "open" }], ["Ποια τιμολόγια είναι σε εκκρεμότητα;", { what: "list", status: "open" }], ["Ποιος μήνας είχε τα περισσότερα έξοδα;", { by: "month", limit: 12 }], ["Τι αγοράσαμε περισσότερο;", { by: "product" }],
    ["Ποιο προϊόν αγοράζουμε πιο συχνά;", { what: "count", by: "product" }], ["Σύνολο ΦΠΑ για το 2026", { amount: "vat", from: "2026-01-01", to: "2026-12-31" }], ["Πόσα έξοδα είχαμε τον Ιούλιο;", jul], ["Τιμολόγια Ιουνίου", { what: "list", ...jun }], ["Τιμολόγια πάνω από 1000 ευρώ", { what: "list", min: 1000 }],
    ["Τιμολόγια της προηγούμενης εβδομάδας", { what: "list", ...lastWeek }], ["Τι ξοδέψαμε χθες;", yesterday], ["Πόσο ξοδέψαμε το πρώτο εξάμηνο;", { from: "2026-01-01", to: "2026-06-30" }], ["Πόσο αγοράσαμε φέτος ανά μήνα;", { by: "month", from: "2026-01-01" }], ["Μέσος όρος τιμολογίων", { what: "average" }],
    ["Which invoice is the most recent?", newest], ["What is the latest invoice?", newest], ["What is the oldest invoice?", oldest], ["Show me the newest invoices", { ...newest, limit: undefined }], ["What is the biggest invoice?", big], ["What is the cheapest invoice?", small], ["Show me the last 3 invoices", { ...newest, limit: 3 }], ["Show all invoices", { what: "list" }],
    ["How many invoices do I have?", { what: "count" }], ["Who are my suppliers?", { by: "supplier" }], ["How many suppliers do we have?", { by: "supplier" }], ["Which month was the most expensive?", { by: "month", limit: 12 }], ["What do we buy most often?", { what: "count", by: "product" }],
    ["How much did we spend last week?", lastWeek], ["How much did we spend yesterday?", yesterday], ["Total expenses in July", jul], ["Invoices from June", { what: "list", ...jun }], ["How much since June?", { from: "2026-06-01" }], ["When was the last invoice from Paper House?", { ...newest, supplier: P }], ["Which invoices are not approved?", { what: "list", status: "open" }],
    ["What did we get from Georgakakos?", { supplier: G }], ["Which supplier do we spend the most with?", { by: "supplier" }], ["Invoices by supplier", { what: "count", by: "supplier" }], ["Ποιο ήταν το πρώτο τιμολόγιο της χρονιάς;", { ...oldest, from: "2026-01-01" }], ["Υπάρχουν τιμολόγια χωρίς έγκριση;", { what: "list", status: "open" }], ["Πόσο μας κόστισε ο Γεωργακάκος το 2026;", { supplier: G, from: "2026-01-01", to: "2026-12-31" }], ["Δώσε μου μια περίληψη", { by: "month" }], ["Give me a summary", { by: "month" }],
    ["Πόσα τιμολόγια έφτασαν αυτή την εβδομάδα;", { what: "count", from: "2026-12-21" }], ["Σε ποιον πληρώνουμε τα περισσότερα;", { by: "supplier", amount: "total" }], ["Who do we pay the most?", { by: "supplier", amount: "total" }], ["Ποια είναι η συνολική αξία των τιμολογίων;", {}], ["Πόσο ΦΠΑ πληρώσαμε το τρίτο τρίμηνο;", { amount: "vat", from: "2026-07-01", to: "2026-09-30" }],
    ["What was my last purchase?", newest], ["Any new invoices today?", { what: "list", from: "2026-12-26" }], ["Biggest supplier this year", { by: "supplier", from: "2026-01-01" }], ["Do I have any invoices from June?", { what: "list", ...jun }],
    ["How much did we buy in the last 3 months?", { from: "2026-09-26" }],
];
describe("everyday questions", () => {
    it.each(Q)("%s", (q, want) => {
        const g = understand(q, "2026-12-26", S, ["Αθήνα"]), got = Object.fromEntries(Object.entries(g.plan).filter(([k, v]) => v !== null && v !== "none" && v !== "any" && !(k === "what" && v === "sum") && !(k === "amount" && v === "net") && !(k === "order" && v === "most")));
        expect({ ...got, unknown: g.unknown }).toEqual({ ...Object.fromEntries(Object.entries(want).filter(([, v]) => v !== undefined)), unknown: [] });
        expect(purpose(q, g, w => S.some(s => inName(w, s)))).toBe("answer");
    });
});
