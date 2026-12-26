/** What is owed to each supplier, and the comparison with the statement that the supplier sends. */
import { Button } from "@/components/ui/button";
import { guessColumns, readTable } from "@/lib/tableFile";
import { trpc } from "@/lib/trpc";
import type { RouterOutputs } from "@/lib/routerTypes";
import type { StatementRow } from "@shared/books";
import { FileUp, Loader2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Link, useLocation } from "wouter";
import { CARD, Chip, day, Empty, FIELD, money, Note, NUM, plainMoney, TD, TH, Waiting } from "./parts";

export default function Suppliers({ chosen }: { chosen: string | null }) {
    const q = trpc.books.supplierList.useQuery(), [, go] = useLocation(), [text, setText] = useState("");
    if (!q.data) return <Waiting of={q} />;
    if (!q.data.length) return <Empty title="No supplier yet">Suppliers appear here after their first invoice was read.</Empty>;
    const key = chosen ?? q.data[0].key, norm = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase(), list = q.data.filter(s => norm(`${s.name} ${s.vat ?? ""}`).includes(norm(text)));
    return (
        <div className="grid items-start gap-5 lg:grid-cols-[17rem_minmax(0,1fr)]">
            <section className="rounded-xl border bg-white">
                <label className="block border-b p-3"><span className="sr-only">Search a supplier</span><input className="h-10 w-full rounded-lg border border-input px-3" placeholder="Search a supplier" value={text} onChange={e => setText(e.target.value)} /></label>
                <ul className="max-h-[34rem] overflow-y-auto p-1.5">{list.map(s => (
                    <li key={s.key}><button type="button" aria-current={s.key === key ? "true" : undefined} onClick={() => go(`/ledger?tab=suppliers&supplier=${encodeURIComponent(s.key)}`)} className={`flex w-full justify-between gap-3 rounded-lg px-3 py-2.5 text-left ${s.key === key ? "bg-primary/10 font-medium" : "hover:bg-slate-50"}`}><span className="min-w-0 break-words">{s.name}</span><span className="shrink-0 tabular-nums">{s.balance ? money(s.balance) : "–"}</span></button></li>
                ))}</ul>
                {!list.length && <p className="p-4 text-slate-600">No supplier has this name.</p>}
            </section>
            <Account key={key} of={key} />
        </div>
    );
}

