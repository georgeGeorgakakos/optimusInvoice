/**
 * productMatching.ts — which of our products is this invoice line?
 *
 * Pure functions, no database. In order of trust:
 *   known         this supplier's code (or, without a code, this description) was
 *                 chosen before                                        up to 100
 *   rule          a rule learned from earlier choices gives a code we have  ≤ 98
 *   same_code     the supplier prints our own code                          ≤ 95
 *   similar_code  one code contains the other, or one character differs     ≤ 85
 *   description   the words are alike                                       ≤ 85
 *   elsewhere     the same item, chosen at another location (productMeaning.ts)  ≤ 88
 *   meaning       other words with the same meaning (productMeaning.ts)      ≤ 89
 *
 * Alike is not the same: with the default limit (90) similar codes and descriptions are
 * only ever suggestions. The last two are suggestions with any limit. Every result says why, in words a clerk can check.
 */

export type MatchMethod = "known" | "rule" | "same_code" | "similar_code" | "description" | "meaning" | "elsewhere";

export interface CatalogProduct {
    erpCode: string;
    description: string | null;
    active?: number | null;
}
export interface KnownPair {
    id: number;
    supplierCode: string;
    erpCode: string;
    description: string | null;
}
export const RULE_TYPES = [
    "prefix_addition", "suffix_addition", "prefix_removal", "suffix_removal",
    "separator_removal", "character_replacement", "regex_pattern",
] as const;
export type RuleType = (typeof RULE_TYPES)[number];
export interface Rule {
    id?: number;
    ruleType: RuleType;
    /** The text to add or remove; "old => new" for the two replacing types. */
    pattern: string;
    confidence: number;
}
export interface Suggestion {
    erpCode: string;
    description: string;
    confidence: number;
    method: MatchMethod;
    reason: string;
    mappingId?: number;
    ruleId?: number;
    /** Sizes that are the same, and those that are not (shared/measures.ts). */
    fits?: string[];
    differs?: { asked: string; has: string }[];
    /** The price on this invoice beside what was paid before. */
    price?: "usual" | "higher" | "lower" | null;
}
export interface MatchSettings {
    autoAccept: number;
    minConfidence: number;
    maxSuggestions: number;
    methods: string[];
    /** Also suggest by meaning, and what other locations chose. */
    meaning: boolean;
    /** Remember choices and learn from them. */
    learn: boolean;
    /** Different products a rule must explain before it is used. */
    learnAfter: number;
}
export const DEFAULT_MATCH_SETTINGS: MatchSettings = {
    autoAccept: 90, minConfidence: 30, maxSuggestions: 5,
    methods: ["exact", "fuzzy", "tfidf", "pattern"], meaning: true, learn: true, learnAfter: 3,
};

// ── Text ────────────────────────────────────────────────────────────────────

// Capital letters that look the same in Greek and Latin. Invoices mix them.
const LOOKALIKE: Record<string, string> = {
    Α: "A", Β: "B", Ε: "E", Ζ: "Z", Η: "H", Ι: "I", Κ: "K", Μ: "M", Ν: "N", Ο: "O", Ρ: "P", Τ: "T", Υ: "Y", Χ: "X",
};
const fold = (s: string) =>
    s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[Α-Ω]/g, c => LOOKALIKE[c] ?? c);

export const normCode = (s: string | null | undefined) => fold(String(s ?? "")).trim().replace(/\s+/g, " ");
/** The code without separators: 317-74245 → 31774245. */
export const codeKey = (s: string | null | undefined) => normCode(s).replace(/[\s\-_./\\]/g, "");
export const words = (s: string | null | undefined) => fold(String(s ?? "")).match(/[\p{L}\p{N}]+/gu) ?? [];
export const normText = (s: string | null | undefined) => words(s).join(" ");

function trigrams(s: string): Set<string> {
    const t = ` ${normText(s)} `, out = new Set<string>();
    for (let i = 0; i + 3 <= t.length; i++) out.add(t.slice(i, i + 3));
    return out;
}

// ── Rules ───────────────────────────────────────────────────────────────────

