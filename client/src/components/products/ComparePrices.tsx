/** The same product at different suppliers. The lines were matched to one ERP code, so their prices can be compared. */
import { Chip, day, Empty, NoMeaning, Note, NUM, TD, TH, Waiting } from "@/components/books/parts";
import { Button } from "@/components/ui/button";
import { download, xlsxBlob } from "@/lib/tableFile";
import { trpc } from "@/lib/trpc";
import { Download } from "lucide-react";
import { useState } from "react";
import { Link } from "wouter";

const euro = (n: number) => n.toLocaleString("el-GR", { style: "currency", currency: "EUR", maximumFractionDigits: 4 });
export default function ComparePrices() {
    const q = trpc.erpModel.prices.useQuery(), [more, setMore] = useState(20), d = q.data;
    if (!d) return <Waiting of={q} />;
    if (!d.products.length) return <Empty title="No product with two suppliers yet">{d.matched} of {d.lines} lines have a product. When lines of two suppliers have the same one, their prices appear here. <Link className="underline underline-offset-4" href="/erp-model?tab=waiting">Match the waiting lines</Link></Empty>;
    const total = d.products.reduce((n, p) => n + p.saving, 0);
    const file = () => download(xlsxBlob(["ERP code", "Product", "Supplier", "Price €", "Unit", "Quantity, 12 months", "Last bought", "On their invoice", "Locations"], d.products.flatMap(p => p.suppliers.map(s => [p.erpCode, p.description, s.supplier, s.price, p.unit || "piece", s.quantity, day(s.date), s.descriptions.join(" | "), s.locations.join(", ")])), "Prices", [14, 34, 30, 10, 8, 14, 12, 40, 20]), "supplier-prices.xlsx");
    return (
        <div className="space-y-4 text-sm" data-testid="prices">
            <div className="flex flex-wrap items-start justify-between gap-4"><div><p className="text-2xl font-semibold tabular-nums">{euro(Math.round(total * 100) / 100)}</p><p className="max-w-2xl text-slate-600">less for what you bought in the last 12 months, if every product had come from its cheapest supplier. First ask about quality, delivery and the smallest order.</p></div><Button variant="outline" onClick={file}><Download className="h-4 w-4" /> Excel</Button></div>
            {d.note && <Note>{d.note}</Note>}
            {d.products.slice(0, more).map(p => (
                <section key={p.erpCode + p.unit} className="rounded-xl border bg-white">
                    <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4"><h2 className="font-semibold"><span className="mr-2 font-mono font-normal text-slate-600">{p.erpCode}</span>{p.description}</h2>{p.saving > 0 && <Chip tone="good">{euro(p.saving)} less possible</Chip>}</div>
                    <div className="overflow-x-auto"><table className="w-full min-w-[42rem]"><thead className="border-b"><tr><th scope="col" className={TH}>Supplier</th><th scope="col" className={TH}>On their invoice</th><th scope="col" className={`${TH} ${NUM}`}>Quantity</th><th scope="col" className={`${TH} ${NUM}`}>Price{p.unit ? ` for one ${p.unit}` : ""}</th><th scope="col" className={TH}>Last bought</th></tr></thead>
                        <tbody className="divide-y">{p.suppliers.map((s, i) => <tr key={s.supplier}><td className={`${TD} font-medium`}>{s.supplier}{s.locations.length > 0 && <span className="block text-xs font-normal text-slate-600">{s.locations.join(", ")}</span>}</td><td className={TD}>{s.descriptions.join(", ")}</td><td className={`${TD} ${NUM}`}>{s.quantity.toLocaleString("el-GR")}</td><td className={`${TD} ${NUM} font-medium`}>{euro(s.price)}{i > 0 && s.price > p.lowest && <span className="block text-xs font-normal text-orange-800">+{(100 * (s.price / p.lowest - 1)).toLocaleString("el-GR", { maximumFractionDigits: 1 })}%</span>}</td><td className={TD}>{s.link ? <Link className="underline underline-offset-4" href={`/invoices/${s.link}`}>{day(s.date)}</Link> : day(s.date)}</td></tr>)}</tbody></table></div>
                    <Similar code={p.erpCode} />
                </section>
            ))}
            {d.products.length > more && <Button variant="outline" onClick={() => setMore(m => m + 20)}>Show more</Button>}
        </div>
    );
}
/** Lines that may be the same product, but have no code yet. */
function Similar({ code }: { code: string }) {
    const [open, setOpen] = useState(false), q = trpc.erpModel.similarLines.useQuery({ erpCode: code }, { enabled: open });
    return <details className="border-t px-4 py-3" onToggle={e => setOpen(e.currentTarget.open)}><summary className="cursor-pointer text-slate-600">Other lines with a similar meaning</summary><div className="mt-2">{!q.data ? <Waiting of={q} /> : !q.data.ready ? <NoMeaning what="" /> : !q.data.rows.length ? <p>No other line.</p> : <ul className="space-y-1">{q.data.rows.map(r => <li key={r.lineItemId}><Link className="underline underline-offset-4" href={`/invoices/${r.invoiceId}`}>{r.description}</Link> <span className="text-slate-600">{Math.round(100 * r.similarity)}% similar, no product yet</span></li>)}</ul>}</div></details>;
}
