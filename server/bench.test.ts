/** Test bench: comparing, the order of readings, the runner, and right values from checks. The reading service is played here. */
import http from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { compare, jobs, likeness, luck, nextJob, quantile, same, score, skipped, summarise, toCsv, toLatex, type Reading, type Truth } from "../shared/bench";
import { startMockOptimusDb, type MockOptimusDb } from "./optimusdb/mockOptimusDbServer";

const L = (quantity: number | null, price: number | null, amount: number | null) => ({ quantity, price, amount });
const truth: Truth = { label: "A", values: { invoice_number: "Α 62", invoice_date: "2026-11-30", supplier_vat: "123456783", supplier_name: "Αφοί Δειγματίδη Α.Ε.", net_total: 1100, vat_total: 264, grand_total: 1364 }, lines: [L(10, 42, 420), L(20, 18, 360), L(20, 18, 360)] };
const good = { values: { ...truth.values }, lines: truth.lines! };
const R = (engine: string, invoiceId: number, round: number, more: Partial<Reading> = {}): Reading => ({ engine, invoiceId, round, seconds: 10, available: true, answer: good, problem: null, memoryMb: 100, ...more });

describe("comparing", () => {
    it("the same value in another form is right, a similar one is not", () => {
        expect([same("invoice_number", "Α 62", "62"), same("invoice_number", "62", "162"), same("invoice_number", "ΤΔΑ-01-0062", "TΔA 1-62"), same("invoice_number", "A 62", "B 62"), same("invoice_number", "ABC", "ABC")]).toEqual([true, false, true, false, false]);
        expect([same("supplier_vat", "123456783", "EL 123456783"), same("supplier_vat", "123456783", "123456788"), same("grand_total", 12.4, 12.41), same("grand_total", 12.4, "12.40"), same("grand_total", 0, null)]).toEqual([true, false, false, true, false]);
        expect([same("supplier_name", "Αφοί Δειγματίδη Α.Ε.", "ΑΦΟΙ ΔΕΙΓΜΑΤΙΔΗ ΑΕ"), same("supplier_name", "Αφοί Δειγματίδη Α.Ε.", "Πελάτης ΑΕ")]).toEqual([true, false]);
        expect(likeness("abcd", "abxd")).toBe(0.75);
    });
    it("lines: missing ones, invented ones, and two that are alike", () => {
        expect(score(truth, good)).toMatchObject({ missing: 0 }); expect(score(truth, good).fields.every(f => f.ok)).toBe(true);
        const s = score(truth, { values: { ...truth.values, vat_total: 246 }, lines: [L(20, 18, 360), L(10, 42.5, 420), L(1, 1, 1)] });
        expect([s.missing, s.fields.filter(f => f.kind === "line").map(f => f.ok), s.fields.find(f => f.key === "vat_total")!.ok]).toEqual([2, [true, false, false], false]);
        expect(score({ ...truth, lines: null }, good).fields.length).toBe(7);
        expect(score(truth, null)).toMatchObject({ missing: 3 }); expect(score(truth, null).fields.some(f => f.ok)).toBe(false);
    });
    it("order: one engine after the other, never the same invoice twice in a row", () => {
        const all = jobs(["a", "b"], [1, 2, 3], 2);
        expect(all.length).toBe(14);
        expect(all.slice(0, 7).map(j => [j.invoiceId, j.round])).toEqual([[3, 0], [1, 1], [2, 1], [3, 1], [1, 2], [2, 2], [3, 2]]);
        expect(all.slice(1).every((j, i) => j.invoiceId !== all[i].invoiceId || j.engine !== all[i].engine)).toBe(true);
        expect(nextJob(["a", "b"], [1, 2], 1, [R("a", 2, 0, { available: false })])).toEqual({ engine: "b", invoiceId: 2, round: 0 });       // a is not running
        expect(skipped("a", [R("a", 2, 0), R("a", 1, 1, { available: false }), R("a", 2, 1, { available: false })])).toBe(false);
        expect(nextJob(["a"], [1, 2], 1, [R("a", 2, 0), R("a", 1, 1), R("a", 2, 1)])).toBeNull();
    });
    it("results: the first reading does not count, no answer counts as wrong", () => {
        const t = { 1: truth, 2: truth }, r = summarise("a", t, 2, [R("a", 2, 0, { seconds: 500 }), R("a", 1, 1, { seconds: 10 }), R("a", 2, 1, { seconds: 20, answer: null }), R("a", 1, 2, { seconds: 30, memoryMb: 900 }), R("a", 2, 2, { seconds: 40, answer: null })], false);
        expect(r).toMatchObject({ state: "done", seconds: 25, values: 20, right: 10, accuracy: 0.5, whenAnswered: 1, answered: 1, invoices: 2, perfect: 0.5, steady: 1, memoryMb: 900 });
        expect(r.lineF1).toBeCloseTo(6 / 9);
        expect(r.range![0]).toBeLessThan(0.35);
        expect(summarise("a", t, 1, [], false)).toMatchObject({ state: "waiting", accuracy: null, range: null, seconds: null, steady: null });
        expect(quantile([1, 2, 3, 4], 0.5)).toBe(2.5);
    });
    it("better, or luck?", () => {
        expect(luck(5, 0)).toBeCloseTo(0.0625); expect(luck(6, 0)).toBeCloseTo(0.03125); expect(luck(8, 2)).toBeCloseTo(0.109, 3); expect(luck(0, 0)).toBe(1);
        const t = Object.fromEntries(Array.from({ length: 7 }, (_, i) => [i + 1, truth])), rs = Object.keys(t).flatMap(i => [R("a", +i, 1), R("b", +i, 1, i === "7" ? {} : { answer: null })]);
        expect(compare("a", "b", t, rs)).toMatchObject({ better: 6, worse: 0, equal: 1, sure: true });
    });
    it("exports", () => {
        const rows = [summarise("text", { 1: truth }, 1, [R("text", 1, 1, { seconds: 125.4 })], false)], m = { cpu: 'Intel(R) i7, "6" cores_x', cores: 12, memoryGb: 32, system: "Linux" };
        const tex = toLatex(rows, m, 1, "2026-12-25");
        expect(tex).toContain("PDF text + Qwen2.5-3B & 1 & 1 & 125 (125--125) & 100.0 ["); expect(tex).toContain("cores\\_x"); expect(tex).toContain("1 reading each");
        const csv = toCsv(rows, m).split("\r\n");
        expect(csv.length).toBe(2); expect(csv[1]).toContain('"Intel(R) i7, ""6"" cores_x"'); expect(csv[1].startsWith("PDF text + Qwen2.5-3B,1,1,125.40")).toBe(true);
    });
});