/** Applies a rule to a supplier code, or null when it does not apply. */
export function applyRule(rule: Pick<Rule, "ruleType" | "pattern">, code: string): string | null {
    const c = normCode(code);
    if (!c) return null;
    const p = rule.pattern;
    const [from, to = ""] = p.split(" => ").map(x => normCode(x));
    let out: string | null = null;
    switch (rule.ruleType) {
        case "prefix_addition": out = normCode(p) + c; break;
        case "suffix_addition": out = c + normCode(p); break;
        case "prefix_removal": out = c.startsWith(normCode(p)) ? c.slice(normCode(p).length) : null; break;
        case "suffix_removal": out = c.endsWith(normCode(p)) ? c.slice(0, -normCode(p).length) : null; break;
        case "separator_removal": out = codeKey(c); break;
        case "character_replacement": out = from && c.includes(from) ? c.split(from).join(to) : null; break;
        case "regex_pattern": out = from && c.startsWith(from) ? to + c.slice(from.length) : null; break; // start => new start
    }
    return out && out !== c ? out : null;
}

export function describeRule(rule: Pick<Rule, "ruleType" | "pattern">): string {
    const [from, to = ""] = rule.pattern.split(" => ");
    switch (rule.ruleType) {
        case "prefix_addition": return `Put ${rule.pattern} in front`;
        case "suffix_addition": return `Put ${rule.pattern} at the end`;
        case "prefix_removal": return `Remove ${rule.pattern} from the front`;
        case "suffix_removal": return `Remove ${rule.pattern} from the end`;
        case "separator_removal": return "Remove spaces, dashes and dots";
        case "character_replacement": return `Replace ${from} with ${to || "nothing"}`;
        case "regex_pattern": return `Replace ${from} at the front with ${to || "nothing"}`;
    }
}

/** Every single step that turns one code into the other. */
function explain(code: string, erp: string): Rule[] {
    const c = normCode(code), e = normCode(erp), out: Rule[] = [];
    if (!c || !e || c === e) return out;
    const add = (ruleType: RuleType, pattern: string) => {
        if (applyRule({ ruleType, pattern }, c) === e) out.push({ ruleType, pattern, confidence: 0 });
    };
    if (e.endsWith(c)) add("prefix_addition", e.slice(0, -c.length));
    if (e.startsWith(c)) add("suffix_addition", e.slice(c.length));
    if (c.endsWith(e)) add("prefix_removal", c.slice(0, -e.length));
    if (c.startsWith(e)) add("suffix_removal", c.slice(e.length));
    add("separator_removal", "- . / space");
    if (c.length === e.length) {
        const i = [...c].findIndex((ch, k) => ch !== e[k]);
        if (!/[\p{L}\p{N}]/u.test(c[i])) add("character_replacement", `${c[i]} => ${e[i]}`);
    }
    // AB74245 → 317-74245: same end, different start.
    let n = 0;
    while (n < c.length && n < e.length && c[c.length - 1 - n] === e[e.length - 1 - n]) n++;
    // Take digits off the shared end until the start is not cut inside a number.
    while (n > 0 && /\d/.test(c[c.length - n]) && /\d/.test(c[c.length - n - 1] ?? "")) n--;
    if (n >= 3 && n < c.length && n < e.length) add("regex_pattern", `${c.slice(0, -n)} => ${e.slice(0, -n)}`);
    return out;
}

/**
 * Rules that explain at least `minExamples` different choices of one supplier.
 * A choice speaks against a rule only when the rule gives another product that
 * really is in the list; otherwise the rule would not have been used.
 */
