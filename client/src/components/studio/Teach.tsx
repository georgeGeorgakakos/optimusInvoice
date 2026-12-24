/**
 * Teach.tsx — the clerk explains, instead of being refused
 *
 *   TeachValue    "What does this text mean?" for a date, an amount or a supplier
 *   LineMeaning   what one line of this invoice means, with each possibility tried
 *   Suggestions   what a vision model points at; the clerk places what is right
 */
import { Button } from "@/components/ui/button";
import { trpc } from "@/lib/trpc";
import { LINE_NAMES, lineSentence, type LineKind } from "@shared/lineMeaning";
import { Check, GraduationCap, Loader2, Square, X } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { COLUMNS, FIELDS, duration, showValue, type Draft, type FieldKey } from "./model";
import type { RouterOutputs } from "@/lib/routerTypes";

type Suggestion = NonNullable<RouterOutputs["layoutTemplates"]["suggestState"]["result"]>;
const INPUT = "h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground";

/** Which fields can be taught. The rest is plain text and always accepted. */
export function teachKind(key: FieldKey): "date" | "money" | "vat" | null {
    if (key === "invoice_date") return "date";
    if (key === "supplier_vat") return "vat";
    return FIELDS[key].group === "Totals" ? "money" : null;
}

const HELP = {
    date: "Which date is this? The app remembers how this supplier writes dates.",
    money: "Which amount is this? The app remembers how this supplier writes numbers.",
    vat: "The app does not know this as a VAT number. It can still recognise the supplier by it. Type the number, or leave the box empty to use the whole text.",
};

export function TeachValue({ field, text, vat, name, onTaught }: {
    field: FieldKey; text: string; vat: string; name: string; onTaught: (supplierVat: string) => void;
}) {
    const kind = teachKind(field)!;
    const [value, setValue] = useState("");
    useEffect(() => {
        setValue(kind === "vat" ? (/[A-Z]{0,3}\s?\d[\d .-]{6,}\d[A-Z]{0,2}/i.exec(text)?.[0].replace(/[ .-]/g, "") ?? "") : "");
    }, [kind, text]);
    const teach = trpc.readingKnowledge.teach.useMutation({
        onSuccess: r => { toast.success("Remembered", { description: r.says }); onTaught(r.vat); },
    });
    const id = `teach-${field}`;
    return (
        <form className="space-y-2 rounded-lg bg-sky-50 p-3 text-sky-950" data-testid="teach"
            onSubmit={e => { e.preventDefault(); teach.mutate({ kind, text, value, supplierVat: vat, supplierName: name }); }}>
            <label htmlFor={id} className="flex items-start gap-2 text-sm"><GraduationCap className="mt-0.5 h-4 w-4 shrink-0" /> {HELP[kind]}</label>
            <p className="break-words rounded bg-white px-2 py-1 font-mono text-xs">{text}</p>
            <input id={id} className={INPUT} type={kind === "date" ? "date" : "text"} inputMode={kind === "money" ? "decimal" : undefined}
                placeholder={kind === "money" ? "1234.50" : kind === "vat" ? "VAT number, or empty" : undefined}
                value={value} onChange={e => { setValue(e.target.value); if (teach.error) teach.reset(); }} />
            <Button size="sm" type="submit" disabled={teach.isPending || (kind !== "vat" && !value)}>
                {teach.isPending && <Loader2 className="h-4 w-4 animate-spin" />} Remember
            </Button>
            {teach.error && <p role="alert" className="text-sm text-red-800">{teach.error.message}</p>}
        </form>
    );
}

// ─────────────────────────────────────────────────────────────────────────────
export function LineMeaning({ invoiceId, draft, onChoose }: { invoiceId: number; draft: Draft; onChoose: (l: LineKind) => void }) {
    const { lines, ...rest } = draft;
    const { data, isFetching, error } = trpc.layoutTemplates.meanings.useQuery(
        { invoiceId, ...rest }, { enabled: draft.segments.length > 0, placeholderData: p => p, refetchOnWindowFocus: false, retry: 0 }
    );
    return (
        <fieldset className="space-y-2 rounded-xl border bg-card p-4" data-testid="meaning">
            <legend className="sr-only">What one line means</legend>
            <p className="flex items-center gap-2 text-sm font-semibold" aria-hidden="true">What one line means {isFetching && <Loader2 className="h-3.5 w-3.5 animate-spin" />}</p>
            {error && <p className="text-sm text-red-700">{error.message}</p>}
            {(data?.meanings ?? []).map(m => (
                <label key={m.lines} className={`flex cursor-pointer items-start gap-2.5 rounded-lg border p-2.5 text-sm ${lines === m.lines ? "border-primary bg-primary/5" : ""}`}>
                    <input type="radio" name="lines" className="mt-1 accent-blue-700" checked={lines === m.lines} onChange={() => onChoose(m.lines)} />
                    <span className="min-w-0 flex-1">
                        <span className="font-medium">{LINE_NAMES[m.lines]}</span>
                        {m.example && (m.complete || m.fits) && (
                            <span className="block break-words text-xs text-muted-foreground">{m.example.description}: {lineSentence(m.lines, m.example)}</span>
                        )}
                        <span className={`flex items-center gap-1 text-xs ${m.complete || m.fits ? "text-emerald-700" : "text-slate-600"}`}>
                            {m.complete ? <><Check className="h-3 w-3" /> The whole invoice agrees</> : m.fits ? <><Check className="h-3 w-3" /> The lines agree</> : m.why}
                        </span>
                    </span>
                </label>
            ))}
            {data?.best && data.best !== lines && (
                <Button size="sm" variant="outline" onClick={() => onChoose(data.best!)}>Use “{LINE_NAMES[data.best]}”: it fits</Button>
            )}
        </fieldset>
    );
}

