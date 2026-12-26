/**
 * carbon.ts — an estimate of the emissions behind the purchases, from the money that was spent
 *
 * Factors: US EPA, Supply Chain Greenhouse Gas Emission Factors v1.3 by NAICS-6 (2024), "with margins",
 * kg CO2e per US dollar of 2022 at purchaser prices, https://doi.org/10.23719/1531143.
 * They describe the US economy. For Greece the result shows the order of size and where to look first,
 * not a measurement. Electricity has no factor here: its emissions follow the kWh and the country.
 */
import { plain } from "./search";

export interface Group { name: string; /** Also used for the comparison by meaning. */ about: string; naics: string; factor: number | null; words: string[] }
export const GROUPS = {
    paper: { name: "Paper", about: "Χαρτί εκτύπωσης, φωτοαντιγραφικό χαρτί Α4. Copy and printing paper", naics: "322121", factor: 0.649, words: ["XAPTI A", "XAPTI ΦΩT", "XAPTI EKT", "ΦΩTOTYΠIKO XAPT", "COPY PAPER", "PAPER A"] },
    tissue: { name: "Toilet and kitchen paper", about: "Χαρτί υγείας, χαρτί κουζίνας, χαρτοπετσέτες. Toilet paper, kitchen rolls, napkins", naics: "322291", factor: 0.34, words: ["XAPTI YΓEIAΣ", "XAPTI KOYZINAΣ", "XAPTOΠETΣ", "XEIPOΠETΣ", "TOILET PAPER", "TISSUE"] },
    stationery: { name: "Notebooks and envelopes", about: "Τετράδια, μπλοκ, φάκελοι αλληλογραφίας. Notebooks, envelopes, notepads", naics: "322230", factor: 0.296, words: ["TETPAΔI", "ΦAKEΛOI AΛΛ", "ENVELOPE", "NOTEBOOK A", "MΠΛOK"] },
    office: { name: "Office supplies", about: "Στυλό, μαρκαδόροι, ντοσιέ, συρραπτικά, ετικέτες. Pens, folders, staplers, labels", naics: "339940", factor: 0.265, words: ["ΣTYΛO", "NTOΣIE", "ΣYPPAΠT", "MAPKAΔOP", "KΛAΣEP", "FOLDER", "PENS", "STAPLER"] },
    ink: { name: "Ink and toner", about: "Μελάνι εκτυπωτή, toner. Printer ink and toner cartridges", naics: "325910", factor: 0.386, words: ["MEΛANI", "TONEP", "TONER", "INK "] },
    cleaning: { name: "Cleaning products", about: "Χλωρίνη, απορρυπαντικό, καθαριστικό, σαπούνι. Bleach, detergent, soap, cleaner", naics: "325611", factor: 0.355, words: ["XΛΩPIN", "AΠOPPYΠ", "KAΘAPIΣTIK", "ΣAΠOYN", "BLEACH", "DETERGENT", "SOAP"] },
    plastic: { name: "Plastic bags", about: "Σακούλες απορριμμάτων, πλαστικές σακούλες. Plastic and garbage bags", naics: "326111", factor: 0.544, words: ["ΣAKOYΛ", "GARBAGE BAG", "PLASTIC BAG"] },
    food: { name: "Food", about: "Τρόφιμα, συσκευασμένα προϊόντα διατροφής. Food and groceries", naics: "311999", factor: 0.401, words: ["TPOΦIM", "GROCER"] },
    coffee: { name: "Coffee and tea", about: "Καφές, τσάι. Coffee and tea", naics: "311920", factor: 0.353, words: ["KAΦEΣ", "TΣAI", "COFFEE", "ESPRESSO"] },
    computers: { name: "Computers", about: "Υπολογιστής, laptop, server, οθόνη. Computers, laptops, servers", naics: "334111", factor: 0.058, words: ["LAPTOP", "YΠOΛOΓIΣTHΣ", "SERVER ", "DESKTOP PC", "NOTEBOOK PC"] },
    printers: { name: "Printers and copiers", about: "Εκτυπωτής, φωτοτυπικό μηχάνημα. Printers and photocopiers", naics: "333316", factor: 0.135, words: ["EKTYΠΩTHΣ", "PRINTER", "ΦΩTOTYΠIKO MHX"] },
    furniture: { name: "Office furniture", about: "Γραφείο, καρέκλα γραφείου, βιβλιοθήκη, ράφια. Desks, office chairs, shelves", naics: "337214", factor: 0.24, words: ["KAPEKΛ", "EΠIΠΛ", "FURNITURE"] },
    lamps: { name: "Lamps", about: "Λαμπτήρας LED, λάμπα, φωτιστικό. Lamps and light bulbs", naics: "335110", factor: 0.173, words: ["ΛAMΠTHP", "ΛAMΠA", "LAMP", "BULB"] },
    hardware: { name: "Tools and hardware", about: "Εργαλεία, βίδες, κλειδαριές. Tools, screws, locks", naics: "332510", factor: 0.191, words: ["EPΓAΛEI", "BIΔEΣ", "KΛEIΔAPI", "SCREWS"] },
    paint: { name: "Paint", about: "Χρώματα βαφής, βερνίκι. Paint and coatings", naics: "325510", factor: 0.291, words: ["XPΩMA ", "BAΦH", "BEPNIKI", "PAINT"] },
    clothing: { name: "Work clothes", about: "Ρούχα εργασίας, στολές, γάντια. Work clothes, uniforms, gloves", naics: "315990", factor: 0.12, words: ["ΣTOΛH", "ΓANTIA", "UNIFORM", "GLOVES"] },
    medical: { name: "Medical supplies", about: "Υγειονομικό υλικό, μάσκες, φαρμακείο. Medical supplies, masks, first aid", naics: "339113", factor: 0.14, words: ["YΓEIONOMIK", "MAΣKEΣ", "FIRST AID"] },
    printing: { name: "Printing services", about: "Εκτυπώσεις φυλλαδίων, αφίσες, κάρτες. Printing of leaflets, posters, cards", naics: "323111", factor: 0.236, words: ["EKTYΠΩΣEIΣ", "EKTYΠΩΣH", "PRINTING SERV"] },
    software: { name: "Software", about: "Άδεια λογισμικού, συνδρομή λογισμικού. Software licences and subscriptions", naics: "511210", factor: 0.08, words: ["ΛOΓIΣMIK", "SOFTWARE", "LICENSE", "LICENCE", "SUBSCRIPTION"] },
    it: { name: "IT services", about: "Υπηρεσίες πληροφορικής, ανάπτυξη εφαρμογών, cloud. IT and programming services", naics: "541511", factor: 0.084, words: ["ΠΛHPOΦOPIK", "PROGRAMMING", "CLOUD", "HOSTING"] },
    consulting: { name: "Consulting and research", about: "Συμβουλευτικές υπηρεσίες, ερευνητικό πρόγραμμα, μελέτη. Consulting, research project", naics: "541611", factor: 0.078, words: ["ΣYMBOYΛEYT", "EPEYNHTIK", "CONSULTING", "MEΛETH"] },
    lawyers: { name: "Lawyers", about: "Δικηγόρος, νομικές υπηρεσίες. Legal services", naics: "541110", factor: 0.041, words: ["ΔIKHΓOP", "NOMIKE", "LEGAL"] },
    accountants: { name: "Accountants", about: "Λογιστής, λογιστικές υπηρεσίες. Accounting services", naics: "541211", factor: 0.054, words: ["ΛOΓIΣTIKE", "ΛOΓIΣTHΣ", "ACCOUNTING"] },
    telecom: { name: "Telephone and internet", about: "Τηλέφωνο, σύνδεση internet. Telephone and internet connection", naics: "517311", factor: 0.075, words: ["INTERNET", "THΛEΦΩN", "TELECOM", "KINHTH"] },
    cleaning_service: { name: "Cleaning services", about: "Υπηρεσίες καθαρισμού γραφείων. Cleaning and janitorial services", naics: "561720", factor: 0.214, words: ["KAΘAPIΣMOΣ", "KAΘAPIΣMOY", "CLEANING SERV"] },
    security: { name: "Security services", about: "Υπηρεσίες φύλαξης, security. Guards and patrol", naics: "561612", factor: 0.074, words: ["ΦYΛAΞH", "SECURITY SERV"] },
    training: { name: "Training", about: "Σεμινάριο, εκπαίδευση προσωπικού. Training and seminars", naics: "611430", factor: 0.108, words: ["ΣEMINAPI", "EKΠAIΔEYΣ", "TRAINING"] },
    trucking: { name: "Road transport", about: "Μεταφορά εμπορευμάτων με φορτηγό. Freight by truck", naics: "484110", factor: 0.595, words: ["METAΦOPIK", "FREIGHT"] },
    courier: { name: "Courier", about: "Ταχυμεταφορά, courier, αποστολή δέματος. Courier and parcel delivery", naics: "492110", factor: 0.303, words: ["COURIER", "TAXYMETAΦ"] },
    fuel: { name: "Vehicle and heating fuel", about: "Βενζίνη, πετρέλαιο κίνησης, πετρέλαιο θέρμανσης. Petrol, diesel, heating oil", naics: "324110", factor: 0.27, words: ["BENZIN", "ΠETPEΛAI", "DIESEL", "FUEL"] },
    gas: { name: "Natural gas", about: "Φυσικό αέριο. Natural gas supply", naics: "221210", factor: 0.532, words: ["ΦYΣIKO AEPI", "NATURAL GAS"] },
    electricity: { name: "Electricity", about: "Ηλεκτρικό ρεύμα, κιλοβατώρες, λογαριασμός ρεύματος. Electricity bill, kWh", naics: "", factor: null, words: ["HΛEKTPIK", "KWH", "ELECTRICITY", "PEYMA"] },
    water: { name: "Water", about: "Νερό ύδρευσης, ΕΥΔΑΠ. Water supply bill", naics: "221310", factor: 0.578, words: ["YΔPEYΣ", "EYΔAΠ"] },
    waste: { name: "Waste collection", about: "Αποκομιδή απορριμμάτων, ανακύκλωση. Waste collection and recycling", naics: "562111", factor: 0.988, words: ["AΠOKOMIΔ", "WASTE"] },
    rent: { name: "Rent", about: "Ενοίκιο γραφείου, μίσθωμα καταστήματος. Rent of an office or shop", naics: "531120", factor: 0.246, words: ["ENOIKI", "MIΣΘΩMA"] },
    insurance: { name: "Insurance", about: "Ασφάλιστρα, ασφαλιστήριο. Insurance premium", naics: "524126", factor: 0.033, words: ["AΣΦAΛIΣTP", "INSURANCE"] },
    hotels: { name: "Hotels", about: "Διαμονή σε ξενοδοχείο. Hotel stay", naics: "721110", factor: 0.145, words: ["ΞENOΔOX", "ΔIAMONH", "HOTEL"] },
    restaurants: { name: "Restaurants", about: "Γεύμα σε εστιατόριο, catering. Restaurant meals and catering", naics: "722511", factor: 0.194, words: ["EΣTIATOP", "ΓEYMA", "CATERING", "RESTAURANT"] },
    repairs: { name: "Repair of machines", about: "Επισκευή υπολογιστή και μηχανών γραφείου, συντήρηση. Repair of computers and office machines", naics: "811212", factor: 0.076, words: ["EΠIΣKEYH", "ΣYNTHPHΣ", "REPAIR", "MAINTENANCE"] },
    cars: { name: "Car repair", about: "Service αυτοκινήτου, συνεργείο. Car repair", naics: "811111", factor: 0.103, words: ["ΣYNEPΓEIO", "AYTOKINHT"] },
} as const satisfies Record<string, Group>;
export type GroupId = keyof typeof GROUPS;
export const GROUP_IDS = Object.keys(GROUPS) as GroupId[];
/** Average reference rate of the European Central Bank for 2022: the factors are for dollars of that year. */
export const USD_PER_EUR_2022 = 1.053;

