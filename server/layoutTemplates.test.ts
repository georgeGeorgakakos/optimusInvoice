/**
 * Template Studio: database rules and API, against a mock OptimusDB node
 * (real SQLite) and a fake extraction service.   pnpm test
 */
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { startMockOptimusDb, type MockOptimusDb } from "./optimusdb/mockOptimusDbServer";

const VAT = "123456783";
const segments = [
    { label: "code", x0: 0.06, x1: 0.15 },
    { label: "description", x0: 0.15, x1: 0.6 },
    { label: "quantity", x0: 0.6, x1: 0.7 },
    { label: "unit_price", x0: 0.7, x1: 0.8 },
    { label: "net_amount", x0: 0.8, x1: 0.95 },
] as const;
const layout = { segments: segments.map(s => ({ ...s })), top: 0.3, headings: { code: "Κωδικός" } };

let mock: MockOptimusDb;
let service: http.Server;
let trusted = true;
let db: typeof import("./layoutTemplateDb");
let caller: any;
let invoiceIds: number[] = [];

beforeAll(async () => {
    mock = await startMockOptimusDb();
    service = http.createServer((req, res) => {
        let sent = "";
        req.on("data", c => (sent += c)).on("end", () => {
            const { fields = [], instruction } = JSON.parse(sent);
            const read = {
                items: [], trusted, reasons: trusted ? [] : ["The lines do not add up"], sum: 10, seconds: 0.1,
                fields: Object.fromEntries(fields.map((f: any) => [f.key, { text: "x", value: "x", ok: true, label: null }])),
                complete: trusted && fields.length > 0, missing: [],
            };
            const answer: Record<string, unknown> = {
                "/layout/inspect": { digital: true, pages: 1, sheets: [], vats: [VAT], layout: { ...layout, fields: [], detected: true } },
                "/layout/read": { ...read, headings: layout.headings, captured: fields },
                "/layout/try": { ...read, vats: [VAT] },
                "/layout/assist": { changes: [instruction], refused: [], top: 0.3, fields, segments: layout.segments, seconds: 1 },
            };
            res.statusCode = instruction === "busy" ? 503 : 200;
            res.setHeader("Content-Type", "application/json");
            res.end(JSON.stringify(instruction === "busy" ? { detail: "The model is reading an invoice now." } : answer[req.url!]));
        });
    });
    await new Promise<void>(r => service.listen(0, "127.0.0.1", r));

    process.env.DB_BACKEND = "optimusdb";
    process.env.OPTIMUSDB_URL = mock.url;
    process.env.OPTIMUSDB_CONTEXT = mock.context;
    process.env.OPTIMUSDB_TABLE_PREFIX = "oi_tpl_";
    process.env.VLM_SERVICE_URL = `http://127.0.0.1:${(service.address() as AddressInfo).port}`;

    db = await import("./layoutTemplateDb");
    const { layoutTemplateRouter } = await import("./layoutTemplateRouter");
    const { upsertUser, getUserByOpenId } = await import("./db");
    const { createInvoice } = await import("./invoiceDb");
    const { storagePut } = await import("./storage");
    await upsertUser({ openId: "tpl-user", name: "Clerk" });
    const user = (await getUserByOpenId("tpl-user"))!;
    const { key } = await storagePut("tests/template-studio.pdf", Buffer.from("%PDF-test"), "application/pdf");
    for (let i = 0; i < 4; i++) {
        invoiceIds.push(Number(await createInvoice({ userId: user.id, pdfFileKey: key, status: "pending" })));
    }
    caller = layoutTemplateRouter.createCaller({ user, req: {}, res: {} } as any);
});

afterAll(async () => {
    service?.close();
    await mock?.close();
});

beforeEach(async () => {
    trusted = true;
    for (const t of await db.listTemplates()) await db.deleteTemplate(t.id);
});

const confirm = (i: number, extra: object = {}) =>
    caller.confirm({ invoiceId: invoiceIds[i], segments: layout.segments, top: 0.3, supplierVat: VAT, supplierName: "Αφοί Δειγματίδη Α.Ε.", ...extra });

