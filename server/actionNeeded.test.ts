import { describe, expect, it } from "vitest";
import { actionFor, assess } from "./actionNeeded";
import { isStopped, pause, runStoppable, stopRunning, throwIfStopped } from "./stopping";

const DATA = {
    invoiceNumber: "Α 62", invoiceDate: "2026-11-30", issuer: { name: "Δείγμα ΑΕ", vatNumber: "094077783" },
    subtotal: 100, vatAmount: 24, totalAmount: 124, _vlm_extraction_method: "auto_layout",
};
const LINE = { description: "A", quantity: "1", unitPrice: "100", netAmount: "100", matchStatus: "matched" };
const row = (status: string, data: object = DATA, more = {}) => ({ id: 1, status, extractedData: JSON.stringify(data), ...more });
const state = (data: object, lines = [LINE]) => Object.fromEntries(assess(data, lines).facts.map(f => [f.key, f.state]));

describe("what is still open on an invoice", () => {
    it("everything agrees", () => {
        expect(assess(DATA, [LINE]).open).toBe(0);
        expect(actionFor(row("review_needed"), [LINE])).toMatchObject({ reason: "approve", next: "approve" });
    });
    it("a missing value leads to Template Studio", () => {
        const a = actionFor(row("review_needed", { ...DATA, issuer: { vatNumber: "094077783" } }), [LINE])!;
        expect(a).toMatchObject({ reason: "check", next: "template", open: 1 });
        expect(a.facts.find(f => f.key === "supplier_name")?.state).toBe("missing");
    });
    it("amounts that do not agree are marked, not called missing", () => {
        expect(state({ ...DATA, totalAmount: 130 })).toMatchObject({ net_total: "check", grand_total: "check", invoice_number: "found" });
        expect(state({ ...DATA }, [{ ...LINE, netAmount: "90" }]).lines).toBe("check");
        expect(state({ ...DATA, vatAmount: 0, totalAmount: 100 }).vat_total).toBe("found");
    });
    it("values without a clear label are to be checked", () => {
        expect(state({ ...DATA, _vlm_extraction_method: "auto_layout_partial" })).toMatchObject({ invoice_number: "check", net_total: "found" });
    });
    it("a line without a product comes after the values", () => {
        expect(actionFor(row("review_needed"), [{ ...LINE, matchStatus: "pending" }])).toMatchObject({ reason: "products", next: "products" });
    });
    it("a stopped invoice shows what was found, a stopped scan needs an engine", () => {
        const found = { ...DATA, _digital: true, lineItems: [{ description: "A", quantity: 1, unitPrice: 100, totalPrice: 100 }] };
        expect(actionFor(row("pending", found), [])).toMatchObject({ reason: "stopped", next: "read", open: 0, lines: [{ net: 100 }] });
        expect(actionFor(row("pending", { _digital: false }), [])).toMatchObject({ next: "template", open: 8 });
    });
    it("a failed posting to the ERP is not a failed reading", () => {
        expect(actionFor(row("failed", DATA, { errorMessage: "SoftOne: no connection" }), [LINE]))
            .toMatchObject({ reason: "failed", next: "approve", message: "SoftOne: no connection" });
        expect(actionFor(row("failed", {}), [])).toMatchObject({ reason: "failed", next: "template" });
    });
    it("nothing to do while it is read or after approval", () => {
        expect(actionFor(row("processing"), [])).toBeNull();
        expect(actionFor(row("review_needed", DATA, { approvedAt: new Date() }), [LINE])).toBeNull();
    });
});

describe("the Stop button", () => {
    it("ends the invoice it belongs to, and only that one", async () => {
        const wait = (id: number) => runStoppable(id, async () => { await pause(id === 1 ? 5000 : 60); throwIfStopped(); return isStopped(); });
        const t = Date.now(), a = wait(1), b = wait(2);
        expect(stopRunning(1)).toBe(true);
        await expect(a).rejects.toThrow("Stopped");
        expect(await b).toBe(false);
        expect(Date.now() - t).toBeLessThan(1000);
        expect(stopRunning(1)).toBe(false);
    });
});
