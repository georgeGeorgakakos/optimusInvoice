/** What one line of an invoice means. The same four as LINES in layout_template.py. */
export const LINE_KINDS = ["unit", "amount", "gross", "gross_amount"] as const;
export type LineKind = (typeof LINE_KINDS)[number];

export const LINE_NAMES: Record<LineKind, string> = {
    unit: "Quantity × price = net amount",
    amount: "Only a net amount",
    gross: "Quantity × price, VAT included",
    gross_amount: "Only an amount, VAT included",
};

export interface LineExample {
    description: string;
    quantity: number | null;
    price: number | null;
    amount: number | null;
    vat: number | null;
    net: number | null;
}

const show = (n: number | null, digits = 2) =>
    n === null ? "?" : n.toLocaleString("el-GR", { minimumFractionDigits: digits, maximumFractionDigits: Math.max(digits, 2) });

/** "2 × 100,00 = 200,00 net, VAT 24%" */
export function lineSentence(kind: LineKind, e: LineExample): string {
    const vat = e.vat === null ? "" : `, VAT ${show(e.vat, 0)}%`;
    const work = kind === "unit" || kind === "gross" ? `${show(e.quantity, 0)} × ${show(e.price)} = ${show(e.amount)}` : show(e.amount);
    return kind === "gross" || kind === "gross_amount" ? `${work} with VAT → ${show(e.net)} net${vat}` : `${work} net${vat}`;
}
