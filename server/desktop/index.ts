/**
 * desktop/index.ts — what the server does only inside the desktop app
 *
 * It starts the reading service (bundled Python) and the model gateway, and ends
 * both with itself. The window talks to it on 127.0.0.1 with a key made at start, so
 * neither the network nor other programs and web pages on this PC can use it.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { timingSafeEqual } from "node:crypto";
import type { Express } from "express";
import { onInstalled } from "./addons";
import { backupLocalDb, closeLocalDb } from "./localSql";
import { startModelGateway, stopModels } from "./modelGateway";
import { stopOcr } from "./ocr";

let reader: ChildProcess | null = null, closing = false, crashes = 0;

function startReader() {
    const { OPTIMUS_PYTHON, OPTIMUS_PYTHON_DIR, READER_PORT } = process.env;
    const started = Date.now();
    reader = spawn(OPTIMUS_PYTHON!, ["-m", "uvicorn", "vlm_service:app", "--host", "127.0.0.1", "--port", READER_PORT!, "--log-level", "warning"], {
        cwd: OPTIMUS_PYTHON_DIR, windowsHide: true, stdio: ["ignore", "inherit", "inherit"],
        env: { ...process.env, PYTHONPATH: process.env.OPTIMUS_PYTHONPATH, PYTHONIOENCODING: "utf-8", PYTHONUTF8: "1", PYTHONDONTWRITEBYTECODE: "1", PYTHONNOUSERSITE: "1" },
    });
    reader.on("error", e => console.error(`[Desktop] The reading service did not start: ${e.message}`));
    reader.on("exit", code => {
        if (closing) return;
        crashes = Date.now() - started > 60_000 ? 1 : crashes + 1;
        console.error(`[Desktop] The reading service stopped (${code})`);
        if (crashes < 6) setTimeout(startReader, 1000 * crashes);
    });
}

export function guardDesktop(app: Express) {
    const key = Buffer.from(process.env.OPTIMUS_KEY ?? "");
    if (key.length < 32) throw new Error("OPTIMUS_KEY is missing");
    app.use((req, res, next) => {
        const sent = Buffer.from(/(?:^|;\s*)optimus_key=([^;]+)/.exec(req.headers.cookie ?? "")?.[1] ?? "");
        if (sent.length === key.length && timingSafeEqual(sent, key)) return next();
        res.status(403).send("Open OptimusInvoice from its icon.");
    });
}

export async function startDesktop() {
    const db = process.env.OPTIMUSDB_URL ?? "";
    if (db.startsWith("local:")) {
        try { backupLocalDb(db, `before-${process.env.OPTIMUS_VERSION}`); } catch (e: any) { console.warn(`[Desktop] No backup: ${e.message}`); }
    }
    await startModelGateway(Number(process.env.MODEL_GATEWAY_PORT));
    startReader();
    // Invoices that failed because no model was there get another chance.
    onInstalled(async () => {
        fetch(`${process.env.VLM_SERVICE_URL}/prepare`, { method: "POST" }).catch(() => {});
        try {
            const n = await (await import("../invoiceDb")).requeueForAddon();
            if (n) console.log(`[Desktop] ${n} invoices are read again with the new model`);
        } catch (e: any) { console.warn(`[Desktop] ${e.message}`); }
    });
    const close = async () => {
        if (closing) return;
        closing = true;
        reader?.kill();
        await Promise.race([Promise.all([stopModels(), stopOcr()]), new Promise(r => setTimeout(r, 6000))]);
        closeLocalDb();
        process.exit(0);
    };
    process.on("disconnect", close);        // the window is gone, also after a crash
    process.on("SIGTERM", close);
    process.on("SIGINT", close);
}
