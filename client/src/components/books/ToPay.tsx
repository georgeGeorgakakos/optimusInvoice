/** Open invoices with their due dates, the cost of the next weeks, and the payments that were entered. */
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { download, xlsxBlob } from "@/lib/tableFile";
import { trpc } from "@/lib/trpc";
import type { RouterOutputs } from "@/lib/routerTypes";
import { Download } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Link } from "wouter";
import { CARD, Chip, day, Empty, FIELD, money, NUM, TD, TH, toCents, Waiting } from "./parts";

type Data = RouterOutputs["books"]["payments"];
type Open = Data["open"][number];
const BASIS = { person: "Entered by you", printed: "Printed on the invoice", terms: "Printed terms", supplier: "Agreed days", usual: "Usual days of this supplier", cash: "Cash or card" } as const;

export default function ToPay() {
    const u = trpc.useUtils(), q = trpc.books.payments.useQuery(undefined, { refetchInterval: s => (s.state.data?.unread ? 5000 : false) }), d = q.data, changed = () => { void u.books.invalidate(); };
    const [chosen, setChosen] = useState<number[]>([]), [paying, setPaying] = useState<Open[] | null>(null), [due, setDue] = useState<Open | null>(null);
    const undo = trpc.books.undoPayment.useMutation({ onSuccess: () => { toast.success("The payment was removed"); changed(); }, onError: e => { toast.error(e.message); } });
    if (!d) return <Waiting of={q} />;
    if (!d.open.length && !d.done.length) return <Empty title="Nothing to pay">Approved invoices appear here with their due date. {d.waiting > 0 && <Link className="underline underline-offset-4" href="/approvals">{d.waiting} {d.waiting === 1 ? "invoice waits" : "invoices wait"} for approval</Link>}</Empty>;
    const most = Math.max(1, ...d.weeks.map(w => w.amount)), next = d.weeks.reduce((n, w) => n + w.amount, 0), late = d.weeks.reduce((n, w) => n + w.late, 0), marked = d.open.filter(o => chosen.includes(o.id)), credits = d.open.filter(o => o.left < 0 && o.currency === "EUR").reduce((n, o) => n - o.left, 0);
    const file = () => download(xlsxBlob(["Supplier", "Invoice", "Date", "Due", "To pay", "Currency", "IBAN as printed on the invoice"], (marked.length ? marked : d.open.filter(o => o.left > 0)).map(o => [o.supplier, o.number, day(o.date), day(o.due.date), o.left / 100, o.currency, o.iban]), "To pay", [32, 16, 12, 12, 12, 9, 32]), "to-pay.xlsx");
    return (
        <div className="space-y-5">
            <section className={`${CARD} space-y-5`} data-testid="weeks">
                <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-semibold">{money(next)} in the next four weeks</h2>{late > 0 && <Chip tone="look">{money(late)} of it is late</Chip>}</div>
                <ol className="flex items-end gap-2 sm:gap-3">{d.weeks.map((w, i) => (
                    <li key={w.from} className="flex min-w-0 flex-1 flex-col gap-1.5"><span className="text-xs font-medium tabular-nums sm:text-sm">{money(w.amount)}</span>
                        <span aria-hidden className="flex h-28 flex-col justify-end"><span className="block rounded-t bg-orange-700" style={{ height: `${(100 * w.late) / most}%` }} /><span className={`block bg-primary ${w.late ? "" : "rounded-t"}`} style={{ height: `${Math.max(w.amount ? 0 : 1, (100 * (w.amount - w.late)) / most)}%` }} /></span>
                        <span className="text-xs text-slate-600">{i ? `From ${day(w.from).slice(0, 5)}` : `Until ${day(w.to).slice(0, 5)}`}</span></li>
                ))}</ol>
                <p className="text-slate-600">{[d.later > 0 && `${money(d.later)} later`, d.undated > 0 && `${money(d.undated)} without a due date`, credits > 0 && `${money(credits)} in credit notes that you can use`].filter(Boolean).join(", ")}</p>
            </section>
            {d.unread > 0 && <p className="text-slate-600">Looking for due dates in {d.unread} more {d.unread === 1 ? "invoice" : "invoices"}.</p>}
            {d.open.length > 0 && <section className="rounded-xl border bg-white">
                <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"><h2 className="font-semibold">Open invoices</h2><div className="flex flex-wrap gap-2">{marked.length > 0 && <Button size="sm" onClick={() => setPaying(marked)}>Mark {marked.length} as paid</Button>}<Button size="sm" variant="outline" onClick={file}><Download className="h-4 w-4" /> Excel{marked.length ? ` (${marked.length})` : ""}</Button></div></div>
                <div className="relative overflow-x-auto"><table className="w-full min-w-[46rem]" data-testid="open">
                    <thead className="border-y"><tr><th scope="col" className={`${TH} w-10`}><input type="checkbox" aria-label="Choose all" className="h-4 w-4 accent-primary" checked={marked.length === d.open.length} onChange={e => setChosen(e.target.checked ? d.open.map(o => o.id) : [])} /></th><th scope="col" className={TH}>Supplier</th><th scope="col" className={TH}>Invoice</th><th scope="col" className={TH}>Due</th><th scope="col" className={`${TH} ${NUM}`}>To pay</th><th scope="col" className={TH}><span className="sr-only">Actions</span></th></tr></thead>
                    <tbody className="divide-y">{d.open.map(o => (
                        <tr key={o.id}><td className={TD}><input type="checkbox" aria-label={`Choose ${o.number ?? o.id}`} className="h-4 w-4 accent-primary" checked={chosen.includes(o.id)} onChange={e => setChosen(c => (e.target.checked ? [...c, o.id] : c.filter(x => x !== o.id)))} /></td>
                            <td className={TD}>{o.supplier}</td><td className={TD}><Link className="underline underline-offset-4" href={`/invoices/${o.id}`}>{o.number ?? `Invoice ${o.id}`}</Link><span className="block text-xs text-slate-600">{day(o.date)}{o.credit && ", credit note"}</span></td>
                            <td className={TD}>{o.credit ? "–" : <button type="button" className="text-left hover:underline" onClick={() => setDue(o)} aria-label={`Change the due date of ${o.number ?? o.id}`}>{o.late ? <Chip tone="look">{day(o.due.date)}, {o.late} {o.late === 1 ? "day" : "days"} late</Chip> : <span className="tabular-nums underline decoration-dotted underline-offset-4">{o.due.date ? day(o.due.date) : "Enter a date"}</span>}<span className="block text-xs text-slate-600">{o.due.basis ? BASIS[o.due.basis] : "Not printed, or a scan"}</span></button>}</td>
                            <td className={`${TD} ${NUM} font-medium`}>{money(o.left, o.currency)}{o.paid !== 0 && <span className="block text-xs font-normal text-slate-600">of {money(o.payable, o.currency)}</span>}</td><td className={`${TD} text-right`}><Button size="sm" variant="outline" onClick={() => setPaying([o])}>{o.credit ? "Refunded" : "Paid"}</Button></td></tr>
                    ))}</tbody></table></div>
            </section>}
            {d.done.length > 0 && <details className="rounded-xl border bg-white"><summary className="cursor-pointer px-5 py-4 font-semibold">Payments entered ({d.done.length === 100 ? "the newest 100" : d.done.length})</summary><ul className="divide-y border-t">{d.done.map(p => <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-2.5"><span>{day(p.date)}, <Link className="underline underline-offset-4" href={`/invoices/${p.invoiceId}`}>{p.number ?? p.invoiceId}</Link>, {p.supplier}{p.how === "cash" ? ", cash" : ""}</span><span className="flex items-center gap-3"><span className="font-medium tabular-nums">{money(p.amount, p.currency)}</span><Button size="sm" variant="ghost" disabled={undo.isPending} onClick={() => undo.mutate({ id: p.id })}>Remove</Button></span></li>)}</ul></details>}
            <p className="max-w-3xl text-slate-600">The app makes no payments. You pay at your bank and enter it here. Before you use an IBAN from an invoice for the first time, check it with the supplier by phone.</p>
            {paying && <Pay list={paying} today={d.today} onClose={ok => { setPaying(null); if (ok) { setChosen([]); changed(); } }} />}
            {due && <DueDate of={due} onClose={ok => { setDue(null); if (ok) changed(); }} />}
        </div>
    );
}

function Pay({ list, today, onClose }: { list: Open[]; today: string; onClose: (ok: boolean) => void }) {
    const one = list.length === 1 ? list[0] : null, left = Math.abs(one?.left ?? 0), [paidOn, setDate] = useState(today), [how, setHow] = useState<"bank" | "cash">("bank"), [amount, setAmount] = useState((left / 100).toFixed(2).replace(".", ","));
    const cents = toCents(amount), wrong = one && (cents === null || cents <= 0 || cents > left), pay = trpc.books.pay.useMutation({ onSuccess: r => { toast.success(r.saved === 1 ? "Payment saved" : `${r.saved} payments saved`); onClose(true); }, onError: e => { toast.error(e.message); } });
    return (
        <Dialog open onOpenChange={o => !o && onClose(false)}><DialogContent>
            <DialogHeader><DialogTitle>{one ? `${one.credit ? "Refund for" : "Payment of"} ${one.number ?? "the invoice"}` : `Mark ${list.length} invoices as paid`}</DialogTitle><DialogDescription>{one ? one.supplier : "Each one with its full open amount."}</DialogDescription></DialogHeader>
            <form className="space-y-4 text-sm" onSubmit={e => { e.preventDefault(); pay.mutate({ invoices: list.map(o => o.id), paidOn, how, ...(one ? { cents: cents! } : {}) }); }}>
                <label className="block text-slate-600">Paid on<input type="date" required max={today} className={FIELD} value={paidOn} onChange={e => setDate(e.target.value)} /></label>
                {one && <label className="block text-slate-600">Amount in {one.currency}<input inputMode="decimal" className={FIELD} value={amount} aria-invalid={!!wrong} onChange={e => setAmount(e.target.value)} />{wrong && <span role="alert" className="text-red-700">Enter an amount up to {money(left, one.currency)}</span>}</label>}
                <fieldset className="flex gap-5"><legend className="mb-1 text-slate-600">Paid from</legend>{([["bank", "Bank"], ["cash", "Cash"]] as const).map(([v, t]) => <label key={v} className="flex items-center gap-2"><input type="radio" name="how" className="h-4 w-4 accent-primary" checked={how === v} onChange={() => setHow(v)} /> {t}</label>)}</fieldset>
                <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={() => onClose(false)}>Cancel</Button><Button disabled={!!wrong || pay.isPending}>Save</Button></div>
            </form>
        </DialogContent></Dialog>
    );
}
function DueDate({ of, onClose }: { of: Open; onClose: (ok: boolean) => void }) {
    const [date, setDate] = useState(of.due.date ?? ""), save = trpc.books.setDue.useMutation({ onSuccess: () => onClose(true), onError: e => { toast.error(e.message); } });
    return (
        <Dialog open onOpenChange={o => !o && onClose(false)}><DialogContent>
            <DialogHeader><DialogTitle>Due date of {of.number ?? "the invoice"}</DialogTitle><DialogDescription>{of.supplier}, issued on {day(of.date)}</DialogDescription></DialogHeader>
            <form className="space-y-4 text-sm" onSubmit={e => { e.preventDefault(); save.mutate({ invoiceId: of.id, date }); }}>
                <label className="block text-slate-600">To pay by<input type="date" required className={FIELD} value={date} onChange={e => setDate(e.target.value)} /></label>
                <div className="flex flex-wrap justify-end gap-2">{of.due.basis === "person" && <Button type="button" variant="ghost" onClick={() => save.mutate({ invoiceId: of.id, date: null })}>Use the date that was read</Button>}<Button type="button" variant="outline" onClick={() => onClose(false)}>Cancel</Button><Button disabled={!date || save.isPending}>Save</Button></div>
            </form>
        </DialogContent></Dialog>
    );
}
