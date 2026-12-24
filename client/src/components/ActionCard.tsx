/**
 * ActionCard.tsx — what was found on an invoice, what is still open, and one next step
 *
 * Used on the Processing Queue ("Needs your action") and on the invoice page. The
 * rules are in server/actionNeeded.ts.
 */
import { Button } from "@/components/ui/button";
import { trpc } from "@/lib/trpc";
import { AlertTriangle, Check, CircleSlash, Columns3, Eye, Loader2, RefreshCw, Square } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { useLocation } from "wouter";
import type { Action } from "../../../server/actionNeeded";

const REASON: Record<Action["reason"], { text: string; style: string }> = {
    stopped:  { text: "Stopped",               style: "border-slate-300 bg-slate-100 text-slate-700" },
    failed:   { text: "Failed",                style: "border-red-200 bg-red-50 text-red-800" },
    check:    { text: "To complete",           style: "border-amber-300 bg-amber-50 text-amber-900" },
    products: { text: "Products to choose",    style: "border-blue-200 bg-blue-50 text-blue-800" },
    approve:  { text: "Waiting for approval",  style: "border-emerald-200 bg-emerald-50 text-emerald-800" },
};

const money = new Set(["net_total", "vat_total", "grand_total"]);
const amount = (n: number | null) =>
    n === null ? "–" : n.toLocaleString("el-GR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function ActionCard({ action: a, onChanged, inInvoice = false }: { action: Action; onChanged: () => void; inInvoice?: boolean }) {
    const [, go] = useLocation();
    const [showLines, setShowLines] = useState(false);
    const again = trpc.invoices.retry.useMutation({
        onSuccess: () => { toast.success("Reading it again"); onChanged(); },
        onError: e => toast.error(e.message),
    });
    const missing = a.facts.filter(f => f.state === "missing").length;
    const doubt = a.open - missing;
    const studio = () => go(`/templates?invoice=${a.invoiceId}`);
    const open = () => go(`/invoices/${a.invoiceId}`);
    const unread = a.reason === "stopped" || (a.reason === "failed" && a.next !== "products" && a.next !== "approve");
    const readAgain = (
        <Button size="sm" variant={a.next === "read" ? "default" : "outline"} disabled={again.isPending} onClick={() => again.mutate({ invoiceId: a.invoiceId })}>
            {again.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} Read again
        </Button>
    );

    return (
        <article data-testid={`action-${a.invoiceId}`} className="rounded-xl border border-border bg-card p-4">
            <header className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <div className="min-w-0 flex-1">
                    <h3 className="truncate text-sm font-semibold text-foreground">{a.supplier ?? a.fileName}</h3>
                    <p className="text-xs text-muted-foreground">
                        {a.supplier ? `${a.fileName} · ` : ""}{a.facts.length - missing} of {a.facts.length} values found{doubt > 0 ? `, ${doubt} to check` : ""}
                    </p>
                </div>
                <span className={`rounded-full border px-2.5 py-1 text-[11px] font-medium ${REASON[a.reason].style}`}>{REASON[a.reason].text}</span>
            </header>

            {a.message && a.message !== "Stopped" && <p className="mt-2 text-xs text-muted-foreground">{a.message}</p>}

            <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {a.facts.map(f => (
                    <div key={f.key} title={f.note} data-state={f.state}
                        className={`min-w-0 rounded-lg border px-2.5 py-1.5 ${
                            f.state === "found" ? "border-border" : f.state === "check" ? "border-amber-300 bg-amber-50" : "border-dashed border-red-300 bg-red-50"}`}>
                        <dt className="flex items-center gap-1 text-[11px] text-slate-600">
                            {f.state === "found" ? <Check className="h-3 w-3 shrink-0 text-emerald-600" />
                                : f.state === "check" ? <AlertTriangle className="h-3 w-3 shrink-0 text-amber-700" />
                                    : <CircleSlash className="h-3 w-3 shrink-0 text-red-600" />}
                            {f.label}
                        </dt>
                        <dd className={`truncate text-[13px] font-medium tabular-nums ${
                            f.state === "found" ? "text-foreground" : f.state === "check" ? "text-amber-950" : "text-red-800"}`}>
                            {f.value === null ? "Not found" : money.has(f.key) ? amount(Number(f.value)) : f.value}
                        </dd>
                        {f.note && <dd className="text-[11px] leading-snug text-amber-900">{f.note}</dd>}
                    </div>
                ))}
            </dl>

            {showLines && (
                <div className="mt-3 overflow-x-auto">
                    <table className="w-full text-xs">
                        <thead>
                            <tr className="border-b text-left text-muted-foreground">
                                <th className="py-1.5 pr-3 font-medium">Description</th>
                                <th className="py-1.5 pr-3 text-right font-medium">Quantity</th>
                                <th className="py-1.5 pr-3 text-right font-medium">Unit price</th>
                                <th className="py-1.5 text-right font-medium">Net</th>
                            </tr>
                        </thead>
                        <tbody className="tabular-nums">
                            {a.lines.map((l, i) => (
                                <tr key={i} className="border-b last:border-0">
                                    <td className="py-1.5 pr-3">{l.description}</td>
                                    <td className="py-1.5 pr-3 text-right">{l.quantity?.toLocaleString("el-GR") ?? "–"}</td>
                                    <td className="py-1.5 pr-3 text-right">{amount(l.unitPrice)}</td>
                                    <td className="py-1.5 text-right">{amount(l.net)}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}

            <footer className="mt-3 flex flex-wrap items-center gap-2">
                {a.next === "template" && (
                    <Button size="sm" onClick={studio}><Columns3 className="h-4 w-4" /> Fix in Template Studio</Button>
                )}
                {!inInvoice && a.next === "products" && <Button size="sm" onClick={open}>Choose products</Button>}
                {!inInvoice && a.next === "approve" && <Button size="sm" onClick={open}>Review and approve</Button>}
                {(unread || a.next === "read") && readAgain}
                {a.next === "read" && a.digital !== false && (
                    <Button size="sm" variant="outline" onClick={studio}><Columns3 className="h-4 w-4" /> Template Studio</Button>
                )}
                {!inInvoice && (a.next === "template" || a.next === "read") && !unread && (
                    <Button size="sm" variant="outline" onClick={open}><Eye className="h-4 w-4" /> Open invoice</Button>
                )}
                {a.lines.length > 0 && (
                    <Button size="sm" variant="ghost" aria-expanded={showLines} onClick={() => setShowLines(v => !v)}>
                        {showLines ? "Hide lines" : `Show ${a.lines.length} ${a.lines.length === 1 ? "line" : "lines"}`}
                    </Button>
                )}
                {a.digital === false && (
                    <p className="w-full text-xs text-muted-foreground">This is a scan, so it needs an engine that reads pictures. Template Studio works with digital PDFs.</p>
                )}
            </footer>
        </article>
    );
}

/** Stops one invoice, or without an id everything that waits or runs. */
export function StopButton({ invoiceId, stopping = false, onStopped }: { invoiceId?: number; stopping?: boolean; onStopped: () => void }) {
    const stop = trpc.invoices.stop.useMutation({
        onSuccess: r => {
            if (!r.stopped) toast.info("Nothing is being read any more");
            onStopped();
        },
        onError: e => toast.error(e.message),
    });
    const busy = stop.isPending || stopping;
    return (
        <Button size="sm" variant="outline" disabled={busy}
            className="shrink-0 border-red-200 text-red-700 hover:bg-red-50 hover:text-red-800"
            onClick={e => { e.stopPropagation(); stop.mutate({ invoiceId }); }}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Square className="h-3.5 w-3.5 fill-current" />}
            {busy ? "Stopping" : invoiceId === undefined ? "Stop all" : "Stop"}
        </Button>
    );
}
