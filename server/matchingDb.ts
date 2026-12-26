/**
 * matchingDb.ts — product matching on the app's own data
 *
 * A clerk's choice is saved for the supplier (productMappings) and every new
 * invoice looks there first. Rules (transformationRules) are worked out again
 * from those choices each time, so a corrected mistake also corrects the rule.
 */
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import {
    invoiceLineItems, invoices, productMappings, suppliers, transformationRules,
    type Invoice, type InvoiceLineItem,
} from "../drizzle/schema";
import { fit } from "@shared/measures";
import { getUserConfiguration } from "./invoiceDb";
import { normaliseVat } from "./layoutTemplateRouter";
import { addProduct, allProducts, chunks, database } from "./productListDb";
import { chosenBefore, MeaningMatcher, merge, withEvidence } from "./productMeaning";
import {
    applyRule, autoPick, DEFAULT_MATCH_SETTINGS, learnRules, Matcher, normCode, normText,
    type KnownPair, type MatchSettings, type Rule, type RuleType, type Suggestion,
} from "./productMatching";

// ── Settings (Configuration and ERP Products show the same ones) ────────────

export async function matchSettings(userId: number): Promise<MatchSettings> {
    let s: any = {};
    try { s = JSON.parse((await getUserConfiguration(userId))?.settingsJson || "{}"); } catch { /* defaults */ }
    const num = (v: unknown, d: number) => (v !== undefined && Number.isFinite(Number(v)) ? Number(v) : d);
    const d = DEFAULT_MATCH_SETTINGS;
    return {
        autoAccept: num(s.autoAcceptThreshold, d.autoAccept),
        minConfidence: num(s.minConfidenceToShow, d.minConfidence),
        maxSuggestions: Math.max(1, num(s.maxSuggestionsPerItem, d.maxSuggestions)),
        methods: Array.isArray(s.matchingMethods) ? s.matchingMethods : d.methods,
        meaning: s.matchByMeaning !== false,
        learn: s.autoLearn !== false,
        learnAfter: Math.max(2, num(s.learnAfterN, d.learnAfter)),
    };
}

// ── Suppliers ───────────────────────────────────────────────────────────────

const vatOf = (v: unknown) => normCode(String(v ?? "")).replace(/^(EL|EΛ|GR)(?=\d{9}$)/, "").replace(/[^A-Z0-9]/g, "");

/** Finds the supplier by ΑΦΜ, else by name, and adds it when it is new. */
export async function resolveSupplier(s: { vat?: string | null; name?: string | null }): Promise<number | null> {
    const db = await database();
    const vat = vatOf(s.vat), name = (s.name ?? "").trim(), known = name && !/^unknown/i.test(name);
    if (!vat && !known) return null;
    const all = await db.select().from(suppliers);
    const byName = known ? all.filter(x => normText(x.name) === normText(name)) : [];
    const found = (vat && all.find(x => vatOf(x.taxId) === vat || x.code === vat))
        || byName.find(x => !vat || !x.taxId);
    if (found) {
        if (vat && !found.taxId) await db.update(suppliers).set({ taxId: vat }).where(eq(suppliers.id, found.id));
        return found.id;
    }
    let code = vat || normText(name).slice(0, 60);
    if (all.some(x => x.code === code)) code = `${code.slice(0, 50)}-${Date.now().toString(36)}`;
    const [r] = await db.insert(suppliers).values({ code, name: known ? name : `ΑΦΜ ${vat}`, taxId: vat || null });
    return r.insertId;
}

/** The supplier of an invoice, from what was read on it. Saved on the invoice. */
export async function supplierOfInvoice(inv: Pick<Invoice, "id" | "supplierId" | "extractedData">): Promise<number | null> {
    let d: any = {};
    try { d = JSON.parse(inv.extractedData || "{}"); } catch { /* nothing read */ }
    const id = (await resolveSupplier({
        vat: d.supplierVatNumber || d.issuer?.vatNumber, name: d.supplierName || d.issuer?.name,
    })) ?? inv.supplierId;
    if (id && id !== inv.supplierId)
        await (await database()).update(invoices).set({ supplierId: id }).where(eq(invoices.id, inv.id));
    return id;
}

