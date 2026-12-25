/**
 * Writes docs/TECHNOLOGIES.md and docs/technologies/index.html from data.mjs.
 *
 *   node docs/technologies/make.mjs           write both
 *   node docs/technologies/make.mjs --check   only check: is every package described, are both files current?
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ITEMS, LAYERS, NOTES, STEPS } from "./data.mjs";

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.join(here, "../..");
const read = f => fs.readFileSync(path.join(root, f), "utf8");
const pkg = JSON.parse(read("package.json"));
const declared = { ...pkg.dependencies, ...pkg.devDependencies };
const errors = [];

// ── Complete the entries from package.json and node_modules ──────────────────
const seen = new Set();
const items = ITEMS.map(i => {
    const licenses = new Set(), versions = [];
    for (const n of i.npm ?? []) {
        if (!declared[n]) errors.push(`${n} is described in data.mjs but is not in package.json`);
        seen.add(n);
        let m = {};
        try { m = JSON.parse(read(`node_modules/${n}/package.json`)); } catch { /* not installed: the range must do */ }
        versions.push(m.version ?? String(declared[n]).replace(/^[\^~]/, ""));
        if (m.license) licenses.add(m.license);
    }
    const license = i.license ?? ([...licenses].join(", ") || "none given");
    return {
        ...i, license,
        version: i.version ?? [...new Set(versions)].slice(0, 2).join(" · ") + (new Set(versions).size > 2 ? " …" : ""),
        status: i.status ?? (i.layer === "build" ? "build" : "used"),
        business: i.business ?? "yes",
    };
});
for (const n of Object.keys(declared)) if (!seen.has(n)) errors.push(`${n} is in package.json but is not described in docs/technologies/data.mjs`);
for (const i of items) if (i.note && !NOTES[i.note]) errors.push(`${i.name}: note “${i.note}” is missing`);

const STATUS = { used: "In use", optional: "Optional", build: "Build only", unused: "Not used" };
const BUSINESS = { yes: "✅ Yes", check: "⚠️ Check", no: "❌ No" };
const count = f => items.filter(f).length;
const packages = seen.size, unusedPackages = items.filter(i => i.status === "unused").flatMap(i => i.npm ?? []).length;
const anchor = t => t.toLowerCase().replace(/[^\w\- ]/g, "").replace(/ /g, "-");
const cell = t => String(t).replace(/\|/g, "\\|");

// ── The guide ────────────────────────────────────────────────────────────────
const table = (rows, last = true) => [
    `| Name | Version | Licence | What it does here | Where |${last ? " For customers |" : ""}`, `|---|---|---|---|---|${last ? "---|" : ""}`,
    ...rows.map(i => `| [**${i.name}**](${i.url})${i.status === "optional" ? " *(optional)*" : ""} | ${cell(i.version)} | ${cell(i.license)} | ${cell(i.what)} | ${cell(i.where)} |${last ? ` ${BUSINESS[i.business]}${i.note ? ` [ⓘ](#before-you-give-it-to-a-customer)` : ""} |` : ""}`),
].join("\n");
const inLayer = id => items.filter(i => i.layer === id && i.status !== "unused");

