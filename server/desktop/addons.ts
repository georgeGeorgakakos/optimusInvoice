/**
 * addons.ts — downloads, checks and removes the models of the desktop app
 *
 * A download goes to <name>.part and continues there after a lost connection or a
 * restart. It gets its real name only when the whole file has the right checksum,
 * so a file with its real name is always complete.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { ADDONS, type Addon, type AddonFile } from "./addonCatalog";

export const isDesktop = () => process.env.OPTIMUS_DESKTOP === "1";
export const modelsDir = () => process.env.OPTIMUS_MODELS_DIR || path.resolve("models");
export const pathOf = (f: AddonFile) => path.join(modelsDir(), f.name);
const partOf = (f: AddonFile) => `${pathOf(f)}.part`;
export const isInstalled = (a: Addon) => a.files.every(f => fs.existsSync(pathOf(f)));

/** The model for a kind of work. The smaller text model goes first when it is there. */
export function modelFor(kind: "text" | "vision" | "meaning"): Addon | undefined {
    return ADDONS.filter(a => a.does.includes(kind) && isInstalled(a)).sort((a, b) => a.does.length - b.does.length)[0];
}

interface Job {
    phase: "downloading" | "checking" | "error";
    done: number;
    total: number;
    speed: number;
    error?: string;
    abort: AbortController;
}
const jobs = new Map<string, Job>();
const installed: (() => void)[] = [];
export const onInstalled = (fn: () => void) => installed.push(fn);

const sizeOf = (file: string) => { try { return fs.statSync(file).size; } catch { return 0; } };
const need = (a: Addon) => a.files.reduce((n, f) => n + f.bytes, 0);
export const freeBytes = () => {
    fs.mkdirSync(modelsDir(), { recursive: true });
    const s = fs.statfsSync(modelsDir());
    return s.bavail * s.bsize;
};

export function listAddons() {
    return ADDONS.map(a => {
        const job = jobs.get(a.id), here = isInstalled(a);
        const kept = a.files.reduce((n, f) => n + (sizeOf(pathOf(f)) || sizeOf(partOf(f))), 0);
        return {
            id: a.id, name: a.name, summary: a.summary, does: a.does, memoryGb: a.memoryGb, license: a.license,
            bytes: here ? kept : need(a), files: a.files.map(f => ({ name: f.name, url: f.url })),
            state: here ? "installed" as const : job?.phase ?? (kept ? "paused" as const : "missing" as const),
            done: job?.phase === "checking" ? job.done : Math.max(job?.done ?? 0, kept), total: job?.total || need(a), speed: job?.speed ?? 0, error: job?.error,
        };
    });
}

export async function sha256(file: string, signal?: AbortSignal, onBytes?: (n: number) => void): Promise<string> {
    const hash = createHash("sha256");
    for await (const chunk of fs.createReadStream(file, { highWaterMark: 4 << 20, signal })) {
        hash.update(chunk as Buffer);
        onBytes?.((chunk as Buffer).length);
    }
    return hash.digest("hex");
}

const wait = (ms: number, signal: AbortSignal) => new Promise<void>((ok, no) => {
    const stop = () => { clearTimeout(t); no(signal.reason); };
    const t = setTimeout(() => { signal.removeEventListener("abort", stop); ok(); }, ms);
    signal.addEventListener("abort", stop, { once: true });
});

class Final extends Error {}   // trying again would not help

/** One connection. Continues the .part file when the server allows it. */
async function fetchPart(f: AddonFile, job: Job, before: number, after: number, signal: AbortSignal) {
    const from = sizeOf(partOf(f));
    const stall = new AbortController();
    let timer = setTimeout(() => stall.abort(), 60_000);
    try {
        const res = await fetch(f.url, { headers: from ? { Range: `bytes=${from}-` } : {}, signal: AbortSignal.any([signal, stall.signal]) });
        if (res.status === 416) return;             // everything is here already
        if (res.status === 401 || res.status === 403 || res.status === 404) throw new Final(`The download server refused the file (${res.status}).`);
        if (!res.ok || !res.body) throw new Error(`The download server answered ${res.status}.`);
        const append = res.status === 206;
        let done = append ? from : 0;
        const length = Number(res.headers.get("content-length")) || 0;
        const full = length ? done + length : 0;
        if (full) job.total = before + full + after;
        const out = fs.createWriteStream(partOf(f), { flags: append ? "a" : "w" });
        const failed = new Promise<never>((_, no) => out.once("error", no));
        failed.catch(() => {});
        let mark = Date.now(), since = 0;
        try {
            for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
                clearTimeout(timer);
                timer = setTimeout(() => stall.abort(), 60_000);
                if (!out.write(chunk)) await Promise.race([new Promise<void>(r => out.once("drain", r)), failed]);
                done += chunk.length;
                since += chunk.length;
                job.done = before + done;
                const now = Date.now();
                if (now - mark > 1000) { job.speed = Math.round((since * 1000) / (now - mark)); mark = now; since = 0; }
            }
        } finally {
            await Promise.race([new Promise<void>(r => out.end(() => r())), failed]);
        }
        if (full && sizeOf(partOf(f)) < full) throw new Error("The connection was lost.");
    } finally {
        clearTimeout(timer);
    }
}

