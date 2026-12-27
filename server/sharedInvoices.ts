/**
 * sharedInvoices.ts — approved invoices shared between locations
 *
 * Each location runs its own app and its own OptimusDB node. Working data (queue,
 * drafts, users) stays in the node's SQL tables, which OptimusDB does not copy.
 * When a clerk approves an invoice, one document is written with `crudput` to a
 * replicated OptimusDB store, and OptimusDB copies it to the connected nodes.
 *
 * Every location writes only its own documents (`_id` starts with its SITE_ID).
 * Two nodes writing the same `_id` would overwrite each other, so the same invoice
 * approved in two places gives two documents with the same `key`: a duplicate.
 *
 * Sharing is on when SITE_ID is set (e.g. SITE_ID=athens, SITE_NAME=Αθήνα).
 */
import { createHash } from "node:crypto";
import { and, count, eq, isNotNull, isNull } from "drizzle-orm";
import { invoices, type Invoice, type InvoiceLineItem } from "../drizzle/schema";
import { getDb } from "./db";
import { normaliseVat } from "./layoutTemplateRouter";
import { getOptimusDbSqlConfig, shareUrl } from "./optimusdb/config";

const INVOICE_STORE = "oi_shared_invoices";
const LOCATION_STORE = "oi_locations";
const SYNC_MS = Math.max(1000, parseInt(process.env.SHARE_SYNC_MS || "30000", 10) || 30000);

export interface Site {
    id: string;
    name: string;
}

export interface SharedLine {
    supplierCode: string | null;
    erpCode: string | null;
    description: string | null;
    quantity: string | null;
    unit: string | null;
    unitPrice: string | null;
    netAmount: string | null;
    vatRate: string | null;
}

export interface SharedInvoice {
    _id: string;
    /** Same value for the same invoice at any location; null when a part is missing. */
    key: string | null;
    siteId: string;
    siteName: string;
    invoiceId: number;
    documentType: string;
    invoiceNumber: string | null;
    invoiceDate: string | null;
    supplierName: string | null;
    supplierVat: string | null;
    netAmount: string | null;
    vatAmount: string | null;
    totalAmount: string | null;
    currency: string;
    approvedBy: string | null;
    approvedAt: string;
    lineItems: SharedLine[];
}

interface LocationDoc {
    _id: string;
    name: string;
    peerId: string;
}

// ── Settings ────────────────────────────────────────────────────────────────

export function getSite(): Site | null {
    const id = (process.env.SITE_ID || "").trim().toLowerCase();
    if (!id) return null;
    if (!/^[a-z0-9][a-z0-9_-]{0,31}$/.test(id)) {
        throw new Error(`SITE_ID "${id}" is not valid. Use a-z, 0-9, - and _, up to 32 characters.`);
    }
    return { id, name: (process.env.SITE_NAME || "").trim() || id };
}

// ── Invoice identity ────────────────────────────────────────────────────────

/** Greek capitals that look like Latin ones: an extractor may return either. */
const LOOKALIKE: Record<string, string> = {
    Α: "A", Β: "B", Ε: "E", Ζ: "Z", Η: "H", Ι: "I", Κ: "K",
    Μ: "M", Ν: "N", Ο: "O", Ρ: "P", Τ: "T", Υ: "Y", Χ: "X",
};

/** "24/12/2026", "24-12-26" or "2026-12-24T…" → "2026-12-24". */
export function normaliseDate(value: unknown): string | null {
    const s = value instanceof Date ? value.toISOString() : String(value ?? "").trim();
    let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
    let [y, mo, d] = m ? [m[1], m[2], m[3]] : ["", "", ""];
    if (!m) {
        m = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4}|\d{2})(?!\d)/.exec(s);
        if (!m) return null;
        [d, mo, y] = [m[1], m[2], m[3].length === 2 ? `20${m[3]}` : m[3]];
    }
    if (+mo < 1 || +mo > 12 || +d < 1 || +d > 31) return null;
    return `${y}-${mo.padStart(2, "0")}-${d.padStart(2, "0")}`;
}

/** Hash of supplier ΑΦΜ + invoice number + issue date. */
export function invoiceKey(vat: unknown, number: unknown, date: unknown): string | null {
    const v = normaliseVat(vat);
    const n = String(number ?? "")
        .toUpperCase()
        .replace(/\s+/g, "")
        .replace(/[Α-Ω]/g, c => LOOKALIKE[c] ?? c);
    const d = normaliseDate(date);
    if (!v || !n || !d) return null;
    return createHash("sha256").update(`${v}|${n}|${d}`).digest("hex").slice(0, 32);
}

const text = (v: unknown): string | null => (v == null || v === "" ? null : String(v));