// ── Matching ────────────────────────────────────────────────────────────────

/** Everything needed to match the lines of one supplier, read once. */
async function loadSupplier(supplierId: number | null): Promise<{ known: KnownPair[]; rules: Rule[] }> {
    if (!supplierId) return { known: [], rules: [] };
    const db = await database();
    const [known, rules] = await Promise.all([
        db.select().from(productMappings).where(eq(productMappings.supplierId, supplierId)).orderBy(desc(productMappings.updatedAt)),
        db.select().from(transformationRules).where(eq(transformationRules.supplierId, supplierId)),
    ]);
    return {
        known,
        rules: rules.filter(r => (r.status ?? "active") === "active")
            .map(r => ({ id: r.id, ruleType: r.ruleType, pattern: r.pattern, confidence: Number(r.confidence) || 0 })),
    };
}

type Line = Pick<InvoiceLineItem, "id" | "supplierCode" | "description">;

/** Matches lines of one supplier and saves the certain ones. */
async function matchLines(lines: Line[], supplierId: number | null, matcher: Matcher, settings: MatchSettings) {
    const db = await database();
    const { known, rules } = await loadSupplier(supplierId);
    const out: { lineId: number; matches: Suggestion[]; accepted: Suggestion | null }[] = [];
    const pairs = new Map<number, number>(), used = new Map<number, number>();
    for (const l of lines) {
        const matches = matcher.match({ code: l.supplierCode, description: l.description }, known, rules, settings);
        const accepted = autoPick(matches, settings);
        if (accepted) {
            await db.update(invoiceLineItems).set({
                erpCode: accepted.erpCode, matchStatus: "matched",
                matchConfidence: String(accepted.confidence), matchMethod: accepted.method,
            }).where(eq(invoiceLineItems.id, l.id));
            if (accepted.mappingId) pairs.set(accepted.mappingId, (pairs.get(accepted.mappingId) ?? 0) + 1);
            if (accepted.ruleId) used.set(accepted.ruleId, (used.get(accepted.ruleId) ?? 0) + 1);
        }
        out.push({ lineId: l.id, matches, accepted });
    }
    for (const [id, n] of pairs)
        await db.update(productMappings).set({ usageCount: sql`${productMappings.usageCount} + ${n}`, lastUsed: new Date() })
            .where(eq(productMappings.id, id));
    for (const [id, n] of used)
        await db.update(transformationRules).set({
            usageCount: sql`${transformationRules.usageCount} + ${n}`,
            successCount: sql`${transformationRules.successCount} + ${n}`, lastUsed: new Date(),
        }).where(eq(transformationRules.id, id));
    return out;
}

/** Called for every invoice right after it was read. */
export async function matchInvoice(invoiceId: number, userId: number) {
    const db = await database();
    const [inv] = await db.select().from(invoices).where(eq(invoices.id, invoiceId)).limit(1);
    if (!inv) throw new Error("Invoice not found");
    const [supplierId, list, settings, lines] = await Promise.all([
        supplierOfInvoice(inv), allProducts(), matchSettings(userId),
        db.select().from(invoiceLineItems).where(and(eq(invoiceLineItems.invoiceId, invoiceId), eq(invoiceLineItems.matchStatus, "pending"))),
    ]);
    return matchLines(lines, supplierId, new Matcher(list), settings);
}

async function lineWithInvoice(lineItemId: number) {
    const db = await database();
    const [line] = await db.select().from(invoiceLineItems).where(eq(invoiceLineItems.id, lineItemId)).limit(1);
    const [inv] = line ? await db.select().from(invoices).where(eq(invoices.id, line.invoiceId)).limit(1) : [];
    if (!line || !inv) throw new Error("This invoice line no longer exists. Open the invoice again.");
    return { line, inv };
}

