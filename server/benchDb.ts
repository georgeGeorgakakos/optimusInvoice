/**
 * benchDb.ts — the Test bench: the same checked invoices, read by every engine
 *
 * A run is a list of readings. After each one the result is saved, so a run goes on where it
 * was after a restart, a pause or a power cut. Real invoices always go first: a reading only
 * starts when the queue is empty.
 */
import os from "node:os";
import path from "node:path";
import { TRPCError } from "@trpc/server";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import FormData from "form-data";
import { accuracyChecks, benchReadings, benchRuns, invoices, type BenchReading, type BenchRun } from "../drizzle/schema";
import { BENCH_ENGINES, compare, engineOf, nextJob, score, summarise, type Answer, type Job, type Machine, type Reading, type Truth } from "@shared/bench";
import type { LineValue } from "@shared/accuracy";
import { current, lineValue, readingOf } from "./accuracyDb";
import { getDb } from "./db";
import { isDesktop } from "./desktop/addons";
import { getInvoiceById, getLineItemsByInvoiceId, getUserConfiguration, upsertConfiguration } from "./invoiceDb";

export const FEWEST = 2, MOST = 200, ROUNDS = 5;
const refuse = (message: string): never => { throw new TRPCError({ code: "BAD_REQUEST", message }); };
async function database() {
    const db = await getDb();
    if (!db) throw new Error("Database not available");
    return db;
}
const parse = <T>(t: string | null | undefined, other: T): T => { try { return t ? JSON.parse(t) : other; } catch { return other; } };

/** The checked invoices of a user, with what the person confirmed. The newest check first. */
export async function truths(userId: number): Promise<Map<number, Truth>> {
    const db = await database(), out = new Map<number, Truth>();
    const checks = await db.select().from(accuracyChecks).where(eq(accuracyChecks.userId, userId)).orderBy(desc(accuracyChecks.id));
    for (const c of checks) {
        const row = await getInvoiceById(c.invoiceId);
        if (!row || row.userId !== userId || !row.pdfFileKey) continue;
        const { data, reading } = readingOf(row), items = await getLineItemsByInvoiceId(row.id);
        const fields = parse<{ key: string; kind: string; ok: boolean; right?: string | number | LineValue }[]>(c.fieldsJson, []);
        const old = !fields.some(f => f.right !== undefined);       // checked before the right values were kept
        const values: Truth["values"] = {}, lines: (LineValue | undefined)[] = [];
        for (const f of fields) {
            let right = f.right;
            if (old) {
                const read = reading?.fields.find(r => r.key === f.key)?.value ?? null, now = current(data, f.key);
                right = f.kind === "line" ? (f.ok ? lineValue(items[Number(f.key.slice(5)) - 1]) : undefined) : (f.ok ? read : now !== read ? now : null) ?? undefined;
            }
            if (f.kind === "line") lines.push(typeof right === "object" ? right : undefined);
            else if (typeof right === "string" || typeof right === "number") values[f.key] = right;
        }
        if (!Object.keys(values).length) continue;
        out.set(row.id, {
            label: [data.supplierName, row.invoiceNumber ?? data.invoiceNumber].filter(Boolean).join(", ") || `Invoice ${row.id}`,
            values, lines: c.missingLines === 0 && lines.length && lines.every(Boolean) ? (lines as LineValue[]) : null,
        });
    }
    return out;
}

export function machine(): Machine {
    const cpus = os.cpus();
    return { cpu: (cpus[0]?.model || "Unknown processor").replace(/\s+/g, " ").trim(), cores: cpus.length, memoryGb: Math.round(os.totalmem() / 2 ** 30), system: `${os.type()} ${os.release()}` };
}

export const engines = () => BENCH_ENGINES.filter(e => !isDesktop() || e.light);

