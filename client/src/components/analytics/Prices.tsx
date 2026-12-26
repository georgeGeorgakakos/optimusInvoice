import { CARD, Empty, Waiting } from "@/components/books/parts";
import { Button } from "@/components/ui/button";
import { trpc } from "@/lib/trpc";
import { useState } from "react";
import { Link } from "wouter";
import { Bar, colourOf, euro, Excel, Figure, How, Legend, number, percent, Pick, shapeOf } from "./shared";

export default function Prices() {
    const [days, setDays] = useState(365), [more, setMore] = useState(15), q = trpc.analytics.prices.useQuery({ days }, { placeholderData: p => p }), d = q.data;
    if (!d) return <Waiting of={q} />;
    const total = d.data.reduce((n, p) => n + p.saving, 0), top = Math.max(0.05, ...d.data.slice(0, more).flatMap(p => p.prices.map(x => x.above))), step = [0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10].find(s => top / s <= 4) ?? top / 4, x = (v: number) => 3 + (94 * v) / top;
    return (
        <div className="space-y-5" data-testid="spreads">
            <Bar d={{ ...d, unfinished: false }} action={<Excel name="price-by-location" heads={["Product", "ERP code", "Unit", "Location", "Price €", "Quantity", "Above the lowest %", "Suppliers"]} rows={d.data.flatMap(p => p.prices.map(l => [p.name, p.erpCode, p.unit || "piece", l.location, l.price, l.quantity, Math.round(1000 * l.above) / 10, l.suppliers.join(", ")]))} />}><Pick text="Period" value={String(days)} onChange={v => setDays(Number(v))} options={[["90", "Last 90 days"], ["180", "Last 6 months"], ["365", "Last 12 months"]]} /></Bar>
            {!d.data.length ? <Empty title="No product that two locations bought">{d.matched} of {d.lines} lines have an ERP code. Every location needs the same codes, because each supplier uses other names. <Link className="underline underline-offset-4" href="/erp-model?tab=waiting">Match the waiting lines</Link></Empty> : <>
                <section className={`${CARD} space-y-5`}>
                    <div className="flex flex-wrap items-end justify-between gap-4"><Figure value={euro(total)}>less in this period, if every location had paid the lowest average price of a location. First ask about quality, delivery and the smallest order.</Figure><Legend locations={d.locations} /></div>
                    <div className="space-y-1"><Scale x={x} step={step} top={top} />
                        {d.data.slice(0, more).map(p => <div key={p.erpCode + p.unit} className="grid items-center gap-x-4 border-t py-2 md:grid-cols-[13rem_1fr_7rem]">
                            <p className="font-medium">{p.name}{p.unit && <span className="font-normal text-slate-600"> ({p.unit})</span>}<span className="block text-xs font-normal text-slate-600 md:hidden">{euro(p.saving)} possible saving</span></p>
                            <div className="relative h-12" role="img" aria-label={`${p.name}: ${p.prices.map(l => `${l.location} ${euro(l.price, 2)}`).join(", ")}`}>
                                <div className="absolute top-4 h-0.5 bg-slate-300" style={{ left: `${x(0)}%`, width: `${x(p.prices[p.prices.length - 1].above) - x(0)}%` }} />
                                {p.prices.map((l, i) => <span key={l.location} title={`${l.location}: ${euro(l.price, 2)}, ${percent(l.above) || "lowest"}. Quantity ${number(l.quantity)}, ${l.suppliers.join(", ")}`} className="absolute top-[9px] -translate-x-1/2 cursor-default" style={{ left: `calc(${x(l.above)}% + ${11 * p.prices.slice(0, i).filter(o => x(l.above) - x(o.above) < 1).length}px)` }}><svg width="16" height="16" viewBox="-8 -8 16 16" className="overflow-visible"><path d={shapeOf(d.locations, l.location)} fill={colourOf(d.locations, l.location)} stroke="#fff" strokeWidth="1.5" paintOrder="stroke" /></svg></span>)}
                                <span className="absolute top-7 text-xs tabular-nums" style={{ left: 0 }}>{euro(p.lowest, 2)}</span>{p.prices[p.prices.length - 1].above > 0 && <span className={`absolute top-7 text-xs tabular-nums ${x(p.prices[p.prices.length - 1].above) > 20 ? "-translate-x-1/2" : "translate-x-5"}`} style={{ left: `${Math.max(12, Math.min(92, x(p.prices[p.prices.length - 1].above)))}%` }}>{euro(p.prices[p.prices.length - 1].price, 2)}</span>}
                            </div>
                            <p className="hidden text-right font-semibold tabular-nums md:block">{euro(p.saving)}<span className="block text-xs font-normal text-slate-600">possible saving</span></p></div>)}
                    </div>
                    {d.data.length > more && <Button variant="outline" onClick={() => setMore(m => m + 15)}>Show more</Button>}
                </section>
                <How to="One product, several prices"><p>For each location: money ÷ quantity, after discounts and without VAT. The saving is the difference from the lowest location × the quantity.</p><p>Only the same ERP code and the same unit are compared. An older price can be lower only because prices have risen since, so also look at the shorter period.</p></How></>}
        </div>
    );
}
const Scale = ({ x, step, top }: { x: (v: number) => number; step: number; top: number }) => <div className="grid gap-x-4 md:grid-cols-[13rem_1fr_7rem]"><span className="hidden md:block" /><div className="relative h-5 text-xs text-slate-600">{Array.from({ length: Math.floor(top / step + 1e-9) + 1 }, (_, i) => i * step).map((v, i) => <span key={i} className={`absolute whitespace-nowrap ${i ? "-translate-x-1/2" : ""}`} style={{ left: i ? `${Math.min(95, x(v))}%` : 0 }}>{i ? percent(v) : "lowest"}</span>)}</div></div>;
