/**
 * accuracyDb.ts — invoices that a person checked, value by value
 *
 * Each check says which of the values that were READ were right. From these the app
 * measures its accuracy, and learns how much its own evidence is worth (shared/accuracy.ts).
 * Corrected header values go into the invoice at once.
 */
import { and, eq } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { randomInt } from "node:crypto";
import { accuracyChecks, invoiceLineItems, invoices, type Invoice, type InvoiceLineItem } from "../drizzle/schema";
import { bucketOf, calibrate, countGroups, groupOf, measure, summarise, type CheckedInvoice, type LineValue, type Reliability } from "@shared/accuracy";
import { getDb } from "./db";
import { getInvoiceById, getLineItemsByInvoiceId } from "./invoiceDb";

const refuse = (message: string): never => { throw new TRPCError({ code: "BAD_REQUEST", message }); };
async function database() {
    const db = await getDb();
    if (!db) throw new Error("Database not available");
    return db;
}
const parse = <T>(t: string | null | undefined, other: T): T => { try { return t ? JSON.parse(t) : other; } catch { return other; } };

export function readingOf(row: Pick<Invoice, "extractedData">): { data: any; reading: Reliability | null } {
    const data = parse<any>(row.extractedData, {}), r = data._reliability;
    return { data, reading: r && Array.isArray(r.fields) && r.fields.length ? r : null };
}

export async function listChecks(userId: number): Promise<CheckedInvoice[]> {
    const db = await database();
    const rows = await db.select().from(accuracyChecks).where(eq(accuracyChecks.userId, userId));
    return rows.map(r => ({ invoiceId: r.invoiceId, sampled: r.sampled === 1, reader: r.reader, missing: r.missingLines, fields: parse(r.fieldsJson, []) }));
}

async function mine(id: number, userId: number): Promise<Invoice> {
    const row = await getInvoiceById(id);
    if (!row || row.userId !== userId) throw new TRPCError({ code: "NOT_FOUND", message: "Invoice not found" });
    return row;
}

/** The invoice's values, with what the checked invoices taught. */
export async function reliabilityOf(id: number, userId: number) {
    const row = await mine(id, userId), { data, reading } = readingOf(row);
    if (!reading) return null;
    const checks = await listChecks(userId), counts = countGroups(checks), check = checks.find(c => c.invoiceId === id);
    const fields = reading.fields.map(f => ({
        ...f, now: current(data, f.key) ?? f.value, bucket: bucketOf(f), chance: f.value === null ? 0 : calibrate(f.p, counts.get(groupOf(f))),
        checkedOk: check?.fields.find(c => c.key === f.key)?.ok ?? null,
    }));
    return {
        fields, ...summarise(fields.map(f => f.chance)), reader: reading.reader, source: reading.source ?? null, corrected: reading.corrected ?? [], differs: !!reading.differs,
        checked: !!check, missing: check?.missing ?? 0, learnedFrom: checks.length, approved: !!row.approvedAt, locked: !!row.approvedAt || row.status === "processing" || row.status === "queued",
    };
}

/** The value as it is on the invoice now: a person may have corrected it. */
export function current(data: any, key: string): string | number | null {
    const at: Record<string, unknown> = {
        invoice_number: data.invoiceNumber, invoice_date: data.invoiceDate, supplier_vat: data.supplierVatNumber, supplier_name: data.supplierName,
        net_total: data.subtotal, vat_total: data.vatAmount, grand_total: data.totalAmount,
    };
    const v = at[key];
    return typeof v === "string" || typeof v === "number" ? v : null;
}

export interface CheckInput { invoiceId: number; sampled: boolean; missing: number; values: { key: string; ok: boolean; correct?: string; line?: { quantity: string; price: string; amount: string } }[] }

const MONEY = { net_total: "subtotal", vat_total: "vatAmount", grand_total: "totalAmount" } as const;

