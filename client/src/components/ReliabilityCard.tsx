/** ReliabilityCard.tsx — how likely each value is right, why, and checking them one by one. */
import { Button } from "@/components/ui/button";
import { trpc } from "@/lib/trpc";
import type { RouterOutputs } from "@/lib/routerTypes";
import { CHECK_NAMES, fieldName } from "@shared/accuracy";
import { Check, ChevronDown, ClipboardCheck, Loader2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

type View = NonNullable<RouterOutputs["accuracy"]["invoice"]>;
type Field = View["fields"][number];
const percent = (p: number) => (p > 0.999 ? "> 99.9%" : p >= 0.99 ? `${(Math.floor(p * 1000) / 10).toFixed(1)}%` : `${Math.floor(p * 100)}%`);
const LOW = 0.9;
const show = (f: Field) => (f.now === null ? "not found" : typeof f.now === "number" ? f.now.toLocaleString("el-GR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : f.now);
const tone = (p: number) => (p >= 0.98 ? "bg-emerald-600" : p >= LOW ? "bg-sky-600" : "bg-amber-500");

export default function ReliabilityCard({ invoiceId, lines, onChanged }: { invoiceId: number; lines: { description?: string | null; quantity?: unknown; unitPrice?: unknown }[]; onChanged: () => void }) {
    const utils = trpc.useUtils();
    const { data } = trpc.accuracy.invoice.useQuery({ invoiceId });
    const sampled = new URLSearchParams(window.location.search).get("check") === "random";
    const [checking, setChecking] = useState(sampled);
    const [open, setOpen] = useState(false);
    const [marks, setMarks] = useState<Record<string, { ok: boolean; correct: string }>>({});
    const [missing, setMissing] = useState(0);
    useEffect(() => { setMarks({}); setMissing(0); }, [invoiceId, checking]);
    const save = trpc.accuracy.check.useMutation({
        onSuccess: r => {
            toast.success("Checked", { description: r.corrected ? `${r.corrected} corrected. The app learns from it.` : "The app learns from it." });
            setChecking(false); utils.accuracy.invalidate(); onChanged();
        },
    });
    if (!data) return null;
    const doubt = data.fields.filter(f => f.chance < LOW), left = data.fields.filter(f => !marks[f.key]).length;
    const mark = (key: string, ok: boolean) => setMarks(m => ({ ...m, [key]: { ok, correct: ok ? "" : m[key]?.correct ?? "" } }));
    const shown = checking || open ? data.fields : doubt;

    return (
        <section className="rounded-xl border border-slate-200 bg-white p-4 text-sm" data-testid="reliability">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <h3 className="font-semibold">{data.checked ? "Checked by a person" : data.score > 0.999 ? "All values are expected to be right" : <>{percent(data.score)} of the values are expected to be right</>}</h3>
                    <p className="mt-0.5 max-w-2xl text-xs text-slate-600">
                        {data.checked ? "These values count for the measured accuracy."
                            : doubt.length ? `${doubt.length} of ${data.fields.length} values need a look. The others passed their checks.` : `All ${data.fields.length} values passed their checks. Everything is right with a chance of ${data.all > 0.999 ? "more than 99.9%" : `at least ${percent(data.all)}`}.`}
                        {data.source === "xml" && " The data comes from the e-invoice inside the PDF."}
                        {data.source === "uid" && " Number, date and VAT number are proven by the myDATA code."}
                    </p>
                    {data.corrected.length > 0 && <p className="mt-1 text-xs text-slate-600">The proof corrected: {data.corrected.map(c => `${fieldName(c.key)} (was read as ${c.read})`).join(", ")}.</p>}
                    {data.differs && <p role="alert" className="mt-1 text-xs font-medium text-amber-900">The total in the e-invoice data is not the one printed on the page. Ask the supplier before you pay.</p>}
                </div>
                <div className="flex gap-2">
                    {!checking && <Button size="sm" variant="ghost" aria-expanded={open} onClick={() => setOpen(o => !o)}>{open ? "Show less" : "Show all"} <ChevronDown className={`h-4 w-4 ${open ? "rotate-180" : ""}`} /></Button>}
                    {!data.locked && <Button size="sm" variant="outline" onClick={() => setChecking(c => !c)}>{checking ? "Cancel" : <><ClipboardCheck className="h-4 w-4" /> {data.checked ? "Check again" : "Check the values"}</>}</Button>}
                </div>
            </div>
            {checking && <p className="mt-3 rounded-lg bg-sky-50 px-3 py-2 text-xs text-sky-950">Compare each value with the PDF. {sampled && "This invoice was chosen by lot. "}Say what the app read, right or wrong: only honest answers make the number useful.</p>}

            {shown.length > 0 && (
                <ul className="mt-3 divide-y border-t">
                    {shown.map(f => {
                        const m = marks[f.key], line = f.kind === "line" ? lines[Number(f.key.slice(5)) - 1] : null, name = fieldName(f.key);
                        return (
                            <li key={f.key} className="grid gap-x-4 gap-y-1.5 py-2.5 sm:grid-cols-[minmax(0,11rem)_minmax(0,1fr)_auto] sm:items-center">
                                <span className="text-xs text-slate-600">{name}</span>
                                <span className="min-w-0">
                                    <span className={`block break-words font-medium ${f.now === null ? "text-red-700" : ""}`}>
                                        {line ? `${line.description || "No description"}: ${Number(line.quantity ?? 0)} × ${Number(line.unitPrice ?? 0).toLocaleString("el-GR", { maximumFractionDigits: 4 })} = ${show(f)}` : show(f)}
                                    </span>
                                    <span className="block text-xs text-slate-600">
                                        {f.checks.map(c => CHECK_NAMES[c.e]?.[c.ok ? 0 : 1]).filter(Boolean).join(" · ") || "No check was possible"}
                                    </span>
                                    {checking && m && !m.ok && f.kind !== "line" && (
                                        <input aria-label={`Right value: ${name}`} type={f.key === "invoice_date" ? "date" : "text"} placeholder="The right value"
                                            className="mt-1.5 h-9 w-full max-w-xs rounded-lg border border-input px-3 text-sm" value={m.correct} onChange={e => setMarks(s => ({ ...s, [f.key]: { ok: false, correct: e.target.value } }))} />
                                    )}
                                </span>
                                {checking ? (
                                    <span className="flex gap-1.5" role="group" aria-label={name}>
                                        <Button size="sm" variant={m?.ok ? "default" : "outline"} aria-pressed={!!m?.ok} disabled={f.value === null} onClick={() => mark(f.key, true)}><Check className="h-4 w-4" /> Right</Button>
                                        <Button size="sm" variant={m && !m.ok ? "destructive" : "outline"} aria-pressed={!!m && !m.ok} onClick={() => mark(f.key, false)}><X className="h-4 w-4" /> Wrong</Button>
                                    </span>
                                ) : f.checkedOk !== null ? (
                                    <span className={`text-xs font-medium ${f.checkedOk ? "text-emerald-700" : "text-red-700"}`}>{f.checkedOk ? "Read right" : "Was read wrongly"}</span>
                                ) : (
                                    <span className="flex items-center gap-2 text-xs tabular-nums">
                                        <span className="h-1.5 w-20 overflow-hidden rounded-full bg-slate-200"><span className={`block h-full ${tone(f.chance)}`} style={{ width: `${f.chance * 100}%` }} /></span>
                                        <span className="w-14 text-right">{percent(f.chance)}</span>
                                    </span>
                                )}
                            </li>
                        );
                    })}
                </ul>
            )}
            {checking && (
                <div className="mt-3 flex flex-wrap items-end justify-between gap-3 border-t pt-3">
                    <label className="text-xs text-slate-600">Lines on the PDF that are missing here
                        <input type="number" min={0} max={999} className="mt-1 block h-9 w-24 rounded-lg border border-input px-3 text-sm text-foreground" value={missing} onChange={e => setMissing(Math.max(0, Math.min(999, Math.floor(Number(e.target.value) || 0))))} />
                    </label>
                    <div className="flex flex-wrap items-center gap-2">
                        {save.error && <span role="alert" className="text-xs text-red-700">{save.error.message}</span>}
                        <span className="text-xs text-slate-600">{left ? `${left} to go` : "All checked"}</span>
                        <Button size="sm" disabled={left > 0 || save.isPending}
                            onClick={() => save.mutate({ invoiceId, sampled, missing, values: data.fields.map(f => ({ key: f.key, ok: marks[f.key].ok, correct: marks[f.key].correct || undefined })) })}>
                            {save.isPending && <Loader2 className="h-4 w-4 animate-spin" />} Save the check
                        </Button>
                    </div>
                </div>
            )}
        </section>
    );
}
