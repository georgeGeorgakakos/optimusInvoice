/**
 * tableFile.ts — reads and writes tables as Excel (.xlsx) or CSV in the browser
 *
 * An .xlsx file is a zip of XML files, and browsers can unzip and parse XML, so no
 * extra package is needed. Only cell values are read: the first sheet, text as text,
 * and numbers in full (74245, not 7.4E4).
 */

export type Row = string[];
export interface Table { headers: string[]; rows: { row: number; cells: Row }[] }

export async function readTable(file: File): Promise<Table> {
    const bytes = new Uint8Array(await file.arrayBuffer());
    let raw: { row: number; cells: Row }[];
    if (bytes[0] === 0x50 && bytes[1] === 0x4b) raw = await readXlsx(bytes);
    else if (bytes[0] === 0xd0 && bytes[1] === 0xcf)
        throw new Error("This is an old .xls file. Open it in Excel and save it as .xlsx.");
    else raw = parseCsv(decode(bytes));
    const full = raw.filter(r => r.cells.some(c => c.trim()));
    // A title above the table is skipped: the headings are the first row with the usual width.
    const width = Math.max(0, ...full.slice(0, 20).map(r => r.cells.filter(c => c.trim()).length));
    const at = full.findIndex(r => r.cells.filter(c => c.trim()).length >= Math.max(1, Math.ceil(width * 0.6)));
    if (at < 0 || full.length < at + 2) throw new Error("The file needs a row with headings and at least one row below it.");
    return { headers: full[at].cells.map(c => c.trim()), rows: full.slice(at + 1) };
}

/** Excel in Greece still saves CSV as Windows-1253. */
function decode(bytes: Uint8Array): string {
    if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
    try {
        return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
        return new TextDecoder("windows-1253").decode(bytes);
    }
}

export function parseCsv(text: string): { row: number; cells: Row }[] {
    const first = (/^(?:"(?:[^"]|"")*"|[^"\r\n])*/.exec(text)?.[0] ?? "").replace(/"(?:[^"]|"")*"/g, "");
    const sep = [";", "\t", ","].map(s => ({ s, n: first.split(s).length })).sort((a, b) => b.n - a.n)[0].s;
    const out: { row: number; cells: Row }[] = [];
    let cells: Row = [], cell = "", quoted = false, line = 1, start = 1;
    const endRow = () => { cells.push(cell); out.push({ row: start, cells }); cells = []; cell = ""; };
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (c === "\n") line++;
        if (quoted) {
            if (c !== '"') cell += c;
            else if (text[i + 1] === '"') { cell += '"'; i++; }
            else quoted = false;
        } else if (c === '"' && !cell.trim()) { quoted = true; cell = ""; }
        else if (c === sep) { cells.push(cell); cell = ""; }
        else if (c === "\n") { endRow(); start = line; }
        else if (c !== "\r") cell += c;
    }
    if (cell || cells.length) endRow();
    return out;
}

// ── .xlsx ───────────────────────────────────────────────────────────────────

const LIMIT = 200 * 1024 * 1024; // unzipped, so a small broken file cannot fill the memory

async function unzip(b: Uint8Array): Promise<(name: string) => Promise<string | null>> {
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    let end = b.length - 22;
    while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
    if (end < 0) throw new Error("This Excel file is damaged.");
    const files = new Map<string, { at: number; size: number; full: number; method: number }>();
    for (let i = 0, p = v.getUint32(end + 16, true); i < v.getUint16(end + 10, true); i++) {
        const n = v.getUint16(p + 28, true);
        files.set(new TextDecoder().decode(b.subarray(p + 46, p + 46 + n)), {
            method: v.getUint16(p + 10, true), size: v.getUint32(p + 20, true), full: v.getUint32(p + 24, true), at: v.getUint32(p + 42, true),
        });
        p += 46 + n + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    }
    return async name => {
        const f = files.get(name);
        if (!f) return null;
        if (f.full > LIMIT) throw new Error("This Excel file is too large.");
        const at = f.at + 30 + v.getUint16(f.at + 26, true) + v.getUint16(f.at + 28, true);
        const data = b.slice(at, at + f.size);
        if (f.method === 0) return new TextDecoder().decode(data);
        return new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).text();
    };
}

