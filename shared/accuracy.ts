/**
 * accuracy.ts — from "how likely" to "how accurate". Pure calculations, no database.
 *
 *   calibrate()   corrects the starting value with what people found on checked invoices
 *   measure()     the accuracy that was really measured, with its margin
 *   errorLimit()  the highest error rate that the checks still allow
 *
 * The values of one invoice are not independent: a bad scan spoils several at once. So the
 * invoice is the unit that is counted, not the value.
 */
export type FieldKind = "id" | "name" | "money" | "line";
export interface CheckMark { e: string; ok: boolean }
export interface FieldReading { key: string; kind: FieldKind; value: string | number | null; p: number; checks: CheckMark[] }
export interface Reliability {
    fields: FieldReading[]; score: number; all: number; reader: string;
    source?: "uid" | "xml" | null; corrected?: { key: string; read: string | number }[]; differs?: boolean;
}

export const FIELD_NAMES: Record<string, string> = {
    invoice_number: "Invoice number", invoice_date: "Date", supplier_vat: "Supplier VAT number", supplier_name: "Supplier name",
    net_total: "Net total", vat_total: "VAT", grand_total: "Total",
};
export const KIND_NAMES: Record<FieldKind, string> = { id: "Number, date, VAT number", name: "Supplier name", money: "Amounts", line: "Lines" };
export const fieldName = (key: string) => FIELD_NAMES[key] ?? key.replace(/^line_/, "Line ");

/** What each check means, when it passed and when it did not. */
export const CHECK_NAMES: Record<string, [string, string]> = {
    xml: ["Written by the issuer's own program", ""],
    uid: ["Proven by the myDATA code (UID)", ""],
    sum: ["Net + VAT = total", "Net + VAT is not the total"],
    lines: ["The lines add up to the net total", "The lines do not add up to the net total"],
    product: ["Quantity × price = amount", "Quantity × price is not the amount"],
    party: ["Not the customer's number", "This is the customer's number"],
    digit: ["The check digit is right", "The check digit is wrong"],
    template: ["Read from the place you confirmed", ""],
    known: ["A supplier you confirmed before", ""],
    second: ["A second reader found it too", "A second reader did not find it"],
    again: ["The enlarged field reads the same", "The enlarged field reads differently"],
    printed: ["Printed on the page", "Not found on the page"],
    label: ["Beside its own label", ""],
};

// ── Groups ───────────────────────────────────────────────────────────────────
export const BUCKETS = ["proven", "strong", "good", "weak"] as const;
export type Bucket = (typeof BUCKETS)[number];
export const BUCKET_NAMES: Record<Bucket, string> = { proven: "Proven", strong: "Strong evidence", good: "Some evidence", weak: "Little evidence" };
export function bucketOf(f: Pick<FieldReading, "p" | "checks">): Bucket {
    if (f.checks.some(c => c.ok && (c.e === "uid" || c.e === "xml"))) return "proven";
    return f.p >= 0.98 ? "strong" : f.p >= 0.85 ? "good" : "weak";
}
export const groupOf = (f: Pick<FieldReading, "p" | "checks" | "kind">) => `${f.kind}|${bucketOf(f)}`;

export interface LineValue { quantity: number | null; price: number | null; amount: number | null }

/** One invoice that a person checked. `right`: the right value, when the person confirmed or typed it. `ok`: the value that was READ was right. */
export interface CheckedInvoice {
    invoiceId: number; sampled: boolean; reader: string;
    fields: { key: string; kind: FieldKind; group: string; p: number; ok: boolean; right?: string | number | LineValue }[];
    /** Lines on the page that were not read. */
    missing: number;
}
export interface GroupCount { invoices: number; right: number; start: number }

/** For each group: on how many invoices, and the share that was right on each, added up. */
export function countGroups(checked: CheckedInvoice[]): Map<string, GroupCount> {
    const out = new Map<string, GroupCount>();
    for (const c of checked) {
        const own = new Map<string, { n: number; ok: number; p: number }>();
        for (const f of c.fields) {
            const g = own.get(f.group) ?? { n: 0, ok: 0, p: 0 };
            g.n++; g.ok += f.ok ? 1 : 0; g.p += f.p;
            own.set(f.group, g);
        }
        for (const [k, g] of own) {
            const t = out.get(k) ?? { invoices: 0, right: 0, start: 0 };
            t.start = (t.start * t.invoices + g.p / g.n) / (t.invoices + 1);
            t.invoices++; t.right += g.ok / g.n;
            out.set(k, t);
        }
    }
    return out;
}

/** The starting value counts as much as this many checked invoices. */
export const PRIOR = 20;
export function calibrate(p: number, count?: Pick<GroupCount, "invoices" | "right">): number {
    return count?.invoices ? (PRIOR * p + count.right) / (PRIOR + count.invoices) : p;
}

export function summarise(ps: number[]): { score: number; all: number } {
    return { score: ps.length ? ps.reduce((a, b) => a + b, 0) / ps.length : 0, all: Math.max(0, 1 - ps.reduce((a, p) => a + 1 - p, 0)) };
}

