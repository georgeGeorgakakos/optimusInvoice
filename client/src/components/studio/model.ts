/** Shared names, colours and geometry of Template Studio. */
import {
    BadgeEuro, Barcode, Building2, CalendarDays, CreditCard, FileDigit, Fingerprint, Hash,
    IdCard, Percent, ReceiptText, Scissors, Sigma, Tag, UserRound, Wallet, Boxes, Ruler, type LucideIcon,
} from "lucide-react";
import type { RouterOutputs } from "@/lib/routerTypes";
import type { LineKind } from "@shared/lineMeaning";

export type Inspect = RouterOutputs["layoutTemplates"]["inspect"];
export type Preview = RouterOutputs["layoutTemplates"]["preview"];
export type Saved = Inspect["saved"][number];

export type FieldKey = Saved["fields"][number]["key"];
export type ColumnLabel = Saved["segments"][number]["label"];

export interface FieldBox { key: FieldKey; x0: number; y0: number; x1: number; y1: number; end: boolean }
export interface Segment { label: ColumnLabel; x0: number; x1: number }
/** What the clerk edits; undo and redo work on this. */
export interface Draft { segments: Segment[]; top: number; fields: FieldBox[]; lines: LineKind }

type Group = "Document" | "Parties" | "Totals";
export const GROUP_COLOR: Record<Group, string> = { Document: "#2563eb", Parties: "#7c3aed", Totals: "#047857" };
export const COLUMN_COLOR = "#0e7490";
export const UNUSED_COLOR = "#64748b";

export const FIELDS: Record<FieldKey, { name: string; tag: string; group: Group; icon: LucideIcon; needed?: boolean }> = {
    invoice_series: { name: "Series", tag: "Series", group: "Document", icon: Tag },
    invoice_number: { name: "Invoice number", tag: "Number", group: "Document", icon: Hash, needed: true },
    invoice_date:   { name: "Invoice date", tag: "Date", group: "Document", icon: CalendarDays, needed: true },
    mark:           { name: "ΜΑΡΚ", tag: "ΜΑΡΚ", group: "Document", icon: Fingerprint },
    payment_method: { name: "Payment method", tag: "Payment", group: "Document", icon: CreditCard },
    supplier_name:  { name: "Supplier name", tag: "Supplier", group: "Parties", icon: Building2 },
    supplier_vat:   { name: "Supplier ΑΦΜ", tag: "ΑΦΜ", group: "Parties", icon: IdCard },
    customer_name:  { name: "Customer name", tag: "Customer", group: "Parties", icon: UserRound },
    customer_vat:   { name: "Customer ΑΦΜ", tag: "ΑΦΜ", group: "Parties", icon: IdCard },
    net_total:      { name: "Net total", tag: "Net", group: "Totals", icon: Sigma, needed: true },
    vat_total:      { name: "VAT total", tag: "VAT", group: "Totals", icon: Percent, needed: true },
    grand_total:    { name: "Total", tag: "Total", group: "Totals", icon: BadgeEuro, needed: true },
    withholding:    { name: "Withholding tax", tag: "Withheld", group: "Totals", icon: Scissors },
    payable:        { name: "Payable", tag: "Payable", group: "Totals", icon: Wallet },
    discount_total: { name: "Invoice discount", tag: "Discount", group: "Totals", icon: Scissors },
};
export const FIELD_KEYS = Object.keys(FIELDS) as FieldKey[];
export const GROUPS: Group[] = ["Document", "Parties", "Totals"];
export const fieldColor = (key: FieldKey) => GROUP_COLOR[FIELDS[key].group];

export const COLUMNS: Record<ColumnLabel, { name: string; icon: LucideIcon; needed?: boolean }> = {
    code:            { name: "Code", icon: Barcode },
    description:     { name: "Description", icon: ReceiptText, needed: true },
    quantity:        { name: "Quantity", icon: Boxes, needed: true },
    unit:            { name: "Unit", icon: Ruler },
    unit_price:      { name: "Unit price", icon: BadgeEuro, needed: true },
    discount:        { name: "Discount %", icon: Percent },
    discount_amount: { name: "Discount €", icon: Scissors },
    net_amount:      { name: "Net amount", icon: Sigma, needed: true },
    vat_percent:     { name: "VAT %", icon: Percent },
    ignore:          { name: "Not used", icon: FileDigit },
};
export const COLUMN_LABELS = Object.keys(COLUMNS) as ColumnLabel[];

/** What the pointer is carrying from the palette. */
export type Cargo = { kind: "field"; key: FieldKey } | { kind: "column"; label: ColumnLabel };

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const round = (v: number) => Math.round(v * 10000) / 10000;
export const MIN_COLUMN = 0.012;

export function toDraft(t: { segments: Segment[]; top: number; fields?: FieldBox[]; lines?: LineKind }): Draft {
    return {
        segments: t.segments.map(({ label, x0, x1 }) => ({ label, x0, x1 })),
        top: t.top,
        fields: (t.fields ?? []).map(({ key, x0, y0, x1, y1, end }) => ({ key, x0, y0, x1, y1, end: !!end })),
        lines: t.lines ?? "unit",
    };
}

/** Gives a column its type. Each type is used once. */
export function labelColumn(segments: Segment[], index: number, label: ColumnLabel): Segment[] {
    return segments.map((s, i) =>
        i === index ? { ...s, label } : label !== "ignore" && s.label === label ? { ...s, label: "ignore" } : s
    );
}

/** Adds or replaces a field. The order stays: moving a node in the page would end its drag. */
export function putField(fields: FieldBox[], box: FieldBox): FieldBox[] {
    return fields.some(f => f.key === box.key) ? fields.map(f => (f.key === box.key ? box : f)) : [...fields, box];
}

export const money = (n: number | null | undefined) =>
    n == null ? "–" : n.toLocaleString("el-GR", { minimumFractionDigits: 2, maximumFractionDigits: 4 });

export function showValue(key: FieldKey, value: string | number | null): string {
    if (value == null) return "";
    if (typeof value === "number") return money(value);
    return key === "invoice_date" ? value.split("-").reverse().join("/") : value;
}

export function duration(seconds: number): string {
    if (seconds < 10) return `${seconds.toFixed(seconds < 1 ? 2 : 1)} s`;
    if (seconds < 60) return `${Math.round(seconds)} s`;
    return `${Math.floor(seconds / 60)} min ${Math.round(seconds % 60)} s`;
}
