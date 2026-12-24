/** Left side: the fields and columns to drag onto the page, with their live values. */
import { AlertTriangle, Check, GripVertical } from "lucide-react";
import type { PointerEvent } from "react";
import {
    COLUMNS, COLUMN_COLOR, COLUMN_LABELS, FIELDS, FIELD_KEYS, GROUPS, UNUSED_COLOR, fieldColor, showValue,
    type Cargo, type Draft, type Preview,
} from "./model";

interface Props {
    draft: Draft;
    preview?: Preview;
    armed: Cargo | null;
    selected: string | null;
    onPick: (cargo: Cargo, e: PointerEvent) => void;
    onArm: (cargo: Cargo) => void;
}

const same = (a: Cargo | null, b: Cargo) => JSON.stringify(a) === JSON.stringify(b);

export default function Palette({ draft, preview, armed, selected, onPick, onArm }: Props) {
    const columns = new Set(draft.segments.map(s => s.label));
    const amountOnly = draft.lines === "amount" || draft.lines === "gross_amount";

    const chip = (cargo: Cargo, opts: {
        name: string; icon: typeof Check; color: string; needed?: boolean; placed: boolean; ok?: boolean; value?: string; id: string;
    }) => {
        const Icon = opts.icon;
        const on = same(armed, cargo) || selected === opts.id;
        return (
            <button
                key={opts.id}
                type="button"
                data-testid={`chip-${opts.id}`}
                aria-pressed={same(armed, cargo)}
                title={`Drag “${opts.name}” onto the page, or click it and then click the page`}
                onPointerDown={e => onPick(cargo, e)}
                onKeyDown={e => {
                    if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onArm(cargo);
                    }
                }}
                className={`group flex w-full touch-pan-y select-none items-center gap-2.5 rounded-lg border px-2 py-1.5 text-left transition-[transform,box-shadow,background-color] hover:-translate-y-px hover:shadow-md active:cursor-grabbing motion-reduce:transform-none ${
                    on ? "border-primary bg-primary/5 ring-1 ring-primary" : "border-border bg-card"
                } cursor-grab`}
            >
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-white" style={{ backgroundColor: opts.color }}>
                    <Icon className="h-4 w-4" />
                </span>
                <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium leading-tight">{opts.name}</span>
                    {opts.value ? (
                        <span className="block truncate text-xs tabular-nums text-muted-foreground">{opts.value}</span>
                    ) : opts.needed && !opts.placed && opts.ok !== true ? (
                        <span className="block text-xs text-amber-700">Needed</span>
                    ) : null}
                </span>
                {opts.ok === true && <Check aria-label="Read" className="h-4 w-4 shrink-0 text-emerald-600" />}
                {opts.placed && opts.ok === false && <AlertTriangle aria-label="Not read" className="h-4 w-4 shrink-0 text-amber-600" />}
                {!opts.placed && opts.ok !== true && <GripVertical className="h-4 w-4 shrink-0 text-muted-foreground/50 group-hover:text-muted-foreground" />}
            </button>
        );
    };

    return (
        <nav aria-label="Fields" className="space-y-5" data-testid="palette">
            {GROUPS.map(group => (
                <section key={group}>
                    <h3 className="mb-1.5 text-xs font-semibold" style={{ color: fieldColor(FIELD_KEYS.find(k => FIELDS[k].group === group)!) }}>
                        {group}
                    </h3>
                    <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-1">
                        {FIELD_KEYS.filter(k => FIELDS[k].group === group).map(key => {
                            const placed = draft.fields.some(f => f.key === key);
                            const got = preview?.fields[key];
                            const read = placed || got?.derived ? got : undefined;
                            return chip({ kind: "field", key }, {
                                ...FIELDS[key], id: key, color: fieldColor(key), placed, ok: read?.ok,
                                value: read ? (read.ok ? showValue(key, read.value) : "Not read here") : undefined,
                            });
                        })}
                    </div>
                </section>
            ))}
            <section>
                <h3 className="mb-1.5 text-xs font-semibold" style={{ color: COLUMN_COLOR }}>Table columns</h3>
                <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-1">
                    {COLUMN_LABELS.map(label =>
                        chip({ kind: "column", label }, {
                            ...COLUMNS[label], id: `column-${label}`, color: label === "ignore" ? UNUSED_COLOR : COLUMN_COLOR,
                            needed: COLUMNS[label].needed && !(amountOnly && (label === "quantity" || label === "unit_price")),
                            placed: label !== "ignore" && columns.has(label),
                            ok: label !== "ignore" && columns.has(label) ? true : undefined,
                        })
                    )}
                </div>
            </section>
        </nav>
    );
}
