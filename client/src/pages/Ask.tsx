/** Ask.tsx — a question about the invoices, the answer, and how it was calculated. */
import DashboardLayout from "@/components/DashboardLayout";
import { Button } from "@/components/ui/button";
import { trpc } from "@/lib/trpc";
import type { RouterOutputs } from "@/lib/routerTypes";
import { AMOUNT, BY, STATUS, WHAT, type Plan } from "@shared/ask";
import { Download, Loader2, Search } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Link, useLocation, useSearch } from "wouter";

type Reply = RouterOutputs["ask"]["question"];
type Result = Extract<Reply, { kind: "answer" }>;
const EXAMPLES = ["How much did we buy each month this year?", "Which prices went up this month?", "Which invoices wait longer than a week?", "Τι αγοράσαμε τους τελευταίους 3 μήνες;", "Πόσα τιμολόγια ανά προμηθευτή;"];
const money = (n: number, currency: string) => { try { return n.toLocaleString("el-GR", { style: "currency", currency }); } catch { return `${n.toLocaleString("el-GR", { minimumFractionDigits: 2 })} ${currency}`; } };
const day = (d: string | null) => (d ? d.split("-").reverse().join("/") : "–");
const month = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
const SELECT = "mt-1 block h-10 w-full rounded-lg border border-input bg-white px-3 text-sm text-foreground", TH = "px-3 py-2 text-left text-xs font-medium text-slate-600", TD = "px-3 py-2.5 align-top";

function value(r: Result["answer"], n: number, currency: string, product = false) {
    return r.unit === "money" ? money(n, currency) : `${n.toLocaleString("el-GR", { maximumFractionDigits: 3 })}${product ? "" : r.unit === "count" ? (n === 1 ? " invoice" : " invoices") : n === 1 ? " unit" : " units"}`;
}

export default function Ask() {
    const search = useSearch(), [, go] = useLocation(), id = useId();
    const [question, setQuestion] = useState(() => new URLSearchParams(search).get("q") ?? "");
    const ask = trpc.ask.question.useMutation(), asked = useRef("");
    const run = (q: string) => { const text = q.trim(); if (text.length < 2) return; asked.current = text; setQuestion(text); ask.mutate({ question: text }); go(`/ask?q=${encodeURIComponent(text)}`, { replace: true }); };
    const linked = new URLSearchParams(search).get("q");
    useEffect(() => { if (linked && linked !== asked.current) run(linked); }, [linked]); // eslint-disable-line react-hooks/exhaustive-deps
    // While a changed plan is calculated, the last answer stays.
    const [last, setLast] = useState<Reply | null>(null);
    useEffect(() => { if (ask.data) setLast(ask.data); }, [ask.data]);
    return (
        <DashboardLayout>
            <div className="mx-auto max-w-6xl space-y-6 text-sm">
                <header>
                    <h1 className="text-2xl font-semibold tracking-tight">Ask your invoices</h1>
                    <p className="mt-1 max-w-3xl text-slate-600">Write a question in Greek or English. The app calculates the answer from your invoices, on this computer.</p>
                </header>
                <form className="space-y-3" onSubmit={e => { e.preventDefault(); run(question); }}>
                    <label htmlFor={id} className="sr-only">Your question</label>
                    <div className="flex flex-wrap gap-2">
                        <input id={id} autoFocus maxLength={500} value={question} onChange={e => setQuestion(e.target.value)} placeholder="How much did we buy from … since September, by month?" className="h-12 min-w-0 flex-[1_1_20rem] rounded-xl border border-input bg-white px-4 text-base" />
                        <Button type="submit" className="h-12 px-6" disabled={question.trim().length < 2 || ask.isPending}>{ask.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />} Ask</Button>
                    </div>
                    {!last && <div className="flex flex-wrap gap-2">{EXAMPLES.map(x => <Button key={x} type="button" variant="outline" size="sm" onClick={() => run(x)}>{x}</Button>)}</div>}
                </form>
                {ask.error && <p role="alert" className="text-red-700">{ask.error.message}</p>}
                {ask.isPending && !last && <p className="text-slate-600">Calculating. Unusual questions go to the text model, which can take a minute.</p>}
                {last && last.kind !== "answer" && <About reply={last} onAsk={run} />}
                {last?.kind === "answer" && <Shown result={last} waiting={ask.isPending} onPlan={plan => ask.mutate({ plan: { ...plan } })} />}
            </div>
        </DashboardLayout>
    );
}

