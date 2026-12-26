/**
 * ask.ts — a question about invoices, as a plan. Shared by the server and the page.
 *
 *   understand()   reads the question with rules, in Greek and English. No model
 *   checkPlan()    accepts only what the app can calculate, whoever wrote the plan
 *
 * The plan is shown with every answer and can be changed, so a misunderstood question is
 * seen and corrected.
 */
export const WHAT = { sum: "Total amount", count: "Number of invoices", average: "Average invoice", quantity: "Units bought", list: "List of invoices", prices: "Price of a product", price_changes: "Prices that changed" } as const;
export const AMOUNT = { net: "Without VAT", vat: "Only VAT", total: "With VAT" } as const;
export const BY = { none: "Not divided", month: "By month", supplier: "By supplier", product: "By product", location: "By location" } as const;
export const STATUS = { any: "All read invoices", approved: "Only approved", open: "Not approved yet" } as const;
export interface Plan {
    what: keyof typeof WHAT; amount: keyof typeof AMOUNT; by: keyof typeof BY; status: keyof typeof STATUS;
    supplier: string | null; product: string | null; location: string | null; from: string | null; to: string | null;
    min: number | null; max: number | null; olderThan: number | null; limit: number | null; /** By amount, or for a list also by date. */ order: "most" | "least" | "newest" | "oldest";
}
export const EMPTY: Plan = { what: "sum", amount: "net", by: "none", status: "any", supplier: null, product: null, location: null, from: null, to: null, min: null, max: null, olderThan: null, limit: null, order: "most" };

const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v);
const text = (v: unknown, max = 120) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const pick = <T extends object>(v: unknown, of: T, other: keyof T): keyof T => (typeof v === "string" && Object.prototype.hasOwnProperty.call(of, v) ? (v as keyof T) : other);

export function checkPlan(raw: unknown, suppliers: string[], locations: string[] = []): Plan {
    const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    let [from, to] = [isDay(r.from) ? r.from : null, isDay(r.to) ? r.to : null];
    if (from && to && from > to) [from, to] = [to, from];
    const plan: Plan = {
        what: pick(r.what, WHAT, "sum"), amount: pick(r.amount, AMOUNT, "net"), by: pick(r.by, BY, "none"), status: pick(r.status, STATUS, "any"),
        supplier: suppliers.includes(r.supplier as string) ? (r.supplier as string) : null, location: locations.includes(r.location as string) ? (r.location as string) : null, product: text(r.product),
        from, to, min: num(r.min), max: num(r.max), olderThan: num(r.olderThan), limit: num(r.limit) && num(r.limit)! >= 1 ? Math.min(500, Math.floor(num(r.limit)!)) : null, order: r.order === "least" || r.order === "newest" || r.order === "oldest" ? r.order : "most",
    };
    if (plan.what === "prices" || plan.what === "price_changes" || plan.what === "list") plan.by = "none";
    return plan;
}

// ── Words ─────────────────────────────────────────────────────────────────────
export const fold = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/ς/g, "σ");
const MONTHS = [["january", "jan", "ιανουαρι"], ["february", "feb", "φεβρουαρι"], ["march", "mar", "μαρτι"], ["april", "apr", "απριλι"], ["may", "may", "μαι"], ["june", "jun", "ιουνι"],
    ["july", "jul", "ιουλι"], ["august", "aug", "αυγουστ"], ["september", "sep", "σεπτεμβρι"], ["october", "oct", "οκτωβρι"], ["november", "nov", "νοεμβρι"], ["december", "dec", "δεκεμβρι"]];
const iso = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);
const LEGAL = /(?:^|\s)(?:α\s?ε(?:\s?β\s?ε)?|ε\s?π\s?ε|ι\s?κ\s?ε|ο\s?ε|ε\s?ε|s\s?a|ltd|limited|gmbh|llc|inc|plc|ανωνυμη εταιρ[ει]*α|μονοπροσωπη)(?=\s|$)/g;
const nameWords = (n: string) => fold(n).replace(/[^\p{L}\p{N}]+/gu, " ").replace(LEGAL, " ").split(" ").filter(w => w.length > 1);
/** Greek names change their ending: "Παπαδόπουλος", "Παπαδόπουλου". */
function sameWord(a: string, b: string): boolean {
    if (a === b) return true;
    if (!/^[α-ω]+$/.test(a) || !/^[α-ω]+$/.test(b)) return false;
    let n = 0;
    while (n < a.length && a[n] === b[n]) n++;
    return n >= 4 && n >= Math.max(a.length, b.length) - 2;
}

export interface Understood { plan: Plan; /** Words that the rules do not know. With none, the plan is certain. */ unknown: string[]; /** The question says itself what to calculate. */ clear: boolean; /** What was asked for and can't be calculated. Always shown, also when the model helped. */ cannot: string[] }