const NAMES = { date: ["ημερομηνία", "ημ/νία", "ημνια", "date"], document: ["παραστατικό", "αριθμός παραστατικού", "αριθμός", "αιτιολογία", "περιγραφή", "document", "number", "description", "reference"], debit: ["χρέωση", "χρεώσεις", "debit"], credit: ["πίστωση", "πιστώσεις", "credit"], balance: ["υπόλοιπο", "balance"] };
/** Excel saves days as numbers, counted from 30 December 1899. */
function asDay(t: string): string | null {
    const s = t.trim(), n = /^\d{5}(\.\d+)?$/.test(s) ? Number(s) : 0;
    if (n > 40000 && n < 60000) return new Date(Date.UTC(1899, 11, 30) + Math.floor(n) * 86400000).toISOString().slice(0, 10);
    const m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s), g = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4}|\d{2})/.exec(s), [y, mo, d] = m ? [m[1], m[2], m[3]] : g ? [g[3].length === 2 ? `20${g[3]}` : g[3], g[2], g[1]] : ["", "", ""];
    return y && +mo >= 1 && +mo <= 12 && +d >= 1 && +d <= 31 ? `${y}-${mo.padStart(2, "0")}-${d.padStart(2, "0")}` : null;
}
function asCents(t: string): number {
    let s = t.replace(/[\s€]/g, ""); const minus = /^-|-$|^\(/.test(s); s = s.replace(/[-()]/g, "");
    if (!s) return 0;
    const at = Math.max(s.lastIndexOf(","), s.lastIndexOf(".")), decimals = at >= 0 && (s.length - at - 1 !== 3 || s.includes(",") && s.includes("."));
    const n = Number(decimals ? `${s.slice(0, at).replace(/[.,]/g, "")}.${s.slice(at + 1)}` : s.replace(/[.,]/g, ""));
    return Number.isFinite(n) ? Math.round(n * 100) * (minus ? -1 : 1) : 0;
}
async function fromTable(file: File): Promise<StatementRow[]> {
    const t = await readTable(file), c = guessColumns(t.headers, NAMES);
    if (c.date === undefined || c.debit === undefined || c.credit === undefined) throw new Error("The file needs the columns Date, Debit and Credit (Ημερομηνία, Χρέωση, Πίστωση).");
    return t.rows.flatMap(r => {
        const at = (i: number | undefined) => (i === undefined ? "" : (r.cells[i] ?? "")), date = asDay(at(c.date)), document = at(c.document).trim(), debit = asCents(at(c.debit)), credit = asCents(at(c.credit)), opening = /μεταφορ|opening|προηγ/i.test(document.normalize("NFD").replace(/[\u0300-\u036f]/g, ""));
        return (date || opening) && (debit || credit) ? [{ date: opening ? null : date, document: document.slice(0, 400), debit, credit, balance: c.balance === undefined || !at(c.balance).trim() ? null : asCents(at(c.balance)) }] : [];
    });
}

type Data = RouterOutputs["books"]["supplier"];
function Account({ of }: { of: string }) {
    const u = trpc.useUtils(), q = trpc.books.supplier.useQuery({ key: of }), d = q.data, pick = useRef<HTMLInputElement>(null), [busy, setBusy] = useState(false);
    const read = trpc.books.readStatement.useMutation(), save = trpc.books.saveStatement.useMutation(), changed = () => { void u.books.invalidate(); };
    const remove = trpc.books.removeStatement.useMutation({ onSuccess: changed }), setDays = trpc.books.setDays.useMutation({ onSuccess: () => { toast.success("Saved. Open invoices without a printed date use it."); changed(); }, onError: e => { toast.error(e.message); } });
    const [days, setDaysText] = useState(""); useEffect(() => setDaysText(d?.days == null ? "" : String(d.days)), [d?.days]);
    const open = async (file: File) => {
        setBusy(true);
        try {
            let rows: StatementRow[];
            if (/\.pdf$/i.test(file.name) || file.type === "application/pdf") {
                const b = new Uint8Array(await file.arrayBuffer()); let s = ""; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768));
                const got = await read.mutateAsync({ pdf: btoa(s) });
                if (d?.vat && got.vats.length && !got.vats.includes(d.vat)) toast.warning(`The VAT number ${d.vat} is not in this file. Is it the statement of ${d.name}?`);
                rows = got.rows;
            } else rows = await fromTable(file);
            if (!rows.some(r => r.date)) throw new Error("No row with a date and an amount was found.");
            await save.mutateAsync({ key: of, name: file.name.slice(0, 200), rows }); changed();
        } catch (e: any) { toast.error(e?.message ?? "The file could not be read."); } finally { setBusy(false); }
    };
    if (!d) return <Waiting of={q} />;
    const s = d.statement;
    return (
        <div className="min-w-0 space-y-5" data-testid="account">
            <section className={`${CARD} flex flex-wrap items-start justify-between gap-5`}>
                <div className="min-w-0"><h2 className="text-lg font-semibold">{d.name}</h2><p className="text-slate-600">{!d.vat ? "The VAT number was not read" : d.name.endsWith(d.vat) ? "The name was not read" : `ΑΦΜ ${d.vat}`}</p></div>
                <div><p className="text-slate-600">You owe</p><p className="text-2xl font-semibold tabular-nums">{money(d.balance)}</p></div>
                {d.canSetDays && <form className="flex items-end gap-2" onSubmit={e => { e.preventDefault(); setDays.mutate({ key: of, days: days === "" ? null : Number(days) }); }}>
                    <label className="text-xs text-slate-600">Days until payment<input type="number" min={0} max={365} className={`${FIELD} w-28`} value={days} onChange={e => setDaysText(e.target.value)} placeholder="Not set" /></label>
                    <Button variant="outline" className="h-10" disabled={setDays.isPending || days === (d.days === null ? "" : String(d.days))}>Save</Button>
                </form>}
                <div className="space-y-2">
                    <input ref={pick} type="file" className="sr-only" accept=".pdf,.xlsx,.csv" aria-label="Statement of the supplier" onChange={e => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void open(f); }} />
                    <Button disabled={busy} onClick={() => pick.current?.click()}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileUp className="h-4 w-4" />} Read their statement</Button>
                    <p className="text-xs text-slate-600">PDF with text, Excel or CSV</p>
                </div>
            </section>
            {d.left > 0 && <Note>{d.left} {d.left === 1 ? "invoice is" : "invoices are"} not included, because the date or the amounts are missing, or they are not in euro.</Note>}
            {s && (s.compared ? <Compared d={d} s={s as any} onRemove={() => remove.mutate({ key: of })} /> : <Note>The saved statement has no rows with a date.</Note>)}
            <section className="rounded-xl border bg-white">
                <h3 className="px-4 pt-4 font-semibold">Invoices and payments</h3>
                <div className="overflow-x-auto"><table className="w-full min-w-[34rem]">
                    <thead className="border-b"><tr><th scope="col" className={TH}>Date</th><th scope="col" className={TH}>Document</th><th scope="col" className={`${TH} ${NUM}`}>Invoice €</th><th scope="col" className={`${TH} ${NUM}`}>Paid €</th><th scope="col" className={`${TH} ${NUM}`}>Balance €</th></tr></thead>
                    <tbody className="divide-y">{d.rows.map((r, i) => (
                        <tr key={i} className={r.approved ? "" : "text-slate-500"}><td className={`${TD} tabular-nums`}>{day(r.date)}</td><td className={TD}><Link className="underline underline-offset-4" href={`/invoices/${r.invoiceId}`}>{r.document}</Link>{r.kind === "payment" ? ", payment" : r.kind === "credit_note" ? ", credit note" : ""}{!r.approved && <span className="ml-2"><Chip tone="info">Waits for approval, not counted</Chip></span>}</td>
                            <td className={`${TD} ${NUM}`}>{r.kind !== "payment" && plainMoney(r.amount)}</td><td className={`${TD} ${NUM}`}>{r.kind === "payment" && plainMoney(-r.amount)}</td><td className={`${TD} ${NUM} font-medium`}>{plainMoney(r.balance)}</td></tr>
                    ))}</tbody></table></div>
            </section>
        </div>
    );
}

