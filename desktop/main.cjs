/**
 * main.cjs — the OptimusInvoice desktop app (Windows and Linux)
 *
 * Starts the server with Electron's own Node, waits for its port and shows it in a
 * window. The server starts everything else and ends when this process ends.
 *
 * User data (never inside the program folder, so an update keeps it):
 *   Windows  %LOCALAPPDATA%\OptimusInvoice
 *   Linux    ~/.config/OptimusInvoice
 *     optimus.db   data/uploads   extractions   models   backups   logs   settings.env
 */
const { app, BrowserWindow, Menu, dialog, ipcMain, session, shell } = require("electron");
const { spawn } = require("node:child_process");
const { randomBytes } = require("node:crypto");
const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");

const WIN = process.platform === "win32";
if (process.env.OPTIMUS_HOME) app.setPath("userData", path.resolve(process.env.OPTIMUS_HOME));
else if (WIN && process.env.LOCALAPPDATA) app.setPath("userData", path.join(process.env.LOCALAPPDATA, "OptimusInvoice"));
const home = app.getPath("userData");
const parts = app.isPackaged ? process.resourcesPath : path.join(__dirname, "..", "dist", "desktop", WIN ? "win" : "linux");
const logFile = path.join(home, "logs", "app.log");

if (!app.requestSingleInstanceLock()) app.exit(0);

let win = null, server = null, origin = "", quitting = false, log = null;
const tail = [];

function openLog() {
    fs.mkdirSync(path.dirname(logFile), { recursive: true });
    if (fs.existsSync(logFile) && fs.statSync(logFile).size > 5e6) fs.renameSync(logFile, `${logFile}.old`);
    log = fs.createWriteStream(logFile, { flags: "a" });
    write(`--- OptimusInvoice ${app.getVersion()} ${process.platform} ${new Date().toISOString()}\n`);
}
function write(text) {
    log?.write(text);
    tail.push(String(text));
    if (tail.length > 60) tail.shift();
}

const freePort = () => new Promise((ok, no) => {
    const s = net.createServer().once("error", no).listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => ok(port)); });
});

