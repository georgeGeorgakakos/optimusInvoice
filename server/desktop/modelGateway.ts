/**
 * modelGateway.ts — runs the downloaded models only while they are needed
 *
 * The reading service calls http://127.0.0.1:<port>/text/…, /vision/… and /meaning/…, as if
 * these llama.cpp servers were always there. This starts the right one on the first call
 * and stops it after a while, so an idle app does not hold gigabytes of memory. On a
 * PC with little memory only one of text and vision runs at a time; the one for the search by
 * meaning is small and may run beside them.
 */
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import net, { type AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import type { Addon } from "./addonCatalog";
import { modelFor, modelsDir, pathOf } from "./addons";
import { answerOcr, ocrReady } from "./ocr";

type Kind = "text" | "vision" | "meaning";
const KINDS: Kind[] = ["text", "vision", "meaning"];
interface Running { addon: Addon; port: number; proc: ChildProcess; ready: Promise<void>; id: string; busy: number; used: number; exited: boolean }

const IDLE_MS = Number(process.env.MODEL_IDLE_MINUTES || 15) * 60_000;
const BOTH_FIT = os.totalmem() > 15e9;
const running = new Map<Kind, Running>();
const queue: Partial<Record<Kind, Promise<Running>>> = {};

const freePort = () => new Promise<number>((ok, no) => {
    const s = net.createServer().once("error", no).listen(0, "127.0.0.1", () => {
        const { port } = s.address() as AddressInfo;
        s.close(() => ok(port));
    });
});

function stop(kind: Kind) {
    const r = running.get(kind);
    if (!r) return Promise.resolve();
    running.delete(kind);
    return new Promise<void>(done => {
        if (r.exited) return done();
        r.proc.once("exit", () => done());
        r.proc.kill();
        setTimeout(() => { r.proc.kill("SIGKILL"); }, 5000).unref();
    });
}
export const stopModels = () => Promise.all(KINDS.map(stop));

async function start(kind: Kind): Promise<Running> {
    const addon = modelFor(kind);
    if (!addon) throw Object.assign(new Error("No model is installed for this. Open Add-ons to download one."), { status: 503 });
    const now = running.get(kind);
    if (now && !now.exited && now.addon.id === addon.id) { await now.ready; return now; }
    await stop(kind);
    const other: Kind = kind === "text" ? "vision" : "text";
    if (!BOTH_FIT && kind !== "meaning") {
        while (running.get(other)?.busy) await new Promise(r => setTimeout(r, 500));
        await stop(other);
    }
    const exe = process.env.LLAMA_SERVER!;
    const saved = path.join(modelsDir(), "prepared");
    fs.mkdirSync(saved, { recursive: true });
    const model = addon.files.find(f => f.role === "model")!, projector = addon.files.find(f => f.role === "projector");
    const port = await freePort();
    const base = ["-m", pathOf(model), "--host", "127.0.0.1", "--port", String(port), "--parallel", "1", "--no-ui", "--offline"];
    const args = kind === "meaning" ? [...base, "--embedding", "--pooling", "cls", "--ctx-size", "512", "--batch-size", "512", "--ubatch-size", "512", "--threads", String(Math.max(1, Math.min(4, os.availableParallelism() - 1)))] : [
        ...base, "--ctx-size", "8192",
        "--cache-ram", "1024", "--reasoning", "off", "--slot-save-path", saved + path.sep,
        ...(kind === "vision" && projector ? ["--mmproj", pathOf(projector)] : []),
    ];
    console.log(`[Models] Starting ${addon.name} for ${kind}`);
    const proc = spawn(exe, args, { cwd: path.dirname(exe), windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    const tail: string[] = [];
    for (const s of [proc.stdout, proc.stderr]) s?.on("data", d => { tail.push(String(d)); if (tail.length > 40) tail.shift(); });
    const r: Running = { addon, port, proc, id: `${addon.id}-${Date.now()}`, busy: 0, used: Date.now(), exited: false, ready: Promise.resolve() };
    r.ready = new Promise<void>((ok, no) => {
        const fail = (why: string) => { r.exited = true; no(new Error(`The model did not start: ${why}`)); };
        proc.once("error", e => fail(e.message));
        proc.once("exit", code => {
            fail(`${code} ${tail.join("").trim().split("\n").slice(-3).join(" ")}`);
            if (running.get(kind) === r) { console.warn(`[Models] ${addon.name} stopped (${code})`); running.delete(kind); }
        });
        const t0 = Date.now();
        const probe = async () => {
            if (r.exited) return;
            const up = await fetch(`http://127.0.0.1:${port}/health`).then(x => x.ok, () => false);
            if (up) { console.log(`[Models] ${addon.name} ready in ${Math.round((Date.now() - t0) / 1000)}s`); return ok(); }
            if (Date.now() - t0 > 10 * 60_000) { proc.kill(); return fail("it was not ready after 10 minutes"); }
            setTimeout(probe, 300);
        };
        probe();
    });
    running.set(kind, r);
    await r.ready;
    return r;
}
/** One start at a time per kind. */
const ensure = (kind: Kind) => (queue[kind] ??= start(kind).finally(() => { delete queue[kind]; }));

export const modelStatus = () => KINDS.map(kind => ({
    kind, installed: !!modelFor(kind), model: modelFor(kind)?.name ?? null, running: running.has(kind), busy: !!running.get(kind)?.busy,
}));

export async function startModelGateway(port: number) {
    const server = http.createServer(async (req, res) => {
        const [, kind, rest] = /^\/(text|vision|meaning)(\/.*)$/.exec(req.url ?? "") ?? [];
        const json = (status: number, body: unknown) => res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(body));
        if (req.method === "POST" && req.url?.startsWith("/ocr/read?") && ocrReady()) return void answerOcr(req, res);
        if (!kind) return json(404, { error: "Not found" });
        const k = kind as Kind;
        if (rest === "/health") {
            const addon = modelFor(k), r = running.get(k);
            return addon ? json(200, { status: "ok", model: addon.id, running: r?.id ?? null }) : json(503, { status: "not installed" });
        }
        let r: Running;
        try {
            r = await ensure(k);
        } catch (e: any) {
            req.resume();
            console.warn(`[Models] ${e.message}`);
            return json(e.status ?? 500, { error: e.message });
        }
        r.busy++;
        let open = true;
        const end = () => { if (open) { open = false; r.busy--; r.used = Date.now(); } };
        const up = http.request({ host: "127.0.0.1", port: r.port, method: req.method, path: rest, headers: { ...req.headers, host: `127.0.0.1:${r.port}` } }, u => {
            res.writeHead(u.statusCode ?? 502, { ...u.headers, "x-model-run": r.id });
            u.pipe(res);
        });
        up.on("error", e => { end(); if (!res.headersSent) json(502, { error: `The model stopped: ${e.message}` }); else res.destroy(); });
        res.on("close", () => { end(); up.destroy(); });    // the caller gave up: the model stops too
        req.pipe(up);
    });
    server.requestTimeout = 0;
    await new Promise<void>((ok, no) => server.once("error", no).listen(port, "127.0.0.1", ok));
    setInterval(() => {
        for (const [kind, r] of running)
            if (!r.busy && !queue[kind] && Date.now() - r.used > IDLE_MS) { console.log(`[Models] ${r.addon.name} is idle, stopping it`); stop(kind); }
    }, 30_000).unref();
    return server;
}
