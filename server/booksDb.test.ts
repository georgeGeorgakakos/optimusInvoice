/** Matching by meaning, and the books, on the database. A small stand-in gives vectors and due dates. */
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { linkNodes, startMockOptimusDb, type MockOptimusDb } from "./optimusdb/mockOptimusDbServer";

const SAME = [["χαρτι", "φωτοτυπικο", "copy", "paper"], ["λευκο", "white"], ["χλωρινη", "bleach"], ["καθαριστικο", "cleaner"]];
const plain = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
let ready = true;
const service = http.createServer((req, res) => {
    let body = ""; req.on("data", c => (body += c)); req.on("end", () => {
        const b = JSON.parse(body), send = (x: unknown) => res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(x));
        if (req.url!.endsWith("/due")) return send({ date: "2026-12-30", days: null, text: "Λήξη 30/12/2026" });
        send(ready ? { state: "ready", model: "m", vectors: b.texts.map((t: string) => { const v = new Int8Array(64); for (const w of plain(t).split(/[^\p{L}\p{N}]+/u).filter(w => w.length > 2)) { const i = SAME.findIndex(s => s.includes(w)); v[i >= 0 ? i : 10 + (w.charCodeAt(0) * 7 + w.length * 3) % 50] += 50; } return Buffer.from(v.buffer).toString("base64"); }) } : { state: "loading", model: "m", vectors: [], message: "…" });
    });
});
let athens: MockOptimusDb, patra: MockOptimusDb, inv: typeof import("./invoiceDb"), api: any, user = 0;
const add = async (number: string, supplier: string, vat: string, date: string, lines: [string, number, string?][], o: Record<string, unknown> = {}, approved = true) => {
    const net = lines.reduce((s, l) => s + l[1], 0), held = Number(o.withholdingTax ?? 0);
    const id = await inv.createInvoice({ userId: user, status: approved ? "completed" : "review_needed", approvedAt: approved ? new Date() : null } as any);
    await inv.updateInvoiceExtractedData(id, JSON.stringify({ documentType: "invoice", invoiceNumber: number, invoiceDate: date, supplierName: supplier, supplierVatNumber: vat, subtotal: net, vatAmount: held ? 0 : net * 0.24, totalAmount: held ? net : net * 1.24, ...o }));
    for (const [i, [description, amount, erpCode]] of lines.entries()) await inv.createInvoiceLineItem({ invoiceId: id, lineNumber: i + 1, supplierCode: `C${i}-${supplier.slice(0, 2)}`, description, quantity: "10", unitPrice: String(amount / 10), netAmount: String(amount), vatRate: held ? "0" : "24", erpCode: erpCode ?? null, matchStatus: erpCode ? "manual" : "pending" });
    return id;
};
const lineOf = async (id: number, n = 0) => (await inv.getLineItemsByInvoiceId(id))[n].id;

beforeAll(async () => {
    await new Promise<void>(r => service.listen(0, "127.0.0.1", r));
    athens = await startMockOptimusDb(); patra = await startMockOptimusDb(); linkNodes(athens, patra);
    Object.assign(process.env, { DB_BACKEND: "optimusdb", OPTIMUSDB_URL: athens.url, OPTIMUSDB_CONTEXT: athens.context, OPTIMUSDB_TABLE_PREFIX: "oi_", SITE_ID: "athens", SITE_NAME: "Αθήνα", OAUTH_SERVER_URL: "", VLM_SERVICE_URL: `http://127.0.0.1:${(service.address() as AddressInfo).port}` });
    const { vi } = await import("vitest"); vi.resetModules();
    const db = await import("./db"); await db.upsertUser({ openId: "b", name: "B", role: "admin" }); const u = (await db.getUserByOpenId("b"))!; user = u.id;
    inv = await import("./invoiceDb"); (await import("./searchIndex")).resetSearchIndex();
    api = (await import("./routers")).appRouter.createCaller({ user: u, req: {} as any, res: {} as any });
    for (const [erpCode, description] of [["10-2040", "Χαρτί Α4 80gr λευκό"], ["10-2041", "Χαρτί Α3 80gr λευκό"], ["10-2055", "Χαρτί Α4 100gr λευκό"], ["20-1", "Χλωρίνη 5L"], ["30-9", "Λαμπτήρας LED 9W"]]) await api.erpModel.add({ erpCode, description });
}, 30000);
afterAll(async () => { service.close(); await athens.close(); await patra.close(); });