/** For "What can you do for me?", and for questions about something else. Fixed text: no model and no amount. */
function About({ reply, onAsk }: { reply: Exclude<Reply, { kind: "answer" }>; onAsk: (q: string) => void }) {
    const gr = reply.greek, help = reply.kind === "help", from = reply.supplier;
    const can = gr ? ["Πόσο αγοράσατε, ανά μήνα, προμηθευτή, προϊόν ή κατάστημα", "Πόσα τιμολόγια έχετε, και ποια περιμένουν έγκριση", "Ποιες τιμές ανέβηκαν ή έπεσαν"]
        : ["How much you bought, by month, supplier, product or location", "How many invoices you have, and which ones wait for approval", "Which prices went up or down"];
    const examples = gr ? ["Πόσα τιμολόγια ανά προμηθευτή;", "Ποιες τιμές ανέβηκαν αυτόν τον μήνα;", from ? `Πόσο αγοράσαμε φέτος από ${from};` : "Πόσο αγοράσαμε φέτος;"]
        : ["How many invoices by supplier?", "Which prices went up this month?", from ? `How much did we buy from ${from} this year?` : "How much did we buy this year?"];
    return (
        <section className="max-w-3xl space-y-4 rounded-xl border bg-white p-5" data-testid="about" lang={gr ? "el" : "en"}>
            <h2 className="text-xl font-semibold" aria-live="polite">{gr ? (help ? "Απαντώ σε ερωτήσεις για τα τιμολόγιά σας" : "Αυτό δεν μοιάζει με ερώτηση για τιμολόγια") : help ? "I answer questions about your invoices" : "This doesn't look like a question about invoices"}</h2>
            <div><p>{gr ? "Μπορώ να υπολογίσω:" : "I can calculate:"}</p><ul className="mt-1 list-disc space-y-1 pl-5">{can.map(c => <li key={c}>{c}</li>)}</ul></div>
            <div className="space-y-2"><p>{gr ? "Δοκιμάστε:" : "Try:"}</p><div className="flex flex-wrap gap-2">{examples.map(x => <Button key={x} type="button" variant="outline" size="sm" className="h-auto min-h-9 max-w-full shrink whitespace-normal text-left" onClick={() => onAsk(x)}>{x}</Button>)}</div></div>
            <p className="text-slate-600">{gr ? "Τι χρωστάτε και πότε λήγει το βλέπετε στη σελίδα Payments. Δεν γνωρίζω γιατί άλλαξε κάτι. Για να βρείτε ένα τιμολόγιο, πατήστε Ctrl+K." : "What you owe, and when it is due, is on the page Payments. I don't know why something changed. To find one invoice, press Ctrl+K."}</p>
        </section>
    );
}

