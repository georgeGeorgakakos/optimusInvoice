/**
 * create-installer.mjs — makes the installation file for this computer
 *
 *   Windows → OptimusInvoice-<version>-win-x64.exe
 *   Linux   → OptimusInvoice-<version>-linux-amd64.deb and -linux-x86_64.AppImage
 *
 * Run it from WebStorm ("Create installer"), with a double click on
 * create-installer.cmd / create-installer.sh, or:
 *
 *   node installer/create-installer.mjs [options]
 *     --version 1.2.0   another version than in installer.config.json
 *     --check           only look whether everything is ready
 *     --no-test         do not start the finished program and read an invoice with it
 *     --no-open         do not open the result folder
 *     --win, --linux    choose the system (on Linux both work, on Windows only --win)
 *
 * Name, licence, author, organisation and research come from installer.config.json.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(here, "..");
const out = path.join(root, "dist", "desktop"), result = path.join(here, "output"), WIN = process.platform === "win32";
const args = process.argv.slice(2), has = f => args.includes(f);
const targets = ["win", "linux"].filter(t => has(`--${t}`));
if (!targets.length) targets.push(WIN ? "win" : "linux");

const say = s => console.log(`\n=== ${s}`);
const stop = message => { console.error(`\nSTOPPED: ${message}\n`); process.exit(1); };
const node = (...a) => execFileSync(process.execPath, a, { cwd: root, stdio: "inherit" });

// ── 1. Settings ─────────────────────────────────────────────────────────────
function settings() {
    let c;
    try { c = JSON.parse(fs.readFileSync(path.join(here, "installer.config.json"), "utf8")); }
    catch (e) { stop(`installer.config.json cannot be read: ${e.message}`); }
    if (has("--version")) c.version = args[args.indexOf("--version") + 1];
    if (!/^\d+\.\d+\.\d+$/.test(c.version ?? "")) stop(`The version "${c.version}" is not valid. Use three numbers, for example 1.2.0.`);
    for (const [name, v] of Object.entries({
        "author.name": c.author?.name, "author.email": c.author?.email, "license.name": c.license?.name,
        "license.file": c.license?.file, copyright: c.copyright, "organisation.short": c.organisation?.short,
    })) if (!v) stop(`"${name}" is missing in installer.config.json.`);
    c.licenseText = path.resolve(here, c.license.file);
    if (!fs.existsSync(c.licenseText)) stop(`The licence file ${c.licenseText} does not exist.`);
    c.licenseText = fs.readFileSync(c.licenseText, "utf8").replace(/^\uFEFF/, "").trim();
    c.publisher = `${c.author.name}, ${c.organisation.short}`;
    return c;
}

// ── 2. Is everything there? ─────────────────────────────────────────────────
function check() {
    const [major, minor] = process.versions.node.split(".").map(Number);
    if (major < 22 || (major === 22 && minor < 12)) stop(`Node ${process.versions.node} is too old. Install Node 22.12 or newer from https://nodejs.org.`);
    if (process.arch !== "x64") stop("The installer can only be made on a 64-bit Intel or AMD computer.");
    if (!["win32", "linux"].includes(process.platform)) stop("The installer can be made on Windows or Linux.");
    if (WIN && targets.includes("linux")) stop("The Linux files can only be made on Linux, for example in WSL.");
    if (!WIN) for (const tool of ["curl", "tar", "unzip"])
        if (spawnSync("which", [tool]).status !== 0) stop(`"${tool}" is missing. Install it: sudo apt install ${tool}`);
    const free = fs.statfsSync(root);
    if (free.bavail * free.bsize < 4e9) stop("At least 4 GB of free disk space are needed.");
}

// ── 3. Texts that go into the installer ─────────────────────────────────────
const LINE = "-".repeat(70);
function aboutText(c) {
    const o = c.organisation;
    return [
        `OptimusInvoice ${c.version}`, c.description, "",
        `Author:        ${c.author.name} <${c.author.email}>`,
        `Organisation:  ${o.unit}`, ...[o.institute, o.university].filter(Boolean).map(x => `               ${x}`),
        ...(c.homepage ? [`Website:       ${c.homepage}`] : []),
        `Licence:       ${c.license.name}`, c.copyright,
        ...(c.research?.length ? ["", "Research", ...c.research.flatMap(r => [r.text, `${r.name}${r.grant ? `, ${r.grant}` : ""}`])] : []),
    ].join("\n");
}

/** The licences of the open-source parts, which have to travel with the program. */
function thirdParty(t) {
    const parts = [];
    const texts = dir => fs.existsSync(dir) ? fs.readdirSync(dir)
        .filter(f => /^(licen[cs]e|copying|notice)/i.test(f) && fs.statSync(path.join(dir, f)).isFile())
        .map(f => fs.readFileSync(path.join(dir, f), "utf8").trim()) : [];
    // JavaScript: build.mjs wrote down which packages ended up in the program.
    for (const dir of JSON.parse(fs.readFileSync(path.join(out, "packages-used.json"), "utf8"))) {
        const pkg = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
        const licence = typeof pkg.license === "string" ? pkg.license : pkg.license?.type ?? pkg.licenses?.map(l => l.type).join(", ") ?? "see the text";
        parts.push({ name: `${pkg.name} ${pkg.version}`, licence, text: texts(dir).join("\n\n") });
    }
    // Python packages of the reading service.
    const site = path.join(out, t, "python", t === "win" ? "Lib/site-packages" : "lib/python3.11/site-packages");
    for (const d of fs.readdirSync(site).filter(x => x.endsWith(".dist-info") && !/^(pip|setuptools)-/.test(x))) {
        const dir = path.join(site, d), meta = fs.readFileSync(path.join(dir, "METADATA"), "utf8").split(/\r?\n\r?\n/)[0];
        const get = k => new RegExp(`^${k}: (.+)$`, "m").exec(meta)?.[1];
        const licence = get("License-Expression") ?? /^Classifier: License :: (?:OSI Approved :: )?(.+)$/m.exec(meta)?.[1] ?? get("License") ?? "see the text";
        parts.push({ name: `${get("Name")} ${get("Version")} (Python)`, licence, text: [...texts(dir), ...texts(path.join(dir, "licenses"))].join("\n\n") });
    }
    const llama = texts(path.join(out, t, "llama"));
    parts.push({ name: "llama.cpp", licence: "MIT", text: llama.join("\n\n") });
    parts.push({ name: "Tesseract (tesseract.js-core 6.1.2) and its language data for Greek and English (tessdata_fast 4.1.0)", licence: "Apache-2.0", text: texts(path.join(out, t, "ocr", "core")).join("\n\n") });
    const strict = parts.filter(p => /\bA?GPL/i.test(p.licence) && !/LGPL| OR /i.test(p.licence)).map(p => `${p.name} (${p.licence})`);
    if (strict.length) stop(`These parts have a GPL licence, which may not fit "${c.license.name}": ${strict.join(", ")}.`);
    parts.sort((a, b) => a.name.localeCompare(b.name));
    return [
        "OptimusInvoice contains the open-source software below.",
        "The licences of Electron and Chromium are in LICENSE.electron.txt and LICENSES.chromium.html in the program folder,",
        "and the licence of Python is in resources/python.", "",
        ...parts.map(p => `${p.name}: ${p.licence}`), "",
        ...parts.filter(p => p.text).flatMap(p => [LINE, p.name, LINE, p.text, ""]),
    ].join("\n");
}

