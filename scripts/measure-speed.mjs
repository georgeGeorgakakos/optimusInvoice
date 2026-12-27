/**
 * measure-speed.mjs — reads your own PDFs with every combination and writes down how long each one takes
 *
 *   node scripts/measure-speed.mjs C:\invoices
 *   node scripts/measure-speed.mjs C:\invoices --only auto,qwen35 --repeat 2
 *   node scripts/measure-speed.mjs C:\invoices --skip gemma,qwen3vl
 *
 * Options
 *   --only a,b     only these combinations: auto layout text qwen35 gemma mineru paddle surya qwen3vl qwen25vl
 *   --skip a,b     all but these
 *   --repeat 2     read every PDF twice. The first reading of a model is slower and is listed apart
 *   --limit 5      at most this many PDFs (default 5)
 *   --minutes 20   give up on one reading after this time (default 20)
 *   --url …        the reading service (default http://localhost:8300; desktop app: not reachable)
 *
 * Nothing is saved in the app. The results are written to speed-results/ after every reading, so you can
 * stop with Ctrl+C at any time. Pause uploads while it runs: other invoices would falsify the times.
 */
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const COMBOS = [
    ["auto", "Auto, as the app reads", "app", "auto"], ["layout", "Page layout, no model", "layout", "auto"], ["text", "PDF text + Qwen2.5-3B", "text", "auto"],
    ["qwen35", "Qwen3.5-4B (vision)", "raw", "qwen35_local"], ["gemma", "Gemma 3 4B (vision)", "raw", "gemma_vl_local"], ["mineru", "MinerU + Qwen2.5-3B", "raw", "mineru"],
    ["paddle", "PaddleOCR", "raw", "paddle_ocr"], ["surya", "Surya + Qwen2.5-3B", "raw", "surya"], ["qwen3vl", "Qwen3-VL-8B (vision)", "raw", "qwen3vl_local"], ["qwen25vl", "Qwen2.5-VL-3B (vision)", "raw", "qwen_vl_local"],
];
// Each model has its own container and port. Asking first saves minutes of waiting for one that is off.
const PORTS = { qwen35: 8800, gemma: 8500, mineru: 8700, paddle: 8900, qwen3vl: 8600, qwen25vl: 8400 };
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(`--${n}`); return i < 0 ? d : args[i + 1]; };
const stop = m => { console.error(m); process.exit(1); };
const folder = args.find((a, i) => !a.startsWith("--") && !args[i - 1]?.startsWith("--"));
if (!folder || !fs.existsSync(folder)) stop("Give a folder with PDFs:  node scripts/measure-speed.mjs C:\\invoices");
const url = opt("url", "http://localhost:8300").replace(/\/$/, ""), repeat = Math.max(1, Number(opt("repeat", 1)) || 1), limit = Math.max(1, Number(opt("limit", 5)) || 5), minutes = Number(opt("minutes", 20)) || 20;
const list = n => (opt(n, "") || "").split(",").map(s => s.trim()).filter(Boolean), only = list("only"), skip = list("skip");
for (const x of [...only, ...skip]) if (!COMBOS.some(c => c[0] === x)) stop(`"${x}" is not a combination. Choose from: ${COMBOS.map(c => c[0]).join(" ")}`);
const combos = COMBOS.filter(c => (only.length ? only.includes(c[0]) : c[0] !== "qwen25vl") && !skip.includes(c[0]));
const pdfs = (fs.statSync(folder).isDirectory() ? fs.readdirSync(folder).filter(f => /\.pdf$/i.test(f)).sort().map(f => path.join(folder, f)) : [folder]).slice(0, limit);
if (!pdfs.length) stop(`There is no PDF in ${folder}.`);

// http and not fetch: fetch gives up after five minutes of silence.
function post(file, fields) {
    const mark = `----speed${Date.now()}`, data = fs.readFileSync(file);
    const head = Object.entries(fields).map(([k, v]) => `--${mark}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`).join("") + `--${mark}\r\nContent-Disposition: form-data; name="file"; filename="invoice.pdf"\r\nContent-Type: application/pdf\r\n\r\n`;
    const body = Buffer.concat([Buffer.from(head), data, Buffer.from(`\r\n--${mark}--\r\n`)]);
    return new Promise((resolve, reject) => {
        const req = http.request(`${url}/extract-pdf`, { method: "POST", headers: { "content-type": `multipart/form-data; boundary=${mark}`, "content-length": body.length } }, res => {
            const parts = []; res.on("data", d => parts.push(d)); res.on("error", reject);
            res.on("end", () => { clearTimeout(timer); const t = Buffer.concat(parts).toString(); try { res.statusCode === 200 ? resolve(JSON.parse(t)) : reject(new Error(`${res.statusCode} ${t.slice(0, 200)}`)); } catch (e) { reject(e); } });
        });
        const timer = setTimeout(() => req.destroy(new Error(`No answer after ${minutes} minutes`)), minutes * 60000);
        req.on("error", e => { clearTimeout(timer); reject(e); }); req.end(body);
    });
}
const middle = v => { const s = [...v].sort((a, b) => a - b), i = s.length >> 1; return s.length ? (s.length % 2 ? s[i] : (s[i - 1] + s[i]) / 2) : null; };
const time = s => (s === null ? "–" : s < 10 ? `${s.toFixed(1)} s` : s < 100 ? `${Math.round(s)} s` : `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`);
/** Do the amounts prove the reading? Without a person who knows the right values, this is the best sign. */
function proven(b) {
    const v = b.values ?? {}, near = (x, y) => typeof x === "number" && typeof y === "number" && Math.abs(x - y) <= 0.021;
    const sum = (b.lines ?? []).reduce((t, l) => t + (l.amount ?? NaN), 0);
    return near(v.net_total + v.vat_total, v.grand_total) && (b.lines ?? []).length > 0 && near(sum, v.net_total);
}

