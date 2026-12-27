/**
 * ocr.ts — reads the words of a picture in the desktop app
 *
 * The reading service sends a page to POST <gateway>/ocr/read?dpi=300&mode=4. Two threads at most: one
 * page is read in two ways at once. They start with the first scan and stop after five idle minutes.
 */
import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import os from "node:os";
import path from "node:path";
import { Worker } from "node:worker_threads";

interface Job { id: number; png: Buffer; mode: number; dpi: number; as: string; ok: (t: string) => void; no: (e: Error) => void }
interface Reader { worker: Worker; job: Job | null; used: number }
const dir = () => process.env.OPTIMUS_OCR_DIR ?? "", MOST = Math.max(1, Math.min(2, os.availableParallelism() - 1)), IDLE = 5 * 60000;
const readers: Reader[] = [], waiting: Job[] = [];
let next = 1, timer: NodeJS.Timeout | null = null;
export const ocrReady = () => !!dir() && fs.existsSync(path.join(dir(), "worker.mjs"));

function start(): Reader {
    const worker = new Worker(path.join(dir(), "worker.mjs"), { workerData: { dir: dir() } }), r: Reader = { worker, job: null, used: Date.now() };
    const gone = (why: string) => { const i = readers.indexOf(r); if (i >= 0) readers.splice(i, 1); r.job?.no(new Error(why)); r.job = null; if (waiting.length) turn(); };
    worker.on("message", m => { if (m.ready) return turn(); const j = r.job; r.job = null; r.used = Date.now(); if (j) m.error ? j.no(new Error(m.error)) : j.ok(m.text); turn(); });
    worker.on("error", e => { console.warn(`[OCR] ${e.message}`); gone(e.message); });
    worker.on("exit", () => gone("The OCR stopped"));
    readers.push(r);
    timer ??= setInterval(() => { for (const x of [...readers]) if (!x.job && Date.now() - x.used > IDLE) void x.worker.terminate(); if (!readers.length && timer) { clearInterval(timer); timer = null; } }, 60000).unref();
    return r;
}
function turn() {
    while (waiting.length) {
        const r = readers.find(x => !x.job) ?? (readers.length < MOST ? start() : null);
        if (!r) return;
        const j = waiting.shift()!; r.job = j; r.used = Date.now();
        r.worker.postMessage({ id: j.id, png: j.png, mode: j.mode, dpi: j.dpi, as: j.as });
    }
}
export const readPicture = (png: Buffer, mode: number, dpi: number, as = "tsv") => new Promise<string>((ok, no) => { waiting.push({ id: next++, png, mode, dpi, as, ok, no }); turn(); });
export const stopOcr = () => Promise.all([...readers].map(r => r.worker.terminate()));

export async function answerOcr(req: IncomingMessage, res: ServerResponse) {
    const q = new URL(req.url ?? "", "http://x").searchParams, parts: Buffer[] = [];
    let size = 0;
    for await (const c of req) { parts.push(c as Buffer); if ((size += (c as Buffer).length) > 80e6) { res.writeHead(413).end(); return; } }
    const mode = Number(q.get("mode")), dpi = Number(q.get("dpi"));
    if (!Number.isInteger(mode) || mode < 3 || mode > 13 || !(dpi >= 70 && dpi <= 1200)) { res.writeHead(400).end(); return; }
    try { const text = await readPicture(Buffer.concat(parts), mode, dpi, q.get("as") ?? "tsv"); res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" }).end(text); }
    catch (e: any) { res.writeHead(500).end(e?.message ?? "failed"); }
}