function writeTexts(c) {
    const dir = path.join(out, "about");
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    const crlf = s => `\uFEFF${s.replace(/\r?\n/g, "\r\n")}\r\n`, about = aboutText(c);
    // The page that people accept in the Windows installer: first the licence, unchanged.
    fs.writeFileSync(path.join(dir, "licence-page.txt"), crlf([c.licenseText, "", LINE, "About this program", LINE, about, "",
        "The open-source parts keep their own licences: see THIRD-PARTY-NOTICES.txt in the program folder."].join("\n")));
    fs.writeFileSync(path.join(dir, "about.json"), JSON.stringify({
        version: c.version, text: about.split("\n").slice(1).join("\n"),
    }, null, 2));
    for (const t of targets) {
        fs.mkdirSync(path.join(dir, t));
        fs.writeFileSync(path.join(dir, t, "LICENSE.txt"), crlf(c.licenseText));
        fs.writeFileSync(path.join(dir, t, "ABOUT.txt"), crlf(about));
        fs.writeFileSync(path.join(dir, t, "THIRD-PARTY-NOTICES.txt"), crlf(thirdParty(t)));
    }
    // What electron-builder.yml says, plus the settings of this project.
    const files = t => ["LICENSE.txt", "ABOUT.txt", "THIRD-PARTY-NOTICES.txt"].map(f => ({ from: `../dist/desktop/about/${t}/${f}`, to: f }));
    const research = (c.research ?? []).map(r => `${r.text} ${r.name}${r.grant ? `, ${r.grant}` : ""}.`).join(" ");
    // These are added to the ones in electron-builder.yml.
    const parts = t => [...files(t), { from: "../dist/desktop/about/about.json", to: "about.json" }];
    fs.writeFileSync(path.join(root, "desktop", "installer.generated.json"), JSON.stringify({
        extends: "electron-builder.yml",
        copyright: c.copyright,
        extraMetadata: {
            version: c.version, description: c.description, license: c.license.name, homepage: c.homepage,
            author: { name: c.publisher, email: c.author.email },
        },
        win: { extraResources: parts("win") },
        nsis: { license: "../dist/desktop/about/licence-page.txt" },
        linux: {
            extraResources: parts("linux"),
            maintainer: `${c.author.name} <${c.author.email}>`, vendor: c.publisher, synopsis: c.description,
            description: [research, `${c.organisation.unit}, ${c.organisation.institute}, ${c.organisation.university}.`].filter(Boolean).join(" "),
        },
    }, null, 2));
}

