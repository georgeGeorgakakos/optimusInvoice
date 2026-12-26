/** booksRouter.ts — API of Ledger, Payments and Carbon estimate. */
import { TRPCError } from "@trpc/server";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { accountOf, amounts, balances, compareStatement, ledger, openInvoices, regularSuppliers, vatByMonth, weeks, withheldTax, withoutWithheld, type BookInvoice, type StatementRow } from "@shared/books";
import { carbonSettings, GROUP_IDS, GROUPS, perEuro, type GroupId } from "@shared/carbon";
import { KIND_IDS } from "@shared/kinds";
import { invoices, payments, suppliers } from "../drizzle/schema";
import { protectedProcedure, router } from "./_core/trpc";
import { loadInvoices } from "./askRouter";
import { choose, items, loadBooks, planOf, saveSetting, setting } from "./booksDb";
import { callService, normaliseVat } from "./layoutTemplateRouter";
import { database } from "./productListDb";

const id = z.number().int().positive(), day = z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, "Not a date").refine(d => !Number.isNaN(Date.parse(d)) && new Date(`${d}T00:00:00Z`).toISOString().startsWith(d), "This day does not exist.");
const key = z.string().min(1).max(80), month = z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/);
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const refuse = (message: string): never => { throw new TRPCError({ code: "BAD_REQUEST", message }); };
const short = (i: BookInvoice) => ({ id: i.id, number: i.number, date: i.date, supplier: i.supplier, supplierKey: i.supplierKey, currency: i.currency, credit: i.credit, iban: i.iban, due: i.due });
type Statement = { name: string; savedAt: string; rows: StatementRow[] };