describe("products by meaning", () => {
    let line = 0;
    it("finds the product behind other words, with the right size first, and never accepts it alone", async () => {
        const id = await add("S 1", "Sample Ltd", "123456783", "2026-11-01", [["Copy paper A4 80gr white", 42]], {}, false); line = await lineOf(id);
        await (await import("./searchIndex")).updateIndex();
        const r = await api.products.match({ lineItemId: line });
        expect(r.meaning).toBe("ready"); expect(r.matches[0]).toMatchObject({ erpCode: "10-2040", method: "meaning", fits: ["A4", "80gr"], differs: [], confidence: 89 });
        expect(r.matches.find((m: any) => m.erpCode === "10-2041").differs).toEqual([{ asked: "A4", has: "Α3" }]);
        const { autoPick, DEFAULT_MATCH_SETTINGS } = await import("./productMatching"); expect(autoPick(r.matches, { ...DEFAULT_MATCH_SETTINGS, autoAccept: 50 })).toBeNull();
        expect((await api.erpModel.waitingByMeaning({ lineIds: [line] })).best[line]).toMatchObject({ erpCode: "10-2040" });
        expect(athens.db.prepare("SELECT usedFor, COUNT(*) AS n FROM oi_searchVectors GROUP BY usedFor ORDER BY usedFor").all().map((x: any) => [x.usedFor, x.n])).toEqual([[1, 1], [2, 5]]);
    });
    it("uses the choice of another location", async () => {
        const { put } = await import("./sharedInvoices");
        for (const n of [1, 2]) await put("oi_shared_invoices", { _id: `patra:${n}:1`, key: `k${n}`, siteId: "patra", siteName: "Πάτρα", invoiceId: n, documentType: "invoice", invoiceNumber: `P${n}`, invoiceDate: "2026-10-01", supplierName: "Sample Ltd", supplierVat: "123456783", netAmount: "50", vatAmount: "12", totalAmount: "62", currency: "EUR", approvedBy: "M", approvedAt: "2026-10-02T00:00:00Z", lineItems: [{ supplierCode: "C0-Sa", erpCode: "10-2040", description: "A4 sheets, our best", quantity: "10", unit: null, unitPrice: "3", netAmount: "30", vatRate: "24" }] });
        const r = await api.products.match({ lineItemId: line }); expect(r.matches[0]).toMatchObject({ erpCode: "10-2040", confidence: 89 });
        const other = await lineOf(await add("S 2", "Sample Ltd", "123456783", "2026-11-02", [["Zzz", 42]], {}, false));
        const q = await api.products.match({ lineItemId: other }); expect(q.matches[0]).toMatchObject({ erpCode: "10-2040", method: "elsewhere", reason: "Same item of the same supplier: Πάτρα chose it 2 times", confidence: 88 });
    });
    it("remembers the choice, compares suppliers, and measures itself", async () => {
        await api.products.confirmMatch({ lineItemId: line, erpCode: "10-2040" });
        const id = await add("O 1", "Office Trade", "987654324", "2026-11-18", [["Φωτοτυπικό χαρτί Α4 80gr", 36]], {}, false), l = await lineOf(id);
        expect((await api.products.match({ lineItemId: l })).matches[0]).toMatchObject({ erpCode: "10-2040", price: "usual" });
        await (await import("./searchIndex")).updateIndex();
        expect((await api.erpModel.similarLines({ erpCode: "10-2040" })).rows.map((x: any) => x.description)).toEqual(["Φωτοτυπικό χαρτί Α4 80gr"]);
        await api.products.confirmMatch({ lineItemId: l, erpCode: "10-2040" });
        const { products: [p] } = await api.erpModel.prices(); expect([p.erpCode, p.lowest, p.highest, p.suppliers.map((s: any) => [s.supplier, s.price, s.quantity])]).toEqual(["10-2040", 3.6, 4.2, [["Office Trade", 3.6, 10], ["Sample Ltd", 4.2, 30]]]); expect(p.saving).toBe(18);
        const m = await api.erpModel.measure(); expect(m).toMatchObject({ ready: true, tested: 2, choices: 2, elsewhere: 2 }); expect(m.result.meaning.first).toBe(2); expect(m.result.words.first).toBeLessThanOrEqual(2);
    });
    it("goes on with words when the model isn't there", async () => {
        ready = false; (await import("./searchIndex")).resetSearchIndex();
        const l = await lineOf(await add("T 9", "Third Co", "800000004", "2026-11-03", [["Χλωρίνη 5L", 9]], {}, false)), r = await api.products.match({ lineItemId: l });
        expect(r.meaning).toBe("waiting"); expect(r.matches[0]).toMatchObject({ erpCode: "20-1", method: "description" }); ready = true;
    });
});
describe("books", () => {
    let paper = 0, study = 0;
    it("fills the ledger from approved invoices only", async () => {
        paper = await add("Α 62", "Paper House", "094014201", "2026-11-30", [["Χαρτί Α4 80gr", 1100, "10-2040"]]); study = await add("Α 40", "Μελέτη ΕΕ", "099999990", "2026-10-28", [["Συμμετοχή σε ερευνητικό πρόγραμμα", 1512]], { withholdingTax: 302.4 });
        const l = await api.books.ledger({}); expect(l.entries.map((e: any) => [e.document, e.open, e.rows.map((r: any) => `${r.account}:${r.debit - r.credit}`)])).toEqual([["Α 40", 1, ["64.01:151200", "50.01:-120960", "54.03.02:-30240"]], ["Α 62", 1, ["20.02:110000", "54.02.02:26400", "50.01:-136400"]]]); expect([l.waiting, l.problems]).toEqual([4, []]);
    });
    it("takes the due date from the PDF, a person's date before it", async () => {
        const { readDueDates } = await import("./dueDates"), storage = await import("./storage");
        const { key } = await storage.storagePut(`invoices/${user}/test-due.pdf`, Buffer.from("%PDF"), "application/pdf"); athens.db.prepare("UPDATE oi_invoices SET pdfFileKey = ? WHERE id = ?").run(key, paper);
        expect(await readDueDates()).toBe(0); let p = await api.books.payments(); expect(p.open.map((o: any) => [o.number, o.left, o.due.basis, o.due.date])).toEqual([["Α 62", 136400, "printed", "2026-12-30"], ["Α 40", 120960, null, null]]);
        await api.books.setDue({ invoiceId: study, date: "2026-11-30" }); p = await api.books.payments(); expect(p.open[0]).toMatchObject({ number: "Α 40", due: { basis: "person" } });
    });
    it("saves payments, refuses impossible ones, and dates the withheld tax", async () => {
        await expect(api.books.pay({ invoices: [paper], paidOn: "2099-01-01", how: "bank" })).rejects.toThrow("future"); await expect(api.books.pay({ invoices: [paper], paidOn: "2026-12-10", cents: 999999, how: "bank" })).rejects.toThrow("Only 1364,00"); await expect(api.books.pay({ invoices: [paper], paidOn: "2026-02-31", how: "bank" })).rejects.toThrow();
        await api.books.pay({ invoices: [paper, study], paidOn: "2026-12-10", how: "bank" }); await expect(api.books.pay({ invoices: [paper], paidOn: "2026-12-10", how: "bank" })).rejects.toThrow("paid already");
        const p = await api.books.payments(); expect([p.open.length, p.done.length]).toEqual([0, 2]); const t = await api.books.tax(); expect(t.withheld.map((w: any) => [w.amount, w.by])).toEqual([[30240, "2027-02-28"]]); expect(t.vat[0]).toMatchObject({ month: "2026-11", vat: 26400 });
        await api.books.setDeclared({ by: "2027-02-28", done: true }); expect((await api.books.tax()).declared).toEqual(["2027-02-28"]);
        await api.books.undoPayment({ id: p.done.find((d: any) => d.invoiceId === paper).id }); expect((await api.books.payments()).open.map((o: any) => o.number)).toEqual(["Α 62"]);
    });
    it("compares a statement and keeps it", async () => {
        const key = "094014201"; await api.books.saveStatement({ key, name: "k.xlsx", rows: [{ date: "2026-11-30", document: "ΤΙΜ Α62", debit: 136400, credit: 0, balance: 136400 }, { date: "2026-12-08", document: "ΤΙΜ Α63", debit: 24800, credit: 0, balance: 161200 }] });
        const s = await api.books.supplier({ key }); expect([s.balance, s.statement.compared.difference, s.statement.compared.rows.map((r: any) => r.state)]).toEqual([136400, 24800, ["same", "theirs"]]);
        await api.books.removeStatement({ key }); expect((await api.books.supplier({ key })).statement).toBeNull(); expect((await api.books.supplierList())[0]).toMatchObject({ key, balance: 136400 });
    });
    it("learns the kind of an item, for the ledger too, and finds the same meaning at another supplier", async () => {
        await add("Κ 1", "Clean One", "011111110", "2026-11-05", [["Καθαριστικό δαπέδου", 100]]); await add("Κ 2", "Clean Two", "022222220", "2026-11-06", [["Cleaner δαπέδου", 50]]);
        let { items } = await api.books.items({}); const a = items.find((x: any) => x.text === "Καθαριστικό δαπέδου"); expect([a.kind, a.group]).toEqual([null, "cleaning"]);
        await api.books.choose({ items: [a], expense: "consumables" }); ({ items } = await api.books.items({}));
        expect(items.find((x: any) => x.text === a.text)).toMatchObject({ kind: "consumables", kindHow: "person" }); expect(items.find((x: any) => x.text === "Cleaner δαπέδου")).toMatchObject({ kind: "consumables", kindHow: "meaning", kindLike: "Καθαριστικό δαπέδου" });
        await api.books.savePlan(Object.fromEntries(Object.entries(await api.books.plan()).map(([k, v]: any) => [k, { category: v.category, e3: v.e3, account: k === "consumables" ? "64.12" : v.account, noVat: v.noVat }])));
        const l = await api.books.ledger({ supplier: "011111110" }); expect([l.entries[0].rows[0].account, l.entries[0].open]).toEqual(["64.12", 0]);
        await api.books.choose({ items: [a], expense: null }); expect((await api.books.items({})).items.find((x: any) => x.text === a.text).kind).toBeNull(); expect(athens.db.prepare("SELECT COUNT(*) AS n FROM oi_itemChoices").get()).toMatchObject({ n: 0 });
    });
    it("estimates emissions, and says what isn't counted", async () => {
        const c = await api.books.carbon({ month: "2026-11" }); expect(c.groups[0]).toMatchObject({ id: "paper", net: 110000 }); expect(c.groups[0].kg).toBeCloseTo(1100 * 0.649 * 1.053, 3);
        await api.books.saveCarbon({ usdPerEur: 1.053, own: { paper: 1 } }); expect((await api.books.carbon({ month: "2026-11" })).groups[0].kg).toBeCloseTo(1100, 6);
    });
    it("forgets the payments of a deleted invoice", async () => {
        await api.books.pay({ invoices: [paper], paidOn: "2026-12-10", how: "cash" }); await api.invoices.delete({ id: paper }); expect(athens.db.prepare("SELECT COUNT(*) AS n FROM oi_payments WHERE invoiceId = ?").get(paper)).toMatchObject({ n: 0 });
    });
    it("notices a missing month", async () => {
        for (const m of ["07", "08", "09", "11"]) await add(`N ${m}`, "Net Demo", "044444440", `2026-${m}-04`, [["Internet", 40]]);
        const r = await api.books.missing(), s = () => r.suppliers.find((x: any) => x.supplier === "Net Demo"); expect(s().missing[0]).toMatchObject({ month: "2026-10", off: false }); await api.books.notExpected({ key: "044444440", month: "2026-10", off: true }); expect((await api.books.missing()).suppliers.find((x: any) => x.supplier === "Net Demo").missing[0].off).toBe(true);
    });
});