export function learnRules(
    pairs: { supplierCode: string; erpCode: string }[],
    productCodes: Set<string>,
    minExamples: number
): (Rule & { examples: { from: string; to: string }[] })[] {
    const candidates = new Map<string, Rule>();
    const seen = new Map<string, { supplierCode: string; erpCode: string }>();
    for (const p of pairs) if (normCode(p.supplierCode)) seen.set(normCode(p.supplierCode), p);
    const unique = [...seen.values()];
    for (const p of unique)
        for (const r of explain(p.supplierCode, p.erpCode)) candidates.set(`${r.ruleType}|${r.pattern}`, r);

    const out: (Rule & { examples: { from: string; to: string }[] })[] = [];
    for (const r of candidates.values()) {
        const right: { from: string; to: string }[] = [];
        let wrong = 0;
        for (const p of unique) {
            const got = applyRule(r, p.supplierCode);
            if (got === null) continue;
            if (got === normCode(p.erpCode)) right.push({ from: p.supplierCode, to: p.erpCode });
            else if (productCodes.has(got)) wrong++;
        }
        if (right.length < Math.max(1, minExamples)) continue;
        const confidence = Math.round((100 * right.length) / (right.length + wrong) - 15 / right.length);
        if (confidence >= 60) out.push({ ...r, confidence: Math.min(98, confidence), examples: right.slice(-10) });
    }
    return out.sort((a, b) => b.confidence - a.confidence);
}

// ── Matching ────────────────────────────────────────────────────────────────

function oneEdit(a: string, b: string): boolean {
    if (Math.abs(a.length - b.length) > 1) return false;
    let i = 0, j = 0, edits = 0;
    while (i < a.length && j < b.length) {
        if (a[i] === b[j]) { i++; j++; continue; }
        if (++edits > 1) return false;
        if (a.length >= b.length) i++;
        if (b.length >= a.length) j++;
    }
    return edits + (a.length - i) + (b.length - j) <= 1;
}

export class Matcher {
    private byCode = new Map<string, CatalogProduct>();
    private keys: { key: string; p: CatalogProduct }[] = [];
    private vectors: { p: CatalogProduct; tokens: string[]; norm: number; tri?: Set<string> }[] = [];
    private byToken = new Map<string, number[]>();
    private maxIdf = 1;

    constructor(all: CatalogProduct[]) {
        const products = all.filter(p => p.active !== 0);
        for (const p of products) {
            this.byCode.set(normCode(p.erpCode), p);
            this.keys.push({ key: codeKey(p.erpCode), p });
            const tokens = [...new Set(words(p.description))];
            if (!tokens.length) continue;
            const n = this.vectors.push({ p, tokens, norm: 0 }) - 1;
            for (const t of tokens) this.byToken.get(t)?.push(n) ?? this.byToken.set(t, [n]);
        }
        this.maxIdf = Math.log(1 + this.vectors.length) + 1;
        for (const v of this.vectors) v.norm = Math.sqrt(v.tokens.reduce((s, t) => s + this.idf(t) ** 2, 0));
    }

    get codes(): Set<string> { return new Set(this.byCode.keys()); }
    find(erpCode: string) { return this.byCode.get(normCode(erpCode)); }

    private idf(t: string) {
        const n = this.byToken.get(t)?.length;
        return n ? Math.log((1 + this.vectors.length) / n) + 1 : this.maxIdf;
    }

    /** 0–1. Words count more when few products have them; other sizes (50W, 100W) count against. */
    private likeness(query: string[], qNorm: number, qTri: Set<string>, v: (typeof this.vectors)[number]) {
        const set = new Set(v.tokens);
        const dot = query.reduce((s, t) => s + (set.has(t) ? this.idf(t) ** 2 : 0), 0);
        v.tri ??= trigrams(v.p.description ?? "");
        let common = 0;
        for (const g of qTri) if (v.tri.has(g)) common++;
        let sim = 0.6 * (dot / (qNorm * v.norm || 1)) + 0.4 * ((2 * common) / (qTri.size + v.tri.size || 1));
        const a = query.filter(t => /\d/.test(t)), b = v.tokens.filter(t => /\d/.test(t));
        if (a.length && b.length && !a.some(t => b.includes(t))) sim *= 0.7;
        return sim;
    }

    private query(description: string) {
        const tokens = [...new Set(words(description))];
        return {
            tokens, tri: trigrams(description),
            norm: Math.sqrt(tokens.reduce((s, t) => s + this.idf(t) ** 2, 0)),
        };
    }

