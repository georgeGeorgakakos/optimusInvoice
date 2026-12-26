import { CARD, Empty, NUM, TD, TH, Waiting } from "@/components/books/parts";
import { trpc } from "@/lib/trpc";
import { useState } from "react";
import { Link } from "wouter";
import { Bar, euro, Excel, Figure, How, Mark, MonthPick, number, Pick, share } from "./shared";

/** One hue from light to dark, #eff6ff to #1e3a8a. */
const shade = (p: number) => { const a = [239, 246, 255], b = [30, 58, 138]; return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * p)).join(",")})`; };
export default function Suppliers() {
    const [f, setF] = useState<{ month?: string; months: number; by: "suppliers" | "products" }>({ months: 1, by: "suppliers" }), q = trpc.analytics.suppliers.useQuery(f, { placeholderData: p => p }), d = q.data;
    if (!d) return <Waiting of={q} />;
    if (!d.data) return <Empty title="No approved invoice yet" />;
    const m = d.data, most = Math.max(1, ...m.rows.flatMap(r => r.values));
    return (
        <div className="space-y-5" data-testid="suppliers">
            <Bar d={d} action={<Excel name={`${f.by}-by-location`} heads={[f.by === "suppliers" ? "Supplier" : "Product", "ERP code", ...m.locations, "Together"]} rows={m.rows.map(r => [r.name, r.code, ...r.values, r.total])} />}>
                <MonthPick d={d} text="Until" set={month => setF(s => ({ ...s, month }))} /><Pick text="Period" value={String(f.months)} onChange={v => setF(s => ({ ...s, months: Number(v) }))} options={[["1", "1 month"], ["3", "3 months"], ["12", "12 months"]]} /><Pick text="Show" value={f.by} onChange={v => setF(s => ({ ...s, by: v as "suppliers" }))} options={[["suppliers", "Suppliers"], ["products", "Products"]]} /></Bar>
            <section className="rounded-xl border bg-white"><div className="overflow-x-auto"><table className="w-full min-w-[36rem] border-separate border-spacing-0.5 p-2">
                <thead><tr><th scope="col" className={TH}>{f.by === "suppliers" ? "Supplier" : "Product"}</th>{m.locations.map(l => <th key={l} scope="col" className={`${TH} ${NUM}`}><span className="inline-flex items-center gap-1.5"><Mark of={l} locations={m.locations} size={11} />{l}</span></th>)}<th scope="col" className={`${TH} ${NUM}`}>Together</th></tr></thead>
                <tbody>{m.rows.map(r => <tr key={r.name + r.code}><th scope="row" className={`${TD} max-w-64 text-left font-medium`}>{r.name}{r.code && <span className="block font-mono text-xs font-normal text-slate-600">{r.code}</span>}</th>{r.values.map((v, i) => { const p = v > 0 ? Math.sqrt(v / most) : 0; return <td key={i} className={`${TD} rounded ${NUM}`} style={v > 0 ? { background: shade(p), color: p > 0.5 ? "#fff" : "#0f172a" } : { color: "#475569" }}>{v ? euro(v) : "–"}</td>; })}<td className={`${TD} ${NUM} font-semibold`}>{euro(r.total)}</td></tr>)}
                    {m.rest.some(v => v) && <tr><th scope="row" className={`${TD} text-left font-normal text-slate-600`}>All others</th>{m.rest.map((v, i) => <td key={i} className={`${TD} ${NUM} text-slate-600`}>{v ? euro(v) : "–"}</td>)}<td className={`${TD} ${NUM} text-slate-600`}>{euro(m.rest.reduce((a, b) => a + b, 0))}</td></tr>}</tbody>
            </table></div><p className="px-5 pb-4 text-xs text-slate-600">The darker the field, the more money.</p></section>
            <div className="grid items-start gap-5 lg:grid-cols-2">
                <section className={`${CARD} space-y-2`}><h2 className="font-semibold">How much depends on a few</h2><Figure value={share(m.top3)}>of the money goes to the three largest suppliers{d.before !== null && `. A year before it was ${share(d.before)}`}.</Figure><p className="text-slate-700">The spending is as concentrated as if you had {number(m.equal, 1)} supplier{m.equal === 1 ? "" : "s"} of equal size (HHI {number(m.hhi, 2)}).</p></section>
                <section className={`${CARD} space-y-2`}><h2 className="font-semibold">Products with a single supplier</h2>{!m.single.length ? <p className="text-slate-600">None among the products with an ERP code.</p> : <ul className="divide-y">{m.single.map(s => <li key={s.code} className="flex justify-between gap-4 py-2"><span>{s.name}<span className="block text-slate-600">{s.supplier}</span></span><span className="shrink-0 tabular-nums">{euro(s.amount)}</span></li>)}</ul>}<Link className="inline-block underline underline-offset-4" href="/erp-model?tab=prices">Compare the prices of suppliers</Link></section>
            </div>
            <How to="Who buys from whom?">The Herfindahl-Hirschman index (HHI) is the sum of the squared parts of all suppliers. It is 1 with one supplier and close to 0 with many small ones. 1 ÷ HHI is the number of equal suppliers that would give the same value.</How>
        </div>
    );
}
