/**
 * measures.ts — sizes, weights and numbers in a product description
 *
 * To a language model, "paper A3" and "paper A4" mean almost the same. So the search by meaning
 * finds the product, and this file checks what is printed: A4 = A4, 1 kg = 1000 g, 100 W ≠ 50 W.
 */
import { plain } from "./search";

/** Greek and Latin spellings after plain(): capitals, no accents, one letter for those that look the same. */
const UNITS: [string, string, number][] = [
    ["KILOS?|KGS?|KGR|KIΛ[AO]|KIΛ|KIΛOY", "weight", 1000], ["GRAMS?|GRS?|GMS?|G|ΓPAMMAPIA|ΓPAM|ΓP", "weight", 1], ["MGR?", "weight", 0.001],
    ["ML|MΛ", "volume", 1], ["CL", "volume", 10], ["LITERS?|LITRES?|LTRS?|LIT|LT|L|ΛITPA|ΛITPO|ΛITPΩN|ΛIT|ΛT|Λ", "volume", 1000],
    ["KW", "power", 1000], ["WATTS?|W", "power", 1], ["VOLTS?|V", "voltage", 1], ["MAH", "battery", 1],
    ["TB", "storage", 1000], ["GB", "storage", 1], ["MB", "storage", 0.001],
    ["MM|XIΛ|XΛΣT", "length", 1], ["CM|EKAT|EK", "length", 10], ["METERS?|METRES?|METPA|MTRS?|MT|M", "length", 1000], ["INCH(?:ES)?|INTΣEΣ|\"|''|″", "inches", 1],
    ["PCS|PIECES?|TEMAXIA|TEMAXIΩN|TEM|TMX|SHEETS?|ΦYΛΛA|ΦYΛΛΩN|ΦYΛ|Φ", "count", 1],
];
const MEASURE = new RegExp(`(?<![\\p{N}.,])(\\d+(?:[.,]\\d+)?)\\s*-?(${UNITS.map(u => u[0]).join("|")})(?![\\p{L}\\p{N}])`, "gu");
const OF = UNITS.map(([names, kind, factor]) => ({ test: new RegExp(`^(?:${names})$`, "u"), kind, factor }));

export interface Measure { kind: string; value: string; /** As printed. */ text: string }

export function measures(description: string | null | undefined): Measure[] {
    const original = (description ?? "").normalize("NFC"), out: Measure[] = [];
    // One capital letter for one letter, so that a place in `t` is the same place in the original.
    const t = [...original].map(c => { const p = plain(c); return p.length === 1 ? p : c.length === 1 ? (p[0] ?? " ") : " "; }).join("");
    let rest = t;
    const take = (re: RegExp, make: (m: RegExpExecArray) => { kind: string; value: string } | null) => {
        re.lastIndex = 0;
        for (let m: RegExpExecArray | null; (m = re.exec(rest)); ) {
            const got = make(m);
            if (!got) continue;
            out.push({ ...got, text: original.slice(m.index, m.index + m[0].length).trim() });
            rest = rest.slice(0, m.index) + " ".repeat(m[0].length) + rest.slice(m.index + m[0].length);
        }
    };
    take(/(?<![\p{L}\p{N}])([AB])\s?([0-9])(?![\p{L}\p{N}])/gu, m => ({ kind: "paper", value: m[1] + m[2] }));
    take(/(?<![\p{L}\p{N}])\d+(?:[.,]\d+)?(?:\s?[X×*]\s?\d+(?:[.,]\d+)?)+/gu, m => ({ kind: "size", value: m[0].replace(/\s/g, "").replace(/[×*]/g, "X").replace(/,/g, ".") }));
    take(MEASURE, m => {
        const u = OF.find(x => x.test.test(m[2])), n = Number(m[1].replace(",", "."));
        return u ? { kind: u.kind, value: String(Math.round(n * u.factor * 1000) / 1000) } : null;
    });
    take(/(?<![\p{L}\p{N}])(?=[\p{L}\p{N}]*\d)[\p{L}\p{N}]{3,}(?![\p{L}\p{N}])/gu, m => ({ kind: "number", value: m[0] }));
    return out;
}

export interface Fit { fits: string[]; differs: { asked: string; has: string }[]; /** 1 = nothing speaks against it. */ factor: number }

/** Compares only what both texts say. A size that one of them leaves out proves nothing. */
export function fit(asked: string | null | undefined, product: string | null | undefined): Fit {
    const a = measures(asked), b = measures(product), out: Fit = { fits: [], differs: [], factor: 1 };
    for (const kind of new Set(a.map(m => m.kind))) {
        const x = a.filter(m => m.kind === kind), y = b.filter(m => m.kind === kind);
        if (!y.length) continue;
        const same = x.filter(m => y.some(n => n.value === m.value));
        if (same.length) { out.fits.push(...same.map(m => m.text)); continue; }
        out.differs.push({ asked: x[0].text, has: y[0].text });
        out.factor *= kind === "number" ? 0.85 : 0.75;
    }
    out.fits = [...new Set(out.fits)];
    return out;
}