export async function suggestForLine(lineItemId: number, userId: number) {
    const { line, inv } = await lineWithInvoice(lineItemId);
    const [supplierId, list, settings] = await Promise.all([supplierOfInvoice(inv), allProducts(), matchSettings(userId)]);
    const { known, rules } = await loadSupplier(supplierId);
    let matches = new Matcher(list).match({ code: line.supplierCode, description: line.description }, known, rules, settings), meaning: "ready" | "waiting" | "off" = "off";
    if (settings.meaning) try {
        const more = await new MeaningMatcher(list, await chosenBefore()).suggest(asked(line), await vatOfSupplier(supplierId));
        meaning = more.ready ? "ready" : "waiting";
        matches = merge(matches, more.list.filter(s => s.confidence >= settings.minConfidence), settings.maxSuggestions);
    } catch (e: any) { meaning = "waiting"; console.warn(`[Matching] meaning: ${e?.message ?? e}`); }       // the other suggestions stay
    return { products: list.length, meaning, matches: await withEvidence(asked(line), matches) };
}

const asked = (l: InvoiceLineItem) => ({ code: l.supplierCode, description: l.description, unitPrice: l.unitPrice });

async function vatOfSupplier(id: number | null): Promise<string | null> {
    const [s] = id ? await (await database()).select().from(suppliers).where(eq(suppliers.id, id)).limit(1) : [];
    return normaliseVat(s?.taxId) || null;
}

/** For waiting lines without a good suggestion: the best product by meaning. Asked after the page is shown, because it takes longer. */
export async function meaningForWaiting(userId: number, lineIds: number[]) {
    const settings = await matchSettings(userId), out: Record<number, Suggestion> = {};
    if (!settings.meaning || !lineIds.length) return { ready: true, best: out };
    const db = await database(), rows = await db.select().from(invoiceLineItems).where(inArray(invoiceLineItems.id, lineIds.slice(0, 40)));
    const invs = rows.length ? await db.select().from(invoices).where(inArray(invoices.id, [...new Set(rows.map(r => r.invoiceId))])) : [];
    const sup = new Map((await db.select().from(suppliers)).map(s => [s.id, normaliseVat(s.taxId) || null])), of = new Map(invs.map(i => [i.id, i.supplierId]));
    const matcher = new MeaningMatcher(await allProducts(), await chosenBefore());
    let ready = true;
    for (const l of rows) {
        const got = await matcher.suggest(asked(l), sup.get(of.get(l.invoiceId) ?? 0) ?? null), [best] = got.list;
        ready &&= got.ready;
        if (best && best.confidence >= Math.max(50, settings.minConfidence)) [out[l.id]] = await withEvidence(asked(l), [best]);
    }
    return { ready, best: out };
}

/**
 * How often is the right product found? Each remembered choice is hidden in turn, and the app
 * has to find it again: by words and codes, then also by meaning, then also with the other locations.
 */
export async function measureMatching(userId: number, limit = 200) {
    const db = await database(), list = await allProducts(), settings = { ...(await matchSettings(userId)), minConfidence: 0, maxSuggestions: 3 };
    const codes = new Set(list.filter(p => p.active !== 0).map(p => normCode(p.erpCode))), all = await db.select().from(productMappings).orderBy(desc(productMappings.updatedAt));
    const usable = all.filter(m => codes.has(normCode(m.erpCode)) && normText(m.description)), tested = usable.slice(0, limit), chosen = await chosenBefore();
    const matcher = new Matcher(list), meaning = new MeaningMatcher(list, chosen), vats = new Map((await db.select().from(suppliers)).map(s => [s.id, normaliseVat(s.taxId) || null]));
    const ways = ["words", "meaning", "locations"] as const, result = Object.fromEntries(ways.map(w => [w, { first: 0, three: 0 }])) as Record<(typeof ways)[number], { first: number; three: number }>;
    const missed: { description: string; right: string; found: string | null }[] = [], t0 = Date.now();
    let ready = true;
    for (const m of tested) {
        const rest = all.filter(x => x.supplierId === m.supplierId && x.id !== m.id), rules = settings.learn ? learnRules(rest, codes, settings.learnAfter) : [], line = { code: m.supplierCode, description: m.description };
        const words = matcher.match(line, rest, rules, settings), own = await meaning.suggest(line, vats.get(m.supplierId) ?? null, { skip: m.id, others: false });
        if (!own.ready) { ready = false; break; }
        const shared = await meaning.suggest(line, vats.get(m.supplierId) ?? null, { skip: m.id });
        const answers = { words, meaning: merge(words, own.list, 3), locations: merge(words, shared.list, 3) }, right = normCode(m.erpCode);
        for (const w of ways) { if (normCode(answers[w][0]?.erpCode) === right) result[w].first++; if (answers[w].some(s => normCode(s.erpCode) === right)) result[w].three++; }
        if (normCode(answers.locations[0]?.erpCode) !== right && missed.length < 20) missed.push({ description: m.description!, right: m.erpCode, found: answers.locations[0]?.erpCode ?? null });
    }
    return { ready, tested: ready ? tested.length : 0, choices: all.length, products: list.length, elsewhere: chosen.filter(c => c.place).length, result, missed, seconds: Math.round((Date.now() - t0) / 100) / 10 };
}