const STATE = { same: ["The same", "good"], amount: ["Another amount", "look"], theirs: ["Only on their statement", "look"], ours: ["Only here", "look"], waiting: ["Not approved yet", "info"] } as const;
function Compared({ d, s, onRemove }: { d: Data; s: { name: string; savedAt: string; compared: NonNullable<NonNullable<Data["statement"]>["compared"]> }; onRemove: () => void }) {
    const c = s.compared, odd = c.rows.filter(r => r.state !== "same"), fine = Math.abs(c.difference) <= 2, [all, setAll] = useState(false);
    const lines = odd.map(r => r.state === "theirs" ? (r.theirs! > 0 ? `${r.document} for ${money(r.theirs!)} is on their statement, but not here. It may not have arrived.` : `They received ${money(-r.theirs!)} on ${day(r.date)}. This payment is not entered here.`)
        : r.state === "ours" ? (r.ours! < 0 ? `${r.document} of ${money(-r.ours!)} is not on their statement.` : `${r.document} for ${money(r.ours!)} is only here.`)
        : r.state === "waiting" ? `${r.document} for ${money(r.theirs ?? r.ours ?? 0)} waits here for approval.` : r.withheld ? `${r.document}: their amount still has the withheld tax of ${money(r.theirs! - r.ours!)}.` : `${r.document}: ${money(r.theirs!)} there, ${money(r.ours!)} here.`);
    if (Math.abs(c.before) > 2) lines.push(`${money(Math.abs(c.before))} come from before ${day(c.from)}, when their statement starts.`);
    return (
        <section className={`${CARD} space-y-4 ${fine ? "" : "border-2 border-orange-700"}`} data-testid="compared">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div><h3 className="text-base font-semibold">{fine ? "Their statement agrees with your account" : `The difference is ${money(Math.abs(c.difference))}`}</h3><p className="text-slate-600">{s.name}, {day(c.from)} to {day(c.to)}. Their balance {money(c.theirBalance)}, yours on that day {money(c.ourBalance)}.</p></div>
                <Button size="sm" variant="outline" onClick={onRemove}>Remove the statement</Button>
            </div>
            {lines.length > 0 && <ul className="list-disc space-y-1 pl-5">{lines.map((l, i) => <li key={i}>{l}</li>)}</ul>}
            <div className="overflow-x-auto"><table className="w-full min-w-[34rem]">
                <thead className="border-b"><tr><th scope="col" className={TH}>Date</th><th scope="col" className={TH}>Document</th><th scope="col" className={`${TH} ${NUM}`}>There €</th><th scope="col" className={`${TH} ${NUM}`}>Here €</th><th scope="col" className={TH}>Result</th></tr></thead>
                <tbody className="divide-y">{(all || odd.length === 0 ? c.rows : odd).map((r, i) => <tr key={i}><td className={`${TD} tabular-nums`}>{day(r.date)}</td><td className={TD}>{r.invoiceId ? <Link className="underline underline-offset-4" href={`/invoices/${r.invoiceId}`}>{r.document}</Link> : r.document}</td><td className={`${TD} ${NUM}`}>{r.theirs === null ? "–" : plainMoney(r.theirs)}</td><td className={`${TD} ${NUM}`}>{r.ours === null ? "–" : plainMoney(r.ours)}</td><td className={TD}><Chip tone={STATE[r.state][1]}>{STATE[r.state][0]}</Chip></td></tr>)}</tbody>
            </table></div>
            {odd.length > 0 && odd.length < c.rows.length && <Button size="sm" variant="ghost" onClick={() => setAll(a => !a)}>{all ? "Show only the differences" : `Also show the ${c.rows.length - odd.length} that agree`}</Button>}
        </section>
    );
}
