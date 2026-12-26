/** Invoice lines without a product. One choice covers every line with the same code. */
import { Button } from "@/components/ui/button";
import { trpc } from "@/lib/trpc";
import { CheckCircle2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { NoMeaning } from "@/components/books/parts";
import Evidence from "./Evidence";
import ProductPicker from "./ProductPicker";
import { useProductsChanged } from "./ProductsTable";

/** What happened after a choice, in one message. Also used on the invoice page. */
export function tellChoice(r: { erpCode: string; added: boolean; remembered: boolean; notRemembered: string | null; newRules: { pattern: string }[]; also: number }) {
    const notes = [
        r.added && "Added to your product list.",
        r.remembered ? "Remembered for this supplier."
            : r.notRemembered === "no_supplier" ? "Not remembered, because the supplier was not read on this invoice."
            : r.notRemembered === "off" ? "Not remembered, because learning is switched off."
            : "Not remembered, because the line has no code or description.",
        r.also > 0 && `${r.also} more ${r.also === 1 ? "line was" : "lines were"} matched too.`,
        r.newRules.length > 0 && "A new rule was learned. See Learned Rules.",
    ].filter(Boolean).join(" ");
    toast.success(`Matched to ${r.erpCode}`, { description: notes });
}

export default function WaitingLines() {
    const changed = useProductsChanged();
    const { data, isLoading, error } = trpc.erpModel.waiting.useQuery();
    const choose = trpc.products.confirmMatch.useMutation({
        onSuccess: r => { if (r.ok) tellChoice(r); }, onError: e => { toast.error(e.message); }, onSettled: changed,
    });
    const again = trpc.erpModel.matchWaiting.useMutation({
        onSuccess: r => { toast.success(r.matched ? `${r.matched} lines matched` : "No line could be matched with certainty", { description: `${r.waiting} still waiting` }); },
        onError: e => { toast.error(e.message); }, onSettled: changed,
    });
    // Lines without a good suggestion are also compared by meaning. That takes longer, so the list is shown first.
    const weak = (data?.rows ?? []).filter(r => !r.best || r.best.confidence < 75).slice(0, 40).map(r => r.lineItemId);
    const meaning = trpc.erpModel.waitingByMeaning.useQuery({ lineIds: weak }, { enabled: weak.length > 0, staleTime: 60000, retry: false });
    if (isLoading || error) return <p className="py-10 text-center text-sm text-muted-foreground">{error?.message ?? "Loading…"}</p>;
    if (!data?.rows.length)
        return (
            <div className="rounded-xl border border-dashed px-6 py-14 text-center">
                <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-600" />
                <p className="mt-2 font-semibold">No line is waiting</p>
                <p className="text-sm text-muted-foreground">Every line on the invoices under review has a product.</p>
            </div>
        );

    return (
        <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="max-w-2xl text-sm text-muted-foreground">Choose a product once. The app remembers it for this supplier and fills in the other lines with the same code.</p>
                <Button size="sm" variant="outline" disabled={again.isPending} onClick={() => again.mutate()}>
                    <RefreshCw className={`h-4 w-4 ${again.isPending ? "animate-spin" : ""}`} /> Match again
                </Button>
            </div>
            <ul className="divide-y rounded-xl border bg-card">
                {data.rows.map(row => {
                    const near = meaning.data?.best[row.lineItemId], r = near && near.confidence > (row.best?.confidence ?? 0) ? { ...row, best: near } : row;
                    return (
                    <li key={r.lineItemId} className="grid items-center gap-3 px-4 py-3 md:grid-cols-[1fr_minmax(0,20rem)_15rem]">
                        <div className="min-w-0">
                            <p className="text-sm font-medium">{r.supplierCode && <span className="mr-2 font-mono">{r.supplierCode}</span>}{r.description}</p>
                            <p className="text-xs text-muted-foreground">
                                {r.supplierName || "Supplier not read"}, <a className="underline" href={`/invoices/${r.invoiceId}`}>invoice {r.invoiceId}</a>{r.count > 1 && `, ${r.count} lines`}
                            </p>
                        </div>
                        {r.best ? (
                            <button type="button" disabled={choose.isPending} onClick={() => choose.mutate({ lineItemId: r.lineItemId, erpCode: r.best!.erpCode })}
                                className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-left text-sm hover:border-emerald-500 disabled:opacity-60">
                                <span className="font-mono font-medium">{r.best.erpCode}</span> <span className="text-emerald-900/80">{r.best.description}</span>
                                <span className="block text-xs text-emerald-900/80">{r.best.confidence}%. {r.best.reason}</span>
                                <Evidence of={r.best} />
                            </button>
                        ) : <span className="text-sm text-muted-foreground">{meaning.isLoading && weak.includes(r.lineItemId) ? "Comparing by meaning…" : "No similar product"}</span>}
                        <ProductPicker label={`Product for ${r.supplierCode || r.description}`} onPick={erpCode => choose.mutate({ lineItemId: r.lineItemId, erpCode })} />
                    </li>
                    );
                })}
            </ul>
            {meaning.data && !meaning.data.ready && <div className="text-sm"><NoMeaning what="Only codes and words are compared." /></div>}
            {data.more > 0 && <p className="text-sm text-muted-foreground">{data.more} more codes appear when these are done.</p>}
        </div>
    );
}