// ── 4. Try the finished program ─────────────────────────────────────────────
function test() {
    const t = WIN ? "win" : "linux";
    if (has("--no-test") || !targets.includes(t)) return "not tested on this computer";
    say("Starting the finished program and reading an invoice with it");
    const smoke = [path.join(root, "desktop/smoke.mjs"), path.join(out, "packages", `${t}-unpacked`, WIN ? "OptimusInvoice.exe" : "optimus-invoice")];
    if (WIN || process.env.DISPLAY || process.env.WAYLAND_DISPLAY) node(...smoke);
    else if (spawnSync("which", ["xvfb-run"]).status === 0) execFileSync("xvfb-run", ["-a", process.execPath, ...smoke], { cwd: root, stdio: "inherit" });
    else return "not tested: there is no screen (sudo apt install xvfb)";
    return "tested: it starts and reads an invoice";
}

// ── All together ────────────────────────────────────────────────────────────
const c = settings();
check();
console.log(`${aboutText(c)}\n\nFor: ${targets.map(t => (t === "win" ? "Windows (.exe)" : "Linux (.deb and .AppImage)")).join(" and ")}\nPublisher shown: ${c.publisher}`);
if (has("--check")) { console.log("\nEverything is ready."); process.exit(0); }

try {
    if (!fs.existsSync(path.join(root, "node_modules"))) {
        say("Installing the project's packages");
        const wanted = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")).packageManager?.split("+")[0] ?? "pnpm";
        execFileSync("npx", ["--yes", wanted, "install", "--frozen-lockfile"], { cwd: root, stdio: "inherit", shell: WIN });
    }
    const flags = targets.map(t => `--${t}`);
    say("Building the program (the first time takes longest)");
    node("desktop/build.mjs", ...flags, "--no-pack");
    say("Writing licence, author and research texts");
    writeTexts(c);
    say("Making the installation file");
    fs.rmSync(path.join(out, "packages"), { recursive: true, force: true });
    node("desktop/build.mjs", ...flags, "--pack-only", "--config=installer.generated.json");
    const tested = test();

    fs.mkdirSync(result, { recursive: true });
    const made = fs.readdirSync(path.join(out, "packages")).filter(f => /\.(exe|deb|AppImage)$/.test(f));
    const sums = made.map(f => {
        const to = path.join(result, f);
        fs.copyFileSync(path.join(out, "packages", f), to);
        if (!f.endsWith(".exe")) fs.chmodSync(to, 0o755);
        return `${createHash("sha256").update(fs.readFileSync(to)).digest("hex")}  ${f}`;
    });
    fs.writeFileSync(path.join(result, `SHA256SUMS-${c.version}-${targets.join("-")}.txt`), sums.join("\n") + "\n");

    say("Finished");
    for (const f of made) console.log(`${path.join(result, f)}  (${Math.round(fs.statSync(path.join(result, f)).size / 1e6)} MB)`);
    console.log(`The program was ${tested}.`);
    if (!has("--no-open") && !process.env.CI) {
        if (WIN) spawnSync("explorer.exe", [result]);
        else if (process.env.DISPLAY || process.env.WAYLAND_DISPLAY) spawnSync("xdg-open", [result], { stdio: "ignore" });
    }
} catch (e) {
    stop(`${e.message}\nThe lines above say what went wrong. See "If it stops" in installer/README.md.`);
}
