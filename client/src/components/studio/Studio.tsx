/** The editor: palette, page, prompt, and what the template can do so far. */
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { trpc } from "@/lib/trpc";
import { MotionConfig, motion } from "framer-motion";
import {
    AlertTriangle, CheckCircle2, FlaskConical, Loader2, Minus, Plus, Redo2, Scissors, Send, Sparkles, Trash2, Undo2, Wand2, Zap,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import Canvas, { boxAt, type CanvasHandle, type Point } from "./Canvas";
import Notice from "./Notice";
import Palette from "./Palette";
import { LineMeaning, Suggestions, TeachValue, teachKind } from "./Teach";
import {
    COLUMNS, COLUMN_COLOR, COLUMN_LABELS, FIELDS, MIN_COLUMN, duration, fieldColor, labelColumn, money, putField, round, showValue, toDraft,
    type Cargo, type ColumnLabel, type Draft, type FieldKey,
} from "./model";
import { useDraft } from "./useDraft";

const EXAMPLES = [
    "Find the table again",
    "Το σύνολο που θέλω είναι το πληρωτέο",
    "The discount column is in euros",
    "Remove the payment method",
];

export default function Studio({ invoiceId }: { invoiceId: number }) {
    const utils = trpc.useUtils();
    const inspect = trpc.layoutTemplates.inspect.useQuery(
        { invoiceId },
        { refetchOnWindowFocus: false, retry: 1, staleTime: Infinity }
    );
    const doc = inspect.data;
    const { draft, dragging, canUndo, canRedo, set, undo, redo, reset } = useDraft();

    const [vat, setVat] = useState("");
    const [name, setName] = useState("");
    const [note, setNote] = useState("");
    const [anySupplier, setAnySupplier] = useState(false);
    const [selected, setSelected] = useState<string | null>(null);
    const [correcting, setCorrecting] = useState<string | null>(null);     // a field whose value was read wrongly
    const [sheet, setSheet] = useState(0);
    const [zoom, setZoom] = useState(1);
    const [scanning, setScanning] = useState(false);
    const loaded = useRef(false);
    const saved = doc?.saved.find(t => t.supplierVat === vat) ?? null;

    const scan = useCallback(() => {
        setScanning(true);
        setTimeout(() => setScanning(false), 1500);
    }, []);

    // First load: the saved template of this supplier, else the automatic placement.
    useEffect(() => {
        if (!doc || loaded.current) return;
        loaded.current = true;
        const first = doc.saved[0];
        const start = first?.supplierVat ?? doc.vats[0] ?? "";
        setVat(start);
        setName(first?.supplierName || (start === doc.issuerVat || !doc.issuerVat ? doc.issuerName : ""));
        setNote(first?.note ?? "");
        setAnySupplier(first?.anySupplier ?? false);
        // A template from before has columns only: keep them and add the fields.
        reset(toDraft(first ? { ...first, fields: first.fields.length ? first.fields : doc.layout.fields } : doc.layout));
        scan();
    }, [doc, reset, scan]);

    // ── Live reading, shortly after the last change ──────────────────────────
    const [settled, setSettled] = useState<Draft | null>(null);
    useEffect(() => {
        if (!draft.segments.length || dragging) return;
        const t = setTimeout(() => setSettled(draft), 250);
        return () => clearTimeout(t);
    }, [draft, dragging]);
    const preview = trpc.layoutTemplates.preview.useQuery(
        { invoiceId, ...(settled ?? draft) },
        { enabled: !!settled && !!doc?.digital, placeholderData: prev => prev, refetchOnWindowFocus: false, retry: 0 }
    );
    const checking = settled !== draft || preview.isFetching;
    const read = preview.error ? undefined : preview.data;
    const trusted = !checking && read?.trusted === true;
    const complete = !checking && read?.complete === true;
    const failed = useMemo(
        () => new Set(checking || !read ? [] : draft.fields.filter(f => read.fields[f.key]?.ok === false).map(f => f.key as string)),
        [checking, read, draft.fields]
    );

    // The supplier's own name on the page is a good first name for the template.
    const readName = read?.fields.supplier_name?.ok ? String(read.fields.supplier_name.value) : "";
    useEffect(() => {
        // An earlier reading can have taken another text for the name ("VAT Registration").
        if (readName) setName(n => (!n || (n === doc?.issuerName && !doc.saved.length) ? readName : n));
    }, [readName, doc]);

    // ── Drag from the palette ────────────────────────────────────────────────
    const canvas = useRef<CanvasHandle>(null);
    const stage = useRef<HTMLDivElement>(null);
    const [cargo, setCargo] = useState<Cargo | null>(null);
    const [armed, setArmed] = useState<Cargo | null>(null);
    const [pointer, setPointer] = useState<{ x: number; y: number } | null>(null);
    const hover = cargo && pointer ? canvas.current?.at(pointer.x, pointer.y) ?? null : null;

    const place = useCallback((c: Cargo, p: Point) => {
        const page = doc?.sheets[sheet];
        if (!page) return;
        if (c.kind === "field") {
            const box = { key: c.key, end: sheet > 0, ...boxAt(page, p) };
            set(d => ({ ...d, fields: putField(d.fields, box) }));
            setSelected(c.key);
        } else {
            const i = draft.segments.findIndex(s => p.x >= s.x0 && p.x < s.x1);
            if (sheet > 0) toast.info("Columns are marked on the first page");
            else if (i < 0 || p.y < draft.top - 0.04) toast.info("Drop a column type on the table");
            else {
                set(d => ({ ...d, segments: labelColumn(d.segments, i, c.label) }));
                setSelected(`segment-${i}`);
            }
        }
    }, [doc, sheet, draft.segments, draft.top, set]);

    const pick = (c: Cargo, e: ReactPointerEvent) => {
        if (e.button !== 0) return;
        const from = { x: e.clientX, y: e.clientY };
        let moved = false, last = from, frame = 0;
        const id = e.pointerId;
        // Near the edge of the stage, scroll it so that the whole page can be reached.
        const scroll = () => {
            const r = stage.current?.getBoundingClientRect();
            if (moved && r && last.x > r.left && last.x < r.right) {
                const d = last.y > r.bottom - 50 ? 12 : last.y < r.top + 50 ? -12 : 0;
                if (d) stage.current!.scrollBy(0, d);
            }
            frame = requestAnimationFrame(scroll);
        };
        const move = (ev: PointerEvent) => {
            if (ev.pointerId !== id) return;
            last = { x: ev.clientX, y: ev.clientY };
            if (!moved && Math.hypot(last.x - from.x, last.y - from.y) < 5) return;
            if (!moved) {
                moved = true;
                setArmed(null);
                setCargo(c);
            }
            setPointer(last);
        };
        const stop = (ev: Event) => {
            if (ev instanceof PointerEvent && ev.pointerId !== id) return;
            if (ev instanceof KeyboardEvent && ev.key !== "Escape") return;
            window.removeEventListener("pointermove", move);
            window.removeEventListener("pointerup", stop);
            window.removeEventListener("pointercancel", stop);
            window.removeEventListener("keydown", stop);
            cancelAnimationFrame(frame);
            setCargo(null);
            setPointer(null);
            if (ev.type !== "pointerup") return;
            if (!moved) return arm(c);              // a click: place it with a second click
            const p = canvas.current?.at(last.x, last.y);
            if (p) placeNow.current(c, p);
        };
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", stop);
        window.addEventListener("pointercancel", stop);
        window.addEventListener("keydown", stop);
        frame = requestAnimationFrame(scroll);
    };
    const placeNow = useRef(place);
    placeNow.current = place;
    const arm = (c: Cargo) => setArmed(a => (JSON.stringify(a) === JSON.stringify(c) ? null : c));

    // ── Keyboard ─────────────────────────────────────────────────────────────
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") setArmed(null);
            if ((e.target as HTMLElement).matches?.("input, textarea, select")) return;
            if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "z") return;
            e.preventDefault();
            e.shiftKey ? redo() : undo();
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [undo, redo]);

    // ── Prompt ───────────────────────────────────────────────────────────────
    const [, go] = useLocation();
    const [prompt, setPrompt] = useState("");
    const assist = trpc.layoutTemplates.assist.useMutation({
        onSuccess: r => {
            if (r.changes.length) set(d => toDraft({ ...d, segments: r.segments, fields: r.fields, top: r.top }));
        },
    });
    const ask = () => prompt.trim().length >= 3 && !assist.isPending && assist.mutate({ invoiceId, ...draft, instruction: prompt.trim() });

    // ── Teaching ─────────────────────────────────────────────────────────────
    const taught = async (supplierVat: string) => {
        setCorrecting(null);
        if (selected === "supplier_vat") {
            await inspect.refetch();            // the supplier is recognised from now on
            setVat(supplierVat);
        }
        utils.layoutTemplates.preview.invalidate();
        utils.layoutTemplates.meanings.invalidate();
        utils.readingKnowledge.list.invalidate();
    };
    const accept = trpc.readingKnowledge.accept.useMutation({
        onSuccess: async () => {
            loaded.current = false;             // show the template that was accepted
            await inspect.refetch();
            utils.layoutTemplates.list.invalidate();
            toast.success("The template is used here too");
        },
        onError: e => toast.error(e.message),
    });

    // ── Try-out and saving ───────────────────────────────────────────────────
    const [ticked, setTicked] = useState<Set<number>>(new Set());
    const [triedOn, setTriedOn] = useState<Draft | null>(null);
    const tryOut = trpc.layoutTemplates.tryOut.useMutation({
        onSuccess: rows => {
            setTriedOn(draft);
            setTicked(new Set(rows.filter(r => (complete ? r.complete : r.trusted)).map(r => r.invoiceId)));
        },
        onError: e => toast.error(e.message),
    });
    const tried = triedOn === draft ? tryOut.data : undefined;
    const confirm = trpc.layoutTemplates.confirm.useMutation({
        onSuccess: t => {
            if (t.reread) toast.success("This invoice is being read again with the template", {
                action: { label: "Open invoice", onClick: () => go(`/invoices/${invoiceId}`) },
            });
            toast.success(
                t.status === "active" ? `Template active for ${t.supplierName}` : `Saved. ${t.required - t.confirmations} more invoices to go`
            );
            if (t.learned.length) toast.info("Also learned", { description: t.learned.join(". ") });
            utils.layoutTemplates.list.invalidate();
            utils.readingKnowledge.list.invalidate();
            inspect.refetch();
        },
        onError: e => toast.error(e.message),
    });
    const counted = new Set([...(saved?.confirmedInvoiceIds ?? []), invoiceId, ...(tried ? Array.from(ticked) : [])]);
    const save = (early: boolean) =>
        confirm.mutate({
            invoiceId, ...draft, supplierVat: vat, supplierName: name.trim(), note: note.trim(), anySupplier,
            early: early || (saved?.early ?? false), alsoInvoiceIds: tried ? Array.from(ticked) : [],
        });

    // ── States ───────────────────────────────────────────────────────────────
    if (inspect.isLoading) {
        return (
            <div className="flex h-72 items-center justify-center gap-2 rounded-2xl bg-slate-900 text-sm text-slate-300">
                <Loader2 className="h-4 w-4 animate-spin" /> Reading the invoice
            </div>
        );
    }
    if (inspect.error || !doc) {
        return (
            <Notice title="This invoice could not be opened" text={inspect.error?.message ?? "Unknown error"}>
                <Button variant="outline" onClick={() => inspect.refetch()}>Try again</Button>
            </Notice>
        );
    }
    if (!doc.digital) {
        return (
            <Notice
                title={doc.ocr === false ? "The words of this scan can't be read here" : "No words found on this scan"}
                text={doc.ocr === false
                    ? "The reading service has no Tesseract. Update it to the current version, and the Studio works with scans too."
                    : "The page may be empty, very faint or turned on its side. Scan it again at 300 dpi, upright, and open it here."}
            />
        );
    }

    const segment = selected?.startsWith("segment-") ? Number(selected.slice(8)) : -1;
    const column = draft.segments[segment];
    const field = draft.fields.find(f => f.key === selected);
    const fieldRead = field && !checking ? read?.fields[field.key] : undefined;
    const problems = preview.error ? [preview.error.message] : read ? [...read.reasons, ...read.missing] : [];
    const canSave = trusted && !!vat && !!name.trim() && !confirm.isPending;
    const enough = counted.size >= doc.required || saved?.early;

    return (
        <MotionConfig reducedMotion="user">
            {doc.vats.length === 0 && (
                <Notice
                    title="No supplier ΑΦΜ found on this invoice"
                    text="Drag “Supplier ΑΦΜ” onto a text that this supplier prints on every invoice, such as its VAT number, website or full name. The app then asks to remember it."
                />
            )}

            {doc.scan && (
                <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-950" data-testid="scan-note">
                    <strong>This is a scan.</strong> Its words were read from the picture, so a letter or a digit can be wrong. Place the fields as usual, and compare the values with the page before you save.
                </p>
            )}

            {doc.offer && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-sky-50 p-4 text-sm text-sky-950" data-testid="offer">
                    <p><strong>{doc.offer.siteName}</strong> already taught this supplier ({doc.offer.name}, {doc.offer.confirmations} {doc.offer.confirmations === 1 ? "invoice" : "invoices"} confirmed).</p>
                    <Button size="sm" disabled={accept.isPending} onClick={() => accept.mutate({ ids: [doc.offer!.id] })}>Use their template</Button>
                </div>
            )}

            <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-[220px_minmax(0,1fr)] 2xl:grid-cols-[230px_minmax(0,1fr)_340px]">
                <div className="lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:overflow-y-auto lg:pr-1">
                    <Palette draft={draft} preview={read} armed={armed} selected={selected} onPick={pick} onArm={arm} />
                </div>

                {/* ── Stage ── */}
                <div className="order-first min-w-0 overflow-hidden rounded-2xl bg-slate-950 lg:order-none text-slate-200 shadow-xl">
                    <div className="flex flex-wrap items-center gap-1.5 border-b border-white/10 px-3 py-2">
                        <Tool
                            label="Place automatically"
                            icon={Wand2}
                            text="Place automatically"
                            onClick={() => {
                                set(() => toDraft(doc.layout));
                                setSelected(null);
                                scan();
                            }}
                        />
                        <Tool label="Undo" icon={Undo2} onClick={undo} disabled={!canUndo} />
                        <Tool label="Redo" icon={Redo2} onClick={redo} disabled={!canRedo} />
                        <span className="mx-1 h-5 w-px bg-white/15" />
                        <Tool label="Zoom out" icon={Minus} onClick={() => setZoom(z => Math.max(0.6, z - 0.2))} disabled={zoom <= 0.61} />
                        <span className="w-11 text-center text-xs tabular-nums">{Math.round(zoom * 100)}%</span>
                        <Tool label="Zoom in" icon={Plus} onClick={() => setZoom(z => Math.min(2, z + 0.2))} disabled={zoom >= 1.99} />
                        {doc.sheets.length > 1 && (
                            <div role="tablist" aria-label="Page" className="ml-auto flex rounded-lg bg-white/10 p-0.5 text-xs">
                                {["First page", "Last page"].map((t, i) => (
                                    <button key={t} role="tab" aria-selected={sheet === i} onClick={() => setSheet(i)}
                                        className={`rounded-md px-3 py-1 ${sheet === i ? "bg-white font-medium text-slate-900" : "text-slate-300 hover:text-white"}`}>
                                        {t}
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>

                    <div
                        ref={stage}
                        className="max-h-[calc(100vh-22rem)] min-h-[420px] overflow-auto p-6 sm:p-10"
                        style={{ backgroundImage: "radial-gradient(rgba(148,163,184,0.22) 1px, transparent 1px)", backgroundSize: "18px 18px" }}
                    >
                        <Canvas
                            ref={canvas}
                            sheet={doc.sheets[sheet]}
                            end={sheet > 0}
                            draft={draft}
                            set={set}
                            selected={selected}
                            onSelect={setSelected}
                            cargo={cargo}
                            hover={hover}
                            armed={!!armed}
                            onPlace={p => {
                                if (armed) place(armed, p);
                                setArmed(null);
                            }}
                            scanning={scanning}
                            zoom={zoom}
                            failed={failed}
                        />
                    </div>

                    {/* ── Prompt ── */}
                    <form
                        className="border-t border-white/10 bg-slate-900 p-3"
                        onSubmit={e => {
                            e.preventDefault();
                            ask();
                        }}
                    >
                        {armed ? (
                            <p className="flex h-11 items-center justify-between gap-3 px-1 text-sm" role="status">
                                <span>
                                    Click the page to place <strong>{armed.kind === "field" ? FIELDS[armed.key].name : COLUMNS[armed.label].name}</strong>
                                </span>
                                <button type="button" className="rounded px-2 py-1 text-slate-300 underline underline-offset-2 hover:text-white" onClick={() => setArmed(null)}>
                                    Cancel
                                </button>
                            </p>
                        ) : (
                            <div className="flex items-center gap-2 rounded-xl border border-white/15 bg-slate-950 pl-3 pr-1.5 focus-within:border-cyan-400">
                                <Sparkles className="h-4 w-4 shrink-0 text-cyan-400" />
                                <input
                                    aria-label="Tell the model what to change"
                                    placeholder="Tell your model what to change, in Greek or English"
                                    maxLength={500}
                                    value={prompt}
                                    onChange={e => setPrompt(e.target.value)}
                                    className="h-11 min-w-0 flex-1 bg-transparent text-sm text-white placeholder:text-slate-400 focus:outline-none"
                                />
                                <Button type="submit" size="sm" disabled={prompt.trim().length < 3 || assist.isPending} className="bg-cyan-400 text-slate-950 hover:bg-cyan-300">
                                    {assist.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Apply
                                </Button>
                            </div>
                        )}
                        <div aria-live="polite" className="px-1 pt-2 text-xs" data-testid="assist">
                            {assist.isPending ? (
                                <Elapsed />
                            ) : assist.error ? (
                                <p className="text-amber-300">{assist.error.message}</p>
                            ) : assist.data ? (
                                <div className="space-y-0.5">
                                    {assist.data.changes.map(c => <p key={c} className="text-emerald-300">{c}</p>)}
                                    {assist.data.refused.map(c => <p key={c} className="text-amber-300">{c}</p>)}
                                    {!assist.data.changes.length && !assist.data.refused.length && <p className="text-amber-300">The model found nothing to change. Name the field and the text next to it.</p>}
                                    {assist.variables && !note.includes(assist.variables.instruction) && (
                                        <button
                                            type="button"
                                            className="text-slate-300 underline underline-offset-2 hover:text-white"
                                            onClick={() => {
                                                setNote(n => [n, assist.variables!.instruction].filter(Boolean).join(". ").slice(0, 500));
                                                toast.success("Added to the note for this supplier");
                                            }}
                                        >
                                            Also remember this for the supplier
                                        </button>
                                    )}
                                </div>
                            ) : (
                                <div className="flex flex-wrap gap-1.5">
                                    {EXAMPLES.map(x => (
                                        <button key={x} type="button" onClick={() => setPrompt(x)} className="rounded-full border border-white/15 px-2.5 py-1 text-slate-300 hover:border-cyan-400 hover:text-white">
                                            {x}
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>
                    </form>
                </div>

                {/* ── Results ── */}
                <aside className="grid gap-4 lg:col-span-2 lg:grid-cols-2 2xl:sticky 2xl:top-20 2xl:col-span-1 2xl:max-h-[calc(100vh-6rem)] 2xl:grid-cols-1 2xl:overflow-y-auto">
                    <Status {...{ checking, complete, trusted, problems }} seconds={read?.seconds} before={doc.lastSeconds} lines={read?.items.length ?? 0} />

                    {(field || column) && (
                        <div className="space-y-3 rounded-xl border bg-card p-4" data-testid="selection">
                            {field ? (
                                <>
                                    <p className="text-sm font-semibold" style={{ color: fieldColor(field.key) }}>{FIELDS[field.key].name}</p>
                                    <p className="break-words text-sm">
                                        {!fieldRead ? "Reading" : fieldRead.ok ? showValue(field.key, fieldRead.value) : fieldRead.text ? `“${fieldRead.text}” does not fit this field` : "Nothing is printed here"}
                                    </p>
                                    <p className="text-xs text-muted-foreground">
                                        {fieldRead?.label ? `Follows the printed text “${fieldRead.label}”` : "No printed label nearby, so it stays in this place"}
                                    </p>
                                    {fieldRead && teachKind(field.key) && fieldRead.text && (
                                        !fieldRead.ok || correcting === field.key ? (
                                            <TeachValue key={field.key} field={field.key} text={fieldRead.text} vat={vat} name={name.trim()} onTaught={taught} />
                                        ) : teachKind(field.key) !== "vat" ? (
                                            <button type="button" className="block text-xs text-slate-600 underline underline-offset-2 hover:text-foreground" onClick={() => setCorrecting(field.key)}>
                                                This value is wrong
                                            </button>
                                        ) : null
                                    )}
                                    <Button variant="outline" size="sm" onClick={() => {
                                        set(d => ({ ...d, fields: d.fields.filter(f => f.key !== field.key) }));
                                        setSelected(null);
                                    }}>
                                        <Trash2 className="h-4 w-4" /> Remove
                                    </Button>
                                </>
                            ) : (
                                <>
                                    <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
                                        Selected column
                                        <select
                                            value={column.label}
                                            onChange={e => set(d => ({ ...d, segments: labelColumn(d.segments, segment, e.target.value as ColumnLabel) }))}
                                            className="h-10 rounded-lg border border-input bg-card px-3 text-sm font-semibold"
                                            style={{ color: COLUMN_COLOR }}
                                        >
                                            {COLUMN_LABELS.map(l => <option key={l} value={l}>{COLUMNS[l].name}</option>)}
                                        </select>
                                    </label>
                                    <div className="grid grid-cols-2 gap-2">
                                        <Button variant="outline" size="sm" disabled={column.x1 - column.x0 < MIN_COLUMN * 2} onClick={() =>
                                            set(d => {
                                                const s = d.segments[segment], mid = round((s.x0 + s.x1) / 2);
                                                return { ...d, segments: [...d.segments.slice(0, segment), { ...s, x1: mid }, { label: "ignore", x0: mid, x1: s.x1 }, ...d.segments.slice(segment + 1)] };
                                            })
                                        }>
                                            <Scissors className="h-4 w-4" /> Split
                                        </Button>
                                        <Button variant="outline" size="sm" disabled={draft.segments.length < 2} onClick={() => {
                                            const into = segment > 0 ? segment - 1 : 1;
                                            set(d => ({
                                                ...d,
                                                segments: d.segments
                                                    .map((s, i) => i === into ? { ...s, x0: Math.min(s.x0, d.segments[segment].x0), x1: Math.max(s.x1, d.segments[segment].x1) } : s)
                                                    .filter((_, i) => i !== segment),
                                            }));
                                            setSelected(null);
                                        }}>
                                            <Trash2 className="h-4 w-4" /> Remove
                                        </Button>
                                    </div>
                                </>
                            )}
                        </div>
                    )}

                    {settled && <LineMeaning invoiceId={invoiceId} draft={settled} onChoose={lines => set(d => ({ ...d, lines }))} />}

                    <Suggestions
                        invoiceId={invoiceId}
                        readable={new Set(Object.entries(read?.fields ?? {}).filter(([, f]) => f.ok).map(([k]) => k))}
                        onPlace={(s, keys, table) => {
                            set(d => ({
                                ...d,
                                ...(table ? { segments: toDraft({ segments: s.segments, top: s.top }).segments, top: s.top, lines: s.lines } : {}),
                                fields: s.fields.filter(f => keys.has(f.key)).reduce((all, f) => putField(all, toDraft({ segments: [], top: 0, fields: [f.box] }).fields[0]), d.fields),
                            }));
                            toast.success("Placed. Check what the panel at the top says");
                        }}
                    />

                    <div className="space-y-3 rounded-xl border bg-card p-4">
                        <div className="flex items-center justify-between gap-2">
                            <h3 className="text-sm font-semibold">Earlier invoices</h3>
                            <Button variant="outline" size="sm" disabled={!trusted || !vat || tryOut.isPending} onClick={() => tryOut.mutate({ invoiceId, ...draft, supplierVat: vat })}>
                                {tryOut.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <FlaskConical className="h-4 w-4" />} Try it on them
                            </Button>
                        </div>
                        {!tried ? (
                            <p className="text-xs text-muted-foreground">Reads other invoices of this supplier with this template, without saving anything.</p>
                        ) : tried.length === 0 ? (
                            <p className="text-xs text-muted-foreground">There is no other readable invoice from ΑΦΜ {vat} yet.</p>
                        ) : (
                            <>
                                <ul className="divide-y" data-testid="tried">
                                    {tried.map(r => {
                                        const good = complete ? r.complete : r.trusted;
                                        return (
                                            <li key={r.invoiceId} className="py-2 text-sm">
                                                <label className={`flex items-start gap-2.5 ${good ? "cursor-pointer" : ""}`}>
                                                    <input
                                                        type="checkbox" className="mt-1 h-4 w-4 accent-emerald-600" disabled={!good} checked={good && ticked.has(r.invoiceId)}
                                                        onChange={() => setTicked(t => {
                                                            const n = new Set(t);
                                                            n.delete(r.invoiceId) || n.add(r.invoiceId);
                                                            return n;
                                                        })}
                                                    />
                                                    <span className="min-w-0 flex-1">
                                                        <span className="flex justify-between gap-2 font-medium">
                                                            <span className="truncate">{r.number}</span>
                                                            <span className="tabular-nums">{money(r.total)}</span>
                                                        </span>
                                                        <span className={`block text-xs ${good ? "text-muted-foreground" : "text-amber-800"}`}>
                                                            {good ? `${r.lines} ${r.lines === 1 ? "line" : "lines"}, ${duration(r.seconds)}${r.lastSeconds ? ` (before: ${duration(r.lastSeconds)})` : ""}` : r.reasons[0]}
                                                        </span>
                                                    </span>
                                                </label>
                                            </li>
                                        );
                                    })}
                                </ul>
                                <p className="text-xs text-muted-foreground">Untick an invoice whose number or total is wrong. The rest are confirmed with this one.</p>
                            </>
                        )}
                    </div>

                    <div className="space-y-3 rounded-xl border bg-card p-4">
                        <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
                            Supplier name
                            <input value={name} onChange={e => setName(e.target.value)} placeholder="Name on the invoice" className="h-10 rounded-lg border border-input bg-card px-3 text-sm text-foreground" />
                        </label>
                        <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
                            Supplier ΑΦΜ
                            <select
                                value={vat}
                                onChange={e => {
                                    const t = doc.saved.find(s => s.supplierVat === e.target.value);
                                    setVat(e.target.value);
                                    setName(t?.supplierName || (e.target.value === doc.issuerVat ? doc.issuerName : ""));
                                    setNote(t?.note ?? "");
                                    setAnySupplier(t?.anySupplier ?? false);
                                }}
                                className="h-10 rounded-lg border border-input bg-card px-3 text-sm text-foreground"
                            >
                                {!doc.vats.includes(vat) && <option value={vat}>{vat || "None found"}</option>}
                                {doc.vats.map(v => <option key={v} value={v}>{v}</option>)}
                            </select>
                        </label>
                        <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
                            Note for the model
                            <textarea
                                value={note} onChange={e => setNote(e.target.value)} maxLength={500} rows={2}
                                placeholder="Used on scans and on invoices the template cannot finish"
                                className="resize-y rounded-lg border border-input bg-card px-3 py-2 text-sm text-foreground"
                            />
                        </label>
                        <label className="flex cursor-pointer items-start justify-between gap-3 text-sm">
                            <span>
                                Use for other suppliers too
                                <span className="block text-xs text-muted-foreground">For forms that many print, such as timologio</span>
                            </span>
                            <Switch checked={anySupplier} onCheckedChange={setAnySupplier} aria-label="Use for other suppliers too" />
                        </label>

                        <div>
                            <div className="flex gap-1.5" aria-hidden="true">
                                {Array.from({ length: doc.required }, (_, i) => (
                                    <motion.span key={i} className="h-2 flex-1 rounded-full"
                                        animate={{ backgroundColor: i < (saved?.confirmations ?? 0) || saved?.status === "active" ? "#059669" : i < counted.size && trusted ? "#6ee7b7" : "#e2e8f0" }} />
                                ))}
                            </div>
                            <p className="mt-1.5 text-xs text-muted-foreground" data-testid="progress">
                                {saved?.status === "active" ? "Template active" : saved?.status === "paused" ? "Template paused" : `${saved?.confirmations ?? 0} of ${doc.required} invoices confirmed`}
                            </p>
                        </div>
                        {vat && vat === doc.customerVat && (
                            <p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">
                                {vat} looks like the customer's ΑΦΜ. Choose the ΑΦΜ of the company that issued the invoice.
                            </p>
                        )}
                        <Button className="h-11 w-full font-semibold" disabled={!canSave} onClick={() => save(false)}>
                            {confirm.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                            {enough ? "Save and use it" : counted.size > 1 && tried && ticked.size ? `Confirm ${ticked.size + 1} invoices` : "Confirm this invoice"}
                        </Button>
                        {!enough && (
                            <Button variant="ghost" className="w-full" disabled={!canSave} onClick={() => save(true)}>
                                <Zap className="h-4 w-4" /> Use it from the next invoice
                            </Button>
                        )}
                        {!canSave && !checking && !confirm.isPending && (
                            <p className="text-sm text-amber-900" data-testid="why-not">
                                {!trusted ? "To confirm, first solve what is listed at the top. Press “Place automatically”, or move the columns and the dashed line until each column stands over its values."
                                    : !vat ? "To confirm, choose the supplier's ΑΦΜ." : "To confirm, fill in the supplier name."}
                            </p>
                        )}
                    </div>
                </aside>
            </div>

            <Lines items={read?.items ?? []} />

            {cargo && pointer && createPortal(
                <div
                    data-testid="ghost"
                    className="pointer-events-none fixed z-[100] flex -translate-x-1/2 -translate-y-[130%] rotate-[-2deg] items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold text-white shadow-2xl"
                    style={{ left: pointer.x, top: pointer.y, backgroundColor: cargo.kind === "field" ? fieldColor(cargo.key as FieldKey) : COLUMN_COLOR }}
                >
                    {cargo.kind === "field" ? FIELDS[cargo.key].name : COLUMNS[cargo.label].name}
                </div>,
                document.body
            )}
        </MotionConfig>
    );
}

function Tool({ label, icon: Icon, text, ...rest }: { label: string; icon: typeof Plus; text?: string; onClick: () => void; disabled?: boolean }) {
    return (
        <button
            type="button" aria-label={label} title={label} {...rest}
            className="flex h-8 items-center gap-1.5 rounded-lg px-2 text-sm text-slate-200 hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-400 disabled:opacity-35 disabled:hover:bg-transparent"
        >
            <Icon className="h-4 w-4" /> {text}
        </button>
    );
}

function Elapsed() {
    const [s, setS] = useState(0);
    useEffect(() => {
        const t = setInterval(() => setS(x => x + 1), 1000);
        return () => clearInterval(t);
    }, []);
    return <p className="text-slate-300">Your local model is reading the page. {s} s</p>;
}

function Status({ checking, complete, trusted, problems, seconds, before, lines }: {
    checking: boolean; complete: boolean; trusted: boolean; problems: string[]; seconds?: number; before: number | null; lines: number;
}) {
    const tone = checking ? "border bg-card" : complete ? "bg-emerald-700 text-white" : "bg-amber-50 text-amber-950";
    return (
        <div aria-live="polite" data-testid="check" className={`rounded-xl p-4 text-sm transition-colors ${tone}`}>
            {checking ? (
                <p className="flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> Checking</p>
            ) : complete ? (
                <>
                    <p className="flex items-center gap-2 font-semibold"><CheckCircle2 className="h-4 w-4" /> No model needed</p>
                    <motion.p key={seconds} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="mt-1 text-4xl font-bold tabular-nums tracking-tight">
                        {duration(seconds ?? 0)}
                    </motion.p>
                    {before != null && seconds != null && before > seconds && (
                        <div className="mt-2">
                            <div className="h-1.5 rounded-full bg-white/25">
                                <motion.div className="h-full min-w-1 rounded-full bg-white" initial={{ width: "100%" }} animate={{ width: `${Math.max(1, (seconds / before) * 100)}%` }} transition={{ duration: 0.9 }} />
                            </div>
                            <p className="mt-1.5 text-xs text-emerald-50">The last reading of this invoice took {duration(before)}</p>
                        </div>
                    )}
                    <p className="mt-2 text-xs text-emerald-50">{lines} {lines === 1 ? "line" : "lines"}. Net, VAT and total agree. Check the names and codes by eye.</p>
                </>
            ) : (
                <>
                    <p className="flex items-center gap-2 font-semibold">
                        <AlertTriangle className="h-4 w-4 shrink-0" /> {trusted ? "Lines are ready. The model is still needed" : "Not ready yet"}
                    </p>
                    <ul className="mt-1.5 list-disc space-y-1 pl-5">{problems.map(p => <li key={p}>{p}</li>)}</ul>
                </>
            )}
        </div>
    );
}

function Lines({ items }: { items: Array<Record<string, any>> }) {
    if (!items.length) return null;
    const right = "px-3 py-2.5 text-right tabular-nums";
    return (
        <section className="rounded-xl border bg-card p-5">
            <h2 className="mb-3 text-base font-semibold">Lines read with this template</h2>
            <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] text-sm" data-testid="lines">
                    <thead className="text-xs text-muted-foreground">
                        <tr className="border-b">
                            <th className="px-3 py-2 text-left font-medium">Code</th>
                            <th className="px-3 py-2 text-left font-medium">Description</th>
                            {["Quantity", "Unit price", "Discount", "VAT", "Net"].map(h => <th key={h} className="px-3 py-2 text-right font-medium">{h}</th>)}
                            <th className="px-3 py-2 text-left font-medium">Check</th>
                        </tr>
                    </thead>
                    <tbody>
                        {items.map((it, i) => (
                            <tr key={i} className={`border-b last:border-0 ${it.ok ? "" : "bg-amber-50 text-amber-950"}`}>
                                <td className="px-3 py-2.5 font-mono text-xs">{it.supplierCode || "–"}</td>
                                <td className="px-3 py-2.5">{it.description || "–"}</td>
                                <td className={right}>{it.quantity?.toLocaleString("el-GR") ?? "–"}{it.unit ? ` ${it.unit}` : ""}</td>
                                <td className={right}>{money(it.unitPrice)}</td>
                                <td className={right}>{it.discount1 ? `${it.discount1.toLocaleString("el-GR", { maximumFractionDigits: 2 })}%` : "–"}</td>
                                <td className={right}>{it.vatRate != null ? `${it.vatRate}%` : "–"}</td>
                                <td className={`${right} font-medium`}>{money(it.totalPrice)}</td>
                                <td className="px-3 py-2.5">{it.ok ? "Agrees" : "Does not agree"}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </section>
    );
}
