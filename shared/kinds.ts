/**
 * kinds.ts — what an expense is: one choice gives the myDATA category, the E3 code and the account
 *
 * Sources
 *   categories and E3 codes   AADE, myDATA REST API v2.0.1 (January 2026), appendices 8.10 and 8.11
 *   accounts                  Law 4308/2014 (Greek Accounting Standards), annex Γ, chart of accounts
 *
 * The three are joined here as a starting point. The accountant can change each one in the app.
 */
import { plain } from "./search";

export interface Kind { name: string; category: string; e3: string; account: string; /** The VAT can't be deducted and is part of the cost. */ noVat?: boolean }
export const KINDS = {
    goods: { name: "Goods for resale", category: "category2_1", e3: "E3_102_001", account: "20.02" },
    materials: { name: "Raw materials", category: "category2_2", e3: "E3_202_001", account: "24.02" },
    services: { name: "Services and fees", category: "category2_3", e3: "E3_585_009", account: "64.01" },
    services_abroad: { name: "Services from abroad", category: "category2_3", e3: "E3_585_010", account: "64.01" },
    energy: { name: "Energy", category: "category2_4", e3: "E3_585_011", account: "64.02" },
    water: { name: "Water", category: "category2_4", e3: "E3_585_012", account: "64.03" },
    telecom: { name: "Telephone and internet", category: "category2_4", e3: "E3_585_013", account: "64.04" },
    rent: { name: "Rent", category: "category2_4", e3: "E3_585_014", account: "64.05" },
    insurance: { name: "Insurance", category: "category2_4", e3: "E3_585_016", account: "64.06" },
    transport: { name: "Transport", category: "category2_4", e3: "E3_585_016", account: "64.07" },
    consumables: { name: "Consumables", category: "category2_4", e3: "E3_585_016", account: "64.08" },
    repairs: { name: "Repairs and maintenance", category: "category2_4", e3: "E3_585_016", account: "64.09" },
    advertising: { name: "Advertising", category: "category2_4", e3: "E3_585_015", account: "64.10" },
    travel: { name: "Travel", category: "category2_4", e3: "E3_585_006", account: "64.12" },
    hospitality: { name: "Hospitality", category: "category2_5", e3: "E3_585_005", account: "64.12", noVat: true },
    fees: { name: "Taxes and fees", category: "category2_5", e3: "E3_585_016", account: "64.11", noVat: true },
    bank: { name: "Bank costs", category: "category2_4", e3: "E3_586", account: "65.05" },
    other: { name: "Other expenses", category: "category2_4", e3: "E3_585_016", account: "64.12" },
    equipment: { name: "Equipment (fixed asset)", category: "category2_7", e3: "E3_882_001", account: "15" },
} as const satisfies Record<string, Kind>;
export type KindId = keyof typeof KINDS;
export const KIND_IDS = Object.keys(KINDS) as KindId[];
export type Plan = Record<KindId, Kind>;

export const CATEGORIES: Record<string, string> = {
    category2_1: "Αγορές εμπορευμάτων", category2_2: "Αγορές Α'-Β' υλών", category2_3: "Λήψη υπηρεσιών", category2_4: "Γενικά έξοδα με δικαίωμα έκπτωσης ΦΠΑ",
    category2_5: "Γενικά έξοδα χωρίς δικαίωμα έκπτωσης ΦΠΑ", category2_7: "Αγορές παγίων",
};
export const ACCOUNTS: Record<string, string> = {
    "15": "Λοιπός εξοπλισμός", "20.02": "Αγορές εμπορευμάτων", "24.02": "Αγορές πρώτων υλών και υλικών", "38.01": "Ταμείο", "38.02": "Καταθέσεις όψεως", "50.01": "Προμηθευτές",
    "54.02.02": "ΦΠΑ εισροών", "54.03.02": "Παρακρατούμενοι φόροι", "64.01": "Αμοιβές για υπηρεσίες", "64.02": "Ενέργεια", "64.03": "Ύδρευση", "64.04": "Τηλεπικοινωνίες", "64.05": "Ενοίκια", "64.06": "Ασφάλιστρα",
    "64.07": "Μεταφορικά", "64.08": "Αναλώσιμα", "64.09": "Επισκευές και συντηρήσεις", "64.10": "Διαφήμιση και προβολή", "64.11": "Φόροι και τέλη", "64.12": "Λοιπά έξοδα", "65.05": "Λοιπά χρηματοοικονομικά έξοδα",
};

