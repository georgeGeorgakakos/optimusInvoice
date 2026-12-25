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
    min: number | null; max: number | null; olderThan: number | null; limit: number | null; order: "most" | "least";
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
        from, to, min: num(r.min), max: num(r.max), olderThan: num(r.olderThan), limit: num(r.limit) && num(r.limit)! >= 1 ? Math.min(500, Math.floor(num(r.limit)!)) : null, order: r.order === "least" ? "least" : "most",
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
    [has("owe|owed|unpaid|not (?:yet )?paid|due|overdue|χρωστ\\p{L}*|οφειλ\\p{L}*|απληρωτ\\p{L}*|ληγουν|ληξιπροθεσμ\\p{L}*|δεν (?:εχουν |εχει |εχουμε )?πληρω\\p{L}*"), "It doesn't know which invoices are paid, or when they are due."],
    [has("compared?|versus|vs|συγκρ\\p{L}*|σε σχεση με"), "It can't compare two periods or suppliers in one answer. Ask by month or by supplier, or ask twice."],
    [has("(?:per|by|each|every) (?:week|day|quarter|year)|weekly|daily|quarterly|yearly|(?:ανα|καθε) (?:εβδομαδα|ημερα|μερα|τριμηνο|ετοσ|χρονο)"), "It can only divide time by month."],
    [has("why|γιατι"), "It can't explain why something happened. It shows the numbers."],
    [has("duplicates?|διπλ(?:α|εσ|οτυπα)"), "It can't list invoices that are here twice. It counts them once."],
    [has("forecast|predict|next (?:month|year|week)|προβλεψ\\p{L}*|(?:επομενο|ερχομενο) (?:μηνα|ετοσ|χρονο)"), "It can't say anything about the future."],
    [/\d ?%/, "It can't filter by the rate of VAT or by a percentage."],
    [/(?<!\p{L})(?:invoice|τιμολογιο)(?: (?:no\.?|number|αρ\.?|αριθμοσ|με αριθμο))? ?#?\d{2,}/u, "It can't look for an invoice by its number. Use the search on the Invoices page."],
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
            if (hits.length < own.length && !hits.some(h => new RegExp(`(?<!\\p{L})(?:from|by|with|supplier|at|απο|στον?|στην?|στουσ|προμηθευτη)(?: (?:the|τον?|την?|τουσ))? ${h}(?!\\p{L})`, "u").test(q))) continue;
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
    } else if ((m = take(w(`(?:since|from|after|απο)(?: τον| το| την αρχη του)? (${month})(?: (\\d{4}))?`)))) { const a = monthOf(m[1]); plan.from = iso(past(a, m[2]), a, 1); }
    else if ((m = take(w(`(?:in|during|for|τον|το|για τον|για)? ?(${month})(?: (?:του )?(\\d{4}))?`)))) { const a = monthOf(m[1]), y = past(a, m[2]); [plan.from, plan.to] = [iso(y, a, 1), iso(y, a + 1, 0)]; }
    else if ((m = take(w("(?:in |for )?(?:the )?(?:q([1-4])|([1-4])(?:ο|st|nd|rd|th) (?:τριμηνο|quarter))(?: (?:of |του )?(\\d{4}))?")))) { const k = Number(m[1] ?? m[2]) - 1, y = past(k * 3, m[3]); [plan.from, plan.to] = [iso(y, k * 3, 1), iso(y, k * 3 + 3, 0)]; }
    else if ((m = take(w("(?:in the |the |τουσ |τισ )?(?:last|past|previous|τελευται(?:ουσ|εσ|α)) (\\d{1,3}) (days?|weeks?|months?|years?|μερεσ|ημερεσ|εβδομαδεσ|μηνεσ|χρονια|ετη)")))) {
        const n = Number(m[1]), u = m[2];
        plan.from = /^(day|μερ|ημερ)/.test(u) ? iso(Y, M - 1, D - n) : /^(week|εβδ)/.test(u) ? iso(Y, M - 1, D - 7 * n) : /^(month|μην)/.test(u) ? iso(Y, M - 1 - n, D) : iso(Y - n, M - 1, D);
    } else if (take(w("(?:in |during |the |τον )*(?:last|previous|προηγουμενο|περασμενο) (?:month|μηνα)"))) [plan.from, plan.to] = [iso(Y, M - 2, 1), iso(Y, M - 1, 0)];
    else if (take(w("(?:in |during |τον )?(?:this|αυτον τον|αυτο το|τρεχοντα) (?:month|μηνα)"))) plan.from = iso(Y, M - 1, 1);
    else if (take(w("(?:in |during |the )*(?:last|previous) year|περ[υι]σι|(?:το )?(?:προηγουμενο|περασμενο) (?:ετοσ|χρονο)"))) [plan.from, plan.to] = [iso(Y - 1, 0, 1), iso(Y - 1, 11, 31)];
    else if (take(w("(?:in |during )?this year|φετοσ|(?:το )?τρεχον ετοσ"))) plan.from = iso(Y, 0, 1);
    else if (take(w("(?:in |during )?this week|αυτη(?:ν)? την εβδομαδα"))) plan.from = iso(Y, M - 1, D - ((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7));
    else if (take(w("today|σημερα"))) plan.from = today;
    else if ((m = take(w("(?:in |for |during |since |το |του |για το )?(20\\d{2})")))) { plan.from = iso(+m[1], 0, 1); if (!/since/.test(m[0])) plan.to = iso(+m[1], 11, 31); }

    // ── Which ──
    if ((m = take(w("(?:wait(?:s|ing)?|are|is|περιμενουν|εκκρεμουν)? ?(?:for )?(?:longer than|more than|older than|over|πανω απο|περισσοτερο απο) (?:(\\d{1,3})|an?|one|μια|ενα[ν]?) (days?|weeks?|months?|μερεσ|ημερεσ|μερα|ημερα|εβδομαδεσ|εβδομαδα|μηνεσ|μηνα)")))) {
        plan.olderThan = Number(m[1] ?? 1) * (/^(week|εβδ)/.test(m[2]) ? 7 : /^(month|μην)/.test(m[2]) ? 30 : 1);
        plan.what = "list"; plan.status = "open";
    }
    const euro = (t: string) => { const s = t.replace(/[.,](?=\d{3}(?!\d))/g, "").replace(",", "."); return Number(s); }, sum = "(?:€ ?|eur ?|ευρω ?)?(\\d[\\d.,]*)(?: ?(?:€|eur(?:os?)?|ευρω))?(?![\\p{L}\\p{N}])";
    if ((m = take(new RegExp(`(?<!\\p{L})(?:over|above|more than|at least|higher than|πανω απο|περισσοτερα? απο|ανω των) ${sum}`, "u")))) plan.min = euro(m[1]);
    if ((m = take(new RegExp(`(?<!\\p{L})(?:under|below|less than|at most|κατω απο|λιγοτερα? απο|εωσ) ${sum}`, "u")))) plan.max = euro(m[1]);
    if (take(w("(?:that )?(?:are |is )?(?:not (?:yet )?approved(?: yet)?|unapproved|open|pending|waiting)|(?:που )?δεν (?:εχουν |εχει )?εγκριθ[α-ω]+(?: ακομα)?|εκκρεμ[α-ω]+|ανοιχτα|περιμενουν"))) plan.status = "open";
    else if (take(w("(?:that )?(?:are |were )?approved|εγκεκριμεν[α-ω]+|εγκριθηκαν|(?:που )?εχουν εγκριθει"))) plan.status = "approved";

    // ── Divided how ──
    if (["month|μηνα", "suppliers?|προμηθευτη", "products?|items?|προιον|ειδοσ", "location|store|shop|καταστημα"].filter(x => has(`(?:by|per|each|ανα|καθε)(?: \\p{L}+ (?:and|και))? (?:${x})`).test(q)).length > 1) cannot.push("It can only divide in one way at a time.");
    if (take(w("(?:by|per|each|every|for each) month|monthly|month by month|ανα μηνα|(?:για )?καθε μηνα|μηνιαι[α-ω]+"))) plan.by = "month";
    else if (take(w("(?:by|per|for each) supplier|which suppliers?|ανα προμηθευτη|καθε προμηθευτη|ποιοσ προμηθευτησ|ποιοι προμηθευτεσ|ποιου[σ]? προμηθευτ[α-ω]+"))) plan.by = "supplier";
    else if (take(w("(?:by|per|for each) (?:product|item)|which (?:products?|items?)|ανα (?:προιον|ειδοσ)|καθε (?:προιον|ειδοσ)|ποια (?:προιοντα|ειδη)|ποιο (?:προιον|ειδοσ)"))) plan.by = "product";
    else if (take(w("(?:by|per|for each) (?:location|store|shop|site)|which (?:locations?|stores?|shops?)|ανα (?:καταστημα|τοποθεσια)|καθε καταστημα|ποιο καταστημα"))) plan.by = "location";
    if (biggest && plan.by === "none") plan.by = "supplier";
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
    if (take(w("(?:which |what |did |show )*(?:the )?prices? (?:that )?(?:went up|went down|increased?|rose|changed?|changes|have changed|decreased?|dropped)|price (?:increases?|changes?|rises?)|(?:ποιεσ |ποια )?τιμ[α-ω]+ (?:που )?(?:ανεβηκαν|αυξηθηκαν|αλλαξαν|επεσαν|μειωθηκαν)|(?:τι |ποια (?:προιοντα|ειδη) )?ακριβυν[α-ω]+|αυξησεισ τιμων|αλλαγεσ (?:στισ )?τιμων?"))) plan.what = "price_changes";
    else if (take(w("(?:what (?:is|was) |how much (?:is|was|does|did) )(?:the )?(?:unit )?price(?: of)?|(?:show )?(?:the )?prices?(?: of| for)?|(?:ποια (?:ειναι |ηταν )?)?(?:η )?τιμη(?: του| τησ| των)?"))) plan.what = "prices";
    else if (take(w("how many invoices?|number of invoices|(?:count|αριθμοσ) (?:of )?(?:invoices|τιμολογιων)|ποσα τιμολογια"))) plan.what = "count";
    else if (take(w("average(?: invoice)?(?: amount)?|on average|μεσ[οηα](?:σ)? (?:οροσ|αξια|ποσο|τιμολογιο)|κατα μεσο ορο"))) plan.what = "average";
    else if (take(w("how many(?: units| pieces| items)?(?: of)?|(?:what )?quantity(?: of)?|ποσα (?:τεμαχια|κομματια|κιλα)|ποσ(?:εσ|ουσ|α)|(?:τι )?ποσοτητα"))) { plan.what = "quantity"; units = true; }
    else if (take(w("which invoices?|(?:show|list|find|give)(?: me)?(?: all)?(?: the)?(?: invoices)?|what invoices|ποια τιμολογια|(?:δειξε|βρεσ|εμφανισε)(?: μου)?(?: ολα)?(?: τα)?(?: τιμολογια)?"))) plan.what = "list";
    else if (take(w("how much(?: money)?|(?:what (?:is|was) )?(?:the )?(?:total|sum)(?: amount| value| cost)?(?: of)?|(?:our )?(?:spending|spend|costs?|expenses|purchases)|turnover|ποσο(?: κοστισαν| ηταν)?|(?:το |ποιο ειναι το )?συνολ[οα](?:σ)?|τι ποσο|(?:οι )?αγορεσ|(?:ο )?τζιροσ|αξια"))) plan.what = "sum";
    else if (!already && plan.by === "none" && take(w("(?:what|τι) (?:did we (?:buy|order|purchase)|have we bought|αγορασαμε|παραγγειλαμε|πηραμε)"))) plan.by = "product";
    else said = false;
    if (already) plan.what = "list";
    if (plan.amount === "net" && /(?<!\p{L})(paid?|pay|πληρωσ\p{L}*|δωσαμε)(?!\p{L})/u.test(q)) plan.amount = "total";

    // What is left is either a filler or something that the rules do not know.
    const FILL = new Set(("a an the of on in at to for from by and or is are was were be been did do does have has had we us our i me my you it its this that these those with as per all any what which who when where how much many please show tell give " +
        "buy bought purchase purchased order ordered spend spent pay paid cost get got invoice invoices bill bills supplier suppliers product products item items amount amounts value euro euros eur € month year week day " +
        "ο η το οι τα του τησ των τον την τουσ τισ στο στη στην στον στα στισ στουσ σε με απο για και που να θα ειναι ηταν εχουμε εχω εχουν μασ μου αυτο αυτα ολα ολεσ τι ποσο ποια ποιο ποιοσ εγινε εγιναν " +
        "αγορασαμε αγορασα παραγγειλαμε πληρωσαμε πληρωσα δωσαμε ξοδεψαμε πηραμε τιμολογιο τιμολογια τιμολογιων προμηθευτη προμηθευτησ προμηθευτεσ προιον προιοντα ειδοσ ειδη ευρω ποσο ποσα αξιασ μηνα ετοσ").split(" "));
    const unknown = q.split(/[^\p{L}\p{N}€]+/u).filter(x => x && !FILL.has(x));
    // "How many boxes of paper": the rest names the product.
    if (!plan.product && unknown.length && unknown.length <= 4 && (plan.what === "quantity" || plan.what === "prices")) { plan.product = unknown.join(" "); return { plan: checkPlan(plan, suppliers, locations), unknown: [], clear: true, cannot }; }
    // "How many from Paper House" means invoices, "πόσα αγοράσαμε" means money.
    if (units && !plan.product && !unknown.length && plan.by !== "product" && !/τεμαχι|κομματι|ποσοτητ|quantity|units|pieces/.test(fold(question))) plan.what = /how many/.test(fold(question)) ? "count" : "sum";
    return { plan: checkPlan(plan, suppliers, locations), unknown, clear: said || already, cannot };
}