const L = "(?<!\\p{L})", R = "(?!\\p{L})", has = (s: string) => new RegExp(`${L}(?:${s})${R}`, "u");
const CANNOT: [RegExp, string][] = [
    [has("except|excluding(?! vat)|other than|apart from|εκτοσ"), "It can't leave out a supplier or product. The answer can be about exactly the one you wanted to leave out."],
    [has("percent(?:age)?|share of|proportion|ποσοστο|μεριδιο|τοισ εκατο"), "It can't calculate percentages. It shows amounts."],
    [has("owe|owed|unpaid|not (?:yet )?paid|due|overdue|χρωστ\\p{L}*|οφειλ\\p{L}*|απληρωτ\\p{L}*|ληγουν|ληξιπροθεσμ\\p{L}*|δεν (?:εχουν |εχει |εχουμε )?πληρω\\p{L}*"), "What you owe, and when it is due, is on the page Payments. It is not calculated here."],
    [has("compared?|versus|vs|συγκρ\\p{L}*|σε σχεση με"), "It can't compare two periods or suppliers in one answer. Ask by month or by supplier, or ask twice."],
    [has("(?:per|by|each|every) (?:week|day|quarter|year)|weekly|daily|quarterly|yearly|(?:ανα|καθε) (?:εβδομαδα|ημερα|μερα|τριμηνο|ετοσ|χρονο)"), "It can only divide time by month."],
    [has("why|γιατι"), "It can't explain why something happened. It shows the numbers."],
    [has("duplicates?|διπλ(?:α|εσ|οτυπα)"), "It can't list invoices that are here twice. It counts them once."],
    [has("forecast|predict|next (?:month|year|week)|προβλεψ\\p{L}*|(?:επομενο|ερχομενο) (?:μηνα|ετοσ|χρονο)"), "It can't say anything about the future."],
    [/\d ?%/, "It can't filter by the rate of VAT or by a percentage."],
    [/(?<!\p{L})(?:invoice|τιμολογιο)(?: (?:no\.?|number|αρ\.?|αριθμοσ|με αριθμο))? ?#?\d{2,}/u, "It can't look for an invoice by its number. Use the search instead: Ctrl+K."],
];

export function understand(question: string, today: string, suppliers: string[], locations: string[] = []): Understood {
    let q = ` ${fold(question).replace(/[?;!¿]/g, " ").replace(/\s+/g, " ").trim()} `;
    const cannot = CANNOT.filter(([re]) => re.test(q)).map(([, say]) => say);
    const plan: Plan = { ...EMPTY }, [Y, M, D] = today.split("-").map(Number);
    /** Finds a pattern, removes it, and says whether it was there. */
    const take = (re: RegExp): RegExpExecArray | null => { const m = re.exec(q); if (m) q = `${q.slice(0, m.index)} ${q.slice(m.index + m[0].length)}`.replace(/\s+/g, " "); return m; };
    // \b does not know Greek letters.
    const w = (s: string) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${s})(?![\\p{L}\\p{N}])`, "u");

    // A product in quotation marks, then the names, before their words can mean something else.
    const quoted = take(/["“«'‘]([^"”»'’]{2,80})["”»'’]/u);
    if (quoted) plan.product = quoted[1].trim();
    const found = (names: string[]) => {
        let best: { name: string; hits: string[]; share: number } | null = null, tie = false;
        const words = q.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
        for (const name of names) {
            const own = nameWords(name), hits = own.flatMap(o => words.filter(x => sameWord(x, o)).slice(0, 1));
            // One word is enough when it is a real name, not "το" or "of".
            if (!hits.length || !hits.some(h => h.length > 3) && hits.length < own.length) continue;
            // "paper A4" is a product, "from Paper" can be Paper House.
            if (hits.length < own.length && !hits.some(h => new RegExp(`(?<!\\p{L})(?:from|by|with|supplier|at|απο|στον?|στην?|στουσ|ο|η|οι|του|τησ|προμηθευτη)(?: (?:the|τον?|την?|τουσ))? ${h}(?!\\p{L})`, "u").test(q))) continue;
            const share = hits.join("").length + hits.length / own.length;
            if (!best || share > best.share) { best = { name, hits, share }; tie = false; } else if (share === best.share) tie = true;
        }
        if (best && !tie) for (const h of best.hits) q = q.replace(w(h), "§");      // keeps the words around it apart
        return best && !tie ? best.name : null;
    };
    plan.supplier = found(suppliers);
    if (plan.supplier && found(suppliers.filter(s => s !== plan.supplier))) cannot.push("It can't combine two suppliers. Only one is counted. Ask by supplier to see all.");
    plan.location = found(locations);
    const biggest = has("(?:top(?: \\d+)?|biggest|largest|main|μεγαλυτερ\\p{L}*|κυρι\\p{L}*) (?:suppliers?|προμηθευτ\\p{L}*)").test(q);

    // ── When ──
    const month = MONTHS.map(m => `${m[0]}|${m[1]}|${m[2]}[α-ω]*`).join("|"), monthOf = (t: string) => MONTHS.findIndex(m => t === m[0] || t === m[1] || t.startsWith(m[2]));
    const past = (m: number, y?: string) => (y ? Number(y) : m > M - 1 ? Y - 1 : Y);       // "since September", asked in March
    const day = "(\\d{4})-(\\d{1,2})-(\\d{1,2})|(\\d{1,2})[./](\\d{1,2})[./](\\d{4})", dayOf = (m: RegExpExecArray, i: number) => (m[i] ? iso(+m[i], +m[i + 1] - 1, +m[i + 2]) : iso(+m[i + 5], +m[i + 4] - 1, +m[i + 3]));
    let m: RegExpExecArray | null;
    if ((m = take(w(`(?:between|from|απο|μεταξυ)(?: τισ| την)? (?:${day}) (?:and|to|until|εωσ|μεχρι|και|-)(?: τισ| την)? (?:${day})`)))) [plan.from, plan.to] = [dayOf(m, 1), dayOf(m, 7)];
    else if ((m = take(w(`(?:since|from|after|απο|μετα)(?: τισ| την)? (?:${day})`)))) plan.from = dayOf(m, 1);
    else if ((m = take(w(`(?:until|before|up to|εωσ|μεχρι|πριν)(?: τισ| την| απο)* (?:${day})`)))) plan.to = dayOf(m, 1);
    else if ((m = take(w(`(?:from|απο|between|μεταξυ)(?: τον| το| τον μηνα)? (${month})(?: (\\d{4}))? (?:to|until|and|εωσ|μεχρι|ωσ|και|-)(?: τον| το)? (${month})(?: (\\d{4}))?`)))) {
        const b = monthOf(m[3]), yb = past(b, m[4]), a = monthOf(m[1]), ya = m[2] ? Number(m[2]) : a > b ? yb - 1 : yb;
        [plan.from, plan.to] = [iso(ya, a, 1), iso(yb, b + 1, 0)];
    // "Invoices from June" are those of June, "how much since June" goes on until today.
    } else if ((m = take(w(`(?<=(?:invoices?|bills?|τιμολογι[α-ω]+) )(?:from|απο)(?: τον)? (${month})(?: (\\d{4}))?`)))) { const a = monthOf(m[1]), y = past(a, m[2]); [plan.from, plan.to] = [iso(y, a, 1), iso(y, a + 1, 0)];
    } else if ((m = take(w(`(?:since|from|after|απο)(?: τον| το| την αρχη του)? (${month})(?: (\\d{4}))?`)))) { const a = monthOf(m[1]); plan.from = iso(past(a, m[2]), a, 1); }
    else if ((m = take(w(`(?:in|during|for|τον|το|για τον|για)? ?(${month})(?: (?:του )?(\\d{4}))?`)))) { const a = monthOf(m[1]), y = past(a, m[2]); [plan.from, plan.to] = [iso(y, a, 1), iso(y, a + 1, 0)]; }
    else if ((m = take(w("(?:in |for )?(?:the )?(?:q([1-4])|([1-4]|first|second|third|fourth|πρωτο|δευτερο|τριτο|τεταρτο)(?:ο|st|nd|rd|th)? (?:τριμηνο|quarter))(?: (?:of |του )?(\\d{4}))?")))) { const k = m[1] || /\d/.test(m[2]) ? Number(m[1] ?? m[2]) - 1 : ["fi", "se", "th", "fo", "πρ", "δε", "τρ", "τε"].indexOf(m[2].slice(0, 2)) % 4, y = past(k * 3, m[3]); [plan.from, plan.to] = [iso(y, k * 3, 1), iso(y, k * 3 + 3, 0)]; }
    else if ((m = take(w("(?:in the |the |τουσ |τισ )?(?:last|past|previous|τελευται(?:ουσ|εσ|α)) (\\d{1,3}) (days?|weeks?|months?|years?|μερεσ|ημερεσ|εβδομαδεσ|μηνεσ|χρονια|ετη)")))) {
        const n = Number(m[1]), u = m[2];
        plan.from = /^(day|μερ|ημερ)/.test(u) ? iso(Y, M - 1, D - n) : /^(week|εβδ)/.test(u) ? iso(Y, M - 1, D - 7 * n) : /^(month|μην)/.test(u) ? iso(Y, M - 1 - n, D) : iso(Y - n, M - 1, D);
    } else if ((m = take(w("(?:in |for )?(?:the |το |του )*(?:(first|πρωτο(?:υ)?|1ο)|(second|δευτερο(?:υ)?|2ο)) (?:half(?: of the year| of)?|εξαμηνο(?:υ)?)(?: (?:του )?(\\d{4}))?")))) { const a = m[1] ? 0 : 6, y = past(a, m[3]); [plan.from, plan.to] = [iso(y, a, 1), iso(y, a + 6, 0)];
    } else if (take(w("(?:in |during |the |τον |του )*(?:last|previous|προηγουμενου?|περασμενου?) (?:month|μηνα)"))) [plan.from, plan.to] = [iso(Y, M - 2, 1), iso(Y, M - 1, 0)];
    else if (take(w("(?:in |during |τον )?(?:this|αυτον? τον|αυτο το|τρεχοντα) (?:month|μηνα)"))) plan.from = iso(Y, M - 1, 1);
    else if (take(w("(?:in |during |the )*(?:last|previous) year|περ[υι]σι|(?:το )?(?:προηγουμενο|περασμενο) (?:ετοσ|χρονο)"))) [plan.from, plan.to] = [iso(Y - 1, 0, 1), iso(Y - 1, 11, 31)];
    else if (take(w("(?:in |during )?this year|of the year|φετοσ|φετινα|(?:αυτη )?τη[νσ]? χρονια[σν]?|του χρονου|(?:το )?τρεχον ετοσ"))) plan.from = iso(Y, 0, 1);
    else if (take(w("(?:in |during )?this week|αυτη(?:ν)? την εβδομαδα"))) plan.from = iso(Y, M - 1, D - ((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7));
    else if (take(w("(?:in |during |the |την |τησ )*(?:last|previous|προηγουμεν(?:η|ησ)|περασμεν(?:η|ησ)) (?:week|εβδομαδα(?:σ)?)"))) { const back = ((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7) + 7; [plan.from, plan.to] = [iso(Y, M - 1, D - back), iso(Y, M - 1, D - back + 6)]; }
    else if (take(w("yesterday|χ[θτ]εσ(?:ινα)?"))) plan.from = plan.to = iso(Y, M - 1, D - 1);
    else if (take(w("today|σημερα|σημερινα"))) plan.from = today;
    else if ((m = take(w("(?:in |for |during |since |το |του |για το )?(20\\d{2})")))) { plan.from = iso(+m[1], 0, 1); if (!/since/.test(m[0])) plan.to = iso(+m[1], 11, 31); }

    // ── Which ──
    if ((m = take(w("(?:wait(?:s|ing)?|are|is|περιμενουν|εκκρεμουν)? ?(?:for )?(?:longer than|more than|older than|over|πανω απο|περισσοτερο απο) (?:(\\d{1,3})|an?|one|μια|ενα[ν]?) (days?|weeks?|months?|μερεσ|ημερεσ|μερα|ημερα|εβδομαδεσ|εβδομαδα|μηνεσ|μηνα)")))) {
        plan.olderThan = Number(m[1] ?? 1) * (/^(week|εβδ)/.test(m[2]) ? 7 : /^(month|μην)/.test(m[2]) ? 30 : 1);
        plan.what = "list"; plan.status = "open";
    }
    const euro = (t: string) => { const s = t.replace(/[.,](?=\d{3}(?!\d))/g, "").replace(",", "."); return Number(s); }, sum = "(?:€ ?|eur ?|ευρω ?)?(\\d[\\d.,]*)(?: ?(?:€|eur(?:os?)?|ευρω))?(?![\\p{L}\\p{N}])";
    if ((m = take(new RegExp(`(?<!\\p{L})(?:over|above|more than|at least|higher than|πανω απο|περισσοτερα? απο|ανω των) ${sum}`, "u")))) plan.min = euro(m[1]);
    if ((m = take(new RegExp(`(?<!\\p{L})(?:under|below|less than|at most|κατω απο|λιγοτερα? απο|εωσ) ${sum}`, "u")))) plan.max = euro(m[1]);
    if (take(w("(?:that )?(?:are |is )?(?:not (?:yet )?approved(?: yet)?|unapproved|open|pending|waiting)|without (?:an )?approval|χωρισ (?:την )?εγκριση|(?:που )?δεν (?:εχουν |εχει )?εγκριθ[α-ω]+(?: ακομα)?|εκκρεμ[α-ω]+|ανοιχτα|περιμενουν"))) plan.status = "open";
    else if (take(w("(?:that )?(?:are |were )?approved|εγκεκριμεν[α-ω]+|εγκριθηκαν|(?:που )?εχουν εγκριθει"))) plan.status = "approved";

    // ── Divided how ──
    let summary = false;
    if (["month|μηνα", "suppliers?|προμηθευτη", "products?|items?|προιον|ειδοσ", "location|store|shop|καταστημα"].filter(x => has(`(?:by|per|each|ανα|καθε)(?: \\p{L}+ (?:and|και))? (?:${x})`).test(q)).length > 1) cannot.push("It can only divide in one way at a time.");
    if (take(w("(?:by|per|each|every|for each) month|monthly|month by month|ανα μηνα|(?:για )?καθε μηνα|μηνιαι[α-ω]+|(?:which|what) months?|ποιοσ μηνασ|ποιον? μηνα|ποιοι μηνεσ"))) plan.by = "month";
    else if (take(w("(?:(?:who|what) are |show |list |give |me |all |the |my |our )*(?:my|our|all|the) suppliers|(?:list of |show )suppliers|how many (?:different )?suppliers|ποσουσ (?:διαφορετικουσ )?προμηθευτεσ|ποσοι προμηθευτεσ|(?:ποιοι (?:ειναι )?|ποιουσ (?:εχουμε )?|λιστα |δειξε μου |ολοι |ολουσ )*(?:οι |τουσ )?(?:προμηθευτεσ|προμηθευτων)(?: μου| μασ)?|(?:by|per|for each) supplier|which suppliers?|(?:to )?whom?(?= do we (?:pay|buy|spend|owe|order))|(?:σε |απο )?ποιον(?= (?:πληρων|αγοραζ|ξοδευ|πληρωσ|αγορασ|δωσ))|ανα προμηθευτη|καθε προμηθευτη|ποιοσ προμηθευτησ|ποιοι προμηθευτεσ|ποιου[σ]? προμηθευτ[α-ω]+"))) plan.by = "supplier";
    else if (take(w("(?:what|which things|τι) (?:do we (?:usually |mostly )?(?:buy|order|purchase)|αγοραζουμε|παραγγελνουμε)|(?:by|per|for each) (?:product|item)|which (?:products?|items?)|ανα (?:προιον|ειδοσ)|καθε (?:προιον|ειδοσ)|ποια (?:προιοντα|ειδη)|ποιο (?:προιον|ειδοσ)"))) plan.by = "product";
    else if (take(w("(?:by|per|for each) (?:location|store|shop|site)|which (?:locations?|stores?|shops?)|ανα (?:καταστημα|τοποθεσια)|καθε καταστημα|ποιο καταστημα"))) plan.by = "location";
    if (biggest && plan.by === "none") plan.by = "supplier";
    if (plan.by === "month" && /(?<!\p{L})(most|least|highest|lowest|biggest|expensive|cheapest|περισσοτερ|λιγοτερ|μεγαλυτερ|μικροτερ|ακριβοτερ|ακριβ)/u.test(q)) plan.limit = 12;       // the best month first
    if (plan.by === "none" && take(w("(?:give me |show me |δωσε μου |καν[εω] μου )?(?:a |an |μια |μι?α )?(?:short |quick |συντομη )?(?:summary|overview|περιληψη|συνοψη|επισκοπηση)"))) { plan.by = "month"; summary = true; }
    const often = !!take(w("(?:the )?most (?:often|frequently|common(?:ly)?)|πιο συχνα|συχνοτερα|often"));

    // One invoice, or some, by date or by size.
    if (plan.by === "none" && !/(?<!\p{L})(how many|ποσα τιμολογια|average|μεσ[οη])(?!\p{L})/u.test(q) && has("invoices?|bills?|purchase|order|τιμολογι\\p{L}*|αγορα|παραγγελια").test(q)) {
        const one = has("invoice|bill|purchase|order|τιμολογιου?|αγορα|παραγγελια").test(q), n = "(?:(\\d{1,3}) )?", N = "(?: (\\d{1,3}))?", art = "(?:the |το |τα |του |πιο |most |very )*";
        const by = (words: string, order: Plan["order"], many: number | null) => { const f = take(w(`${art}${n}${art}(?:${words})${N}`)); if (!f) return false; plan.what = "list"; plan.order = order; plan.limit = Number(f[1] ?? f[2]) || (one ? 1 : many); return true; };
        by("newest|latest|last|recent|τελευται\\p{L}*|προσφατ\\p{L}*|καινουρι\\p{L}*|νεοτερ\\p{L}*", "newest", null) || by("oldest|earliest|first|old|παλι\\p{L}*|παλαιοτερ\\p{L}*|πρωτ[οα]", "oldest", null)
            || by("top|biggest|largest|highest|expensive|big|μεγαλυτερ\\p{L}*|μεγαλ[οα]|ακριβοτερ\\p{L}*|ακριβ[οα]", "most", 10) || by("smallest|cheapest|lowest|cheap|small|μικροτερ\\p{L}*|μικρ[οα]|φθηνοτερ\\p{L}*|φθην[οα]", "least", 10);
    }
    if (take(w("without vat|excluding vat|excl\\.? vat|net|before tax|χωρισ (?:το )?φπα|προ φπα|καθαρ(?:α|η|ο|εσ|ησ|ων)(?: αξια)?"))) plan.amount = "net";
    else if (take(w("with vat|including vat|incl\\.? vat|gross|με (?:το )?φπα|μικτ[α-ω]+"))) plan.amount = "total";
    else if (take(w("vat|φπα"))) plan.amount = "vat";
    if ((m = take(w("(?:the )?(?:top|(?:last|latest|newest)) (\\d{1,3})")))) plan.limit = Number(m[1]);
    else if ((m = take(w("(?:the |τα |οι |τουσ )?(\\d{1,3}) (biggest|largest|highest|most expensive|μεγαλυτερ[α-ω]+|ακριβοτερ[α-ω]+|smallest|cheapest|lowest|μικροτερ[α-ω]+|φθηνοτερ[α-ω]+)")))) { plan.limit = Number(m[1]); if (/small|cheap|low|μικρ|φθην/.test(m[2])) plan.order = "least"; }
    else if (take(w("(?:the |το |τα )?(?:biggest|largest|highest|most|μεγαλυτερ[α-ω]+|περισσοτερ[α-ω]+)"))) plan.order = "most";
    else if (take(w("(?:the |το |τα )?(?:smallest|lowest|least|μικροτερ[α-ω]+|λιγοτερ[α-ω]+)"))) plan.order = "least";

    // ── What ──
    const already = plan.what === "list";
    let units = false, said = true;
    const money = !!take(w("(?:ποσα|τι) (?:λεφτα|χρηματα|εξοδα|ευρω)|(?:how much|what) (?:money|expenses)|(?:total |our |all )*expenses|(?:συνολικα |τα )?εξοδα(?: μασ)?"));
    if (take(w("(?:which |what |did |show )*(?:the )?prices? (?:that )?(?:went up|went down|increased?|rose|changed?|changes|have changed|decreased?|dropped)|price (?:increases?|changes?|rises?)|(?:ποιεσ |ποια )?τιμ[α-ω]+ (?:που )?(?:ανεβηκαν|αυξηθηκαν|αλλαξαν|επεσαν|μειωθηκαν)|(?:τι |ποια (?:προιοντα|ειδη) )?ακριβυν[α-ω]+|αυξησεισ τιμων|αλλαγεσ (?:στισ )?τιμων?"))) plan.what = "price_changes";
    else if (take(w("(?:what (?:is|was) |how much (?:is|was|does|did) )(?:the )?(?:unit )?price(?: of)?|(?:show )?(?:the )?prices?(?: of| for)?|(?:ποια (?:ειναι |ηταν )?)?(?:η )?τιμη(?: του| τησ| των)?"))) plan.what = "prices";
    else if (take(w("how many invoices?|number of invoices|(?:count|αριθμοσ) (?:of )?(?:invoices|τιμολογιων)|ποσα τιμολογια"))) plan.what = "count";
    else if (take(w("average(?: invoice)?(?: amount)?|on average|μεσ[οηα](?:σ)? (?:οροσ|αξια|ποσο|τιμολογιο)|κατα μεσο ορο"))) plan.what = "average";
    else if (take(w("how many(?: units| pieces| items)?(?: of)?|(?:what )?quantity(?: of)?|ποσα (?:τεμαχια|κομματια|κιλα)|ποσ(?:εσ|ουσ|α)|(?:τι )?ποσοτητα"))) { plan.what = "quantity"; units = true; }
    else if (take(w("which invoices?|(?:show|list|find|give)(?: me)?(?: all)?(?: the)?(?: invoices)?|what invoices|ποια τιμολογια|(?:δειξε|βρεσ|εμφανισε)(?: μου)?(?: ολα)?(?: τα)?(?: τιμολογια)?"))) plan.what = "list";
    else if (take(w("how much(?: money)?|(?:what (?:is|was) )?(?:the )?(?:total|sum)(?: amount| value| cost)?(?: of)?|(?:our )?(?:spending|spend|costs?|expenses|purchases)|turnover|ποσο(?: κοστισαν| ηταν)?|(?:το |ποιο ειναι το )?συνολ[οα](?:σ)?|total|τι ποσο|(?:οι )?αγορεσ|(?:ο )?τζιροσ|αξια"))) plan.what = "sum";
    else if (!already && plan.by === "none" && take(w("(?:what|τι) (?:did we (?:buy|order|purchase)|have we bought|αγορασαμε|παραγγειλαμε|πηραμε)"))) plan.by = "product";
    // "Invoices of June" wants to see them. "Invoices by supplier" wants to know how many.
    else if (!already && !money && has("invoices|bills|τιμολογια|τιμολογιων").test(q)) plan.what = plan.by === "none" ? "list" : "count";
    else said = money || summary || plan.by !== "none";
    if (already) plan.what = "list";
    if (often && plan.what === "sum") { plan.what = "count"; said = true; if (plan.by === "none") plan.by = "product"; }
    if (plan.amount === "net" && /(?<!\p{L})(paid?|pay|πληρω[σν]\p{L}*|δωσαμε)(?!\p{L})/u.test(q)) plan.amount = "total";

    // What is left is either a filler or something that the rules do not know.
    const FILL = new Set(("a an the of on in at to for from by and or is are was were be been did do does have has had we us our i me my you it its this that these those with as per all any what which who when where how much many please show tell give " +
        "buy bought purchase purchased order ordered spend spent pay paid cost get got invoice invoices bill bills supplier suppliers product products item items amount amounts value euro euros eur € month year week day " +
        "ο η το οι τα του τησ των τον την τουσ τισ στο στη στην στον στα στισ στουσ σε με απο για και που να θα ειναι ηταν εχουμε εχω εχουν μασ μου αυτο αυτα ολα ολεσ τι ποσο ποια ποιο ποιοσ εγινε εγιναν " +
        "αγορασαμε αγορασα παραγγειλαμε πληρωσαμε πληρωσα δωσαμε ξοδεψαμε πηραμε τιμολογιο τιμολογια τιμολογιων προμηθευτη προμηθευτησ προμηθευτεσ προιον προιοντα ειδοσ ειδη ευρω ποσο ποσα αξιασ μηνα ετοσ " +
        "expensive ακριβοσ receive received came come arrived arrive so far now altogether overall money most least more less than there got getting buying spending ever see different another " +
        "new any cost costs cheap κοστισε κοστισαν κοστιζει κοστιζουν δωσε μια ενα εναν καποια καποιο φτασαν εφτασαν νεα καινουρια συνολικη συνολικο αγορα παραγγελια summary συνολικα εχει εχετε εχεισ ειχε ειχαμε ειχα ηρθαν ηρθε λαβαμε ελαβα πιο λεφτα χρηματα εξοδα μεχρι τωρα στιγμησ ποτε μηνασ μηνεσ ποιοι ποιεσ ποιον αγοραζουμε ξοδευουμε πληρωνουμε περισσοτερο περισσοτερα περισσοτερουσ λιγοτερο λιγοτερα μου μασ εχουν υπαρχουν υπαρχει δω ηταν προμηθευτων αγορεσ αγορων").split(" "));
    let unknown = q.split(/[^\p{L}\p{N}€]+/u).filter(x => x && !FILL.has(x));
    // "Georgakakos" for "ΓΕΩΡΓΑΚΑΚΟΣ", or a small mistake. Not "paper" for "Paper House": see above.
    if (!plan.supplier) for (const x of unknown) { const s = suppliers.filter(s => inName(x, s) && !nameWords(s).some(n => sameWord(n, x))); if (s.length === 1) { plan.supplier = s[0]; unknown = unknown.filter(u => !inName(u, s[0])); break; } }
    // "How many boxes of paper": the rest names the product.
    if (!plan.product && unknown.length && unknown.length <= 4 && (plan.what === "quantity" || plan.what === "prices")) { plan.product = unknown.join(" "); return { plan: checkPlan(plan, suppliers, locations), unknown: [], clear: true, cannot }; }
    // "How many from Paper House" means invoices, "πόσα αγοράσαμε" means money.
    if (units && !plan.product && !unknown.length && plan.by !== "product" && !/τεμαχι|κομματι|ποσοτητ|quantity|units|pieces/.test(fold(question))) plan.what = /how many/.test(fold(question)) ? "count" : "sum";
    return { plan: checkPlan(plan, suppliers, locations), unknown, clear: said || already, cannot };
}

// ── Is it about invoices? ─────────────────────────────────────────────────────
const START = "(?<![\\p{L}\\p{N}])", starts = (s: string) => new RegExp(`${START}(?:${s})`, "u");
const HELP = [starts("what (?:else )?(?:can|could|do) (?:you|i|this|it)(?: \\p{L}+)? (?:do|ask|answer|help)|what can (?:you|i) (?:do|ask)|how (?:do|does|can) (?:you|this|it|i) (?:work|help|use|ask)|who are you|what are you|what is this|τι (?:αλλο )?(?:μπορ\\p{L}*|ξερ\\p{L}*) (?:να )?(?:κανεισ|κανετε|κανω|ρωτησω|απαντησεισ|βοηθησ\\p{L}*)|τι κανεισ|ποιοσ εισαι|τι εισαι|πωσ (?:δουλευ|λειτουργ|βοηθ)\\p{L}*")];
const HELLO = starts("(?:hi|hello|hey|help|thanks|thank you|good (?:morning|evening|afternoon)|γεια|καλημερα|καλησπερα|χαιρετ\\p{L}*|βοηθεια|ευχαριστω)(?![\\p{L}\\p{N}])");
const TOPIC = starts("did we|have we|do we|receiv|πηραμε|λαβαμε|εχουμε|invoic|bill|credit note|supplier|vendor|bought|buy|purchas|order|spen[dt]|cost|expens|pric|pay|paid|vat|tax|amount|total|euro|product|item|suppl|deliver|cheap|τιμολογ|τιμη|τιμεσ|πιστωτικ|προμηθ|αγορ|παραγγ|ξοδ|κοστ|δαπαν|πληρω|φπα|φορο|ποσο|συνολ|ευρω|προιον|προιοντ|ειδοσ|ειδη|παραλαβ|ακριβ|φθην");

/** What to do with a question: calculate, explain the page, or say that it is about something else. `known` says if a word is in the invoices. */
export function purpose(question: string, got: Understood, known: (word: string) => boolean): "answer" | "help" | "other" {
    const q = fold(question).replace(/[?;!.,]/g, " ").replace(/\s+/g, " ").trim(), p = got.plan;
    if (HELP.some(re => re.test(q)) && !p.supplier && !p.product && !p.from && !p.to) return "help";
    const says = got.clear || got.cannot.length > 0 || TOPIC.test(q) || !!(p.supplier || p.product || p.location || p.min !== null || p.max !== null || p.olderThan !== null) || p.what !== "sum" || p.amount !== "net" || p.by !== "none" || p.status !== "any";
    if (says || got.unknown.some(known) || !got.unknown.length && (p.from || p.to)) return "answer";
    return HELLO.test(q) ? "help" : "other";
}

/** "Κωτσόβολος" and "Kotsovolos" become nearly the same letters. */
const latin = (t: string) => fold(t).replace(/ου|ou/g, "u").replace(/αι|ai/g, "e").replace(/ει|οι|υι|ei|oi/g, "i").replace(/μπ/g, "b").replace(/ντ/g, "d").replace(/γκ|γγ/g, "g").replace(/th/g, "θ").replace(/ph/g, "f").replace(/ch|kh/g, "x").replace(/ks/g, "ξ").replace(/ps/g, "ψ")
    .replace(/[α-ω]/g, c => (({ α: "a", β: "v", γ: "g", δ: "d", ε: "e", ζ: "z", η: "i", θ: "8", ι: "i", κ: "k", λ: "l", μ: "m", ν: "n", ξ: "ks", ο: "o", π: "p", ρ: "r", σ: "s", τ: "t", υ: "i", φ: "f", χ: "x", ψ: "ps", ω: "o" }) as Record<string, string>)[c] ?? c).replace(/y/g, "i").replace(/h/g, "x").replace(/w/g, "o").replace(/b/g, "v").replace(/c/g, "k").replace(/(.)\1/g, "$1");
function far(a: string, b: string): number {
    let row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); row = next; }
    return row[b.length];
}
/** Is this word part of the name, also in the other alphabet or with a small mistake? */
export const inName = (word: string, name: string) => { const a = latin(word); return a.length > 3 && nameWords(name).some(n => { const b = latin(n); return b.length > 3 && far(a, b) <= Math.floor(Math.max(a.length, b.length) / 5); }); };

const SAYS = {
    time: starts("\\d|today|yesterday|tomorrow|week|month|year|quarter|day|since|until|spring|summer|autumn|fall|winter|christmas|easter|new year|half|january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|σημερα|χθεσ|χτεσ|εβδομαδ|μηνα|μηνεσ|χρονο|χρονια|ετοσ|ετη|φετοσ|περ[υι]σι|τριμην|εξαμην|μερα|μερεσ|ημερ|μεχρι|εωσ|ανοιξη|καλοκαιρ|φθινοπωρ|χειμων|χριστουγ|πασχα|ιανουαρ|φεβρουαρ|μαρτ|απριλ|μαι|ιουν|ιουλ|αυγουστ|σεπτεμ|οκτωβρ|νοεμβρ|δεκεμβρ"),
    status: starts("approv|open|pending|wait|confirm|unapprov|εγκρ|εγκεκρ|εκκρεμ|ανοιχτ|ανοικτ|περιμεν"),
    number: starts("\\d|one|two|three|four|five|six|seven|eight|nine|ten|twenty|fifty|hundred|thousand|first|ενα|δυο|τρι[αε]|τεσσερ|πεντε|εξι|εφτα|επτα|οκτω|οχτω|εννε?α|δεκα|εικοσι|πενηντα|εκατο|χιλι|πρωτ"),
    by: { month: starts("month|when|μηνα|μηνεσ|μηνι|ποτε"), supplier: starts("supplier|vendor|compan|who|προμηθ|εταιρ|ποιοσ|ποιοι|ποιον"), product: starts("product|item|goods|what|προιον|ειδοσ|ειδη|τι(?!\\p{L})"), location: starts("location|store|shop|branch|site|where|καταστημ|τοποθεσ|υποκαταστ|που(?!\\p{L})") } as Record<string, RegExp>,
    amount: { vat: starts("vat|tax|φπα|φορο"), total: starts("vat|gross|pay|paid|tax|φπα|πληρω|μικτ") } as Record<string, RegExp>,
    what: { count: starts("how many|number|count|ποσα|ποσεσ|ποσοι|αριθμ|πληθ"), average: starts("average|mean|typical|μεσ[οηα]"), quantity: starts("how many|quantit|unit|piece|box|kilo|ποσα|ποσεσ|ποσουσ|ποσοτ|τεμαχ|κομματ|κιλ|κουτ"), list: starts("which|show|list|find|give|see|invoic|ποι[αεο]|δειξ|βρεσ|τιμολογ"), prices: starts("pric|cost|cheap|expens|τιμ[ηεω]|κοστ|ακριβ|φθην"), price_changes: starts("pric|expens|increas|rise|rose|cheap|τιμ[ηεω]|ακριβ|αυξ|ανεβ|φθην") } as Record<string, RegExp>,
};
/** A small model likes to fill in every field. Only what the question really says is kept. */
export function grounded(question: string, theirs: Plan): Plan {
    const q = fold(question), words = q.split(/[^\p{L}\p{N}]+/u).filter(Boolean), p = { ...theirs };
    if (p.supplier && !words.some(w => inName(w, p.supplier!))) p.supplier = null;
    if (p.product && !fold(p.product).split(/[^\p{L}\p{N}]+/u).filter(x => x.length > 1).every(x => words.some(w => w === x || sameWord(w, x) || x.length > 3 && w.startsWith(x.slice(0, -1))))) p.product = null;
    if (!SAYS.time.test(q)) p.from = p.to = null;
    if (!SAYS.status.test(q)) p.status = "any";
    if (!SAYS.number.test(q)) p.min = p.max = p.limit = null;
    if (p.by !== "none" && !SAYS.by[p.by].test(q)) p.by = "none";
    if (p.amount !== "net" && !SAYS.amount[p.amount].test(q)) p.amount = "net";
    if (p.what !== "sum" && !SAYS.what[p.what].test(q)) p.what = "sum";
    return p;
}
