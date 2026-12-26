/**
 * dueDates.ts — looks for the printed due date of every invoice, once, in the background
 *
 * The reading service finds it with fixed rules in the text of the PDF (payment_terms.py), in a
 * moment and without a model. So it also works for invoices that were read by an older version.
 * A scan has no text: there the supplier's usual days are used, or a person enters the date.
 */
import { and, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { invoices } from "../drizzle/schema";
import { queueBusy } from "./benchDb";
import { getDb } from "./db";
import { callService } from "./layoutTemplateRouter";
import { normaliseDate } from "./sharedInvoices";
import { storageGetBuffer } from "./storage";

export interface Printed { date: string | null; days: number | null; text: string | null }
const EVERY = Math.max(200, Number(process.env.DUE_DATES_MS) || 15000);
let old = false;

/** Reads up to `most` invoices. Returns how many are still waiting. */
export async function readDueDates(most = 20): Promise<number> {
    const db = await getDb();
    if (!db || old) return 0;
    const rows = await db.select({ id: invoices.id, key: invoices.pdfFileKey, data: invoices.extractedData }).from(invoices)
        .where(and(isNull(invoices.printedTerms), isNotNull(invoices.pdfFileKey), isNotNull(invoices.extractedData), inArray(invoices.status, ["review_needed", "completed"])));
    for (const r of rows.slice(0, most)) {
        if (await queueBusy()) return rows.length;                  // reading invoices goes first
        let issued: string | null = null, got: Printed = { date: null, days: null, text: null };
        try { const d = JSON.parse(r.data!); issued = normaliseDate(d.invoiceDate); } catch { /* the date is unknown */ }
        let pdf: Buffer | null = null;
        try { pdf = await storageGetBuffer(r.key!); } catch { /* the file is gone: nothing to find */ }
        if (pdf) try { got = await callService<Printed>("due", { pdf_b64: pdf.toString("base64"), issued }, 30000); }
        catch (e: any) {
            if (e?.code === "NOT_IMPLEMENTED") { old = true; console.warn("[Payments] The reading service is an older version: no due dates."); return 0; }
            if (e?.code === "SERVICE_UNAVAILABLE") return rows.length;      // later
        }
        await db.update(invoices).set({ printedTerms: JSON.stringify(got) }).where(eq(invoices.id, r.id));
    }
    return Math.max(0, rows.length - most);
}

let timer: NodeJS.Timeout | null = null;
export function startDueDates(): void {
    if (timer) return;
    const turn = async () => {
        let left = 0;
        try { if (!(await queueBusy())) left = await readDueDates(); } catch (e: any) { console.warn(`[Payments] ${e?.message ?? e}`); }
        timer = setTimeout(turn, left ? Math.min(EVERY, 1000) : EVERY); timer.unref();
    };
    timer = setTimeout(turn, Math.min(EVERY, 3000)); timer.unref();
}
