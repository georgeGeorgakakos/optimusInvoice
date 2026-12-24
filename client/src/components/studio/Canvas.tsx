/**
 * The invoice page with everything that is placed on it. Fields and columns are
 * moved here; what comes from the palette is dropped by Studio, which owns the drag.
 */
import { AnimatePresence, motion } from "framer-motion";
import { forwardRef, useImperativeHandle, useRef, type KeyboardEvent, type PointerEvent } from "react";
import {
    COLUMNS, COLUMN_COLOR, FIELDS, MIN_COLUMN, UNUSED_COLOR, clamp, fieldColor, putField, round,
    type Cargo, type Draft, type FieldBox, type Inspect,
} from "./model";

type Sheet = Inspect["sheets"][number];
export interface Point { x: number; y: number }
export interface CanvasHandle {
    /** Page fraction under a screen point, or null outside the page. */
    at: (clientX: number, clientY: number) => Point | null;
}

interface Props {
    sheet: Sheet;
    end: boolean;           // this sheet is the last page, not the first
    draft: Draft;
    set: (change: (d: Draft) => Draft, step?: boolean) => void;
    selected: string | null;
    onSelect: (id: string | null) => void;
    cargo: Cargo | null;
    hover: Point | null;
    armed: boolean;
    onPlace: (p: Point) => void;
    scanning: boolean;
    zoom: number;
    failed: Set<string>;
}

export function blockAt(sheet: Sheet, p: Point) {
    const near = 0.004;
    return sheet.blocks.find(b => p.x >= b.x0 - near && p.x <= b.x1 + near && p.y >= b.y0 - near && p.y <= b.y1 + near) ?? null;
}

/** The box a field gets when it is dropped at p: the text there, or a small free box. */
export function boxAt(sheet: Sheet, p: Point) {
    const b = blockAt(sheet, p);
    if (b) return { x0: round(clamp(b.x0 - 0.0034, 0, 1)), x1: round(clamp(b.x1 + 0.0034, 0, 1)), y0: round(clamp(b.y0 - 0.0018, 0, 1)), y1: round(clamp(b.y1 + 0.0018, 0, 1)) };
    const x = clamp(p.x, 0.07, 0.93), y = clamp(p.y, 0.01, 0.99);
    return { x0: round(x - 0.07), x1: round(x + 0.07), y0: round(y - 0.009), y1: round(y + 0.009) };
}

