/**
 * smoke.mjs — starts a finished package and reads an invoice with it
 *
 *   node desktop/smoke.mjs "<path of OptimusInvoice.exe or optimus-invoice>"
 *
 * Uses its own temporary data folder, so it never touches real invoices.
 */
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const exe = path.resolve(process.argv[2] ?? ""), WIN = process.platform === "win32";
if (!fs.existsSync(exe)) throw new Error("Give the path of the program.");
const home = fs.mkdtempSync(path.join(os.tmpdir(), "optimus-smoke-")), ready = path.join(home, "ready.json");
const wait = ms => new Promise(r => setTimeout(r, ms));
const app = spawn(exe, WIN ? [] : ["--no-sandbox"], { env: { ...process.env, OPTIMUS_HOME: home, OPTIMUS_READY_FILE: ready }, stdio: "ignore" });
const ok = (what, good, more = "") => { console.log(`${good ? "OK  " : "FAIL"}  ${what} ${more}`); if (!good) throw new Error(what); };
try {
    const t0 = Date.now();
    while (!fs.existsSync(ready) && Date.now() - t0 < 120_000 && app.exitCode === null) await wait(200);
    ok("The window opens", fs.existsSync(ready), `(${((Date.now() - t0) / 1000).toFixed(1)} s)`);
    await wait(200);
    const { origin, key } = JSON.parse(fs.readFileSync(ready, "utf8"));
    const api = async (name, json, post) => {
        const r = await fetch(`${origin}/api/trpc/${name}${post || json === undefined ? "" : `?input=${encodeURIComponent(JSON.stringify({ json }))}`}`, {
            method: post ? "POST" : "GET", headers: { cookie: `optimus_key=${key}`, "content-type": "application/json" }, body: post ? JSON.stringify({ json }) : undefined,
        });
        const body = await r.json();
        if (body.error) throw new Error(`${name}: ${JSON.stringify(body.error).slice(0, 300)}`);
        return body.result.data.json;
    };
    ok("Other programs are kept out", (await fetch(`${origin}/api/trpc/addons.info`)).status === 403);
    const { added } = await api("erpModel.addDefault", null, true);
    ok("The database works", added > 40, `(${added} products)`);
    const read = async file => {
        const pdf = path.join(path.dirname(fileURLToPath(import.meta.url)), file);
        const { invoiceId } = await api("invoices.upload", { fileName: file, fileData: fs.readFileSync(pdf).toString("base64") }, true);
        for (let i = 0; ; i++) {
            const inv = await api("invoices.getById", { id: invoiceId });
            if (["review_needed", "failed"].includes(inv.invoice.status) || i > 240) return [inv, JSON.parse(inv.invoice.extractedData ?? "{}")];
            await wait(500);
        }
    };
    const [scan, s] = await read("sample-scan.pdf");
    ok("A scan is read", scan.lineItems.length === 4 && s.totalAmount === 1265.05, `(${scan.lineItems.length} lines, total ${s.totalAmount}) ${scan.invoice.errorMessage ?? ""}`);
    const [inv, d] = await read("sample-invoice.pdf");
    ok("An invoice is read", inv.lineItems.length === 4 && d.totalAmount === 1265.05, `(${inv.lineItems.length} lines, total ${d.totalAmount}) ${inv.invoice.errorMessage ?? ""}`);
    const list = await api("addons.list");
    ok("Add-ons are offered", list.addons.length > 0, `(${list.addons.map(a => a.name).join(", ")})`);
    const resources = path.join(path.dirname(exe), "resources"), llama = path.join(resources, "llama", WIN ? "llama-server.exe" : "llama-server");
    const v = execFileSync(llama, ["--version"], { stdio: ["ignore", "pipe", "pipe"], encoding: "utf8", cwd: path.dirname(llama) });
    ok("The model engine starts", true, v.trim().split("\n")[0]);
    console.log("\nEverything works.");
} catch (e) {
    console.error(`\n${e.message}`);
    const log = path.join(home, "logs", "app.log");
    if (fs.existsSync(log)) console.error(fs.readFileSync(log, "utf8").split("\n").slice(-40).join("\n"));
    process.exitCode = 1;
} finally {
    app.kill();
    await wait(9000);
    try { fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 1000 }); } catch { console.warn(`Not deleted: ${home}`); }
    process.exit();
}