export function buildSharedInvoice(
    site: Site,
    invoice: Invoice,
    lines: InvoiceLineItem[]
): SharedInvoice {
    let data: any = {};
    try {
        data = JSON.parse(invoice.extractedData || "{}");
    } catch {
        /* keep the columns only */
    }
    const vat = normaliseVat(data.issuer?.vatNumber ?? data.supplierVatNumber);
    const number = text(invoice.invoiceNumber ?? data.invoiceNumber);
    const date = normaliseDate(data.invoiceDate ?? invoice.invoiceDate);
    return {
        // createdAt keeps ids unique if a location's database is ever recreated.
        _id: `${site.id}:${invoice.id}:${new Date(invoice.createdAt).getTime()}`,
        key: invoiceKey(vat, number, date),
        siteId: site.id,
        siteName: site.name,
        invoiceId: invoice.id,
        documentType: String(data.documentType ?? invoice.documentType),
        invoiceNumber: number,
        invoiceDate: date,
        supplierName: text(data.issuer?.name ?? data.supplierName),
        supplierVat: vat || null,
        netAmount: text(data.subtotal),
        vatAmount: text(data.vatAmount),
        totalAmount: text(invoice.totalAmount ?? data.totalAmount),
        currency: String(data.currency ?? invoice.currency ?? "EUR"),
        approvedBy: invoice.approvedBy ?? null,
        approvedAt: new Date(invoice.approvedAt ?? Date.now()).toISOString(),
        lineItems: lines.map(l => ({
            supplierCode: l.supplierCode,
            erpCode: l.erpCode,
            description: l.description,
            quantity: l.quantity,
            unit: l.unit,
            unitPrice: l.unitPrice,
            netAmount: l.netAmount,
            vatRate: l.vatRate,
        })),
    };
}

// ── OptimusDB document commands ─────────────────────────────────────────────

async function request(path: string, body?: unknown): Promise<any> {
    const cfg = getOptimusDbSqlConfig(), node = shareUrl();
    if (!node) throw new Error("No OptimusDB node is set for sharing. Open Locations to connect one.");
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (cfg.token) headers.Authorization = `Bearer ${cfg.token}`;
    let res: Response;
    try {
        res = await fetch(`${node}/${cfg.context}/${path}`, {
            method: body ? "POST" : "GET",
            headers,
            body: body ? JSON.stringify(body) : undefined,
            signal: AbortSignal.timeout(15000),
        });
    } catch {
        throw new Error("This location's OptimusDB node is not reachable.");
    }
    if (!res.ok) throw new Error(`OptimusDB answered HTTP ${res.status}.`);
    return res.json();
}

async function command(cmd: string, argcnt: number, dstype: string, criteria: object[]): Promise<any> {
    const { data } = await request("command", { method: { cmd, argcnt }, dstype, criteria });
    // OptimusDB reports command errors as text with HTTP 200.
    if (typeof data === "string" && data.startsWith("ERROR")) throw new Error(`OptimusDB: ${data}`);
    return data;
}

export const put = (store: string, doc: object) => command("crudput", 1, store, [doc]);

export async function getAll(store: string, criteria: object = {}): Promise<any[]> {
    const data = await command("crudget", 1, store, [criteria]);
    return Array.isArray(data) ? data : [];
}

/** Documents come from other computers, so skip anything that is not an invoice. */
function isSharedInvoice(d: any): d is SharedInvoice {
    return (
        !!d &&
        typeof d._id === "string" &&
        typeof d.siteId === "string" &&
        d._id.startsWith(`${d.siteId}:`) &&
        typeof d.siteName === "string" &&
        Number.isInteger(d.invoiceId) &&
        !Number.isNaN(Date.parse(d.approvedAt)) &&
        Array.isArray(d.lineItems)
    );
}

export async function listSharedInvoices(): Promise<SharedInvoice[]> {
    const docs = (await getAll(INVOICE_STORE)).filter(isSharedInvoice);
    return docs.sort((a, b) => Date.parse(b.approvedAt) - Date.parse(a.approvedAt));
}

/**
 * The same invoice, already approved here or at another location. Null when it
 * cannot be checked, because the ΑΦΜ, number or date was not read.
 */
export async function findDuplicates(invoice: Invoice): Promise<SharedInvoice[] | null> {
    const site = getSite();
    if (!site) return [];
    const own = buildSharedInvoice(site, invoice, []);
    if (!own.key) return null;
    const docs = (await getAll(INVOICE_STORE, { key: own.key })).filter(isSharedInvoice);
    return docs.filter(d => d.key === own.key && d._id !== own._id);
}

// ── Approval and sending ────────────────────────────────────────────────────

/** Marks the invoice as approved and sends it to the other locations. */
export async function approveAndShare(invoiceId: number, approvedBy: string | null): Promise<void> {
    const db = await getDb();
    if (!db) throw new Error("Database not available");
    await db
        .update(invoices)
        .set({ approvedAt: new Date(), approvedBy, sharedAt: null, shareError: null })
        .where(eq(invoices.id, invoiceId));
    void syncNow();
}

const waiting = and(isNotNull(invoices.approvedAt), isNull(invoices.sharedAt));