function Shown({ result, waiting, onPlan }: { result: Result; waiting: boolean; onPlan: (p: Plan) => void }) {
    const { answer: a, plan } = result, prices = plan.what === "prices" || plan.what === "price_changes", list = plan.what === "list", first = a.groups[0]?.currency, most = Math.max(...a.groups.map(g => Math.abs(g.value)), 0);
    const label = (l: string) => (plan.by === "month" ? month(l) : l);
    const headline = prices ? `${a.prices.length} ${plan.what === "prices" ? (a.prices.length === 1 ? "price" : "prices") : a.prices.length === 1 ? "price changed" : "prices changed"}` : list ? (a.invoices.length === 1 && plan.limit === 1 ? `${a.invoices[0].number ?? "Invoice"} · ${day(a.invoices[0].date)}` : `${plan.limit ? a.invoices.length : a.count} ${(plan.limit ? a.invoices.length : a.count) === 1 ? "invoice" : "invoices"}`) : a.totals.length ? a.totals.map(t => value(a, t.value, t.currency)).join(" and ") : "Nothing found";
    const csv = () => {
        const cell = (v: unknown) => { const t = String(v ?? ""); return typeof v === "number" ? t : `"${/^[=+@\-\t]/.test(t) ? "'" : ""}${t.replace(/"/g, '""')}"`; };
        const rows: unknown[][] = prices ? [["Product", "Supplier", "Before", "Now", "Change", "Currency", "Date", "Invoice"], ...a.prices.map(p => [p.product, p.supplier, p.before, p.now, p.change, p.currency, p.date, p.invoice])]
            : a.groups.length ? [[BY[plan.by], WHAT[plan.what], "Currency", "Invoices"], ...a.groups.map(g => [g.label, g.value, g.currency, g.count])]
            : [["Number", "Date", "Supplier", "Location", "Net", "VAT", "Total", "Currency", "Approved"], ...a.invoices.map(i => [i.number, i.date, i.supplier, i.location, i.net, i.vat, i.total, i.currency, i.approved ? "yes" : "no"])];
        const el = document.createElement("a");
        el.href = URL.createObjectURL(new Blob([`\uFEFF${rows.map(r => r.map(cell).join(",")).join("\r\n")}`], { type: "text/csv;charset=utf-8" }));
        el.download = "answer.csv"; el.click(); setTimeout(() => URL.revokeObjectURL(el.href), 5000);
    };
    return (
        <div className={`grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] ${waiting ? "opacity-60" : ""}`} aria-busy={waiting}>
            <section className="h-fit min-w-0 space-y-5 rounded-xl border bg-white p-5" data-testid="answer">
                <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                        <p className="text-3xl font-semibold tracking-tight tabular-nums" aria-live="polite">{headline}</p>
                        <p className="mt-1 text-slate-600">{list ? (plan.order === "newest" ? "The newest first, from" : plan.order === "oldest" ? "The oldest first, from" : plan.limit ? (plan.order === "least" ? "The smallest first, from" : "The largest first, from") : "From") : `${WHAT[plan.what]}, from ${a.count} of`} {result.all} {result.all === 1 ? "invoice" : "invoices"}{plan.from || plan.to ? `, ${plan.from ? `from ${day(plan.from)}` : ""}${plan.from && plan.to ? " " : ""}${plan.to ? `to ${day(plan.to)}` : ""}` : ""}</p>
                    </div>
                    {(a.count > 0 || a.prices.length > 0) && <Button size="sm" variant="outline" onClick={csv}><Download className="h-4 w-4" /> CSV</Button>}
                </div>
                {result.cannot.map(c => <p key={c} role="alert" className="rounded-lg bg-amber-50 px-3 py-2 text-amber-950">{c}</p>)}
                {result.unknown.length > 0 && <p role="alert" className="rounded-lg bg-amber-50 px-3 py-2 text-amber-950">Not understood: {result.unknown.join(", ")}. {result.by === "model" ? "The text model could not explain these words either, so they were left out." : "The text model is not ready to help, so these words were left out."} Check the settings beside the answer.</p>}
                {a.notes.length > 0 && <ul className="list-disc space-y-0.5 pl-5 text-slate-700">{a.notes.map(n => <li key={n}>{n}</li>)}</ul>}

                {a.groups.length > 0 && <ul className="space-y-3">{a.groups.map(g => (
                    <li key={g.label + g.currency}>
                        <div className="flex justify-between gap-4"><span className="min-w-0 break-words">{label(g.label)} <span className="text-slate-500">{a.unit !== "count" && `${g.count} ${g.count === 1 ? "invoice" : "invoices"}`}</span></span><span className="shrink-0 font-medium tabular-nums">{value(a, g.value, g.currency, true)}</span></div>
                        {g.currency === first && <div className="mt-1 h-2 rounded-full bg-slate-100"><div className={`h-full rounded-full ${g.value < 0 ? "bg-orange-600" : "bg-primary"}`} style={{ width: `${most ? Math.max(1, (100 * Math.abs(g.value)) / most) : 0}%` }} /></div>}
                    </li>
                ))}</ul>}

                {prices && a.prices.length > 0 && <div className="relative overflow-x-auto"><table className="w-full min-w-[36rem]">
                    <thead className="border-b"><tr><th scope="col" className={TH}>Product</th><th scope="col" className={`${TH} text-right`}>Before</th><th scope="col" className={`${TH} text-right`}>Now</th><th scope="col" className={`${TH} text-right`}>Change</th><th scope="col" className={TH}>Invoice</th></tr></thead>
                    <tbody className="divide-y">{a.prices.map((p, i) => (
                        <tr key={i}><td className={TD}>{p.product}<span className="block text-xs text-slate-600">{p.supplier}</span></td><td className={`${TD} text-right tabular-nums`}>{p.before === null ? "–" : money(p.before, p.currency)}</td><td className={`${TD} text-right font-medium tabular-nums`}>{money(p.now, p.currency)}</td>
                            <td className={`${TD} text-right tabular-nums ${p.change && p.change > 0 ? "text-orange-800" : ""}`}>{p.change === null ? "–" : `${p.change > 0 ? "+" : ""}${(100 * p.change).toFixed(1)}%`}</td>
                            <td className={TD}>{p.link ? <Link className="underline underline-offset-4" href={`/invoices/${p.link}`}>{p.invoice ?? "Open"}</Link> : p.invoice ?? "–"}<span className="block text-xs text-slate-600">{day(p.date)}</span></td></tr>
                    ))}</tbody></table></div>}

                {!prices && a.invoices.length > 0 && <details open={list || !a.groups.length}>
                    <summary className="cursor-pointer font-medium">{list ? "The invoices" : `The ${a.invoices.length === 1 ? "invoice" : `${a.invoices.length} invoices`} behind it`}</summary>
                    <div className="mt-2 overflow-x-auto"><table className="w-full min-w-[36rem]">
                        <thead className="border-b"><tr><th scope="col" className={TH}>Invoice</th><th scope="col" className={TH}>Date</th><th scope="col" className={TH}>Supplier</th><th scope="col" className={`${TH} text-right`}>{AMOUNT[plan.amount]}</th><th scope="col" className={TH}>Status</th></tr></thead>
                        <tbody className="divide-y">{a.invoices.map(i => (
                            <tr key={i.id}><td className={TD}>{i.link ? <Link className="underline underline-offset-4" href={`/invoices/${i.link}`}>{i.number ?? `Invoice ${i.link}`}</Link> : i.number}</td><td className={`${TD} tabular-nums`}>{day(i.date)}</td><td className={TD}>{i.supplier ?? "–"}{i.location && <span className="block text-xs text-slate-600">{i.location}</span>}</td>
                                <td className={`${TD} text-right tabular-nums`}>{i[plan.amount] === null ? "–" : `${i.credit ? "−" : ""}${money(i[plan.amount]!, i.currency)}`}</td><td className={TD}>{i.approved ? "Approved" : "Open"}{i.credit && ", credit note"}</td></tr>
                        ))}</tbody></table></div>
                </details>}
            </section>
            <PlanForm key={JSON.stringify(plan)} result={result} waiting={waiting} onPlan={onPlan} />
        </div>
    );
}

