/** Analytics on the database, with two locations whose OptimusDB nodes copy to each other. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { linkNodes, startMockOptimusDb, type MockOptimusDb } from "./optimusdb/mockOptimusDbServer";

let athens: MockOptimusDb, patra: MockOptimusDb, inv: typeof import("./invoiceDb"), w: typeof import("./workTotals"), api: any, user = 0;
const add = async (number: string, date: string, lines: [string, number, number][], o: Record<string, unknown> = {}, approved = true, reader = "supplier_template") => {
    const net = lines.reduce((s, l) => s + l[1] * l[2], 0), id = await inv.createInvoice({ userId: user, status: approved ? "completed" : "review_needed", createdAt: new Date(Date.now() - 7200000), approvedAt: approved ? new Date() : null } as any);
    await inv.updateInvoiceExtractedData(id, JSON.stringify({ documentType: "invoice", invoiceNumber: number, invoiceDate: date, supplierName: "Sample Ltd", supplierVatNumber: "123456783", subtotal: net, vatAmount: net * 0.24, totalAmount: net * 1.24, _reliability: { reader, fields: [] }, _timing: { engineSeconds: 4 }, ...o }));
    for (const [i, [erpCode, q, p]] of lines.entries()) await inv.createInvoiceLineItem({ invoiceId: id, lineNumber: i + 1, description: `Item ${erpCode}`, quantity: String(q), unitPrice: String(p), netAmount: String(q * p), erpCode, matchStatus: "manual" });
    return id;
};
const shared = (n: number, date: string, q: number, p: number, o = {}) => ({ _id: `patra:${n}:1`, key: `k${n}`, siteId: "patra", siteName: "Πάτρα", invoiceId: n, documentType: "invoice", invoiceNumber: `P${n}`, invoiceDate: date, supplierName: "Sample Ltd", supplierVat: "123456783", netAmount: String(q * p), vatAmount: "0", totalAmount: String(q * p), currency: "EUR", approvedBy: "M", approvedAt: `${date}T10:00:00Z`, lineItems: [{ supplierCode: null, erpCode: "10", description: "Sheets", quantity: String(q), unit: null, unitPrice: String(p), netAmount: String(q * p), vatRate: "24" }], ...o });
const day = (n: number) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);

beforeAll(async () => {
    athens = await startMockOptimusDb(); patra = await startMockOptimusDb(); linkNodes(athens, patra);
    Object.assign(process.env, { DB_BACKEND: "optimusdb", OPTIMUSDB_URL: athens.url, OPTIMUSDB_CONTEXT: athens.context, OPTIMUSDB_TABLE_PREFIX: "oi_", SITE_ID: "athens", SITE_NAME: "Αθήνα", OAUTH_SERVER_URL: "" });
    const { vi } = await import("vitest"); vi.resetModules();
    const db = await import("./db"); await db.upsertUser({ openId: "a", name: "A", role: "admin" }); user = (await db.getUserByOpenId("a"))!.id;
    inv = await import("./invoiceDb"); w = await import("./workTotals"); api = (await import("./routers")).appRouter.createCaller({ user: await db.getUserByOpenId("a"), req: {} as any, res: {} as any });
}, 30000);
afterAll(async () => { await athens.close(); await patra.close(); });

describe("analytics", () => {
    it("is empty without invoices", async () => {
        for (const [p, i] of [["overview", {}], ["changes", {}], ["suppliers", { by: "suppliers", months: 1 }], ["index", { count: 12 }], ["unusual", {}]] as const) expect((await api.analytics[p](i)).data).toBeNull();
        expect((await api.analytics.prices({ days: 90 })).data).toEqual([]); expect((await api.analytics.together({ days: 10 })).data).toEqual([]); expect((await api.analytics.forecast({})).data.next).toEqual([]); expect((await api.analytics.work({})).month).toBeNull();
    });
    it("compares the locations, and counts only approved invoices in euro", async () => {
        await add("1", day(20), [["10", 40, 4.2]]); await add("2", day(40), [["10", 120, 3.6]]); await add("3", day(18), [["10", 1, 999]], {}, false); await add("4", day(18), [["10", 1, 999]], { currency: "USD" }); await add("5", day(18), [["10", 1, 999]], { invoiceDate: null, subtotal: null, vatAmount: null, totalAmount: null });
        const { put } = await import("./sharedInvoices"); await put("oi_shared_invoices", shared(1, day(19), 90, 4.15));
        const p = await api.analytics.prices({ days: 90 }); expect(p.locations).toEqual(["Αθήνα", "Πάτρα"]); expect(p.data).toHaveLength(1); expect(p.data[0].prices.map((x: any) => x.location)).toEqual(["Αθήνα", "Πάτρα"]); expect(p.notes).toEqual(["1 invoice in another currency not counted.", "1 invoice without a date or amount not counted."]);
        const t = await api.analytics.together({ days: 10 }); expect(t.data[0].groups[0]).toMatchObject({ quantity: 130, best: 3.6 });
        const o = await api.analytics.overview({}); expect(o.places.map((x: any) => [x.name, x.self])).toEqual([["Αθήνα", true], ["Πάτρα", false]]);
    });
    it("remembers the limit and what a person checked, separately", async () => {
        const { put } = await import("./sharedInvoices"), key = (await import("./sharedInvoices")).invoiceKey("123456783", "1", day(20)); await put("oi_shared_invoices", shared(2, day(20), 40, 4.2, { key }));
        await api.analytics.saveLimit({ limit: 500 }); let u = await api.analytics.unusual({ month: day(20).slice(0, 7) }); const f = u.data.found.find((x: any) => x.why === "twice"); expect(f.says).toContain("Αθήνα and Πάτρα"); expect(f.invoices.map((i: any) => i.location).sort()).toEqual(["Αθήνα", "Πάτρα"]);
        await api.analytics.decide({ id: f.id, fine: true }); u = await api.analytics.unusual({ month: day(20).slice(0, 7) }); expect(u.limit).toBe(500); expect(u.data.found.find((x: any) => x.id === f.id).fine).toBe(true);
    });
});

describe("daily totals", () => {
    it("sends one document for each day, only when it changed, without names or invoices", async () => {
        const site = { id: "athens", name: "Αθήνα" }; w.resetWorkTotals(); expect(await w.sendWorkTotals(site, true)).toBe(1); expect(await w.sendWorkTotals(site, true)).toBe(0); w.resetWorkTotals(); expect(await w.sendWorkTotals(site, true)).toBe(0);
        const [d] = [...patra.docs.get("oi_work_totals")!.values()] as any[]; expect(d).toMatchObject({ siteId: "athens", count: 4, ways: { rules: 4, text: 0, vision: 0 } }); expect(Object.keys(d).filter(k => k === "_id" || k[0] !== "_").sort()).toEqual(["_id", "approving", "count", "day", "reading", "siteId", "siteName", "ways"]);
        await add("6", day(1), [["10", 1, 4]], {}, true, "vision"); expect(await w.sendWorkTotals(site, false)).toBe(0); expect(await w.sendWorkTotals(site, true)).toBe(1);
    });
    it("adds the other locations, and skips what is no total", async () => {
        const { put } = await import("./sharedInvoices"), base = { siteId: "patra", siteName: "Πάτρα", day: day(0), count: 2, ways: { rules: 0, text: 0, vision: 2 }, reading: { "100": 2 }, approving: { "50": 2 } };
        await put("oi_work_totals", { _id: `patra:${day(0)}`, ...base }); await put("oi_work_totals", { _id: "patra:x", ...base }); await put("oi_work_totals", { _id: `lamia:${day(0)}`, ...base, siteId: "lamia", count: "many" });
        const r = await api.analytics.work({}); expect(r.data.map((x: any) => [x.location, x.count])).toEqual([["Αθήνα", 5], ["Πάτρα", 2]]); expect(r.all.ways).toEqual({ rules: 4, text: 0, vision: 3 });
        expect(r.check.exact.reading[1]).toBe(4); expect(Math.abs(r.data[0].reading[1] - 4)).toBeLessThanOrEqual(0.081); expect(Math.abs(r.data[0].approving[1] - 2)).toBeLessThan(0.05);
    });
});