async function waitingLines(supplierId?: number) {
    const db = await database();
    const invs = await db.select().from(invoices)
        .where(and(eq(invoices.status, "review_needed"), supplierId ? eq(invoices.supplierId, supplierId) : undefined));
    const lines: InvoiceLineItem[] = [];
    for (const part of chunks(invs.map(i => i.id)))
        lines.push(...await db.select().from(invoiceLineItems)
            .where(and(inArray(invoiceLineItems.invoiceId, part), eq(invoiceLineItems.matchStatus, "pending"))));
    return { invs: new Map(invs.map(i => [i.id, i])), lines };
}

async function waitingBySupplier(supplierId?: number) {
    const { invs, lines } = await waitingLines(supplierId);
    const ofInvoice = new Map<number, number | null>(), out = new Map<number | null, InvoiceLineItem[]>();
    for (const l of lines) {
        if (!ofInvoice.has(l.invoiceId)) ofInvoice.set(l.invoiceId, await supplierOfInvoice(invs.get(l.invoiceId)!));
        const s = ofInvoice.get(l.invoiceId)!;
        out.set(s, [...(out.get(s) ?? []), l]);
    }
    return out;
}

/** Matches again the lines that still wait on invoices under review. */
export async function rematchWaiting(userId: number, supplierId?: number): Promise<{ matched: number; waiting: number }> {
    const groups = await waitingBySupplier(supplierId);
    if (!groups.size) return { matched: 0, waiting: 0 };
    const [list, settings] = await Promise.all([allProducts(), matchSettings(userId)]);
    const matcher = new Matcher(list);
    let matched = 0, all = 0;
    for (const [s, lines] of groups) {
        all += lines.length;
        matched += (await matchLines(lines, s, matcher, settings)).filter(r => r.accepted).length;
    }
    return { matched, waiting: all - matched };
}

const sized = (asked: string | null, s?: Suggestion): Suggestion | null => { if (!s) return null; const f = fit(asked, s.description); return { ...s, fits: f.fits, differs: f.differs }; };

/** The waiting lines, one row per supplier and code, each with the best suggestion. */
export async function waitingGroups(userId: number, limit = 200) {
    const db = await database();
    const [groups, list, settings, sup] = await Promise.all([
        waitingBySupplier(), allProducts(), matchSettings(userId), db.select().from(suppliers),
    ]);
    const matcher = new Matcher(list), names = new Map(sup.map(s => [s.id, s.name]));
    const rows: {
        lineItemId: number; invoiceId: number; supplierCode: string; description: string; supplierName: string;
        count: number; best: Suggestion | null;
    }[] = [];
    let total = 0;
    for (const [s, lines] of groups) {
        total += lines.length;
        const { known, rules } = await loadSupplier(s);
        const same = new Map<string, InvoiceLineItem[]>();
        for (const l of lines) {
            const k = normCode(l.supplierCode) || `=${normText(l.description)}`;
            same.set(k, [...(same.get(k) ?? []), l]);
        }
        for (const [l, ...rest] of same.values())
            rows.push({
                lineItemId: l.id, invoiceId: l.invoiceId, supplierCode: l.supplierCode ?? "", description: l.description ?? "",
                supplierName: (s && names.get(s)) || "", count: rest.length + 1,
                best: sized(l.description, matcher.match({ code: l.supplierCode, description: l.description }, known, rules, settings)[0]),
            });
    }
    rows.sort((a, b) => b.count - a.count);
    return { total, rows: rows.slice(0, limit), more: Math.max(0, rows.length - limit) };
}

