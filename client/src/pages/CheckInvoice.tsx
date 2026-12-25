/** CheckInvoice.tsx — the page and the values side by side, checked with the keyboard. */
import DashboardLayout from "@/components/DashboardLayout";
import { show } from "@/components/ReliabilityCard";
import { Button } from "@/components/ui/button";
import { trpc } from "@/lib/trpc";
import type { RouterOutputs } from "@/lib/routerTypes";
import { CHECK_NAMES, fieldName } from "@shared/accuracy";
import { ArrowLeft, Check, Loader2, Pencil, X, ZoomIn, ZoomOut } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Link, useLocation, useParams, useSearch } from "wouter";

type Field = NonNullable<RouterOutputs["accuracy"]["invoice"]>["fields"][number];
type Line = RouterOutputs["accuracy"]["pages"]["lines"][number];
interface Mark { ok: boolean; correct?: string; line?: { quantity: string; price: string; amount: string } }
const greek = (n: number | null | undefined, max = 2, dots = false) => (n === null || n === undefined ? "" : n.toLocaleString("el-GR", { minimumFractionDigits: Math.min(2, max), maximumFractionDigits: max, useGrouping: dots }));
const INPUT = "h-10 w-full rounded-lg border border-input bg-white px-3 text-sm";

export default function CheckInvoice() {
    const id = Number(useParams<{ id: string }>().id);
    // Another invoice starts from the beginning.
    return <DashboardLayout><Checking key={id} id={id} random={new URLSearchParams(useSearch()).get("random") === "1"} /></DashboardLayout>;
}

