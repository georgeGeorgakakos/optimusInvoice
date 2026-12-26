/**
 * search.ts — finds invoices by words, numbers, amounts and dates. Shared by server and tests.
 *
 *   Every word must be found, in any order and in any field. Accents, capitals and letters that
 *   look the same (Greek Α, Latin A) make no difference. The start of a word is enough; an amount,
 *   a date or a short number must be the same.
 *
 * What the words do not find, the meaning can (server/searchIndex.ts). `parts` says which words a
 * search by meaning may replace: "paper 2026" can find "χαρτί", but only in 2026.
 */
export const FIELDS = { number: "Number", mark: "ΜΑΡΚ", supplier: "Supplier", customer: "Customer", vat: "ΑΦΜ", line: "Line", code: "Product code", amount: "Amount", date: "Date", location: "Location", file: "File", status: "Status", uploader: "Uploaded by" } as const;
export type FieldKey = keyof typeof FIELDS;

export interface SearchLine { n: number; code: string | null; erpCode: string | null; description: string | null }
export interface SearchDoc {
    number: string | null; mark: string | null; supplier: string | null; customer: string | null; vats: string[]; date: string | null; amounts: number[];
    location: string | null; file: string | null; status: string | null; uploader: string | null; lines: SearchLine[];
}
export interface Reason { field: FieldKey; text: string; /** Number of the line, for "line" and "code". */ line?: number }

const LOOK: Record<string, string> = { Α: "A", Β: "B", Ε: "E", Ζ: "Z", Η: "H", Ι: "I", Κ: "K", Μ: "M", Ν: "N", Ο: "O", Ρ: "P", Τ: "T", Υ: "Y", Χ: "X" };
/** Without accents, in capitals, and with one letter for those that look the same. */
export const plain = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[Α-Ω]/g, c => LOOK[c] ?? c);
const pieces = (t: string) => plain(t).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const joined = (t: string) => pieces(t).join("");

interface Term {
    raw: string; words: string[]; whole: string; /** Has a digit: it must be found as it is. */ digits: boolean;
    amount: { value: number; exact: boolean } | null; day: string | null;
}
const two = (n: string) => n.padStart(2, "0");

function term(raw: string): Term {
    const t = raw.replace(/^[€$£(]+|[€$£),;:!?]+$/g, "");
    let day: string | null = null, m: RegExpExecArray | null;
    if ((m = /^(\d{1,2})[./-](\d{1,2})[./-](20\d{2}|\d{2})$/.exec(t)) && +m[1] <= 31 && +m[2] <= 12) day = `${m[3].length === 2 ? "20" + m[3] : m[3]}-${two(m[2])}-${two(m[1])}`;
    else if ((m = /^(20\d{2})-(\d{1,2})-(\d{1,2})$/.exec(t))) day = `${m[1]}-${two(m[2])}-${two(m[3])}`;
    else if ((m = /^(\d{1,2})[./-](20\d{2})$/.exec(t)) && +m[1] >= 1 && +m[1] <= 12) day = `${m[2]}-${two(m[1])}`;
    else if (/^20\d{2}$/.test(t)) day = t;
    let amount: Term["amount"] = null;
    if (/^\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?$|^\d+(?:[.,]\d{1,2})?$/.test(t)) {
        const cents = /[.,](\d{1,2})$/.exec(t);
        amount = { value: Number(`${(cents ? t.slice(0, cents.index) : t).replace(/[.,]/g, "")}.${cents?.[1] ?? 0}`), exact: !!cents };
    }
    // Greek words change their end: "Γεωργακάκου" is "Γεωργακάκος".
    const greek = /[\u0370-\u03ff\u1f00-\u1fff]/.test(t), words = pieces(t).map(w => (greek && w.length > 5 && !/\d/.test(w) ? w.slice(0, -2) : w));
    return { raw: t, words, whole: joined(t), digits: /\d/.test(t), amount, day };
}

/** The parts of a search. An empty list finds nothing. */
export const terms = (query: string): Term[] => query.slice(0, 200).split(/\s+/).map(term).filter(t => t.words.length).slice(0, 12);

