/**
 * sharedKnowledge.ts — what one location taught, offered to the others
 *
 * Every location writes its own knowledge and templates as documents to a replicated
 * OptimusDB store, and OptimusDB copies them to the connected nodes, as it does with
 * approved invoices. Nothing from another location is used by itself: a person sees it
 * under "From other locations" and accepts it. Accepted entries become local ones and
 * keep the name of the location they came from. They are not sent on again.
 *
 * Not shared: the note for the model, the supplier's address, the field with the
 * customer's name, and which invoices a template was confirmed on.
 */
import { createHash } from "node:crypto";
import { z } from "zod";
import { KINDS, listKnowledge, remember, type Learned } from "./knowledgeDb";
import { COLUMN_LABELS, FIELD_KEYS, confirmTemplate, listTemplates, type LayoutField } from "./layoutTemplateDb";
import { LINE_KINDS } from "@shared/lineMeaning";
import { getAll, getSite, put, type Site } from "./sharedInvoices";

const STORE = "oi_reading_knowledge";

const short = z.string().max(300);
const fraction = z.number().min(0).max(1);
const base = z.object({
    _id: short, siteId: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,31}$/), siteName: z.string().min(1).max(100), deleted: z.boolean().optional(),
});
const entryDoc = base.extend({
    type: z.literal("entry"), kind: z.enum(KINDS), key: z.string().min(1).max(128), says: short,
    value: z.record(z.string(), z.unknown()).refine(v => JSON.stringify(v).length < 1000),
    suppliers: z.array(z.object({ vat: z.string().max(16), name: short })).max(200),
});
const templateDoc = base.extend({
    type: z.literal("template"), vat: z.string().min(8).max(16), name: z.string().min(1).max(256),
    active: z.boolean(), confirmations: z.number().int().min(0),
    layout: z.object({
        segments: z.array(z.object({ label: z.enum(COLUMN_LABELS), x0: fraction, x1: fraction })).min(1).max(20),
        top: fraction,
        headings: z.record(z.string(), short),
        lines: z.enum(LINE_KINDS),
        anySupplier: z.boolean(),
        fields: z.array(z.object({
            key: z.enum(FIELD_KEYS), x0: fraction, y0: fraction, x1: fraction, y1: fraction, end: z.boolean(), floats: z.boolean().optional(),
            label: z.object({ text: short, side: z.enum(["left", "above"]), x0: fraction, x1: fraction, y: fraction }).optional(),
        })).max(FIELD_KEYS.length),
    }),
});
const anyDoc = z.discriminatedUnion("type", [entryDoc, templateDoc]);
type Doc = z.infer<typeof anyDoc>;

const hash = (x: unknown) => createHash("sha256").update(JSON.stringify(x)).digest("hex").slice(0, 24);

/** Everything this location taught itself. */
async function ownDocs(site: Site): Promise<Doc[]> {
    const own = { siteId: site.id, siteName: site.name };
    const entries = (await listKnowledge()).filter(k => k.active && (k.source === "person" || k.source === "model"));
    const templates = (await listTemplates()).filter(t => t.status !== "paused" && !t.from);
    return [
        ...entries.map(k => ({
            _id: `${site.id}:e:${hash([k.kind, k.key.toLowerCase(), k.value])}`, ...own, type: "entry" as const,
            kind: k.kind, key: k.key, value: k.value, says: k.says.slice(0, 300), suppliers: k.suppliers,
        })),
        ...templates.map(t => ({
            _id: `${site.id}:t:${t.supplierVat}`, ...own, type: "template" as const,
            vat: t.supplierVat, name: t.supplierName || t.supplierVat, active: t.status === "active", confirmations: t.confirmations,
            layout: {
                segments: t.segments, top: t.top, headings: t.headings, lines: t.lines, anySupplier: t.anySupplier,
                fields: t.fields.filter((f: LayoutField) => f.key !== "customer_name")
                    .map(({ key, x0, y0, x1, y1, end, floats, label }) => ({ key, x0, y0, x1, y1, end, floats, label })),
            },
        })),
    ];
}

