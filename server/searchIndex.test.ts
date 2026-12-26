/**
 * Search by meaning, over two locations. A small stand-in gives the vectors: it knows which words
 * mean the same. With SQLITE_VEC=/path/vec0.so the comparison runs in the database, else in the app.
 */
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { linkNodes, startMockOptimusDb, type MockOptimusDb } from "./optimusdb/mockOptimusDbServer";

const SAME = [["χαρτι", "φυλλα", "paper", "sheets"], ["μελανι", "ink", "toner"], ["υπηρεσιες", "services", "συμβουλευτικη"], ["a4", "α4"], ["λευκο", "white"]];
let ready = true, asked: string[][] = [], name = "stand-in";
const service = http.createServer((req, res) => {
    let body = ""; req.on("data", c => (body += c)); req.on("end", () => {
        const { texts } = JSON.parse(body) as { texts: string[] }; asked.push(texts);
        const vectors = texts.map(t => { const v = new Int8Array(64); for (const w of t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split(/\W+/u.test(t) ? /[^\p{L}\p{N}]+/u : " ").filter(Boolean)) { const i = SAME.findIndex(s => s.includes(w)); v[i >= 0 ? i : 10 + (w.charCodeAt(0) * 7 + w.length) % 50] += 60; } return Buffer.from(v.buffer).toString("base64"); });
        res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(ready ? { state: "ready", model: name, vectors } : { state: "loading", model: name, vectors: [], message: "being prepared" }));
    });
});

let athens: MockOptimusDb, patra: MockOptimusDb, inv: typeof import("./invoiceDb"), index: typeof import("./searchIndex"), search: typeof import("./searchRouter"), user = 0;
const add = async (number: string, supplier: string, date: string, descriptions: string[], status = "review_needed") => {
    const id = await inv.createInvoice({ userId: user, status: status as any, pdfFileKey: `invoices/1/1798275234522-${number}.pdf` });
    await inv.updateInvoiceExtractedData(id, JSON.stringify({ documentType: "invoice", invoiceNumber: number, invoiceDate: date, supplierName: supplier, supplierVatNumber: "123456783", subtotal: 100, totalAmount: 124 }));
    for (const [i, description] of descriptions.entries()) await inv.createInvoiceLineItem({ invoiceId: id, lineNumber: i + 1, description, quantity: "1", unitPrice: "1", netAmount: "1" });
    return id;
};
const find = async (q: string) => { const r = await search.findInvoices(q, user, true); return r.results.map(x => `${x.kind === "words" ? "" : "~"}${x.number}${x.shared ? "@" + x.location : ""}`); };
const rows = () => athens.db.prepare("SELECT id, content, typeof(vector) AS t, length(vector) AS n FROM oi_searchVectors ORDER BY content").all() as any[];

beforeAll(async () => {
    await new Promise<void>(r => service.listen(0, "127.0.0.1", r));
    athens = await startMockOptimusDb(); patra = await startMockOptimusDb(); linkNodes(athens, patra);
    Object.assign(process.env, { DB_BACKEND: "optimusdb", OPTIMUSDB_URL: athens.url, OPTIMUSDB_CONTEXT: athens.context, OPTIMUSDB_TABLE_PREFIX: "oi_", SITE_ID: "athens", SITE_NAME: "Αθήνα", OAUTH_SERVER_URL: "", VLM_SERVICE_URL: `http://127.0.0.1:${(service.address() as AddressInfo).port}` });
    const { vi } = await import("vitest"); vi.resetModules();
    const db = await import("./db"); await db.upsertUser({ openId: "s", name: "S", role: "admin" }); user = (await db.getUserByOpenId("s"))!.id;
    inv = await import("./invoiceDb"); index = await import("./searchIndex"); search = await import("./searchRouter"); index.resetSearchIndex();
    const { put } = await import("./sharedInvoices");
    await put("oi_shared_invoices", { _id: "patra:7:1", key: "k", siteId: "patra", siteName: "Πάτρα", invoiceId: 7, documentType: "invoice", invoiceNumber: "P 7", invoiceDate: "2026-10-01", supplierName: "Paper House Ltd", supplierVat: "094014201", netAmount: "50", vatAmount: "12", totalAmount: "62", currency: "EUR", approvedBy: "M", approvedAt: "2026-10-02T00:00:00Z", lineItems: [{ supplierCode: "S1", erpCode: null, description: "White sheets A4", quantity: "1", unit: null, unitPrice: "50", netAmount: "50", vatRate: "24" }] });
}, 30000);
afterAll(async () => { service.close(); await athens.close(); await patra.close(); });

