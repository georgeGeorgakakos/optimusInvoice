/**
 * Writes docs/search/index.html, docs/search/references.bib and the references in docs/SEARCH.md.
 *
 *   node docs/search/make.mjs           write them
 *   node docs/search/make.mjs --check   fails when one of them is old
 *
 * The page contains shared/search.ts and the limits of server/searchIndex.ts: it searches as the app does.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";
import { CUP, DOCS, EXAMPLES, HERE, MEANINGS, PAPERS, WORDS } from "./data.mjs";

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.join(here, "../.."), errors = [];
const read = f => fs.readFileSync(path.join(root, f), "utf8").replace(/\r\n/g, "\n");
const link = p => (p.doi ? `https://doi.org/${p.doi}` : p.url);
const code = buildSync({ entryPoints: [path.join(root, "shared/search.ts")], bundle: true, write: false, format: "iife", globalName: "S", charset: "utf8", minifyWhitespace: true, target: "es2020" }).outputFiles[0].text;
const limit = re => { const m = re.exec(read("server/searchIndex.ts")); if (!m) throw new Error(`server/searchIndex.ts: ${re} not found`); return Number(m[1]); };
const DATA = { MIN: limit(/SEARCH_MIN_SIMILARITY\) \|\| ([\d.]+)/), NEAR: limit(/NEAR_BEST = ([\d.]+)/), DOCS, HERE, MEANINGS, WORDS, EXAMPLES, CUP };

const names = p => (p.authors.length > 3 ? `${p.authors[0]} et al.` : p.authors.join(", "));
const page = read("docs/search/page.html").replace(/\{\{ref:(\w+)\}\}/g, (_, id) => { const i = PAPERS.findIndex(p => p.id === id); if (i < 0) errors.push(`page.html: no paper “${id}”`); return `<a class="ref" href="#ref-${id}" aria-label="Paper ${i + 1}">[${i + 1}]</a>`; })
    .replace("{{REFS}}", () => PAPERS.map((p, i) => `<li id="ref-${p.id}"><span class="no">${i + 1}</span><div><b><a href="${link(p)}">${p.title}</a></b><span>${p.authors.join(", ")}. <i>${p.venue}</i>, ${p.year}.</span><span class="use">${p.use}.</span></div></li>`).join("\n"))
    .replace("{{CODE}}", () => code.replace(/<\/script/g, "<\\/script")).replace("{{DATA}}", () => JSON.stringify(DATA)).replace("{{BIB}}", () => JSON.stringify(bib()));

function bib() {
    const t = s => s.replace(/&/g, "\\&").replace(/–/g, "--");
    return PAPERS.map(p => `@misc{${p.key},\n  author = {${p.authors.join(" and ")}},\n  title = {{${t(p.title)}}},\n  year = {${p.year}},\n  howpublished = {${t(p.venue)}},\n  ${p.doi ? `doi = {${p.doi}}` : `url = {${p.url}}`}\n}\n`).join("\n");
}

const START = "<!-- references: written by docs/search/make.mjs -->", END = "<!-- /references -->";
let md = read("docs/SEARCH.md");
const a = md.indexOf(START), b = md.indexOf(END);
if (a < 0 || b < a) throw new Error("docs/SEARCH.md has no place for the references");
md = `${md.slice(0, a)}${START}\n| | Paper | Why it matters here |\n|---|---|---|\n${PAPERS.map((p, i) => `| <a id="ref-${p.id}"></a>[${i + 1}] | ${names(p)}: [${p.title}](${link(p)}). *${p.venue}*, ${p.year} | ${p.use} |`).join("\n")}\n${md.slice(b)}`;
md = md.replace(/\[\\\[\d+\\\]\]\(#ref-(\w+)\)/g, (_, id) => { const i = PAPERS.findIndex(p => p.id === id); if (i < 0) errors.push(`SEARCH.md: no paper “${id}”`); return `[\\[${i + 1}\\]](#ref-${id})`; });

const check = process.argv.includes("--check");
for (const [f, text] of [["docs/search/index.html", page], ["docs/search/references.bib", bib()], ["docs/SEARCH.md", md]]) {
    if (!check) fs.writeFileSync(path.join(root, f), text);
    else if (!fs.existsSync(path.join(root, f)) || read(f) !== text) errors.push(`${f} is old. Run: node docs/search/make.mjs`);
}
if (errors.length) { console.error(errors.map(e => `✗ ${e}`).join("\n")); process.exit(1); }
console.log(`✓ ${PAPERS.length} papers, ${DOCS.length} sample invoices`);