describe("Template Studio", () => {
    it("goes live after three different invoices", async () => {
        expect((await confirm(0)).status).toBe("learning");
        expect((await confirm(0)).confirmations).toBe(1); // same invoice counts once
        expect(await db.getActiveTemplatesPayload()).toBe("");
        await confirm(1);
        const t = await confirm(2, { supplierVat: `EL${VAT}` });
        expect(t).toMatchObject({ status: "active", confirmations: 3, version: 1, supplierVat: VAT, supplierName: "Αφοί Δειγματίδη Α.Ε." });
        expect(JSON.parse(await db.getActiveTemplatesPayload())).toMatchObject([{ id: t.id, vat: VAT, top: 0.3, headings: { code: "Κωδικός" } }]);
    });

    it("starts learning again when the layout changes", async () => {
        await confirm(0); await confirm(1); await confirm(2);
        const moved = layout.segments.map(s => ({ ...s }));
        moved[1].x1 = moved[2].x0 = 0.55;
        expect(await confirm(3, { segments: moved })).toMatchObject({ status: "learning", version: 2, confirmations: 1 });
    });

    it("refuses a layout that does not add up, and a wrong ΑΦΜ", async () => {
        trusted = false;
        await expect(confirm(0)).rejects.toThrow("do not add up");
        trusted = true;
        await expect(confirm(0, { supplierVat: "987654324" })).rejects.toThrow("not printed");
        expect(await db.listTemplates()).toHaveLength(0);
    });

    it("pauses, resumes, counts use and deletes", async () => {
        await confirm(0); await confirm(1);
        const { id } = await confirm(2);
        await caller.setPaused({ id, paused: true });
        expect(await db.getActiveTemplatesPayload()).toBe("");
        await caller.setPaused({ id, paused: false });
        await db.recordTemplateUse(id, true);
        await db.recordTemplateUse(id, false);
        expect((await caller.list()).templates[0]).toMatchObject({ status: "active", usageCount: 2, successCount: 1 });
        await caller.remove({ id });
        expect((await caller.list()).templates).toHaveLength(0);
    });

    const box = (key: string, y0 = 0.2) => ({ key, x0: 0.1, x1: 0.2, y0, y1: y0 + 0.02, end: false });

    it("tries earlier invoices and confirms them together", async () => {
        const tried = await caller.tryOut({ invoiceId: invoiceIds[0], segments: layout.segments, top: 0.3, fields: [box("invoice_number")], supplierVat: VAT });
        expect(tried.map((t: any) => t.invoiceId).sort()).toEqual(invoiceIds.slice(1).sort());
        expect(tried[0]).toMatchObject({ complete: true, number: "x", seconds: 0.1 });
        const t = await confirm(0, { fields: [box("invoice_number")], alsoInvoiceIds: invoiceIds.slice(1, 3) });
        expect(t).toMatchObject({ status: "active", confirmations: 3 });
    });

    it("can go live early, and sends the whole template to the extraction", async () => {
        const fields = [box("supplier_name"), box("supplier_vat", 0.25)];
        const t = await confirm(0, { early: true, anySupplier: true, note: "Η έκπτωση είναι σε ευρώ", fields });
        expect(t).toMatchObject({ status: "active", confirmations: 1, early: true });
        expect(JSON.parse(await db.getActiveTemplatesPayload())[0]).toMatchObject({
            name: "Αφοί Δειγματίδη Α.Ε.", note: "Η έκπτωση είναι σε ευρώ", anySupplier: true, fields,
        });
        await caller.setPaused({ id: t.id, paused: true });
        await caller.setPaused({ id: t.id, paused: false });
        expect((await caller.list()).templates[0].status).toBe("active");
    });

    it("needs the supplier's name and ΑΦΜ to be used for other suppliers", async () => {
        await expect(confirm(0, { anySupplier: true, fields: [box("invoice_number")] })).rejects.toThrow("place the supplier's name");
    });

    it("starts learning again when a field moves, and refuses a field placed twice", async () => {
        await confirm(0, { fields: [box("invoice_number")], alsoInvoiceIds: invoiceIds.slice(1, 3) });
        expect(await confirm(3, { fields: [box("invoice_number", 0.6)] })).toMatchObject({ status: "learning", version: 2, confirmations: 1 });
        await expect(confirm(0, { fields: [box("mark"), box("mark")] })).rejects.toThrow("placed twice");
    });

    it("passes the prompt to the model and its messages back", async () => {
        const input = { invoiceId: invoiceIds[0], segments: layout.segments, top: 0.3, fields: [] };
        expect((await caller.assist({ ...input, instruction: "βάλε την ημερομηνία" })).changes).toEqual(["βάλε την ημερομηνία"]);
        await expect(caller.assist({ ...input, instruction: "busy" })).rejects.toThrow("reading an invoice now");
    });

    it("reads templates that were saved with columns only", async () => {
        const { getDb } = await import("./db");
        const { supplierTemplates } = await import("../drizzle/schema");
        await (await getDb())!.insert(supplierTemplates).values({
            supplierVat: VAT, supplierName: "Old", layoutJson: JSON.stringify(layout), confirmedInvoiceIds: "[1,2,3]", status: "active",
        });
        expect((await caller.list()).templates[0]).toMatchObject({ fields: [], note: "", anySupplier: false });
        expect(JSON.parse(await db.getActiveTemplatesPayload())[0].fields).toEqual([]);
    });

    it("hides other users' invoices", async () => {
        await expect(caller.inspect({ invoiceId: 99999 })).rejects.toThrow("Invoice not found");
        expect((await caller.inspect({ invoiceId: invoiceIds[0] })).vats).toEqual([VAT]);
    });
});
