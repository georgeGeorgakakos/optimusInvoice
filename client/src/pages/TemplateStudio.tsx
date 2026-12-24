/**
 * TemplateStudio.tsx — /templates  and  /templates?invoice=123
 * ─────────────────────────────────────────────────────────────────────────────
 * Teach a supplier's invoice once, by dragging fields onto it or by telling the
 * local model what to change. The next invoices are read from the template, without
 * any model, when their own numbers prove the result.
 *
 * The editor is in components/studio/.
 */
import DashboardLayout from "@/components/DashboardLayout";
import Studio from "@/components/studio/Studio";
import { Button } from "@/components/ui/button";
import { trpc } from "@/lib/trpc";
import { LINE_NAMES } from "@shared/lineMeaning";
import { Columns3, Pause, Pencil, Play, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { useLocation, useSearch } from "wouter";

const STATUS: Record<string, { text: string; style: string }> = {
    learning: { text: "Learning", style: "bg-amber-50 text-amber-800 border-amber-200" },
    active:   { text: "Active",   style: "bg-emerald-50 text-emerald-800 border-emerald-200" },
    paused:   { text: "Paused",   style: "bg-slate-100 text-slate-600 border-slate-200" },
};

/** Without these the lines are read by template, and the rest by the model. */
// No VAT total: with reverse charge none is printed, and it is read as zero.
const NEEDED = ["invoice_number", "invoice_date", "net_total", "grand_total"];

export default function TemplateStudio() {
    const [, setLocation] = useLocation();
    const search = useSearch();
    const invoiceId = Number(new URLSearchParams(search).get("invoice")) || null;

    return (
        <DashboardLayout>
            <div className="space-y-5 [overflow-anchor:none]">
                <header className="flex flex-wrap items-end justify-between gap-4">
                    <div>
                        <h1 className="text-2xl font-bold tracking-tight">Template Studio</h1>
                        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
                            Drag each field onto the invoice. The next ones from this supplier are then read in
                            under a second, without a model.
                        </p>
                    </div>
                    <InvoicePicker value={invoiceId} onChange={id => setLocation(`/templates?invoice=${id}`)} />
                </header>

                {invoiceId ? <Studio key={invoiceId} invoiceId={invoiceId} /> : null}
                <TemplateList onEdit={id => setLocation(`/templates?invoice=${id}`)} />
            </div>
        </DashboardLayout>
    );
}

// ─────────────────────────────────────────────────────────────────────────────
function InvoicePicker({ value, onChange }: { value: number | null; onChange: (id: number) => void }) {
    const { data } = trpc.invoices.list.useQuery();
    const options = useMemo(
        () =>
            ((data ?? []) as any[]).map(inv => {
                let d: any = {};
                try {
                    d = JSON.parse(inv.extractedData || "{}");
                } catch {
                    /* not extracted yet */
                }
                const supplier = d.issuer?.name || d.supplierName || inv.supplierName || "Unknown supplier";
                return { id: inv.id as number, text: `${supplier}, ${d.invoiceNumber || inv.invoiceNumber || `#${inv.id}`}` };
            }),
        [data]
    );
    return (
        <label className="flex min-w-[280px] flex-col gap-1 text-xs font-medium text-muted-foreground">
            Invoice
            <select
                value={value ?? ""}
                onChange={e => e.target.value && onChange(Number(e.target.value))}
                className="h-10 rounded-lg border border-input bg-card px-3 text-sm text-foreground"
            >
                <option value="">Choose an invoice</option>
                {options.map(o => (
                    <option key={o.id} value={o.id}>{o.text}</option>
                ))}
            </select>
        </label>
    );
}

// ─────────────────────────────────────────────────────────────────────────────
function TemplateList({ onEdit }: { onEdit: (invoiceId: number) => void }) {
    const utils = trpc.useUtils();
    const { data, isLoading, error } = trpc.layoutTemplates.list.useQuery();
    const [deleting, setDeleting] = useState<number | null>(null);
    const refresh = () => {
        utils.layoutTemplates.list.invalidate();
        utils.layoutTemplates.inspect.invalidate();
    };
    const pause = trpc.layoutTemplates.setPaused.useMutation({ onSuccess: refresh, onError: e => toast.error(e.message) });
    const remove = trpc.layoutTemplates.remove.useMutation({
        onSuccess: () => {
            refresh();
            setDeleting(null);
            toast.success("Template deleted");
        },
        onError: e => toast.error(e.message),
    });

    return (
        <section className="rounded-xl border bg-card p-5">
            <h2 className="mb-3 text-base font-semibold">Supplier templates</h2>
            {isLoading ? (
                <p className="text-sm text-muted-foreground">Loading</p>
            ) : error ? (
                <p className="text-sm text-red-700">{error.message}</p>
            ) : !data?.templates.length ? (
                <div className="flex items-center gap-3 py-6 text-sm text-muted-foreground">
                    <Columns3 className="h-5 w-5" /> No templates yet. Choose an invoice above to teach the first one.
                </div>
            ) : (
                <div className="relative overflow-x-auto">
                    <table className="w-full min-w-[720px] text-sm" data-testid="templates">
                        <thead className="text-xs text-muted-foreground">
                            <tr className="border-b">
                                <th className="px-3 py-2 text-left font-medium">Supplier</th>
                                <th className="px-3 py-2 text-left font-medium">ΑΦΜ</th>
                                <th className="px-3 py-2 text-left font-medium">Status</th>
                                <th className="px-3 py-2 text-left font-medium">Reads</th>
                                <th className="px-3 py-2 text-right font-medium">Confirmed</th>
                                <th className="px-3 py-2 text-right font-medium">Used on invoices</th>
                                <th className="px-3 py-2"><span className="sr-only">Actions</span></th>
                            </tr>
                        </thead>
                        <tbody>
                            {data.templates.map(t => (
                                <tr key={t.id} className="border-b last:border-0">
                                    <td className="px-3 py-3 font-medium">{t.supplierName}</td>
                                    <td className="px-3 py-3 font-mono text-xs">{t.supplierVat}</td>
                                    <td className="px-3 py-3">
                                        <span className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${STATUS[t.status].style}`}>
                                            {STATUS[t.status].text}
                                        </span>
                                    </td>
                                    <td className="px-3 py-3">
                                        {NEEDED.every(k => t.fields.some(f => f.key === k)) ? "Whole invoice" : "Lines only"}
                                        {t.from && <span className="block text-xs text-muted-foreground">Taught by {t.from}</span>}
                                        {t.lines !== "unit" && <span className="block text-xs text-muted-foreground">{LINE_NAMES[t.lines]}</span>}
                                        {t.anySupplier && <span className="block text-xs text-muted-foreground">Other suppliers too</span>}
                                    </td>
                                    <td className="px-3 py-3 text-right tabular-nums">{t.confirmations} of {t.required}</td>
                                    <td className="px-3 py-3 text-right tabular-nums">
                                        {t.usageCount ? `${t.successCount} of ${t.usageCount}` : "–"}
                                    </td>
                                    <td className="px-3 py-3">
                                        <div className="flex justify-end gap-2">
                                            {deleting === t.id ? (
                                                <>
                                                    <Button size="sm" variant="destructive" disabled={remove.isPending} onClick={() => remove.mutate({ id: t.id })}>
                                                        Delete template
                                                    </Button>
                                                    <Button size="sm" variant="outline" onClick={() => setDeleting(null)}>Keep</Button>
                                                </>
                                            ) : (
                                                <>
                                                    {t.confirmedInvoiceIds.length > 0 && (
                                                        <Button size="sm" variant="outline" onClick={() => onEdit(t.confirmedInvoiceIds[t.confirmedInvoiceIds.length - 1])}>
                                                            <Pencil className="h-3.5 w-3.5" /> Edit
                                                        </Button>
                                                    )}
                                                    <Button size="sm" variant="outline" disabled={pause.isPending} onClick={() => pause.mutate({ id: t.id, paused: t.status !== "paused" })}>
                                                        {t.status === "paused" ? <><Play className="h-3.5 w-3.5" /> Resume</> : <><Pause className="h-3.5 w-3.5" /> Pause</>}
                                                    </Button>
                                                    <Button size="sm" variant="outline" aria-label={`Delete ${t.supplierName}`} onClick={() => setDeleting(t.id)}>
                                                        <Trash2 className="h-3.5 w-3.5" />
                                                    </Button>
                                                </>
                                            )}
                                        </div>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </section>
    );
}