async function sendWaiting(site: Site): Promise<number> {
    const db = await getDb();
    if (!db) return 0;
    let sent = 0;
    const { getLineItemsByInvoiceId } = await import("./invoiceDb");
    for (const invoice of await db.select().from(invoices).where(waiting)) {
        try {
            await put(INVOICE_STORE, buildSharedInvoice(site, invoice, await getLineItemsByInvoiceId(invoice.id)));
            await db.update(invoices).set({ sharedAt: new Date(), shareError: null }).where(eq(invoices.id, invoice.id));
            sent++;
            console.log(`[Locations] Shared invoice #${invoice.id}`);
        } catch (err: any) {
            console.warn(`[Locations] Invoice #${invoice.id} not shared yet: ${err.message}`);
            await db.update(invoices).set({ shareError: String(err.message) }).where(eq(invoices.id, invoice.id));
        }
    }
    return sent;
}

async function nodeStatus(): Promise<{ peerId: string; connected: Set<string> }> {
    const s = await request("agent/status");
    return {
        peerId: String(s?.agent?.peer_id ?? ""),
        connected: new Set<string>((s?.peers ?? []).filter((p: any) => p.connected).map((p: any) => String(p.peer_id))),
    };
}

const isLocation = (d: any): d is LocationDoc =>
    !!d && typeof d._id === "string" && typeof d.name === "string" && typeof d.peerId === "string";

/** Announces this location once, and again only when its name or node changes. */
async function announce(site: Site): Promise<void> {
    const [node, docs] = await Promise.all([nodeStatus(), getAll(LOCATION_STORE, { _id: site.id })]);
    const old = docs.filter(isLocation).find(d => d._id === site.id);
    if (old && old.name === site.name && old.peerId === node.peerId) return;
    // Another live node has this SITE_ID: do not overwrite it (see getLocations).
    if (old && old.peerId !== node.peerId && node.connected.has(old.peerId)) return;
    await put(LOCATION_STORE, { _id: site.id, name: site.name, peerId: node.peerId });
}

/**
 * A node receives a store only while it has it open, and reading opens it. Done
 * at startup, so that invoices approved elsewhere arrive before they are needed.
 */
let storeOpened = false;
async function openStore(): Promise<void> {
    if (storeOpened) return;
    await getAll(INVOICE_STORE, { _id: "none" });
    storeOpened = true;
}

let running: Promise<void> | null = null;
let again = false;

export function syncNow(): Promise<void> {
    const site = getSite();
    if (!site) return Promise.resolve();
    if (running) {
        again = true;
        return running;
    }
    running = (async () => {
        do {
            again = false;
            try {
                await openStore();
                const sent = await sendWaiting(site);
                await announce(site);
                await (await import("./sharedKnowledge")).sendKnowledge(site);
                await (await import("./workTotals")).sendWorkTotals(site, sent > 0);
            } catch (err: any) {
                console.warn(`[Locations] ${err.message}`);
            }
        } while (again);
    })().finally(() => {
        running = null;
    });
    return running;
}

let timer: NodeJS.Timeout | null = null;
/** Sends what is waiting now, then keeps retrying in the background. Called again when the settings change. */
export function startLocationSync(): void {
    if (timer) clearInterval(timer);
    timer = null; storeOpened = false;
    const site = getSite();
    if (!site) {
        console.log("[Locations] SITE_ID is not set: invoices are not shared with other locations");
        return;
    }
    console.log(`[Locations] This location: ${site.name} (${site.id})`);
    void syncNow();
    timer = setInterval(() => void syncNow(), SYNC_MS);
    timer.unref();
}

// ── Overview for the Locations page ─────────────────────────────────────────

export async function getLocations() {
    const site = getSite();
    if (!site) return null;
    const db = await getDb();
    const [node, docs, shared, pending] = await Promise.all([
        nodeStatus(),
        getAll(LOCATION_STORE),
        listSharedInvoices(),
        db ? db.select({ n: count() }).from(invoices).where(waiting) : [],
    ]);

    const names = new Map<string, { name: string; peerId: string }>();
    for (const s of shared) if (!names.has(s.siteId)) names.set(s.siteId, { name: s.siteName, peerId: "" });
    for (const d of docs.filter(isLocation)) names.set(d._id, d);
    const mine = names.get(site.id);
    names.set(site.id, { name: site.name, peerId: node.peerId });

    const locations = Array.from(names, ([id, l]) => {
        const own = shared.filter(s => s.siteId === id); // newest first
        return {
            id,
            name: l.name,
            self: id === site.id,
            connected: id === site.id || node.connected.has(l.peerId),
            invoices: own.length,
            lastApprovedAt: own[0]?.approvedAt ?? null,
        };
    }).sort((a, b) => Number(b.self) - Number(a.self) || a.name.localeCompare(b.name));

    return {
        site,
        locations,
        waiting: Number(pending[0]?.n ?? 0),
        sameIdInUse: !!mine?.peerId && mine.peerId !== node.peerId && node.connected.has(mine.peerId),
    };
}