async function download(a: Addon, job: Job) {
    const signal = job.abort.signal;
    let before = 0;
    for (const [i, f] of a.files.entries()) {
        const after = a.files.slice(i + 1).reduce((n, x) => n + (sizeOf(pathOf(x)) || x.bytes), 0);
        if (!fs.existsSync(pathOf(f))) {
            for (let attempt = 1; ; attempt++) {
                const had = sizeOf(partOf(f));
                try {
                    await fetchPart(f, job, before, after, signal);
                    break;
                } catch (e: any) {
                    signal.throwIfAborted();
                    if (e?.code === "ENOSPC") throw new Error("The disk is full. Free some space and continue the download.");
                    if (sizeOf(partOf(f)) > had) attempt = 0;      // it moves on, so keep trying
                    if (e instanceof Final) throw e;
                    if (attempt >= 5) {
                        const why = e?.cause?.code ?? (e?.name === "AbortError" ? "no answer for a minute" : e.message);
                        throw new Error(`The download stopped (${why}). Check the internet connection and continue. What was downloaded is kept.`);
                    }
                    job.speed = 0;
                    await wait(1000 * 2 ** attempt, signal);
                }
            }
            job.phase = "checking";
            job.speed = 0;
            const size = sizeOf(partOf(f));
            job.done = 0;
            job.total = size;
            if ((await sha256(partOf(f), signal, n => { job.done += n; })) !== f.sha256) {
                fs.rmSync(partOf(f), { force: true });
                throw new Error(`${f.name} arrived damaged and was deleted. Start the download again.`);
            }
            fs.renameSync(partOf(f), pathOf(f));
            job.phase = "downloading";
            job.total = need(a);
        }
        before += sizeOf(pathOf(f));
        job.done = before;
    }
}

export function startDownload(id: string) {
    const a = ADDONS.find(x => x.id === id);
    if (!a) throw new Error("Unknown add-on.");
    const running = jobs.get(id);
    if (isInstalled(a) || (running && running.phase !== "error")) return;
    const missing = a.files.reduce((n, f) => n + (fs.existsSync(pathOf(f)) ? 0 : Math.max(0, f.bytes - sizeOf(partOf(f)))), 0);
    const gb = (n: number) => `${(n / 1e9).toFixed(1)} GB`;
    if (freeBytes() < missing + 500e6) throw new Error(`Not enough disk space: ${gb(missing + 500e6)} needed, ${gb(freeBytes())} free.`);
    const job: Job = { phase: "downloading", done: 0, total: need(a), speed: 0, abort: new AbortController() };
    jobs.set(id, job);
    download(a, job).then(
        () => { jobs.delete(id); console.log(`[Add-ons] ${a.name} installed`); installed.forEach(fn => fn()); },
        e => {
            if (job.abort.signal.aborted) { jobs.delete(id); return; }
            console.warn(`[Add-ons] ${a.name}: ${e.message}`);
            Object.assign(job, { phase: "error", error: e.message, speed: 0 });
        }
    );
}

/** Stops the download. What is there stays, so it can continue later. */
export const pauseDownload = (id: string) => { jobs.get(id)?.abort.abort(); jobs.delete(id); };

export async function removeAddon(id: string) {
    const a = ADDONS.find(x => x.id === id);
    if (!a) throw new Error("Unknown add-on.");
    pauseDownload(id);
    await new Promise(r => setTimeout(r, 200));     // the writer closes its file
    for (const f of a.files) for (const p of [pathOf(f), partOf(f)]) fs.rmSync(p, { force: true, maxRetries: 10, retryDelay: 300 });
}

/** Takes a model file that was downloaded on another PC. The checksum says which one it is. */
export async function importFile(source: string): Promise<string> {
    if (!/\.gguf$/i.test(source) || !sizeOf(source)) throw new Error("Choose a model file (.gguf).");
    const sum = await sha256(source);
    const a = ADDONS.find(x => x.files.some(f => f.sha256 === sum)), f = a?.files.find(x => x.sha256 === sum);
    if (!a || !f) throw new Error("This is not one of the listed model files, or it is damaged.");
    if (!fs.existsSync(pathOf(f))) {
        if (freeBytes() < sizeOf(source) + 500e6) throw new Error("Not enough disk space to copy the file.");
        await fs.promises.copyFile(source, partOf(f));
        fs.renameSync(partOf(f), pathOf(f));
    }
    if (isInstalled(a)) installed.forEach(fn => fn());
    return isInstalled(a) ? `${a.name} is installed.` : `${f.name} copied. ${a.name} needs one more file.`;
}