// ── Statistics ───────────────────────────────────────────────────────────────
/** Wilson interval, 95%. */
export function wilson(right: number, n: number, z = 1.96): [number, number] {
    if (n <= 0) return [0, 1];
    const q = right / n, d = 1 + (z * z) / n, mid = q + (z * z) / (2 * n), w = z * Math.sqrt((q * (1 - q)) / n + (z * z) / (4 * n * n));
    return [Math.max(0, (mid - w) / d), Math.min(1, (mid + w) / d)];
}

/** Clopper-Pearson: with `errors` in `n`, the error rate is below this with confidence 1 − delta. */
export function errorLimit(errors: number, n: number, delta: number): number {
    const k = Math.ceil(errors - 1e-9);
    if (n <= 0 || k >= n) return 1;
    const tail = (q: number) => {               // P(at most k errors | rate q)
        let term = Math.pow(1 - q, n), sum = term;
        for (let i = 1; i <= k; i++) { term *= ((n - i + 1) / i) * (q / (1 - q)); sum += term; }
        return sum;
    };
    let lo = 0, hi = 1 - 1e-12;
    for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (tail(m) > delta) lo = m; else hi = m; }
    return hi;
}

/** How many times wider the margin gets because errors come together on the same invoice. */
export function designEffect(checked: CheckedInvoice[]): number {
    const n = checked.reduce((a, c) => a + c.fields.length, 0), wrong = checked.reduce((a, c) => a + c.fields.filter(f => !f.ok).length, 0);
    if (checked.length < 10 || !wrong || wrong === n) return 2;     // not enough to calculate it: a careful value
    const q = 1 - wrong / n;
    const spread = checked.reduce((a, c) => a + (c.fields.filter(f => f.ok).length - q * c.fields.length) ** 2, 0) * (checked.length / (checked.length - 1)) / (n * n);
    return Math.max(1, spread / ((q * (1 - q)) / n));
}

export const TARGET = 0.05;     // at most 5% wrong …
export const DELTA = 0.1;       // … with 90% confidence, for all groups together
export const SAMPLE = 10;       // random checks before the random ones alone are used

export function measure(all: CheckedInvoice[]) {
    const random = all.filter(c => c.sampled), checked = random.length >= SAMPLE ? random : all;
    const fields = checked.flatMap(c => c.fields), right = fields.filter(f => f.ok).length;
    const effect = designEffect(checked), n = fields.length / effect;
    const perfect = checked.filter(c => !c.missing && c.fields.every(f => f.ok)).length;
    const kinds = (Object.keys(KIND_NAMES) as FieldKind[]).map(kind => {
        const own = fields.filter(f => f.kind === kind);
        return { kind, values: own.length, right: own.filter(f => f.ok).length };
    });
    const line = kinds.find(k => k.kind === "line")!, missing = checked.reduce((a, c) => a + c.missing, 0);
    const precision = line.values ? line.right / line.values : null, recall = line.values + missing ? line.right / (line.right + (line.values - line.right) + missing) : null;
    const counts = countGroups(all), m = Math.max(1, counts.size);
    const groups = [...counts].map(([group, g]) => {
        const [kind, bucket] = group.split("|") as [FieldKind, Bucket], errors = g.invoices - g.right, limit = errorLimit(errors, g.invoices, DELTA / m);
        let need = 0;
        for (let extra = 1; limit > TARGET && extra <= 1000; extra++) if (errorLimit(errors, g.invoices + extra, DELTA / m) <= TARGET) { need = extra; break; }
        return { kind, bucket, invoices: g.invoices, start: g.start, measured: g.right / g.invoices, now: calibrate(g.start, g), limit, safe: limit <= TARGET, need };
    }).sort((a, b) => a.kind.localeCompare(b.kind) || BUCKETS.indexOf(a.bucket) - BUCKETS.indexOf(b.bucket));
    // Did 90% mean 90%? Said against found, in bands.
    const bands = [[0, 0.5], [0.5, 0.85], [0.85, 0.98], [0.98, 1.01]].map(([lo, hi]) => {
        const own = fields.filter(f => f.p >= lo && f.p < hi);
        return { from: lo, to: Math.min(1, hi), values: own.length, said: own.length ? own.reduce((a, f) => a + f.p, 0) / own.length : null, found: own.length ? own.filter(f => f.ok).length / own.length : null };
    });
    const readers = [...new Set(checked.map(c => c.reader))].map(reader => {
        const own = checked.filter(c => c.reader === reader), f = own.flatMap(c => c.fields);
        return { reader, invoices: own.length, accuracy: f.filter(x => x.ok).length / Math.max(1, f.length) };
    }).sort((a, b) => b.invoices - a.invoices);
    return {
        checked: checked.length, checkedAll: all.length, random: random.length, isRandom: random.length >= SAMPLE,
        values: fields.length, accuracy: fields.length ? right / fields.length : null, range: fields.length ? wilson(right / effect, n) : null, effect,
        perfect: checked.length ? perfect / checked.length : null, kinds,
        lines: { precision, recall, f1: precision !== null && recall !== null && precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : line.values || missing ? 0 : null, missing },
        groups, bands, readers,
        gap: fields.length ? bands.reduce((a, b) => a + (b.values ? (b.values / fields.length) * Math.abs(b.said! - b.found!) : 0), 0) : null,
    };
}
export type Measured = ReturnType<typeof measure>;