// ── Runs ──────────────────────────────────────────────────────────────────────
async function mine(id: number, userId: number): Promise<BenchRun> {
    const [run] = await (await database()).select().from(benchRuns).where(and(eq(benchRuns.id, id), eq(benchRuns.userId, userId)));
    if (!run) throw new TRPCError({ code: "NOT_FOUND", message: "Test not found" });
    return run;
}

const toReading = (r: BenchReading): Reading => ({
    invoiceId: r.invoiceId, engine: r.engine, round: r.round, seconds: Number(r.seconds), available: r.available === 1, answer: parse<Answer | null>(r.answerJson, null), problem: r.problem, memoryMb: r.memoryMb,
});
async function readingsOf(runId: number): Promise<Reading[]> {
    return (await (await database()).select().from(benchReadings).where(eq(benchReadings.runId, runId)).orderBy(asc(benchReadings.id))).map(toReading);
}

export interface NewRun { engines: string[]; invoiceIds?: number[]; rounds: number; startsAt?: Date }
export async function createRun(input: NewRun, userId: number): Promise<number> {
    const chosen = engines().filter(e => input.engines.includes(e.id)).map(e => e.id);
    if (!chosen.length) refuse("Choose at least one engine.");
    const db = await database();
    if ((await db.select({ id: benchRuns.id }).from(benchRuns).where(and(eq(benchRuns.userId, userId), inArray(benchRuns.state, ["waiting", "running", "paused"])))).length) refuse("A test is not finished yet. Stop it first.");
    const all = await truths(userId), wanted = input.invoiceIds?.length ? new Set(input.invoiceIds) : null;
    const picked = [...all].filter(([id]) => !wanted || wanted.has(id)).slice(0, MOST);
    if (picked.length < FEWEST) refuse(`At least ${FEWEST} checked invoices are needed. Open Accuracy and check some first.`);
    const at = await db.insert(benchRuns).values({
        userId, state: "waiting", enginesJson: JSON.stringify(chosen), truthJson: JSON.stringify(Object.fromEntries(picked)), rounds: Math.max(1, Math.min(ROUNDS, input.rounds)),
        startsAt: input.startsAt ?? new Date(), machineJson: JSON.stringify(machine()),
    });
    wake();
    return Number((at as any)[0]?.insertId ?? (at as any).insertId);
}

export async function setState(id: number, userId: number, to: "paused" | "running" | "stopped"): Promise<void> {
    const run = await mine(id, userId);
    if (run.state === "done" || run.state === "stopped") refuse("This test is finished.");
    await (await database()).update(benchRuns).set(to === "stopped" ? { state: to, finishedAt: new Date() } : { state: to, ...(to === "running" ? { startsAt: new Date() } : {}) }).where(eq(benchRuns.id, id));
    if (to === "running") wake();
    else if (busy?.runId === id) busy.stop.abort();
}

export async function removeRun(id: number, userId: number): Promise<void> {
    const run = await mine(id, userId);
    if (["waiting", "running", "paused"].includes(run.state)) refuse("Stop the test first.");
    const db = await database();
    await db.delete(benchReadings).where(eq(benchReadings.runId, id));
    await db.delete(benchRuns).where(eq(benchRuns.id, id));
}

export async function viewRun(id: number, userId: number) {
    const run = await mine(id, userId), truth = parse<Record<string, Truth>>(run.truthJson, {}), chosen = parse<string[]>(run.enginesJson, []), readings = await readingsOf(id);
    const now = busy?.runId === id ? busy : null;
    const rows = chosen.map(e => summarise(e, truth, run.rounds, readings, now?.job.engine === e));
    const ranked = rows.filter(r => r.state === "done" && r.accuracy !== null).sort((a, b) => b.accuracy! - a.accuracy! || (a.seconds ?? 0) - (b.seconds ?? 0));
    return {
        id: run.id, state: run.state, rounds: run.rounds, startsAt: run.startsAt, createdAt: run.createdAt, finishedAt: run.finishedAt, machine: parse<Machine | null>(run.machineJson, null),
        invoices: Object.entries(truth).map(([i, t]) => ({ id: Number(i), label: t.label })), withLines: Object.values(truth).filter(t => t.lines).length, rows,
        now: now ? { engine: now.job.engine, label: truth[now.job.invoiceId]?.label ?? "", round: now.job.round, since: now.since } : null,
        waitsForQueue: run.state === "running" && !now && (await queueBusy()),
        best: ranked.length > 1 ? { engine: ranked[0].engine, other: ranked[1].engine, ...compare(ranked[0].engine, ranked[1].engine, truth, readings) } : null,
    };
}
export type RunView = Awaited<ReturnType<typeof viewRun>>;

