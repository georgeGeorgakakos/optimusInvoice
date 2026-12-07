/**
 * Per-invoice processing time, shared by the invoice list and the detail page.
 *
 * Sources (all written by the server):
 *   invoice.startedAt / processedAt     — set by the queue claim and the final status
 *   invoice.queuedAt                    — set when the invoice was queued
 *   extractedData._timing               — written by invoiceProcessor:
 *       startedAt          pipeline start (works for "Process with ML" re-runs too)
 *       extractionSeconds  classify + read / OCR / vision step
 *       engineSeconds      what the extraction service reports for the engine
 *       engine             engine that produced the result
 */

export type ProcessingTiming = {
  /** Start of processing → final status. Null while still running / unknown. */
  totalSeconds: number | null;
  extractionSeconds: number | null;
  engineSeconds: number | null;
  /** Time spent waiting in the queue before a worker picked it up. */
  queueSeconds: number | null;
  engine: string | null;
};

const toMs = (v: unknown): number | null => {
  if (!v) return null;
  const t = new Date(v as any).getTime();
  return Number.isFinite(t) ? t : null;
};

const num = (v: unknown): number | null =>
    typeof v === "number" && Number.isFinite(v) ? v : null;

export function getProcessingTiming(invoice: any, extracted?: any): ProcessingTiming {
  let ex = extracted;
  if (ex === undefined && typeof invoice?.extractedData === "string") {
    try { ex = JSON.parse(invoice.extractedData); } catch { ex = undefined; }
  }
  const timing = ex?._timing ?? {};

  const end = toMs(invoice?.processedAt);
  // Prefer the pipeline's own start (covers manual re-runs); fall back to the
  // queue claim time. Ignore a start that lies after the end (stale value).
  const starts = [toMs(timing.startedAt), toMs(invoice?.startedAt)].filter(
      (s): s is number => s !== null && end !== null && s <= end,
  );
  const start = starts.length ? starts[0] : null;
  const totalSeconds = start !== null && end !== null ? (end - start) / 1000 : null;

  const queued = toMs(invoice?.queuedAt);
  const claimed = toMs(invoice?.startedAt);
  const queueSeconds =
      queued !== null && claimed !== null && claimed >= queued ? (claimed - queued) / 1000 : null;

  return {
    totalSeconds,
    extractionSeconds: num(timing.extractionSeconds),
    engineSeconds: num(timing.engineSeconds),
    queueSeconds,
    engine: timing.engine ?? ex?._vlm_engine ?? invoice?.engine ?? null,
  };
}

/** 0.4 s · 42 s · 7 min 04 s · 1 h 02 min */
export function fmtDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return "—";
  if (seconds < 10) return `${seconds.toFixed(1)} s`;
  if (seconds < 60) return `${Math.round(seconds)} s`;
  const m = Math.floor(seconds / 60);
  if (m < 60) return `${m} min ${String(Math.round(seconds - m * 60)).padStart(2, "0")} s`;
  const h = Math.floor(m / 60);
  return `${h} h ${String(m - h * 60).padStart(2, "0")} min`;
}

/** Tailwind classes for a duration chip: green < 1 min, amber < 4 min, red above. */
export function durationTone(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined) return "bg-slate-50 text-slate-500 border-slate-200";
  if (seconds < 60) return "bg-emerald-50 text-emerald-700 border-emerald-200";
  if (seconds < 240) return "bg-amber-50 text-amber-800 border-amber-200";
  return "bg-red-50 text-red-700 border-red-200";
}
