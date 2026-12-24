/** Knowledge about how invoices are printed: remembering, using for all, and sharing between locations. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { linkNodes, startMockOptimusDb, type MockOptimusDb } from "./optimusdb/mockOptimusDbServer";

let athens: MockOptimusDb, patra: MockOptimusDb;
let k: typeof import("./knowledgeDb"), t: typeof import("./layoutTemplateDb"), s: typeof import("./sharedKnowledge"), sync: typeof import("./sharedInvoices").syncNow;
const STORE = "oi_reading_knowledge";
const docs = (n: MockOptimusDb) => Array.from(n.docs.get(STORE)?.values() ?? []) as any[];
const DATE = { kind: "date" as const, key: "dd. month yyyy dezember=12", value: { parts: ["D", ". ", "MON", " ", "Y"], months: { dezember: 12 } }, says: "“30. Dezember 2026” is 30/12/2026" };
const WORD = { kind: "word" as const, key: "Nettobetrag", value: { field: "net_total" }, says: "“Nettobetrag” means Net total" };
const sup = (n: number) => ({ vat: `DE12345678${n}`, name: `Muster ${n}` });
const LAYOUT = {
    segments: [{ label: "description" as const, x0: 0.1, x1: 0.6 }, { label: "net_amount" as const, x0: 0.6, x1: 0.9 }], top: 0.3, headings: { description: "Bezeichnung" },
    fields: [
        { key: "net_total" as const, x0: 0.7, y0: 0.5, x1: 0.9, y1: 0.52, end: false, floats: true, label: { text: "Nettobetrag", side: "left" as const, x0: 0.6, x1: 0.7, y: 0.51 } },
        { key: "customer_name" as const, x0: 0.5, y0: 0.1, x1: 0.7, y1: 0.12, end: false },
    ],
    note: "secret note", anySupplier: false, early: true, issuer: { address: "Street 1" }, lines: "amount" as const,
};
const theirs = (doc: object) => fetch(`${patra.url}/${patra.context}/command`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ method: { cmd: "crudput", argcnt: 1 }, dstype: STORE, criteria: [doc] }),
});

beforeAll(async () => {
    athens = await startMockOptimusDb();
    patra = await startMockOptimusDb();
    linkNodes(athens, patra);
    Object.assign(process.env, { DB_BACKEND: "optimusdb", OPTIMUSDB_URL: athens.url, OPTIMUSDB_CONTEXT: athens.context, OPTIMUSDB_TABLE_PREFIX: "oi_", SITE_ID: "athens", SITE_NAME: "Αθήνα" });
    [k, t, s] = await Promise.all([import("./knowledgeDb"), import("./layoutTemplateDb"), import("./sharedKnowledge")]);
    sync = (await import("./sharedInvoices")).syncNow;
});
afterAll(async () => { await athens?.close(); await patra?.close(); });

describe("remembering", () => {
    it("the same thing for another supplier is counted, not stored twice", async () => {
        await k.remember(DATE, sup(1));
        await k.remember(DATE, sup(1));
        expect(await k.listKnowledge()).toMatchObject([{ suppliers: [sup(1)], forAll: false, ready: false }]);
        await k.remember(DATE, sup(2));
        const three = await k.remember(DATE, sup(3));
        expect(three).toMatchObject({ ready: true, forAll: false });
        expect(await k.knowledgePayload()).toMatchObject([{ kind: "date", all: false, vats: [sup(1).vat, sup(2).vat, sup(3).vat] }]);
        await k.nameSupplier(sup(3).vat, "Renamed");
        expect((await k.listKnowledge())[0].suppliers[2]).toEqual({ vat: sup(3).vat, name: "Renamed" });
        await k.changeKnowledge(three.id, { forAll: true });
        expect((await k.listKnowledge())[0]).toMatchObject({ ready: false, forAll: true });
    });
    it("a text that identifies a supplier stands for one supplier only", async () => {
        const mark = (vat: string) => ({ kind: "supplier" as const, key: "www.sample.example", value: { vat }, says: "x" });
        await k.remember(mark("ID0000000001"), { vat: "ID0000000001", name: "A" });
        await k.remember(mark("DK12345678"), { vat: "DK12345678", name: "A" });
        expect((await k.listKnowledge()).filter(x => x.kind === "supplier").map(x => x.value.vat)).toEqual(["DK12345678"]);
    });
    it("switched off is not sent to the reading service, and use is counted", async () => {
        const w = await k.remember(WORD, sup(1));
        await k.recordKnowledgeUse([w.id, "x", null]);
        expect((await k.listKnowledge()).find(x => x.id === w.id)?.usageCount).toBe(1);
        await k.changeKnowledge(w.id, { active: false });
        expect((await k.knowledgePayload() as any[]).some(x => x.id === w.id)).toBe(false);
        await k.changeKnowledge(w.id, { active: true });
    });
});

describe("sharing", () => {
    it("sends knowledge and templates, without private parts", async () => {
        await t.confirmTemplate({ supplierVat: sup(1).vat, supplierName: "Muster 1", invoiceIds: [1, 2], layout: LAYOUT });
        await sync();
        const there = docs(patra);
        expect(there.map(d => d.type).sort()).toEqual(["entry", "entry", "entry", "template"]);
        const all = JSON.stringify(there);
        for (const x of ["secret note", "Street 1", "customer_name", "confirmedInvoiceIds"]) expect(all).not.toContain(x);
        expect(there.find(d => d.type === "template")).toMatchObject({ siteName: "Αθήνα", confirmations: 2, active: true, layout: { lines: "amount" } });
        expect(await s.listOffers()).toEqual([]);           // nobody is offered his own
    });
    it("a forgotten entry disappears at the others too", async () => {
        const w = (await k.listKnowledge()).find(x => x.kind === "word")!;
        await k.forget(w.id);
        await sync();
        expect(docs(patra).find(d => d.key === "Nettobetrag")).toMatchObject({ deleted: true });
    });
    it("what others taught is offered, and used only after a person accepts", async () => {
        const site = { siteId: "patra", siteName: "Πάτρα" };
        await theirs({ _id: "patra:e:1", ...site, type: "entry", ...WORD, suppliers: [sup(7)] });
        await theirs({ _id: "patra:e:2", ...site, type: "entry", ...DATE, suppliers: [sup(7)] });      // known here
        await theirs({ _id: "patra:t:1", ...site, type: "template", vat: sup(7).vat, name: "Muster 7", active: true, confirmations: 4,
            layout: { segments: LAYOUT.segments, top: 0.3, headings: {}, lines: "gross", anySupplier: false, fields: [] } });
        await theirs({ _id: "patra:t:9", ...site, type: "template", vat: sup(1).vat, name: "Mine", active: true, confirmations: 9, layout: { segments: LAYOUT.segments, top: 0.3, headings: {}, lines: "unit", anySupplier: false, fields: [] } });
        await theirs({ _id: "athens:e:x", ...site, type: "entry", ...WORD, key: "Fake", suppliers: [] });      // pretends to be another location
        await theirs({ _id: "patra:e:3", ...site, type: "entry", kind: "script", key: "x", value: {}, says: "x", suppliers: [] });
        await theirs({ _id: "patra:t:2", ...site, type: "template", vat: "DE999999999", name: "Broken", active: true, confirmations: 1, layout: { segments: [], top: 7 } });
        const offers = await s.listOffers();
        expect(offers.map(o => [o.type, o.siteName, o.says])).toEqual([["template", "Πάτρα", "Template for Muster 7"], ["entry", "Πάτρα", WORD.says]]);
        expect((await k.knowledgePayload() as any[]).some(x => x.key === WORD.key)).toBe(false);

        expect(await s.acceptOffers(offers.map(o => o.id))).toBe(2);
        expect((await t.getTemplateByVat(sup(7).vat))).toMatchObject({ status: "active", lines: "gross", from: "Πάτρα", confirmations: 0 });
        expect((await k.listKnowledge()).find(x => x.key === WORD.key)).toMatchObject({ source: "Πάτρα", suppliers: [sup(7)] });
        expect(await s.listOffers()).toEqual([]);
        await sync();       // accepted ones are not sent on as if they were taught here
        expect(docs(patra).filter(d => d.siteId === "athens" && !d.deleted && (d.key === WORD.key || d.vat === sup(7).vat))).toEqual([]);
        expect(await s.acceptOffers(["patra:t:9"])).toBe(0);        // an own template is never replaced
    });
});
