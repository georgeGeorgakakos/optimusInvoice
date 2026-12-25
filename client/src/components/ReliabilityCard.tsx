/** ReliabilityCard.tsx — how likely each value is right, and why. Checking is a page of its own (pages/CheckInvoice.tsx). */
import { Button } from "@/components/ui/button";
import { trpc } from "@/lib/trpc";
import type { RouterOutputs } from "@/lib/routerTypes";
import { CHECK_NAMES, fieldName } from "@shared/accuracy";
import { ChevronDown, ClipboardCheck } from "lucide-react";
import { useState } from "react";
import { Link } from "wouter";

type View = NonNullable<RouterOutputs["accuracy"]["invoice"]>;
type Field = View["fields"][number];
const percent = (p: number) => (p > 0.999 ? "> 99.9%" : p >= 0.99 ? `${(Math.floor(p * 1000) / 10).toFixed(1)}%` : `${Math.floor(p * 100)}%`);
const LOW = 0.9;
export const show = (f: Pick<Field, "now">) => (f.now === null ? "not found" : typeof f.now === "number" ? f.now.toLocaleString("el-GR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : f.now);
const tone = (p: number) => (p >= 0.98 ? "bg-emerald-600" : p >= LOW ? "bg-sky-600" : "bg-amber-500");

export default function ReliabilityCard({ invoiceId, lines }: { invoiceId: number; lines: { description?: string | null; quantity?: unknown; unitPrice?: unknown }[] }) {
    const { data } = trpc.accuracy.invoice.useQuery({ invoiceId });
    const [open, setOpen] = useState(false);
    if (!data) return null;
    const doubt = data.fields.filter(f => f.chance < LOW);
    const shown = open ? data.fields : doubt;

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
                    <Button size="sm" variant="ghost" aria-expanded={open} onClick={() => setOpen(o => !o)}>{open ? "Show less" : "Show all"} <ChevronDown className={`h-4 w-4 ${open ? "rotate-180" : ""}`} /></Button>
                    {(!data.locked || data.approved) && <Button size="sm" variant="outline" asChild><Link href={`/invoices/${invoiceId}/check`}><ClipboardCheck className="h-4 w-4" /> {data.checked ? "Check again" : "Check side by side"}</Link></Button>}
                </div>
            </div>

            {shown.length > 0 && (
                <ul className="mt-3 divide-y border-t">
                    {shown.map(f => {
                        const line = f.kind === "line" ? lines[Number(f.key.slice(5)) - 1] : null;
                        return (
                            <li key={f.key} className="grid gap-x-4 gap-y-1.5 py-2.5 sm:grid-cols-[minmax(0,11rem)_minmax(0,1fr)_auto] sm:items-center">
                                <span className="text-xs text-slate-600">{fieldName(f.key)}</span>
                                <span className="min-w-0">
                                    <span className={`block break-words font-medium ${f.now === null ? "text-red-700" : ""}`}>
                                        {line ? `${line.description || "No description"}: ${Number(line.quantity ?? 0)} × ${Number(line.unitPrice ?? 0).toLocaleString("el-GR", { maximumFractionDigits: 4 })} = ${show(f)}` : show(f)}
                                    </span>
                                    <span className="block text-xs text-slate-600">
                                        {f.checks.map(c => CHECK_NAMES[c.e]?.[c.ok ? 0 : 1]).filter(Boolean).join(" · ") || "No check was possible"}
                                    </span>
                                </span>
                                {f.checkedOk !== null ? (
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
        </section>
    );
}
