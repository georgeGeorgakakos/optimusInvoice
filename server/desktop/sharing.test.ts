/** The desktop app keeps its own file and shares through a node. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startMockOptimusDb, type MockOptimusDb } from "../optimusdb/mockOptimusDbServer";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "optimus-share-")), file = path.join(dir, "settings.env");
let node: MockOptimusDb, second: MockOptimusDb, s: typeof import("./sharing"), api: any, inv: typeof import("../invoiceDb"), user = 0;
const add = async (number: string) => { const id = await inv.createInvoice({ userId: user, status: "completed" } as any); await inv.updateInvoiceExtractedData(id, JSON.stringify({ documentType: "invoice", invoiceNumber: number, invoiceDate: "2026-11-02", supplierName: "Sample Ltd", supplierVatNumber: "123456783", subtotal: 10, vatAmount: 2.4, totalAmount: 12.4 })); return id; };
const there = (n: MockOptimusDb) => [...(n.docs.get("oi_shared_invoices")?.values() ?? [])] as any[];
const until = async (ok: () => boolean) => { for (let i = 0; i < 100 && !ok(); i++) await new Promise(r => setTimeout(r, 50)); expect(ok()).toBe(true); };

beforeAll(async () => {
    node = await startMockOptimusDb(); second = await startMockOptimusDb();
    for (const k of ["SITE_ID", "SITE_NAME", "OPTIMUSDB_SHARE_URL", "SITE_ID_BEFORE", "OAUTH_SERVER_URL"]) delete process.env[k];
    Object.assign(process.env, { DB_BACKEND: "optimusdb", OPTIMUSDB_URL: `local:${path.join(dir, "o.db")}`, OPTIMUSDB_CONTEXT: node.context, OPTIMUSDB_TABLE_PREFIX: "oi_", OPTIMUS_DESKTOP: "1", OPTIMUS_SETTINGS: file });
    fs.writeFileSync(file, "# my notes\nMODEL_IDLE_MINUTES=5\n");
    const { vi } = await import("vitest"); vi.resetModules();
    const db = await import("../db"); await db.upsertUser({ openId: "d", name: "D", role: "admin" }); const u = (await db.getUserByOpenId("d"))!; user = u.id;
    inv = await import("../invoiceDb"); s = await import("./sharing"); api = (await import("../routers")).appRouter.createCaller({ user: u, req: {} as any, res: {} as any });
}, 30000);
afterAll(async () => { (await import("./localSql")).closeLocalDb(); await node.close(); await second.close(); delete process.env.OPTIMUS_DESKTOP; fs.rmSync(dir, { recursive: true, force: true }); });

describe("sharing from the desktop app", () => {
    it("makes an id from any name, and reads an address as people type it", () => {
        expect(s.siteIdOf("Θεσσαλονίκη 2ο", "ab12")).toBe("thessaloniki-2o-ab12"); expect(s.siteIdOf("東京", "ab12")).toBe("location-ab12"); expect(s.siteIdOf("x".repeat(80), "ab12").length).toBeLessThanOrEqual(32);
        expect(s.nodeUrl("192.168.1.20")).toBe("http://192.168.1.20:8089"); expect(s.nodeUrl("https://db.example.com/x")).toBe("https://db.example.com:443"); for (const bad of ["ftp://a", "http://u:p@a", "a b"]) expect(() => s.nodeUrl(bad)).toThrow("not an address");
    });
    it("works alone at first, and says what is missing", async () => {
        expect(await api.locations.settings()).toMatchObject({ site: null, desktop: true, node: null });
        await expect(api.locations.connect({ name: "Αθήνα", node: "127.0.0.1:1" })).rejects.toThrow("Nothing answers");
        expect(fs.readFileSync(file, "utf8")).not.toContain("SITE_ID");
    });
    it("shares what was approved before, and keeps the invoices in its own file", async () => {
        const id = await add("1"); await (await import("../sharedInvoices")).approveAndShare(id, "Maria"); await add("not approved");
        const r = await api.locations.connect({ name: "Αθήνα", node: node.url }); expect(r.id).toMatch(/^athina-[0-9a-f]{4}$/);
        await until(() => there(node).length === 1); expect(there(node)[0]).toMatchObject({ siteName: "Αθήνα", invoiceNumber: "1", approvedBy: "Maria" });
        expect(node.db.prepare("SELECT name FROM sqlite_master WHERE name = 'oi_invoices'").all()).toEqual([]);
        expect(fs.readFileSync(file, "utf8")).toBe(`# my notes\nMODEL_IDLE_MINUTES=5\nSITE_ID=${r.id}\nSITE_NAME=Αθήνα\nOPTIMUSDB_SHARE_URL=${node.url}\n`);
        expect((await api.locations.overview()).locations).toMatchObject([{ name: "Αθήνα", self: true, invoices: 1 }]);
    });
    it("stops, comes back with the same id, and sends everything to a new node", async () => {
        const id = process.env.SITE_ID; await api.locations.disconnect(); expect((await api.locations.settings()).site).toBeNull(); expect((await inv.getInvoicesByUserId?.(user, 10, 0) ?? [1]).length).toBeGreaterThan(0);
        expect((await api.locations.connect({ name: "Αθήνα", node: second.url })).id).toBe(id); await until(() => there(second).length === 1); expect(there(second)[0]._id).toBe(there(node)[0]._id);
    });
});
