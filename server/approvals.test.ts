/** Approving many invoices at once, on the database with two locations. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { linkNodes, startMockOptimusDb, type MockOptimusDb } from "./optimusdb/mockOptimusDbServer";

let a: MockOptimusDb, b: MockOptimusDb, inv: typeof import("./invoiceDb"), api: any, user = 0;
const add = async (number: string | null, o: Record<string, unknown> = {}, status = "review_needed") => {
    const id = await inv.createInvoice({ userId: user, status } as any);
    await inv.updateInvoiceExtractedData(id, JSON.stringify({ documentType: "invoice", invoiceNumber: number, invoiceDate: "2026-11-02", supplierName: "Sample Ltd", supplierVatNumber: "123456783", subtotal: 10, vatAmount: 2.4, totalAmount: 12.4, ...o }));
    await inv.createInvoiceLineItem({ invoiceId: id, lineNumber: 1, description: "Paper", quantity: "1", unitPrice: "10", netAmount: "10", erpCode: "1", matchStatus: "matched" }); return id;
};
const submit = (id: number) => api.approvals.submit({ invoiceId: id });
beforeAll(async () => {
    a = await startMockOptimusDb(); b = await startMockOptimusDb(); linkNodes(a, b);
    Object.assign(process.env, { DB_BACKEND: "optimusdb", OPTIMUSDB_URL: a.url, OPTIMUSDB_CONTEXT: a.context, OPTIMUSDB_TABLE_PREFIX: "oi_", SITE_ID: "athens", SITE_NAME: "Αθήνα", OAUTH_SERVER_URL: "" });
    const { vi } = await import("vitest"); vi.resetModules();
    const db = await import("./db"); await db.upsertUser({ openId: "x", name: "X", role: "admin" }); const u = (await db.getUserByOpenId("x"))!; user = u.id; inv = await import("./invoiceDb");
    api = (await import("./routers")).appRouter.createCaller({ user: u, req: {} as any, res: {} as any });
}, 30000);
afterAll(async () => { await a.close(); await b.close(); });

describe("approving many", () => {
    let fine = 0, other = 0, noNumber = 0, twin = 0, unread = 0, there = 0;
    it("shows each invoice once, with what is open", async () => {
        fine = await add("1"); other = await add("2"); noNumber = await add(null); twin = await add("1"); unread = await inv.createInvoice({ userId: user, status: "pending" } as any); there = await add("9");
        for (const id of [fine, fine, fine, other, noNumber, twin, unread, there]) await submit(id);
        await inv.createApproval(fine, user, 1);        // from before: the same request twice
        const rows = await api.approvals.pending(), of = (id: number) => rows.find((r: any) => r.invoiceId === id);
        expect(rows).toHaveLength(6); expect((await api.approvals.pendingCount()).count).toBe(6); expect(of(fine)).toMatchObject({ requests: 2, number: "1", date: "2026-11-02", supplier: "Sample Ltd", total: 12.4, open: [], duplicateOf: null });
        expect(of(noNumber).open).toEqual(["Number is missing"]); expect(of(unread).open).toEqual(["Not read yet"]);
    });
    it("approves what it can, and says why the others wait", async () => {
        const { put, invoiceKey } = await import("./sharedInvoices"); await put("oi_shared_invoices", { _id: "patra:1:1", key: invoiceKey("123456783", "9", "2026-11-02"), siteId: "patra", siteName: "Πάτρα", invoiceId: 1, documentType: "invoice", invoiceNumber: "9", approvedAt: "2026-11-03T00:00:00Z", lineItems: [] });
        const r = await api.approvals.approveMany({ invoiceIds: [fine, other, noNumber, twin, unread, there, 9999], clerk: "Μαρία", comment: "month end" });
        expect(r.approved).toEqual([fine, other, noNumber]); expect(Object.fromEntries(r.skipped.map((s: any) => [s.invoiceId, s.why]))).toEqual({ [twin]: `The same invoice was already approved: #${fine}`, [unread]: "It was not read yet", [there]: "Already approved at Πάτρα", 9999: "It is not waiting for approval any more" });
        expect(await inv.getInvoiceById(fine)).toMatchObject({ status: "completed", approvedBy: "Μαρία" }); expect((await api.approvals.byInvoice({ invoiceId: fine })).map((x: any) => [x.status, x.comment])).toEqual([["approved", "month end"], ["approved", "month end"]]);
        const rows = await api.approvals.pending(); expect(rows.map((x: any) => x.invoiceId).sort()).toEqual([twin, unread, there].sort()); expect(rows.find((x: any) => x.invoiceId === twin).duplicateOf).toBe(fine);
    });
    it("closes every request when one invoice is rejected", async () => { const x = await add("77"); await submit(x); await inv.createApproval(x, user, 1); const row = (await api.approvals.pending()).find((r: any) => r.invoiceId === x); await api.approvals.decide({ approvalId: row.approvalId, invoiceId: x, status: "rejected" }); expect((await api.approvals.pending()).some((r: any) => r.invoiceId === x)).toBe(false); });
});
