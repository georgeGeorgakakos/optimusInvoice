/**
 * totals-experiment.ts — how exact are shared daily totals, and how much less data is sent?
 *
 *   npx tsx scripts/totals-experiment.ts
 *
 * Simulated data with a fixed sequence, so everyone gets the same table. The times are log-normal, as times
 * of work often are. Compared: one short record for each invoice, and the daily totals of server/workTotals.ts.
 */
import { addUp, ALPHA, exactQuantile, QUANTILES, sketch, type DayTotals } from "../shared/analytics";

let seed = 20261226;
const r = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return (seed + 0.5) / 4294967296; };
const normal = () => Math.sqrt(-2 * Math.log(r())) * Math.cos(2 * Math.PI * r());
const DAYS = 22, bytes = (x: unknown) => Buffer.byteLength(JSON.stringify(x));

console.log(`Promised error: ${100 * ALPHA}%. ${DAYS} working days.\n`);
console.log("| Locations | Invoices a day, each | Invoices | Records | Totals | Smaller | Largest error |\n|---:|---:|---:|---:|---:|---:|---:|");
for (const [locations, perDay] of [[3, 5], [3, 20], [3, 100], [20, 20], [20, 500]]) {
    const reading: number[] = [], approving: number[] = [], days: DayTotals[] = []; let records = 0, totals = 0;
    for (let l = 0; l < locations; l++) for (let d = 0; d < DAYS; d++) {
        const day = `2026-11-${String(d + 1).padStart(2, "0")}`, a: number[] = [], b: number[] = [], ways = { rules: 0, text: 0, vision: 0 };
        for (let i = 0; i < perDay; i++) {
            const u = r(), way = u < 0.7 ? "rules" : u < 0.85 ? "text" : "vision", s = Math.exp({ rules: 1, text: 4.8, vision: 6 }[way] + 0.5 * normal()), h = Math.exp(2.5 + l / locations + normal());
            ways[way]++; a.push(s); b.push(h); records += bytes({ _id: `site${l}:${i}`, day, way, s: Math.round(s * 10) / 10, h: Math.round(h * 10) / 10 });
        }
        const t = { day, count: perDay, ways, reading: sketch(a), approving: sketch(b) }; days.push(t); reading.push(...a); approving.push(...b);
        totals += bytes({ _id: `site${l}:${day}`, siteId: `site${l}`, siteName: `Site ${l}`, ...t });
    }
    const sum = addUp(days), error = Math.max(...QUANTILES.flatMap((q, k) => [[sum.reading[k]!, exactQuantile(reading, q)!], [sum.approving[k]!, exactQuantile(approving, q)!]]).map(([x, e]) => Math.abs(x - e) / e)), n = locations * DAYS * perDay;
    console.log(`| ${locations} | ${perDay} | ${n} | ${(records / 1024).toFixed(0)} KB | ${(totals / 1024).toFixed(0)} KB | ${(records / totals).toFixed(1)}× | ${(100 * error).toFixed(2)}% |`);
}
