/** The entries of the ledger, with the balance of each account. */
import { Button } from "@/components/ui/button";
import { trpc } from "@/lib/trpc";
import { download, xlsxBlob } from "@/lib/tableFile";
import { Download } from "lucide-react";
import { Fragment, useState } from "react";
import { Link } from "wouter";
import { CARD, Chip, day, Empty, FIELD, money, Note, NUM, plainMoney, TD, TH, Waiting } from "./parts";

export default function Entries() {
    const [f, setF] = useState({ from: "", to: "", supplier: "", account: "" }), set = (k: keyof typeof f, v: string) => setF(s => ({ ...s, [k]: v }));
    const q = trpc.books.ledger.useQuery({ from: f.from || undefined, to: f.to || undefined, supplier: f.supplier || undefined, account: f.account || undefined }, { placeholderData: p => p }), d = q.data;
    if (!d) return <Waiting of={q} />;
    if (!d.total && !d.problems.length) return <Empty title="The ledger is empty">Each approved invoice writes its own entry here. {d.waiting > 0 && <><Link className="underline underline-offset-4" href="/approvals">{d.waiting} {d.waiting === 1 ? "invoice waits" : "invoices wait"} for approval</Link>.</>}</Empty>;
    const debit = d.entries.reduce((n, e) => n + e.rows.reduce((m, r) => m + r.debit, 0), 0);
    const save = () => download(xlsxBlob(["Date", "Document", "Supplier", "VAT number or key", "Account", "Name", "Debit", "Credit", "Confirmed"], d.entries.flatMap(e => e.rows.map(r => [day(e.date), e.document, e.supplier, e.supplierKey, r.account, r.name, r.debit ? r.debit / 100 : null, r.credit ? r.credit / 100 : null, e.open ? "no" : "yes"])), "Ledger", [12, 18, 30, 16, 11, 30, 12, 12, 11]), "ledger.xlsx");
    return (
        <div className="space-y-5">
            <div className="flex flex-wrap items-end gap-3">
                <label className="text-xs text-slate-600">From<input type="date" className={`${FIELD} w-40`} value={f.from} onChange={e => set("from", e.target.value)} /></label>
                <label className="text-xs text-slate-600">To<input type="date" className={`${FIELD} w-40`} value={f.to} onChange={e => set("to", e.target.value)} /></label>
                <label className="min-w-0 text-xs text-slate-600">Supplier<select className={`${FIELD} w-56`} value={f.supplier} onChange={e => set("supplier", e.target.value)}><option value="">All suppliers</option>{d.suppliers.map(s => <option key={s.key} value={s.key}>{s.name}</option>)}</select></label>
                <label className="min-w-0 text-xs text-slate-600">Account<select className={`${FIELD} w-56`} value={f.account} onChange={e => set("account", e.target.value)}><option value="">All accounts</option>{d.accounts.map(a => <option key={a.account} value={a.account}>{a.account} {a.name}</option>)}</select></label>
                <Button className="ml-auto" disabled={!d.entries.length} onClick={save}><Download className="h-4 w-4" /> Excel</Button>
            </div>
            {d.open > 0 && <Note>{d.open} {d.open === 1 ? "line has" : "lines have"} an account that nobody confirmed yet. <Link className="font-medium underline underline-offset-4" href="/ledger?tab=categories">Check the categories</Link></Note>}
            {d.problems.length > 0 && <details className="rounded-lg bg-amber-50 px-3 py-2 text-amber-950"><summary className="cursor-pointer font-medium">{d.problems.length} approved {d.problems.length === 1 ? "invoice is" : "invoices are"} not in the ledger</summary><ul className="mt-2 list-disc space-y-1 pl-5">{d.problems.map(p => <li key={p.invoiceId}><Link className="underline underline-offset-4" href={`/invoices/${p.invoiceId}`}>{p.number ?? `Invoice ${p.invoiceId}`}</Link>, {p.supplier}. {p.why}</li>)}</ul></details>}
            <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_19rem]">
                <section className="min-w-0 rounded-xl border bg-white" data-testid="entries">
                    {d.hidden > 0 && <p className="border-b px-4 py-2 text-slate-600">The newest 1.000 entries. Choose a period to see the other {d.hidden}.</p>}
                    <div className="overflow-x-auto"><table className="w-full min-w-[38rem]">
                        <thead className="border-b"><tr><th scope="col" className={TH}>Date</th><th scope="col" className={TH}>Document</th><th scope="col" className={TH}>Account</th><th scope="col" className={`${TH} ${NUM}`}>Debit €</th><th scope="col" className={`${TH} ${NUM}`}>Credit €</th></tr></thead>
                        <tbody>{d.entries.map(e => (
                            <Fragment key={e.key}>{e.rows.map((r, i) => (
                                <tr key={i} className={i ? "" : "border-t first:border-t-0"}>
                                    <td className={`${TD} py-1.5 tabular-nums`}>{i === 0 && day(e.date)}</td>
                                    <td className={`${TD} py-1.5`}>{i === 0 && <><Link className="underline underline-offset-4" href={`/invoices/${e.invoiceId}`}>{e.document}</Link>{e.open > 0 && <span className="block"><Chip tone="look">Not confirmed</Chip></span>}</>}</td>
                                    <td className={`${TD} py-1.5 ${r.credit ? "pl-10" : ""}`}><span className="tabular-nums text-slate-500">{r.account}</span> {r.name}{i === 0 && e.note && <span className="block text-xs text-amber-900">{e.note}</span>}</td>
                                    <td className={`${TD} py-1.5 ${NUM}`}>{r.debit ? plainMoney(r.debit) : ""}</td><td className={`${TD} py-1.5 ${NUM}`}>{r.credit ? plainMoney(r.credit) : ""}</td>
                                </tr>
                            ))}</Fragment>
                        ))}</tbody>
                        <tfoot className="border-t-2 border-slate-900 font-semibold"><tr><td className={TD} colSpan={3}>Total</td><td className={`${TD} ${NUM}`}>{plainMoney(debit)}</td><td className={`${TD} ${NUM}`}>{plainMoney(debit)}</td></tr></tfoot>
                    </table></div>
                    {!d.entries.length && <p className="p-6 text-center text-slate-600">No entry fits these filters.</p>}
                </section>
                <section className={`${CARD} space-y-3`}>
                    <div className="flex items-center justify-between gap-2"><h2 className="font-semibold">Accounts</h2><Chip tone="good">Debit = credit</Chip></div>
                    <ul className="divide-y">{d.balances.map(b => { const n = b.debit - b.credit; return <li key={b.account} className="flex justify-between gap-3 py-2"><span className="min-w-0"><span className="tabular-nums text-slate-500">{b.account}</span> {b.name}</span><span className="shrink-0 text-right font-medium tabular-nums">{money(Math.abs(n))}<span className="block text-xs font-normal text-slate-600">{n > 0 ? "debit" : n < 0 ? "credit" : "settled"}</span></span></li>; })}</ul>
                </section>
            </div>
            <p className="max-w-3xl text-slate-600">A preparation for your accountant, not the official books. It is calculated again each time, so a changed category also changes earlier months. Save an Excel file when a month is finished.</p>
        </div>
    );
}
