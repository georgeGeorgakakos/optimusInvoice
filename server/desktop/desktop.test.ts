/** The desktop app's own database, and downloads over a bad connection.   pnpm test */
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "optimus-"));
const model = randomBytes(3_000_000), sum = createHash("sha256").update(model).digest("hex");
let server: http.Server, addons: typeof import("./addons"), mode: "cut" | "damaged" | "good" = "cut";
const ranges: (string | undefined)[] = [];

beforeAll(async () => {
    server = http.createServer((req, res) => {
        ranges.push(req.headers.range);
        const from = Number(/bytes=(\d+)-/.exec(req.headers.range ?? "")?.[1] ?? 0);
        const body = mode === "damaged" ? Buffer.alloc(model.length) : model.subarray(from);
        res.writeHead(from ? 206 : 200, { "Content-Length": body.length });
        if (mode === "cut" && from < 2_000_000) res.write(body.subarray(0, 1_000_000), () => setTimeout(() => res.destroy(), 50));
        else res.end(body);
    });
    await new Promise<void>(r => server.listen(0, "127.0.0.1", r));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/m.gguf`;
    const catalog = path.join(dir, "catalog.json");
    fs.writeFileSync(catalog, JSON.stringify([{
        id: "m", name: "M", summary: "", does: ["text"], memoryGb: 1, license: { name: "x", url, commercial: true },
        files: [{ name: "m.gguf", url, sha256: sum, bytes: model.length, role: "model" }],
    }]));
    process.env.ADDONS_CATALOG = catalog;
    process.env.OPTIMUS_MODELS_DIR = path.join(dir, "models");
    addons = await import("./addons");
});
afterAll(() => { server.close(); fs.rmSync(dir, { recursive: true, force: true }); });

const until = async (state: string) => {
    for (let i = 0; i < 200 && addons.listAddons()[0].state !== state; i++) await new Promise(r => setTimeout(r, 50));
    return addons.listAddons()[0];
};

describe("add-ons", () => {
    it("continues where a lost connection stopped", async () => {
        addons.startDownload("m");
        expect((await until("installed")).state).toBe("installed");
        expect(ranges).toEqual([undefined, "bytes=1000000-", "bytes=2000000-"]);
        expect(addons.modelFor("text")?.id).toBe("m");
        expect(addons.modelFor("vision")).toBeUndefined();
    }, 20_000);
    it("refuses a file that is not exactly the listed one", async () => {
        await addons.removeAddon("m");
        mode = "damaged";
        addons.startDownload("m");
        expect((await until("error")).error).toContain("damaged");
        expect(fs.readdirSync(path.join(dir, "models"))).toEqual([]);
    });
    it("takes a file from a USB stick, and only the right one", async () => {
        const good = path.join(dir, "any name.gguf"), bad = path.join(dir, "bad.gguf");
        fs.writeFileSync(good, model);
        fs.writeFileSync(bad, "x");
        await expect(addons.importFile(bad)).rejects.toThrow("not one of the listed");
        expect(await addons.importFile(good)).toBe("M is installed.");
    });
});

describe("built-in database", () => {
    it("answers like a node, keeps the data and makes a copy", async () => {
        const { runLocalSql, backupLocalDb, closeLocalDb } = await import("./localSql");
        const url = `local:${path.join(dir, "db", "o.db")}`;
        runLocalSql(url, "CREATE TABLE t (a TEXT)");
        runLocalSql(url, "INSERT INTO t VALUES ('Τιμολόγιο; ''1''')");
        backupLocalDb(url, "v1");
        closeLocalDb();
        expect(runLocalSql(url, "SELECT a FROM t")).toEqual({ records: [{ a: "Τιμολόγιο; '1'" }] });
        expect(() => runLocalSql(url, "SELECT * FROM missing")).toThrow("no such table");
        expect(fs.readdirSync(path.join(dir, "db", "backups"))).toEqual(["optimus-v1.db"]);
        closeLocalDb();
    });
});
