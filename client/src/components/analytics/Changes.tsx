import { CARD, Empty, monthName, NUM, TD, TH, Waiting } from "@/components/books/parts";
import { trpc } from "@/lib/trpc";
import { useState } from "react";
import { Link } from "wouter";
import { Bar, euro, Excel, Figure, How, LESS, MORE, MonthPick, number, Pick, PlacePick, signed } from "./shared";

const PARTS = [["prices", "Prices"], ["quantities", "Quantities"], ["added", "New products"], ["stopped", "Not bought again"], ["other", "Other costs"]] as const;
export default function Changes() {
    const [f, setF] = useState<{ month?: string; from?: string; location: string }>({ location: "" }), q = trpc.analytics.changes.useQuery({ ...f, location: f.location || undefined }, { placeholderData: p => p }), d = q.data;
    if (!d) return <Waiting of={q} />;
    if (!d.data) return <Empty title="No approved invoice yet">Two months with approved invoices are needed.</Empty>;
    const c = d.data, total = c.after - c.before;
    const text = (x: (typeof c.causes)[number]) => x.kind === "prices" ? `price from ${euro(x.from!, 2)} to ${euro(x.to!, 2)}` : x.kind === "quantities" ? `quantity from ${number(x.from!)} to ${number(x.to!)}` : x.kind === "added" ? `not bought in ${monthName(c.from)}` : `not bought in ${monthName(c.to)}`;
    return (
        <div className="space-y-5" data-testid="changes">
            <Bar d={d} action={<Excel name={`changes-${c.from}-${c.to}`} heads={["Location", ...PARTS.map(p => p[1]), "Together"]} rows={c.locations.map(l => [l.location, ...PARTS.map(([k]) => l[k]), l.total])} />}>
                <MonthPick d={d} set={month => setF(s => ({ ...s, month, from: undefined }))} /><Pick text="Compared with" value={c.from} onChange={from => setF(s => ({ ...s, from }))} options={[...new Set([c.from, ...d.months.filter(m => m < c.to)])].map(m => [m, monthName(m)] as const)} /><PlacePick d={d} value={f.location} set={location => setF(s => ({ ...s, location }))} /></Bar>
            <section className={`${CARD} space-y-5`}><Figure value={total === 0 ? "No change" : `${euro(Math.abs(total))} ${total > 0 ? "more" : "less"}`}>{euro(c.after)} in {monthName(c.to)}, {euro(c.before)} in {monthName(c.from)}</Figure><Steps c={c} /></section>
            <div className="space-y-5">
                <section className="rounded-xl border bg-white"><h2 className="px-5 pt-4 font-semibold">By location</h2><div className="overflow-x-auto"><table className="w-full min-w-[34rem]"><thead className="border-b"><tr><th scope="col" className={TH}>Location</th>{PARTS.map(([k, t]) => <th key={k} scope="col" className={`${TH} ${NUM}`}>{t}</th>)}<th scope="col" className={`${TH} ${NUM}`}>Together</th></tr></thead><tbody className="divide-y">{c.locations.map(l => <tr key={l.location}><th scope="row" className={`${TD} text-left font-medium`}>{l.location}</th>{PARTS.map(([k]) => <td key={k} className={`${TD} ${NUM}`}>{l[k] ? signed(l[k]) : "–"}</td>)}<td className={`${TD} ${NUM} font-semibold`}>{signed(l.total)}</td></tr>)}</tbody></table></div></section>
                <section className={`${CARD} space-y-3`}><h2 className="font-semibold">The largest causes</h2>{!c.causes.length ? <p className="text-slate-600">Nothing changed in the lines.</p> : <ul className="divide-y">{c.causes.slice(0, 8).map((x, i) => <li key={i} className="flex gap-3 py-2"><span className="w-24 shrink-0 text-right font-semibold tabular-nums">{signed(x.amount)}</span><span className="min-w-0">{x.link ? <Link className="underline underline-offset-4" href={`/invoices/${x.link}`}>{x.product}</Link> : x.product}<span className="block text-slate-600">{x.location}, {x.supplier}: {text(x)}</span></span></li>)}</ul>}</section>
            </div>
            <How to="Why did the spending change?"><p>For each product at each location: price part = change of the price × average quantity, quantity part = change of the quantity × average price. The parts add up exactly to the difference.</p><p>A product is the same when it has the same ERP code, or else the same supplier and code or description. Costs without a line, such as postage, are under “Other costs”.</p></How>
        </div>
    );
}
/** From one month to the other. The scale starts below the lowest step, and the two totals say so. */
function Steps({ c }: { c: { from: string; to: string; before: number; after: number; parts: Record<(typeof PARTS)[number][0], number> } }) {
    const steps: { name: string; a: number; b: number; whole?: boolean }[] = [{ name: monthName(c.from, true), a: 0, b: c.before, whole: true }]; let at = c.before;
    for (const [k, t] of PARTS) if (Math.abs(c.parts[k]) >= 0.005) { steps.push({ name: t, a: at, b: at + c.parts[k] }); at += c.parts[k]; }
    steps.push({ name: monthName(c.to, true), a: 0, b: c.after, whole: true });
    const ends = steps.flatMap(s => (s.whole ? [s.b] : [s.a, s.b])), lo = Math.min(...ends), hi = Math.max(...ends), cut = lo > 0 && hi - lo < 0.6 * lo, low = cut ? Math.max(0, lo - 0.35 * (hi - lo || hi)) : Math.min(0, lo), y = (v: number) => (100 * (Math.max(v, low) - low)) / (hi - low || 1);
    return (
        <div><div className="overflow-x-auto"><div className="flex min-w-[34rem] items-stretch gap-3" role="img" aria-label={steps.map(s => `${s.name}: ${s.whole ? euro(s.b) : signed(s.b - s.a)}`).join(", ")}>{steps.map((s, i) => { const h = y(Math.max(s.a, s.b)), l = s.whole ? y(0) : y(Math.min(s.a, s.b)); return (
            <div key={i} className="flex-1 text-center"><div className="relative mt-6 h-56 border-b">
                <div className="absolute inset-x-2 rounded" style={{ bottom: `${l}%`, height: `max(${h - l}%, 2px)`, background: s.whole ? "#94a3b8" : s.b > s.a ? MORE : LESS }} />
                <span className="absolute inset-x-0 whitespace-nowrap font-semibold tabular-nums" style={{ bottom: `calc(${h}% + 4px)` }}>{s.whole ? euro(s.b) : signed(s.b - s.a)}</span></div><p className="mt-2 text-slate-700">{s.name}</p></div>); })}</div></div>
            <p className="mt-2 text-xs text-slate-600"><span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm" style={{ background: MORE }} /> more <span className="ml-3 mr-1 inline-block h-2.5 w-2.5 rounded-sm" style={{ background: LESS }} /> less{cut && ". The two grey columns are cut below, so that the steps can be seen."}</p></div>
    );
}
