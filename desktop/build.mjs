/**
 * build.mjs — makes the desktop packages
 *
 *   node desktop/build.mjs                 for this system
 *   node desktop/build.mjs --win --linux   choose (both work on Linux, Windows only on Windows)
 *   node desktop/build.mjs --no-pack       only prepare the parts, for: npm start in desktop/
 *   node desktop/build.mjs --pack-only     only pack the prepared parts (--config=<file in desktop/>)
 *
 * installer/create-installer.mjs uses this file and adds licence, author and research.
 *
 * Needs Node 22, pnpm and internet. Result: dist/desktop/packages/
 * Python and llama.cpp are fixed versions, checked by SHA-256.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, "dist", "desktop"), cache = path.join(out, "cache"), here = path.join(root, "desktop");
const flags = process.argv.slice(2), HOST_WIN = process.platform === "win32";
const targets = ["win", "linux"].filter(t => flags.includes(`--${t}`));
if (!targets.length) targets.push(HOST_WIN ? "win" : "linux");
if (HOST_WIN && targets.includes("linux")) throw new Error("The Linux package can only be made on Linux (or in WSL).");

const PY = "https://github.com/astral-sh/python-build-standalone/releases/download/20251120/cpython-3.11.14+20251120-x86_64-";
const LL = "https://github.com/ggml-org/llama.cpp/releases/download/b9828/llama-b9828-bin-";
const PARTS = {
    win: {
        python: [`${PY}pc-windows-msvc-install_only_stripped.tar.gz`, "8460ac70e97e4507aacda8aea56b1a7ec106aa1cb7ea3ac7dc5d198dec51e2f6"],
        llama: [`${LL}win-cpu-x64.zip`, "2386794d08505070479f5ad07d2ef244a3180765fa0217871797de95b0bc50a4"],
        site: "Lib/site-packages", platform: ["win_amd64"],
    },
    linux: {
        python: [`${PY}unknown-linux-gnu-install_only_stripped.tar.gz`, "d4dc28e38517cb2e14023af4f9bb7dc0a04a700e5dd5327428b33469e52615d4"],
        llama: [`${LL}ubuntu-x64.tar.gz`, "1d63d2ca01380f54853d1607f8d3b34f313853c26d366ad7e848fa03fab9e0f0"],
        site: "lib/python3.11/site-packages", platform: ["manylinux2014_x86_64", "manylinux_2_17_x86_64", "manylinux_2_28_x86_64"],
    },
};
// Tesseract as WebAssembly, the same on Windows and Linux, with the language data that Debian uses too.
const TD = "https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/4.1.0/";
const OCR = {
    core: ["https://registry.npmjs.org/tesseract.js-core/-/tesseract.js-core-6.1.2.tgz", "1b5863e7d912de9fc639222a38ede7876b2344565f8ad8d9527b242b0d793e24"],
    ell: [`${TD}ell.traineddata`, "4fba8a0b461038d51f1c20d043d4f2ac38c4e778f1b90830847f7bd8fa3ba726"],
    eng: [`${TD}eng.traineddata`, "7d4322bd2a7749724879683fc3912cb542f19906c83bcc1a52132556427170b2"],
};
// The Python files that the reading service really uses.
const READER = [
    "vlm_service", "llama_http", "semantic_extractor", "qwen35_engine", "vision_postprocess", "vision_validator", "vlm_invoice_parser",
    "template_fields", "layout_template", "layout_routes", "layout_suggest", "page_splitter", "scan_text", "einvoice", "vision_answer", "reliability", "locate", "invoice_question", "embeddings", "payment_terms", "reading_knowledge", "geometric_columns", "client_profile", "mydata_fields", "dispatch_fields",
    "arithmetic_validator", "supplier_layout_profiles", "ensemble_extractor", "invoice_extractor_advanced", "document_classifier",
    "credit_note_extractor", "cmr_extractor", "dispatch_extractor", "ocr_helper",
];

const step = s => console.log(`\n── ${s}`);
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { cwd: root, stdio: "inherit", shell: HOST_WIN && !/\.exe$/i.test(cmd), ...opts });
const fresh = dir => { fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true }); return dir; };

function fetchPart([url, sum]) {
    fs.mkdirSync(cache, { recursive: true });
    const file = path.join(cache, path.basename(url).replace(/\+/g, "_"));
    const ok = () => fs.existsSync(file) && createHash("sha256").update(fs.readFileSync(file)).digest("hex") === sum;
    if (!ok()) {
        console.log(`Downloading ${path.basename(url)}`);
        run(HOST_WIN ? "curl.exe" : "curl", ["-fL", "--retry", "3", "-sS", "-o", file, url]);
        if (!ok()) throw new Error(`${path.basename(url)} has the wrong checksum.`);
    }
    return file;
}
function unpack(file, dir) {
    fs.mkdirSync(dir, { recursive: true });
    if (HOST_WIN) run(path.join(process.env.SystemRoot, "System32", "tar.exe"), ["-xf", file, "-C", dir]);
    else if (file.endsWith(".zip")) run("unzip", ["-q", "-o", file, "-d", dir]);
    else run("tar", ["-xzf", file, "-C", dir]);
}

// ── Installers ──────────────────────────────────────────────────────────────
function pack() {
    step("Packages");
    const config = flags.find(f => f.startsWith("--config="))?.slice(9) ?? "electron-builder.yml";
    if (!fs.existsSync(path.join(here, "node_modules"))) run("npm", ["ci", "--no-audit", "--no-fund"], { cwd: here });
    // Forward slashes and quotes: NODE_OPTIONS reads a backslash as an escape, and the path can have spaces.
    const helper = `--require "${path.join(here, "win-tools.cjs").replace(/\\/g, "/")}"`;
    for (const t of targets)
        run("npx", ["electron-builder", "--config", config, `--${t}`, "--x64", "--publish", "never"], {
            cwd: here, env: t === "win" ? { ...process.env, NODE_OPTIONS: helper } : process.env,
        });
    console.log(`\nDone: ${path.join(out, "packages")}`);
}
if (flags.includes("--pack-only")) { pack(); process.exit(0); }

// ── The app: pages and server ───────────────────────────────────────────────
step("App");
if (!fs.existsSync(path.join(root, "node_modules"))) run("pnpm", ["install", "--frozen-lockfile"]);
const used = new Set();                 // files that really are in the app, for the licence list
{
    const { build } = await import("vite");
    process.chdir(root);
    await build({
        configFile: path.join(root, "vite.config.ts"),
        plugins: [{ name: "used-files", generateBundle(_o, bundle) { for (const c of Object.values(bundle)) for (const [id, m] of Object.entries(c.modules ?? {})) if (m.renderedLength) used.add(id); } }],
    });
}
const esbuild = createRequire(path.join(root, "package.json"))("esbuild");
const server = fresh(path.join(out, "server"));
const { metafile } = await esbuild.build({
    metafile: true,
    entryPoints: [path.join(root, "server/_core/index.ts")], outfile: path.join(server, "index.mjs"),
    bundle: true, platform: "node", target: "node22", format: "esm", legalComments: "none", logLevel: "warning",
    define: { "process.env.OPTIMUS_BUNDLE": '"desktop"' },
    banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url); import { fileURLToPath as __fu } from 'node:url'; import { dirname as __dn } from 'node:path'; var __filename = __fu(import.meta.url); var __dirname = __dn(__filename);" },
    plugins: [{
        name: "no-dev-server",       // Vite is only for development
        setup(b) {
            b.onResolve({ filter: /^vite$|vite\.config$/ }, () => ({ path: "vite", namespace: "none" }));
            b.onLoad({ filter: /.*/, namespace: "none" }, () => ({ contents: "export const createServer = () => { throw new Error('not in the desktop app') }; export default {};" }));
        },
    }],
});
for (const o of Object.values(metafile.outputs)) for (const [f, i] of Object.entries(o.inputs)) if (i.bytesInOutput) used.add(path.resolve(root, f));
const packageOf = f => /^\0?(.*[\\/]node_modules[\\/](?:@[^\\/]+[\\/])?[^\\/]+)[\\/]/.exec(f)?.[1];
fs.writeFileSync(path.join(out, "packages-used.json"), JSON.stringify([...new Set([...used].map(packageOf).filter(Boolean))].sort(), null, 1));
fs.cpSync(path.join(root, "dist", "public"), path.join(server, "public"), { recursive: true });