export default forwardRef<CanvasHandle, Props>(function Canvas(props, ref) {
    const { sheet, end, draft, set, selected, onSelect, cargo, hover, armed, zoom } = props;
    const page = useRef<HTMLDivElement>(null);
    const start = useRef<{ p: Point; f: FieldBox } | null>(null);

    const at = (cx: number, cy: number): Point | null => {
        const r = page.current?.getBoundingClientRect();
        if (!r) return null;
        const p = { x: (cx - r.left) / r.width, y: (cy - r.top) / r.height };
        return p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1 ? p : null;
    };
    const raw = (e: PointerEvent): Point => {
        const r = page.current!.getBoundingClientRect();
        return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
    };
    useImperativeHandle(ref, () => ({ at }));

    /** Pointer capture keeps a drag alive when the cursor leaves the handle. */
    const drag = (onMove: (p: Point) => void, onEnd: () => void) => ({
        onPointerDown: (e: PointerEvent) => {
            if (armed || e.button !== 0) return;
            e.preventDefault();
            e.stopPropagation();
            (e.currentTarget as HTMLElement).focus({ preventScroll: true });
            e.currentTarget.setPointerCapture(e.pointerId);
        },
        onPointerMove: (e: PointerEvent) => {
            if (e.currentTarget.hasPointerCapture(e.pointerId) && e.buttons) onMove(raw(e));
        },
        onLostPointerCapture: onEnd,        // released, or interrupted by the browser
    });

    // ── Columns ──────────────────────────────────────────────────────────────
    const { segments, top } = draft;
    const edges = segments.length ? [segments[0].x0, ...segments.map(s => s.x1)] : [];
    const moveEdge = (i: number, x: number, step: boolean) =>
        set(d => {
            const s = d.segments;
            const nx = round(clamp(x, i > 0 ? s[i - 1].x0 + MIN_COLUMN : 0, i < s.length ? s[i].x1 - MIN_COLUMN : 1));
            return { ...d, segments: s.map((c, k) => (k === i - 1 ? { ...c, x1: nx } : k === i ? { ...c, x0: nx } : c)) };
        }, step);
    const moveTop = (y: number, step: boolean) => set(d => ({ ...d, top: round(clamp(y, 0.05, 0.95)) }), step);
    const commit = () => set(d => d);
    const target = cargo?.kind === "column" && hover && !end && hover.y >= top - 0.04
        ? segments.findIndex(s => hover.x >= s.x0 && hover.x < s.x1) : -1;

    // ── Fields ───────────────────────────────────────────────────────────────
    const fields = draft.fields.filter(f => f.end === end);
    const change = (f: FieldBox, box: Partial<FieldBox>, step: boolean) =>
        set(d => ({ ...d, fields: putField(d.fields, { ...f, ...box }) }), step);
    const shift = (f: FieldBox, dx: number, dy: number, step: boolean) => {
        const x = clamp(dx, -f.x0, 1 - f.x1), y = clamp(dy, -f.y0, 1 - f.y1);
        change(f, { x0: round(f.x0 + x), x1: round(f.x1 + x), y0: round(f.y0 + y), y1: round(f.y1 + y) }, step);
    };
    const keys = (f: FieldBox) => (e: KeyboardEvent) => {
        const s = e.shiftKey ? 0.01 : 0.002;
        const move: Record<string, [number, number]> = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, -s], ArrowDown: [0, s] };
        if (move[e.key]) shift(f, ...move[e.key], true);
        else if (e.key === "Delete" || e.key === "Backspace") {
            set(d => ({ ...d, fields: d.fields.filter(x => x.key !== f.key) }));
            onSelect(null);
        } else return;
        e.preventDefault();
    };
    const snap = cargo?.kind === "field" && hover ? boxAt(sheet, hover) : null;
    const pct = (b: { x0: number; y0: number; x1: number; y1: number }) => ({
        left: `${b.x0 * 100}%`, top: `${b.y0 * 100}%`, width: `${(b.x1 - b.x0) * 100}%`, height: `${(b.y1 - b.y0) * 100}%`,
    });

    return (
        <div
            ref={page}
            data-testid="page"
            className={`relative mx-auto select-none bg-white shadow-[0_24px_60px_-12px_rgba(2,6,23,0.8)] ${armed ? "cursor-crosshair" : ""}`}
            style={{ aspectRatio: `${sheet.width} / ${sheet.height}`, width: `${zoom * 100}%`, minWidth: 560 * zoom }}
            onPointerDown={e => {
                const p = at(e.clientX, e.clientY);
                if (armed && p) props.onPlace(p);
                else if (e.target === e.currentTarget || e.target instanceof HTMLImageElement) onSelect(null);
            }}
        >
            <img src={sheet.image} alt={end ? "Last page of the invoice" : "First page of the invoice"} className="absolute inset-0 h-full w-full" draggable={false} />

            {/* Text that a carried field can snap to */}
            {cargo?.kind === "field" && sheet.blocks.map((b, i) => (
                <span key={i} aria-hidden="true" className="pointer-events-none absolute rounded-sm bg-sky-400/15" style={pct(b)} />
            ))}

            {/* Columns */}
            {!end && segments.map((s, i) => {
                const used = s.label !== "ignore", on = selected === `segment-${i}`, over = i === target;
                const color = used ? COLUMN_COLOR : UNUSED_COLOR;
                return (
                    <button
                        key={`s${i}`}
                        type="button"
                        aria-pressed={on}
                        aria-label={`${COLUMNS[s.label].name} column`}
                        data-testid={`segment-${i}`}
                        onClick={() => !armed && onSelect(`segment-${i}`)}
                        className="absolute transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600"
                        style={{
                            left: `${s.x0 * 100}%`, width: `${(s.x1 - s.x0) * 100}%`, top: `${top * 100}%`,
                            height: `${Math.min(0.3, 1 - top) * 100}%`,
                            background: `linear-gradient(${color}${over ? "80" : on ? "4d" : used ? "2b" : "12"}, ${color}00)`,
                        }}
                    >
                        <span
                            className="absolute inset-x-px bottom-full mb-7 truncate rounded px-0.5 py-1 text-center text-[11px] font-semibold leading-none text-white"
                            style={{ backgroundColor: over ? "#0f172a" : color, opacity: used || over ? 1 : 0.6 }}
                        >
                            {over && cargo?.kind === "column" ? COLUMNS[cargo.label].name : COLUMNS[s.label].name}
                        </span>
                    </button>
                );
            })}
            {!end && edges.map((x, i) => (
                <div
                    key={`e${i}`}
                    role="slider"
                    tabIndex={0}
                    aria-label={`Column edge ${i + 1}`}
                    aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(x * 1000) / 10}
                    data-testid={`edge-${i}`}
                    {...drag(p => moveEdge(i, p.x, false), commit)}
                    onKeyDown={e => {
                        const s = e.shiftKey ? 0.01 : 0.002;
                        if (e.key === "ArrowLeft") moveEdge(i, x - s, true);
                        else if (e.key === "ArrowRight") moveEdge(i, x + s, true);
                        else return;
                        e.preventDefault();
                    }}
                    className="group absolute z-10 w-3 -translate-x-1/2 cursor-col-resize touch-none focus:outline-none"
                    style={{ left: `${x * 100}%`, top: `${top * 100}%`, height: `${Math.min(0.3, 1 - top) * 100}%` }}
                >
                    <span className="mx-auto block h-full w-px bg-gradient-to-b from-slate-800 to-transparent group-hover:w-[3px] group-focus:w-[3px] group-focus:from-blue-600" />
                </div>
            ))}
            {!end && (
                <div
                    role="slider"
                    tabIndex={0}
                    aria-label="Where the first line starts"
                    aria-orientation="vertical"
                    aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(top * 1000) / 10}
                    data-testid="top-line"
                    {...drag(p => moveTop(p.y, false), commit)}
                    onKeyDown={e => {
                        const s = e.shiftKey ? 0.01 : 0.002;
                        if (e.key === "ArrowUp") moveTop(top - s, true);
                        else if (e.key === "ArrowDown") moveTop(top + s, true);
                        else return;
                        e.preventDefault();
                    }}
                    className="absolute inset-x-0 z-10 flex h-3 -translate-y-1/2 cursor-row-resize touch-none items-center focus:outline-none focus-visible:bg-blue-600/20"
                    style={{ top: `${top * 100}%` }}
                >
                    <span className="w-full border-t-2 border-dashed" style={{ borderColor: COLUMN_COLOR }} />
                </div>
            )}

            {/* Fields */}
            <AnimatePresence>
                {fields.map((f, i) => {
                    const color = fieldColor(f.key), on = selected === f.key, bad = props.failed.has(f.key);
                    return (
                        <motion.div
                            key={f.key}
                            role="button"
                            tabIndex={0}
                            aria-label={`${FIELDS[f.key].name}. Arrow keys move it, Delete removes it.`}
                            aria-pressed={on}
                            data-testid={`field-${f.key}`}
                            initial={{ opacity: 0, scale: 1.6 }}
                            animate={{ opacity: 1, scale: 1 }}
                            exit={{ opacity: 0, scale: 0.6 }}
                            transition={{ type: "spring", stiffness: 420, damping: 26, delay: props.scanning ? 0.15 + f.y0 * 0.9 + i * 0.01 : 0 }}
                            onFocus={() => onSelect(f.key)}
                            onKeyDown={keys(f)}
                            onPointerDownCapture={e => { if (!armed) start.current = { p: raw(e), f }; }}
                            {...drag(
                                p => start.current && shift(start.current.f, p.x - start.current.p.x, p.y - start.current.p.y, false),
                                commit
                            )}
                            className={`absolute z-20 cursor-move touch-none rounded-[3px] border-2 focus:outline-none ${bad ? "border-dashed" : ""}`}
                            style={{
                                ...pct(f), borderColor: bad ? "#d97706" : color, backgroundColor: `${color}${on ? "33" : "1a"}`,
                                boxShadow: on ? `0 0 0 3px ${color}40` : undefined,
                            }}
                        >
                            <span
                                className="pointer-events-none absolute bottom-full left-[-2px] whitespace-nowrap rounded-t px-1.5 py-0.5 text-[10px] font-semibold leading-none text-white"
                                style={{ backgroundColor: bad ? "#b45309" : color }}
                            >
                                {FIELDS[f.key].tag}
                            </span>
                            {on && (["start", "stop"] as const).map(corner => (
                                <span
                                    key={corner}
                                    aria-hidden="true"
                                    data-testid={`resize-${corner}`}
                                    {...drag(
                                        p => change(f, corner === "start"
                                            ? { x0: round(clamp(p.x, 0, f.x1 - 0.01)), y0: round(clamp(p.y, 0, f.y1 - 0.006)) }
                                            : { x1: round(clamp(p.x, f.x0 + 0.01, 1)), y1: round(clamp(p.y, f.y0 + 0.006, 1)) }, false),
                                        commit
                                    )}
                                    className={`absolute h-3 w-3 touch-none rounded-full border-2 border-white shadow ${
                                        corner === "start" ? "-left-2 -top-2 cursor-nwse-resize" : "-bottom-2 -right-2 cursor-nwse-resize"
                                    }`}
                                    style={{ backgroundColor: color }}
                                />
                            ))}
                        </motion.div>
                    );
                })}
            </AnimatePresence>

            {snap && cargo?.kind === "field" && (
                <span aria-hidden="true" data-testid="snap" className="pointer-events-none absolute z-30 rounded-[3px] border-2 transition-all duration-100"
                    style={{ ...pct(snap), borderColor: fieldColor(cargo.key), backgroundColor: `${fieldColor(cargo.key)}40`, boxShadow: `0 0 0 4px ${fieldColor(cargo.key)}33` }} />
            )}
            {props.scanning && (
                <motion.div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 z-30 h-24 border-b-2 border-cyan-400 bg-gradient-to-b from-transparent to-cyan-400/25 motion-reduce:hidden"
                    initial={{ top: "-8%" }} animate={{ top: "100%" }} transition={{ duration: 1.1, ease: "linear" }}
                />
            )}
        </div>
    );
});
