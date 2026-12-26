/** Withheld tax with its dates, and the VAT that can be deducted. */
import { Button } from "@/components/ui/button";
import { download, xlsxBlob } from "@/lib/tableFile";
import { trpc } from "@/lib/trpc";
import { Download } from "lucide-react";
import { Link } from "wouter";
import { CARD, Chip, day, Empty, money, monthName, NUM, plainMoney, TD, TH, Waiting } from "./parts";

export default function Tax() {
    const u = trpc.useUtils(), q = trpc.books.tax.useQuery(), d = q.data, set = trpc.books.setDeclared.useMutation({ onSuccess: () => u.books.tax.invalidate() });
    if (!d) return <Waiting of={q} />;
    if (!d.withheld.length && !d.vat.length) return <Empty title="Nothing to declare yet">VAT and withheld tax are taken from your approved invoices.</Empty>;
    const dates = [...new Set(d.withheld.flatMap(w => (w.by ? [w.by] : [])))].sort(), done = new Set(d.declared), open = dates.filter(x => !done.has(x)), sum = (by: string | null) => d.withheld.filter(w => w.by === by).reduce((n, w) => n + w.amount, 0), unpaid = d.withheld.filter(w => !w.by);
    const save = () => download(xlsxBlob(["Supplier", "Invoice", "Paid on", "Rate %", "Withheld", "Declare by", "Declared"], d.withheld.map(w => [w.supplier, w.number, day(w.paidOn), w.rate, w.amount / 100, day(w.by), w.by && done.has(w.by) ? "yes" : "no"]), "Withheld tax", [32, 16, 12, 9, 12, 12, 10]), "withheld-tax.xlsx");
    return (
        <div className="space-y-5">
            <dl className="grid gap-3 sm:grid-cols-3">
                <div className={CARD}><dt className="text-slate-600">Next declaration of withheld tax</dt><dd className="mt-1 text-2xl font-semibold tabular-nums">{open.length ? day(open[0]) : "–"}</dd><dd className="text-slate-600">{open.length ? `${money(sum(open[0]))}${open[0] < d.today ? ". This date has passed" : ""}` : "Nothing is open"}</dd></div>
                <div className={CARD}><dt className="text-slate-600">Withheld on invoices that are not paid</dt><dd className="mt-1 text-2xl font-semibold tabular-nums">{money(unpaid.reduce((n, w) => n + w.amount, 0))}</dd><dd className="text-slate-600">Gets a date with the payment</dd></div>
                <div className={CARD}><dt className="text-slate-600">VAT to deduct{d.vat[0] ? `, ${monthName(d.vat[0].month)}` : ""}</dt><dd className="mt-1 text-2xl font-semibold tabular-nums">{money(d.vat[0]?.vat ?? 0)}</dd><dd className="text-slate-600">From the date of each invoice</dd></div>
            </dl>
            <section className="rounded-xl border bg-white">
                <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4"><h2 className="font-semibold">Withheld tax</h2>{d.withheld.length > 0 && <Button size="sm" variant="outline" onClick={save}><Download className="h-4 w-4" /> Excel</Button>}</div>
                {d.withheld.length ? <div className="overflow-x-auto"><table className="w-full min-w-[42rem]">
                    <thead className="border-b"><tr><th scope="col" className={TH}>Supplier</th><th scope="col" className={TH}>Invoice</th><th scope="col" className={TH}>Paid on</th><th scope="col" className={`${TH} ${NUM}`}>Rate</th><th scope="col" className={`${TH} ${NUM}`}>Withheld €</th><th scope="col" className={TH}>Declare by</th></tr></thead>
                    <tbody className="divide-y">{d.withheld.map((w, i) => <tr key={i}><td className={TD}>{w.supplier}</td><td className={TD}><Link className="underline underline-offset-4" href={`/invoices/${w.invoiceId}`}>{w.number ?? w.invoiceId}</Link></td><td className={`${TD} tabular-nums`}>{w.paidOn ? day(w.paidOn) : <Link className="underline underline-offset-4" href="/payments">Not paid yet</Link>}</td><td className={`${TD} ${NUM}`}>{w.rate === null ? "–" : `${w.rate.toLocaleString("el-GR")}%`}</td><td className={`${TD} ${NUM} font-medium`}>{plainMoney(w.amount)}</td><td className={TD}>{w.by ? <Chip tone={done.has(w.by) ? "good" : w.by < d.today ? "look" : "none"}>{day(w.by)}{done.has(w.by) ? ", declared" : ""}</Chip> : "–"}</td></tr>)}</tbody>
                </table></div> : <p className="p-4 text-slate-600">No approved invoice has withheld tax.</p>}
                {dates.length > 0 && <fieldset className="space-y-2 border-t p-4"><legend className="sr-only">Declarations</legend>{dates.map(x => <label key={x} className="flex items-center gap-3"><input type="checkbox" className="h-5 w-5 accent-primary" checked={set.isPending && set.variables.by === x ? set.variables.done : done.has(x)} onChange={e => set.mutate({ by: x, done: e.target.checked })} /> Declaration until {day(x)}, {money(sum(x))}, is done</label>)}</fieldset>}
            </section>
            {d.check.length > 0 && <section className={CARD}><h2 className="font-semibold">Is the withheld tax missing here?</h2><p className="mt-1 text-slate-600">Other invoices of these suppliers have it.</p><ul className="mt-2 list-disc space-y-1 pl-5">{d.check.map(i => <li key={i.id}><Link className="underline underline-offset-4" href={`/invoices/${i.id}`}>{i.number ?? i.id}</Link>, {i.supplier}, {day(i.date)}</li>)}</ul></section>}
            {d.vat.length > 0 && <section className="rounded-xl border bg-white"><h2 className="px-4 pt-4 font-semibold">VAT of purchases</h2><div className="overflow-x-auto"><table className="w-full min-w-[26rem]">
                <thead className="border-b"><tr><th scope="col" className={TH}>Month</th><th scope="col" className={`${TH} ${NUM}`}>Expenses €</th><th scope="col" className={`${TH} ${NUM}`}>VAT to deduct €</th></tr></thead>
                <tbody className="divide-y">{d.vat.map(v => <tr key={v.month}><td className={TD}>{monthName(v.month)}</td><td className={`${TD} ${NUM}`}>{plainMoney(v.net)}</td><td className={`${TD} ${NUM} font-medium`}>{plainMoney(v.vat)}</td></tr>)}</tbody></table></div></section>}
            <p className="max-w-3xl text-slate-600">The date is the end of the second month after the payment, as <a className="underline underline-offset-4" href="https://www.aade.gr/menoy/hristikoi-odigoi/enarxi-epiheirimatikis-drastiriotitas/ypoboli-diloseon-parakratoymenon-foron" target="_blank" rel="noreferrer">AADE writes</a>. Extensions are not included, so your accountant confirms it. {d.problems > 0 && <><Link className="underline underline-offset-4" href="/ledger">{d.problems} approved {d.problems === 1 ? "invoice is" : "invoices are"} not counted</Link>. </>}Nothing is sent to the tax office.</p>
        </div>
    );
}
