/**
 * actionNeeded.ts — what a person still has to do for an invoice
 *
 * assess() looks at what was read: which values were found, which are missing, and
 * which do not agree with each other. The Processing Queue and the invoice page show
 * the result with one next step.
 */
export type FactState = "found" | "check" | "missing";
export interface Fact { key: string; label: string; value: string | number | null; state: FactState; note?: string }
export type NextStep = "template" | "read" | "products" | "approve";

export interface Action {
    invoiceId: number;
    fileName: string;
    supplier: string | null;
    /** Why it waits: stopped by a person, failed, or read but not finished. */
    reason: "stopped" | "failed" | "check" | "products" | "approve";
    message: string | null;
    facts: Fact[];
    open: number;           // facts that are missing or do not agree
    lines: { description: string; quantity: number | null; unitPrice: number | null; net: number | null; matched: boolean }[];
    next: NextStep;
    digital: boolean | null;    // null: not known
}

interface Row { id: number; status: string; errorMessage?: string | null; pdfFileKey?: string | null; approvedAt?: unknown; extractedData?: string | null }
interface Line { description?: string | null; quantity?: unknown; unitPrice?: unknown; netAmount?: unknown; matchStatus?: string | null; discount1?: unknown; discount2?: unknown; discount3?: unknown }

const num = (v: unknown): number | null => {
    if (v === null || v === undefined || v === "") return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
};
const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const show = (n: number) => n.toLocaleString("el-GR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const differ = (a: number, b: number, slack = 0.02) => Math.abs(a - b) > slack + 1e-9;

export function parseData(json: string | null | undefined): any {
    try {
        return JSON.parse(json || "{}") ?? {};
    } catch {
        return {};
    }
}

export function assess(data: any, lines: Line[]): { facts: Fact[]; open: number } {
    // Read from the page without a clear label, so the value can be another one.
    const partly = data._vlm_extraction_method === "auto_layout_partial";
    const unsure = (key: string) => partly && (Array.isArray(data._unsure) ? data._unsure.includes(key) : key !== "lines");
    const net = num(data.subtotal), vat = num(data.vatAmount), total = num(data.totalAmount);
    const sum = lines.reduce((s, l) => s + (num(l.netAmount) ?? 0), 0);

    const fact = (key: string, label: string, value: string | number | null, doubt = false, note?: string): Fact => ({
        key, label, value, state: value === null ? "missing" : doubt ? "check" : "found", ...(note && value !== null ? { note } : {}),
    });
    const header = (key: string, label: string, value: string | null) =>
        fact(key, label, value, unsure(key), unsure(key) ? "No clear label on the page" : undefined);
    const unequal = net !== null && vat !== null && total !== null && differ(net + vat, total)
        ? `${show(net)} + ${show(vat)} is not ${show(total)}` : undefined;
    const slack = 0.01 * Math.max(2, lines.length);
    const linesOff = lines.length > 0 && net !== null && differ(sum, net, slack)
        ? `The lines add up to ${show(sum)}, the net total is ${show(net)}` : undefined;

    const facts = [
        header("supplier_name", "Supplier", text(data.issuer?.name) ?? text(data.supplierName)),
        header("supplier_vat", "Supplier ΑΦΜ", text(data.issuer?.vatNumber) ?? text(data.supplierVatNumber)),
        header("invoice_number", "Number", text(data.invoiceNumber)),
        header("invoice_date", "Date", text(data.invoiceDate)),
        fact("lines", "Lines", lines.length || null, !!linesOff || unsure("lines"), linesOff ?? (Array.isArray(data._unsure) && unsure("lines") ? "Say once what a line means" : undefined)),
        fact("net_total", "Net", net, !!unequal, unequal),
        fact("vat_total", "VAT", vat, !!unequal, unequal),
        fact("grand_total", "Total", total, !!unequal, unequal),
    ];
    return { facts, open: facts.filter(f => f.state !== "found").length };
}

/** Null when nothing is left to do, or while the invoice is being read. */
export function actionFor(row: Row, saved: Line[]): Action | null {
    if (row.approvedAt || row.status === "queued" || row.status === "processing" || row.status === "completed") return null;
    const data = parseData(row.extractedData);
    // Found values of an invoice that was not finished have no saved lines.
    const lines: Line[] = saved.length ? saved : (Array.isArray(data.lineItems) ? data.lineItems : [])
        .map((l: any) => ({ description: l.description, quantity: l.quantity, unitPrice: l.unitPrice, netAmount: l.totalPrice ?? l.netAmount, matchStatus: "pending" }));
    const { facts, open } = assess(data, lines);
    const unmatched = saved.filter(l => l.matchStatus === "pending" || l.matchStatus === "failed").length;
    const digital = data._digital === false ? false : data._digital === true ? true : null;
    // "failed" with saved lines: it was read, and posting it to the ERP failed.
    const unread = row.status === "pending" || (row.status === "failed" && !saved.length);

    const reason: Action["reason"] = row.status === "failed" ? "failed" : row.status === "pending" ? "stopped"
        : open ? "check" : unmatched ? "products" : "approve";
    // Fields can be placed on digital PDFs only. A scan needs an engine.
    // Everything is there: reading it again finishes it without any work.
    const next: NextStep = unread || open ? (digital === false || (unread && !open) ? "read" : "template") : unmatched ? "products" : "approve";
    return {
        invoiceId: row.id,
        fileName: (row.pdfFileKey?.split("/").pop() ?? `Invoice #${row.id}`).replace(/^\d{13}-/, ""),
        supplier: text(data.issuer?.name) ?? text(data.supplierName),
        reason, next, digital, facts, open,
        message: unread || row.status === "failed" ? row.errorMessage ?? null : data.reason ? String(data.reason) : null,
        lines: lines.slice(0, 50).map(l => ({
            description: String(l.description ?? ""), quantity: num(l.quantity), unitPrice: num(l.unitPrice), net: num(l.netAmount),
            matched: l.matchStatus === "matched" || l.matchStatus === "manual",
        })),
    };
}

const ORDER = { stopped: 0, failed: 1, check: 2, products: 3, approve: 4 };

export async function listActions(userId: number): Promise<Action[]> {
    const { getInvoicesByUserId, getLineItemsOfInvoices } = await import("./invoiceDb");
    const rows = (await getInvoicesByUserId(userId)).filter((r: any) =>
        !r.approvedAt && ["pending", "failed", "review_needed"].includes(r.status)).slice(0, 40);
    const lines = await getLineItemsOfInvoices(rows.map((r: any) => r.id));
    const out = (rows as any[])
        .map(r => actionFor(r, lines.filter(l => l.invoiceId === r.id)))
        .filter((a): a is Action => !!a);
    return out.sort((a, b) => ORDER[a.reason] - ORDER[b.reason] || b.invoiceId - a.invoiceId);
}

/**
 * After a stop or a failure: keep what can be read from the PDF without a model, so
 * that the person sees it and does not start from nothing. Never throws.
 */
export async function saveWhatWasFound(invoiceId: number): Promise<void> {
    try {
        const { getInvoiceById, getLineItemsByInvoiceId, updateInvoiceExtractedData } = await import("./invoiceDb");
        const invoice = await getInvoiceById(invoiceId);
        if (!invoice?.pdfFileKey || (await getLineItemsByInvoiceId(invoiceId)).length) return;   // an earlier reading is better
        const { storageGetBuffer } = await import("./storage");
        const { callService } = await import("./layoutTemplateRouter");
        const pdf_b64 = Buffer.from(await storageGetBuffer(invoice.pdfFileKey)).toString("base64");
        const { digital, invoice: got } = await callService<{ digital: boolean; invoice: any }>("found", { pdf_b64 }, 30000);
        await updateInvoiceExtractedData(invoiceId, JSON.stringify(got ? {
            documentType: "invoice", _digital: digital, _found: true, _unsure: got._unsure ?? null, _vlm_extraction_method: "auto_layout_partial",
            invoiceNumber: got.invoiceNumber || null, invoiceDate: got.invoiceDate, mark: got.mark, currency: got.currency,
            supplierName: got.supplier, supplierVatNumber: got.supplierVat, customerName: got.client, customerVatNumber: got.clientVat,
            issuer: got.issuer, recipient: got.recipient,
            subtotal: got.subtotal, vatAmount: got.vatAmount, totalAmount: got.total, lineItems: got.lineItems,
        } : { _digital: digital, _found: true }));
    } catch (err: any) {
        console.warn(`[Action] Could not read what is on invoice #${invoiceId}: ${err?.message ?? err}`);
    }
}