// ── Remember and learn ──────────────────────────────────────────────────────

export async function saveMapping(m: {
    supplierId: number; supplierCode?: string | null; description?: string | null; erpCode: string; source?: string;
}): Promise<"new" | "changed" | "same"> {
    const db = await database();
    const code = normCode(m.supplierCode), text = normText(m.description);
    if (!code && !text) throw new Error("The line has no code and no description.");
    const rows = (await db.select().from(productMappings).where(eq(productMappings.supplierId, m.supplierId)))
        .filter(x => (code ? normCode(x.supplierCode) === code : !normCode(x.supplierCode) && normText(x.description) === text));
    const [first, ...extra] = rows;
    if (extra.length) await db.delete(productMappings).where(inArray(productMappings.id, extra.map(x => x.id)));
    if (!first) {
        await db.insert(productMappings).values({
            supplierId: m.supplierId, supplierCode: (m.supplierCode ?? "").trim(), erpCode: m.erpCode,
            description: m.description?.trim() || null, confidence: "100", source: m.source ?? "manual",
        });
        return "new";
    }
    const same = first.erpCode === m.erpCode;
    if (!same || (m.description && m.description !== first.description))
        await db.update(productMappings).set({
            erpCode: m.erpCode, description: m.description?.trim() || first.description,
            source: m.source ?? "manual", confidence: "100",
        }).where(eq(productMappings.id, first.id));
    return same ? "same" : "changed";
}

/** Works out the rules of a supplier again. Returns the new ones. */
export async function relearn(supplierId: number, learnAfter: number): Promise<Rule[]> {
    const db = await database();
    const [pairs, list, have] = await Promise.all([
        db.select().from(productMappings).where(eq(productMappings.supplierId, supplierId)),
        allProducts(),
        db.select().from(transformationRules).where(eq(transformationRules.supplierId, supplierId)),
    ]);
    const learned = learnRules(pairs, new Set(list.map(p => normCode(p.erpCode))), learnAfter);
    const id = (r: { ruleType: string; pattern: string }) => `${r.ruleType}|${r.pattern}`;
    const fresh: Rule[] = [];
    for (const r of learned) {
        const old = have.find(h => id(h) === id(r));
        const values = { confidence: String(r.confidence), examples: JSON.stringify(r.examples) };
        if (old) {
            if (old.status !== "deleted" && old.source !== "manual")
                await db.update(transformationRules).set(values).where(eq(transformationRules.id, old.id));
            continue;
        }
        await db.insert(transformationRules).values({ supplierId, ruleType: r.ruleType, pattern: r.pattern, ...values });
        fresh.push(r);
    }
    // A learned rule that the choices no longer support goes away.
    const gone = have.filter(h => h.source !== "manual" && (h.status ?? "active") === "active" && !learned.some(r => id(r) === id(h)));
    if (gone.length) await db.delete(transformationRules).where(inArray(transformationRules.id, gone.map(g => g.id)));
    return fresh;
}