function Checking({ id, random }: { id: number; random: boolean }) {
    const [, go] = useLocation(), utils = trpc.useUtils();
    const values = trpc.accuracy.invoice.useQuery({ invoiceId: id }), pages = trpc.accuracy.pages.useQuery({ invoiceId: id }, { retry: false, staleTime: Infinity });
    const [at, setAt] = useState(0), [marks, setMarks] = useState<Record<string, Mark>>({}), [editing, setEditing] = useState(false);
    const [missing, setMissing] = useState(0), [zoom, setZoom] = useState(1);
    const list = useRef<HTMLUListElement>(null), paper = useRef<HTMLDivElement>(null);
    const fields = values.data?.fields ?? [], field = fields[at] as Field | undefined, left = fields.filter(f => !marks[f.key]).length;
    const place = field && pages.data?.places[field.key]?.[0];

    const draw = trpc.accuracy.draw.useMutation({ onSuccess: r => { if (r.invoiceId) go(`/invoices/${r.invoiceId}/check?random=1`); else { toast.info("Every invoice is checked"); go("/accuracy"); } }, onError: () => go("/accuracy") });
    const save = trpc.accuracy.check.useMutation({
        onSuccess: async r => {
            // The next invoice says enough, and a message would cover the button.
            if (!random || r.corrected) toast.success("Saved", { description: r.corrected ? `${r.corrected} corrected. The app learns from it.` : "The app learns from it." });
            utils.accuracy.invalidate(); utils.bench.overview.invalidate(); utils.invoices.invalidate();
            if (random) draw.mutate(); else go(`/invoices/${id}`);
        },
    });
    const send = useCallback(() => {
        if (left || save.isPending || !fields.length) return;
        save.mutate({ invoiceId: id, sampled: random, missing, values: fields.map(f => ({ key: f.key, ...marks[f.key], correct: marks[f.key].correct?.trim() || undefined })) });
    }, [left, save, fields, id, random, missing, marks]);

    const move = useCallback((to: number) => { setEditing(false); setAt(Math.max(0, Math.min(fields.length - 1, to))); }, [fields.length]);
    /** Marks the value and goes to the next open one, also from the start again. */
    const mark = useCallback((m: Mark) => {
        if (!field || m.ok && field.value === null) return;
        const next = { ...marks, [field.key]: m };
        setMarks(next); setEditing(false);
        const order = [...fields.keys()].map(i => (at + 1 + i) % fields.length), open = order.find(i => !next[fields[i].key]);
        if (open !== undefined) setAt(open);
    }, [field, fields, marks, at]);

    useEffect(() => {
        const key = (e: KeyboardEvent) => {
            if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
            const el = e.target as HTMLElement;
            if (el.closest("input, select, textarea, [role=dialog]")) { if (e.key === "Escape") { setEditing(false); el.blur(); } return; }
            const on = el.closest("button, a");         // Enter on a button presses the button
            const k = e.key.toLowerCase();
            if (k === "enter" && !on) { e.preventDefault(); left ? mark({ ok: true }) : send(); }
            else if (k === "arrowdown" || k === "s") { e.preventDefault(); move(at + 1); }
            else if (k === "arrowup") { e.preventDefault(); move(at - 1); }
            else if ((k === "e" || k === "ε") && !values.data?.approved) { e.preventDefault(); setEditing(true); }
            else if (k === "x" || k === "χ") mark({ ok: false });
        };
        window.addEventListener("keydown", key);
        return () => window.removeEventListener("keydown", key);
    }, [mark, move, send, at, left, values.data?.approved]);

    // The value and its place come into view together.
    useEffect(() => {
        list.current?.querySelector(`[data-at="${at}"]`)?.scrollIntoView({ block: "nearest" });
        const box = paper.current, spot = box?.querySelector<HTMLElement>("[data-spot=main]");
        if (box && spot) {
            const a = box.getBoundingClientRect(), b = spot.getBoundingClientRect(), calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
            box.scrollBy({ top: b.top - a.top - a.height / 3, left: b.left - a.left - a.width / 3, behavior: calm ? "auto" : "smooth" });
        }
    }, [at, zoom, pages.data]);
    useEffect(() => { if (editing) list.current?.querySelector("form")?.scrollIntoView({ block: "nearest" }); }, [editing]);

    if (values.isLoading) return <p className="flex items-center gap-2 p-6 text-sm"><Loader2 className="h-4 w-4 animate-spin" /> Loading</p>;
    if (!values.data) return <p className="p-6 text-sm">{values.error?.message ?? "This invoice was read before the app kept its evidence. Reprocess it first."} <Link className="underline" href={`/invoices/${id}`}>Open the invoice</Link></p>;
    const data = values.data, busy = data.locked && !data.approved;

    return (
        <div className="space-y-4 text-sm" data-testid="check">
            <header className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                    <Button size="icon" variant="outline" aria-label="Back to the invoice" asChild><Link href={random ? "/accuracy" : `/invoices/${id}`}><ArrowLeft className="h-4 w-4" /></Link></Button>
                    <div>
                        <h1 className="text-xl font-semibold tracking-tight">Check side by side</h1>
                        <p className="text-slate-600">{pages.data?.label || `Invoice ${id}`}{random && ". Chosen by lot"}</p>
                    </div>
                </div>
                <p className="text-slate-600" aria-live="polite">{fields.length - left} of {fields.length} checked</p>
            </header>
            {busy && <p role="alert" className="rounded-lg bg-amber-50 px-3 py-2 text-amber-950">This invoice is being read now. Come back when it is finished.</p>}
            {data.checked && <p className="rounded-lg bg-sky-50 px-3 py-2 text-sky-950">This invoice is checked already. A new check replaces the old one.</p>}

            <div className="grid gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(22rem,1fr)]">
                {/* ── The page ── */}
                <section aria-label="The PDF" className="relative rounded-xl border bg-slate-200">
                    <div className="absolute right-3 top-3 z-10 flex gap-1.5">
                        <Button size="icon" variant="outline" className="bg-white" aria-label="Smaller" disabled={zoom <= 1} onClick={() => setZoom(z => Math.max(1, z - 0.25))}><ZoomOut className="h-4 w-4" /></Button>
                        <Button size="icon" variant="outline" className="bg-white" aria-label="Larger" disabled={zoom >= 2.5} onClick={() => setZoom(z => Math.min(2.5, z + 0.25))}><ZoomIn className="h-4 w-4" /></Button>
                    </div>
                    <div ref={paper} tabIndex={0} className="max-h-[72vh] overflow-auto rounded-xl p-3">
                        {pages.isLoading && <p className="flex items-center gap-2 p-6"><Loader2 className="h-4 w-4 animate-spin" /> Finding the values on the page</p>}
                        {pages.error && <p role="alert" className="p-6">{pages.error.message}</p>}
                        <div className="space-y-3" style={{ width: `${zoom * 100}%` }}>
                            {pages.data?.pages.map((p, n) => (
                                <div key={n} className="relative bg-white shadow-sm" style={{ aspectRatio: `${p.width} / ${p.height}` }}>
                                    <img src={p.image} alt={`Page ${n + 1}`} className="absolute inset-0 h-full w-full" />
                                    {field && (pages.data!.places[field.key] ?? []).map((b, i) => b.page === n + 1 && (
                                        <span key={i} data-spot={i ? "other" : "main"} aria-hidden className={`absolute rounded-sm ${i ? "border border-dashed border-slate-500" : "border-2 border-orange-700 bg-amber-300/25"}`}
                                            style={{ left: `calc(${b.x0 * 100}% - 5px)`, top: `calc(${b.y0 * 100}% - 4px)`, width: `calc(${(b.x1 - b.x0) * 100}% + 10px)`, height: `calc(${(b.y1 - b.y0) * 100}% + 8px)` }} />
                                    ))}
                                </div>
                            ))}
                        </div>
                    </div>
                    {pages.data && field && !place && <p className="border-t bg-white px-4 py-2.5 rounded-b-xl" role="status">
                        {!pages.data.readable ? "The words on this page could not be located. Look for the value yourself." : field.value === null ? "This value was not found. Look for it on the page." : "This value is not printed on the page in this form. Look twice."}
                    </p>}
                    {pages.data && pages.data.totalPages > pages.data.pages.length && <p className="border-t bg-white px-4 py-2 rounded-b-xl">The first {pages.data.pages.length} of {pages.data.totalPages} pages are shown.</p>}
                </section>

                {/* ── The values ── */}
                <section aria-label="The values" className="flex max-h-[calc(72vh+1.5rem)] flex-col rounded-xl border bg-white">
                    <ul ref={list} className="min-h-0 flex-1 divide-y overflow-y-auto">
                        {fields.map((f, i) => {
                            const m = marks[f.key], on = i === at, line = f.kind === "line" ? pages.data?.lines[Number(f.key.slice(5)) - 1] : undefined;
                            return (
                                <li key={f.key} data-at={i} className={on ? "bg-sky-50" : ""}>
                                    <button type="button" aria-current={on} onClick={() => move(i)} className="flex w-full items-start justify-between gap-3 px-4 py-3 text-left">
                                        <span className="min-w-0">
                                            <span className="block text-xs text-slate-600">{fieldName(f.key)}</span>
                                            <span className={`block break-words text-base font-medium ${f.now === null ? "text-red-700" : ""} ${m && !m.ok ? "line-through decoration-red-700" : ""}`}>
                                                {line ? `${line.quantity?.toLocaleString("el-GR", { maximumFractionDigits: 4 }) ?? "?"} × ${greek(line.price, 4, true) || "?"} = ${greek(line.amount, 2, true) || "?"}` : show(f)}
                                            </span>
                                            {line && <span className="block break-words text-slate-700">{line.description || "No description"}</span>}
                                            {m && !m.ok && (m.correct || m.line) && <span className="block font-medium text-emerald-800">{m.line ? `${m.line.quantity} × ${m.line.price} = ${m.line.amount}` : m.correct}</span>}
                                        </span>
                                        <span className={`mt-1 shrink-0 text-xs font-medium ${!m ? "text-slate-500" : m.ok ? "text-emerald-800" : "text-red-800"}`}>{!m ? "Open" : m.ok ? "Right" : m.correct || m.line ? "Corrected" : "Wrong"}</span>
                                    </button>
                                    {on && (
                                        <div className="space-y-2.5 px-4 pb-4">
                                            {f.checks.some(c => !c.ok) && <p className="text-xs text-amber-900">{f.checks.filter(c => !c.ok).map(c => CHECK_NAMES[c.e]?.[1]).filter(Boolean).join(" · ")}</p>}
                                            {editing ? <Edit field={f} line={line} onCancel={() => setEditing(false)} onDone={mark} /> : (
                                                <div className="flex flex-wrap gap-2">
                                                    <Button size="sm" disabled={busy || f.value === null} onClick={() => mark({ ok: true })}><Check className="h-4 w-4" /> Right <Key>Enter</Key></Button>
                                                    {!data.approved && <Button size="sm" variant="outline" disabled={busy} onClick={() => setEditing(true)}><Pencil className="h-4 w-4" /> Correct it <Key>E</Key></Button>}
                                                    <Button size="sm" variant="outline" disabled={busy} onClick={() => mark({ ok: false })}><X className="h-4 w-4" /> Only wrong <Key>X</Key></Button>
                                                    <Button size="sm" variant="ghost" onClick={() => move(at + 1)}>Later <Key>S</Key></Button>
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </li>
                            );
                        })}
                    </ul>
                    <footer className="space-y-3 rounded-b-xl border-t bg-slate-50 p-4">
                        <label className="flex items-center justify-between gap-3">Lines on the PDF that are missing here
                            <input type="number" min={0} max={999} className={`${INPUT} max-w-20`} value={missing} onChange={e => setMissing(Math.max(0, Math.min(999, Math.floor(Number(e.target.value) || 0))))} />
                        </label>
                        {save.error && <p role="alert" className="text-red-700">{save.error.message}</p>}
                        <Button className="w-full" disabled={left > 0 || busy || save.isPending || draw.isPending} onClick={send}>
                            {(save.isPending || draw.isPending) && <Loader2 className="h-4 w-4 animate-spin" />}{left ? `${left} to go` : random ? "Save, and check the next one" : "Save the check"}
                        </Button>
                        {data.approved && <p className="text-xs text-slate-600">This invoice is approved, so its values cannot be changed. Your check still counts.</p>}
                    </footer>
                </section>
            </div>
        </div>
    );
}

const Key = ({ children }: { children: string }) => <kbd aria-hidden className="ml-1 hidden rounded border border-current/30 px-1.5 text-[11px] font-normal opacity-75 sm:inline">{children}</kbd>;

function Edit({ field, line, onDone, onCancel }: { field: Field; line?: Line; onDone: (m: Mark) => void; onCancel: () => void }) {
    const [text, setText] = useState(typeof field.now === "number" ? greek(field.now) : field.now ?? "");
    const [l, setL] = useState({ quantity: greek(line?.quantity, 4), price: greek(line?.price, 4), amount: greek(line?.amount) });
    const ready = line ? Object.values(l).every(v => v.trim()) : !!text.trim();
    return (
        <form className="space-y-2.5" onSubmit={e => { e.preventDefault(); if (ready) onDone(line ? { ok: false, line: l } : { ok: false, correct: text }); }}>
            {line ? (
                <div className="grid grid-cols-3 gap-2">
                    {([["quantity", "Quantity"], ["price", "Price"], ["amount", "Amount"]] as const).map(([k, name], i) => (
                        <label key={k} className="text-xs text-slate-600">{name}<input autoFocus={!i} inputMode="decimal" className={`${INPUT} mt-1 text-foreground`} value={l[k]} onChange={e => setL(s => ({ ...s, [k]: e.target.value }))} /></label>
                    ))}
                </div>
            ) : (
                <label className="block text-xs text-slate-600">The right value
                    <input autoFocus type={field.key === "invoice_date" ? "date" : "text"} onFocus={e => { if (e.target.type === "text") e.target.select(); }} className={`${INPUT} mt-1 text-foreground`} value={text} onChange={e => setText(e.target.value)} />
                </label>
            )}
            <div className="flex gap-2"><Button size="sm" type="submit" disabled={!ready}>Use this value <Key>Enter</Key></Button><Button size="sm" type="button" variant="ghost" onClick={onCancel}>Cancel</Button></div>
        </form>
    );
}