/** The plan with the accountant's changes. Anything that does not look like a code is ignored. */
export function planWith(changes: unknown): Plan {
    const c = (changes && typeof changes === "object" ? changes : {}) as Record<string, any>;
    return Object.fromEntries(KIND_IDS.map(id => {
        const base: Kind = KINDS[id], x = c[id] ?? {}, ok = (v: unknown, re: RegExp, d: string) => (typeof v === "string" && re.test(v) ? v : d);
        return [id, { ...base, category: ok(x.category, /^category2_\d{1,2}$/, base.category), e3: ok(x.e3, /^E3_\d{3}(_\d{3})?$/, base.e3), account: ok(x.account, /^\d{2}(\.\d{2}){0,3}$/, base.account), noVat: typeof x.noVat === "boolean" ? x.noVat : !!base.noVat }];
    })) as Plan;
}

/** Words that decide by themselves. Written as after plain(): capitals, no accents, Latin letters where they look the same. */
const RULES: [KindId, string[]][] = [
    ["telecom", ["INTEPNET", "INTERNET", "THΛEΦΩN", "TELECOM", "MOBILE", "KINHTHΣ", "BROADBAND", "ΣTAΘEPH"]], ["energy", ["HΛEKTPIK", "ENEPΓEIA", "ELECTRICITY", "KWH", "ΦYΣIKO AEPIO", "PEYMATOΣ", "ΠETPEΛAIO", "BENZINH", "DIESEL", "FUEL"]],
    ["water", ["YΔPEYΣ", "EYΔAΠ", "WATER SUPPLY", "AΠOXETEYΣ"]], ["rent", ["ENOIKI", "MIΣΘΩMA", "RENT ", "LEASE"]], ["insurance", ["AΣΦAΛIΣTP", "INSURANCE"]],
    ["transport", ["METAΦOPIK", "COURIER", "TAXYMETAΦOP", "SHIPPING", "FREIGHT", "KOMIΣTP", "TRANSPORT", "DELIVERY"]], ["advertising", ["ΔIAΦHMI", "ADVERTIS", "MARKETING", "ΠPOBOΛH"]],
    ["repairs", ["EΠIΣKEY", "ΣYNTHPHΣ", "MAINTENANCE", "REPAIR"]], ["bank", ["TPAΠEZIK", "ΠPOMHΘEIA TPAΠ", "BANK FEE", "COMMISSION"]], ["travel", ["AEPOΠOPIK", "EIΣITHPI", "FLIGHT", "TAXI", "ΔIAMON", "HOTEL"]],
    ["hospitality", ["EΣTIATOP", "RESTAURANT", "ΓEYMA", "CATERING"]],
    ["services", ["AMOIBH", "ΣYMBOYΛEYTIK", "YΠHPEΣI", "CONSULTING", "SERVICES", "ΛOΓIΣTIK", "ΔIKHΓOP", "MEΛETH", "ΣYMMETOXH ΣE EPEYN", "SUBSCRIPTION", "ΣYNΔPOMH"]],
];
/** By the words of the description alone, else null. */
export function kindByWords(description: string | null | undefined): KindId | null {
    const t = ` ${plain(description ?? "").replace(/[^\p{L}\p{N}]+/gu, " ")} `;
    return RULES.find(([, words]) => words.some(w => t.includes(` ${w}`)))?.[0] ?? null;
}
