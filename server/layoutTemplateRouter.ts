/**
 * layoutTemplateRouter.ts — API of Template Studio
 *
 * The browser sends the template; the PDF always comes from the server's own
 * storage, and the extraction service does the reading (vlm-service, /layout/*).
 *
 *   list       saved templates
 *   inspect    page images, text blocks and an automatic first placement
 *   preview    everything the template reads on this invoice
 *   tryOut     the same template on earlier invoices of the supplier
 *   assist     change the template from a sentence, with the local model
 *   confirm    save it; every confirmed invoice is checked again here
 */
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import type { Invoice } from "../drizzle/schema";
import { protectedProcedure, router } from "./_core/trpc";
import { LINE_KINDS, type LineExample, type LineKind } from "@shared/lineMeaning";
import { knowledgePayload, nameSupplier, remember, type Learned } from "./knowledgeDb";
import {
    COLUMN_LABELS,
    FIELD_KEYS,
    MIN_CONFIRMATIONS,
    confirmTemplate,
    deleteTemplate,
    getTemplateByVat,
    listTemplates,
    setTemplatePaused,
    type LayoutField,
    type LayoutSegment,
} from "./layoutTemplateDb";

const VLM_URL = process.env.VLM_SERVICE_URL || "http://localhost:8300";
const TRY_LIMIT = 12;

export interface Sheet {
    image: string;
    width: number;
    height: number;
    blocks: { text: string; x0: number; x1: number; y0: number; y1: number }[];
}

interface InspectResponse {
    /** The page has words: its own, or read from the scan. */
    digital: boolean;
    /** The words were read from a picture. */
    scan?: boolean;
    /** This computer can read the words of a scan. */
    ocr?: boolean;
    pages: number;
    /** The first page and, when there are more, the last one. */
    sheets: Sheet[];
    vats: string[];
    /** Where the two ΑΦΜ stand on the page decides who is who. */
    supplier_vat?: string | null;
    customer_vat?: string | null;
    layout: { segments: LayoutSegment[]; top: number; detected: boolean; fields: LayoutField[]; lines?: LineKind };
}

interface TemplateLine {
    supplierCode: string;
    description: string;
    quantity: number | null;
    unit: string | null;
    unitPrice: number | null;
    discount1: number | null;
    totalPrice: number | null;
    vatRate: number | null;
    ok: boolean;
    /** The numbers as printed: with "gross" they include VAT. */
    printed?: { quantity: number | null; price: number | null; amount: number | null };
}

interface FieldReading {
    text: string;
    value: string | number | null;
    ok: boolean;
    /** Not printed, but certain: no VAT where net and total are the same. */
    derived?: boolean;
    /** The printed label that the field follows. */
    label: string | null;
    /** Where the value was found, and on which page (from 0). */
    box: { x0: number; y0: number; x1: number; y1: number } | null;
    page: number;
}

interface ReadResponse {
    items: TemplateLine[];
    /** The lines are proven by the arithmetic of the invoice. */
    trusted: boolean;
    reasons: string[];
    sum: number;
    fields: Record<string, FieldReading>;
    /** Lines and fields are proven: this invoice needs no model. */
    complete: boolean;
    missing: string[];
    seconds: number;
}

interface PreviewResponse extends ReadResponse {
    headings: Record<string, string>;
    captured: LayoutField[];
    /** Labels and headings that the app did not know. Saved when the clerk confirms. */
    learn: Learned[];
    /** Entries of the knowledge that were needed to read this invoice. */
    knowledge: number[];
}

interface MeaningsResponse {
    meanings: { lines: LineKind; fits: boolean; complete: boolean; why: string; example: LineExample | null }[];
    best: LineKind | null;
}

export interface SuggestState {
    state: "none" | "running" | "done" | "failed" | "stopped";
    model?: string;
    seconds?: number;
    error?: string;
    result?: {
        fields: { key: LayoutField["key"]; text: string; value: string | number | null; ok: boolean; box: LayoutField }[];
        segments: LayoutSegment[];
        top: number;
        lines: LineKind;
        /** Who found the table: the app by arithmetic, the model, or nobody. */
        table: "app" | "model" | "none";
    };
}