// ─────────────────────────────────────────────────────────────────────────────
export function Suggestions({ invoiceId, readable, onPlace }: {
    invoiceId: number;
    /** Fields that the app reads by itself now. */
    readable: Set<string>;
    onPlace: (s: Suggestion, fields: Set<string>, table: boolean) => void;
}) {
    const utils = trpc.useUtils();
    const { data: job } = trpc.layoutTemplates.suggestState.useQuery(
        { invoiceId }, { refetchInterval: q => (q.state.data?.state === "running" ? 2000 : false), refetchOnWindowFocus: false, retry: 0 }
    );
    const show = (s: RouterOutputs["layoutTemplates"]["suggestState"]) => utils.layoutTemplates.suggestState.setData({ invoiceId }, s);
    const start = trpc.layoutTemplates.suggest.useMutation({ onSuccess: show });
    const stop = trpc.layoutTemplates.suggestStop.useMutation({ onSuccess: show });
    const got = job?.state === "done" ? job.result : undefined;
    const [ticked, setTicked] = useState<Set<string>>(new Set());
    const [table, setTable] = useState(false);
    useEffect(() => {
        if (!got) return;
        // What the app reads already stays, unless the clerk wants the model's place.
        setTicked(new Set(got.fields.filter(f => !readable.has(f.key)).map(f => f.key)));
        setTable(got.table === "model");
    }, [got]);  // eslint-disable-line react-hooks/exhaustive-deps
    const toggle = (k: string) => setTicked(t => { const n = new Set(t); n.delete(k) || n.add(k); return n; });

    return (
        <section className="space-y-3 rounded-xl border bg-card p-4" data-testid="suggest">
            <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold">Ask a model</h3>
                {job?.state === "running" ? (
                    <Button size="sm" variant="outline" className="border-red-200 text-red-700" onClick={() => stop.mutate({ invoiceId })}><Square className="h-3.5 w-3.5 fill-current" /> Stop</Button>
                ) : (
                    <Button size="sm" variant="outline" disabled={start.isPending} onClick={() => start.mutate({ invoiceId })}>
                        {start.isPending && <Loader2 className="h-4 w-4 animate-spin" />} {got ? "Ask again" : "Suggest fields"}
                    </Button>
                )}
            </div>
            {start.error && <p role="alert" className="text-sm text-amber-900">{start.error.message}</p>}
            {job?.state === "running" ? (
                <p className="flex items-center gap-2 text-sm"><Loader2 className="h-4 w-4 animate-spin" /> {job.model} looks at the page. {duration(job.seconds ?? 0)}. You can work on and come back.</p>
            ) : job?.state === "failed" ? (
                <p className="text-sm text-amber-900">{job.error}</p>
            ) : job?.state === "stopped" ? (
                <p className="text-sm text-muted-foreground">Stopped.</p>
            ) : !got ? (
                <p className="text-xs text-muted-foreground">A model on this computer looks at the page and points at the fields. It takes minutes. You decide what is right.</p>
            ) : (
                <>
                    <p className="text-xs text-muted-foreground">{job?.model} pointed at these texts in {duration(job?.seconds ?? 0)}. It can be wrong: untick what is not right.</p>
                    <ul className="divide-y">
                        {got.fields.map(f => (
                            <li key={f.key}>
                                <label className="flex cursor-pointer items-start gap-2.5 py-1.5 text-sm">
                                    <input type="checkbox" className="mt-1 h-4 w-4 accent-blue-700" checked={ticked.has(f.key)} onChange={() => toggle(f.key)} />
                                    <span className="min-w-0 flex-1">
                                        <span className="font-medium">{FIELDS[f.key].name}</span>
                                        <span className="block break-words text-xs text-muted-foreground">
                                            {f.ok ? showValue(f.key, f.value) : readable.has(f.key) ? f.text : <>{f.text}: <span className="text-amber-800">not known yet, you can teach it</span></>}
                                            {readable.has(f.key) && " · read already"}
                                        </span>
                                    </span>
                                </label>
                            </li>
                        ))}
                        {got.table === "model" && (
                            <li>
                                <label className="flex cursor-pointer items-start gap-2.5 py-1.5 text-sm">
                                    <input type="checkbox" className="mt-1 h-4 w-4 accent-blue-700" checked={table} onChange={() => setTable(t => !t)} />
                                    <span className="min-w-0 flex-1">
                                        <span className="font-medium">Table</span>
                                        <span className="block text-xs text-muted-foreground">
                                            {got.segments.filter(s => s.label !== "ignore").map(s => COLUMNS[s.label].name).join(", ")}. {LINE_NAMES[got.lines]}
                                        </span>
                                    </span>
                                </label>
                            </li>
                        )}
                    </ul>
                    {!got.fields.length && got.table !== "model" && <p className="flex items-center gap-2 text-sm"><X className="h-4 w-4" /> The model found nothing it could point at.</p>}
                    <Button size="sm" disabled={!ticked.size && !table} onClick={() => onPlace(got, ticked, table)}>Place the ticked ones</Button>
                </>
            )}
        </section>
    );
}
