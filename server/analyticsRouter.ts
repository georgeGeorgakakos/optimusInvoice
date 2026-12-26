/** analyticsRouter.ts — API of the page Analytics. The calculations are in shared/analytics.ts. */
import { z } from "zod";
import { addDays, addUp, changeOf, forecast, matrix, monthsTo, nextMonth, once, overview, priceIndex, productKey, spreads, together, unusual, whyChanged, type AInvoice, type DayTotals } from "@shared/analytics";
import { protectedProcedure, router } from "./_core/trpc";
import { loadInvoices } from "./askRouter";
import { saveSetting, setting } from "./booksDb";
import { allProducts } from "./productListDb";
import { getLocations, getSite } from "./sharedInvoices";
import { exactTimes, ownTotals, sharedTotals } from "./workTotals";

const month = z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/).optional(), place = z.string().max(200).optional();
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const HERE = "This location";
interface Settings { limit: number | null; fine: string[] }
const settings = async (user: number): Promise<Settings> => { const s = await setting<Partial<Settings>>(user, "analytics", {}); return { limit: typeof s.limit === "number" ? s.limit : null, fine: Array.isArray(s.fine) ? s.fine : [] }; };

/** The approved invoices of every location, and how fresh the data of each one is. */
async function load(userId: number) {
    const { rows, note } = await loadInvoices(userId), all: AInvoice[] = [], left = { currency: 0, value: 0 }, notes = note ? [note] : [];
    for (const r of rows) if (r.approved) {
        const lines = r.lines.map(l => l.amount), net = r.net ?? (r.total !== null && r.vat !== null ? r.total - r.vat : lines.length && lines.every(a => a !== null) ? lines.reduce((s: number, a) => s + a!, 0) : null);
        if (r.currency !== "EUR") left.currency++; else if (net === null || !r.date) left.value++;
        else all.push({ id: `${r.location ?? ""}:${r.id}`, link: r.link, key: r.key, number: r.number, date: r.date, supplier: r.supplier ?? "Unknown supplier", location: r.location ?? HERE, net: (r.credit ? -1 : 1) * Math.abs(net), lines: r.lines.map(l => ({ erpCode: l.erpCode, code: l.code, description: l.description, unit: l.unit ?? null, quantity: l.quantity, amount: l.amount ?? (l.price !== null && l.quantity !== null ? l.price * l.quantity : null) })) });
    }
    if (left.currency) notes.push(`${left.currency} invoice${left.currency > 1 ? "s" : ""} in another currency not counted.`);
    if (left.value) notes.push(`${left.value} invoice${left.value > 1 ? "s" : ""} without a date or amount not counted.`);
    const site = getSite(); let places: { name: string; self: boolean; connected: boolean; last: string | null }[] = [{ name: site?.name ?? HERE, self: true, connected: true, last: null }];
    if (site) try { const l = await getLocations(); if (l) places = l.locations.map(x => ({ name: x.name, self: x.self, connected: x.connected, last: x.lastApprovedAt })); } catch { /* loadInvoices has the note */ }
    for (const i of all) if (!places.some(p => p.name === i.location)) places.push({ name: i.location, self: false, connected: false, last: null });
    // The order decides the colour of a location, so it never depends on the numbers.
    places.sort((a, b) => a.name.localeCompare(b.name, "el"));
    const months = [...new Set(all.map(i => i.date.slice(0, 7)))].filter(m => m <= today().slice(0, 7)).sort().reverse();
    return { all, rows: once(all), notes, places, locations: places.map(p => p.name), months, now: today().slice(0, 7) };
}
type Base = Awaited<ReturnType<typeof load>>;
const common = (b: Base, m?: string) => ({ notes: b.notes, places: b.places, locations: b.locations, months: b.months, month: m ?? b.months[0] ?? null, unfinished: (m ?? b.months[0]) === b.now });
const at = (rows: AInvoice[], location?: string) => (location ? rows.filter(i => i.location === location) : rows);
const names = async () => new Map((await allProducts()).map(p => [productKey(p.erpCode), p.description || p.erpCode]));
const show = (i: AInvoice) => ({ id: i.id, link: i.link, number: i.number, date: i.date, supplier: i.supplier, location: i.location, net: i.net });

