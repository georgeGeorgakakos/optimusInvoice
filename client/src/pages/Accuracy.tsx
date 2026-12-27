/** Accuracy.tsx — the accuracy that was measured, what it is based on, and what to check next. */
import DashboardLayout from "@/components/DashboardLayout";
import { Button } from "@/components/ui/button";
import { trpc } from "@/lib/trpc";
import { BUCKET_NAMES, KIND_NAMES, SAMPLE, TARGET } from "@shared/accuracy";
import { Dices, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useLocation } from "wouter";

const pc = (p: number | null | undefined, digits = 1) => (p === null || p === undefined ? "–" : p < 1 && Number((100 * p).toFixed(digits)) === 100 ? "> 99.9%" : `${(100 * p).toFixed(digits)}%`);
const READERS: Record<string, string> = {
    e_invoice: "E-invoice data", supplier_template: "Supplier template", auto_layout: "Page layout, no model", scan_template: "Supplier template, on a scan", scan_layout: "Page layout, on a scan", text: "Text model", vision: "Model that sees the page", ocr: "OCR and text model",
};
const TH = "px-3 py-2 text-left text-xs font-medium text-slate-600", TD = "px-3 py-2.5 align-top";

export default function Accuracy() {
    const [, go] = useLocation();
    const { data, isLoading, error } = trpc.accuracy.overview.useQuery();
    const draw = trpc.accuracy.draw.useMutation({
        onSuccess: r => { r.invoiceId ? go(`/invoices/${r.invoiceId}/check?random=1`) : toast.info("Every invoice is checked already"); }, onError: e => { toast.error(e.message); },
    });
    if (isLoading) return <DashboardLayout><p className="flex items-center gap-2 p-6 text-sm"><Loader2 className="h-4 w-4 animate-spin" /> Loading</p></DashboardLayout>;
    if (error || !data) return <DashboardLayout><p className="p-6 text-sm text-red-700">{error?.message}</p></DashboardLayout>;
    const none = !data.checked;
    return (
        <DashboardLayout>
            <div className="mx-auto max-w-6xl space-y-6 text-sm">
                <header className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                        <h1 className="text-2xl font-semibold tracking-tight">Accuracy</h1>
                        <p className="mt-1 max-w-2xl text-slate-600">Measured on invoices that a person compared with the PDF. Nothing here is the opinion of a model about itself.</p>
                    </div>
                    <Button disabled={draw.isPending || !data.open} onClick={() => draw.mutate()}>{draw.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Dices className="h-4 w-4" />} Check a random invoice</Button>
                </header>

                <section className="grid gap-px overflow-hidden rounded-xl border bg-slate-200 md:grid-cols-3" data-testid="headline">
                    <div className="bg-white p-5 md:col-span-2">
                        <p className="text-slate-600">Values that were read right</p>
                        <p className="mt-1 text-5xl font-semibold tabular-nums tracking-tight">{pc(data.accuracy)}</p>
                        <p className="mt-2 text-slate-700">
                            {none ? "Not measured yet. Check a few random invoices to start." : <>With 95% confidence between <strong>{pc(data.range![0])}</strong> and <strong>{pc(data.range![1])}</strong>. {data.values} values on {data.checked} {data.checked === 1 ? "invoice" : "invoices"}.</>}
                        </p>
                        {!none && !data.isRandom && <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-amber-950">Only a hint so far: {data.random} of {SAMPLE} random invoices are checked. Invoices that people choose themselves are often the difficult ones.</p>}
                    </div>
                    <div className="bg-white p-5">
                        <p className="text-slate-600">Expected, without checking</p>
                        <p className="mt-1 text-3xl font-semibold tabular-nums">{pc(data.expected)}</p>
                        <p className="mt-2 text-slate-600">Calculated from the evidence on all {data.invoices} invoices{data.checkedAll ? ` and what ${data.checkedAll} checks taught` : ""}.</p>
                    </div>
                </section>

                {!none && (
                    <section className="grid gap-6 lg:grid-cols-2">
                        <div className="rounded-xl border bg-white p-5">
                            <h2 className="font-semibold">Where the mistakes are</h2>
                            <ul className="mt-3 space-y-3">
                                {data.kinds.filter(k => k.values).map(k => (
                                    <li key={k.kind}>
                                        <div className="flex justify-between gap-3"><span>{KIND_NAMES[k.kind]}</span><span className="tabular-nums">{pc(k.right / k.values)} <span className="text-slate-500">of {k.values}</span></span></div>
                                        <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full bg-primary" style={{ width: `${(100 * k.right) / k.values}%` }} /></div>
                                    </li>
                                ))}
                            </ul>
                            <dl className="mt-4 grid grid-cols-2 gap-4 border-t pt-4">
                                <div><dt className="text-xs text-slate-600">Invoices without any mistake</dt><dd className="text-xl font-semibold tabular-nums">{pc(data.perfect, 0)}</dd></div>
                                <div><dt className="text-xs text-slate-600">Lines, F1 score</dt><dd className="text-xl font-semibold tabular-nums">{pc(data.lines.f1)}</dd><dd className="text-xs text-slate-600">{data.lines.missing} not read</dd></div>
                            </dl>
                        </div>
                        <div className="rounded-xl border bg-white p-5">
                            <h2 className="font-semibold">Does the app know when it is unsure?</h2>
                            <p className="mt-1 text-slate-600">What the evidence said before checking, and what was right. Close together is good. Average gap: {pc(data.gap)}.</p>
                            <table className="mt-3 w-full"><thead><tr className="border-b"><th className={TH}>Said</th><th className={`${TH} text-right`}>Right</th><th className={`${TH} text-right`}>Values</th></tr></thead>
                                <tbody>{data.bands.filter(b => b.values).reverse().map(b => <tr key={b.from} className="border-b last:border-0"><td className={TD}>{pc(b.said)}</td><td className={`${TD} text-right tabular-nums`}>{pc(b.found)}</td><td className={`${TD} text-right tabular-nums`}>{b.values}</td></tr>)}</tbody></table>
                            <h3 className="mt-4 border-t pt-4 font-medium">By way of reading</h3>
                            <ul className="mt-2 space-y-1">{data.readers.map(r => <li key={r.reader} className="flex justify-between gap-3"><span>{READERS[r.reader] ?? r.reader}</span><span className="tabular-nums">{pc(r.accuracy)} <span className="text-slate-500">on {r.invoices}</span></span></li>)}</ul>
                        </div>
                    </section>
                )}

                {data.groups.length > 0 && (
                    <section className="rounded-xl border bg-white p-5" data-testid="groups">
                        <h2 className="font-semibold">What could be approved without a look?</h2>
                        <p className="mt-1 max-w-3xl text-slate-600">A group is safe when at most {TARGET * 100}% of its values are wrong, with 90% confidence for all groups together. The app never approves anything by itself.</p>
                        <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[680px]">
                            <thead><tr className="border-b">{["Values", "Evidence", "Invoices", "Start", "Measured", "Used now", "Safe?"].map(h => <th key={h} className={TH}>{h}</th>)}</tr></thead>
                            <tbody>{data.groups.map(g => (
                                <tr key={g.kind + g.bucket} className="border-b last:border-0">
                                    <td className={TD}>{KIND_NAMES[g.kind]}</td><td className={TD}>{BUCKET_NAMES[g.bucket]}</td><td className={`${TD} tabular-nums`}>{g.invoices}</td>
                                    <td className={`${TD} tabular-nums`}>{pc(g.start)}</td><td className={`${TD} tabular-nums`}>{pc(g.measured)}</td><td className={`${TD} font-medium tabular-nums`}>{pc(g.now)}</td>
                                    <td className={TD}>{g.safe ? <span className="font-medium text-emerald-700">Yes</span> : <span>Not yet: up to {pc(g.limit, 0)} could be wrong{g.need ? `. ${g.need} more invoices without a mistake` : ""}</span>}</td>
                                </tr>
                            ))}</tbody>
                        </table></div>
                    </section>
                )}
            </div>
        </DashboardLayout>
    );
}