export async function overview(userId: number) {
    const runs = await (await database()).select().from(benchRuns).where(eq(benchRuns.userId, userId)).orderBy(desc(benchRuns.id));
    return {
        engines: engines(), machine: machine(), truths: [...(await truths(userId))].map(([id, t]) => ({ id, label: t.label, lines: t.lines?.length ?? null })),
        runs: runs.map(r => ({ id: r.id, state: r.state, createdAt: r.createdAt, invoices: Object.keys(parse<object>(r.truthJson, {})).length, engines: parse<string[]>(r.enginesJson, []).length })),
    };
}

/** What each engine answered for one invoice, beside the truth. */
export async function viewInvoice(runId: number, invoiceId: number, userId: number) {
    const run = await mine(runId, userId), truth = parse<Record<string, Truth>>(run.truthJson, {})[invoiceId];
    if (!truth) throw new TRPCError({ code: "NOT_FOUND", message: "Invoice not found" });
    return { truth, readings: (await readingsOf(runId)).filter(r => r.invoiceId === invoiceId && r.round === 1).map(r => {
        const s = score(truth, r.answer);
        return { engine: r.engine, seconds: r.seconds, available: r.available, problem: r.problem, answer: r.answer, wrong: s.fields.filter(f => !f.ok).map(f => f.key), missing: s.missing };
    }) };
}

/** The engine that new invoices are read with. */
export async function useEngine(engine: string, userId: number): Promise<void> {
    const setting = engineOf(engine)?.setting ?? refuse("This engine cannot be the default.");
    const config = await getUserConfiguration(userId), settings = parse<Record<string, unknown>>(config?.settingsJson, {});
    await upsertConfiguration({ userId, settingsJson: JSON.stringify({ ...settings, vlmEngine: setting }) } as Parameters<typeof upsertConfiguration>[0]);
}

// ── The runner ────────────────────────────────────────────────────────────────
let busy: { runId: number; job: Job; since: Date; stop: AbortController } | null = null;
let timer: NodeJS.Timeout | null = null, stopped = true, working = false;
const EVERY = Math.max(200, Number(process.env.BENCH_IDLE_MS) || 5000);

export async function queueBusy(): Promise<boolean> {
    return (await (await database()).select({ id: invoices.id }).from(invoices).where(inArray(invoices.status, ["queued", "processing"])).limit(1)).length > 0;
}

/** The highest memory use of the whole PC while something runs. */
function watchMemory() {
    const used = () => Math.round((os.totalmem() - os.freemem()) / 2 ** 20);
    let top = used();
    const t = setInterval(() => { top = Math.max(top, used()); }, 500);
    return () => { clearInterval(t); return Math.max(top, used()); };
}