    match(
        line: { code?: string | null; description?: string | null },
        known: KnownPair[],
        rules: Rule[],
        settings: MatchSettings = DEFAULT_MATCH_SETTINGS
    ): Suggestion[] {
        const code = normCode(line.code), key = codeKey(line.code), text = normText(line.description);
        const on = (m: string) => settings.methods.includes(m);
        const best = new Map<string, Suggestion>();
        const q = this.query(line.description ?? "");
        const simCache = new Map<CatalogProduct, number>();
        for (const n of new Set(q.tokens.flatMap(t => this.byToken.get(t) ?? [])))
            simCache.set(this.vectors[n].p, this.likeness(q.tokens, q.norm, q.tri, this.vectors[n]));
        const sim = (p: CatalogProduct) => simCache.get(p) ?? 0;
        const comparable = (p: CatalogProduct) => !!text && !!normText(p.description);
        const put = (p: CatalogProduct, method: MatchMethod, confidence: number, reason: string, more: Partial<Suggestion> = {}) => {
            const c = Math.round(confidence), k = normCode(p.erpCode);
            if ((best.get(k)?.confidence ?? -1) < c)
                best.set(k, { erpCode: p.erpCode, description: p.description ?? "", confidence: c, method, reason, ...more });
        };

        if (on("exact")) {
            // Without a code, the description itself is what the supplier repeats.
            const same = known.filter(m => code ? normCode(m.supplierCode) === code
                : !normCode(m.supplierCode) && !!text && normText(m.description) === text);
            const loose = !same.length && key.length >= 4
                ? known.filter(m => codeKey(m.supplierCode) === key) : [];
            for (const m of [...same, ...(new Set(loose.map(x => x.erpCode)).size === 1 ? loose : [])]) {
                const p = this.find(m.erpCode);
                if (!p) continue; // removed from the list or switched off
                const before = words(m.description);
                const changed = !!code && !!text && before.length > 0 && !before.some(t => q.tokens.includes(t));
                put(p, "known", changed ? 80 : same.length ? 100 : 95,
                    changed ? "Chosen before for this code, but the description is now different"
                        : code ? "Chosen before for this supplier code" : "Chosen before for this description",
                    { mappingId: m.id });
            }
        }
        if (on("pattern")) for (const r of rules) {
            const got = applyRule(r, code), p = got && this.byCode.get(got);
            if (!p) continue;
            const odd = comparable(p) && sim(p) < 0.1;
            put(p, "rule", odd ? Math.min(80, r.confidence) : r.confidence,
                `Learned rule: ${describeRule(r).toLowerCase()}${odd ? " (the descriptions differ)" : ""}`, { ruleId: r.id });
        }
        if (on("exact") && code) {
            const p = this.byCode.get(code);
            if (p) {
                const alike = comparable(p) ? sim(p) >= 0.3 : false;
                put(p, "same_code", alike ? 95 : code.length < 4 ? 50 : comparable(p) ? 70 : 80,
                    alike ? "Same code and a similar description" : "Same code as ours. Check the description");
            }
        }
        if (on("fuzzy") && key.length >= 4) for (const { key: k, p } of this.keys) {
            if (k === key || k.length < 4) {
                if (k === key) put(p, "similar_code", 70 + 15 * sim(p), "Same code, written differently");
                continue;
            }
            const inside = k.includes(key) || key.includes(k);
            if (inside) put(p, "similar_code", 55 + 10 * (Math.min(k.length, key.length) / Math.max(k.length, key.length)) + 20 * sim(p), "One code contains the other");
            else if (key.length >= 6 && oneEdit(k, key)) put(p, "similar_code", 45 + 30 * sim(p), "One character differs");
        }
        if (on("tfidf")) for (const [p, s] of simCache)
            if (s >= 0.25) put(p, "description", 85 * s, "Similar description");

        return [...best.values()]
            .filter(s => s.confidence >= settings.minConfidence)
            .sort((a, b) => b.confidence - a.confidence || a.erpCode.localeCompare(b.erpCode))
            .slice(0, settings.maxSuggestions);
    }
}

/** The one to accept without asking, or null. Two equally good answers are a question. */
export function autoPick(s: Suggestion[], settings: MatchSettings): Suggestion | null {
    const [a, b] = s;
    // To mean the same is no proof, and neither is the choice of somebody else.
    return a && a.method !== "meaning" && a.method !== "elsewhere" && a.confidence >= settings.autoAccept && (!b || b.confidence < a.confidence) ? a : null;
}