/** The same item, matched by the app to another product on invoices under review, is looked at again. */
async function reopen(supplierId: number, line: InvoiceLineItem, erpCode: string) {
    const db = await database();
    const code = normCode(line.supplierCode), text = normText(line.description);
    const invs = await db.select({ id: invoices.id }).from(invoices)
        .where(and(eq(invoices.status, "review_needed"), eq(invoices.supplierId, supplierId)));
    for (const part of chunks(invs.map(i => i.id))) {
        const wrong = (await db.select().from(invoiceLineItems)
            .where(and(inArray(invoiceLineItems.invoiceId, part), eq(invoiceLineItems.matchStatus, "matched"))))
            .filter(l => l.erpCode !== erpCode
                && (code ? normCode(l.supplierCode) === code : !normCode(l.supplierCode) && normText(l.description) === text));
        if (wrong.length)
            await db.update(invoiceLineItems).set({ erpCode: null, matchStatus: "pending", matchConfidence: null, matchMethod: null })
                .where(inArray(invoiceLineItems.id, wrong.map(l => l.id)));
    }
}

export async function chooseProduct(o: { lineItemId: number; erpCode: string; addToList: boolean; userId: number }) {
    const db = await database();
    const { line, inv } = await lineWithInvoice(o.lineItemId);
    const settings = await matchSettings(o.userId);
    let product = (await allProducts()).find(p => normCode(p.erpCode) === normCode(o.erpCode));
    let added = false;
    if (!product) {
        if (!o.addToList) return { ok: false as const, reason: "not_in_list" as const };
        await addProduct({
            erpCode: o.erpCode, description: line.description ?? "", unit: line.unit || undefined,
            vatRate: line.vatRate || undefined,
        }, "invoice");
        product = (await allProducts()).find(p => normCode(p.erpCode) === normCode(o.erpCode))!;
        added = true;
    }
    const supplierId = await supplierOfInvoice(inv);

    // A rule that gave the answer being corrected loses a point.
    if (line.matchMethod === "rule" && line.erpCode && line.erpCode !== product.erpCode && supplierId) {
        for (const r of (await loadSupplier(supplierId)).rules)
            if (applyRule(r, line.supplierCode ?? "") === normCode(line.erpCode))
                await db.update(transformationRules).set({ successCount: sql`${transformationRules.successCount} - 1` })
                    .where(and(eq(transformationRules.id, r.id!), sql`${transformationRules.successCount} > 0`));
    }
    await db.update(invoiceLineItems).set({
        erpCode: product.erpCode, matchStatus: "manual", matchConfidence: "100", matchMethod: "choice",
    }).where(eq(invoiceLineItems.id, line.id));

    const hasKey = !!normCode(line.supplierCode) || !!normText(line.description);
    const remembered = settings.learn && !!supplierId && hasKey;
    let rules: Rule[] = [], also = 0;
    if (remembered) {
        const saved = await saveMapping({ supplierId, supplierCode: line.supplierCode, description: line.description, erpCode: product.erpCode });
        if (saved !== "same") await reopen(supplierId, line, product.erpCode);
        rules = await relearn(supplierId, settings.learnAfter);
        also = (await rematchWaiting(o.userId, supplierId)).matched;
    }
    return {
        ok: true as const, erpCode: product.erpCode, added, remembered,
        notRemembered: remembered ? null : !settings.learn ? "off" as const : !supplierId ? "no_supplier" as const : "empty_line" as const,
        newRules: rules.map(r => ({ ruleType: r.ruleType as RuleType, pattern: r.pattern })), also,
    };
}

export async function listRules() {
    const db = await database();
    const [rules, sup] = await Promise.all([db.select().from(transformationRules), db.select().from(suppliers)]);
    const names = new Map(sup.map(s => [s.id, s.name]));
    return rules.filter(r => r.status !== "deleted")
        .map(r => ({ ...r, supplierName: names.get(r.supplierId) ?? "" }))
        .sort((a, b) => Number(b.confidence) - Number(a.confidence));
}

/** What a rule would give for a code, and whether we have that product. */
export async function tryRule(rule: { ruleType: RuleType; pattern: string }, code: string) {
    const result = applyRule(rule, code);
    const product = result ? (await allProducts()).find(p => normCode(p.erpCode) === result) : undefined;
    return { result, product: product ? { erpCode: product.erpCode, description: product.description } : null };
}
