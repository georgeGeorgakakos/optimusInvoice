/** Several invoices in one PDF: a row for each, and joining and splitting by hand. The reading service is played here. */
import http from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startMockOptimusDb, type MockOptimusDb } from "./optimusdb/mockOptimusDbServer";

let db: MockOptimusDb, service: http.Server;
let s: typeof import("./splitInvoices"), inv: typeof import("./invoiceDb"), put: typeof import("./storage").storagePut, get: typeof import("./storage").storageGetBuffer;
let answer: any, calls: { path: string; body: any }[] = [], status = 200;
const b64 = (t: string) => Buffer.from(t).toString("base64");
const found = (pages: number[], sure = true, proven = {}) => ({ pages, sure, why: "another UID", proven: false, number: null, vat: null, date: null, pdf_b64: b64(`pdf ${pages}`), ...proven });

beforeAll(async () => {
    db = await startMockOptimusDb();
    service = http.createServer((q, r) => {
        let t = "";
        q.on("data", d => (t += d)).on("end", () => {
            const body = JSON.parse(t), path = q.url!.split("/").pop()!;
            calls.push({ path, body });
            r.writeHead(status, { "Content-Type": "application/json" });
            r.end(JSON.stringify(path === "cut" ? { pdfs: body.groups.map((g: number[]) => b64(`cut ${g}`)) } : answer));
        });
    });
    await new Promise<void>(ok => service.listen(0, "127.0.0.1", ok));
    Object.assign(process.env, {
        DB_BACKEND: "optimusdb", OPTIMUSDB_URL: db.url, OPTIMUSDB_CONTEXT: db.context, OPTIMUSDB_TABLE_PREFIX: "oi_", SITE_ID: "",
        VLM_SERVICE_URL: `http://127.0.0.1:${(service.address() as any).port}`,
    });
    [s, inv] = await Promise.all([import("./splitInvoices"), import("./invoiceDb")]);
    ({ storagePut: put, storageGetBuffer: get } = await import("./storage"));
});
afterAll(async () => { service.close(); await db.close(); });

let n = 0;
async function upload() {
    const key = `invoices/test-split/${1700000000000 + ++n}-Σάρωση ${n}.pdf`;
    await put(key, Buffer.from("three pages"), "application/pdf");
    const id = (await inv.createInvoice({ userId: 1, pdfFileKey: key, status: "pending" })) as number;
    await inv.enqueueInvoice(id);
    return { id, key };
}
const rows = async (key: string) => (await inv.getInvoicesByUserId(1)).map(r => r.id).reduce(async (a, id) => {
    const r = (await inv.getInvoiceById(id))!;
    return r.sourceFileKey === key ? [...(await a), r] : a;
}, Promise.resolve([] as any[])).then(l => l.sort((a, b) => s.readPages(a.sourcePages)[0] - s.readPages(b.sourcePages)[0]));
const text = async (r: any) => Buffer.from(await get(r.pdfFileKey)).toString();

describe("several invoices in one PDF", () => {
    it("each one gets its own row in the queue, with only its pages", async () => {
        answer = { pages: 4, invoices: [found([1]), found([2, 3], true, { proven: true, number: "1439", vat: "800856166", date: "2026-12-07" }), found([4], false)] };
        const { id, key } = await upload();
        await Promise.all([s.splitIfNeeded(id), s.splitIfNeeded(id)]);        // the upload and the worker at the same time
        await s.splitIfNeeded(id);
        const got = await rows(key);
        expect(got.map(r => [r.sourcePages, r.status])).toEqual([["1", "queued"], ["2-3", "queued"], ["4", "queued"]]);
        expect(got[0].id).toBe(id);
        expect(await Promise.all(got.map(text))).toEqual(["pdf 1", "pdf 2,3", "pdf 4"]);
        expect(Buffer.from(await get(key)).toString()).toBe("three pages");       // the upload itself is kept
        expect(got.map(r => s.readSplit(r)!.sure)).toEqual([true, true, false]);
        for (const r of got) await s.splitIfNeeded(r.id);
        expect((await rows(key)).length).toBe(3);

        const read: any = { invoiceNumber: "1489", supplier: { name: "X", vatNumber: null }, _unsure: ["invoice_number", "supplier_name"] };
        s.applyProven(got[1], read);
        expect(read).toMatchObject({ invoiceNumber: "1439", invoiceDate: "2026-12-07", supplier: { name: "X", vatNumber: "800856166" }, _unsure: ["supplier_name"] });
        const other = { invoiceNumber: "7" };
        s.applyProven(got[0], other);
        expect(other).toEqual({ invoiceNumber: "7" });
    });

    it("goes on where it stopped, without making an invoice twice", async () => {
        answer = { pages: 3, invoices: [found([1]), found([2]), found([3])] };
        const { id, key } = await upload();
        await inv.createInvoice({ userId: 1, pdfFileKey: "x", status: "queued", sourceFileKey: key, sourcePages: "2" });
        await s.splitIfNeeded(id);
        expect((await rows(key)).map(r => r.sourcePages)).toEqual(["1", "2", "3"]);
    });

    it("one invoice stays as it is, also with several pages", async () => {
        answer = { pages: 2, invoices: [{ ...found([1, 2]), pdf_b64: undefined }] };
        const { id, key } = await upload();
        await s.splitIfNeeded(id);
        expect(await rows(key)).toMatchObject([{ id, pdfFileKey: key, sourcePages: "1-2" }]);
    });

    it("waits for a service that is starting, and does without one that is too old", async () => {
        const { id, key } = await upload();
        status = 503;
        await expect(s.splitIfNeeded(id)).rejects.toMatchObject({ code: "VLM_NOT_READY" });
        status = 404;
        await s.splitIfNeeded(id);
        status = 200;
        expect(await rows(key)).toEqual([]);
        expect((await inv.getInvoiceById(id))?.pdfFileKey).toBe(key);
    });

    it("a person joins and splits", async () => {
        answer = { pages: 3, invoices: [found([1]), found([2], false), found([3])] };
        const { id, key } = await upload();
        await s.splitIfNeeded(id);
        const second = (await rows(key))[1].id;
        expect(await s.pagesOf(second, 1)).toMatchObject({ pages: [2], previous: id, sure: false, filePages: 3, locked: false });
        expect(await s.pagesOf(second, 2)).toBeNull();
        await expect(s.joinPrevious(id, 1)).rejects.toThrow();
        await expect(s.joinPrevious(second, 2)).rejects.toThrow("not found");

        expect(await s.joinPrevious(second, 1)).toBe(id);
        let got = await rows(key);
        expect(got.map(r => r.sourcePages)).toEqual(["1-2", "3"]);
        expect(await text(got[0])).toBe("cut 1,2");
        expect(got[0].status).toBe("queued");

        await expect(s.splitBefore(id, 1, 1)).rejects.toThrow("Choose a page");
        const made = await s.splitBefore(id, 2, 1);
        got = await rows(key);
        expect(got.map(r => [r.id, r.sourcePages])).toEqual([[id, "1"], [made, "2"], [expect.any(Number), "3"]]);
        expect(await Promise.all(got.slice(0, 2).map(text))).toEqual(["cut 1", "cut 2"]);

        await inv.updateInvoiceStatus(made, "completed");
        await expect(s.joinPrevious(made, 1)).rejects.toThrow("finished");
    });
});