/** "1.234,50", "1,234.50" and "1234.5" are the same amount. */
export function amount(t: string): number | null {
    const s = t.replace(/[\s'’€$£]/g, ""), m = /^(-?)([\d.,]*?)(?:[.,](\d{1,2}))?$/.exec(s);
    if (!m || !/\d/.test(s)) return null;
    const n = Number(`${m[1]}${m[2].replace(/[.,]/g, "") || "0"}.${m[3] ?? "0"}`);
    return Number.isFinite(n) ? n : null;
}

const number = (v: unknown): number | null => { const n = v === null || v === undefined || v === "" ? NaN : Number(v); return Number.isFinite(n) ? n : null; };
/** The three numbers of a line that decide what is paid. */
export function lineValue(l: InvoiceLineItem | undefined): LineValue | undefined {
    return l && { quantity: number(l.quantity), price: number(l.unitPrice), amount: number(l.netAmount) };
}

/** Changes the line, and its VAT with it. `line` itself is changed too. */
async function correctLine(line: InvoiceLineItem | undefined, to: { quantity: string; price: string; amount: string }): Promise<void> {
    if (!line) return refuse("This line does not exist any more.");
    const [quantity, price, net] = [quantityOf(to.quantity), quantityOf(to.price), amount(to.amount)];
    if (quantity === null || price === null || net === null) return refuse("Type a number for quantity, price and amount.");
    const rate = number(line.vatRate), change = {
        quantity: String(quantity), unitPrice: String(price), netAmount: String(net),
        ...(rate !== null ? { vatAmount: (net * rate / 100).toFixed(2), totalWithVat: (net * (1 + rate / 100)).toFixed(2) } : { totalWithVat: net.toFixed(2) }),
    };
    await (await database()).update(invoiceLineItems).set(change).where(eq(invoiceLineItems.id, line.id));
    Object.assign(line, change);
}

/** Quantities and unit prices can have more than two decimals: "2,5", "0,1234", "1.250,00". */
export function quantityOf(t: string): number | null {
    const s = t.replace(/[\s'’€$£]/g, ""), both = /[.,].*[.,]/.test(s);
    if (!/^-?\d[\d.,]*$/.test(s)) return null;
    const at = Math.max(s.lastIndexOf("."), s.lastIndexOf(","));
    if (at < 0 || both && new Set(s.replace(/[^.,]/g, "")).size === 1) return Number(s.replace(/[.,]/g, ""));     // 1.250.000
    return Number(`${s.slice(0, at).replace(/[.,]/g, "")}.${s.slice(at + 1) || "0"}`);
}

/** Puts a corrected value into the invoice. */
function correct(data: any, key: string, value: string): void {
    const t = value.trim();
    if (!t) refuse("Type the right value, or leave the correction empty and mark the value as wrong.");
    if (key in MONEY) {
        const n = amount(t);
        if (n === null) refuse(`“${t}” is not an amount.`);
        data[MONEY[key as keyof typeof MONEY]] = n;
    } else if (key === "invoice_date") {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(t) || Number.isNaN(Date.parse(t))) refuse("Choose the date.");
        data.invoiceDate = t;
    } else if (key === "invoice_number") data.invoiceNumber = t.slice(0, 100);
    else if (key === "supplier_vat") {
        const vat = t.toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^(EL|GR)(?=\d{9}$)/, "");
        if (vat.length < 6) refuse(`“${t}” is not a VAT number.`);
        data.supplierVatNumber = vat;
        if (data.issuer) data.issuer.vatNumber = vat;
    } else if (key === "supplier_name") {
        data.supplierName = t.slice(0, 256);
        if (data.issuer) data.issuer.name = data.supplierName;
    } else refuse("Unknown value.");
}

export async function saveCheck(input: CheckInput, userId: number): Promise<{ corrected: number }> {
    const row = await mine(input.invoiceId, userId), { data, reading } = readingOf(row);
    if (!reading) return refuse("This invoice has no values to check. Reprocess it first.");
    if (row.status === "processing" || row.status === "queued") refuse("This invoice is being read now.");
    const given = new Map(input.values.map(v => [v.key, v]));
    const open = reading.fields.filter(f => !given.has(f.key));
    if (open.length) refuse(`${open.length} values are not checked yet.`);
    const fixes = input.values.filter(v => !v.ok && v.correct?.trim());
    const fixedLines = input.values.filter(v => !v.ok && v.line && v.key.startsWith("line_"));
    if ((fixes.length || fixedLines.length) && row.approvedAt) refuse("This invoice is approved. Its values cannot be changed any more.");
    for (const f of fixes) {
        if (!reading.fields.some(x => x.key === f.key)) refuse("Unknown value.");
        correct(data, f.key, f.correct!);
        if (Array.isArray(data._unsure)) data._unsure = data._unsure.filter((k: string) => k !== f.key);
    }
    const db = await database();
    const lines = await getLineItemsByInvoiceId(row.id);
    for (const v of fixedLines) await correctLine(lines[Number(v.key.slice(5)) - 1], v.line!);
    // What a person confirmed or typed is the truth that the Test bench compares engines with.
    const right = (f: Reliability["fields"][number]) => {
        const ok = given.get(f.key)!.ok && f.value !== null;
        if (f.kind === "line") return ok || fixedLines.some(v => v.key === f.key) ? lineValue(lines[Number(f.key.slice(5)) - 1]) : undefined;
        const now = current(data, f.key);
        return ok ? f.value! : now !== null && now !== f.value ? now : undefined;
    };
    const fields = reading.fields.map(f => ({ key: f.key, kind: f.kind, group: groupOf(f), p: f.value === null ? 0 : f.p, ok: given.get(f.key)!.ok && f.value !== null, right: right(f) }));
    if (fixes.length) {
        await db.update(invoices).set({ extractedData: JSON.stringify(data), ...(fixes.some(f => f.key === "invoice_number") ? { invoiceNumber: data.invoiceNumber } : {}) }).where(eq(invoices.id, row.id));
    }
    if (fixes.some(f => f.key.startsWith("supplier_"))) {       // product codes are remembered per supplier
        await (await import("./matchingDb")).supplierOfInvoice({ id: row.id, supplierId: row.supplierId, extractedData: JSON.stringify(data) }).catch(() => {});
    }
    // Checked again: the last check counts, but a random choice stays random.
    const [before] = await db.select().from(accuracyChecks).where(and(eq(accuracyChecks.userId, userId), eq(accuracyChecks.invoiceId, row.id)));
    if (before) await db.delete(accuracyChecks).where(eq(accuracyChecks.id, before.id));
    await db.insert(accuracyChecks).values({
        userId, invoiceId: row.id, sampled: input.sampled || before?.sampled === 1 ? 1 : 0, reader: reading.reader, missingLines: input.missing, fieldsJson: JSON.stringify(fields),
    });
    return { corrected: fixes.length + fixedLines.length };
}

async function readable(userId: number) {
    const db = await database();
    const rows = await db.select({ id: invoices.id, status: invoices.status, extractedData: invoices.extractedData }).from(invoices).where(eq(invoices.userId, userId));
    return rows.filter(r => r.status !== "queued" && r.status !== "processing").map(r => ({ id: r.id, reading: readingOf(r as Pick<Invoice, "extractedData">).reading })).filter(r => r.reading);
}

/** An invoice that nobody checked, chosen by lot. Only then does the result speak for all of them. */
export async function drawInvoice(userId: number): Promise<number | null> {
    const done = new Set((await listChecks(userId)).map(c => c.invoiceId)), open = (await readable(userId)).filter(r => !done.has(r.id));
    return open.length ? open[randomInt(open.length)].id : null;
}

export async function accuracyOverview(userId: number) {
    const checks = await listChecks(userId), counts = countGroups(checks), all = await readable(userId);
    const scores = all.map(r => summarise(r.reading!.fields.map(f => (f.value === null ? 0 : calibrate(f.p, counts.get(groupOf(f)))))).score);
    const done = new Set(checks.map(c => c.invoiceId));
    return { ...measure(checks), expected: scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null, invoices: all.length, open: all.filter(r => !done.has(r.id)).length };
}

export interface Place { page: number; x0: number; y0: number; x1: number; y1: number }
interface Pages { scan: boolean; readable: boolean; total_pages: number; pages: { image: string; width: number; height: number }[]; places: Record<string, Place[]> }

/** For checking side by side. The places are looked up for the values as they were read. */
export async function pagesOf(id: number, userId: number) {
    const row = await mine(id, userId), { reading } = readingOf(row);
    if (!reading) return refuse("This invoice has no values to check. Reprocess it first.");
    if (!row.pdfFileKey) return refuse("The PDF of this invoice is missing.");
    const { callService } = await import("./layoutTemplateRouter"), { storageGetBuffer } = await import("./storage");
    const lines = await getLineItemsByInvoiceId(id);
    const values = reading.fields.map(f => {
        const l = f.kind === "line" ? lines[Number(f.key.slice(5)) - 1] : null;
        return l ? { key: f.key, value: f.value ?? l.netAmount, quantity: l.quantity, price: l.unitPrice, description: l.description } : { key: f.key, value: f.value };
    });
    const got = await callService<Pages>("locate", { pdf_b64: Buffer.from(await storageGetBuffer(row.pdfFileKey)).toString("base64"), values }, 180000);
    return {
        scan: got.scan, readable: got.readable, totalPages: got.total_pages, pages: got.pages, places: got.places,
        lines: lines.map(l => ({ description: l.description, code: l.supplierCode, unit: l.unit, ...lineValue(l)! })), label: [readingOf(row).data.supplierName, readingOf(row).data.invoiceNumber ?? row.invoiceNumber].filter(Boolean).join(", "),
    };
}
