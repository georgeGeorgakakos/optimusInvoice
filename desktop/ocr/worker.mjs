/**
 * worker.mjs — Tesseract for the desktop app, as WebAssembly
 *
 * The same OCR that the Docker version runs as a program. WebAssembly needs no installation and is one
 * file for Windows and Linux. It runs in its own thread, because a page takes some seconds.
 */
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { parentPort, workerData } from "node:worker_threads";

const dir = workerData.dir, core = createRequire(import.meta.url)(path.join(dir, "core", "tesseract-core-simd-lstm.js"));
const T = await core({ locateFile: f => path.join(dir, "core", f), print: () => {}, printErr: () => {} });
for (const l of ["ell", "eng"]) T.FS.writeFile(`${l}.traineddata`, fs.readFileSync(path.join(dir, "lang", `${l}.traineddata`)));
const api = new T.TessBaseAPI();
if (api.Init(null, "ell+eng", 1)) throw new Error("Tesseract did not start");
parentPort.on("message", ({ id, png, mode, dpi, as }) => {
    try {
        T.FS.writeFile("/input", png);
        api.SetPageSegMode(mode);
        api.SetVariable("user_defined_dpi", String(dpi));
        if (api.SetImageFile(1, 0) === 1) throw new Error("This is not a picture");
        api.Recognize(null);
        const text = as === "text" ? api.GetUTF8Text() : api.GetTSVText(0);
        parentPort.postMessage({ id, text });
    } catch (e) { parentPort.postMessage({ id, error: e?.message ?? String(e) }); }
    finally { api.Clear(); }
});
parentPort.postMessage({ ready: true });