const all = (n: Document | Element, tag: string) => Array.from(n.getElementsByTagNameNS("*", tag));
/** Text of a shared or inline string, without the phonetic hints. */
const textOf = (n: Element) => all(n, "t").filter(t => t.parentElement?.localName !== "rPh").map(t => t.textContent ?? "").join("");

async function readXlsx(bytes: Uint8Array): Promise<{ row: number; cells: Row }[]> {
    const get = await unzip(bytes);
    const xml = async (name: string) => {
        const t = await get(name);
        return t === null ? null : new DOMParser().parseFromString(t, "application/xml");
    };
    const book = await xml("xl/workbook.xml"), rels = await xml("xl/_rels/workbook.xml.rels");
    if (!book || !rels) throw new Error("This is not an Excel workbook (.xlsx).");
    const visible = all(book, "sheet").find(s => !s.getAttribute("state") || s.getAttribute("state") === "visible");
    const rid = visible && Array.from(visible.attributes).find(a => a.localName === "id")?.value;
    const target = all(rels, "Relationship").find(r => r.getAttribute("Id") === rid)?.getAttribute("Target") ?? "worksheets/sheet1.xml";
    const sheet = await xml(target.startsWith("/") ? target.slice(1) : `xl/${target}`);
    if (!sheet) throw new Error("The workbook has no sheet to read.");
    const strings = await xml("xl/sharedStrings.xml");
    const shared = strings ? all(strings, "si").map(textOf) : [];
    let last = 0;
    return all(sheet, "row").map(r => {
        last = Number(r.getAttribute("r")) || last + 1;
        const cells: Row = [];
        for (const c of all(r, "c")) {
            const letters = /^[A-Z]+/.exec(c.getAttribute("r") ?? "")?.[0];
            const col = letters ? [...letters].reduce((n, l) => n * 26 + l.charCodeAt(0) - 64, 0) - 1 : cells.length;
            if (col > 200) continue;
            while (cells.length < col) cells.push("");
            const value = all(c, "v")[0]?.textContent ?? "", type = c.getAttribute("t");
            cells[col] = type === "s" ? shared[Number(value)] ?? ""
                : type === "inlineStr" ? textOf(c)
                : type === "b" ? (value === "1" ? "yes" : "no")
                : type === "e" ? ""
                : type === "str" || value === "" ? value
                : plain(value);
        }
        return { row: last, cells };
    });
}

/** 8.9000000000000004 → 8.9, 7.4245E4 → 74245 */
function plain(v: string): string {
    const n = Number(v);
    if (!Number.isFinite(n)) return v;
    if (Number.isInteger(n) && Math.abs(n) < 1e15) return n.toFixed(0);
    const s = String(Number(n.toPrecision(15)));
    return s.includes("e") ? n.toFixed(12).replace(/0+$/, "") : s;
}

// ── Writing ─────────────────────────────────────────────────────────────────

type Cell = string | number | null | undefined;
const esc = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