let sent = "";

/** Writes what changed. Called by the same loop that shares approved invoices. */
export async function sendKnowledge(site: Site): Promise<void> {
    const docs = await ownDocs(site), state = hash([site, docs]);
    if (state === sent) return;
    const there = new Map((await getAll(STORE, { siteId: site.id })).filter(d => d?.siteId === site.id).map(d => [String(d._id), d]));
    const plain = (d: any) => JSON.stringify(anyDoc.safeParse(d).data ?? null);
    let changed = 0;
    for (const d of docs) if (plain(there.get(d._id)) !== plain(d)) { await put(STORE, d); changed++; }
    const keep = new Set(docs.map(d => d._id));
    // Other nodes have a copy, so a deleted entry is marked and not just left out.
    for (const [id, d] of there) if (!keep.has(id) && !d.deleted) { await put(STORE, { ...d, deleted: true }); changed++; }
    sent = state;
    if (changed) console.log(`[Knowledge] Shared ${changed} change(s)`);
}

export interface Offer {
    id: string;
    type: "entry" | "template";
    siteName: string;
    says: string;
    vat: string | null;
    name: string | null;
    confirmations: number;
}

/** From other computers: anything that does not look right is skipped. */
async function received(): Promise<Doc[]> {
    const site = getSite();
    if (!site) return [];
    return (await getAll(STORE)).map(d => anyDoc.safeParse(d)).flatMap(p => (p.success ? [p.data] : []))
        .filter(d => !d.deleted && d.siteId !== site.id && d._id.startsWith(`${d.siteId}:`));
}

/** What other locations taught and this one does not have. */
export async function listOffers(): Promise<Offer[]> {
    const docs = await received();
    if (!docs.length) return [];
    const have = new Set((await listKnowledge()).map(k => hash([k.kind, k.key.toLowerCase(), k.value])));
    const vats = new Set((await listTemplates()).map(t => t.supplierVat));
    const out = new Map<string, Offer>();
    for (const d of docs) {
        const at = d.type === "entry" ? hash([d.kind, d.key.toLowerCase(), d.value]) : `t:${d.vat}`;
        if (d.type === "entry" ? have.has(at) : vats.has(d.vat)) continue;
        const old = out.get(at);
        // Taught at two locations: one offer. For templates the one with more invoices behind it.
        if (old && (d.type === "entry" || old.confirmations >= d.confirmations)) {
            if (!old.siteName.split(", ").includes(d.siteName)) old.siteName += `, ${d.siteName}`;
            continue;
        }
        out.set(at, d.type === "entry"
            ? { id: d._id, type: "entry", siteName: d.siteName, says: d.says, vat: d.suppliers[0]?.vat ?? null, name: d.suppliers[0]?.name ?? null, confirmations: d.suppliers.length }
            : { id: d._id, type: "template", siteName: d.siteName, says: `Template for ${d.name}`, vat: d.vat, name: d.name, confirmations: d.confirmations });
    }
    return [...out.values()].sort((a, b) => (a.type === b.type ? a.says.localeCompare(b.says) : a.type === "template" ? -1 : 1));
}

/** Makes offers local. Returns how many were taken. */
export async function acceptOffers(ids: string[]): Promise<number> {
    let taken = 0;
    for (const d of (await received()).filter(x => ids.includes(x._id))) {
        if (d.type === "entry") {
            const entry: Learned = { kind: d.kind, key: d.key, value: d.value, says: d.says };
            if (!d.suppliers.length) await remember(entry, null, d.siteName);
            for (const s of d.suppliers) await remember(entry, s, d.siteName);
        } else {
            if ((await listTemplates()).some(t => t.supplierVat === d.vat)) continue;       // never over an own one
            await confirmTemplate({
                supplierVat: d.vat, supplierName: d.name, invoiceIds: [],
                // Ready at the other location: used here from the next invoice. Its numbers still have to agree.
                layout: { ...d.layout, fields: d.layout.fields as LayoutField[], note: "", early: d.active, issuer: null, from: d.siteName },
            });
        }
        taken++;
    }
    return taken;
}
