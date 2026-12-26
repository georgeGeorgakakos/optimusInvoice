/** The kind of each expense: one choice gives the myDATA category, the E3 code and the account. */
import { Button } from "@/components/ui/button";
import { download, xlsxBlob } from "@/lib/tableFile";
import { trpc } from "@/lib/trpc";
import type { RouterOutputs } from "@/lib/routerTypes";
import { ACCOUNTS, CATEGORIES, KIND_IDS, KINDS, type KindId, type Plan } from "@shared/kinds";
import { Check, Download } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Link } from "wouter";
import { CARD, Chip, Empty, FIELD, monthName, NoMeaning, NUM, plainMoney, TD, TH, Waiting } from "./parts";

type Item = RouterOutputs["books"]["items"]["items"][number];
const WHY = (i: Item) => i.kindHow === "person" ? "Confirmed" : i.kindHow === "words" ? "Words in the description" : i.kindHow === "meaning" ? `Similar to “${i.kindLike}”` : i.kindHow === "product" ? "In your product list" : i.kindHow === "tax" ? "Has withheld tax" : i.kindHow === "supplier" ? "Like the supplier's other items" : "No suggestion";

export default function Categories() {
    const [month, setMonth] = useState(""), [show, setShow] = useState<"open" | "all">("open"), u = trpc.useUtils(), q = trpc.books.items.useQuery({ month: month || undefined }, { placeholderData: p => p }), plan = trpc.books.plan.useQuery();
    const save = trpc.books.choose.useMutation({ onSettled: () => { void u.books.invalidate(); }, onError: e => { toast.error(e.message); } }), d = q.data, p = plan.data;
    if (!d || !p) return <Waiting of={q.error ? q : plan.error ? plan : q} />;
    if (!d.items.length && !month) return <Empty title="No invoice lines yet">When invoices were read, their lines appear here.</Empty>;
    const done = d.items.filter(i => i.kindHow === "person"), ready = d.items.filter(i => i.kind && i.kindHow !== "person"), none = d.items.filter(i => !i.kind), list = show === "open" ? [...ready, ...none] : d.items;
    const send = (items: Item[], expense: KindId | null) => save.mutate({ items: items.map(({ supplierKey, itemKey, text }) => ({ supplierKey, itemKey, text })), expense });
    const file = () => download(xlsxBlob(["Supplier", "VAT number or key", "Item", "Net", "Kind", "myDATA category", "Category name", "E3 code", "Account", "Confirmed"], d.items.map(i => { const k = i.kind ? p[i.kind] : null; return [i.supplier, i.supplierKey, i.text, i.net / 100, k?.name, k?.category, k ? CATEGORIES[k.category] : "", k?.e3, k?.account, i.kindHow === "person" ? "yes" : "no"]; }), "Categories", [28, 16, 40, 12, 22, 15, 34, 14, 10, 11]), "mydata-categories.xlsx");
    return (
        <div className="space-y-5">
            <dl className="grid gap-3 sm:grid-cols-3">{([["Confirmed", done.length, "text-emerald-800"], ["Suggested, please check", ready.length, "text-orange-800"], ["No suggestion", none.length, ""]] as const).map(([t, n, c]) => <div key={t} className={CARD}><dd className={`text-2xl font-semibold tabular-nums ${c}`}>{n}</dd><dt className="text-slate-600">{t}</dt></div>)}</dl>
            {!d.ready && <NoMeaning what="So some suggestions are missing." />}
            <div className="flex flex-wrap items-end gap-3">
                <label className="text-xs text-slate-600">Month<select className={`${FIELD} w-44`} value={month} onChange={e => setMonth(e.target.value)}><option value="">All months</option>{d.months.map(m => <option key={m} value={m}>{monthName(m)}</option>)}</select></label>
                <label className="text-xs text-slate-600">Show<select className={`${FIELD} w-44`} value={show} onChange={e => setShow(e.target.value as "open")}><option value="open">Not confirmed</option><option value="all">All items</option></select></label>
                <div className="ml-auto flex flex-wrap gap-2">{ready.length > 0 && <Button disabled={save.isPending} onClick={() => { for (const k of new Set(ready.map(i => i.kind!))) send(ready.filter(i => i.kind === k), k); }}><Check className="h-4 w-4" /> Confirm all {ready.length} suggestions</Button>}<Button variant="outline" onClick={file}><Download className="h-4 w-4" /> Excel</Button></div>
            </div>
            {list.length ? <section className="rounded-xl border bg-white"><div className="overflow-x-auto"><table className="w-full min-w-[50rem]">
                <thead className="border-b"><tr><th scope="col" className={TH}>Item</th><th scope="col" className={`${TH} ${NUM}`}>Net €</th><th scope="col" className={TH}>Kind of expense</th><th scope="col" className={TH}>myDATA and E3</th><th scope="col" className={TH}>Why</th></tr></thead>
                <tbody className="divide-y">{list.slice(0, 300).map(i => { const k = i.kind ? p[i.kind] : null; return (
                    <tr key={i.supplierKey + i.itemKey}>
                        <td className={`${TD} max-w-xs`}><Link className="underline underline-offset-4" href={`/invoices/${i.lastInvoice}`}>{i.text}</Link><span className="block text-xs text-slate-600">{i.supplier}{i.count > 1 && `, ${i.count} lines`}</span></td><td className={`${TD} ${NUM}`}>{plainMoney(i.net)}</td>
                        <td className={TD}><div className="flex items-center gap-2"><select aria-label={`Kind of expense for ${i.text}`} className="h-9 w-48 rounded-lg border border-input bg-white px-2" value={i.kind ?? ""} disabled={save.isPending} onChange={e => send([i], (e.target.value || null) as KindId | null)}><option value="">{i.kind ? "Forget the choice" : "Choose"}</option>{KIND_IDS.map(x => <option key={x} value={x}>{KINDS[x].name}</option>)}</select>{i.kind && i.kindHow !== "person" && <Button size="sm" variant="outline" aria-label={`Confirm ${KINDS[i.kind].name} for ${i.text}`} disabled={save.isPending} onClick={() => send([i], i.kind)}><Check className="h-4 w-4" /></Button>}</div></td>
                        <td className={TD}>{k ? <>{k.category} <span className="text-slate-600">{CATEGORIES[k.category]}</span><span className="block text-xs text-slate-600">{k.e3}, account {k.account}</span></> : "–"}</td><td className={TD}><Chip tone={i.kindHow === "person" ? "good" : i.kind ? "look" : "none"}>{WHY(i)}</Chip></td>
                    </tr>); })}</tbody></table></div>{list.length > 300 && <p className="border-t px-4 py-2 text-slate-600">300 of {list.length} items. Choose a month to see fewer.</p>}</section> : <Empty title="Everything is confirmed" />}
            <PlanTable plan={p} />
            <p className="max-w-3xl text-slate-600">A choice is remembered for this item of this supplier. The app sends nothing to myDATA: give the Excel file to your accountant, or use the codes in your ERP. Codes: <a className="underline underline-offset-4" href="https://www.aade.gr/sites/default/files/2026-01/myDATA%20API%20Documentation%20v2.0.1_preofficial_erp.pdf" target="_blank" rel="noreferrer">AADE, myDATA API v2.0.1</a>. Accounts: Law 4308/2014, annex Γ.</p>
        </div>
    );
}

