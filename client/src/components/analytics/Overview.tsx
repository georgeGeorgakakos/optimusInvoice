import { CARD, Chip, Empty, monthName, Waiting } from "@/components/books/parts";
import { trpc } from "@/lib/trpc";
import { useState } from "react";
import { Link } from "wouter";
import { Bar, colourOf, day, euro, Excel, Figure, How, Mark, MonthPick, number, share, signed } from "./shared";

export default function Overview() {
    const [month, setMonth] = useState<string>(), q = trpc.analytics.overview.useQuery({ month }, { placeholderData: p => p }), d = q.data;
    if (!d) return <Waiting of={q} />;
    if (!d.data) return <Empty title="No approved invoice yet">The analyses start with your first approved invoices.</Empty>;
    const o = d.data, top = Math.max(1, ...o.locations.flatMap(l => l.spend)), old = d.first !== null && d.first < d.month!, change = o.spend - o.before, moved = [...o.locations].filter(l => l.change).sort((a, b) => Math.abs(b.change!) - Math.abs(a.change!))[0];
    return (
        <div className="space-y-5" data-testid="overview">
            <Bar d={d} action={<Excel name={`overview-${d.month}`} heads={["Location", ...o.months]} rows={o.locations.map(l => [l.location, ...l.spend])} />}><MonthPick d={d} set={setMonth} /></Bar>
            <dl className={`${CARD} grid gap-5 sm:grid-cols-2 lg:grid-cols-4`}>
                {([["Bought, without VAT", euro(o.spend), old ? `${signed(change)} compared with ${monthName(o.months[10])}` : "The first month"], ["Invoices", number(o.invoices), `from ${o.suppliers} supplier${o.suppliers === 1 ? "" : "s"}`],
                    ...(d.locations.length > 1 ? [["Suppliers used everywhere", number(o.shared.suppliers), `${share(o.shared.part)} of the money`], ["Possible saving", euro(d.saving), "in 12 months, at the best price that a location paid"]] : [])] as [string, string, string][]).map(([k, v, t]) => <div key={k}><dt className="text-slate-600">{k}</dt><dd><span className="block text-2xl font-semibold tabular-nums">{v}</span><span className="text-slate-600">{t}</span></dd></div>)}
            </dl>
            <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">{o.locations.map(l => { const p = d.places.find(x => x.name === l.location); return (
                <section key={l.location} className={`${CARD} space-y-3`}>
                    <div className="flex items-start justify-between gap-2"><h2 className="flex items-center gap-2 font-semibold"><Mark of={l.location} locations={d.locations} />{l.location}</h2>{p && !p.self && (p.connected ? <Chip tone="good">Connected</Chip> : <Chip tone="look">Not connected</Chip>)}</div>
                    <Year months={o.months} values={l.spend} top={top} colour={colourOf(d.locations, l.location)} name={l.location} />
                    <div className="flex flex-wrap justify-between gap-x-4 text-slate-600"><span>{l.invoices} invoice{l.invoices === 1 ? "" : "s"}</span>{l.change !== null && <span>{l.change === 0 ? "the same as the month before" : `${euro(Math.abs(l.change))} ${l.change > 0 ? "more" : "less"} than the month before`}</span>}</div>
                    {p && !p.self && p.last && <p className="text-xs text-slate-600">Last approved invoice that arrived here: {day(p.last.slice(0, 10))}{!p.connected && ". Newer ones may be missing"}</p>}
                </section>); })}</div>
            {moved && old && <section className={`${CARD} flex flex-wrap items-center justify-between gap-3`}><p><b>{moved.location}</b> changed the most: {signed(moved.change!)} compared with {monthName(o.months[10])}.</p><Link className="underline underline-offset-4" href="/analytics?tab=changes">See why</Link></section>}
            <How to="All locations">An invoice that two locations approved counts once. All small charts have the same scale, so their heights can be compared. Credit notes are subtracted.</How>
        </div>
    );
}
/** Twelve columns. All locations use the same scale. */
function Year({ months, values, top, colour, name }: { months: string[]; values: number[]; top: number; colour: string; name: string }) {
    const [at, setAt] = useState<number | null>(null), i = at ?? months.length - 1;
    return (
        <div><p className="flex items-baseline justify-between gap-2"><span className="text-xl font-semibold tabular-nums">{euro(values[i])}</span><span className="text-xs text-slate-600">{monthName(months[i])}</span></p>
            <div role="img" aria-label={`${name}: ${months.map((m, k) => `${monthName(m)} ${euro(values[k])}`).join(", ")}`} className="mt-2 flex h-24 items-end gap-[3px] border-b" onMouseLeave={() => setAt(null)}>{values.map((v, k) => <div key={months[k]} onMouseEnter={() => setAt(k)} onClick={() => setAt(k)} className="flex h-full flex-1 items-end"><div className="w-full rounded-t" style={{ height: `${v > 0 ? Math.max(1.5, (100 * v) / top) : 0}%`, background: colour, opacity: k === i ? 1 : 0.4 }} /></div>)}</div>
            <p className="mt-1 flex justify-between text-xs text-slate-600"><span>{monthName(months[0], true)}</span><span>{monthName(months[11], true)}</span></p></div>
    );
}
