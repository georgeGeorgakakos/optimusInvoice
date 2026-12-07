/**
 * End-to-end test of the OptimusDB backend: the REAL invoiceDb.ts / db.ts
 * functions run through Drizzle's mysql-proxy driver → sqlTranslator →
 * sqlClient → a mock OptimusDB HTTP server backed by real SQLite (node:sqlite)
 * that reproduces OptimusDB's response format and its SELECT rewriting.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sanitizeSQLQuery, startMockOptimusDb, type MockOptimusDb } from "./mockOptimusDbServer";

let mock: MockOptimusDb;
let dbMod: typeof import("../db");
let inv: typeof import("../invoiceDb");

beforeAll(async () => {
    mock = await startMockOptimusDb();
    process.env.DB_BACKEND = "optimusdb";
    process.env.OPTIMUSDB_URL = mock.url;
    process.env.OPTIMUSDB_CONTEXT = mock.context;
    process.env.OPTIMUSDB_TABLE_PREFIX = "oi_";
    dbMod = await import("../db");
    inv = await import("../invoiceDb");
});

afterAll(async () => {
    await mock?.close();
});

describe("OptimusDB backend (mock node, real SQLite)", () => {
    let userId: number;
    let supplierId: number;
    let invoiceId: number;

    it("bootstraps prefixed tables without touching OptimusDB's own tables", async () => {
        const db = await dbMod.getDb();
        expect(db).toBeTruthy();
        const tables = mock.db
            .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
            .all()
            .map((r: any) => r.name);
        expect(tables).toContain("oi_invoices");
        expect(tables).toContain("oi_products");
        expect(tables).toContain("products"); // OptimusDB's sample table untouched
        expect(dbMod.describeDbBackend()).toContain("optimusdb");
    });

    it("never lets OptimusDB's empty-result peer fallback leak another node's rows", async () => {
        // A peer node running OptimusInvoice with the SAME prefix, holding its own data.
        for (const r of mock.db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name LIKE 'oi_%'").all() as any[]) {
            mock.peerDb.exec(r.sql);
        }
        mock.peerDb.exec("INSERT INTO oi_users (id, openId, name, role) VALUES (900, 'peer-user', 'Someone Else', 'user')");
        mock.peerDb.exec("INSERT INTO oi_invoices (id, userId, status, invoiceNumber, priority, retryCount) VALUES (900, 900, 'queued', 'PEER-1', 100, 0)");

        expect(await dbMod.getUserByOpenId("peer-user")).toBeUndefined();
        expect(await inv.claimNextQueuedInvoice()).toBeNull();
        expect(await inv.getInvoiceById(900)).toBeUndefined();
        expect(mock.peerFallbacks).toBe(0);
    });

    it("upserts users (ON DUPLICATE KEY → ON CONFLICT) and reads them back", async () => {
        await dbMod.upsertUser({ openId: "owner-1", name: "George", email: "g@example.com" });
        await dbMod.upsertUser({ openId: "owner-1", name: "George G." });
        const u = await dbMod.getUserByOpenId("owner-1");
        expect(u?.name).toBe("George G.");
        expect(u?.email).toBe("g@example.com");
        expect(u?.createdAt).toBeInstanceOf(Date);
        expect(Number.isNaN(u!.createdAt.getTime())).toBe(false);
        userId = u!.id;
        expect(typeof userId).toBe("number");
    });

    it("creates suppliers, invoices and line items with ids", async () => {
        supplierId = await inv.createSupplier({ code: "SUP-1", name: "Παπαδόπουλος Α.Ε.", taxId: "EL094325446" });
        invoiceId = await inv.createInvoice({
            userId,
            supplierId,
            invoiceNumber: "ΤΠΥ-2026-001",
            totalAmount: "1240.00",
            extractedData: JSON.stringify({ note: "it's a \"quoted\" value; DROP TABLE x; --", issuer: { name: "Order Name Key" } }),
        });
        expect(invoiceId).toBeGreaterThan(0);
        const row = await inv.getInvoiceById(invoiceId);
        expect(row?.status).toBe("pending");
        expect(row?.currency).toBe("EUR"); // DB default applied
        expect(row?.documentType).toBe("invoice");
        expect(JSON.parse(row!.extractedData!).note).toContain("DROP TABLE");
        expect(JSON.parse(row!.extractedData!).issuer.name).toBe("Order Name Key");

        const li = await inv.createInvoiceLineItem({
            invoiceId,
            lineNumber: 1,
            supplierCode: "74245",
            description: "Βίδα Status Type 5mm",
            quantity: "10",
            unitPrice: "1.24",
        });
        expect(li).toBeGreaterThan(0);
        const items = await inv.getLineItemsByInvoiceId(invoiceId);
        expect(items).toHaveLength(1);
        expect(items[0].description).toBe("Βίδα Status Type 5mm");
        expect(items[0].matchStatus).toBe("pending");
    });

    it("joins invoices with suppliers and users", async () => {
        const list = await inv.getInvoicesByUserId(userId);
        expect(list[0].supplierName).toBe("Παπαδόπουλος Α.Ε.");
        expect(list[0].uploaderName).toBe("George G.");
        expect(list[0].createdAt).toBeInstanceOf(Date);
    });

    it("runs the persistent queue: enqueue → claim → no-penalty requeue → cancel → recover", async () => {
        await inv.enqueueInvoice(invoiceId, "batch-1");
        const claimed = await inv.claimNextQueuedInvoice();
        expect(claimed).toEqual({ id: invoiceId, userId });
        let row = await inv.getInvoiceById(invoiceId);
        expect(row?.status).toBe("processing");
        expect(row?.retryCount).toBe(1);
        expect(row?.startedAt).toBeInstanceOf(Date);

        expect(await inv.claimNextQueuedInvoice()).toBeNull(); // queue empty

        await inv.requeueInvoiceNoPenalty(invoiceId); // GREATEST → MAX, NOW()
        row = await inv.getInvoiceById(invoiceId);
        expect(row?.status).toBe("queued");
        expect(row?.retryCount).toBe(0);

        const qs = await inv.getQueueStatus(userId); // FIELD(), GROUP BY, MAX()
        expect(qs.counts.queued).toBe(1);
        expect(qs.active[0].id).toBe(invoiceId);
        expect(qs.batches[0]).toMatchObject({ batchId: "batch-1", total: 1 });

        expect(await inv.cancelQueuedInvoice(invoiceId)).toBe(true);
        expect(await inv.cancelQueuedInvoice(invoiceId)).toBe(false);

        await inv.enqueueInvoice(invoiceId);
        await inv.claimNextQueuedInvoice();
        const rec = await inv.recoverOrphanedProcessing(3);
        expect(rec).toEqual({ requeued: 1, failed: 0 });
    });

    it("preserves ORDER BY / LIMIT through the local-only guard", async () => {
        const ids: number[] = [];
        for (const n of ["C", "A", "B"]) {
            ids.push(await inv.createSupplier({ code: `ORD-${n}`, name: `Supplier ${n}` }));
        }
        const names = (await inv.getAllSuppliers()).map(s => s.name).filter(n => n.startsWith("Supplier "));
        expect(names).toEqual(["Supplier A", "Supplier B", "Supplier C"]);
        const page = await inv.getAllErpProducts({ pageSize: 1 }); // LIMIT inside the guarded subquery
        expect(page.rows.length).toBeLessThanOrEqual(1);
    });

    it("keeps updatedAt fresh via trigger and records steps/progress", async () => {
        await inv.setInvoiceProgress(invoiceId, "OCR page 2/5");
        await inv.appendInvoiceStep(invoiceId, { stage: "Engine routing", status: "done", reasoning: "pdfplumber: 12 chars → scanned", at: new Date().toISOString() });
        await inv.setInvoiceEngine(invoiceId, "qwen35_local");
        await inv.updateInvoiceStatus(invoiceId, "review_needed");
        const row = await inv.getInvoiceById(invoiceId);
        expect(row?.progress).toBe("OCR page 2/5");
        expect(row?.engine).toBe("qwen35_local");
        expect(JSON.parse(row!.processingSteps!)[0].reasoning).toContain("scanned");
    });

    it("computes statistics and analytics (DATE_FORMAT / DATE_SUB / aliases)", async () => {
        const stats = await inv.getInvoiceStatistics(userId);
        expect(Number(stats?.total)).toBe(1);
        expect(Number(stats?.reviewNeeded)).toBe(1);
        const daily = await inv.getDailyInvoiceVolume(userId);
        expect(daily[0].date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        const breakdown = await inv.getSupplierBreakdown(userId);
        expect(breakdown[0]).toMatchObject({ supplierId, count: 1, totalItems: 1 });
        const match = await inv.getMatchStatistics(userId);
        expect(Number(match?.pending)).toBe(1);
        expect((await inv.getLineItemCounts(userId))[0].itemCount).toBe(1);
        expect((await inv.getRecentInvoices(userId))[0].supplierName).toBe("Παπαδόπουλος Α.Ε.");
    });

    it("handles notifications and approvals incl. duplicate detection", async () => {
        await inv.createNotification(userId, "review_needed", "Needs review", "Check line 1", invoiceId);
        expect(await inv.getUnreadCount(userId)).toBe(1);
        await inv.markAllNotificationsRead(userId);
        expect(await inv.getUnreadCount(userId)).toBe(0);

        const dup = await inv.createInvoice({ userId, supplierId, invoiceNumber: "ΤΠΥ-2026-001" });
        await inv.createApproval(dup, userId);
        const pending = await inv.getPendingApprovals(userId);
        expect(pending[0].isDuplicate).toBe(true);
        expect(pending[0].duplicateInvoiceId).toBe(invoiceId);
        await inv.decideApproval(pending[0].approvalId, "approved", "ok");
        expect(await inv.getPendingApprovalsCount(userId)).toBe(0);
        const hist = await inv.getApprovalsHistory(userId);
        expect(hist[0].decidedAt).toBeInstanceOf(Date);
        const exp = await inv.getApprovedInvoicesExport(userId);
        expect(exp[0].supplier.name).toBe("Παπαδόπουλος Α.Ε.");
    });

    it("runs the ERP data model paths (raw SQL inserts, extra columns, search)", async () => {
        const r1 = await inv.upsertErpProduct({ erpCode: "317-74245", description: "Βίδα Group Value", category: "Hardware" });
        expect(r1.created).toBe(true);
        const r2 = await inv.upsertErpProduct({ erpCode: "317-74245", price: "1.10" });
        expect(r2).toEqual({ id: r1.id, created: false });
        const page = await inv.getAllErpProducts({ search: "Group Value", activeOnly: true });
        expect(page.total).toBe(1);
        expect(page.rows[0].erpCode).toBe("317-74245");
        expect(await inv.getProductCategories()).toEqual(["Hardware"]);
        const bulk = await inv.bulkImportProducts([{ erpCode: "A1" }, { erpCode: "A2", description: "x'y" }]);
        expect(bulk).toMatchObject({ created: 2, errors: 0 });
        const st = await inv.getErpModelStats();
        expect(Number(st.totalProducts)).toBe(3);
        expect(Number(st.unmapped)).toBe(1);
        expect((await inv.searchProducts("317"))[0].erpCode).toBe("317-74245");
    });

    it("runs mappings, rules, raw-execute reports and configuration", async () => {
        const mapId = await inv.createProductMapping({ supplierId, supplierCode: "99999", erpCode: "A1" });
        await inv.updateMappingUsage(mapId);
        const maps: any = await inv.getAllMappings();
        expect(maps[0]).toMatchObject({ supplierCode: "99999", source: "manual", supplierName: "Παπαδόπουλος Α.Ε." });
        expect(String(maps[0].createdAt)).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/); // raw rows: string on both backends

        const unmapped: any = await inv.getUnmappedItems();
        expect(unmapped[0][0]).toMatchObject({ supplierCode: "74245", occurrences: 1 });
        expect(await inv.getAutoMatchRate()).toBe(0);

        const ruleId = await inv.createTransformationRule({ supplierId, ruleType: "prefix_addition", pattern: "317-" });
        await inv.updateRuleUsage(ruleId, true);
        const rules = await inv.getRulesBySupplierId(supplierId);
        expect(rules[0]).toMatchObject({ usageCount: 1, successCount: 1 });
        expect(Number(await inv.getRulesCount())).toBe(1);

        await inv.upsertConfiguration({ userId, settingsJson: JSON.stringify({ vlmEngine: "qwen35_local" }) });
        await inv.upsertConfiguration({ userId, settingsJson: JSON.stringify({ vlmEngine: "surya" }) });
        await inv.updateConnectionTest(userId, true);
        const cfg = await inv.getUserConfiguration(userId);
        expect(JSON.parse(cfg!.settingsJson!).vlmEngine).toBe("surya");
        expect(cfg?.connectionTested).toBe(1);
        expect(cfg?.lastTestedAt).toBeInstanceOf(Date);
        expect((await inv.getAllSuppliers()).find(x => x.id === supplierId)?.invoiceCount).toBe(2);
    });

    it("recovers from an id collision caused by an external writer", async () => {
        // Simulate another writer taking the next id behind the app's back.
        const max = Number((mock.db.prepare("SELECT MAX(id) AS m FROM oi_notifications").get() as any).m);
        mock.db.prepare("INSERT INTO oi_notifications (id, userId, type, title) VALUES (?, ?, 'x', 'external')").run(max + 1, userId);
        await inv.createNotification(userId, "processing_complete", "after collision");
        const titles = (await inv.getNotifications(userId)).map(n => n.title);
        expect(titles).toContain("after collision");
        expect(titles).toContain("external");
    });

    it("deletes cleanly", async () => {
        await inv.deleteLineItemsByInvoiceId(invoiceId);
        await inv.deleteInvoiceById(invoiceId);
        expect(await inv.getInvoiceById(invoiceId)).toBeUndefined();
    });

    it("never sent a statement that OptimusDB's server-side rewriter could alter", () => {
        for (const s of mock.statements) {
            if (s.trim().toUpperCase().startsWith("SELECT")) {
                expect(sanitizeSQLQuery(s)).toBe(s);
            }
            expect(s).not.toContain("_tuplegetter");
        }
    });
});