export const booksRouter = router({
    // ── Ledger ──
    ledger: protectedProcedure.input(z.object({ from: day.optional(), to: day.optional(), supplier: key.optional(), account: z.string().max(20).optional() })).query(async ({ input, ctx }) => {
        const books = await loadBooks(ctx.user.id), all = ledger(books.invoices, books.payments, await planOf(ctx.user.id)), inTime = all.entries.filter(e => (!input.from || e.date >= input.from) && (!input.to || e.date <= input.to));
        const shown = inTime.filter(e => (!input.supplier || e.supplierKey === input.supplier) && (!input.account || e.rows.some(r => r.account === input.account)));
        return {
            entries: shown.slice(-1000), hidden: Math.max(0, shown.length - 1000), balances: balances(shown), problems: all.problems, open: shown.reduce((n, e) => n + e.open, 0), total: all.entries.length, waiting: books.invoices.filter(i => !i.approved).length,
            accounts: balances(all.entries).map(b => ({ account: b.account, name: b.name })), suppliers: [...new Map(all.entries.map(e => [e.supplierKey, e.supplier]))].map(([k, name]) => ({ key: k, name })).sort((a, b) => a.name.localeCompare(b.name, "el")),
        };
    }),
    plan: protectedProcedure.query(({ ctx }) => planOf(ctx.user.id)),
    savePlan: protectedProcedure.input(z.record(z.enum(KIND_IDS as [string, ...string[]]), z.object({
        category: z.string().regex(/^category2_\d{1,2}$/, "A category looks like category2_4"), e3: z.string().regex(/^E3_\d{3}(_\d{3})?$/, "An E3 code looks like E3_585_016"), account: z.string().regex(/^\d{2}(\.\d{2}){0,3}$/, "An account looks like 64.08"), noVat: z.boolean(),
    }))).mutation(({ input, ctx }) => saveSetting(ctx.user.id, "plan", input)),

    // ── myDATA categories and carbon groups ──
    items: protectedProcedure.input(z.object({ month: month.optional() })).query(async ({ input, ctx }) => { const books = await loadBooks(ctx.user.id); return { ...(await items(ctx.user.id, books, input.month)), months: [...new Set(books.invoices.flatMap(i => (i.date ? [i.date.slice(0, 7)] : [])))].sort().reverse() }; }),
    choose: protectedProcedure.input(z.object({
        items: z.array(z.object({ supplierKey: key, itemKey: z.string().min(1).max(255), text: z.string().max(5000) })).min(1).max(500),
        expense: z.enum(KIND_IDS as [string, ...string[]]).nullable().optional(), carbon: z.enum(["none", ...GROUP_IDS] as [string, ...string[]]).nullable().optional(),
    })).mutation(({ input, ctx }) => choose(ctx.user.id, input.items, { ...(input.expense !== undefined ? { expense: input.expense as any } : {}), ...(input.carbon !== undefined ? { carbon: input.carbon as any } : {}) })),
    carbon: protectedProcedure.input(z.object({ month: month.optional() })).query(async ({ input, ctx }) => {
        const books = await loadBooks(ctx.user.id), s = carbonSettings(await setting(ctx.user.id, "carbon", {})), months = [...new Set(books.invoices.flatMap(i => (i.approved && i.date ? [i.date.slice(0, 7)] : [])))].sort().reverse(), chosen = input.month ?? months[0];
        const approved = { ...books, invoices: books.invoices.filter(i => i.approved && i.currency === "EUR") }, got = await items(ctx.user.id, approved, chosen), kg = (g: GroupId | "none" | null, cents: number) => { const f = g && g !== "none" ? perEuro(g, s) : null; return f === null ? null : (f * cents) / 100; };
        const rows = got.items.map(x => ({ ...x, kg: kg(x.group, x.net) })), groups = new Map<GroupId, { kg: number; net: number }>();
        for (const r of rows) if (r.kg !== null) { const g = groups.get(r.group as GroupId) ?? { kg: 0, net: 0 }; g.kg += r.kg; g.net += r.net; groups.set(r.group as GroupId, g); }
        const net = rows.reduce((n, r) => n + r.net, 0), counted = rows.filter(r => r.kg !== null).reduce((n, r) => n + r.net, 0);
        return { month: chosen ?? null, months, ready: got.ready, rows: rows.sort((a, b) => (b.kg ?? -1) - (a.kg ?? -1)), groups: [...groups].map(([id_, g]) => ({ id: id_, name: GROUPS[id_].name, ...g })).sort((a, b) => b.kg - a.kg), total: rows.reduce((n, r) => n + (r.kg ?? 0), 0), net, counted, settings: s };
    }),
    saveCarbon: protectedProcedure.input(z.object({ usdPerEur: z.number().min(0.3).max(3), own: z.partialRecord(z.enum(GROUP_IDS as [string, ...string[]]), z.number().min(0).max(100)) })).mutation(({ input, ctx }) => saveSetting(ctx.user.id, "carbon", input)),

    // ── Payments ──
    payments: protectedProcedure.query(async ({ ctx }) => {
        const books = await loadBooks(ctx.user.id), now = today(), open = openInvoices(books.invoices, books.payments, now), of = new Map(books.invoices.map(i => [i.id, i]));
        return {
            today: now, open: open.map(o => ({ ...short(o.invoice), payable: o.payable, paid: o.paid, left: o.left, late: o.late })), ...weeks(open, now), unread: books.unread,
            done: books.payments.filter(p => of.has(p.invoiceId)).sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id).slice(0, 100).map(p => ({ ...p, number: of.get(p.invoiceId)!.number, supplier: of.get(p.invoiceId)!.supplier, credit: of.get(p.invoiceId)!.credit, currency: of.get(p.invoiceId)!.currency })),
            waiting: books.invoices.filter(i => !i.approved).length,
        };
    }),
    pay: protectedProcedure.input(z.object({ invoices: z.array(id).min(1).max(500), paidOn: day, cents: z.number().int().positive().optional(), how: z.enum(["bank", "cash"]) })).mutation(async ({ input, ctx }) => {
        if (input.paidOn > today()) refuse("This day is in the future. Enter a payment after it was made.");
        const books = await loadBooks(ctx.user.id), open = new Map(openInvoices(books.invoices, books.payments, today()).map(o => [o.invoice.id, Math.abs(o.left)])), list = [...new Set(input.invoices)], db = await database();
        if (input.cents && list.length > 1) refuse("An amount can be entered for one invoice at a time.");
        for (const i of list) {
            if (!open.has(i)) refuse("This invoice is not open: it is paid already, or not approved yet. Load the page again.");
            if (input.cents && input.cents > open.get(i)!) refuse(`Only ${(open.get(i)! / 100).toFixed(2).replace(".", ",")} are left to pay.`);
        }
        await db.insert(payments).values(list.map(i => ({ userId: ctx.user.id, invoiceId: i, paidOn: input.paidOn, cents: input.cents ?? open.get(i)!, how: input.how })));
        return { saved: list.length };
    }),
    undoPayment: protectedProcedure.input(z.object({ id })).mutation(async ({ input, ctx }) => { await (await database()).delete(payments).where(and(eq(payments.id, input.id), eq(payments.userId, ctx.user.id))); }),
    setDue: protectedProcedure.input(z.object({ invoiceId: id, date: day.nullable() })).mutation(async ({ input, ctx }) => { await (await database()).update(invoices).set({ dueDate: input.date }).where(and(eq(invoices.id, input.invoiceId), eq(invoices.userId, ctx.user.id))); }),

    // ── Suppliers ──
    supplierList: protectedProcedure.query(async ({ ctx }) => {
        const books = await loadBooks(ctx.user.id), open = openInvoices(books.invoices, books.payments, today()), by = new Map<string, { key: string; name: string; vat: string | null; invoices: number; balance: number; last: string | null }>();
        for (const i of books.invoices) { const s = by.get(i.supplierKey) ?? { key: i.supplierKey, name: i.supplier, vat: i.vatNumber, invoices: 0, balance: 0, last: null }; s.invoices++; if (i.date && (!s.last || i.date > s.last)) s.last = i.date; by.set(i.supplierKey, s); }
        for (const o of open) if (o.invoice.currency === "EUR") by.get(o.invoice.supplierKey)!.balance += o.left;
        return [...by.values()].sort((a, b) => b.balance - a.balance || a.name.localeCompare(b.name, "el"));
    }),
    supplier: protectedProcedure.input(z.object({ key })).query(async ({ input, ctx }) => {
        const books = await loadBooks(ctx.user.id), own = books.invoices.filter(i => i.supplierKey === input.key);
        if (!own.length) refuse("There is no invoice of this supplier.");
        const rows = accountOf(input.key, books.invoices, books.payments), statement = await setting<Statement | null>(ctx.user.id, `statement:${input.key}`, null), db = await database();
        const [sup] = own[0].vatNumber ? (await db.select().from(suppliers)).filter(s => normaliseVat(s.taxId) === own[0].vatNumber) : [];
        return {
            key: input.key, name: own[0].supplier, vat: own[0].vatNumber, days: sup?.paymentDays ?? null, canSetDays: !!sup, rows, balance: rows.length ? rows[rows.length - 1].balance : 0, left: own.filter(i => i.currency !== "EUR" || !i.date || typeof amounts(i) === "string").length,
            statement: statement && { name: statement.name, savedAt: statement.savedAt, compared: compareStatement(statement.rows, rows, books.invoices) },
        };
    }),
    setDays: protectedProcedure.input(z.object({ key, days: z.number().int().min(0).max(365).nullable() })).mutation(async ({ input }) => {
        const db = await database(), ids = (await db.select().from(suppliers)).filter(s => normaliseVat(s.taxId) === input.key).map(s => s.id);
        if (!ids.length) refuse("This supplier has no VAT number, so days can't be saved for it.");
        await db.update(suppliers).set({ paymentDays: input.days }).where(inArray(suppliers.id, ids));
    }),
    readStatement: protectedProcedure.input(z.object({ pdf: z.string().max(30_000_000) })).mutation(async ({ input }) => {
        const got = await callService<{ rows: { date: string | null; document: string; debit: number; credit: number; balance: number | null }[]; vats: string[] }>("statement", { pdf_b64: input.pdf }, 60000), c = (n: number) => Math.round(n * 100);
        return { vats: got.vats.map(normaliseVat), rows: got.rows.map(r => ({ date: r.date, document: r.document, debit: c(r.debit), credit: c(r.credit), balance: r.balance === null ? null : c(r.balance) })) };
    }),
    saveStatement: protectedProcedure.input(z.object({
        key, name: z.string().max(200), rows: z.array(z.object({ date: day.nullable(), document: z.string().max(400), debit: z.number().int(), credit: z.number().int(), balance: z.number().int().nullable() })).min(1).max(3000),
    })).mutation(({ input, ctx }) => saveSetting(ctx.user.id, `statement:${input.key}`, { name: input.name, savedAt: new Date().toISOString(), rows: input.rows } satisfies Statement)),
    removeStatement: protectedProcedure.input(z.object({ key })).mutation(({ input, ctx }) => saveSetting(ctx.user.id, `statement:${input.key}`, null)),

    // ── Tax ──
    tax: protectedProcedure.query(async ({ ctx }) => {
        const books = await loadBooks(ctx.user.id), { entries, problems } = ledger(books.invoices, books.payments, await planOf(ctx.user.id));
        return { today: today(), withheld: withheldTax(books.invoices, books.payments), vat: vatByMonth(entries), check: withoutWithheld(books.invoices).map(short), declared: await setting<string[]>(ctx.user.id, "declared", []), problems: problems.length };
    }),
    setDeclared: protectedProcedure.input(z.object({ by: day, done: z.boolean() })).mutation(async ({ input, ctx }) => {
        const have = new Set(await setting<string[]>(ctx.user.id, "declared", []));
        if (input.done) have.add(input.by); else have.delete(input.by);
        await saveSetting(ctx.user.id, "declared", [...have].sort());
    }),

    // ── Invoices that did not arrive ──
    missing: protectedProcedure.query(async ({ ctx }) => {
        const books = await loadBooks(ctx.user.id), now = today(), off = new Set(await setting<string[]>(ctx.user.id, "notExpected", [])), seen = new Set<string>();
        const own = books.invoices.filter(i => !i.credit && !seen.has(`${i.supplierKey}|${i.number}|${i.date}`) && !!seen.add(`${i.supplierKey}|${i.number}|${i.date}`));
        const list = regularSuppliers(own, now), elsewhere = new Map<string, string>();
        // The invoice may be at another location.
        if (list.some(r => r.missing.length)) { const names = new Map(list.map(r => [r.supplier, r.supplierKey])); for (const r of (await loadInvoices(ctx.user.id)).rows) if (!r.link && r.date && r.supplier && names.has(r.supplier)) elsewhere.set(`${names.get(r.supplier)}|${r.date.slice(0, 7)}`, r.location ?? ""); }
        return { today: now, suppliers: list.map(r => ({ ...r, ended: r.ended && !off.has(`${r.supplierKey}|ended`), missing: r.missing.map(m => ({ month: m, off: off.has(`${r.supplierKey}|${m}`), at: elsewhere.get(`${r.supplierKey}|${m}`) ?? null })) })) };
    }),
    notExpected: protectedProcedure.input(z.object({ key, month: z.union([month, z.literal("ended")]), off: z.boolean() })).mutation(async ({ input, ctx }) => {
        const have = new Set(await setting<string[]>(ctx.user.id, "notExpected", [])), k = `${input.key}|${input.month}`;
        if (input.off) have.add(k); else have.delete(k);
        await saveSetting(ctx.user.id, "notExpected", [...have]);
    }),
});