export const analyticsRouter = router({
    overview: protectedProcedure.input(z.object({ month })).query(async ({ input, ctx }) => {
        const b = await load(ctx.user.id), c = common(b, input.month), year = c.month ? b.rows.filter(i => i.date >= `${nextMonth(c.month!, -11)}-01` && i.date.slice(0, 7) <= c.month!) : [];
        return { ...c, data: c.month ? overview(b.rows, c.month, b.locations) : null, saving: spreads(year, new Map()).reduce((n, s) => n + s.saving, 0), first: b.months[b.months.length - 1] ?? null };
    }),
    changes: protectedProcedure.input(z.object({ month, from: month, location: place })).query(async ({ input, ctx }) => {
        const b = await load(ctx.user.id), c = common(b, input.month);
        return { ...c, data: c.month ? whyChanged(at(b.rows, input.location), input.from ?? nextMonth(c.month, -1), c.month) : null };
    }),
    suppliers: protectedProcedure.input(z.object({ month, by: z.enum(["suppliers", "products"]), months: z.number().int().min(1).max(24) })).query(async ({ input, ctx }) => {
        const b = await load(ctx.user.id), c = common(b, input.month); if (!c.month) return { ...c, data: null, before: null };
        const span = (last: string) => b.rows.filter(i => i.date.slice(0, 7) > nextMonth(last, -input.months) && i.date.slice(0, 7) <= last), old = span(nextMonth(c.month, -12));
        return { ...c, data: matrix(span(c.month), b.locations, input.by), before: old.length ? matrix(old, b.locations, "suppliers").top3 : null };
    }),
    prices: protectedProcedure.input(z.object({ days: z.number().int().min(30).max(730) })).query(async ({ input, ctx }) => {
        const b = await load(ctx.user.id), from = addDays(today(), -input.days), rows = b.rows.filter(i => i.date >= from), lines = rows.flatMap(i => i.lines);
        return { ...common(b), data: spreads(rows, await names()), matched: lines.filter(l => l.erpCode).length, lines: lines.length };
    }),
    index: protectedProcedure.input(z.object({ location: place, count: z.number().int().min(6).max(36) })).query(async ({ input, ctx }) => {
        const b = await load(ctx.user.id), c = common(b); if (!c.month) return { ...c, data: null, suppliers: [], goods: [] };
        const list = monthsTo(c.month, input.count), first = b.months[b.months.length - 1], months = list.filter(m => m >= first), rows = at(b.rows, input.location).filter(i => months.includes(i.date.slice(0, 7))), bought = new Map<string, number>();
        for (const i of rows) bought.set(i.supplier, (bought.get(i.supplier) ?? 0) + i.net);
        const one = (list_: AInvoice[]) => { const x = priceIndex(list_, months); return { change: changeOf(x), products: x.products }; };
        const suppliers = [...bought].sort((x, y) => y[1] - x[1]).slice(0, 12).map(([supplier, spend]) => { const own = rows.filter(i => i.supplier === supplier); return { supplier, spend, ...one(own), at: b.locations.map(l => one(own.filter(i => i.location === l)).change) }; }).filter(s => s.products);
        return { ...c, data: priceIndex(rows, months), suppliers };
    }),
    together: protectedProcedure.input(z.object({ days: z.number().int().min(1).max(31) })).query(async ({ input, ctx }) => {
        const b = await load(ctx.user.id), from = addDays(today(), -365);
        return { ...common(b), from, to: today(), data: together(b.rows.filter(i => i.date >= from), await names(), input.days).slice(0, 50) };
    }),
    forecast: protectedProcedure.input(z.object({ location: place })).query(async ({ input, ctx }) => {
        const b = await load(ctx.user.id), rows = at(b.rows, input.location), have = [...new Set(rows.map(i => i.date.slice(0, 7)))].filter(m => m < b.now).sort(), last = have[have.length - 1];
        const months = last ? monthsTo(last, 36).filter(m => m >= have[0]) : [], sums = months.map(m => Math.round(100 * rows.filter(i => i.date.startsWith(m)).reduce((n, i) => n + i.net, 0)) / 100);
        return { ...common(b), data: forecast(months, sums) };
    }),
    unusual: protectedProcedure.input(z.object({ month, location: place })).query(async ({ input, ctx }) => {
        const b = await load(ctx.user.id), c = common(b, input.month), s = await settings(ctx.user.id), of = new Map(b.all.map(i => [i.id, i])); if (!c.month) return { ...c, limit: s.limit, data: null };
        const u = unusual(b.all, c.month, s.limit), here = (ids: string[]) => !input.location || ids.some(id => of.get(id)!.location === input.location), found = u.found.filter(f => here(f.invoices)).map(f => ({ ...f, fine: s.fine.includes(f.id), invoices: f.invoices.map(id => show(of.get(id)!)) }));
        return { ...c, limit: s.limit, data: { points: u.points.filter(p => here([p.id])).map(p => ({ ...p, ...show(of.get(p.id)!) })), found, checked: input.location ? b.all.filter(i => i.location === input.location && i.date.startsWith(c.month!)).length : u.checked } };
    }),
    decide: protectedProcedure.input(z.object({ id: z.string().min(1).max(2000), fine: z.boolean() })).mutation(async ({ input, ctx }) => {
        const s = await settings(ctx.user.id); await saveSetting(ctx.user.id, "analytics", { ...s, fine: [...s.fine.filter(x => x !== input.id), ...(input.fine ? [input.id] : [])].slice(-2000) }); return { success: true };
    }),
    saveLimit: protectedProcedure.input(z.object({ limit: z.number().positive().max(1e9).nullable() })).mutation(async ({ input, ctx }) => { await saveSetting(ctx.user.id, "analytics", { ...(await settings(ctx.user.id)), limit: input.limit }); return { success: true }; }),
    work: protectedProcedure.input(z.object({ month })).query(async ({ input }) => {
        const site = getSite(), own = await ownTotals(), notes: string[] = [], by = new Map<string, DayTotals[]>([[site?.name ?? HERE, [...own.days.values()]]]);
        if (site) try { for (const d of await sharedTotals()) if (d.siteId !== site.id && d.count) by.set(d.siteName, [...(by.get(d.siteName) ?? []), d]); } catch { notes.push("The other locations could not be reached."); }
        const months = [...new Set([...by.values()].flat().map(d => d.day.slice(0, 7)))].sort().reverse(), m = input.month ?? months[0] ?? null, locations = [...by.keys()].sort((a, b) => a.localeCompare(b, "el")), days = (l: string) => by.get(l)!.filter(d => m && d.day.startsWith(m));
        return { notes, months, month: m, locations, data: locations.map(l => ({ location: l, days: days(l).length, ...addUp(days(l)) })), all: addUp(locations.flatMap(days)), check: { location: site?.name ?? HERE, exact: exactTimes([...own.times].filter(([d]) => m && d.startsWith(m)).map(([, t]) => t)) } };
    }),
});
