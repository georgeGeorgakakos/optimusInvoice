import { CARD, Empty, Waiting } from "@/components/books/parts";
import { Button } from "@/components/ui/button";
import { trpc } from "@/lib/trpc";
import { Copy } from "lucide-react";
import { useState } from "react";
import { CartesianGrid, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis } from "recharts";
import { toast } from "sonner";
import { Bar, colourOf, day, euro, Excel, Figure, GRID, How, Legend, Mark, number, Pick, shapeOf, SOFT, Tip } from "./shared";

export default function BuyTogether() {
    const [days, setDays] = useState(10), [at, setAt] = useState(0), q = trpc.analytics.together.useQuery({ days }, { placeholderData: p => p }), d = q.data;
    if (!d) return <Waiting of={q} />;
    const t = d.data[at] ?? d.data[0], unit = t?.unit || "pieces";
    const message = () => { const g = t.groups[t.groups.length - 1]; void navigator.clipboard.writeText(`Hello,\n\nwe each order “${t.name}” from ${t.supplier}, often within a few days. From ${day(g.from)} to ${day(g.to)} it was ${g.orders} orders with ${number(g.quantity)} ${unit} together.${g.best !== null && g.saving > 0 ? ` For an order of this size we have already paid ${euro(g.best, 2)} each.` : ""}\n\nShall we order it together next time?`).then(() => toast.success("Copied"), () => toast.error("The browser didn’t allow copying.")); };
    return (
        <div className="space-y-5" data-testid="together">
            <Bar d={{ ...d, unfinished: false }} action={<Excel name="buy-together" heads={["Product", "ERP code", "Supplier", "Date", "Location", "Quantity", "Unit", "Price €"]} rows={d.data.flatMap(x => x.orders.map(o => [x.name, x.erpCode, x.supplier, o.date, o.location, o.quantity, x.unit || "piece", Math.round(1e4 * o.price) / 1e4]))} />}>
                <Pick text="Orders within" value={String(days)} onChange={v => { setDays(Number(v)); setAt(0); }} options={[["5", "5 days"], ["10", "10 days"], ["20", "20 days"]]} />{t && <Pick wide text="Product" value={String(d.data.indexOf(t))} onChange={v => setAt(Number(v))} options={d.data.map((x, i) => [String(i), `${x.name}, ${x.supplier}`] as const)} />}</Bar>
            {!t ? <Empty title="No orders close together">In the last 12 months, no two locations ordered the same product from the same supplier within {days} days. The products need the same ERP codes at every location.</Empty> : <>
                <section className={`${CARD} space-y-4`}><div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-base font-semibold">{t.name}</h2><p className="text-slate-600">{t.supplier}, the last 12 months. The larger the mark, the larger the order. Grey bands: orders of several locations within {days} days.</p></div></div><Timeline t={t} from={d.from} to={d.to} locations={d.locations} /></section>
                <div className="grid items-start gap-5 lg:grid-cols-2">
                    <section className={`${CARD} space-y-3`}><h2 className="font-semibold">Order size and price</h2><Legend locations={d.locations} />
                        <div className="h-60" role="img" aria-label={t.orders.map(o => `${o.location} ${day(o.date)}: ${number(o.quantity)} at ${euro(o.price, 2)}`).join(", ")}><ResponsiveContainer><ScatterChart margin={{ top: 8, right: 16, left: 0, bottom: 0 }}><CartesianGrid stroke={GRID} /><XAxis type="number" dataKey="quantity" name="Quantity" tickFormatter={v => number(v)} tick={{ fontSize: 12, fill: SOFT }} tickLine={false} axisLine={{ stroke: GRID }} domain={[0, "auto"]} /><YAxis type="number" dataKey="price" width={64} tickFormatter={v => euro(v, 2)} tick={{ fontSize: 12, fill: SOFT }} tickLine={false} axisLine={false} domain={["auto", "auto"]} />
                            <Tooltip cursor={false} content={({ active, payload }) => { const o = payload?.[0]?.payload; return active && o ? <Tip title={`${o.location}, ${day(o.date)}`} rows={[["Quantity", number(o.quantity)], ["Price for one", euro(o.price, 2)]]} /> : null; }} />
                            {d.locations.map(l => <Scatter key={l} data={t.orders.filter(o => o.location === l)} isAnimationActive={false} shape={(p: any) => <path transform={`translate(${p.cx},${p.cy})`} d={shapeOf(d.locations, l)} fill={colourOf(d.locations, l)} stroke="#fff" strokeWidth="1.5" paintOrder="stroke" />} />)}</ScatterChart></ResponsiveContainer></div>
                        <p className="text-slate-700">{t.rank === null ? "With fewer than five orders, or always the same price, nothing can be said about size and price." : t.rank <= -0.5 ? "Larger orders usually had a lower price." : t.rank >= 0.5 ? "Larger orders did not have a lower price." : "No clear connection between size and price."}{t.rank !== null && <span className="text-slate-600"> Rank correlation {number(t.rank)}.</span>}</p></section>
                    <section className={`${CARD} space-y-3`}><Figure value={t.saving > 0 ? euro(t.saving) : "No proof yet"}>{t.saving > 0 ? "less for these orders together, at a price that this supplier has already given for an order of that size or a smaller one." : "This supplier has not yet given a lower price for an order of that size. Ask what it would cost."}</Figure>
                        <ul className="divide-y">{t.groups.slice(-6).reverse().map(g => <li key={g.from} className="flex justify-between gap-4 py-2"><span>{day(g.from)}{g.to !== g.from && ` to ${day(g.to)}`}<span className="flex flex-wrap items-center gap-x-2 text-slate-600">{g.locations.map(l => <span key={l} className="inline-flex items-center gap-1"><Mark of={l} locations={d.locations} size={10} />{l}</span>)}</span></span><span className="shrink-0 text-right tabular-nums">{number(g.quantity)} {unit}{g.best !== null && g.saving > 0 && <span className="block text-slate-600">seen at {euro(g.best, 2)}</span>}</span></li>)}</ul>
                        <Button variant="outline" onClick={message}><Copy className="h-4 w-4" /> Copy a message to the locations</Button></section>
                </div></>}
            <How to="What should we order together?">For each group of orders, the app looks for the lowest price that the same supplier gave for an order larger than each single one and not larger than all together. A price for a still larger order is not used, because nobody promised it. The known price can be up to a year old, so ask before you count on it.</How>
        </div>
    );
}
function Timeline({ t, from, to, locations }: { t: { orders: { date: string; location: string; quantity: number; price: number; number: string | null }[]; groups: { from: string; to: string }[] }; from: string; to: string; locations: string[] }) {
    const a = Date.parse(from), z = Date.parse(to) - a || 1, x = (d: string) => (100 * (Date.parse(d) - a)) / z, top = Math.max(...t.orders.map(o => o.quantity)), have = locations.filter(l => t.orders.some(o => o.location === l)), months: string[] = [];
    for (let d = new Date(a); d.getTime() <= a + z; d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1))) if (d.getUTCDate() === 1) months.push(d.toISOString().slice(0, 10));
    return <div className="overflow-x-auto"><div className="min-w-[38rem] pl-28 pr-4"><div className="relative">
        {t.groups.map(g => <div key={g.from} className="absolute inset-y-0 rounded bg-slate-200/70" style={{ left: `calc(${x(g.from)}% - 6px)`, width: `calc(${x(g.to) - x(g.from)}% + 12px)` }} />)}
        {have.map(l => <div key={l} className="relative h-12 border-b"><span className="absolute -left-28 top-3.5 w-24 truncate font-medium">{l}</span>{t.orders.filter(o => o.location === l).map((o, i) => { const s = 9 + 17 * Math.sqrt(o.quantity / top); return <svg key={i} width={s} height={s} viewBox="-7 -7 14 14" className="absolute top-6 -translate-x-1/2 -translate-y-1/2 overflow-visible" style={{ left: `${x(o.date)}%` }}><title>{`${l}, ${day(o.date)}: ${number(o.quantity)} at ${euro(o.price, 2)}${o.number ? `, invoice ${o.number}` : ""}`}</title><path d={shapeOf(locations, l)} fill={colourOf(locations, l)} stroke="#fff" strokeWidth="1" paintOrder="stroke" /></svg>; })}</div>)}
    </div><div className="relative h-6 text-xs text-slate-600">{months.map(m => <span key={m} className="absolute top-1 -translate-x-1/2" style={{ left: `${x(m)}%` }}>{new Date(m).toLocaleDateString("en-GB", { month: "short" })}</span>)}</div></div></div>;
}