describe("a run", () => {
    let db: MockOptimusDb, service: http.Server, b: typeof import("./benchDb"), a: typeof import("./accuracyDb"), inv: typeof import("./invoiceDb"), put: typeof import("./storage").storagePut;
    let asked: string[] = [], reply: (mode: string, engine: string) => any, hold: Promise<void> | null = null;
    const field = (key: string, kind: string, value: any) => ({ key, kind, value, p: 0.9, checks: [] });
    const values = { invoice_number: "A 1", invoice_date: "2026-12-01", supplier_vat: "123456783", supplier_name: "Shop", net_total: 100, vat_total: 24, grand_total: 124 };
    async function checked(n: number, wrong: Record<string, any> = {}) {
        const key = `invoices/test-bench/${n}.pdf`;
        await put(key, Buffer.from("pdf"), "application/pdf");
        const reading = { score: 0.9, all: 0.5, reader: "vision", fields: [...Object.entries(values).map(([k, v]) => field(k, k.endsWith("total") ? "money" : k === "supplier_name" ? "name" : "id", v)), field("line_1", "line", 100)] };
        const id = (await inv.createInvoice({ userId: 1, pdfFileKey: key, status: "review_needed", invoiceNumber: "A 1", extractedData: JSON.stringify({ invoiceNumber: "A 1", invoiceDate: "2026-12-01", supplierVatNumber: "123456783", supplierName: "Shop", subtotal: 100, vatAmount: 24, totalAmount: 124, _reliability: reading }) })) as number;
        await inv.createInvoiceLineItem({ invoiceId: id, lineNumber: 1, description: "Paper", quantity: "10", unitPrice: "10", netAmount: "100", vatRate: "24", vatAmount: "24.00", totalWithVat: "124.00" });
        await a.saveCheck({ invoiceId: id, sampled: true, missing: 0, values: reading.fields.map(f => ({ key: f.key, ok: !(f.key in wrong), ...(wrong[f.key] ?? {}) })) }, 1);
        return id;
    }
    const answerOf = (v: any = values, amount = 100) => ({ answered: true, available: true, engine: "x", seconds: 1.5, problem: null, values: v, lines: [{ quantity: 10, price: 10, amount }] });
    beforeAll(async () => {
        db = await startMockOptimusDb();
        service = http.createServer((q, r) => {
            let t = "";
            q.on("data", d => (t += d.toString("latin1"))).on("end", async () => {
                const f = (n: string) => new RegExp(`name="${n}"\\r\\n\\r\\n([^\\r]*)`).exec(t)?.[1] ?? "";
                asked.push(`${f("bench")}:${f("engine")}`);
                if (hold) await hold;
                r.end(JSON.stringify({ bench: reply(f("bench"), f("engine")) }));
            });
        });
        await new Promise<void>(ok => service.listen(0, "127.0.0.1", ok));
        Object.assign(process.env, { DB_BACKEND: "optimusdb", OPTIMUSDB_URL: db.url, OPTIMUSDB_CONTEXT: db.context, OPTIMUSDB_TABLE_PREFIX: "oi_", SITE_ID: "", VLM_SERVICE_URL: `http://127.0.0.1:${(service.address() as any).port}` });
        [b, a, inv] = await Promise.all([import("./benchDb"), import("./accuracyDb"), import("./invoiceDb")]);
        ({ storagePut: put } = await import("./storage"));
    });
    afterAll(async () => { service.close(); await db.close(); });
    let ids: number[] = [];

    it("the truth is what the person confirmed or typed, also after another reading", async () => {
        await expect(b.createRun({ engines: ["app"], rounds: 1 }, 1)).rejects.toThrow("At least 2 checked invoices");
        ids = [await checked(1), await checked(2, { grand_total: { correct: "134,00" }, line_1: { line: { quantity: "2,5", price: "0,1234", amount: "1.100,00" } } }), await checked(3, { invoice_number: {}, line_1: {} })];
        const t = await b.truths(1);
        expect(t.get(ids[0])).toEqual({ label: "Shop, A 1", values, lines: [{ quantity: 10, price: 10, amount: 100 }] });
        expect([t.get(ids[1])!.values.grand_total, t.get(ids[1])!.lines]).toEqual([134, [{ quantity: 2.5, price: 0.1234, amount: 1100 }]]);
        expect(["invoice_number" in t.get(ids[2])!.values, t.get(ids[2])!.lines]).toEqual([false, null]);        // wrong, and nobody knows the right one
        expect((await inv.getLineItemsByInvoiceId(ids[1]))[0]).toMatchObject({ quantity: "2.5", netAmount: "1100", vatAmount: "264.00", totalWithVat: "1364.00" });
        await inv.updateInvoiceExtractedData(ids[0], JSON.stringify({ invoiceNumber: "WRONG" }));
        expect((await b.truths(1)).get(ids[0])!.values.invoice_number).toBe("A 1");
        expect([a.quantityOf("1.250,50"), a.quantityOf("1.250.000"), a.quantityOf("0,125"), a.quantityOf("x")]).toEqual([1250.5, 1250000, 0.125, null]);
        await expect(a.saveCheck({ invoiceId: ids[2], sampled: false, missing: 0, values: [...Object.keys(values), "line_1"].map(key => ({ key, ok: false, line: { quantity: "x", price: "1", amount: "1" } })) }, 1)).rejects.toThrow("Type a number");
    });
    it("reads engine by engine, skips one that is not there, and invoices go first", async () => {
        reply = (mode, engine) => engine === "mineru" ? { ...answerOf(), answered: false, available: false, problem: "surya answered in its place" } : mode === "layout" ? answerOf({ ...values, vat_total: 1 }) : answerOf();
        const run = await b.createRun({ engines: ["mineru", "app", "layout", "nonsense"], rounds: 1 }, 1);
        await expect(b.createRun({ engines: ["app"], rounds: 1 }, 1)).rejects.toThrow("not finished");
        const waiting = (await inv.createInvoice({ userId: 2, pdfFileKey: "x", status: "queued" })) as number;
        expect(await b.step()).toBe(false); expect((await b.viewRun(run, 1)).waitsForQueue).toBe(true);
        await inv.updateInvoiceStatus(waiting, "completed");
        while (await b.step()) { /* until nothing is left */ }
        expect(asked).toEqual([...Array(4).fill("app:auto"), ...Array(4).fill("layout:auto"), "raw:mineru"]);
        const v = await b.viewRun(run, 1);
        expect([v.state, v.withLines, v.rows.map(r => [r.engine, r.state, r.accuracy === null ? null : Math.round(r.accuracy * 1000)])]).toEqual(["done", 2, [["app", "done", 909], ["layout", "done", 773], ["mineru", "missing", null]]]);
        expect(v.rows[2].problem).toContain("surya"); expect(v.best).toMatchObject({ engine: "app", other: "layout", better: 3, worse: 0, sure: false });
        expect((await b.viewInvoice(run, ids[0], 1)).readings.map(r => r.engine)).toEqual(["app", "layout"]);
        await expect(b.viewRun(run, 2)).rejects.toThrow("not found");
        await b.removeRun(run, 1); await expect(b.viewRun(run, 1)).rejects.toThrow("not found");
    });
    it("a pause breaks off the reading, and going on repeats it", async () => {
        asked = []; let free = () => {}; hold = new Promise<void>(ok => (free = ok));
        const run = await b.createRun({ engines: ["app"], rounds: 1, invoiceIds: ids.slice(0, 2) }, 1), now = b.step();
        while (!asked.length) await new Promise(r => setTimeout(r, 10));
        expect((await b.viewRun(run, 1)).now).toMatchObject({ engine: "app", round: 0 });
        await b.setState(run, 1, "paused"); await now;
        expect([(await b.viewRun(run, 1)).state, (await b.viewRun(run, 1)).rows[0].done, await b.step()]).toEqual(["paused", 0, false]);
        hold = null; free();
        await b.setState(run, 1, "running"); while (await b.step()) { /* to the end */ }
        expect((await b.viewRun(run, 1)).rows[0]).toMatchObject({ state: "done", done: 2 }); expect(asked.length).toBe(4);
        await expect(b.setState(run, 1, "running")).rejects.toThrow("finished");
        const later = await b.createRun({ engines: ["app"], rounds: 1, startsAt: new Date(Date.now() + 3600000) }, 1);
        expect([await b.step(), (await b.viewRun(later, 1)).state]).toEqual([false, "waiting"]);
        await b.setState(later, 1, "stopped"); expect((await b.viewRun(later, 1)).state).toBe("stopped");
    });
    it("the best engine becomes the default, and other settings stay", async () => {
        await inv.upsertConfiguration({ userId: 1, settingsJson: JSON.stringify({ vlmEngine: "surya", other: 1 }) } as any);
        await b.useEngine("qwen35_local", 1);
        expect(JSON.parse((await inv.getUserConfiguration(1))!.settingsJson!)).toEqual({ vlmEngine: "qwen35_local", other: 1 });
        await expect(b.useEngine("text", 1)).rejects.toThrow("cannot be the default");
    });
});