// ── Python, reading service and llama.cpp for each system ───────────────────
for (const t of targets) {
    step(`Parts for ${t}`);
    const p = PARTS[t], dir = fresh(path.join(out, t));
    unpack(fetchPart(p.python), dir);                                   // makes dir/python
    const python = path.join(dir, "python"), site = path.join(python, p.site);
    const native = (t === "win") === HOST_WIN;
    // Windows parts made on Linux: the same Python version, so that pip chooses the same packages.
    const host = path.join(out, "host");
    if (!native && !fs.existsSync(host)) unpack(fetchPart(PARTS.linux.python), host);
    const pip = native ? path.join(python, HOST_WIN ? "python.exe" : "bin/python3") : path.join(host, "python/bin/python3");
    run(pip, ["-m", "pip", "install", "--quiet", "--disable-pip-version-check", "--no-warn-script-location", "--no-compile", "--only-binary=:all:",
        "--python-version", "3.11", "--implementation", "cp", ...p.platform.flatMap(x => ["--platform", x]), "--target", site, "--upgrade",
        "-r", path.join(here, "requirements.txt")]);
    // Microsoft's C++ runtime, used below. Downloaded now: on Windows this is the same pip that is removed in the next step.
    const vc = t === "win" ? fresh(path.join(out, "vc")) : "";
    if (vc) run(pip, ["-m", "pip", "download", "--quiet", "--disable-pip-version-check", "--no-deps", "--only-binary=:all:", "--platform", "win_amd64", "--python-version", "3.11", "-d", vc, "msvc-runtime==14.44.35112"]);
    // Parts that a reading service never uses.
    const lib = path.join(python, t === "win" ? "Lib" : "lib/python3.11");
    for (const x of ["test", "idlelib", "tkinter", "turtledemo", "venv", "ensurepip", "lib2to3", "site-packages/pip", "site-packages/setuptools", "site-packages/pkg_resources", "site-packages/_distutils_hack", "site-packages/distutils-precedence.pth", "site-packages/bin"])
        fs.rmSync(path.join(lib, x), { recursive: true, force: true });
    for (const x of ["include", "tcl", "share", "Scripts", "libs", ...(t === "linux" ? ["lib/tcl9.0", "lib/tk9.0", "lib/tcl8.6", "lib/tk8.6", "lib/itcl4.2.4", "lib/thread2.8.9"] : [])])
        fs.rmSync(path.join(python, x), { recursive: true, force: true });

    const reader = path.join(dir, "reader");
    fs.mkdirSync(reader);
    for (const f of READER) fs.copyFileSync(path.join(root, "server/python", `${f}.py`), path.join(reader, `${f}.py`));
    fs.cpSync(path.join(here, "python-shims"), path.join(reader, "shims"), { recursive: true, filter: f => !f.includes("__pycache__") });

    const llama = path.join(dir, "llama"), raw = path.join(dir, "llama-raw");
    unpack(fetchPart(p.llama), raw);
    const from = t === "linux" ? path.join(raw, fs.readdirSync(raw)[0]) : raw;
    fs.mkdirSync(llama);
    // Only the server and its libraries, not the twenty other tools.
    for (const f of fs.readdirSync(from)) {
        if (!/^(llama-server(\.exe|-impl\.dll)?|LICENSE.*|lib(omp140.*\.dll|llama-server-impl\.so|llama\.so.*|llama-common\.so.*|ggml.*|mtmd.*)|(ggml.*|llama|llama-common|mtmd)\.dll)$/.test(f)) continue;
        if (/rpc/.test(f)) continue;
        fs.cpSync(path.join(from, f), path.join(llama, f), { verbatimSymlinks: true });
    }
    fs.rmSync(raw, { recursive: true });
    if (t === "win") {
        // A fresh Windows does not have Microsoft's C++ runtime. llama.cpp cannot start without it.
        const wheel = path.join(vc, "vc.zip");
        fs.renameSync(path.join(vc, fs.readdirSync(vc)[0]), wheel);
        unpack(wheel, vc);
        const dlls = path.join(vc, "msvc_runtime-14.44.35112.data", "data", "Scripts");
        for (const d of ["msvcp140.dll", "vcruntime140.dll", "vcruntime140_1.dll"]) fs.copyFileSync(path.join(dlls, d), path.join(llama, d));
        fs.copyFileSync(path.join(dlls, "msvcp140.dll"), path.join(python, "msvcp140.dll"));
    }
    // Reads the words of scanned pages (server/desktop/ocr.ts).
    const ocr = path.join(dir, "ocr"), core = fresh(path.join(out, "ocr-raw"));
    for (const d of ["core", "lang"]) fs.mkdirSync(path.join(ocr, d), { recursive: true });
    unpack(fetchPart(OCR.core), core);
    for (const f of ["tesseract-core-simd-lstm.js", "tesseract-core-simd-lstm.wasm", "LICENSE"]) fs.copyFileSync(path.join(core, "package", f), path.join(ocr, "core", f));
    for (const l of ["ell", "eng"]) fs.copyFileSync(fetchPart(OCR[l]), path.join(ocr, "lang", `${l}.traineddata`));
    fs.copyFileSync(path.join(here, "ocr", "worker.mjs"), path.join(ocr, "worker.mjs"));
    fs.writeFileSync(path.join(ocr, "package.json"), "{}");     // the core is CommonJS
    fs.cpSync(server, path.join(dir, "server"), { recursive: true });
}
fs.copyFileSync(path.join(root, "electron/assets/icon.png"), path.join(here, "icon.png"));

if (flags.includes("--no-pack")) process.exit(0);

pack();
