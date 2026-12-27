/**
 * workTotals.ts — how the work runs at each location, as totals for each day
 *
 * A location shares one small document for each day: how many invoices were approved, how they were read,
 * and two sketches of the times. No clerk, no supplier, no single invoice. A document is always written in
 * full and only by its own location, so it doesn't matter how often or in which order it arrives.
 */
import { isNotNull } from "drizzle-orm";
import { exactQuantile, QUANTILES, sketch, WAYS, type DayTotals, type Way } from "@shared/analytics";
import { invoices } from "../drizzle/schema";
import { getDb } from "./db";
import { getAll, put, type Site } from "./sharedInvoices";

const STORE = "oi_work_totals", KEEP_DAYS = 400, EVERY_MS = 10 * 60000;
const WAY: Record<string, Way> = { e_invoice: "rules", supplier_template: "rules", auto_layout: "rules", scan_template: "rules", scan_layout: "rules", text: "text", vision: "vision", ocr: "vision" };
interface Times { reading: number[]; approving: number[] }
export interface TotalsDoc extends DayTotals { _id: string; siteId: string; siteName: string }
const dayOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** The totals of this location, and the values behind them, which stay here. */
export async function ownTotals(): Promise<{ days: Map<string, DayTotals>; times: Map<string, Times> }> {
    const db = await getDb(), days = new Map<string, DayTotals>(), times = new Map<string, Times>(), first = Date.now() - KEEP_DAYS * 86400000;
    if (!db) return { days, times };
    const rows = await db.select({ data: invoices.extractedData, createdAt: invoices.createdAt, startedAt: invoices.startedAt, processedAt: invoices.processedAt, approvedAt: invoices.approvedAt }).from(invoices).where(isNotNull(invoices.approvedAt));
    const ways = new Map<string, Record<Way, number>>(), counts = new Map<string, number>();
    for (const r of rows) {
        const approved = new Date(r.approvedAt!), day = dayOf(approved);
        if (Number.isNaN(approved.getTime()) || approved.getTime() < first) continue;
        let d: any = {}; try { d = JSON.parse(r.data || "{}"); } catch { /* only the times */ }
        const t = times.get(day) ?? { reading: [], approving: [] }, w = ways.get(day) ?? { rules: 0, text: 0, vision: 0 }, way = WAY[d._reliability?.reader];
        const engine = Number(d._timing?.engineSeconds), whole = r.startedAt && r.processedAt ? (new Date(r.processedAt).getTime() - new Date(r.startedAt).getTime()) / 1000 : NaN, read = engine > 0 ? engine : whole;
        if (way) w[way]++;
        if (read > 0) t.reading.push(read);
        const hours = (approved.getTime() - new Date(r.createdAt).getTime()) / 3600000; if (hours >= 0) t.approving.push(hours);
        times.set(day, t); ways.set(day, w); counts.set(day, (counts.get(day) ?? 0) + 1);
    }
    for (const [day, t] of times) days.set(day, { day, count: counts.get(day)!, ways: ways.get(day)!, reading: sketch(t.reading), approving: sketch(t.approving) });
    return { days, times };
}
export const exactTimes = (times: Times[]) => ({ reading: QUANTILES.map(q => exactQuantile(times.flatMap(t => t.reading), q)), approving: QUANTILES.map(q => exactQuantile(times.flatMap(t => t.approving), q)) });

const whole = (n: unknown) => Number.isInteger(n) && (n as number) >= 0;
const isSketch = (s: any) => !!s && typeof s === "object" && Object.entries(s).every(([b, n]) => /^-?\d{1,5}$/.test(b) && whole(n));
/** Documents come from other computers, so anything that doesn't look like totals is skipped. */
const isTotals = (d: any): d is TotalsDoc => !!d && typeof d._id === "string" && typeof d.siteId === "string" && typeof d.siteName === "string" && /^20\d{2}-\d{2}-\d{2}$/.test(d.day) && d._id === `${d.siteId}:${d.day}` && whole(d.count) && !!d.ways && (Object.keys(WAYS) as Way[]).every(w => whole(d.ways[w])) && isSketch(d.reading) && isSketch(d.approving);
export async function sharedTotals(): Promise<TotalsDoc[]> { return (await getAll(STORE)).filter(isTotals); }

const content = (t: DayTotals & { siteName: string }) => JSON.stringify([t.siteName, t.count, Object.keys(WAYS).map(w => t.ways[w as Way]), Object.entries(t.reading).sort(), Object.entries(t.approving).sort()]);
let sent: Map<string, string> | null = null, last = 0;
/** Sends the days that changed. An empty day replaces one whose invoices were deleted. */
export async function sendWorkTotals(site: Site, now: boolean): Promise<number> {
    if (!now && Date.now() - last < EVERY_MS) return 0;
    last = Date.now();
    const { days } = await ownTotals(), known = sent ?? new Map((await getAll(STORE, { siteId: site.id })).filter(isTotals).filter(d => d.siteId === site.id).map(d => [d.day, content(d)]));
    let n = 0;
    for (const day of new Set([...days.keys(), ...known.keys()])) {
        const t = { ...(days.get(day) ?? { day, count: 0, ways: { rules: 0, text: 0, vision: 0 }, reading: {}, approving: {} }), siteName: site.name }, c = content(t);
        if (known.get(day) === c || (!days.has(day) && Date.parse(day) < Date.now() - (KEEP_DAYS - 1) * 86400000)) continue;
        await put(STORE, { _id: `${site.id}:${day}`, siteId: site.id, ...t }); known.set(day, c); n++;
    }
    sent = known;
    return n;
}
/** For another node, and for tests. */
export const resetWorkTotals = () => { sent = null; last = 0; };
