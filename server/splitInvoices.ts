/**
 * splitInvoices.ts — several invoices in one PDF
 *
 * The reading service says which pages belong to which invoice (page_splitter.py). The
 * uploaded row keeps the first invoice, and each other one becomes a row of its own in the
 * queue, with a PDF that holds only its pages. When the signs on the pages disagree there
 * is one invoice too many rather than one too few, and a person can join them again.
 */
import { and, eq } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { invoices, type Invoice } from "../drizzle/schema";
import { getDb } from "./db";
import { createInvoice, createNotification, deleteInvoiceById, deleteLineItemsByInvoiceId, enqueueInvoice, getInvoiceById, requeueInvoice } from "./invoiceDb";
import { storageGetBuffer, storagePut } from "./storage";

export interface SplitInfo {
    /** Pages in the uploaded file, and which invoice of how many this was. */
    filePages: number;
    index: number;
    count: number;
    why: string;
    /** False: a person should look at it. */
    sure: boolean;
    /** Number, date and ΑΦΜ agree with the printed UID, so they are certain. */
    proven?: { number: string; date: string; vat: string } | null;
    byHand?: boolean;
}

interface Found {
    pages: number[];
    why: string;
    sure: boolean;
    proven: boolean;
    number: string | null;
    vat: string | null;
    date: string | null;
    pdf_b64?: string;
}

export const showPages = (p: number[]) => (p.length > 1 ? `${p[0]}-${p[p.length - 1]}` : String(p[0]));
/** "2-3" → [2, 3]. Pages of one invoice always follow each other. */
export function readPages(s: string | null | undefined): number[] {
    const m = /^(\d+)(?:-(\d+))?$/.exec(s ?? "");
    if (!m) return [];
    const a = Number(m[1]), b = Number(m[2] ?? m[1]);
    return b < a || b - a > 1000 ? [] : Array.from({ length: b - a + 1 }, (_, i) => a + i);
}
export function readSplit(row: Pick<Invoice, "splitInfo">): SplitInfo | null {
    try { return row.splitInfo ? JSON.parse(row.splitInfo) : null; } catch { return null; }
}

async function save(id: number, values: Partial<Invoice>) {
    const db = await getDb();
    if (!db) throw new Error("Database not available");
    await db.update(invoices).set(values).where(eq(invoices.id, id));
}

/** The invoices that came from the same upload. */
async function family(userId: number, sourceFileKey: string): Promise<Invoice[]> {
    const db = await getDb();
    if (!db) return [];
    return db.select().from(invoices).where(and(eq(invoices.userId, userId), eq(invoices.sourceFileKey, sourceFileKey)));
}

async function putPages(sourceFileKey: string, pages: number[], pdf_b64: string) {
    const key = sourceFileKey.replace(/(\.pdf)?$/i, `-p${showPages(pages)}.pdf`);
    const { url } = await storagePut(key, Buffer.from(pdf_b64, "base64"), "application/pdf");
    return { pdfFileKey: key, pdfUrl: url };
}

const running = new Map<number, Promise<void>>();

/** Looks once at the pages of an upload. Safe to call twice: at the upload, and when the worker takes the invoice. */
export function splitIfNeeded(id: number): Promise<void> {
    const now = running.get(id);
    if (now) return now;
    const job = split(id).finally(() => running.delete(id));
    running.set(id, job);
    return job;
}

async function split(id: number): Promise<void> {
    const invoice = await getInvoiceById(id);
    if (!invoice?.pdfFileKey || invoice.sourcePages || invoice.approvedAt || process.env.SPLIT_PDF === "off") return;
    const source = invoice.pdfFileKey;
    const { callService } = await import("./layoutTemplateRouter");
    let result: { pages: number; invoices: Found[] };
    try {
        const pdf_b64 = Buffer.from(await storageGetBuffer(source)).toString("base64");
        result = await callService("split", { pdf_b64 }, 280000);
    } catch (err: any) {
        if (err?.code === "SERVICE_UNAVAILABLE") {      // still starting: the worker comes back to this invoice
            throw Object.assign(new Error(err.message), { code: "VLM_NOT_READY" });
        }
        console.warn(`[Split] #${id} is read as one invoice: ${err?.message ?? err}`);
        return;
    }
    const n = result.invoices.length;
    const info = (f: Found, i: number): string => JSON.stringify({
        filePages: result.pages, index: i + 1, count: n, why: f.why, sure: f.sure,
        proven: f.proven && f.number && f.date && f.vat ? { number: f.number, date: f.date, vat: f.vat } : null,
    } satisfies SplitInfo);
    // The app may have been closed half-way the last time: what exists is not made again.
    const have = new Set((await family(invoice.userId, source)).map(r => r.sourcePages));
    const name = source.split("/").pop()!.replace(/^\d{13}-/, "");
    for (let i = 1; i < n; i++) {
        const f = result.invoices[i];
        if (have.has(showPages(f.pages))) continue;
        const newId = await createInvoice({
            userId: invoice.userId, status: "pending", batchId: invoice.batchId, ...(await putPages(source, f.pages, f.pdf_b64!)),
            sourceFileKey: source, sourcePages: showPages(f.pages), splitInfo: info(f, i),
            ...(f.proven && f.number ? { invoiceNumber: f.number } : {}),        // certain, before it is read
        });
        await enqueueInvoice(newId as number, invoice.batchId ?? undefined);
    }
    // The first one last: until here, the next try starts again.
    const first = result.invoices[0];
    await save(id, {
        ...(n > 1 ? await putPages(source, first.pages, first.pdf_b64!) : {}),
        sourceFileKey: source, sourcePages: showPages(first.pages), splitInfo: info(first, 0),
        ...(first.proven && first.number ? { invoiceNumber: first.number } : {}),
    });
    if (n > 1) {
        const check = result.invoices.filter(f => !f.sure).length;
        console.log(`[Split] #${id}: ${n} invoices in ${result.pages} pages`);
        await createNotification(invoice.userId, "invoices_found", `${n} invoices found in ${name}`,
            check ? `${check} of them should be checked: it is not certain which pages belong together.` : "Each one is processed separately.", id).catch(() => {});
    }
}

