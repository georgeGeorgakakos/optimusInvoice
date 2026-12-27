/**
 * speed.ts — how long invoices really took, by the way in which they were read. Pure calculations.
 *
 * The times come with every invoice (extractedData._timing). Nothing has to run again.
 */
export const WAYS = {
    e_invoice: { name: "E-invoice data", note: "XML inside the PDF", model: false },
    template: { name: "Your template", note: "Digital PDF", model: false },
    layout: { name: "Page layout", note: "Digital PDF", model: false },
    scan_template: { name: "OCR and your template", note: "Scan", model: false },
    scan_layout: { name: "OCR and page layout", note: "Scan", model: false },
    question: { name: "Page layout and a short question", note: "Text model", model: true },
    text: { name: "PDF text", note: "Text model reads all of it", model: true },
    ocr_text: { name: "OCR engine", note: "MinerU, Surya or PaddleOCR, then the text model", model: true },
    vision: { name: "Vision model", note: "Looks at the page", model: true },
} as const;
export type Way = keyof typeof WAYS;
export const STEPS: Record<string, string> = {
    page: "Page and OCR", template: "Template", layout: "Page layout", question: "Short question",
    model_read: "Model reads", model_write: "Model writes",
};

export function wayOf(d: any): Way | null {
    const how = String(d?._vlm_extraction_method ?? ""), engine = String(d?._vlm_engine ?? ""), scan = d?._timing?.scan === true;
    if (how === "e_invoice") return "e_invoice";
    if (how === "supplier_template") return scan ? "scan_template" : "template";
    if (how === "auto_layout_llm") return "question";
    if (how === "auto_layout" || how === "auto_layout_partial") return scan ? "scan_layout" : "layout";
    if (how === "native_text") return "text";
    if (/qwen3|qwen_vl|gemma/.test(engine)) return "vision";
    return how === "ocr_image" || how === "markdown" || /surya|mineru|paddle/.test(engine) ? "ocr_text" : null;
}
/** The value below which the share `p` of the numbers lies, between two neighbours when needed. */
export function quantile(numbers: number[], p: number): number | null {
    if (!numbers.length) return null;
    const s = [...numbers].sort((a, b) => a - b), at = (s.length - 1) * p, i = Math.floor(at);
    return s[i] + (s[Math.min(i + 1, s.length - 1)] - s[i]) * (at - i);
}
export interface Took { way: Way; engine: string; seconds: number; waited: number | null; steps: Record<string, number> | null; tokens: { prompt_tokens?: number | null; completion_tokens?: number | null; gen_tok_per_s?: number | null } | null; at: string }
export function tookOf(d: any): Took | null {
    const t = d?._timing, way = wayOf(d);
    if (!way || !t || !Number.isFinite(Number(t.extractionSeconds)) || t.extractionSeconds === null) return null;
    return { way, engine: String(d._vlm_engine ?? ""), seconds: Number(t.extractionSeconds), waited: typeof t.waitedSeconds === "number" ? t.waitedSeconds : null, steps: t.steps ?? null, tokens: t.tokens ?? null, at: String(t.startedAt ?? "") };
}
export interface SpeedRow { way: Way; engine: string | null; n: number; median: number; slow: number; waited: number | null; steps: { key: string; seconds: number }[]; writes: number | null }
export interface Speed { n: number; without: number; median: number | null; waited: number | null; rows: SpeedRow[] }
/** `median` and the time that nine of ten invoices stay below. OCR engines and vision models are listed one by one. */
export function speedOf(all: Took[]): Speed {
    const groups = new Map<string, Took[]>();
    for (const t of all) { const key = t.way === "vision" || t.way === "ocr_text" ? `${t.way}:${t.engine}` : t.way; groups.set(key, [...(groups.get(key) ?? []), t]); }
    const nums = (list: (number | null | undefined)[]) => list.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
    const rows = [...groups].map(([key, list]) => ({
        way: list[0].way, engine: key.includes(":") ? list[0].engine : null, n: list.length, median: quantile(list.map(t => t.seconds), 0.5)!, slow: quantile(list.map(t => t.seconds), 0.9)!, waited: quantile(nums(list.map(t => t.waited)), 0.5),
        steps: Object.keys(STEPS).map(k => ({ key: k, seconds: quantile(nums(list.map(t => t.steps?.[k])), 0.5) ?? 0 })).filter(s => s.seconds >= 0.05),
        writes: quantile(nums(list.map(t => t.tokens?.gen_tok_per_s)), 0.5),
    })).sort((a, b) => a.median - b.median);
    return { n: all.length, without: all.filter(t => !WAYS[t.way].model).length, median: quantile(all.map(t => t.seconds), 0.5), waited: quantile(nums(all.map(t => t.waited)), 0.5), rows };
}
