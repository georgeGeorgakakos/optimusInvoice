/**
 * layoutTemplateDb.ts — supplier templates (Template Studio)
 *
 * One template per supplier ΑΦΜ: the columns of the table, the fields around it
 * and an optional note for the model. A template is learned from different
 * invoices: each confirmation adds one, and at MIN_CONFIRMATIONS it goes live. A
 * clerk can also switch it on earlier. If a different layout is confirmed, the
 * version goes up and learning starts again, so an old layout is never used on a
 * redesigned invoice.
 */
import { asc, eq, sql } from "drizzle-orm";
import { supplierTemplates, type SupplierTemplate } from "../drizzle/schema";
import { getDb } from "./db";
import type { LineKind } from "@shared/lineMeaning";

export const MIN_CONFIRMATIONS = Math.max(
    1,
    parseInt(process.env.TEMPLATE_MIN_CONFIRMATIONS || "3", 10) || 3
);

export const COLUMN_LABELS = [
    "ignore", "code", "description", "quantity", "unit", "unit_price",
    "discount", "discount_amount", "net_amount", "vat_percent",
] as const;

export const FIELD_KEYS = [
    "invoice_series", "invoice_number", "invoice_date", "mark", "payment_method",
    "supplier_name", "supplier_vat", "customer_name", "customer_vat",
    "net_total", "vat_total", "grand_total", "withholding", "payable", "discount_total",
] as const;

export interface LayoutSegment {
    label: (typeof COLUMN_LABELS)[number];
    /** Left and right edge as a fraction of the page width. */
    x0: number;
    x1: number;
}

/** A box on the first page (or the last one, `end`), as fractions of the page. */
export interface LayoutField {
    key: (typeof FIELD_KEYS)[number];
    x0: number;
    y0: number;
    x1: number;
    y1: number;
    end: boolean;
    /** The printed label that the box follows. Set by the extraction service. */
    label?: { text: string; side: "left" | "above"; x0: number; x1: number; y: number };
    floats?: boolean;
}

export interface Layout {
    segments: LayoutSegment[];
    /** Where the first line starts, as a fraction of the page height. */
    top: number;
    headings: Record<string, string>;
    fields: LayoutField[];
    /** What the clerk wrote for the model, used when the template is not enough. */
    note: string;
    /** Also read other suppliers that print the same form (e.g. timologio). */
    anySupplier: boolean;
    /** Switched on by a clerk before MIN_CONFIRMATIONS. */
    early: boolean;
    /** Address, ΔΟΥ etc. from an earlier reading: they do not change per invoice. */
    issuer: Record<string, string> | null;
    /** What one line means (shared/lineMeaning.ts). */
    lines: LineKind;
    /** The location that taught it, when it was accepted from there. */
    from?: string;
}

export interface TemplateView extends Layout {
    id: number;
    supplierVat: string;
    supplierName: string;
    status: "learning" | "active" | "paused";
    version: number;
    confirmations: number;
    required: number;
    confirmedInvoiceIds: number[];
    usageCount: number;
    successCount: number;
    lastUsed: Date | null;
}

const EMPTY: Layout = {
    segments: [], top: 0, headings: {}, fields: [], note: "", anySupplier: false, early: false, issuer: null, lines: "unit",
};

function parse<T>(json: string | null | undefined, fallback: T): T {
    try {
        return json ? (JSON.parse(json) as T) : fallback;
    } catch {
        return fallback;
    }
}

function toView(row: SupplierTemplate): TemplateView {
    const ids = parse<number[]>(row.confirmedInvoiceIds, []);
    return {
        ...EMPTY,                                   // templates from before have columns only
        ...parse<Partial<Layout>>(row.layoutJson, {}),
        id: row.id,
        supplierVat: row.supplierVat,
        supplierName: row.supplierName ?? "",
        status: row.status,
        version: row.version,
        confirmations: ids.length,
        required: MIN_CONFIRMATIONS,
        confirmedInvoiceIds: ids,
        usageCount: row.usageCount,
        successCount: row.successCount,
        lastUsed: row.lastUsed,
    };
}

const near = (a: number, b: number) => Math.abs(a - b) <= 0.015; // ≈ 3 mm on A4

/** Same columns, every edge within 1.5% of the page width. */
export function isSameLayout(a: LayoutSegment[], b: LayoutSegment[]): boolean {
    return (
        a.length === b.length &&
        a.every((s, i) => s.label === b[i].label && near(s.x0, b[i].x0) && near(s.x1, b[i].x1))
    );
}