/** Every piece of the term starts a word of the text, a number is the same. */
function inText(t: Term, text: string | null, own?: string[]): boolean {
    if (!text) return false;
    const have = own ?? pieces(text);
    return t.words.every(w => have.some(h => h === w || (/\d/.test(w) ? /\D/.test(w) && w.length > 2 && h.startsWith(w) : (w.length > 1 && h.startsWith(w)))));
}
/** A code or a number: the same, or its start when that is long enough to mean something. */
function isCode(t: Term, code: string | null, piece = false): boolean {
    if (!code) return false;
    const c = joined(code);
    return !!c && (c === t.whole || (piece || t.whole.length > 2) && pieces(code).includes(t.whole) || t.whole.length >= 4 && t.digits && c.startsWith(t.whole));
}
const euro = (n: number) => n.toLocaleString("el-GR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Where one term is found, best place first. */
function places(t: Term, d: SearchDoc): Reason[] {
    const out: Reason[] = [], add = (field: FieldKey, text: string, line?: number) => out.push(line === undefined ? { field, text } : { field, text, line });
    if (isCode(t, d.number, true) || d.number && !t.digits && t.whole.length === 1 && pieces(d.number).includes(t.whole)) add("number", d.number!);
    if (t.digits && isCode(t, d.mark)) add("mark", d.mark!);
    for (const v of d.vats) if (t.digits && isCode(t, v)) add("vat", v);
    if (inText(t, d.supplier)) add("supplier", d.supplier!);
    if (inText(t, d.customer)) add("customer", d.customer!);
    for (const l of d.lines) {
        const code = [l.code, l.erpCode].find(c => isCode(t, c));
        if (code) add("code", code, l.n);
        else if (inText(t, l.description)) add("line", l.description!, l.n);
    }
    if (t.day && d.date?.startsWith(t.day)) add("date", d.date);
    if (t.amount) for (const a of d.amounts) if (t.amount.exact ? Math.abs(Math.abs(a) - t.amount.value) < 0.005 : t.amount.value >= 100 ? Math.trunc(Math.abs(a)) === t.amount.value : Math.abs(a) === t.amount.value) { add("amount", euro(a)); break; }
    if (inText(t, d.location)) add("location", d.location!);
    if (d.file && t.whole.length > 2 && joined(d.file).includes(t.whole)) add("file", d.file);
    if (inText(t, d.status)) add("status", d.status!);
    if (inText(t, d.uploader)) add("uploader", d.uploader!);
    return out;
}
const WEIGHT: Record<FieldKey, number> = { number: 9, mark: 9, vat: 7, supplier: 6, code: 6, line: 5, customer: 4, amount: 5, date: 3, location: 3, file: 2, status: 1, uploader: 1 };

/** Null when a term is missing. A line that has more of the words comes first. */
export function match(query: Term[], d: SearchDoc): { score: number; why: Reason[] } | null {
    if (!query.length) return null;
    const found: Reason[][] = [];
    for (const t of query) { const p = places(t, d); if (!p.length) return null; found.push(p); }
    const perLine = new Map<number, number>();
    for (const p of found) for (const n of new Set(p.flatMap(r => (r.line === undefined ? [] : [r.line])))) perLine.set(n, (perLine.get(n) ?? 0) + 1);
    const why: Reason[] = [];
    let score = 0;
    for (const p of found) {
        const best = p.reduce((a, b) => (WEIGHT[b.field] + (perLine.get(b.line ?? -1) ?? 0) / 10 > WEIGHT[a.field] + (perLine.get(a.line ?? -1) ?? 0) / 10 ? b : a));
        score += WEIGHT[best.field];
        if (!why.some(r => r.field === best.field && r.line === best.line && r.text === best.text)) why.push(best);
    }
    return { score: score / query.length, why: why.sort((a, b) => WEIGHT[b.field] - WEIGHT[a.field]) };
}

/**
 * What the search by meaning gets. Numbers, dates and the names of companies and locations must
 * still be found as they are (`fixed`); the other words are compared by their meaning (`free`).
 */
export function parts(query: Term[], docs: SearchDoc[]): { fixed: Term[]; free: string } {
    const fixed: Term[] = [], free: string[] = [];
    for (const t of query) {
        const named = docs.some(d => inText(t, d.supplier) || inText(t, d.location));
        // "Α4" and "80gr" say something about a product. "1512" and "26/01/2026" do not.
        const product = !t.digits || /\p{L}/u.test(t.raw) && !docs.some(d => isCode(t, d.number));
        if (named || !product) fixed.push(t); else free.push(t.raw);
    }
    const text = free.join(" ");
    return { fixed, free: text.replace(/[^\p{L}]/gu, "").length > 2 ? text : "" };
}
