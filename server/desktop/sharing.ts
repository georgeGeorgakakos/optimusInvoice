/**
 * sharing.ts — connects the desktop app to other locations
 *
 * The invoices stay in the app's own file. Only what is shared (approved invoices, product choices,
 * templates and daily totals) goes to an OptimusDB node, which copies it to the other nodes. The three
 * settings are kept in settings.env, like everything that a person can also change by hand.
 */
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import { isNotNull } from "drizzle-orm";
import { invoices } from "../../drizzle/schema";
import { getDb } from "../db";
import { getOptimusDbSqlConfig } from "../optimusdb/config";
import { startLocationSync } from "../sharedInvoices";
import { resetWorkTotals } from "../workTotals";

const GREEK: Record<string, string> = { α: "a", β: "v", γ: "g", δ: "d", ε: "e", ζ: "z", η: "i", θ: "th", ι: "i", κ: "k", λ: "l", μ: "m", ν: "n", ξ: "x", ο: "o", π: "p", ρ: "r", σ: "s", ς: "s", τ: "t", υ: "y", φ: "f", χ: "ch", ψ: "ps", ω: "o" };
/** "Θεσσαλονίκη" → thessaloniki-3f9a. The end keeps two locations with one name apart. */
export function siteIdOf(name: string, end = randomBytes(2).toString("hex")) {
    const slug = name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[α-ω]/g, c => GREEK[c] ?? "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 24).replace(/-+$/, "");
    return `${slug || "location"}-${end}`;
}

/** Changes some lines of settings.env and keeps the others. Null removes a line. */
export function writeSettings(change: Record<string, string | null>, file = process.env.OPTIMUS_SETTINGS) {
    if (!file) throw new Error("The settings file of the app was not found.");
    const old = fs.existsSync(file) ? fs.readFileSync(file, "utf8").split(/\r?\n/) : [];
    const lines = old.filter(l => { const k = /^\s*([A-Z][A-Z0-9_]*)\s*=/.exec(l)?.[1]; return !k || !(k in change); });
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
    for (const [k, v] of Object.entries(change)) if (v !== null) lines.push(`${k}=${v.replace(/[\r\n]+/g, " ").trim()}`);
    fs.writeFileSync(`${file}.new`, `${lines.join("\n")}\n`);
    fs.renameSync(`${file}.new`, file);         // never half a file
    for (const [k, v] of Object.entries(change)) if (v === null) delete process.env[k]; else process.env[k] = v;
}

export function nodeUrl(typed: string): string {
    let url: URL;
    if (/:\/\//.test(typed) && !/^https?:\/\//i.test(typed)) throw new Error("This is not an address. Example: 192.168.1.20:8089");
    try { url = new URL(/^https?:\/\//i.test(typed) ? typed : `http://${typed}`); } catch { throw new Error("This is not an address. Example: 192.168.1.20:8089"); }
    if (!/^https?:$/.test(url.protocol) || url.username || url.password) throw new Error("This is not an address. Example: 192.168.1.20:8089");
    return `${url.protocol}//${url.hostname}:${url.port || (url.protocol === "https:" ? 443 : 8089)}`;
}

export async function connectNode(name: string, typed: string) {
    const url = nodeUrl(typed), { context, token } = getOptimusDbSqlConfig(), headers: Record<string, string> = { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) };
    const ask = async (path: string, body?: unknown) => {
        let res: Response;
        try { res = await fetch(`${url}/${context}/${path}`, { method: body ? "POST" : "GET", headers, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15000) }); }
        catch { throw new Error(`Nothing answers at ${url}. Check the address, that OptimusDB runs there, and that the firewall lets it through.`); }
        const data: any = res.ok ? await res.json().catch(() => null) : null;
        if (!data) throw new Error(`Something answers at ${url}, but it is not an OptimusDB node.`);
        return data;
    };
    if (!(await ask("agent/status"))?.agent?.peer_id) throw new Error(`Something answers at ${url}, but it is not an OptimusDB node.`);
    const { data } = await ask("command", { method: { cmd: "crudget", argcnt: 1 }, dstype: "oi_locations", criteria: [{}] });
    if (typeof data === "string" && data.startsWith("ERROR")) throw new Error(`OptimusDB: ${data}`);
    // The same location that comes back keeps its id, so its invoices don't appear twice.
    const id = process.env.SITE_ID || lastId() || siteIdOf(name);
    // Another node has nothing yet. Sending the same invoice again only replaces it.
    const db = await getDb();
    if (db) await db.update(invoices).set({ sharedAt: null }).where(isNotNull(invoices.approvedAt));
    resetWorkTotals();
    writeSettings({ SITE_ID: id, SITE_NAME: name, OPTIMUSDB_SHARE_URL: url, SITE_ID_BEFORE: null });
    startLocationSync();
    return { id, node: url };
}
const lastId = () => { const id = process.env.SITE_ID_BEFORE ?? ""; return /^[a-z0-9][a-z0-9_-]{0,31}$/.test(id) ? id : null; };

export function disconnectNode() {
    writeSettings({ SITE_ID_BEFORE: process.env.SITE_ID ?? null, SITE_ID: null, SITE_NAME: null, OPTIMUSDB_SHARE_URL: null });
    startLocationSync();
}
