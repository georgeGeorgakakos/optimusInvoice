/** PagesCard.tsx — which pages of an uploaded file this invoice has, and correcting it. */
import { Button } from "@/components/ui/button";
import { trpc } from "@/lib/trpc";
import { AlertTriangle, Files, Loader2, Scissors } from "lucide-react";
import { toast } from "sonner";
import { useLocation } from "wouter";

const show = (p: number[]) => (p.length > 1 ? `Pages ${p[0]}–${p[p.length - 1]}` : `Page ${p[0]}`);

export default function PagesCard({ invoiceId, status }: { invoiceId: number; status?: string }) {
    const [, go] = useLocation();
    const utils = trpc.useUtils();
    const { data } = trpc.invoices.pages.useQuery({ invoiceId });
    const done = () => { utils.invoices.invalidate(); };
    const fail = (e: { message: string }) => { toast.error(e.message); };
    const join = trpc.invoices.joinPrevious.useMutation({ onSuccess: r => { done(); toast.success("Joined. The invoice is read again"); go(`/invoices/${r.invoiceId}`); }, onError: fail });
    const split = trpc.invoices.splitBefore.useMutation({ onSuccess: () => { done(); toast.success("Split. Both invoices are read again"); }, onError: fail });
    if (!data || data.filePages < 2) return null;
    const busy = join.isPending || split.isPending;
    const locked = data.locked || status === "processing";
    return (
        <section data-testid="pages" className={`rounded-xl border p-4 text-sm ${data.sure ? "border-slate-200 bg-white" : "border-amber-300 bg-amber-50"}`}>
            <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="flex items-center gap-2 font-semibold">
                    {data.sure ? <Files className="h-4 w-4 text-slate-500" /> : <AlertTriangle className="h-4 w-4 text-amber-700" />}
                    {show(data.pages)} of {data.filePages} in {data.fileName}
                </h3>
                {data.previous && !locked && (
                    <Button size="sm" variant="outline" disabled={busy} onClick={() => join.mutate({ invoiceId })}>
                        {join.isPending && <Loader2 className="h-4 w-4 animate-spin" />} Join with the previous invoice
                    </Button>
                )}
            </div>
            <p className="mt-1 text-xs text-slate-600">
                {data.sure ? `${data.invoices.length === 1 ? "One invoice" : `${data.invoices.length} invoices`} in this file.` : "Please check which pages belong together."} Reason: {data.why}.
            </p>
            {data.invoices.length > 1 && (
                <ul className="mt-3 flex flex-wrap gap-2">
                    {data.invoices.map(i => (
                        <li key={i.id}>
                            <button type="button" aria-current={i.id === invoiceId ? "page" : undefined} onClick={() => go(`/invoices/${i.id}`)}
                                className={`rounded-lg border px-3 py-1.5 text-xs ${i.id === invoiceId ? "border-primary bg-primary/5 font-semibold" : "border-slate-200 bg-white hover:border-slate-400"}`}>
                                {show(i.pages)}
                            </button>
                        </li>
                    ))}
                </ul>
            )}
            {data.pages.length > 1 && !locked && (
                <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                    <Scissors className="h-3.5 w-3.5" /> A new invoice starts on
                    {data.pages.slice(1).map(p => (
                        <Button key={p} size="sm" variant="outline" className="h-7 px-2 text-xs" disabled={busy} onClick={() => split.mutate({ invoiceId, page: p })}>page {p}</Button>
                    ))}
                </div>
            )}
        </section>
    );
}