const md = `<!-- Written by docs/technologies/make.mjs from docs/technologies/data.mjs. Change data.mjs, not this file. -->
# Technologies: what OptimusInvoice is built with

[← All guides](../README.md#guides)

Every framework, library, AI model and outside service, with its version, licence and the place where it is used.

> **Interactive version:** open [\`docs/technologies/index.html\`](technologies/index.html) in a browser to search, filter by licence, and click through the architecture. GitHub shows that file as code, so download it or open it from your copy of the project.

| | |
|---|---|
| Entries in this guide | **${items.length}**, in ${LAYERS.length} groups |
| npm packages in \`package.json\` | **${packages}**, of which **${unusedPackages} are not used** |
| AI models | **${count(i => i.layer === "model")}** |
| Must not be in a product for customers | **${count(i => i.business === "no")}** ([why](#before-you-give-it-to-a-customer)) |
| To check first | **${count(i => i.business === "check")}** |

* [The whole picture](#the-whole-picture)
* [From upload to ERP: which technology does what](#from-upload-to-erp-which-technology-does-what)
* [Before you give it to a customer](#before-you-give-it-to-a-customer)
* [What leaves your computer](#what-leaves-your-computer)
* All technologies: ${LAYERS.filter(([id]) => id !== "service").map(([, n]) => `[${n}](#${anchor(n)})`).join(" · ")}
* [Not used: can be removed](#not-used-can-be-removed)
* [Keep this guide current](#keep-this-guide-current)

## The whole picture

\`\`\`mermaid
flowchart TB
    subgraph B["Browser"]
        UI["React 19 · Tailwind CSS · shadcn/ui<br/>tRPC client · Framer Motion · Recharts"]
    end
    subgraph A["Container: app"]
        API["Node.js 22 · Express · tRPC · Zod"]
        ORM["Drizzle ORM"]
    end
    subgraph V["Container: vlm"]
        PY["Python 3.11 · FastAPI<br/>pdfplumber · PDFium · Tesseract · ZXing-C++"]
        SU["Surya OCR · llama-cpp-python · Qwen2.5-3B"]
    end
    subgraph E["Optional containers"]
        Q["llama.cpp: Qwen3.5-4B, Qwen3-VL-8B"]
        M["MinerU"]
        P["PaddleOCR"]
        G["Gemma 3 · Qwen2.5-VL"]
    end
    DB[("OptimusDB<br/>or MySQL 8")]
    ERP["SoftOne ERP"]
    LOC[("Other locations")]
    UI -->|tRPC| API
    API --> ORM --> DB
    API -->|"HTTP, PDF"| PY
    PY --- SU
    PY --> Q & M & P & G
    API -->|axios| ERP
    DB <-->|peer to peer| LOC
\`\`\`

The **desktop app** has the same app and reading service in one Electron program: SQLite in place of OptimusDB, and one llama.cpp server in place of the engine containers.

## From upload to ERP: which technology does what

| # | Step | Technology | Code |
|---|---|---|---|
${STEPS.map(([a, b, c], n) => `| ${n + 1} | ${a} | ${b} | ${c.split(/(, | → )/).map(x => (/^(, | → )$/.test(x) || !/[/.]/.test(x) ? x : `\`${x}\``)).join("")} |`).join("\n")}

## Before you give it to a customer

OptimusInvoice itself has the MIT licence. These parts bring their own rules. This is a technical overview, not legal advice.

| Part | The rule | What to do |
|---|---|---|
${Object.values(NOTES).map(([a, b, c]) => `| **${a}** | ${b} | ${c} |`).join("\n")}

All other parts have licences that allow use in a commercial product (MIT, Apache-2.0, BSD, ISC and similar). You must keep their licence texts.

<details>
<summary><b>A combination without the open questions</b></summary>

| Task | Use | Leave out |
|---|---|---|
| Digital invoices | pdfplumber, templates | |
| Unclear layouts and scans | Qwen3.5-4B on llama.cpp | Qwen2.5-3B, Qwen2.5-VL, Gemma |
| OCR with tables | PaddleOCR | Surya, MinerU |
| OCR text to invoice fields (Docker) | \`SEMANTIC_MODEL=qwen2.5:7b\` or \`phi3.5:mini\` | Qwen2.5-3B |
| Dividing a file | PDFium, Tesseract, ZXing-C++ | MuPDF |

In Docker, Surya is part of the container \`vlm\`: leaving it out means changing \`vlm-service/Dockerfile\`. The text models in this table are not tested with OptimusInvoice yet.

The desktop app is already close to this: without the add-on "Text model for research" it contains none of the parts on the right.

</details>

## What leaves your computer

Invoices are read on your own computer. No AI service on the internet is called.

| Service | What is sent | When | Where in the code |
|---|---|---|---|
${items.filter(i => i.leaves).map(i => `| [**${i.name}**](${i.url}) | ${i.leaves} | ${i.when} | ${i.where} |`).join("\n")}

**ΑΑΔΕ myDATA is not called.** The app reads ΜΑΡΚ, UID and QR codes from the page, and checks the UID by calculation.

---

# All technologies

Open a group to see its table. *(optional)* means that the app also runs without it.

${LAYERS.filter(([id]) => id !== "service").map(([id, name, text]) => {
    const rows = inLayer(id);
    return `## ${name}\n\n${text}. **${rows.length} entries.**\n\n<details>\n<summary><b>Show the table</b></summary>\n\n${table(rows)}\n\n</details>`;
}).join("\n\n")}

## Not used: can be removed

${unusedPackages} of ${packages} npm packages are installed but no running code needs them. The build leaves unused interface packages out of the page, but Docker still installs those under \`dependencies\`.

<details>
<summary><b>Show the table</b></summary>

${table(items.filter(i => i.status === "unused"), false)}

<br/>

The packages, one by one:

${items.filter(i => i.status === "unused" && i.npm).map(i => `* **${i.name}:** ${i.npm.map(n => `\`${n}\``).join(", ")}`).join("\n")}

</details>

Remove them step by step, together with the files that import them, and run \`pnpm check\`, \`pnpm build\` and the tests after each step.

## Keep this guide current

This guide and the interactive page are written from one file, [\`docs/technologies/data.mjs\`](technologies/data.mjs). Versions and licences of npm packages come from \`node_modules\`.

\`\`\`bash
node docs/technologies/make.mjs           # write both files again
node docs/technologies/make.mjs --check   # fails when a package is not described, or a file is old
\`\`\`

After \`pnpm add something\`, the check names the package that has to be described. Python packages, models and containers are not checked by themselves: add them by hand.

**How it was checked (25 December 2026):** npm packages by following the imports from \`client/src/main.tsx\` and \`server/_core/index.ts\`. Python licences on PyPI. Model licences on Hugging Face and the pages of their makers.
`;

// ── The page ─────────────────────────────────────────────────────────────────
const data = {
    layers: LAYERS, steps: STEPS, notes: NOTES,
    items: items.map(i => ({ l: i.layer, n: i.name, v: i.version, c: i.license, u: i.url, w: i.what, f: i.where, s: i.status, b: i.business, i: i.note, o: i.leaves, t: i.when, p: i.npm })),
};
const html = fs.readFileSync(path.join(here, "page.html"), "utf8")
    .replaceAll("{{NO}}", count(i => i.business === "no")).replaceAll("{{ITEMS}}", items.length)
    .replace("/*DATA*/", () => `const D = ${JSON.stringify(data).replace(/</g, "\\u003c")};`);

const out = [["docs/TECHNOLOGIES.md", md], ["docs/technologies/index.html", html]];
if (process.argv.includes("--check")) {
    for (const [f, t] of out) if (!fs.existsSync(path.join(root, f)) || read(f).replace(/\r\n/g, "\n") !== t.replace(/\r\n/g, "\n")) errors.push(`${f} is old: run node docs/technologies/make.mjs`);
} else if (!errors.length) {
    for (const [f, t] of out) fs.writeFileSync(path.join(root, f), t);
}
for (const e of errors) console.error("✗ " + e);
if (errors.length) process.exit(1);
console.log(`✓ ${items.length} entries, ${packages} npm packages, ${unusedPackages} of them not used`);