function PlanForm({ result, waiting, onPlan }: { result: Result; waiting: boolean; onPlan: (p: Plan) => void }) {
    const [p, setP] = useState(result.plan), set = <K extends keyof Plan>(k: K, v: Plan[K]) => setP(s => ({ ...s, [k]: v }));
    const change = JSON.stringify(p) !== JSON.stringify(result.plan);
    const pick = <K extends "what" | "amount" | "by" | "status">(k: K, name: string, of: Record<string, string>) => <label className="block text-xs text-slate-600">{name}<select className={SELECT} value={p[k]} onChange={e => set(k, e.target.value as Plan[K])}>{Object.entries(of).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>;
    const who = (k: "supplier" | "location", name: string, of: string[]) => <label className="block text-xs text-slate-600">{name}<select className={SELECT} value={p[k] ?? ""} onChange={e => set(k, e.target.value || null)}><option value="">All</option>{of.map(s => <option key={s}>{s}</option>)}</select></label>;
    return (
        <form className="h-fit space-y-3 rounded-xl border bg-white p-5" data-testid="plan" onSubmit={e => { e.preventDefault(); onPlan(p); }}>
            <h2 className="font-semibold">How it was understood</h2>
            <p className="text-xs text-slate-600">{result.by === "model" ? `The text model read the question in ${result.seconds} s. It did not calculate.` : result.by === "rules" ? "Read by fixed rules, without a model." : "As you set it."} Is something wrong? Change it here.</p>
            {pick("what", "Calculate", WHAT)}{pick("amount", "Amounts", AMOUNT)}{pick("by", "Divide", BY)}
            {who("supplier", "Supplier", result.suppliers)}
            <label className="block text-xs text-slate-600">Product, some words or its code<input className={SELECT} value={p.product ?? ""} onChange={e => set("product", e.target.value || null)} /></label>
            {result.locations.length > 1 && who("location", "Location", result.locations)}
            <div className="grid grid-cols-2 gap-2">
                <label className="block text-xs text-slate-600">From<input type="date" className={`${SELECT} px-2`} value={p.from ?? ""} onChange={e => set("from", e.target.value || null)} /></label>
                <label className="block text-xs text-slate-600">To<input type="date" className={`${SELECT} px-2`} value={p.to ?? ""} onChange={e => set("to", e.target.value || null)} /></label>
            </div>
            {pick("status", "Invoices", STATUS)}
            {(p.min !== null || p.max !== null || p.olderThan !== null || p.limit !== null) && <ul className="space-y-1 text-xs text-slate-700">
                {([["min", "At least", " €"], ["max", "At most", " €"], ["olderThan", "Here for more than", " days"], ["limit", "Shows only", ""]] as const).map(([k, t, u]) => p[k] !== null && <li key={k} className="flex items-center justify-between gap-2">{t} {p[k]}{u}<button type="button" className="underline" onClick={() => set(k, null)}>Remove</button></li>)}
            </ul>}
            <Button type="submit" className="w-full" disabled={!change || waiting}>{waiting && <Loader2 className="h-4 w-4 animate-spin" />} Calculate again</Button>
        </form>
    );
}