async function read(job: Job, signal: AbortSignal): Promise<Omit<Reading, "invoiceId" | "engine" | "round">> {
    const engine = engineOf(job.engine)!, row = await getInvoiceById(job.invoiceId), none = { seconds: 0, available: true, answer: null, memoryMb: null };
    if (!row?.pdfFileKey) return { ...none, problem: "The invoice was deleted" };
    const { storageGetBuffer } = await import("./storage"), { postForm } = await import("./python-integration");
    const form = new FormData();
    form.append("file", Buffer.from(await storageGetBuffer(row.pdfFileKey)), { filename: path.basename(row.pdfFileKey), contentType: "application/pdf" });
    form.append("bench", engine.mode);
    form.append("engine", engine.mode === "raw" ? engine.id : "auto");
    if (engine.mode === "app") {
        const { getActiveTemplatesPayload } = await import("./layoutTemplateDb"), { knowledgePayload } = await import("./knowledgeDb");
        const templates = await getActiveTemplatesPayload(job.invoiceId), known = await knowledgePayload();
        if (templates) form.append("layout_templates", templates);
        if (known.length) form.append("knowledge", JSON.stringify(known));
    }
    const memory = watchMemory();
    try {
        const got = JSON.parse(await postForm(form, Number(process.env.VLM_TIMEOUT) || 2400000, signal)).bench;
        if (!got) return { ...none, available: false, problem: "The extraction service is an older version. Rebuild the vlm container.", memoryMb: memory() };
        return { seconds: got.seconds, available: got.available, answer: got.answered && got.available ? { values: got.values, lines: got.lines } : null, problem: got.problem ? String(got.problem).slice(0, 500) : null, memoryMb: memory() };
    } catch (e: any) {
        if (signal.aborted) throw e;
        const late = /timed out/.test(e?.message ?? "");       // too slow is a result of the engine, an unreachable service is not
        return { ...none, available: late, problem: late ? "No answer within the time limit" : `The extraction service is not reachable (${e?.message ?? e})`.slice(0, 500), memoryMb: memory() };
    } finally { memory(); }
}

/** One reading. False when there is nothing to do now. */
export async function step(): Promise<boolean> {
    const db = await database();
    const [run] = (await db.select().from(benchRuns).where(inArray(benchRuns.state, ["waiting", "running"])).orderBy(asc(benchRuns.id))).filter(r => new Date(r.startsAt).getTime() <= Date.now());
    if (!run) return false;
    if (run.state === "waiting") await db.update(benchRuns).set({ state: "running" }).where(and(eq(benchRuns.id, run.id), eq(benchRuns.state, "waiting")));
    if (await queueBusy()) return false;
    const truth = parse<Record<string, Truth>>(run.truthJson, {}), job = nextJob(parse<string[]>(run.enginesJson, []), Object.keys(truth).map(Number), run.rounds, await readingsOf(run.id));
    if (!job) {
        await db.update(benchRuns).set({ state: "done", finishedAt: new Date() }).where(and(eq(benchRuns.id, run.id), eq(benchRuns.state, "running")));
        const { createNotification } = await import("./invoiceDb");
        await createNotification(run.userId, "processing_complete", "The test is finished", "Open Test bench to see time and accuracy of each engine.").catch(() => {});
        return true;
    }
    const mineNow = { runId: run.id, job, since: new Date(), stop: new AbortController() };
    busy = mineNow;
    try {
        const got = await read(job, mineNow.stop.signal);
        await db.insert(benchReadings).values({
            runId: run.id, invoiceId: job.invoiceId, engine: job.engine, round: job.round, seconds: String(got.seconds), available: got.available ? 1 : 0,
            answerJson: got.answer ? JSON.stringify(got.answer) : null, problem: got.problem, memoryMb: got.memoryMb,
        });
    } catch (e) {
        if (!mineNow.stop.signal.aborted) throw e;             // paused or stopped: this reading starts again later
    } finally { busy = null; }
    return true;
}

async function turn() {
    if (working) return;
    working = true;
    let more = false;
    try { more = await step(); } catch (e: any) { console.warn(`[TestBench] ${e?.message ?? e}`); } finally { working = false; }
    if (!stopped) { if (timer) clearTimeout(timer); timer = setTimeout(turn, more ? 0 : EVERY); }
}
function wake() { if (!stopped && !working) { if (timer) clearTimeout(timer); timer = setTimeout(turn, 0); } }

export function startBenchRunner() { if (stopped) { stopped = false; wake(); } }
export function stopBenchRunner() { stopped = true; if (timer) clearTimeout(timer); busy?.stop.abort(); }
