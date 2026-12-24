/** ReadingKnowledge.tsx — Knowledge Base, "Reading": what the app learned about how invoices are printed. */
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { trpc } from "@/lib/trpc";
import { LINE_NAMES, type LineKind } from "@shared/lineMeaning";
import { BookOpen, Loader2, MapPin, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

const KIND: Record<string, string> = { date: "Date", money: "Number", supplier: "Supplier", word: "Label", heading: "Column" };

export default function ReadingKnowledge({ search }: { search: string }) {
    const utils = trpc.useUtils();
    const { data, isLoading, error } = trpc.readingKnowledge.list.useQuery();
    const { data: from } = trpc.readingKnowledge.offers.useQuery(undefined, { refetchInterval: 30000 });
    const [deleting, setDeleting] = useState<number | null>(null);
    const done = () => { utils.readingKnowledge.list.invalidate(); utils.readingKnowledge.offers.invalidate(); utils.layoutTemplates.invalidate(); };
    const fail = (e: { message: string }) => { toast.error(e.message); };
    const change = trpc.readingKnowledge.change.useMutation({ onSuccess: done, onError: fail });
    const forget = trpc.readingKnowledge.forget.useMutation({ onSuccess: () => { setDeleting(null); done(); toast.success("Forgotten"); }, onError: fail });
    const accept = trpc.readingKnowledge.accept.useMutation({ onSuccess: r => { done(); toast.success(`${r.taken} accepted`); }, onError: fail });

    if (isLoading) return <p className="flex items-center gap-2 p-6 text-sm"><Loader2 className="h-4 w-4 animate-spin" /> Loading</p>;
    if (error || !data) return <p className="p-6 text-sm text-red-700">{error?.message}</p>;
    const q = search.trim().toLowerCase();
    const hit = (s: string) => !q || s.toLowerCase().includes(q);
    const rows = data.entries.filter(k => hit(`${k.says} ${k.key} ${k.suppliers.map(s => `${s.name} ${s.vat}`).join(" ")}`));
    const ready = data.entries.filter(k => k.ready && k.active);
    const offers = (from?.offers ?? []).filter(o => hit(`${o.says} ${o.siteName} ${o.name}`));

    return (
        <div className="space-y-6 p-4 text-sm">
            {ready.length > 0 && (
                <section className="rounded-xl bg-sky-50 p-4 text-sky-950" data-testid="ready">
                    <h3 className="font-semibold">Use these for every supplier?</h3>
                    <p className="mt-0.5 text-xs">Each was confirmed for {data.promoteAt} suppliers or more. New suppliers are then understood without teaching.</p>
                    <ul className="mt-2 space-y-1.5">
                        {ready.map(k => (
                            <li key={k.id} className="flex flex-wrap items-center justify-between gap-2">
                                <span>{k.says}</span>
                                <Button size="sm" disabled={change.isPending} onClick={() => change.mutate({ id: k.id, forAll: true })}>Use for all</Button>
                            </li>
                        ))}
                    </ul>
                </section>
            )}

            {offers.length > 0 && (
                <section className="rounded-xl border p-4" data-testid="offers">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="flex items-center gap-2 font-semibold"><MapPin className="h-4 w-4" /> From other locations</h3>
                        <Button size="sm" variant="outline" disabled={accept.isPending} onClick={() => accept.mutate({ ids: offers.map(o => o.id) })}>Accept all {offers.length}</Button>
                    </div>
                    <ul className="mt-2 divide-y">
                        {offers.map(o => (
                            <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                                <span>{o.says}<span className="block text-xs text-muted-foreground">{o.siteName}{o.name && o.type === "entry" ? `, for ${o.name}` : ""}</span></span>
                                <Button size="sm" variant="outline" disabled={accept.isPending} onClick={() => accept.mutate({ ids: [o.id] })}>Accept</Button>
                            </li>
                        ))}
                    </ul>
                </section>
            )}
            {from?.problem && <p className="text-xs text-amber-800">Other locations cannot be reached: {from.problem}</p>}

            {rows.length === 0 ? (
                <div className="flex flex-col items-center gap-1 py-12 text-center text-muted-foreground">
                    <BookOpen className="h-8 w-8" />
                    <p className="font-medium text-foreground">{q ? "Nothing found" : "Nothing learned yet"}</p>
                    {!q && <p className="max-w-md text-xs">When Template Studio does not understand a date, an amount or a VAT number, it asks what it means. Your answers appear here, with the labels it learns from your templates.</p>}
                </div>
            ) : (
                <div className="overflow-x-auto">
                    <table className="w-full min-w-[820px]" data-testid="reading">
                        <thead className="text-left text-xs text-muted-foreground">
                            <tr className="border-b">
                                {["What", "Meaning", "Used for", "Learned from"].map(h => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}
                                <th className="px-3 py-2 text-right font-medium">Times used</th>
                                <th className="px-3 py-2 font-medium">On</th>
                                <th className="px-3 py-2"><span className="sr-only">Delete</span></th>
                            </tr>
                        </thead>
                        <tbody>
                            {rows.map(k => (
                                <tr key={k.id} className={`border-b last:border-0 ${k.active ? "" : "text-slate-500"}`}>
                                    <td className="px-3 py-2.5">{KIND[k.kind]}</td>
                                    <td className="max-w-[340px] break-words px-3 py-2.5 font-medium">{k.says}</td>
                                    <td className="px-3 py-2.5">
                                        {k.kind === "supplier" ? k.suppliers[0]?.name || k.suppliers[0]?.vat : k.forAll ? (
                                            <>All suppliers <button type="button" className="block text-xs text-slate-600 underline underline-offset-2" onClick={() => change.mutate({ id: k.id, forAll: false })}>Only {k.suppliers.length === 1 ? "its supplier" : `its ${k.suppliers.length} suppliers`}</button></>
                                        ) : (
                                            <>{k.suppliers.map(s => s.name || s.vat).slice(0, 3).join(", ")}{k.suppliers.length > 3 ? ` and ${k.suppliers.length - 3} more` : ""}
                                                <button type="button" className="block text-xs text-slate-600 underline underline-offset-2" onClick={() => change.mutate({ id: k.id, forAll: true })}>Use for all</button></>
                                        )}
                                    </td>
                                    <td className="px-3 py-2.5">{k.source === "person" ? "This location" : k.source}</td>
                                    <td className="px-3 py-2.5 text-right tabular-nums">{k.usageCount}</td>
                                    <td className="px-3 py-2.5"><Switch checked={k.active} aria-label={`Use: ${k.says}`} onCheckedChange={active => change.mutate({ id: k.id, active })} /></td>
                                    <td className="px-3 py-2.5 text-right">
                                        {deleting === k.id
                                            ? <span className="flex justify-end gap-2"><Button size="sm" variant="destructive" onClick={() => forget.mutate({ id: k.id })}>Forget</Button><Button size="sm" variant="outline" onClick={() => setDeleting(null)}>Keep</Button></span>
                                            : <Button size="sm" variant="ghost" aria-label={`Forget: ${k.says}`} onClick={() => setDeleting(k.id)}><Trash2 className="h-4 w-4" /></Button>}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </div>
    );
}

/** On an invoice: which template read it, what a line means, and what had to be known. */
export function HowItWasRead({ info }: { info: any }) {
    const { data } = trpc.readingKnowledge.list.useQuery(undefined, { enabled: (info?.knowledge?.length ?? 0) > 0 });
    const used = (data?.entries ?? []).filter(k => info?.knowledge?.includes(k.id));
    if (!info?.meaning && !used.length) return null;
    return (
        <section className="rounded-xl border border-slate-200 bg-white p-4 text-sm" data-testid="how-read">
            <h3 className="font-semibold">How it was read</h3>
            <dl className="mt-2 grid gap-3 sm:grid-cols-3">
                <div><dt className="text-xs text-slate-500">Template</dt><dd>{info.name || (info.auto ? "None, from the page itself" : info.vat)}</dd></div>
                <div><dt className="text-xs text-slate-500">What one line means</dt><dd>{LINE_NAMES[(info.meaning ?? "unit") as LineKind]}</dd></div>
                <div><dt className="text-xs text-slate-500">Knowledge used</dt><dd>{used.length ? used.map(k => <span key={k.id} className="block">{k.says}</span>) : "None needed"}</dd></div>
            </dl>
        </section>
    );
}