const alive = await fetch(`${url}/health`, { signal: AbortSignal.timeout(5000) }).then(r => r.json()).catch(() => null);
if (!alive) stop(`The reading service does not answer at ${url}. Start Docker, wait until "vlm" is healthy, and try again.`);
const out = path.resolve("speed-results"), stamp = new Date().toISOString().slice(0, 16).replace(/[T:]/g, "-"), rows = [];
fs.mkdirSync(out, { recursive: true });
const machine = `${os.cpus()[0]?.model?.trim() ?? "?"}, ${os.cpus().length} logical cores, ${Math.round(os.totalmem() / 2 ** 30)} GB`;

function report() {
    const table = [];
    for (const [id, name] of combos) for (const kind of ["digital", "scan"]) {
        const mine = rows.filter(r => r.id === id && r.kind === kind); if (!mine.length) continue;
        const good = mine.filter(r => r.answered), warm = good.filter(r => !r.first), used = warm.length ? warm : good;
        table.push({ name, kind, n: mine.length, answered: good.length, proven: good.filter(r => r.proven).length, median: middle(used.map(r => r.seconds)), slowest: used.length ? Math.max(...used.map(r => r.seconds)) : null, first: good.find(r => r.first)?.seconds ?? null, why: mine.find(r => r.why)?.why ?? "" });
    }
    table.sort((a, b) => (a.kind === b.kind ? (a.median ?? 1e9) - (b.median ?? 1e9) : a.kind < b.kind ? -1 : 1));
    const md = [`# Speed on this computer`, "", `${new Date().toLocaleString("en-GB")}. ${machine}. ${pdfs.length} PDFs, ${repeat} reading${repeat === 1 ? "" : "s"} each.`, "",
        "| Kind | Combination | Middle | Slowest | First, with loading | Answered | Amounts agree | Note |", "|---|---|---|---|---|---|---|---|",
        ...table.map(t => `| ${t.kind} | ${t.name} | **${time(t.median)}** | ${time(t.slowest)} | ${time(t.first)} | ${t.answered} of ${t.n} | ${t.proven} of ${t.n} | ${t.why.replace(/\|/g, "/").replace(/\s+/g, " ").slice(0, 120)} |`), "",
        "\"Amounts agree\": the lines add up to the net total, and net + VAT is the total. It says nothing about names and numbers: the Test bench in the app compares those with checked invoices.", ""].join("\n");
    fs.writeFileSync(path.join(out, `speed-${stamp}.md`), md);
    const cell = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
    fs.writeFileSync(path.join(out, `speed-${stamp}.csv`), "\uFEFF" + [["file", "kind", "combination", "round", "seconds", "first_reading_of_engine", "answered", "amounts_agree", "note"], ...rows.map(r => [r.file, r.kind, r.name, r.round, r.seconds, r.first, r.answered, r.proven, r.why])].map(l => l.map(cell).join(",")).join("\r\n"));
    return md;
}

console.log(`${machine}\n${pdfs.length} PDFs, ${combos.length} combinations, ${repeat} time${repeat === 1 ? "" : "s"}. Stop with Ctrl+C: the results so far are kept.\n`);
const kinds = new Map(), off = [];
for (const f of pdfs) kinds.set(f, (await post(f, { engine: "auto", extract_invoice: "1", bench: "layout" }).catch(e => stop(`${path.basename(f)}: ${e.message}`)))?.bench?.scan ? "scan" : "digital");
for (const [id, name, mode, engine] of combos) {
    let first = true, away = false;
    if (PORTS[id]) {
        const there = await fetch(`http://${new URL(url).hostname}:${PORTS[id]}/health`, { signal: AbortSignal.timeout(8000) }).then(() => true).catch(e => e.name === "TimeoutError");
        if (!there) { console.log(`${name.padEnd(26)} not running, skipped`); off.push(name); continue; }
    }
    for (let round = 1; round <= repeat && !away; round++) for (const f of pdfs) {
        const kind = kinds.get(f), file = path.basename(f);
        if (id === "text" && kind === "scan") continue;
        process.stdout.write(`${name.padEnd(26)} ${kind.padEnd(8)} ${file.slice(0, 40).padEnd(40)} `);
        const row = { id, name, kind, file, round, first, seconds: null, answered: false, proven: false, why: "" };
        try {
            const b = (await post(f, { engine, extract_invoice: "1", bench: mode })).bench;
            if (!b) throw new Error("This reading service is an older version. Run deployDockerFull.ps1");
            Object.assign(row, { seconds: b.seconds, answered: b.answered, proven: b.answered && proven(b), why: b.problem ?? "" }); away = b.available === false;
        } catch (e) { row.why = e.message; away = /ECONN|socket/.test(e.message); }
        rows.push(row); report(); if (row.answered) first = false;
        console.log(row.answered ? `${time(row.seconds)}${row.proven ? "" : "   amounts don't agree"}` : `not read: ${row.why.slice(0, 90)}`);
        if (away) { console.log(`${"".padEnd(26)} skipped, it is not running`); break; }
    }
}
console.log(`\n${report()}${off.length ? `\nNot running: ${off.join(", ")}\n` : ""}\nSaved in ${out}`);