/** settings.env: optional KEY=VALUE lines, for example OPTIMUSDB_URL of a real node. */
function settings() {
    const file = path.join(home, "settings.env");
    if (!fs.existsSync(file)) {
        fs.writeFileSync(file, "# Optional settings, one KEY=VALUE per line. Restart the app after a change.\n"
            + "# To share approved invoices with other locations, open Locations in the app. It writes the lines here.\n"
            + "# HTTPS_PROXY=http://proxy.company.local:8080\n"
            + "# ADDONS_CATALOG=C:\\models.json          offer other models (see docs/DESKTOP.md)\n");
        return {};
    }
    return Object.fromEntries(fs.readFileSync(file, "utf8").split(/\r?\n/)
        .map(l => /^\s*([A-Z][A-Z0-9_]*)\s*=\s*(.*?)\s*$/.exec(l)).filter(Boolean).map(m => [m[1], m[2].replace(/^(["'])(.*)\1$/, "$2")]));
}
function secret() {
    const file = path.join(home, "secret");
    if (!fs.existsSync(file)) fs.writeFileSync(file, randomBytes(32).toString("hex"), { mode: 0o600 });
    return fs.readFileSync(file, "utf8").trim();
}
/** The proxy that Windows or the desktop is set to, for the model downloads. */
async function proxy() {
    const found = await session.defaultSession.resolveProxy("https://huggingface.co").catch(() => "");
    const m = /^PROXY\s+([^;\s]+)/i.exec(found);
    return m ? { HTTPS_PROXY: `http://${m[1]}`, HTTP_PROXY: `http://${m[1]}` } : {};
}

async function startServer(key) {
    const [reader, gateway] = [await freePort(), await freePort()];
    const python = path.join(parts, "python", WIN ? "python.exe" : "bin/python3");
    const at = p => path.join(home, p);
    const env = {
        ...process.env, ...(process.env.HTTPS_PROXY || process.env.https_proxy ? {} : await proxy()),
        DB_BACKEND: "optimusdb", OPTIMUSDB_URL: `local:${at("optimus.db")}`,
        OPTIMUS_MODELS_DIR: at("models"), EXTRACTIONS_DIR: at("extractions"),
        VLM_TIMEOUT: "3600000", QWEN35_TIMEOUT: "3600",
        ...settings(),
        ELECTRON_RUN_AS_NODE: "1", NODE_ENV: "production", NODE_USE_ENV_PROXY: "1", NODE_USE_SYSTEM_CA: "1", NO_PROXY: "127.0.0.1,localhost",
        OPTIMUS_DESKTOP: "1", OPTIMUS_KEY: key, OPTIMUS_VERSION: app.getVersion(), JWT_SECRET: secret(),
        OPTIMUS_DATA_DIR: at("work"), OPTIMUS_CLIENT_PROFILE: at("client_profile.json"),
        OPTIMUS_PYTHON: python, OPTIMUS_PYTHON_DIR: path.join(parts, "reader"), OPTIMUS_PYTHONPATH: path.join(parts, "reader", "shims"),
        LLAMA_SERVER: path.join(parts, "llama", WIN ? "llama-server.exe" : "llama-server"),
        VLM_SERVICE_URL: `http://127.0.0.1:${reader}`, READER_PORT: String(reader), MODEL_GATEWAY_PORT: String(gateway),
        TEXT_SERVICE_URL: `http://127.0.0.1:${gateway}/text`, QWEN35_SERVICE_URL: `http://127.0.0.1:${gateway}/vision`, EMBED_SERVICE_URL: `http://127.0.0.1:${gateway}/meaning`,
        ...(fs.existsSync(path.join(parts, "ocr", "worker.mjs")) ? { OPTIMUS_OCR_DIR: path.join(parts, "ocr"), OCR_SERVICE_URL: `http://127.0.0.1:${gateway}/ocr` } : {}),
        OPTIMUS_SETTINGS: at("settings.env"),
    };
    return new Promise((ok, no) => {
        server = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", path.join(parts, "server", "index.mjs")], {
            cwd: home, env, windowsHide: true, stdio: ["ignore", "pipe", "pipe", "ipc"],
        });
        server.stdout.on("data", write);
        server.stderr.on("data", write);
        server.on("message", m => m?.ready && ok(m.ready));
        server.on("error", no);
        server.on("exit", code => {
            no(new Error(`The app's server stopped (${code}).`));
            if (!quitting && origin) problem(`The app's server stopped (${code}).`);
        });
    });
}

function problem(message) {
    if (quitting) return;
    quitting = true;
    const choice = dialog.showMessageBoxSync({
        type: "error", title: "OptimusInvoice", message, buttons: ["Show the log", "Close"], defaultId: 1, cancelId: 1,
        detail: `${tail.join("").trim().split("\n").slice(-6).join("\n")}\n\nLog: ${logFile}`,
    });
    if (choice === 0) shell.showItemInFolder(logFile);
    app.quit();
}

/** Author, organisation, licence and research, from installer/installer.config.json. */
function about() {
    let text = "";
    try { text = JSON.parse(fs.readFileSync(path.join(parts, "about.json"), "utf8")).text; } catch { /* started without an installer */ }
    dialog.showMessageBox(win, { type: "info", title: "About OptimusInvoice", message: `OptimusInvoice ${app.getVersion()}`, detail: text, buttons: ["OK"], icon: path.join(__dirname, "icon.png") });
}

function menu() {
    const go = to => () => win?.loadURL(origin + to);
    return Menu.buildFromTemplate([
        { label: "File", submenu: [
            { label: "Add-ons…", click: go("/addons") },
            { label: "Open data folder", click: () => shell.openPath(home) },
            { type: "separator" }, { role: "quit" },
        ] },
        { role: "editMenu" },
        { label: "View", submenu: [{ role: "reload" }, { type: "separator" }, { role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" }, { type: "separator" }, { role: "togglefullscreen" }] },
        { label: "Help", submenu: [
            { label: "Show the log", click: () => shell.showItemInFolder(logFile) },
            { label: "Licences", click: () => shell.openPath(path.join(parts, "THIRD-PARTY-NOTICES.txt")) },
            { type: "separator" },
            { label: "About OptimusInvoice", click: about },
        ] },
    ]);
}

async function show() {
    const key = randomBytes(32).toString("hex");
    win = new BrowserWindow({
        width: 1400, height: 900, minWidth: 900, minHeight: 600, title: "OptimusInvoice", backgroundColor: "#0b1220",
        icon: path.join(__dirname, "icon.png"),
        webPreferences: { preload: path.join(__dirname, "preload.cjs"), contextIsolation: true, nodeIntegration: false, sandbox: true, plugins: true, spellcheck: false },
    });
    win.loadFile(path.join(__dirname, "starting.html"));
    win.on("closed", () => { win = null; });
    let port;
    try { port = await startServer(key); } catch (e) { return problem(e.message); }
    if (!win) return;
    origin = `http://127.0.0.1:${port}`;
    await session.defaultSession.cookies.set({ url: origin, name: "optimus_key", value: key, httpOnly: true, sameSite: "strict" });
    Menu.setApplicationMenu(menu());
    // Web links open in the browser. The window itself never leaves the app.
    const outside = url => { if (/^(https?|mailto):/i.test(url)) shell.openExternal(url); };
    win.webContents.setWindowOpenHandler(({ url }) => {
        if (url.startsWith(origin) || url.startsWith("blob:") || url.startsWith("about:blank")) return { action: "allow" };
        outside(url);
        return { action: "deny" };
    });
    win.webContents.on("will-navigate", (e, url) => { if (!url.startsWith(`${origin}/`)) { e.preventDefault(); outside(url); } });
    session.defaultSession.setPermissionRequestHandler((_w, what, ok) => ok(["clipboard-sanitized-write", "fullscreen"].includes(what)));
    await win.loadURL(origin);
    if (process.env.OPTIMUS_READY_FILE) fs.writeFileSync(process.env.OPTIMUS_READY_FILE, JSON.stringify({ origin, key }));
}

ipcMain.handle("pick-model", async e => {
    if (!e.senderFrame.url.startsWith(origin)) return null;
    const r = await dialog.showOpenDialog(win, { title: "Choose a model file", properties: ["openFile"], filters: [{ name: "Model", extensions: ["gguf"] }] });
    return r.canceled ? null : r.filePaths[0];
});
ipcMain.handle("open-models", e => { if (e.senderFrame.url.startsWith(origin)) return shell.openPath(path.join(home, "models")); });

app.commandLine.appendSwitch("disable-component-update");       // no downloads from Google in the background
app.commandLine.appendSwitch("disable-background-networking");
app.on("second-instance", () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on("window-all-closed", () => app.quit());
app.on("will-quit", e => {
    quitting = true;
    if (!server || server.exitCode !== null || server.signalCode !== null) return;
    e.preventDefault();                 // let it stop the models and close the database
    const done = () => { server = null; app.quit(); };
    server.once("exit", done);
    if (server.connected) server.disconnect();
    setTimeout(() => server?.kill("SIGKILL"), 8000);
});
app.on("session-created", s => { s.setSpellCheckerEnabled(false); s.setSpellCheckerDictionaryDownloadURL("http://127.0.0.1:9/"); });
app.whenReady().then(() => { openLog(); Menu.setApplicationMenu(null); return show(); }).catch(e => problem(e.message));
