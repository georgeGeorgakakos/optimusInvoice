/** Suppliers that send an invoice at a regular distance, and the months without one. */
import { Button } from "@/components/ui/button";
import { trpc } from "@/lib/trpc";
import { addMonths } from "@shared/books";
import { CARD, Chip, day, Empty, money, monthName, NUM, plainMoney, TD, TH, Waiting } from "./parts";

export default function Missing() {
    const u = trpc.useUtils(), q = trpc.books.missing.useQuery(), d = q.data, set = trpc.books.notExpected.useMutation({ onSuccess: () => { void u.books.missing.invalidate(); } });
    if (!d) return <Waiting of={q} />;
    if (!d.suppliers.length) return <Empty title="No regular supplier yet">A supplier is regular after four invoices at the same distance, for example one each month. Then the app notices when one is missing.</Empty>;
    const gone = d.suppliers.flatMap(s => s.missing.map(m => ({ s, ...m }))).sort((a, b) => b.month.localeCompare(a.month)), open = gone.filter(m => !m.off), off = gone.filter(m => m.off), ended = d.suppliers.filter(s => s.ended), months = Array.from({ length: 6 }, (_, i) => addMonths(d.today.slice(0, 7), i - 5));
    return (
        <div className="space-y-5" data-testid="missing">
            {!open.length && !ended.length && <Empty title="Nothing is missing">Every regular supplier sent its invoice.</Empty>}
            {open.map(m => <section key={m.s.supplierKey + m.month} className={`${CARD} flex flex-wrap items-center justify-between gap-4 border-2 border-orange-700`}>
                <div className="min-w-0"><h2 className="text-base font-semibold">{m.s.supplier}: nothing for {monthName(m.month)}</h2><p className="text-slate-600">{m.at ? `But it arrived at ${m.at}.` : `It is usually dated around day ${m.s.day} of the month, for about ${money(m.s.usual)}.`}</p></div>
                <Button variant="outline" disabled={set.isPending} onClick={() => set.mutate({ key: m.s.supplierKey, month: m.month, off: true })}>Not expected</Button>
            </section>)}
            {ended.map(s => <section key={s.supplierKey} className={`${CARD} flex flex-wrap items-center justify-between gap-4`}><div><h2 className="text-base font-semibold">{s.supplier}: nothing since {monthName(s.last)}</h2><p className="text-slate-600">Did the contract end?</p></div><Button variant="outline" disabled={set.isPending} onClick={() => set.mutate({ key: s.supplierKey, month: "ended", off: true })}>Yes, it ended</Button></section>)}
            <section className="rounded-xl border bg-white"><h2 className="px-4 pt-4 font-semibold">Regular suppliers</h2><div className="overflow-x-auto"><table className="w-full min-w-[46rem]">
                <thead className="border-b"><tr><th scope="col" className={TH}>Supplier</th>{months.map(m => <th key={m} scope="col" className={`${TH} ${NUM}`}>{monthName(m, true)}</th>)}</tr></thead>
                <tbody className="divide-y">{d.suppliers.map(s => <tr key={s.supplierKey}><th scope="row" className={`${TD} text-left font-medium`}>{s.supplier}<span className="block text-xs font-normal text-slate-600">{s.every === 1 ? "Each month" : `Every ${s.every} months`}</span></th>{months.map(m => { const miss = s.missing.find(x => x.month === m); return <td key={m} className={`${TD} ${NUM}`}>{s.months[m] !== undefined ? plainMoney(s.months[m]) : miss && !miss.off ? <Chip tone="look">Missing</Chip> : s.expected?.month === m ? <Chip tone="info">By {day(s.expected.by).slice(0, 5)}</Chip> : "–"}</td>; })}</tr>)}</tbody>
            </table></div></section>
            {off.length > 0 && <details className="text-slate-600"><summary className="cursor-pointer">{off.length} marked as not expected</summary><ul className="mt-2 space-y-1">{off.map(m => <li key={m.s.supplierKey + m.month}>{m.s.supplier}, {monthName(m.month)} <Button size="sm" variant="link" onClick={() => set.mutate({ key: m.s.supplierKey, month: m.month, off: false })}>Expect it again</Button></li>)}</ul></details>}
            <p className="max-w-3xl text-slate-600">Only the dates of your invoices are used. Suppliers that send several invoices a month are left out, because a missing one can't be noticed. For those, compare their statement in <a className="underline underline-offset-4" href="/ledger?tab=suppliers">Supplier accounts</a>.</p>
        </div>
    );
}