/** The accountant's table: which codes belong to a kind of expense. */
function PlanTable({ plan }: { plan: Plan }) {
    const [p, setP] = useState(plan), u = trpc.useUtils(), save = trpc.books.savePlan.useMutation({ onSuccess: () => { toast.success("Saved. The ledger uses it now."); void u.books.invalidate(); }, onError: e => { let m = e.message; try { m = JSON.parse(m)[0].message; } catch { /* plain text */ } toast.error(m); } });
    useEffect(() => setP(plan), [plan]);
    const set = (id: KindId, change: Partial<Plan[KindId]>) => setP(s => ({ ...s, [id]: { ...s[id], ...change } })), cell = "h-9 w-full min-w-0 rounded-lg border border-input px-2 tabular-nums";
    return (
        <details className="rounded-xl border bg-white">
            <summary className="cursor-pointer px-5 py-4 font-semibold">Codes and accounts for each kind of expense</summary>
            <form onSubmit={e => { e.preventDefault(); save.mutate(Object.fromEntries(KIND_IDS.map(id => [id, { category: p[id].category, e3: p[id].e3, account: p[id].account, noVat: !!p[id].noVat }]))); }}>
                <p className="px-5 text-slate-600">For your accountant. The first values are a starting point, not advice.</p>
                <div className="overflow-x-auto"><table className="w-full min-w-[46rem]">
                    <thead className="border-b"><tr><th scope="col" className={TH}>Kind</th><th scope="col" className={TH}>myDATA category</th><th scope="col" className={TH}>E3 code</th><th scope="col" className={TH}>Account</th><th scope="col" className={TH}>VAT can't be deducted</th></tr></thead>
                    <tbody className="divide-y">{KIND_IDS.map(id => <tr key={id}><th scope="row" className={`${TD} text-left font-medium`}>{p[id].name}</th><td className={TD}><input aria-label={`Category for ${p[id].name}`} className={cell} value={p[id].category} onChange={e => set(id, { category: e.target.value })} /></td><td className={TD}><input aria-label={`E3 code for ${p[id].name}`} className={cell} value={p[id].e3} onChange={e => set(id, { e3: e.target.value })} /></td><td className={TD}><input aria-label={`Account for ${p[id].name}`} className={cell} value={p[id].account} onChange={e => set(id, { account: e.target.value })} /><span className="text-xs text-slate-600">{ACCOUNTS[p[id].account] ?? ""}</span></td><td className={TD}><input type="checkbox" aria-label={`VAT of ${p[id].name} can't be deducted`} className="h-5 w-5 accent-primary" checked={!!p[id].noVat} onChange={e => set(id, { noVat: e.target.checked })} /></td></tr>)}</tbody>
                </table></div>
                <div className="border-t p-4"><Button disabled={save.isPending || JSON.stringify(p) === JSON.stringify(plan)}>Save</Button></div>
            </form>
        </details>
    );
}
