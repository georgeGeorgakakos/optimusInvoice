/**
 * productRouters.ts — API of ERP Products, product matching, Knowledge Base and
 * Learned Rules. The work is done in productListDb.ts and matchingDb.ts.
 */
import { TRPCError } from "@trpc/server";
import { desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { invoiceLineItems, productMappings, suppliers, transformationRules } from "../drizzle/schema";
import { protectedProcedure, router } from "./_core/trpc";
import {
    chooseProduct, listRules, matchSettings, meaningForWaiting, measureMatching, rematchWaiting, resolveSupplier, saveMapping, suggestForLine, tryRule, waitingGroups,
} from "./matchingDb";
import {
    addDefaultList, addProduct, allProducts, bulkUpdate, database, deleteProducts, getCategories, listProducts,
    planImport, removeDefaultList, searchProducts, updateProduct, writeImport,
} from "./productListDb";
import { normCode, RULE_TYPES } from "./productMatching";
import { similarLines } from "./productMeaning";
import { meaning } from "./searchIndex";
import { pricesBySupplier } from "./priceCompare";

const id = z.number().int().positive();
const ids = z.array(id).min(1).max(100_000);
const text = z.string().max(5000);
const fields = {
    description: text.optional(), category: z.string().max(128).optional(), unit: z.string().max(32).optional(),
    vatRate: z.string().max(16).optional(), price: z.string().max(32).optional(), active: z.number().int().min(0).max(1).optional(),
};

/** Plain errors of the data layer are messages for the clerk. */
async function say<T>(work: () => Promise<T>): Promise<T> {
    try {
        return await work();
    } catch (e: any) {
        throw e instanceof TRPCError ? e : new TRPCError({ code: "BAD_REQUEST", message: e?.message ?? String(e) });
    }
}

async function mustBeInList(erpCode: string): Promise<string> {
    const p = (await allProducts()).find(x => normCode(x.erpCode) === normCode(erpCode));
    if (!p) throw new Error(`${erpCode.trim() || "This code"} is not in your product list. Add it there first.`);
    return p.erpCode;
}

/** Suggestions for an invoice line, and the clerk's choice. */
export const productsRouter = router({
    search: protectedProcedure.input(z.object({ query: z.string().max(200) })).query(({ input }) => searchProducts(input.query)),
    match: protectedProcedure.input(z.object({ lineItemId: id }))
        .query(({ input, ctx }) => say(() => suggestForLine(input.lineItemId, ctx.user.id))),
    confirmMatch: protectedProcedure
        .input(z.object({ lineItemId: id, erpCode: z.string().trim().min(1).max(128), addToList: z.boolean().default(false) }))
        .mutation(({ input, ctx }) => say(() => chooseProduct({ ...input, userId: ctx.user.id }))),
});

const rawRow = z.object({
    row: z.number().int(), erpCode: text.optional(), description: text.optional(), category: text.optional(),
    unit: text.optional(), vatRate: text.optional(), price: text.optional(), active: text.optional(),
});
const importInput = z.object({ rows: z.array(rawRow).min(1).max(50_000), replace: z.boolean().default(false) });

export const erpModelRouter = router({
    list: protectedProcedure
        .input(z.object({
            search: z.string().max(200).optional(), category: z.string().max(128).optional(),
            status: z.enum(["active", "inactive"]).optional(),
            sort: z.enum(["erpCode", "description", "category", "updatedAt"]).optional(), desc: z.boolean().optional(),
            page: z.number().int().min(1).optional(), pageSize: z.number().int().min(1).max(500).optional(),
        }))
        .query(({ input }) => listProducts(input)),
    all: protectedProcedure.query(() => allProducts()),
    categories: protectedProcedure.query(() => getCategories()),

    stats: protectedProcedure.query(async () => {
        const db = await database();
        const [list, pairs, lines] = await Promise.all([
            allProducts(),
            db.select({ erpCode: productMappings.erpCode, n: sql<number>`COUNT(*)` }).from(productMappings).groupBy(productMappings.erpCode),
            db.select({ s: invoiceLineItems.matchStatus, n: sql<number>`COUNT(*)` }).from(invoiceLineItems)
                .where(sql`${invoiceLineItems.createdAt} >= DATE_SUB(NOW(), INTERVAL 30 DAY)`).groupBy(invoiceLineItems.matchStatus),
        ]);
        const n = (s: string) => Number(lines.find(l => l.s === s)?.n ?? 0);
        const all = lines.reduce((t, l) => t + Number(l.n), 0);
        return {
            products: list.length, active: list.filter(p => p.active !== 0).length,
            samples: list.filter(p => p.source === "default").length,
            supplierCodes: pairs.reduce((t, p) => t + Number(p.n), 0),
            perProduct: Object.fromEntries(pairs.map(p => [p.erpCode, Number(p.n)])) as Record<string, number>,
            lines: all, automatic: all ? Math.round((100 * n("matched")) / all) : null,
        };
    }),

    add: protectedProcedure.input(z.object({ erpCode: z.string().max(128), ...fields }))
        .mutation(({ input }) => say(async () => ({ id: await addProduct(input) }))),
    update: protectedProcedure.input(z.object({ id, erpCode: z.string().max(128).optional(), ...fields }))
        .mutation(({ input: { id: productId, ...change } }) => say(() => updateProduct(productId, change))),
    bulkUpdate: protectedProcedure.input(z.object({ ids, active: fields.active, category: fields.category }))
        .mutation(({ input: { ids: list, ...change } }) => say(() => bulkUpdate(list, change))),
    remove: protectedProcedure.input(z.object({ ids })).mutation(({ input }) => say(() => deleteProducts(input.ids))),

    /** What an import would do. Nothing is written. */
    planImport: protectedProcedure.input(importInput).mutation(({ input }) => say(async () => {
        const plan = await planImport(input.rows, input.replace);
        const count = (s: string) => plan.list.filter(x => x.status === s).length;
        return {
            created: count("new"), changed: count("changed"), same: count("same"), removed: plan.removed.length,
            removedCodes: plan.removed.slice(0, 20).map(p => p.erpCode),
            problems: plan.problems.slice(0, 100), problemCount: plan.problems.length,
            sample: [...plan.list].sort((a, b) => Number(a.status === "same") - Number(b.status === "same")).slice(0, 50),
        };
    })),
    import: protectedProcedure.input(importInput).mutation(({ input }) => say(async () => {
        const plan = await planImport(input.rows, input.replace);
        if (!plan.list.length) throw new Error("The file has no usable rows. Nothing was changed.");
        await writeImport(plan, "import");
        const count = (s: string) => plan.list.filter(x => x.status === s).length;
        return { created: count("new"), changed: count("changed"), removed: plan.removed.length, skipped: plan.problems.length };
    })),
    addDefault: protectedProcedure.mutation(() => say(async () => ({ added: await addDefaultList() }))),
    removeDefault: protectedProcedure.mutation(() => say(async () => ({ removed: await removeDefaultList() }))),

    waiting: protectedProcedure.query(({ ctx }) => waitingGroups(ctx.user.id)),
    /** Is the comparison by meaning ready, and if not, why. */
    meaning: protectedProcedure.query(() => meaning()),
    waitingByMeaning: protectedProcedure.input(z.object({ lineIds: z.array(id).max(40) })).query(({ input, ctx }) => say(() => meaningForWaiting(ctx.user.id, input.lineIds))),
    measure: protectedProcedure.mutation(({ ctx }) => say(() => measureMatching(ctx.user.id))),
    /** What each supplier asks for the same product, over all locations. */
    prices: protectedProcedure.query(({ ctx }) => say(() => pricesBySupplier(ctx.user.id))),
    similarLines: protectedProcedure.input(z.object({ erpCode: z.string().max(128) })).query(({ input }) => say(async () => similarLines(input.erpCode, await allProducts()))),
    matchWaiting: protectedProcedure.mutation(({ ctx }) => say(() => rematchWaiting(ctx.user.id))),
    settings: protectedProcedure.query(({ ctx }) => matchSettings(ctx.user.id)),
});

export const knowledgeBaseRouter = router({
    mappings: protectedProcedure.query(async () => {
        const db = await database();
        const [rows, sup, list] = await Promise.all([
            db.select().from(productMappings).orderBy(desc(productMappings.updatedAt)), db.select().from(suppliers), allProducts(),
        ]);
        const s = new Map(sup.map(x => [x.id, x])), p = new Map(list.map(x => [normCode(x.erpCode), x]));
        return rows.map(m => {
            const product = p.get(normCode(m.erpCode));
            return {
                ...m, supplierName: s.get(m.supplierId)?.name ?? "", supplierVat: s.get(m.supplierId)?.taxId ?? "",
                productName: product?.description ?? "", usable: !!product && product.active !== 0,
            };
        });
    }),
    addMapping: protectedProcedure
        .input(z.object({ supplierId: id, supplierCode: z.string().max(128), description: text.default(""), erpCode: z.string().max(128) }))
        .mutation(({ input }) => say(async () => saveMapping({ ...input, erpCode: await mustBeInList(input.erpCode) }))),
    updateMapping: protectedProcedure
        .input(z.object({ id, erpCode: z.string().max(128), description: text.optional() }))
        .mutation(({ input }) => say(async () => {
            const db = await database();
            await db.update(productMappings)
                .set({ erpCode: await mustBeInList(input.erpCode), description: input.description, source: "manual" })
                .where(eq(productMappings.id, input.id));
        })),
    deleteMapping: protectedProcedure.input(z.object({ id })).mutation(({ input }) => say(async () => {
        await (await database()).delete(productMappings).where(eq(productMappings.id, input.id));
    })),
    importMappings: protectedProcedure
        .input(z.object({
            rows: z.array(z.object({
                row: z.number().int(), supplierCode: text.optional(), erpCode: text.optional(), description: text.optional(),
                supplierName: text.optional(), supplierVat: text.optional(),
            })).min(1).max(20_000),
        }))
        .mutation(({ input }) => say(async () => {
            const list = new Map((await allProducts()).map(p => [normCode(p.erpCode), p.erpCode]));
            const cache = new Map<string, number | null>();
            const problems: { row: number; reason: string }[] = [];
            let saved = 0;
            for (const r of input.rows) {
                const erp = list.get(normCode(r.erpCode));
                if (!erp) { problems.push({ row: r.row, reason: `${r.erpCode?.trim() || "Empty ERP code"} is not in your product list` }); continue; }
                if (!r.supplierCode?.trim() && !r.description?.trim()) { problems.push({ row: r.row, reason: "No supplier code and no description" }); continue; }
                const k = `${r.supplierVat ?? ""}|${r.supplierName ?? ""}`;
                if (!cache.has(k)) cache.set(k, await resolveSupplier({ vat: r.supplierVat, name: r.supplierName }));
                const supplierId = cache.get(k);
                if (!supplierId) { problems.push({ row: r.row, reason: "No supplier name or ΑΦΜ" }); continue; }
                await saveMapping({ supplierId, supplierCode: r.supplierCode, description: r.description, erpCode: erp, source: "import" });
                saved++;
            }
            return { saved, problems: problems.slice(0, 100), problemCount: problems.length };
        })),
    suppliers: protectedProcedure.query(async () => (await import("./invoiceDb")).getAllSuppliers()),
    stats: protectedProcedure.query(async () => {
        const db = await database();
        const count = async (t: any) => Number((await db.select({ n: sql<number>`COUNT(*)` }).from(t))[0]?.n ?? 0);
        const [mappings, sup, rules] = await Promise.all([count(productMappings), count(suppliers), listRules()]);
        return { mappings, suppliers: sup, rules: rules.length };
    }),
});

const ruleShape = { ruleType: z.enum(RULE_TYPES), pattern: z.string().trim().min(1).max(256) };

export const rulesRouter = router({
    list: protectedProcedure.query(() => listRules()),
    tryOut: protectedProcedure.input(z.object({ ...ruleShape, code: z.string().max(128) }))
        .query(({ input }) => tryRule(input, input.code)),
    add: protectedProcedure.input(z.object({ supplierId: id, ...ruleShape })).mutation(({ input }) => say(async () => {
        const db = await database();
        const same = (await db.select().from(transformationRules).where(eq(transformationRules.supplierId, input.supplierId)))
            .find(r => r.ruleType === input.ruleType && r.pattern === input.pattern);
        const values = { status: "active", source: "manual", confidence: "95" };
        if (same) await db.update(transformationRules).set(values).where(eq(transformationRules.id, same.id));
        else await db.insert(transformationRules).values({ ...input, ...values, examples: "[]" });
    })),
    /** "deleted" is kept, so that the same rule is not learned again. */
    setStatus: protectedProcedure.input(z.object({ id, status: z.enum(["active", "off", "deleted"]) }))
        .mutation(({ input }) => say(async () => {
            await (await database()).update(transformationRules).set({ status: input.status }).where(eq(transformationRules.id, input.id));
        })),
});
