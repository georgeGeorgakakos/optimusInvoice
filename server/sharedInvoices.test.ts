/**
 * Approved invoices shared between two locations. This process is "athens" with
 * its own mock OptimusDB node; the second node stands for another location.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { linkNodes, startMockOptimusDb, unlinkNodes, type MockOptimusDb } from "./optimusdb/mockOptimusDbServer";

let athens: MockOptimusDb;
let patra: MockOptimusDb;
let shared: typeof import("./sharedInvoices");
let inv: typeof import("./invoiceDb");
let caller: ReturnType<typeof import("./routers").appRouter.createCaller>;

const STORE = "oi_shared_invoices";
const docsAt = (node: MockOptimusDb) => Array.from(node.docs.get(STORE)?.values() ?? []) as any[];

async function newInvoice(number: string, extra: object = {}) {
    const id = await inv.createInvoice({ userId: 1, invoiceNumber: number, totalAmount: "124.00", status: "review_needed" });
    await inv.updateInvoiceExtractedData(
        id,
        JSON.stringify({
            invoiceDate: "24/12/2026",
            supplierName: "Αφοί Δειγματίδη Α.Ε.",
            supplierVatNumber: "EL094014201",
            subtotal: "100.00",
            vatAmount: "24.00",
            ...extra,
        })
    );
    await inv.createInvoiceLineItem({ invoiceId: id, lineNumber: 1, description: "Χαρτί Α4", quantity: "10", unitPrice: "10.00", netAmount: "100.00" });
    return id;
}

async function approve(invoiceId: number, extra: object = {}) {
    await caller.approvals.submit({ invoiceId });
    const [a] = await caller.approvals.byInvoice({ invoiceId });
    const result = await caller.approvals.decide({ approvalId: a.id, invoiceId, status: "approved", clerk: "Μαρία", ...extra });
    await shared.syncNow();
    return result;
}

beforeAll(async () => {
    athens = await startMockOptimusDb();
    patra = await startMockOptimusDb();
    linkNodes(athens, patra);
    Object.assign(process.env, {
        DB_BACKEND: "optimusdb",
        OPTIMUSDB_URL: athens.url,
        OPTIMUSDB_CONTEXT: athens.context,
        OPTIMUSDB_TABLE_PREFIX: "oi_",
        SITE_ID: "athens",
        SITE_NAME: "Αθήνα",
        OAUTH_SERVER_URL: "",
    });
    shared = await import("./sharedInvoices");
    inv = await import("./invoiceDb");
    const db = await import("./db");
    await db.upsertUser({ openId: "t", name: "Optimus Admin", role: "admin" });
    const user = (await db.getUserByOpenId("t"))!;
    caller = (await import("./routers")).appRouter.createCaller({ user, req: {} as any, res: {} as any });
});

afterAll(async () => {
    await athens?.close();
    await patra?.close();
});

describe("invoice identity", () => {
    it("is the same however the parts are written", () => {
        const key = shared.invoiceKey("EL094014201", "ΤΙΜ-125", "24/12/2026");
        expect(key).toMatch(/^[0-9a-f]{32}$/);
        expect(shared.invoiceKey("094014201", " TIM-125", "2026-12-24T00:00:00Z")).toBe(
            shared.invoiceKey("094 014 201", "ΤΙM-125", "24.12.26")
        );
        expect(shared.invoiceKey("094014201", "ΤΙΜ-125", "2026-12-24")).toBe(key);
        expect(shared.invoiceKey("094014201", "ΤΙΜ-126", "2026-12-24")).not.toBe(key);
    });

    it("is unknown when a part is missing or not a date", () => {
        expect(shared.invoiceKey("", "125", "2026-12-24")).toBeNull();
        expect(shared.invoiceKey("094014201", null, "2026-12-24")).toBeNull();
        expect(shared.invoiceKey("094014201", "125", "soon")).toBeNull();
        expect(shared.normaliseDate("31/13/2026")).toBeNull();
    });
});

describe("sharing", () => {
    it("shares nothing before approval, and one full document after it", async () => {
        const id = await newInvoice("A-1");
        await shared.syncNow();
        expect(docsAt(patra)).toHaveLength(0);

        await approve(id);
        const [doc] = docsAt(patra);
        expect(doc).toMatchObject({
            siteId: "athens", siteName: "Αθήνα", approvedBy: "Μαρία", invoiceNumber: "A-1", invoiceDate: "2026-12-24",
            supplierName: "Αφοί Δειγματίδη Α.Ε.", supplierVat: "094014201", netAmount: "100.00", vatAmount: "24.00",
        });
        expect(doc.lineItems[0].description).toBe("Χαρτί Α4");
        expect((await inv.getInvoiceById(id))?.sharedAt).toBeTruthy();
        // The SQL tables stay at this location.
        expect(patra.db.prepare("SELECT name FROM sqlite_master WHERE name LIKE 'oi_%'").all()).toHaveLength(0);
    });

    it("does not share a rejected invoice", async () => {
        const id = await newInvoice("A-REJ");
        await approve(id, { status: "rejected" });
        expect(docsAt(patra).some(d => d.invoiceNumber === "A-REJ")).toBe(false);
    });

    it("stops an invoice that another location already approved, unless confirmed", async () => {
        const theirs = { ...docsAt(patra)[0], _id: "patra:7:1", siteId: "patra", siteName: "Πάτρα", invoiceNumber: "P-9" };
        theirs.key = shared.invoiceKey("094014201", "P-9", "2026-12-24");
        await fetch(`${patra.url}/swarmkb/command`, {
            method: "POST",
            body: JSON.stringify({ method: { cmd: "crudput", argcnt: 1 }, dstype: STORE, criteria: [theirs] }),
        });

        const id = await newInvoice("P-9");
        expect((await caller.locations.duplicates({ invoiceId: id })).found.map(d => d.siteName)).toEqual(["Πάτρα"]);
        await expect(approve(id)).rejects.toThrow("already approved at Πάτρα");
        const refused = await inv.getInvoiceById(id);
        expect(refused?.status).toBe("review_needed");
        expect(refused?.approvedAt).toBeNull();

        await approve(id, { allowDuplicate: true });
        // Both documents are kept: neither location overwrites the other.
        expect(docsAt(athens).filter(d => d.key === theirs.key).map(d => d.siteId).sort()).toEqual(["athens", "patra"]);
    });

    it("says so when an invoice cannot be checked for duplicates", async () => {
        const id = await newInvoice("A-NODATE", { invoiceDate: null });
        expect(await caller.locations.duplicates({ invoiceId: id })).toEqual({ checked: false, found: [] });
    });

    it("catches up after the connection between the locations was cut", async () => {
        unlinkNodes(athens, patra);
        await approve(await newInvoice("A-CUT"));
        expect(docsAt(patra).some(d => d.invoiceNumber === "A-CUT")).toBe(false);
        expect((await caller.locations.overview())?.locations.find(l => l.id === "patra")?.connected).toBe(false);
        linkNodes(athens, patra);
        expect(docsAt(patra).some(d => d.invoiceNumber === "A-CUT")).toBe(true);
    });

    it("keeps the invoice waiting when sending fails, and sends it on the next try", async () => {
        const id = await newInvoice("A-FAIL");
        const realFetch = globalThis.fetch;
        globalThis.fetch = (async (url: any, init: any) =>
            String(init?.body).includes('"crudput"')
                ? new Response(JSON.stringify({ status: 200, data: "ERROR! #112 Failed to insert records" }))
                : realFetch(url, init)) as typeof fetch;
        try {
            await approve(id);
        } finally {
            globalThis.fetch = realFetch;
        }
        const failed = await inv.getInvoiceById(id);
        expect(failed?.sharedAt).toBeNull();
        expect(failed?.shareError).toContain("#112");
        expect((await caller.locations.overview())?.waiting).toBe(1);

        await caller.locations.syncNow();
        const sent = await inv.getInvoiceById(id);
        expect(sent?.sharedAt).toBeTruthy();
        expect(sent?.shareError).toBeNull();
    });

    it("skips documents that are not invoices", async () => {
        const before = (await caller.locations.invoices()).length;
        athens.docs.get(STORE)!.set("x", { _id: "x", siteId: "athens", lineItems: "no" });
        athens.docs.get(STORE)!.set("athens:1", { ...docsAt(patra)[0], _id: "athens:1", siteId: "patra" });
        expect(await caller.locations.invoices()).toHaveLength(before);
    });

    it("announces this location, and warns when another live node uses the same SITE_ID", async () => {
        const locations = patra.docs.get("oi_locations")!;
        expect(locations.get("athens")).toMatchObject({ name: "Αθήνα", peerId: athens.peerId });
        expect((await caller.locations.overview())?.sameIdInUse).toBe(false);

        const taken = { _id: "athens", name: "Other", peerId: patra.peerId };
        athens.docs.get("oi_locations")!.set("athens", taken);
        await shared.syncNow();
        expect((await caller.locations.overview())?.sameIdInUse).toBe(true);
        expect(athens.docs.get("oi_locations")!.get("athens")).toBe(taken);
    });

    it("is off without SITE_ID", async () => {
        delete process.env.SITE_ID;
        expect(await caller.locations.overview()).toBeNull();
        expect(await caller.locations.invoices()).toEqual([]);
        process.env.SITE_ID = "Αθήνα";
        expect(() => shared.getSite()).toThrow("not valid");
        process.env.SITE_ID = "athens";
    });
});