let crcTable: Uint32Array | null = null;
function crc32(b: Uint8Array): number {
    crcTable ??= Uint32Array.from({ length: 256 }, (_, n) => {
        for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
        return n >>> 0;
    });
    let c = 0xffffffff;
    for (let i = 0; i < b.length; i++) c = crcTable[(c ^ b[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
}

function zip(files: [string, string][]): Blob {
    const enc = new TextEncoder(), parts: Uint8Array[] = [], central: Uint8Array[] = [];
    let at = 0;
    for (const [name, content] of files) {
        const n = enc.encode(name), d = enc.encode(content);
        const head = (size: number, sig: number, shift: number) => {
            const h = new Uint8Array(size + n.length), v = new DataView(h.buffer);
            v.setUint32(0, sig, true);
            v.setUint16(4, 20, true);
            if (shift) v.setUint16(6, 20, true);
            v.setUint16(6 + shift, 0x0800, true);
            v.setUint16(12 + shift, 0x5c21, true); // 2026-01-01
            v.setUint32(14 + shift, crc32(d), true);
            v.setUint32(18 + shift, d.length, true);
            v.setUint32(22 + shift, d.length, true);
            v.setUint16(26 + shift, n.length, true);
            h.set(n, size);
            return { h, v };
        };
        const local = head(30, 0x04034b50, 0).h, c = head(46, 0x02014b50, 2);
        c.v.setUint32(42, at, true);
        parts.push(local, d);
        central.push(c.h);
        at += local.length + d.length;
    }
    const size = central.reduce((s, c) => s + c.length, 0), end = new Uint8Array(22), v = new DataView(end.buffer);
    v.setUint32(0, 0x06054b50, true);
    v.setUint16(8, files.length, true);
    v.setUint16(10, files.length, true);
    v.setUint32(12, size, true);
    v.setUint32(16, at, true);
    return new Blob([...parts, ...central, end] as BlobPart[], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}

const column = (i: number): string => (i >= 26 ? column(Math.floor(i / 26) - 1) : "") + String.fromCharCode(65 + (i % 26));

/** Text cells stay text, so Excel does not drop the zeros of 00123. */
export function xlsxBlob(headers: string[], rows: Cell[][], sheet = "Sheet1", widths: number[] = []): Blob {
    const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
    const M = "http://schemas.openxmlformats.org/spreadsheetml/2006/main", R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
    const P = "http://schemas.openxmlformats.org/package/2006", T = "application/vnd.openxmlformats-officedocument.spreadsheetml";
    const cell = (v: Cell, r: number, c: number, head: boolean) => {
        const ref = `${column(c)}${r}`;
        if (v === null || v === undefined || v === "") return "";
        return typeof v === "number" ? `<c r="${ref}"><v>${v}</v></c>`
            : `<c r="${ref}" s="${head ? 1 : 2}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
    };
    const body = [headers as Cell[], ...rows].map((r, i) => `<row r="${i + 1}">${r.map((v, c) => cell(v, i + 1, c, i === 0)).join("")}</row>`).join("");
    return zip([
        ["[Content_Types].xml", `${X}<Types xmlns="${P}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${T}.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${T}.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="${T}.styles+xml"/></Types>`],
        ["_rels/.rels", `${X}<Relationships xmlns="${P}/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
        ["xl/workbook.xml", `${X}<workbook xmlns="${M}" xmlns:r="${R}"><sheets><sheet name="${esc(sheet)}" sheetId="1" r:id="rId1"/></sheets></workbook>`],
        ["xl/_rels/workbook.xml.rels", `${X}<Relationships xmlns="${P}/relationships"><Relationship Id="rId1" Type="${R}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${R}/styles" Target="styles.xml"/></Relationships>`],
        ["xl/styles.xml", `${X}<styleSheet xmlns="${M}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="3"><xf/><xf fontId="1" applyFont="1"/><xf numFmtId="49" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`],
        ["xl/worksheets/sheet1.xml", `${X}<worksheet xmlns="${M}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${headers.map((_, i) => `<col min="${i + 1}" max="${i + 1}" width="${widths[i] ?? 16}" customWidth="1"/>`).join("")}</cols><sheetData>${body}</sheetData></worksheet>`],
    ]);
}

/** Semicolons and decimal commas, as Excel in Greece expects. */
export function csvBlob(headers: string[], rows: Cell[][]): Blob {
    const cell = (v: Cell) => {
        const s = v === null || v === undefined ? "" : typeof v === "number" ? String(v).replace(".", ",") : v;
        return /[";\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    return new Blob(["\ufeff" + [headers as Cell[], ...rows].map(r => r.map(cell).join(";")).join("\r\n")], { type: "text/csv;charset=utf-8" });
}

export function download(blob: Blob, name: string) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
export const today = () => new Date().toLocaleDateString("sv-SE");

// ── Which column is what ────────────────────────────────────────────────────

const bare = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/ς/g, "σ").replace(/\./g, "").replace(/[^\p{L}\p{N}%]+/gu, " ").trim();

/** Best column per field: an equal heading first, then one that contains the name. */
export function guessColumns<K extends string>(headers: string[], names: Record<K, string[]>): Partial<Record<K, number>> {
    const heads = headers.map(bare), out: Partial<Record<K, number>> = {}, taken = new Set<number>();
    const keys = Object.keys(names) as K[];
    for (const test of [(h: string, n: string) => h === n, (h: string, n: string) => ` ${h} `.includes(` ${n} `)])
        for (const k of keys) {
            if (out[k] !== undefined) continue;
            for (const n of names[k]) {
                const i = heads.findIndex((h, j) => !taken.has(j) && !!h && test(h, bare(n)));
                if (i >= 0) { out[k] = i; taken.add(i); break; }
            }
        }
    return out;
}
