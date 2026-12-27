/**
 * bench.ts — the Test bench: the engines, and what their readings are worth. Pure calculations.
 *
 *   score()      compares one reading with the values that a person confirmed
 *   nextJob()    what to read next, so that a run can stop and go on at any point
 *   summarise()  time, accuracy and lines for each engine, with the margins
 *   compare()    is the better one really better, or was it luck?
 */
import { designEffect, wilson, type CheckedInvoice, type FieldKind, type LineValue } from "./accuracy";

export interface BenchEngine { id: string; name: string; note: string; mode: "app" | "layout" | "text" | "raw"; setting?: string; light?: boolean }
/** `setting`: the value of Configuration › Extraction engine. `light`: also in the desktop app. */
export const BENCH_ENGINES: BenchEngine[] = [
    { id: "app", name: "The app as it is", note: "Templates, knowledge, proofs, and a model only when needed", mode: "app", setting: "auto", light: true },
    { id: "layout", name: "Page layout, no model", note: "Clear PDFs and scans whose numbers prove the result", mode: "layout", light: true },
    { id: "text", name: "PDF text + Qwen2.5-3B", note: "Digital PDFs only", mode: "text", light: true },
    { id: "mineru", name: "MinerU + Qwen2.5-3B", note: "Reader and text model", mode: "raw", setting: "mineru" },
    { id: "surya", name: "Surya + Qwen2.5-3B", note: "OCR of the picture and text model", mode: "raw", setting: "surya" },
    { id: "paddle_ocr", name: "PaddleOCR", note: "With its own second step, or the text model", mode: "raw", setting: "paddle_ocr" },
    { id: "qwen35_local", name: "Qwen3.5-4B", note: "Sees the page", mode: "raw", setting: "qwen35_local", light: true },
    { id: "gemma_vl_local", name: "Gemma 3 4B", note: "Sees the page", mode: "raw", setting: "gemma_vl_local" },
    { id: "qwen3vl_local", name: "Qwen3-VL-8B", note: "Sees the page", mode: "raw", setting: "qwen3vl_local" },
    { id: "qwen_vl_local", name: "Qwen2.5-VL-3B", note: "Sees the page. The slowest", mode: "raw", setting: "qwen_vl_local" },
];
export const engineOf = (id: string) => BENCH_ENGINES.find(e => e.id === id);

export type Line = LineValue;
/** What a person confirmed. `lines` null: some line was wrong or missing, so lines cannot be compared. */
export interface Truth { label: string; values: Record<string, string | number>; lines: Line[] | null }
export interface Answer { values: Record<string, string | number | null>; lines: Line[] }
export interface Reading { invoiceId: number; engine: string; round: number; seconds: number; available: boolean; answer: Answer | null; problem: string | null; memoryMb: number | null }

// ── Is it the same value? ─────────────────────────────────────────────────────
const LATIN: Record<string, string> = { Α: "A", Β: "B", Ε: "E", Ζ: "Z", Η: "H", Ι: "I", Κ: "K", Μ: "M", Ν: "N", Ο: "O", Ρ: "P", Τ: "T", Υ: "Y", Χ: "X" };
const plain = (v: unknown) => String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[Α-Ω]/g, c => LATIN[c] ?? c);
/** "Α-0062" → A, 62 */
const parts = (v: unknown) => (plain(v).match(/\d+|\p{L}+/gu) ?? []).map(t => (/^\d+$/.test(t) ? t.replace(/^0+(?=\d)/, "") : t));

