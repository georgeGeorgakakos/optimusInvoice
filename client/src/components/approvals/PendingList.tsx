/** PendingList.tsx — invoices that wait for approval: decide one, or approve many at once. */
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { RouterOutputs } from "@/lib/routerTypes";
import { trpc } from "@/lib/trpc";
import { CheckCheck, CheckCircle2, Eye, Loader2, XCircle } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Link } from "wouter";

type Row = RouterOutputs["approvals"]["pending"][number];
const GROUP = 10;
const money = (n: number, c: string) => { try { return n.toLocaleString("el-GR", { style: "currency", currency: c }); } catch { return `${n.toLocaleString("el-GR")} ${c}`; } };
const day = (d: string | null) => d?.split("-").reverse().join("/");
const nameOf = (r: Row) => r.number ?? `Invoice #${r.invoiceId}`;
/** Nothing to look at first. Lines without a product don't stop an approval, as before. */
const ready = (r: Row) => !r.open.length && !r.duplicateOf;

export default function PendingList({ rows, clerk, onDecide }: { rows: Row[]; clerk: { ask: boolean; name: string; setName: (n: string) => void }; onDecide: (r: Row, action: "approved" | "rejected") => void }) {
    const u = trpc.useUtils(), approve = trpc.approvals.approveMany.useMutation();
    const [picked, setPicked] = useState<Set<number>>(new Set()), [find, setFind] = useState(""), [asking, setAsking] = useState(false), [comment, setComment] = useState("");
    const [at, setAt] = useState<{ done: number; of: number } | null>(null), [result, setResult] = useState<{ approved: number; skipped: { name: string; id: number; why: string }[] } | null>(null);
    const shown = useMemo(() => { const f = find.trim().toLowerCase(); return f ? rows.filter(r => [r.number, r.supplier, String(r.invoiceId)].some(v => v?.toLowerCase().includes(f))) : rows; }, [rows, find]);
    const chosen = rows.filter(r => picked.has(r.invoiceId)), fine = shown.filter(ready), check = chosen.filter(r => !ready(r));
    const sums = [...chosen.reduce((m, r) => (r.total === null ? m : m.set(r.currency, (m.get(r.currency) ?? 0) + (r.documentType === "credit_note" ? -1 : 1) * r.total)), new Map<string, number>())].map(([c, n]) => money(n, c)).join(" + ");
    const flip = (id: number) => setPicked(p => { const n = new Set(p); if (!n.delete(id)) n.add(id); return n; }), all = shown.length > 0 && shown.every(r => picked.has(r.invoiceId));
    const run = async () => {
        const ids = chosen.map(r => r.invoiceId), names = new Map(rows.map(r => [r.invoiceId, nameOf(r)])), out = { approved: 0, skipped: [] as { name: string; id: number; why: string }[] };
        try {
            for (let i = 0; i < ids.length; i += GROUP) {
                setAt({ done: i, of: ids.length });
                const r = await approve.mutateAsync({ invoiceIds: ids.slice(i, i + GROUP), clerk: clerk.name || undefined, comment });
                out.approved += r.approved.length; out.skipped.push(...r.skipped.map(s => ({ id: s.invoiceId, name: names.get(s.invoiceId) ?? `#${s.invoiceId}`, why: s.why })));
            }
            if (!out.skipped.length) { toast.success(`${out.approved} invoice${out.approved === 1 ? "" : "s"} approved`); setAsking(false); } else setResult(out);
        } catch (e: any) { toast.error(`Stopped after ${out.approved} of ${ids.length}: ${e.message}`); setAsking(false); }
        setAt(null); setPicked(new Set()); setComment(""); void u.approvals.invalidate(); void u.notifications.invalidate();
    };
    const close = () => { if (!at) { setAsking(false); setResult(null); } };
    return (
        <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-3 text-sm">
                <label className="flex cursor-pointer items-center gap-2 px-1"><input type="checkbox" className="h-4 w-4 accent-emerald-600" checked={all} ref={e => { if (e) e.indeterminate = !all && picked.size > 0; }} onChange={() => setPicked(all ? new Set() : new Set(shown.map(r => r.invoiceId)))} />All</label>
                {fine.length > 0 && fine.length < shown.length && <Button size="sm" variant="outline" onClick={() => setPicked(new Set(fine.map(r => r.invoiceId)))}>Select the {fine.length} without open points</Button>}
                <Input aria-label="Search the pending invoices" placeholder="Supplier or number" className="h-8 w-44" value={find} onChange={e => setFind(e.target.value)} />
                <span className="ml-auto text-slate-600" aria-live="polite">{chosen.length ? `${chosen.length} selected${sums ? `, ${sums}` : ""}` : `${rows.length} waiting`}</span>
                <Button size="sm" className="bg-emerald-600 text-white hover:bg-emerald-700" disabled={!chosen.length} onClick={() => setAsking(true)}><CheckCheck className="h-4 w-4" /> Approve {chosen.length > 1 ? `${chosen.length} invoices` : "selected"}</Button>
            </div>
            {!shown.length && <p className="rounded-xl border border-dashed bg-white p-6 text-center text-sm text-slate-600">No waiting invoice matches.</p>}
            <ul className="space-y-2">{shown.map(r => (
                <li key={r.invoiceId} className={`flex flex-wrap items-start gap-x-3 gap-y-2 rounded-xl border bg-white p-4 ${picked.has(r.invoiceId) ? "border-emerald-500" : "border-slate-200"}`}>
                    <input type="checkbox" aria-label={`Select ${nameOf(r)}`} className="mt-1 h-4 w-4 accent-emerald-600" checked={picked.has(r.invoiceId)} onChange={() => flip(r.invoiceId)} />
                    <div className="min-w-0 flex-1 basis-56 text-sm">
                        <p><span className="font-semibold text-slate-900">{nameOf(r)}</span>{r.date && <span className="text-slate-600">, {day(r.date)}</span>}{r.documentType !== "invoice" && <span className="ml-2 rounded border px-1.5 text-xs text-slate-700">{r.documentType.replace("_", " ")}</span>}</p>
                        <p className="truncate text-slate-600">{r.supplier ?? "Unknown supplier"}</p>
                        {r.duplicateOf && <p className="mt-1 text-orange-800">The same invoice was already approved: <Link className="underline" href={`/invoices/${r.duplicateOf}`}>#{r.duplicateOf}</Link></p>}
                        {r.open.length > 0 && <p className="mt-1 text-orange-800">{r.open.slice(0, 3).join(". ")}{r.open.length > 3 && `, and ${r.open.length - 3} more`}</p>}
                        {r.unmatched > 0 && <p className="mt-1 text-slate-600">{r.unmatched} line{r.unmatched === 1 ? "" : "s"} without a product</p>}
                        {r.comment && <p className="mt-1 italic text-slate-600">“{r.comment}”</p>}
                    </div>
                    <p className="ml-auto whitespace-nowrap pt-0.5 text-sm font-semibold tabular-nums">{r.total === null ? "no total" : money(r.total, r.currency)}</p>
                    <div className="flex shrink-0 gap-2">
                        <Button asChild variant="outline" size="sm"><Link href={`/invoices/${r.invoiceId}`}><Eye className="h-3.5 w-3.5" /> View</Link></Button>
                        <Button size="sm" className="bg-emerald-600 text-white hover:bg-emerald-700" onClick={() => onDecide(r, "approved")}><CheckCircle2 className="h-3.5 w-3.5" /> Approve</Button>
                        <Button variant="outline" size="sm" className="border-red-200 text-red-700 hover:bg-red-50" onClick={() => onDecide(r, "rejected")}><XCircle className="h-3.5 w-3.5" /> Reject</Button>
                    </div>
                </li>))}</ul>
            <Dialog open={asking} onOpenChange={o => { if (!o) close(); }}>
                <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
                    {result ? <>
                        <DialogHeader><DialogTitle>{result.approved} approved, {result.skipped.length} not</DialogTitle><DialogDescription>These still wait. Open them, or approve them one by one.</DialogDescription></DialogHeader>
                        <ul className="divide-y text-sm">{result.skipped.map(s => <li key={s.id} className="py-2"><Link className="font-medium underline" href={`/invoices/${s.id}`}>{s.name}</Link><span className="block text-slate-600">{s.why}</span></li>)}</ul>
                        <DialogFooter><Button onClick={close}>Close</Button></DialogFooter></>
                    : <>
                        <DialogHeader><DialogTitle>Approve {chosen.length || at?.of} invoice{(chosen.length || at?.of) === 1 ? "" : "s"}?</DialogTitle><DialogDescription>{sums && `Together ${sums}. `}Approved invoices are completed, and shared with your other locations. An invoice that was already approved is left out.</DialogDescription></DialogHeader>
                        {check.length > 0 && !at && <div role="alert" className="rounded-lg bg-orange-50 p-3 text-sm text-orange-950"><p className="font-medium">{check.length} of them {check.length === 1 ? "has" : "have"} open points:</p><ul className="mt-1 max-h-36 list-disc overflow-y-auto pl-5">{check.map(r => <li key={r.invoiceId}>{nameOf(r)}: {r.duplicateOf ? "already approved" : r.open.slice(0, 2).join(", ")}</li>)}</ul><Button size="sm" variant="outline" className="mt-2" disabled={check.length === chosen.length} onClick={() => setPicked(new Set(chosen.filter(ready).map(r => r.invoiceId)))}>Leave {check.length === 1 ? "it" : "them"} out</Button></div>}
                        {clerk.ask && <label className="block text-sm font-medium">Your name<Input className="mt-1" maxLength={100} autoComplete="name" value={clerk.name} onChange={e => clerk.setName(e.target.value)} /></label>}
                        <label className="block text-sm font-medium">Comment (optional)<Input className="mt-1" maxLength={2000} value={comment} onChange={e => setComment(e.target.value)} /></label>
                        {at && <div><div className="h-2 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuemin={0} aria-valuemax={at.of} aria-valuenow={at.done} aria-label="Approving"><div className="h-full rounded-full bg-emerald-600 transition-[width]" style={{ width: `${(100 * at.done) / at.of}%` }} /></div><p className="mt-1 text-sm text-slate-600">{at.done} of {at.of}</p></div>}
                        <DialogFooter><Button variant="outline" disabled={!!at} onClick={close}>Cancel</Button><Button className="bg-emerald-600 text-white hover:bg-emerald-700" disabled={!!at || !chosen.length || (clerk.ask && !clerk.name.trim())} onClick={() => void run()}>{at ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCheck className="h-4 w-4" />} Approve {chosen.length}</Button></DialogFooter></>}
                </DialogContent>
            </Dialog>
        </div>
    );
}
