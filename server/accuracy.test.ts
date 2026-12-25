/** Accuracy: the statistics, and checking invoices value by value. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { calibrate, countGroups, designEffect, errorLimit, groupOf, measure, summarise, wilson, type CheckedInvoice } from "../shared/accuracy";
import { startMockOptimusDb, type MockOptimusDb } from "./optimusdb/mockOptimusDbServer";

const field = (ok: boolean, p = 0.99, kind: any = "money", key = "net_total") => ({ key, kind, p, ok, group: groupOf({ kind, p, checks: [] }) });
const invoice = (id: number, oks: boolean[], more: Partial<CheckedInvoice> = {}): CheckedInvoice => ({ invoiceId: id, sampled: true, reader: "vision", missing: 0, fields: oks.map(o => field(o)), ...more });

describe("statistics", () => {
    it("known values", () => {
        const [lo, hi] = wilson(90, 100);
        expect(lo).toBeCloseTo(0.8256, 3); expect(hi).toBeCloseTo(0.9448, 3);
        expect(errorLimit(0, 45, 0.1)).toBeCloseTo(1 - Math.pow(0.1, 1 / 45), 6);       // no mistake in 45: below 5%
        expect(errorLimit(0, 45, 0.1)).toBeLessThan(0.05); expect(errorLimit(0, 44, 0.1)).toBeGreaterThan(0.05);
        expect(errorLimit(2, 50, 0.05)).toBeCloseTo(0.1206, 3);
        expect(errorLimit(0.5, 50, 0.05)).toBeCloseTo(errorLimit(1, 50, 0.05), 6);
        expect(errorLimit(3, 3, 0.1)).toBe(1);
    });
    it("an invoice counts once, however many values it has", () => {
        const counts = countGroups([invoice(1, [true, true, true, false]), invoice(2, [true])]);
        expect(counts.get("money|strong")).toMatchObject({ invoices: 2, right: 1.75 });
    });
    it("the starting value gives way to what was found", () => {
        expect(calibrate(0.9)).toBe(0.9);
        expect(calibrate(0.99, { invoices: 20, right: 10 })).toBeCloseTo(0.745);
        expect(calibrate(0.5, { invoices: 980, right: 980 })).toBeCloseTo(0.99);
        expect(summarise([0.9, 0.8])).toMatchObject({ score: expect.closeTo(0.85), all: expect.closeTo(0.7) });
    });
    it("mistakes that come together make the margin wider", () => {
        const together = Array.from({ length: 20 }, (_, i) => invoice(i, Array(5).fill(i > 1))), apart = Array.from({ length: 20 }, (_, i) => invoice(i, [i >= 10, true, true, true, true]));
        expect(designEffect(together)).toBeGreaterThan(4); expect(designEffect(apart)).toBeLessThan(1.5);
        const a = measure(together), b = measure(apart);
        expect(a.accuracy).toBe(0.9); expect(b.accuracy).toBe(0.9);
        expect(a.range![1] - a.range![0]).toBeGreaterThan(b.range![1] - b.range![0]);
    });
    it("lines, bands and safe groups", () => {
        const l = { invoiceId: 1, sampled: true, reader: "ocr", missing: 1, fields: [field(true, 0.9, "line", "line_1"), field(true, 0.9, "line", "line_2"), field(false, 0.4, "line", "line_3")] };
        const m = measure([l]);
        expect(m.lines).toMatchObject({ precision: 2 / 3, recall: 0.5, missing: 1 }); expect(m.lines.f1).toBeCloseTo(4 / 7);
        expect(m.perfect).toBe(0); expect(m.isRandom).toBe(false);
        const many = measure(Array.from({ length: 44 }, (_, i) => invoice(i, [true])));
        expect(many.groups[0]).toMatchObject({ safe: false, need: 1 });
        expect(measure(Array.from({ length: 45 }, (_, i) => invoice(i, [true]))).groups[0].safe).toBe(true);
        expect(measure([])).toMatchObject({ accuracy: null, range: null, gap: null, checked: 0 });
    });
    it("invoices that people chose do not count once there are enough random ones", () => {
        const chosen = Array.from({ length: 30 }, (_, i) => invoice(100 + i, [false], { sampled: false })), random = Array.from({ length: 10 }, (_, i) => invoice(i, [true]));
        expect(measure([...chosen, ...random])).toMatchObject({ accuracy: 1, checked: 10, checkedAll: 40, isRandom: true });
        expect(measure([...chosen, ...random.slice(1)])).toMatchObject({ checked: 39, isRandom: false });
    });
});

describe("checking an invoice", () => {
    let db: MockOptimusDb, a: typeof import("./accuracyDb"), inv: typeof import("./invoiceDb");
    const reading = {
        score: 0.9, all: 0.5, reader: "vision",
        fields: [
            { key: "invoice_number", kind: "id", value: "A-1", p: 0.96, checks: [{ e: "second", ok: true }] }, { key: "invoice_date", kind: "id", value: null, p: 0, checks: [] },
            { key: "grand_total", kind: "money", value: 124, p: 0.3, checks: [{ e: "sum", ok: false }] }, { key: "line_1", kind: "line", value: 100, p: 0.99, checks: [] },
        ],
    };
    const add = async (user = 1) => (await inv.createInvoice({ userId: user, pdfFileKey: "x.pdf", status: "review_needed", extractedData: JSON.stringify({ invoiceNumber: "A-1", totalAmount: 124, issuer: { name: "S" }, _unsure: ["invoice_date"], _reliability: reading }) })) as number;
    const all = (over: Record<string, any> = {}) => reading.fields.map(f => ({ key: f.key, ok: f.value !== null, ...over[f.key] }));
    beforeAll(async () => {
        db = await startMockOptimusDb();
        Object.assign(process.env, { DB_BACKEND: "optimusdb", OPTIMUSDB_URL: db.url, OPTIMUSDB_CONTEXT: db.context, OPTIMUSDB_TABLE_PREFIX: "oi_", SITE_ID: "" });
        [a, inv] = await Promise.all([import("./accuracyDb"), import("./invoiceDb")]);
    });
    afterAll(async () => { await db.close(); });

    it("amounts in every notation", () => {
        expect(["1.234,50", "1,234.50", "1234.5", "1'234.50", "€ 12", "0,5", "-3,20"].map(a.amount)).toEqual([1234.5, 1234.5, 1234.5, 1234.5, 12, 0.5, -3.2]);
        expect(a.amount("abc")).toBeNull();
    });
    it("corrects the invoice, and keeps what was read", async () => {
        const id = await add();
        await expect(a.saveCheck({ invoiceId: id, sampled: false, missing: 0, values: all().slice(1) }, 1)).rejects.toThrow("1 values");
        await expect(a.saveCheck({ invoiceId: id, sampled: false, missing: 0, values: all({ grand_total: { ok: false, correct: "x" } }) }, 1)).rejects.toThrow("not an amount");
        await expect(a.saveCheck({ invoiceId: id, sampled: false, missing: 0, values: all() }, 2)).rejects.toThrow("not found");
        const got = await a.saveCheck({ invoiceId: id, sampled: true, missing: 1, values: all({ invoice_number: { ok: false, correct: "A-7" }, invoice_date: { ok: true, correct: "" }, grand_total: { ok: false, correct: "1.240,00" } }) }, 1);
        expect(got.corrected).toBe(2);
        const row = (await inv.getInvoiceById(id))!, data = JSON.parse(row.extractedData!);
        expect([row.invoiceNumber, data.invoiceNumber, data.totalAmount]).toEqual(["A-7", "A-7", 1240]);
        const view = (await a.reliabilityOf(id, 1))!;
        expect(view.fields.map(f => [f.value, f.now, f.checkedOk])).toEqual([["A-1", "A-7", false], [null, null, false], [124, 1240, false], [100, 100, true]]);     // "not found" is never right
        expect(view).toMatchObject({ checked: true, missing: 1, learnedFrom: 1 });
        await expect(a.reliabilityOf(id, 2)).rejects.toThrow("not found");
    });
    it("learns, draws by lot, and counts an invoice once", async () => {
        const id = await add();
        const chance = (await a.reliabilityOf(id, 1))!.fields[0].chance;
        expect(chance).toBeLessThan(0.96);                      // the number was wrong on the invoice before
        expect(await a.drawInvoice(1)).toBe(id);
        await a.saveCheck({ invoiceId: id, sampled: true, missing: 0, values: all() }, 1);
        await a.saveCheck({ invoiceId: id, sampled: false, missing: 0, values: all() }, 1);
        const checks = await a.listChecks(1);
        expect(checks.length).toBe(2); expect(checks.every(c => c.sampled)).toBe(true);
        expect(await a.drawInvoice(1)).toBeNull();
        expect(await a.accuracyOverview(1)).toMatchObject({ checked: 2, invoices: 2, open: 0, values: 8 });
        expect(await a.accuracyOverview(3)).toMatchObject({ accuracy: null, expected: null, open: 0 });
    });
});