export function groupByWords(description: string | null | undefined): GroupId | null {
    const t = ` ${plain(description ?? "").replace(/[^\p{L}\p{N}]+/gu, " ")} `;
    let best: GroupId | null = null, length = 0;
    for (const id of GROUP_IDS) for (const w of GROUPS[id].words as readonly string[]) if (w.length > length && t.includes(` ${w}`)) { best = id; length = w.length; }
    return best;
}
export interface CarbonSettings { usdPerEur: number; /** kg CO2e per euro, set by the person. */ own: Partial<Record<GroupId, number>> }
export function carbonSettings(v: unknown): CarbonSettings {
    const x = (v && typeof v === "object" ? v : {}) as any, own: CarbonSettings["own"] = {};
    for (const id of GROUP_IDS) { const n = Number(x.own?.[id]); if (x.own?.[id] !== undefined && x.own[id] !== null && Number.isFinite(n) && n >= 0 && n <= 100) own[id] = n; }
    const rate = Number(x.usdPerEur);
    return { usdPerEur: Number.isFinite(rate) && rate > 0.3 && rate < 3 ? rate : USD_PER_EUR_2022, own };
}
/** kg CO2e for one euro without VAT, or null. */
export const perEuro = (id: GroupId, s: CarbonSettings): number | null => s.own[id] ?? (GROUPS[id].factor === null ? null : GROUPS[id].factor! * s.usdPerEur);
