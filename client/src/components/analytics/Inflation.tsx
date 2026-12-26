import { CARD, Empty, monthName, NUM, TD, TH, Waiting } from "@/components/books/parts";
import { trpc } from "@/lib/trpc";
import { useState } from "react";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Bar, Excel, Figure, GRID, How, number, percent, Pick, PlacePick, shortMonth, SOFT, Tip } from "./shared";

export default function Inflation() {
    const [f, setF] = useState({ count: 13, location: "" }), q = trpc.analytics.index.useQuery({ count: f.count, location: f.location || undefined }, { placeholderData: p => p }), d = q.data;
    if (!d) return <Waiting of={q} />;
    const x = d.data, rows = x ? x.months.map((m, i) => ({ m, v: x.values[i], used: x.used[i] })) : [], have = rows.filter(r => r.v !== null), lo = Math.min(100, ...have.map(r => r.v!)), hi = Math.max(100, ...have.map(r => r.v!)), step = [1, 2, 5, 10, 20, 50].find(s => (hi - lo) / s <= 5) ?? 100, ticks = Array.from({ length: Math.ceil(hi / step) - Math.floor(lo / step) + 1 }, (_, i) => (Math.floor(lo / step) + i) * step), change = have.length > 1 ? have[have.length - 1].v! / have[0].v! - 1 : null;
    return (
        <div className="space-y-5" data-testid="index">
            <Bar d={{ ...d, unfinished: false }} action={<Excel name="own-price-index" heads={["Month", "Index", "Products"]} rows={rows.map(r => [r.m, r.v === null ? null : Math.round(100 * r.v) / 100, r.used])} />}><Pick text="Period" value={String(f.count)} onChange={v => setF(s => ({ ...s, count: Number(v) }))} options={[["7", "6 months"], ["13", "12 months"], ["25", "24 months"]]} /><PlacePick d={d} value={f.location} set={location => setF(s => ({ ...s, location }))} /></Bar>
            {change === null ? <Empty title="Not enough yet">A product must be bought in at least two months. Then its price can be compared with itself.</Empty> : <>
                <section className={`${CARD} space-y-4`}><Figure value={Math.abs(change) < 0.0005 ? "The same prices" : `${percent(Math.abs(change)).slice(1)} ${change > 0 ? "more expensive" : "cheaper"}`}>than in {monthName(have[0].m)}, for the {x!.products} product{x!.products === 1 ? "" : "s"} that were bought in more than one month.</Figure>
                    <div className="h-64" role="img" aria-label={have.map(r => `${monthName(r.m)}: ${number(r.v!, 1)}`).join(", ")}><ResponsiveContainer><LineChart data={rows} margin={{ top: 10, right: 24, left: 0, bottom: 0 }}>
                        <CartesianGrid vertical={false} stroke={GRID} /><XAxis dataKey="m" tickFormatter={shortMonth} tick={{ fontSize: 12, fill: SOFT }} tickLine={false} axisLine={{ stroke: GRID }} minTickGap={24} /><YAxis domain={[ticks[0], ticks[ticks.length - 1]]} ticks={ticks} width={44} tick={{ fontSize: 12, fill: SOFT }} tickLine={false} axisLine={false} />
                        <ReferenceLine y={100} stroke="#94a3b8" strokeDasharray="4 4" /><Tooltip cursor={{ stroke: "#94a3b8" }} content={({ active, payload }) => { const r = payload?.[0]?.payload; return active && r ? <Tip title={monthName(r.m)} rows={[["Index", number(r.v, 1)], ["Products compared", String(r.used)]]} /> : null; }} />
                        <Line dataKey="v" stroke="#2563eb" strokeWidth={2} dot={{ r: 4, fill: "#2563eb", stroke: "#fff", strokeWidth: 1.5 }} activeDot={{ r: 6 }} connectNulls isAnimationActive={false} /></LineChart></ResponsiveContainer></div>
                    <p className="text-xs text-slate-600">{monthName(have[0].m)} = 100</p></section>
                {d.suppliers.length > 0 && <section className="rounded-xl border bg-white"><h2 className="px-5 pt-4 font-semibold">By supplier</h2><div className="overflow-x-auto"><table className="w-full min-w-[34rem]"><thead className="border-b"><tr><th scope="col" className={TH}>Supplier</th><th scope="col" className={`${TH} ${NUM}`}>Products compared</th>{!f.location && d.locations.length > 1 && d.locations.map(l => <th key={l} scope="col" className={`${TH} ${NUM}`}>{l}</th>)}<th scope="col" className={`${TH} ${NUM}`}>All</th></tr></thead>
                    <tbody className="divide-y">{d.suppliers.map(s => <tr key={s.supplier}><th scope="row" className={`${TD} text-left font-medium`}>{s.supplier}</th><td className={`${TD} ${NUM}`}>{s.products}</td>{!f.location && d.locations.length > 1 && s.at.map((v, i) => <td key={i} className={`${TD} ${NUM}`}>{v === null ? "–" : v === 0 ? "0%" : percent(v)}</td>)}<td className={`${TD} ${NUM} font-semibold`}>{s.change === null ? "–" : Math.abs(s.change) < 0.0005 ? "0%" : percent(s.change)}</td></tr>)}</tbody></table></div><p className="px-5 py-3 text-xs text-slate-600">From the first to the last month in which that supplier’s products can be compared.</p></section>}
            </>}
            <How to="Your own inflation"><p>The model says: price = level of the product × level of the month. Every purchase counts as much as its part of the money of that month. All months are solved at once (weighted time-product dummy index).</p><p>A product is compared only with itself, at the same location and in the same unit. If the same prices are paid but other quantities bought, the index can still move a little.</p></How>
        </div>
    );
}