/** Same fields, following the same printed labels (or in the same place). */
export function isSameFields(a: LayoutField[], b: LayoutField[]): boolean {
    return (
        a.length === b.length &&
        a.every(f => {
            const g = b.find(x => x.key === f.key);
            // Boxes fit the printed value, so their width changes with it.
            if (!g || Math.min(f.x1, g.x1) <= Math.max(f.x0, g.x0)) return false;
            return f.label && g.label ? f.label.text === g.label.text : !f.label && !g.label && near(f.y0, g.y0);
        })
    );
}

export async function listTemplates(): Promise<TemplateView[]> {
    const db = await getDb();
    if (!db) return [];
    const rows = await db.select().from(supplierTemplates).orderBy(asc(supplierTemplates.supplierName));
    return rows.map(toView);
}

export async function getTemplateByVat(vat: string): Promise<TemplateView | null> {
    const db = await getDb();
    if (!db) return null;
    const rows = await db
        .select()
        .from(supplierTemplates)
        .where(eq(supplierTemplates.supplierVat, vat))
        .limit(1);
    return rows[0] ? toView(rows[0]) : null;
}

export async function confirmTemplate(input: {
    supplierVat: string;
    supplierName: string;
    invoiceIds: number[];
    layout: Layout;
}): Promise<TemplateView> {
    const db = await getDb();
    if (!db) throw new Error("Database not available");

    const current = await getTemplateByVat(input.supplierVat);
    const same =
        !!current &&
        isSameLayout(current.segments, input.layout.segments) &&
        isSameFields(current.fields, input.layout.fields) &&
        current.lines === input.layout.lines;
    const ids = Array.from(new Set([...(same ? current!.confirmedInvoiceIds : []), ...input.invoiceIds]));
    const enough = ids.length >= MIN_CONFIRMATIONS || input.layout.early;
    const values = {
        supplierName: input.supplierName,
        layoutJson: JSON.stringify({ ...input.layout, issuer: input.layout.issuer ?? current?.issuer ?? null }),
        confirmedInvoiceIds: JSON.stringify(ids),
        status: (enough ? "active" : "learning") as "active" | "learning",
    };

    if (current) {
        await db
            .update(supplierTemplates)
            .set({ ...values, version: same ? current.version : current.version + 1 })
            .where(eq(supplierTemplates.id, current.id));
    } else {
        await db.insert(supplierTemplates).values({ ...values, supplierVat: input.supplierVat, version: 1 });
    }
    return (await getTemplateByVat(input.supplierVat))!;
}

/** Pause a template, or resume it. A resumed template still needs its confirmations. */
export async function setTemplatePaused(id: number, paused: boolean): Promise<void> {
    const db = await getDb();
    if (!db) throw new Error("Database not available");
    const rows = await db.select().from(supplierTemplates).where(eq(supplierTemplates.id, id)).limit(1);
    if (!rows[0]) throw new Error("Template not found");
    const view = toView(rows[0]);
    const enough = view.confirmations >= MIN_CONFIRMATIONS || view.early;
    await db
        .update(supplierTemplates)
        .set({ status: paused ? "paused" : enough ? "active" : "learning" })
        .where(eq(supplierTemplates.id, id));
}

export async function deleteTemplate(id: number): Promise<void> {
    const db = await getDb();
    if (!db) throw new Error("Database not available");
    await db.delete(supplierTemplates).where(eq(supplierTemplates.id, id));
}

/**
 * Active templates as the JSON the extraction service expects, or "" when there
 * are none. Never throws: a template problem must not stop an extraction.
 */
export async function getActiveTemplatesPayload(invoiceId?: number): Promise<string> {
    try {
        // A clerk who confirmed a template on this very invoice has checked it there.
        const active = (await listTemplates()).filter(t => t.status === "active" ||
            (t.status === "learning" && invoiceId !== undefined && t.confirmedInvoiceIds.includes(invoiceId)));
        if (!active.length) return "";
        return JSON.stringify(
            active.map(t => ({
                id: t.id,
                vat: t.supplierVat,
                name: t.supplierName,
                segments: t.segments,
                top: t.top,
                headings: t.headings,
                fields: t.fields,
                note: t.note,
                anySupplier: t.anySupplier,
                issuer: t.issuer,
                lines: t.lines,
            }))
        );
    } catch (err) {
        console.warn("[Template] Could not load templates:", (err as Error).message);
        return "";
    }
}

/** Count how often a template was tried and how often its lines were accepted. */
export async function recordTemplateUse(id: number, used: boolean): Promise<void> {
    try {
        const db = await getDb();
        if (!db) return;
        await db
            .update(supplierTemplates)
            .set({
                usageCount: sql`${supplierTemplates.usageCount} + 1`,
                ...(used ? { successCount: sql`${supplierTemplates.successCount} + 1` } : {}),
                lastUsed: new Date(),
            })
            .where(eq(supplierTemplates.id, id));
    } catch (err) {
        console.warn("[Template] Could not record use:", (err as Error).message);
    }
}