interface AssistResponse {
    top: number;
    changes: string[];
    refused: string[];
    fields: LayoutField[];
    segments: LayoutSegment[];
    seconds: number;
}

const fraction = z.number().min(0).max(1);
const templateInput = z.object({
    invoiceId: z.number().int().positive(),
    segments: z.array(z.object({ label: z.enum(COLUMN_LABELS), x0: fraction, x1: fraction })).min(1).max(20),
    top: fraction,
    fields: z
        .array(
            z.object({
                key: z.enum(FIELD_KEYS),
                x0: fraction, y0: fraction, x1: fraction, y1: fraction,
                end: z.boolean().default(false),
            })
        )
        .max(FIELD_KEYS.length)
        .refine(f => new Set(f.map(x => x.key)).size === f.length, "A field is placed twice")
        .default([]),
    lines: z.enum(LINE_KINDS).default("unit"),
});

export async function callService<T>(path: string, body: unknown, timeout = 60000): Promise<T> {
    let res: Response;
    // Every reading uses what people taught the app.
    if (body && typeof body === "object" && "pdf_b64" in body) body = { ...body, knowledge: await knowledgePayload() };
    try {
        res = await fetch(`${VLM_URL}/layout/${path}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(timeout),
        });
    } catch (err: any) {
        throw new TRPCError({
            code: "SERVICE_UNAVAILABLE",
            message:
                err?.name === "TimeoutError"
                    ? "The extraction service took too long to answer. Try again when the queue is empty."
                    : "The extraction service is not reachable. It may still be starting; try again in a minute.",
        });
    }
    if (res.status === 404) {
        throw new TRPCError({
            code: "NOT_IMPLEMENTED",
            message: "The extraction service is an older version. Rebuild the vlm container.",
        });
    }
    if (!res.ok) {
        const detail = await res.json().then((j: any) => j?.detail).catch(() => null);
        throw new TRPCError({
            code: res.status === 503 ? "SERVICE_UNAVAILABLE" : "BAD_REQUEST",
            message: typeof detail === "string" ? detail : `Extraction service error (HTTP ${res.status})`,
        });
    }
    return (await res.json()) as T;
}

async function loadInvoice(invoiceId: number, userId: number) {
    const { getInvoiceById } = await import("./invoiceDb");
    const invoice = await getInvoiceById(invoiceId);
    if (!invoice || invoice.userId !== userId || !invoice.pdfFileKey) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Invoice not found" });
    }
    return { invoice, pdf_b64: await readPdf(invoice.pdfFileKey) };
}

async function readPdf(key: string): Promise<string> {
    const { storageGetBuffer } = await import("./storage");
    try {
        return Buffer.from(await storageGetBuffer(key)).toString("base64");
    } catch {
        throw new TRPCError({ code: "NOT_FOUND", message: "The PDF of this invoice is no longer stored. Upload it again." });
    }
}

/** Same rule as normalise_vat() in layout_template.py. */
export function normaliseVat(vat: unknown): string {
    const v = String(vat ?? "").toUpperCase().replace(/[\s.\-]/g, "");
    return v.startsWith("EL") || v.startsWith("GR") ? v.slice(2) : v;
}

function extracted(invoice: Pick<Invoice, "extractedData">): any {
    try {
        return JSON.parse(invoice.extractedData || "{}") ?? {};
    } catch {
        return {};
    }
}

/** Values of an earlier reading, to find the fields that have no printed label. */
function knownValues(data: any): Record<string, unknown> {
    const parts = String(data.invoiceNumber ?? "").trim().split(/\s+/);
    return {
        invoice_series: parts.length === 2 ? parts[0] : null,
        invoice_number: parts.length === 2 ? parts[1] : data.invoiceNumber,
        invoice_date: data.invoiceDate,
        mark: data.mark,
        payment_method: data.paymentMethod,
        supplier_name: data.issuer?.name ?? data.supplierName,
        supplier_vat: data.issuer?.vatNumber ?? data.supplierVatNumber,
        customer_name: data.recipient?.name ?? data.customerName,
        customer_vat: data.recipient?.vatNumber ?? data.customerVatNumber,
        net_total: data.subtotal,
        vat_total: data.vatAmount,
        grand_total: data.totalAmount,
        withholding: data.withholdingTax,
        payable: data.payableAmount,
    };
}

/** A little space around a value, as the automatic placement leaves it. */
function grow(b: { x0: number; y0: number; x1: number; y1: number }) {
    return {
        x0: Math.max(0, b.x0 - 0.0034), x1: Math.min(1, b.x1 + 0.0034),
        y0: Math.max(0, b.y0 - 0.0018), y1: Math.min(1, b.y1 + 0.0018),
    };
}

/** How long the last reading of an invoice took, in seconds. */
function lastSeconds(inv: { startedAt?: Date | null; processedAt?: Date | null }): number | null {
    if (!inv.startedAt || !inv.processedAt) return null;
    const s = (new Date(inv.processedAt).getTime() - new Date(inv.startedAt).getTime()) / 1000;
    return s > 0 ? Math.round(s * 10) / 10 : null;
}

export const layoutTemplateRouter = router({
    list: protectedProcedure.query(async () => ({
        required: MIN_CONFIRMATIONS,
        templates: await listTemplates(),
    })),

    inspect: protectedProcedure
        .input(z.object({ invoiceId: z.number().int().positive() }))
        .query(async ({ input, ctx }) => {
            const { invoice, pdf_b64 } = await loadInvoice(input.invoiceId, ctx.user.id);
            const data = extracted(invoice);
            const page = await callService<InspectResponse>("inspect", { pdf_b64, known: knownValues(data) });
            const issuerVat = normaliseVat(data.issuer?.vatNumber ?? data.supplierVatNumber);

            // The ΑΦΜ must be printed in the PDF, because that is how the next
            // invoices of this supplier are recognised.
            const customerVat = page.customer_vat ?? null;
            const rank = (v: string) => (v === customerVat ? 3 : v === page.supplier_vat ? 0 : v === issuerVat ? 1 : 2);
            const vats = page.vats.slice().sort((a, b) => rank(a) - rank(b));

            const saved = [];
            for (const vat of vats) {
                // Your own ΑΦΜ is on every invoice you receive. Its template is not for this supplier.
                if (vat === customerVat) continue;
                const t = await getTemplateByVat(vat);
                if (t) saved.push(t);
            }
            // Show a saved template where its fields are on this invoice: totals
            // move with the number of lines.
            if (saved[0]?.fields.length && page.digital) {
                const t = saved[0];
                const found = await callService<ReadResponse>("try", {
                    pdf_b64, segments: t.segments, top: t.top, fields: t.fields, headings: t.headings, lines: t.lines,
                });
                saved[0] = {
                    ...t,
                    fields: t.fields.map(f => {
                        const at = found.fields[f.key];
                        const last = at?.page === page.pages - 1;
                        return at?.ok && at.box && (at.page === 0 || last)
                            ? { ...f, ...grow(at.box), end: last && page.pages > 1 }
                            : f;
                    }),
                };
            }
            // Another location can have taught this supplier already.
            let offer = null;
            const own = new Set(saved.map(t => t.supplierVat));
            const wanted = vats.filter(v => v !== customerVat && !own.has(v));
            if (wanted.length) {
                try {
                    const { listOffers } = await import("./sharedKnowledge");
                    offer = (await listOffers()).find(o => o.type === "template" && wanted.includes(o.vat ?? "")) ?? null;
                } catch { /* the node is not reachable: teach it here */ }
            }
            return {
                ...page,
                offer,
                vats,
                issuerVat,
                customerVat,
                issuerName: String(data.issuer?.name ?? data.supplierName ?? ""),
                saved,
                required: MIN_CONFIRMATIONS,
                lastSeconds: lastSeconds(invoice),
            };
        }),

    preview: protectedProcedure.input(templateInput).query(async ({ input, ctx }) => {
        const { pdf_b64 } = await loadInvoice(input.invoiceId, ctx.user.id);
        const { invoiceId: _, ...template } = input;
        return callService<PreviewResponse>("read", { pdf_b64, ...template });
    }),

    tryOut: protectedProcedure
        .input(templateInput.extend({ supplierVat: z.string().min(8).max(16) }))
        .mutation(async ({ input, ctx }) => {
            const { invoiceId, supplierVat, ...template } = input;
            const vat = normaliseVat(supplierVat);
            const { pdf_b64 } = await loadInvoice(invoiceId, ctx.user.id);
            const taught = await callService<PreviewResponse>("read", { pdf_b64, ...template });

            const { getInvoicesByUserId } = await import("./invoiceDb");
            const all = (await getInvoicesByUserId(ctx.user.id)).filter(i => i.id !== invoiceId && i.pdfFileKey);
            // Known invoices of this supplier first, then ones that were not read yet.
            const vatOf = (i: any) => {
                const d = extracted(i);
                return normaliseVat(d.issuer?.vatNumber ?? d.supplierVatNumber);
            };
            const candidates = [...all.filter(i => vatOf(i) === vat), ...all.filter(i => !vatOf(i))].slice(0, TRY_LIMIT);

            const results = [];
            for (const inv of candidates) {
                try {
                    const got = await callService<ReadResponse & { vats: string[] }>("try", {
                        pdf_b64: await readPdf(inv.pdfFileKey!),
                        segments: template.segments,
                        top: template.top,
                        fields: taught.captured,
                        headings: taught.headings,
                        lines: template.lines,
                    });
                    if (!got.vats.includes(vat)) continue;
                    const text = (k: string) => (got.fields[k]?.ok ? got.fields[k].value : null);
                    results.push({
                        invoiceId: inv.id,
                        number: [text("invoice_series"), text("invoice_number")].filter(Boolean).join(" ") || inv.invoiceNumber || `#${inv.id}`,
                        date: text("invoice_date") as string | null,
                        total: text("grand_total") as number | null,
                        lines: got.items.length,
                        complete: got.complete,
                        trusted: got.trusted,
                        reasons: [...got.reasons, ...got.missing],
                        seconds: got.seconds,
                        lastSeconds: lastSeconds(inv),
                    });
                } catch (err: any) {
                    // One lost PDF must not hide the other results.
                    if (vatOf(inv) !== vat) continue;
                    results.push({
                        invoiceId: inv.id, number: inv.invoiceNumber || `#${inv.id}`, date: null, total: null, lines: 0,
                        complete: false, trusted: false, reasons: [String(err.message)], seconds: 0, lastSeconds: lastSeconds(inv),
                    });
                }
            }
            return results;
        }),

    assist: protectedProcedure
        .input(templateInput.extend({ instruction: z.string().trim().min(3).max(500) }))
        .mutation(async ({ input, ctx }) => {
            const { pdf_b64 } = await loadInvoice(input.invoiceId, ctx.user.id);
            const { invoiceId: _, ...rest } = input;
            // A small model on a CPU can need a few minutes for a full page.
            return callService<AssistResponse>("assist", { pdf_b64, ...rest }, 300000);
        }),

    /** The four things a line can mean, each tried on this invoice. */
    meanings: protectedProcedure.input(templateInput).query(async ({ input, ctx }) => {
        const { pdf_b64 } = await loadInvoice(input.invoiceId, ctx.user.id);
        const { invoiceId: _, ...template } = input;
        return callService<MeaningsResponse>("meanings", { pdf_b64, ...template });
    }),

    // ── A model points at the fields. It runs in the background: minutes on a CPU ──
    suggest: protectedProcedure.input(z.object({ invoiceId: z.number().int().positive() })).mutation(async ({ input, ctx }) => {
        const { pdf_b64 } = await loadInvoice(input.invoiceId, ctx.user.id);
        return callService<SuggestState>("suggest", { pdf_b64, key: `${ctx.user.id}:${input.invoiceId}` });
    }),
    suggestState: protectedProcedure.input(z.object({ invoiceId: z.number().int().positive() })).query(({ input, ctx }) =>
        callService<SuggestState>("suggest/state", { key: `${ctx.user.id}:${input.invoiceId}` })),
    suggestStop: protectedProcedure.input(z.object({ invoiceId: z.number().int().positive() })).mutation(({ input, ctx }) =>
        callService<SuggestState>("suggest/stop", { key: `${ctx.user.id}:${input.invoiceId}` })),

    confirm: protectedProcedure
        .input(
            templateInput.extend({
                supplierVat: z.string().min(8).max(16),
                supplierName: z.string().trim().min(1).max(256),
                /** Earlier invoices that the clerk checked in the try-out. */
                alsoInvoiceIds: z.array(z.number().int().positive()).max(TRY_LIMIT).default([]),
                note: z.string().trim().max(500).default(""),
                anySupplier: z.boolean().default(false),
                early: z.boolean().default(false),
            })
        )
        .mutation(async ({ input, ctx }) => {
            const { invoiceId, supplierVat, supplierName, alsoInvoiceIds, note, anySupplier, early, ...template } = input;
            const vat = normaliseVat(supplierVat);
            const { invoice, pdf_b64 } = await loadInvoice(invoiceId, ctx.user.id);

            // Check again on the server: only a template that proves itself is saved.
            const read = await callService<PreviewResponse>("read", { pdf_b64, ...template });
            if (!read.trusted) {
                throw new TRPCError({ code: "BAD_REQUEST", message: read.reasons.join(". ") });
            }
            const captured = {
                segments: template.segments, top: template.top, fields: read.captured, headings: read.headings, lines: template.lines,
            };
            if (anySupplier && !(read.complete && read.fields.supplier_name?.ok && read.fields.supplier_vat?.ok)) {
                throw new TRPCError({
                    code: "BAD_REQUEST",
                    message: "To use it for other suppliers, place the supplier's name and ΑΦΜ and complete all needed fields.",
                });
            }
            const ids = [invoiceId];
            const own = await callService<{ vats: string[] }>("try", { pdf_b64, ...captured });
            if (!own.vats.includes(vat)) {
                throw new TRPCError({ code: "BAD_REQUEST", message: `ΑΦΜ ${vat} is not printed on this invoice.` });
            }
            for (const id of alsoInvoiceIds) {
                const other = await loadInvoice(id, ctx.user.id);
                const got = await callService<ReadResponse & { vats: string[] }>("try", { pdf_b64: other.pdf_b64, ...captured });
                if (got.vats.includes(vat) && got.trusted && (got.complete || !read.complete)) ids.push(id);
            }

            const data = extracted(invoice);
            const known = data.issuer && normaliseVat(data.issuer.vatNumber) === vat ? data.issuer : null;
            // Not the bank details: a wrong IBAN must never be repeated by a template.
            const issuer = known
                ? Object.fromEntries(
                      ["address", "city", "postCode", "country", "doy", "profession"]
                          .filter(k => typeof known[k] === "string" && known[k].trim())
                          .map(k => [k, known[k] as string])
                  )
                : null;
            const saved = await confirmTemplate({
                supplierVat: vat,
                supplierName,
                invoiceIds: ids,
                layout: { ...captured, note, anySupplier, early, issuer },
            });
            // New labels and headings are knowledge too: seen at more suppliers, they help with unknown ones.
            for (const entry of read.learn ?? []) await remember(entry, { vat, name: supplierName });
            await nameSupplier(vat, supplierName);
            void import("./sharedInvoices").then(m => m.syncNow());
            // The invoice in front of the clerk is finished with it too, when something
            // was still open on it. A finished one keeps the clerk's own changes.
            const { actionFor } = await import("./actionNeeded");
            const { getLineItemsByInvoiceId, requeueInvoice } = await import("./invoiceDb");
            const lines = await getLineItemsByInvoiceId(invoiceId);
            const action = actionFor(invoice, lines);
            const reread = read.complete && !!action && (action.open > 0 || !lines.length);
            if (reread) await requeueInvoice(invoiceId, true);
            return { ...saved, reread, learned: (read.learn ?? []).map(l => l.says) };
        }),

    setPaused: protectedProcedure
        .input(z.object({ id: z.number().int(), paused: z.boolean() }))
        .mutation(async ({ input }) => {
            await setTemplatePaused(input.id, input.paused);
            return { success: true };
        }),

    remove: protectedProcedure.input(z.object({ id: z.number().int() })).mutation(async ({ input }) => {
        await deleteTemplate(input.id);
        return { success: true };
    }),
});