/** Values that the printed UID proves, over what was read from the picture. */
export function applyProven(row: Pick<Invoice, "splitInfo">, result: any): void {
    const p = readSplit(row)?.proven;
    if (!p) return;
    result.invoiceNumber = p.number;
    result.invoiceDate = p.date;
    result.supplier = { ...(result.supplier ?? {}), vatNumber: p.vat };
    result.issuer = { ...(result.issuer ?? {}), vatNumber: p.vat };
    if (Array.isArray(result._unsure)) result._unsure = result._unsure.filter((k: string) => !["invoice_number", "invoice_date", "supplier_vat"].includes(k));
}

// ── Corrections by a person ──────────────────────────────────────────────────
const refuse = (message: string) => { throw new TRPCError({ code: "BAD_REQUEST", message }); };

async function mine(id: number, userId: number): Promise<Invoice & { sourceFileKey: string }> {
    const row = await getInvoiceById(id);
    if (!row || row.userId !== userId) throw new TRPCError({ code: "NOT_FOUND", message: "Invoice not found" });
    if (!row.sourceFileKey) refuse("This invoice was not split from a file with several pages.");
    if (row.approvedAt || row.status === "completed") refuse("This invoice is finished. Its pages cannot be changed.");
    if (row.status === "processing") refuse("This invoice is being read now. Stop it first, or wait.");
    return row as Invoice & { sourceFileKey: string };
}

async function cut(sourceFileKey: string, groups: number[][]): Promise<string[]> {
    const { callService } = await import("./layoutTemplateRouter");
    const pdf_b64 = Buffer.from(await storageGetBuffer(sourceFileKey)).toString("base64");
    return (await callService<{ pdfs: string[] }>("cut", { pdf_b64, groups }, 120000)).pdfs;
}

const byHand = (row: Invoice, why: string): string =>
    JSON.stringify({ ...(readSplit(row) ?? { filePages: 0, index: 1, count: 1 }), why, sure: true, proven: null, byHand: true });

/** What the invoice page shows about the uploaded file. */
export async function pagesOf(id: number, userId: number) {
    const row = await getInvoiceById(id);
    const info = row && readSplit(row);
    if (!row || row.userId !== userId || !row.sourceFileKey || !info || info.filePages < 2) return null;
    const all = (await family(userId, row.sourceFileKey)).map(r => ({ id: r.id, pages: readPages(r.sourcePages) })).filter(r => r.pages.length)
        .sort((a, b) => a.pages[0] - b.pages[0]);
    const pages = readPages(row.sourcePages);
    return {
        ...info, pages, invoices: all,
        fileName: row.sourceFileKey.split("/").pop()!.replace(/^\d{13}-/, ""),
        previous: all.find(r => r.pages[r.pages.length - 1] === pages[0] - 1)?.id ?? null,
        locked: !!row.approvedAt || row.status === "completed" || row.status === "processing",
    };
}

/** These pages belong to the invoice before them. Returns the invoice that has them now. */
export async function joinPrevious(id: number, userId: number): Promise<number> {
    const row = await mine(id, userId);
    const pages = readPages(row.sourcePages);
    const before = (await family(userId, row.sourceFileKey)).find(r => readPages(r.sourcePages).at(-1) === pages[0] - 1);
    if (!before) return refuse("The invoice before this one is not there any more.") as never;
    await mine(before.id, userId);
    const all = [...readPages(before.sourcePages), ...pages];
    const [pdf] = await cut(row.sourceFileKey, [all]);
    await save(before.id, { ...(await putPages(row.sourceFileKey, all, pdf)), sourcePages: showPages(all), splitInfo: byHand(before, "joined by hand") });
    await deleteLineItemsByInvoiceId(id);
    await deleteInvoiceById(id);
    await requeueInvoice(before.id, true);
    return before.id;
}

/** A new invoice starts on this page of the file. Returns the new invoice. */
export async function splitBefore(id: number, page: number, userId: number): Promise<number> {
    const row = await mine(id, userId);
    const pages = readPages(row.sourcePages);
    if (!pages.slice(1).includes(page)) refuse("Choose a page after the first one of this invoice.");
    const a = pages.filter(p => p < page), b = pages.filter(p => p >= page);
    const [first, rest] = await cut(row.sourceFileKey, [a, b]);
    const newId = (await createInvoice({
        userId, status: "pending", ...(await putPages(row.sourceFileKey, b, rest)),
        sourceFileKey: row.sourceFileKey, sourcePages: showPages(b), splitInfo: byHand(row, "split by hand"),
    })) as number;
    await save(id, { ...(await putPages(row.sourceFileKey, a, first)), sourcePages: showPages(a), splitInfo: byHand(row, "split by hand") });
    await requeueInvoice(id, true);
    await enqueueInvoice(newId);
    return newId;
}