export function likeness(a: string, b: string): number {
    const x = plain(a).replace(/[^\p{L}\p{N}]/gu, ""), y = plain(b).replace(/[^\p{L}\p{N}]/gu, "");
    if (!x || !y) return 0;
    let row = Array.from({ length: y.length + 1 }, (_, i) => i);
    for (let i = 1; i <= x.length; i++) {
        const next = [i];
        for (let j = 1; j <= y.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
        row = next;
    }
    return 1 - row[y.length] / Math.max(x.length, y.length);
}

export function same(key: string, truth: string | number, got: string | number | null | undefined): boolean {
    if (got === null || got === undefined || got === "") return false;
    if (key.endsWith("_total")) return Math.abs(Number(truth) - Number(got)) < 0.006;
    if (key === "invoice_date") return String(truth).slice(0, 10) === String(got).slice(0, 10);
    if (key === "supplier_vat") { const v = (t: unknown) => plain(t).replace(/[^A-Z0-9]/g, "").replace(/^(EL|GR)(?=\d{9}$)/, ""); return v(truth) === v(got); }
    if (key === "supplier_name") return likeness(String(truth), String(got)) >= 0.8;     // "Α.Ε." or "ΑΕ" is not a mistake
    // "Α 62" and "62": the series is often in a box of its own. 162 is another number.
    const a = parts(truth), b = parts(got), [short, long] = a.length <= b.length ? [a, b] : [b, a];
    return short.some(t => /\d/.test(t)) && short.every((t, i) => t === long[long.length - short.length + i]);
}

const close = (a: number | null, b: number | null, by: number) => a === null || b !== null && Math.abs(a - b) <= by;
const sameLine = (t: Line, g: Line) => close(t.amount, g.amount, 0.011) && close(t.quantity, g.quantity, 0.0011) && close(t.price, g.price, Math.max(0.0051, 0.0005 * Math.abs(t.price ?? 0)));

const KIND: Record<string, FieldKind> = { invoice_number: "id", invoice_date: "id", supplier_vat: "id", supplier_name: "name", net_total: "money", vat_total: "money", grand_total: "money" };

/** `missing`: lines of the invoice that were not read. Lines that do not exist count as wrong. */
export function score(truth: Truth, answer: Answer | null): Pick<CheckedInvoice, "fields" | "missing"> {
    const fields: CheckedInvoice["fields"] = Object.entries(truth.values).filter(([k]) => KIND[k]).map(([key, v]) => ({ key, kind: KIND[key], group: "", p: 1, ok: same(key, v, answer?.values[key]) }));
    let missing = 0;
    if (truth.lines) {
        const open = [...truth.lines];
        (answer?.lines ?? []).forEach((g, i) => {
            const at = open.findIndex(t => sameLine(t, g));
            if (at >= 0) open.splice(at, 1);
            fields.push({ key: `line_${i + 1}`, kind: "line", group: "", p: 1, ok: at >= 0 });
        });
        missing = open.length;
    }
    return { fields, missing };
}

/** A line that was read wrongly is one mistake, not a wrong and a missing one. */
export function size(c: Pick<CheckedInvoice, "fields" | "missing">): number {
    const lines = c.fields.filter(f => f.kind === "line"), good = lines.filter(f => f.ok).length;
    return c.fields.length - lines.length + Math.max(lines.length, good + c.missing);
}

// ── The order of work ─────────────────────────────────────────────────────────
export interface Job { engine: string; invoiceId: number; round: number }
export const GIVE_UP = 3;       // readings in a row without the engine: it is not running

export function skipped(engine: string, readings: Reading[]): boolean {
    const own = readings.filter(r => r.engine === engine);
    return own[0]?.available === false && own[0].round === 0 || own.length >= GIVE_UP && own.slice(-GIVE_UP).every(r => !r.available);
}

/**
 * Engine after engine, so that a model stays loaded. The first reading of each one is not
 * counted: it can include loading. The same invoice never comes twice in a row, or the
 * model would find its own answer half finished in the cache.
 */
export function jobs(engines: string[], invoiceIds: number[], rounds: number): Job[] {
    return engines.flatMap(engine => [
        { engine, invoiceId: invoiceIds[invoiceIds.length - 1], round: 0 },
        ...Array.from({ length: rounds }, (_, r) => invoiceIds.map(invoiceId => ({ engine, invoiceId, round: r + 1 }))).flat(),
    ]);
}

export function nextJob(engines: string[], invoiceIds: number[], rounds: number, readings: Reading[]): Job | null {
    const done = new Set(readings.map(r => `${r.engine}|${r.invoiceId}|${r.round}`));
    return jobs(engines, invoiceIds, rounds).find(j => !done.has(`${j.engine}|${j.invoiceId}|${j.round}`) && !skipped(j.engine, readings)) ?? null;
}

// ── Results ───────────────────────────────────────────────────────────────────
export function quantile(values: number[], q: number): number | null {
    if (!values.length) return null;
    const s = [...values].sort((a, b) => a - b), at = q * (s.length - 1), lo = Math.floor(at);
    return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (at - lo);
}

export type EngineState = "waiting" | "running" | "done" | "missing";
export interface EngineResult {
    engine: string; state: EngineState; done: number; of: number; problem: string | null;
    invoices: number; answered: number;
    /** Median, and the range that holds 80% of the readings. */
    seconds: number | null; from: number | null; to: number | null;
    values: number; right: number; accuracy: number | null; range: [number, number] | null;
    /** Accuracy on the invoices that the engine did answer. */
    whenAnswered: number | null; lineF1: number | null; perfect: number | null; steady: number | null; memoryMb: number | null;
}

/** Which invoice had how many values right, in round 1. */
function scored(engine: string, truth: Record<string, Truth>, readings: Reading[]) {
    return readings.filter(r => r.engine === engine && r.round === 1 && r.available && truth[r.invoiceId]).map(r => ({ invoiceId: r.invoiceId, sampled: true, reader: engine, ...score(truth[r.invoiceId], r.answer) }));
}

export function summarise(engine: string, truth: Record<string, Truth>, rounds: number, readings: Reading[], live: boolean): EngineResult {
    const own = readings.filter(r => r.engine === engine), counted = own.filter(r => r.round > 0 && r.available), first = own.filter(r => r.round === 1 && r.available);
    const of = Object.keys(truth).length * rounds, done = own.filter(r => r.round > 0).length, gone = skipped(engine, own);
    const checked = scored(engine, truth, readings), fields = checked.flatMap(c => c.fields), right = fields.filter(f => f.ok).length;
    const missing = checked.reduce((a, c) => a + c.missing, 0), values = checked.reduce((a, c) => a + size(c), 0), effect = designEffect(checked);
    const lines = fields.filter(f => f.kind === "line"), good = lines.filter(f => f.ok).length, times = counted.map(r => r.seconds);
    const answered = new Set(first.filter(r => r.answer).map(r => r.invoiceId)), of2 = checked.filter(c => answered.has(c.invoiceId));
    const got = of2.reduce((a, c) => a + c.fields.filter(f => f.ok).length, 0), asked = of2.reduce((a, c) => a + size(c), 0);
    const again = new Map<number, Set<string>>();
    for (const r of counted) again.set(r.invoiceId, (again.get(r.invoiceId) ?? new Set()).add(JSON.stringify(r.answer)));
    const memory = own.map(r => r.memoryMb ?? 0);
    return {
        engine, state: gone ? "missing" : done >= of ? "done" : own.length || live ? "running" : "waiting", done, of, problem: gone ? own.find(r => r.problem)?.problem ?? null : null,
        invoices: checked.length, answered: first.filter(r => r.answer).length,
        seconds: quantile(times, 0.5), from: quantile(times, 0.1), to: quantile(times, 0.9),
        values, right, accuracy: values ? right / values : null, range: values ? wilson(right / effect, values / effect) : null,
        whenAnswered: asked ? got / asked : null, lineF1: lines.length + missing ? (2 * good) / (lines.length + good + missing) : null,
        perfect: checked.length ? checked.filter(c => !c.missing && c.fields.every(f => f.ok)).length / checked.length : null,
        steady: rounds > 1 && again.size && done >= of ? [...again.values()].filter(s => s.size === 1).length / again.size : null,
        memoryMb: memory.length && Math.max(...memory) > 0 ? Math.max(...memory) : null,
    };
}

/** Sign test, both sides: how often luck alone gives a difference like this. */
export function luck(better: number, worse: number): number {
    const n = better + worse, k = Math.min(better, worse);
    if (!n) return 1;
    let term = Math.pow(0.5, n), sum = term;
    for (let i = 1; i <= k; i++) { term *= (n - i + 1) / i; sum += term; }
    return Math.min(1, 2 * sum);
}

/** Invoice by invoice, because values of one invoice belong together. */
export function compare(a: string, b: string, truth: Record<string, Truth>, readings: Reading[]) {
    const share = (e: string) => new Map(scored(e, truth, readings).map(c => [c.invoiceId, c.fields.filter(f => f.ok).length / Math.max(1, size(c))]));
    const x = share(a), y = share(b);
    let better = 0, worse = 0, equal = 0;
    for (const [id, v] of x) if (y.has(id)) v > y.get(id)! ? better++ : v < y.get(id)! ? worse++ : equal++;
    const p = luck(better, worse);
    return { better, worse, equal, luck: p, sure: p < 0.05 };
}

// ── For the paper ─────────────────────────────────────────────────────────────
export interface Machine { cpu: string; cores: number; memoryGb: number; system: string }
const pc = (p: number | null, d = 1) => (p === null ? "–" : (100 * p).toFixed(d));
const sec = (s: number | null) => (s === null ? "–" : s < 10 ? s.toFixed(1) : String(Math.round(s)));

export function toCsv(rows: EngineResult[], machine: Machine | null): string {
    const cell = (v: unknown) => { const t = String(v ?? ""); return /[",\n]/.test(t) || /^[=+@-]./.test(t) && Number.isNaN(Number(t)) ? `"${/^[=+@-]/.test(t) ? "'" : ""}${t.replace(/"/g, '""')}"` : t; };
    const head = ["engine", "invoices", "answered", "seconds_median", "seconds_p10", "seconds_p90", "values", "right", "accuracy", "accuracy_low", "accuracy_high", "lines_f1", "invoices_without_mistake", "same_answer_each_round", "memory_whole_pc_mb", "cpu", "cores", "memory_gb"];
    const f = (n: number | null, d = 4) => (n === null ? "" : n.toFixed(d));
    return [head, ...rows.map(r => [engineOf(r.engine)?.name, r.invoices, r.answered, f(r.seconds, 2), f(r.from, 2), f(r.to, 2), r.values, r.right, f(r.accuracy), f(r.range?.[0] ?? null), f(r.range?.[1] ?? null), f(r.lineF1), f(r.perfect), f(r.steady), r.memoryMb, machine?.cpu, machine?.cores, machine?.memoryGb])]
        .map(r => r.map(cell).join(",")).join("\r\n");
}

export function toLatex(rows: EngineResult[], machine: Machine | null, rounds: number, day: string): string {
    const tex = (t: string) => t.replace(/[\\{}]/g, "").replace(/[&%$#_]/g, c => `\\${c}`), done = rows.filter(r => r.invoices), n = Math.max(0, ...done.map(r => r.invoices));
    const pcName = machine ? `${tex(machine.cpu)}, ${machine.cores} threads, ${machine.memoryGb}~GB` : "";
    return [
        "% Requires \\usepackage{booktabs}", "\\begin{table}[t]", "\\centering",
        `\\caption{Engines measured on ${n} supplier invoices that a person had checked, ${rounds} ${rounds === 1 ? "reading" : "readings"} each (${pcName}, ${day}). Time: median, with the 10th to 90th percentile. Values: share read correctly, with the 95\\% Wilson interval corrected for clustering by invoice. Lines: F1.}`,
        "\\label{tab:engines}", "\\begin{tabular}{lrrrrr}", "\\toprule",
        "Engine & Invoices & Answered & Time (s) & Values (\\%) & Lines F1 (\\%) \\\\", "\\midrule",
        ...done.map(r => `${tex(engineOf(r.engine)?.name ?? r.engine)} & ${r.invoices} & ${r.answered} & ${sec(r.seconds)} (${sec(r.from)}--${sec(r.to)}) & ${pc(r.accuracy)} [${pc(r.range?.[0] ?? null)}, ${pc(r.range?.[1] ?? null)}] & ${pc(r.lineF1)} \\\\`),
        "\\bottomrule", "\\end{tabular}", "\\end{table}", "",
    ].join("\n");
}
