import { CARD, Empty, monthName, NUM, TD, TH, Waiting } from "@/components/books/parts";
import { trpc } from "@/lib/trpc";
import { METHODS } from "@shared/analytics";
import { useState } from "react";
import { Area, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Bar, euro, Excel, Figure, GRID, How, number, PlacePick, shortMonth, SOFT, Tip } from "./shared";

export default function Forecast() {
    const [location, setLocation] = useState(""), q = trpc.analytics.forecast.useQuery({ location: location || undefined }, { placeholderData: p => p }), d = q.data;
    if (!d) return <Waiting of={q} />;
    const f = d.data, next = f.next[0], worst = [...f.past].sort((a, b) => Math.abs(b.real - b.value) - Math.abs(a.real - a.value))[0], last = f.months.length - 1;
    const rows = [...f.months.map((m, i) => ({ m, real: f.history[i] as number | null, value: i === last && next ? f.history[i] : (null as number | null), band: i === last && next ? [f.history[i], f.history[i]] : null as number[] | null, low: null as number | null, high: null as number | null })), ...f.next.map(n => ({ m: n.month, real: null, value: n.value, band: [n.low, n.high], low: n.low, high: n.high }))].slice(-21);
    return (
        <div className="space-y-5" data-testid="forecast">
            <Bar d={{ ...d, unfinished: false }} action={<Excel name="forecast" heads={["Month", "Bought €", "Expected €", "From €", "To €"]} rows={rows.map(r => [r.m, r.real, r.low === null ? null : r.value, r.low, r.high])} />}><PlacePick d={d} value={location} set={setLocation} /></Bar>
            {!next ? <Empty title="Not enough months yet">Six finished months are needed{f.months.length > 0 && `. There ${f.months.length === 1 ? "is" : "are"} ${f.months.length}`}. With fewer, any number would be a guess.</Empty> : <>
                <section className={`${CARD} space-y-4`}><Figure value={`About ${euro(next.value)}`}>in {monthName(next.month)}, without VAT. Expected range: {euro(next.low)} to {euro(next.high)}.</Figure>
                    <div className="h-72" role="img" aria-label={rows.map(r => `${monthName(r.m)}: ${r.real !== null ? euro(r.real) : `${euro(r.low!)} to ${euro(r.high!)}`}`).join(", ")}><ResponsiveContainer><ComposedChart data={rows} margin={{ top: 10, right: 24, left: 8, bottom: 0 }}>
                        <CartesianGrid vertical={false} stroke={GRID} /><XAxis dataKey="m" tickFormatter={shortMonth} tick={{ fontSize: 12, fill: SOFT }} tickLine={false} axisLine={{ stroke: GRID }} minTickGap={16} /><YAxis width={76} tickFormatter={v => euro(v, 0)} tick={{ fontSize: 12, fill: SOFT }} tickLine={false} axisLine={false} />
                        <Tooltip cursor={{ stroke: "#94a3b8" }} content={({ active, payload }) => { const r = payload?.[0]?.payload; return active && r ? <Tip title={monthName(r.m)} rows={r.low === null ? [["Bought", euro(r.real)]] : [["Expected", euro(r.value)], ["From", euro(r.low)], ["To", euro(r.high)]]} /> : null; }} />
                        <Area dataKey="band" stroke="none" fill="#2563eb" fillOpacity={0.15} isAnimationActive={false} activeDot={false} /><ReferenceLine x={f.months[last]} stroke="#94a3b8" strokeDasharray="4 4" />
                        <Line dataKey="real" stroke="#0f172a" strokeWidth={2} dot={false} isAnimationActive={false} /><Line dataKey="value" stroke="#2563eb" strokeWidth={2} strokeDasharray="5 4" dot={p => p.payload.low === null ? <g key={p.key} /> : <circle key={p.key} cx={p.cx} cy={p.cy} r={4} fill="#2563eb" stroke="#fff" strokeWidth={1.5} />} isAnimationActive={false} /></ComposedChart></ResponsiveContainer></div>
                    <p className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-600"><span><span className="mr-1.5 inline-block h-0.5 w-5 bg-slate-900 align-middle" />bought</span><span><span className="mr-1.5 inline-block w-5 border-t-2 border-dashed border-blue-600 align-middle" />expected</span><span><span className="mr-1.5 inline-block h-3 w-5 rounded-sm bg-blue-600/15 align-middle" />range</span></p></section>
                <div className="grid items-start gap-5 lg:grid-cols-2">
                    <section className={`${CARD} space-y-3`}>{f.inside.of ? <Figure value={`${f.inside.hits} of ${f.inside.of}`}>past months were inside the range that the app would have shown before. About 8 of 10 is the aim.</Figure> : <p>The range could not be tested on past months yet.</p>}{worst && <p className="text-slate-700">The largest miss was {monthName(worst.month)}: {euro(worst.value)} expected, {euro(worst.real)} bought.</p>}</section>
                    <section className="rounded-xl border bg-white"><h2 className="px-5 pt-4 font-semibold">Which method was best on your past</h2><table className="w-full"><thead className="border-b"><tr><th scope="col" className={TH}>Method</th><th scope="col" className={`${TH} ${NUM}`}>Average miss</th></tr></thead><tbody className="divide-y">{f.tests.map(t => <tr key={t.method} className={t.method === f.method ? "bg-blue-50 font-medium" : ""}><td className={TD}>{METHODS[t.method]}{t.method === f.method && " (used)"}</td><td className={`${TD} ${NUM}`}>{euro(t.error)}</td></tr>)}</tbody></table><p className="px-5 py-3 text-xs text-slate-600">Tested on {number(f.tests[0].count)} months. Each one was predicted only from the months before it.</p></section>
                </div></>}
            <How to="What comes next?"><p>Every finished month is hidden in turn and predicted from the months before it. The method with the smallest average miss is used. “The same month a year ago” takes part only when there are 18 months or more.</p><p>The range is large enough for about 80% of the misses so far. It becomes too narrow when something new happens, for example a new shop.</p></How>
        </div>
    );
}