describe("search", () => {
    it("finds words here and at the other locations, before there are vectors", async () => {
        await add("A 1", "Αφοί Δειγματίδη", "2026-09-01", ["Χαρτί Α4", "it's 100% «ok»"]); await add("A 2", "Αφοί Δειγματίδη", "2025-05-01", ["Χαρτί Α4"]); await add("A 3", "Εκδόσεις Βορρά", "2026-11-01", ["Μελάνι"]); await add("A 4", "Εκδόσεις Βορρά", "2026-11-02", [], "failed");
        ready = false;
        expect(await index.updateIndex()).toBe(false);
        expect(await find("χαρτι")).toEqual(["A 1", "A 2"]);
        expect(await find("sheets")).toEqual(["P 7@Πάτρα"]); expect(await find("Πάτρα")).toEqual(["P 7@Πάτρα"]); expect(await find("a1")).toEqual(["A 1"]); expect(await find("failed")).toEqual(["A 4"]);
        expect((await search.findInvoices("sheets", user)).meaning).toMatchObject({ state: "loading", used: true });
    });
    it("stores one vector for each different text, as bytes", async () => {
        ready = true;
        expect(await index.updateIndex()).toBe(true);
        expect(rows().map(r => [r.content, r.t, r.n])).toEqual([["White sheets A4", "blob", 64], ["it's 100% «ok»", "blob", 64], ["Μελάνι", "blob", 64], ["Χαρτί Α4", "blob", 64]]);
        asked = []; await index.updateIndex(); expect(asked).toEqual([[]]);     // nothing is calculated twice
        expect(athens.statements.some(s => /^INSERT/i.test(s) && s.includes("searchVectors"))).toBe(false);
    });
    it("finds the same meaning in another language, and keeps numbers and names", async () => {
        expect(await find("χαρτί α4")).toEqual(["A 1", "A 2", "~P 7@Πάτρα"]);
        expect(await find("sheets")).toEqual(["P 7@Πάτρα", "~A 1", "~A 2"]);
        expect(await find("sheets 2026")).toEqual(["P 7@Πάτρα", "~A 1"]);
        expect(await find("ink Βορρά")).toEqual(["~A 3"]);
        expect(await find("ink Δειγματίδη")).toEqual([]); expect(await find("motorcycle")).toEqual([]);
        const r = await search.findInvoices("toner", user, true);
        expect(r.results[0]).toMatchObject({ number: "A 3", kind: "meaning", why: [{ field: "line", line: 1, text: "Μελάνι" }] }); expect(r.results[0].similarity).toBeGreaterThan(0.9);
        expect(r.meaning).toMatchObject({ state: "ready", waiting: 0, inDatabase: !!process.env.SQLITE_VEC });
    });
    it("forgets texts of deleted invoices, and starts again with another model", async () => {
        const id = await add("A 5", "X", "2026-01-01", ["συμβουλευτική"]); await index.updateIndex(); expect(rows().length).toBe(5);
        await inv.deleteLineItemsByInvoiceId(id); await index.updateIndex(); expect(rows().length).toBe(4);
        name = "another"; await index.updateIndex(); expect(rows().length).toBe(4); expect(await find("toner")).toEqual(["~A 3"]);
    });
});
