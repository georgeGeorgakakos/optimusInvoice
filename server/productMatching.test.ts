/**
 * Product list, matching, remembered choices and learned rules, on a mock
 * OptimusDB node (real SQLite).   pnpm test:optimusdb
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { startMockOptimusDb, type MockOptimusDb } from "./optimusdb/mockOptimusDbServer";
import { applyRule, autoPick, DEFAULT_MATCH_SETTINGS, learnRules, Matcher } from "./productMatching";

const S = DEFAULT_MATCH_SETTINGS;
const list = [
    { erpCode: "317-74245", description: "Βίδα Μ8 ανοξείδωτη" },
    { erpCode: "317-74333", description: "Παξιμάδι Μ8" },
    { erpCode: "ΗΛ-001", description: "Προβολέας LED 50W" },
    { erpCode: "ΗΛ-002", description: "Προβολέας LED 100W" },
    { erpCode: "OLD-9", description: "Παλιό προϊόν", active: 0 },
];

describe("matching", () => {
    const m = new Matcher(list);
    const known = (supplierCode: string, erpCode: string, description: string | null = null) => ({ id: 1, supplierCode, erpCode, description });
    const top = (line: any, k: any[] = [], r: any[] = []) => m.match(line, k, r, S)[0];

    it("trusts an earlier choice, also with Greek letters that look Latin", () => {
        expect(top({ code: "ΑΒ 12", description: "x" }, [known("AB 12", "ΗΛ-001")])).toMatchObject({ erpCode: "ΗΛ-001", confidence: 100, method: "known" });
    });
    it("asks again when the same code now has another description", () => {
        const s = m.match({ code: "77", description: "Καφές 500g" }, [known("77", "317-74245", "Βίδα")], [], S);
        expect(s[0].confidence).toBeLessThan(S.autoAccept);
        expect(autoPick(s, S)).toBeNull();
    });
    it("uses the description when the supplier prints no code", () => {
        expect(top({ code: "", description: "Υπηρεσίες Συμβούλου" }, [known("", "ΗΛ-002", "ΥΠΗΡΕΣΙΕΣ ΣΥΜΒΟΥΛΟΥ")]).confidence).toBe(100);
        expect(top({ code: "", description: "Κάτι άλλο" }, [known("", "ΗΛ-002", "ΥΠΗΡΕΣΙΕΣ")])).toBeUndefined();
    });
    it("never offers a product that is off or gone", () => {
        expect(top({ code: "1", description: "" }, [known("1", "OLD-9"), known("1", "GONE")])).toBeUndefined();
    });
    it("accepts our own code only when the description agrees", () => {
        expect(top({ code: "ΗΛ-001", description: "ΠΡΟΒΟΛΕΑΣ LED 50W" })).toMatchObject({ confidence: 95, method: "same_code" });
        expect(top({ code: "ΗΛ-001", description: "Νερό 6x1,5" }).confidence).toBeLessThan(S.autoAccept);
    });
    it("only suggests what looks similar, and tells sizes apart", () => {
        const s = m.match({ code: "Z1", description: "Προβολέας LED 100W" }, [], [], S);
        expect(s[0]).toMatchObject({ erpCode: "ΗΛ-002", method: "description" });
        expect(s[0].confidence).toBeLessThan(S.autoAccept);
        expect(s[1].confidence).toBeLessThan(s[0].confidence - 15);
        expect(top({ code: "74245", description: "" })).toMatchObject({ erpCode: "317-74245", method: "similar_code" });
    });
    it("respects the switches of the settings", () => {
        expect(m.match({ code: "74245", description: "Βίδα Μ8" }, [known("74245", "ΗΛ-001")], [], { ...S, methods: [] })).toEqual([]);
    });
});

describe("rules", () => {
    const codes = new Set(["317-1001", "317-1002", "317-1003", "318-1009"]);
    const pair = (supplierCode: string, erpCode: string) => ({ supplierCode, erpCode });

    it("learns a prefix after three choices, not after two", () => {
        const p = [pair("1001", "317-1001"), pair("1002", "317-1002"), pair("1003", "317-1003")];
        expect(learnRules(p.slice(0, 2), codes, 3)).toEqual([]);
        expect(learnRules(p, codes, 3)).toMatchObject([{ ruleType: "prefix_addition", pattern: "317-", confidence: 95 }]);
        // The same choice three times is one example.
        expect(learnRules([p[0], p[0], p[0]], codes, 3)).toEqual([]);
    });
    it("counts a choice against the rule only when both products exist", () => {
        const p = [pair("1001", "317-1001"), pair("1002", "317-1002"), pair("1003", "317-1003"), pair("1009", "318-1009")];
        expect(learnRules(p, codes, 3)[0].confidence).toBe(95);
        expect(learnRules(p, new Set([...codes, "317-1009"]), 3)[0].confidence).toBe(70);
    });
    it.each([
        ["prefix_removal", "AB-", "AB-55", "55"], ["suffix_addition", "/X", "55", "55/X"], ["suffix_removal", "-A", "55-A", "55"],
        ["separator_removal", "- . / space", "5-5.5", "555"], ["character_replacement", ". => -", "5.5", "5-5"],
        ["regex_pattern", "AB => 317-", "AB55", "317-55"],
    ] as const)("%s", (ruleType, pattern, from, to) => {
        expect(applyRule({ ruleType, pattern }, from)).toBe(to);
    });
    it("finds a changed start", () => {
        const p = [["AB1001", "317-1001"], ["AB1002", "317-1002"], ["AB2003", "317-2003"]].map(([a, b]) => pair(a, b));
        expect(learnRules(p, codes, 3)).toMatchObject([{ ruleType: "regex_pattern", pattern: "AB => 317-" }]);
    });
});

describe("in the app", () => {
    let mock: MockOptimusDb, call: any, inv: typeof import("./invoiceDb"), mdb: typeof import("./matchingDb"), user: any;

    beforeAll(async () => {
        mock = await startMockOptimusDb();
        Object.assign(process.env, {
            DB_BACKEND: "optimusdb", OPTIMUSDB_URL: mock.url, OPTIMUSDB_CONTEXT: mock.context, OPTIMUSDB_TABLE_PREFIX: "oi_match_",
        });
        inv = await import("./invoiceDb");
        mdb = await import("./matchingDb");
        const { appRouter } = await import("./routers");
        const { upsertUser, getUserByOpenId } = await import("./db");
        await upsertUser({ openId: "match-user", name: "Clerk" });
        user = (await getUserByOpenId("match-user"))!;
        call = appRouter.createCaller({ user, req: {}, res: {} } as any);
    });
    afterAll(() => mock?.close());

    const rows = (...codes: string[]) => codes.map((erpCode, i) => ({ row: i + 2, erpCode, description: `Προϊόν ${erpCode}` }));
    const lineOf = async (invoiceId: number) => inv.getLineItemsByInvoiceId(invoiceId);
    async function invoice(vat: string, ...lines: [string, string][]) {
        const id = Number(await inv.createInvoice({ userId: user.id, status: "review_needed" }));
        await inv.updateInvoiceExtractedData(id, JSON.stringify({ supplierName: `Προμηθευτής ${vat}`, supplierVatNumber: vat }));
        for (const [supplierCode, description] of lines) await inv.createInvoiceLineItem({ invoiceId: id, supplierCode, description, matchStatus: "pending" });
        const matched = await mdb.matchInvoice(id, user.id);
        await inv.updateInvoiceStatus(id, "review_needed");
        return { id, matched };
    }
    beforeEach(async () => {
        const all = await call.erpModel.all();
        if (all.length) await call.erpModel.remove({ ids: all.map((p: any) => p.id) });
    });

    it("remembers a choice, learns the rule and uses both on the next invoice", async () => {
        await call.erpModel.import({ rows: rows("317-1001", "317-1002", "317-1003", "317-1004", "XX-1") });
        const a = await invoice("111111111", ["1001", "a"], ["1002", "b"], ["1003", "c"], ["1004", "Προϊόν 1004"]);
        const waiting = await invoice("EL111111111", ["1001", "a"]);
        expect(waiting.matched[0].accepted).toBeNull();
        const l = await lineOf(a.id);

        const first = await call.products.confirmMatch({ lineItemId: l[0].id, erpCode: "317-1001" });
        expect(first).toMatchObject({ ok: true, remembered: true, newRules: [], also: 1 });     // the waiting invoice too
        expect((await lineOf(waiting.id))[0]).toMatchObject({ erpCode: "317-1001", matchStatus: "matched", matchMethod: "known" });

        await call.products.confirmMatch({ lineItemId: l[1].id, erpCode: "317-1002" });
        const third = await call.products.confirmMatch({ lineItemId: l[2].id, erpCode: "317-1003" });
        expect(third.newRules).toEqual([{ ruleType: "prefix_addition", pattern: "317-" }]);
        expect(third.also).toBe(1);
        expect((await lineOf(a.id))[3]).toMatchObject({ erpCode: "317-1004", matchMethod: "rule" });
        expect(await call.rules.list()).toMatchObject([{ pattern: "317-", usageCount: 1, supplierName: "Προμηθευτής 111111111" }]);

        // Another supplier has its own codes.
        const other = await invoice("222222222", ["1001", "a"]);
        expect(other.matched[0].accepted).toBeNull();
    });

    it("a corrected choice replaces the old one, and a deleted rule stays away", async () => {
        await call.erpModel.import({ rows: rows("317-1001", "317-1002", "317-1003", "XX-1") });
        const i = await invoice("111111111", ["1001", "a"]);
        expect((await lineOf(i.id))[0].erpCode).toBe("317-1001");
        const second = await invoice("111111111", ["1001", "a"]);
        await call.products.confirmMatch({ lineItemId: (await lineOf(i.id))[0].id, erpCode: "XX-1" });
        expect((await lineOf(second.id))[0]).toMatchObject({ erpCode: "XX-1", matchMethod: "known" });
        const maps = (await call.knowledgeBase.mappings()).filter((m: any) => m.supplierCode === "1001");
        expect(maps).toMatchObject([{ erpCode: "XX-1", usable: true }]);
        expect(await call.rules.list()).toEqual([]);                       // two examples are not enough any more
        await call.products.confirmMatch({ lineItemId: (await lineOf(i.id))[0].id, erpCode: "317-1001" });
        const [r] = await call.rules.list();
        await call.rules.setStatus({ id: r.id, status: "deleted" });
        await call.products.confirmMatch({ lineItemId: (await lineOf(i.id))[0].id, erpCode: "317-1001" });
        expect(await call.rules.list()).toEqual([]);
    });

    it("asks before it adds an unknown code, and says when it cannot remember", async () => {
        const i = await invoice("333333333", ["", "Υπηρεσίες"]);
        const [l] = await lineOf(i.id);
        expect(await call.products.confirmMatch({ lineItemId: l.id, erpCode: "ΥΠ-9" })).toEqual({ ok: false, reason: "not_in_list" });
        expect(await call.products.confirmMatch({ lineItemId: l.id, erpCode: "ΥΠ-9", addToList: true })).toMatchObject({ ok: true, added: true, remembered: true });
        expect(await call.erpModel.all()).toMatchObject([{ erpCode: "ΥΠ-9", description: "Υπηρεσίες", source: "invoice" }]);
        const nobody = Number(await inv.createInvoice({ userId: user.id, status: "review_needed" }));
        await inv.createInvoiceLineItem({ invoiceId: nobody, supplierCode: "1", description: "x", matchStatus: "pending" });
        expect(await call.products.confirmMatch({ lineItemId: (await lineOf(nobody))[0].id, erpCode: "ΥΠ-9" }))
            .toMatchObject({ ok: true, remembered: false, notRemembered: "no_supplier" });
    });

    it("plans an import, keeps empty cells, and replaces only when asked", async () => {
        const raw = [
            { row: 2, erpCode: "A-1", description: "Ένα", price: "8.900,00", vatRate: "24%" },
            { row: 3, erpCode: "A-2", description: "Δύο", price: "1.234", vatRate: "0.13" },
            { row: 4, erpCode: "", description: "χωρίς κωδικό" }, { row: 5, erpCode: "A-3", price: "abc" },
        ];
        const plan = await call.erpModel.planImport({ rows: raw });
        expect(plan).toMatchObject({ created: 2, changed: 0, problemCount: 2 });
        expect(await call.erpModel.all()).toEqual([]);
        await call.erpModel.import({ rows: raw });
        const all = await call.erpModel.all();
        expect(all).toMatchObject([{ erpCode: "A-1", price: "8900", vatRate: "24", unit: "ΤΕΜ" }, { erpCode: "A-2", price: "1234", vatRate: "13" }]);
        await call.erpModel.import({ rows: [{ row: 2, erpCode: "a-1", price: "9,5" }] });
        expect((await call.erpModel.all())[0]).toMatchObject({ id: all[0].id, erpCode: "A-1", description: "Ένα", price: "9.5" });
        expect(await call.erpModel.planImport({ rows: [{ row: 2, erpCode: "A-1" }], replace: true })).toMatchObject({ same: 1, removed: 1, removedCodes: ["A-2"] });
        await call.erpModel.import({ rows: [{ row: 2, erpCode: "A-1" }], replace: true });
        expect(await call.erpModel.all()).toHaveLength(1);
        await expect(call.erpModel.import({ rows: [{ row: 2, erpCode: "" }], replace: true })).rejects.toThrow("Nothing was changed");
    });

    it("edits products, and a new code follows into the supplier codes", async () => {
        await call.erpModel.import({ rows: rows("B-1", "B-2") });
        const [b1] = await call.erpModel.all();
        const [sup] = await call.knowledgeBase.suppliers();
        await call.knowledgeBase.addMapping({ supplierId: sup.id, supplierCode: "q1", erpCode: "b-1" });
        await expect(call.erpModel.update({ id: b1.id, erpCode: "B-2" })).rejects.toThrow("already in the list");
        await expect(call.erpModel.add({ erpCode: "b-2" })).rejects.toThrow("already in the list");
        await expect(call.erpModel.update({ id: b1.id, price: "x" })).rejects.toThrow("not a valid price");
        await call.erpModel.update({ id: b1.id, erpCode: "B-9", price: "3,20" });
        expect((await call.knowledgeBase.mappings()).find((m: any) => m.supplierCode === "q1").erpCode).toBe("B-9");
        await call.erpModel.bulkUpdate({ ids: [b1.id], active: 0 });
        expect((await call.erpModel.list({ search: "προιον b", status: "active" })).total).toBe(1);
        expect(await call.products.search({ query: "B-9" })).toEqual([]);
        await expect(call.knowledgeBase.addMapping({ supplierId: sup.id, supplierCode: "q", erpCode: "NOPE" })).rejects.toThrow("not in your product list");
    });

    it("loads the default list, keeps what is there, and removes only the samples", async () => {
        await call.erpModel.add({ erpCode: "ΥΠ-001", description: "Δικό μου", price: "99" });
        const { added } = await call.erpModel.addDefault();
        expect(added).toBeGreaterThan(40);
        expect((await call.erpModel.all()).find((p: any) => p.erpCode === "ΥΠ-001")).toMatchObject({ description: "Δικό μου", price: "99" });
        expect((await call.erpModel.addDefault()).added).toBe(0);
        expect((await call.erpModel.removeDefault()).removed).toBe(added);
        expect(await call.erpModel.all()).toHaveLength(1);
    });
});
