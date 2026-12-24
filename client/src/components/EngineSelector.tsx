/**
 * EngineSelector — default extraction engine picker for Configuration.
 *
 * Two views over the same setting (settings.vlmEngine):
 *   • Guided (default): three questions → a recommended engine, why, and the
 *     processing path, plus two alternatives and a direct-pick grid.
 *   • Advanced ("Compare all engines"): the full comparison table, filterable by
 *     path, with how-it-works / best-for / speed / runtime per engine.
 *
 * Speeds are labelled with their source (measured, early estimate, to measure)
 * so the UI never claims a timing that was not observed on this CPU.
 * Selecting an engine only changes the setting in the page; the page's own
 * "Save Settings" button persists it.
 */
import { useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  Check,
  ChevronDown,
  SlidersHorizontal,
  Sparkles,
  Wand2,
} from "lucide-react";

type Path = "A" | "B" | "A/B";
type Group = "rec" | "spec" | "cmp" | "off";

export type Engine = {
  id: string;
  name: string;
  sub: string;
  path: Path;
  group: Group;
  how: string;
  best: string;
  runtime: string;
  speed: string;
  /** Seconds per invoice for the speed bar; null = not measured. */
  secs: number | null;
  /** Where the speed figure comes from. */
  measure: string;
  experimental?: boolean;
};

export const ENGINES: Engine[] = [
  {
    id: "auto", name: "Auto", sub: "pdfplumber / MinerU → Qwen2.5-3B", path: "A", group: "rec",
    how: "Digital PDF: reads the text and its layout, and skips the model when the numbers prove the result. Otherwise, and for scans (MinerU, or Surya if MinerU is down), Qwen2.5-3B maps the text to invoice fields.",
    best: "Every invoice. The default the paper argues for.",
    runtime: "llama.cpp · Q4_K_M", speed: "Under 1 s if clear, else LLM", secs: 20, measure: "LLM: 5 min 20 s measured on this PC",
  },
  {
    id: "qwen35_local", name: "Qwen3.5-4B", sub: "Vision → JSON", path: "B", group: "rec",
    how: "Looks at the page image and writes the invoice JSON directly.",
    best: "First choice for a hard scanned invoice.",
    runtime: "llama.cpp · Q4_K_M", speed: "≈ half of Qwen3-VL-8B", secs: 210, measure: "Estimate",
  },
  {
    id: "mineru", name: "MinerU", sub: "Reader → Qwen2.5-3B", path: "A", group: "spec",
    how: "Always converts the PDF to Markdown (tables kept), then the text model maps it.",
    best: "Scanned invoices with complex tables.",
    runtime: "CPU pipeline", speed: "Not measured", secs: null, measure: "To measure",
  },
  {
    id: "qwen3vl_local", name: "Qwen3-VL-8B", sub: "Vision → JSON", path: "B", group: "spec",
    how: "Larger vision model; reads stamps, overlaps and unusual layouts.",
    best: "The hardest layouts, when time is no issue.",
    runtime: "llama.cpp · Q4_K_M", speed: "≈7 min / invoice", secs: 420, measure: "Early estimate",
  },
  {
    id: "gemma_vl_local", name: "Gemma 3 4B", sub: "Vision → JSON", path: "B", group: "spec",
    how: "Independent vision model from a different family.",
    best: "A second opinion on a disputed invoice.",
    runtime: "llama.cpp · Q4_K_M", speed: "≤2.5 min / page", secs: 150, measure: "Measured (Table 1)",
  },
  {
    id: "surya", name: "Surya", sub: "OCR → Qwen2.5-3B", path: "A", group: "cmp",
    how: "Always runs image OCR, even on digital PDFs.",
    best: "Comparisons only; Auto already falls back to it.",
    runtime: "transformers · fp32", speed: "3–4 min / page", secs: 210, measure: "Early logs",
  },
  {
    id: "paddle_ocr", name: "PaddleOCR", sub: "PP-StructureV3 → KIE", path: "A/B", group: "cmp",
    how: "Table-aware reader; its own second step can emit the JSON.",
    best: "Table-heavy Greek scans. Experimental.",
    runtime: "CPU pipeline", speed: "Not measured", secs: null, measure: "To measure", experimental: true,
  },
  {
    id: "qwen_vl_local", name: "Qwen2.5-VL-3B", sub: "Vision → JSON", path: "B", group: "cmp",
    how: "Reference vision model, unquantised.",
    best: "Baseline for the paper only.",
    runtime: "transformers · fp32", speed: "≈10 min / invoice", secs: 603, measure: "Measured (603 s)",
  },
  { id: "got_ocr2", name: "GOT-OCR2", sub: "Generative OCR", path: "A", group: "off", how: "Conflicts with transformers 4.52.", best: "", runtime: "", speed: "", secs: null, measure: "" },
  { id: "olmocr", name: "olmOCR-2-7B", sub: "Vision → JSON", path: "B", group: "off", how: "Needs vLLM and a GPU.", best: "", runtime: "", speed: "", secs: null, measure: "" },
  { id: "marker", name: "Marker", sub: "PDF → Markdown", path: "A", group: "off", how: "Conflicts with current dependencies.", best: "", runtime: "", speed: "", secs: null, measure: "" },
  { id: "qwen_vl", name: "Qwen2.5-VL (vLLM)", sub: "Vision → JSON", path: "B", group: "off", how: "Needs vLLM and a GPU.", best: "", runtime: "", speed: "", secs: null, measure: "" },
];

const byId = (id: string) => ENGINES.find(e => e.id === id) ?? ENGINES[0];
const AVAILABLE = ENGINES.filter(e => e.group !== "off");
const OFF = ENGINES.filter(e => e.group === "off");

/* ── small presentational helpers ─────────────────────────────────────────── */

function PathBadge({ path, dark = false }: { path: Path; dark?: boolean }) {
  const vision = path === "B";
  const cls = dark
    ? vision ? "bg-amber-500 text-slate-900" : "bg-blue-800 text-white"
    : vision ? "bg-amber-100 text-amber-800" : "bg-blue-100 text-blue-800";
  return <span className={`inline-flex shrink-0 items-center rounded-md px-2 py-0.5 text-[11px] font-bold ${cls}`}>{path}</span>;
}

function SpeedBar({ secs }: { secs: number | null }) {
  const pct = secs ? Math.max(6, Math.round((Math.log10(secs) / Math.log10(700)) * 100)) : 0;
  const color = secs == null ? "bg-slate-200" : secs < 60 ? "bg-emerald-500" : secs < 240 ? "bg-amber-500" : "bg-red-600";
  return (
    <span className="block h-1.5 w-full overflow-hidden rounded-full bg-slate-200" aria-hidden="true">
      <span className={`block h-full rounded-full ${color}`} style={{ width: `${pct}%` }} />
    </span>
  );
}

function Flow({ steps, dark = false }: { steps: string[]; dark?: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs">
      {steps.map((s, i) => (
        <span key={s + i} className="flex items-center gap-1.5">
          <span className={`rounded-full px-2.5 py-1 font-semibold ${dark ? "bg-slate-800 text-slate-200" : "border border-slate-200 bg-white text-slate-700"}`}>{s}</span>
          {i < steps.length - 1 && <ArrowRight className={`h-3.5 w-3.5 ${dark ? "text-slate-500" : "text-slate-400"}`} aria-hidden="true" />}
        </span>
      ))}
    </div>
  );
}

function flowFor(e: Engine, doc: string): string[] {
  if (e.path === "B") return ["PDF", "Page image", e.name, "Invoice JSON"];
  const reader =
    e.id === "surya" ? "Surya OCR"
      : e.id === "mineru" ? "MinerU Markdown"
      : e.id === "paddle_ocr" ? "PP-StructureV3"
      : doc === "digital" ? "pdfplumber text" : "MinerU / Surya";
  return ["PDF", reader, "Qwen2.5-3B", "Invoice JSON"];
}

/* ── guided picker ────────────────────────────────────────────────────────── */

type Answers = { doc: "digital" | "scanned" | "photo"; prio: "speed" | "accuracy"; hard: "no" | "yes" };

const QUESTIONS: { k: keyof Answers; title: string; hint: string; opts: [string, string][] }[] = [
  { k: "doc", title: "What do your invoices look like?", hint: "Digital PDFs have selectable text; scans and photos are images.",
    opts: [["digital", "Digital PDFs"], ["scanned", "Scanned"], ["photo", "Photos / phone"]] },
  { k: "prio", title: "What matters more?", hint: "On a CPU, vision models take minutes per page.",
    opts: [["speed", "Speed"], ["accuracy", "Accuracy"]] },
  { k: "hard", title: "Hard layouts?", hint: "Two-column headers, handwriting, stamps over text.",
    opts: [["no", "Mostly standard"], ["yes", "Stamps, overlaps, odd tables"]] },
];

function decide(a: Answers): { id: string; why: string; alts: string[] } {
  if (a.doc === "digital")
    return { id: "auto", why: "Your PDFs already carry their text, so Auto reads clear invoices in about a second without any model. Only the unclear ones go to the Qwen2.5-3B text model, which takes minutes.", alts: ["mineru", "qwen35_local"] };
  if (a.hard === "yes" || a.doc === "photo") {
    if (a.prio === "accuracy")
      return { id: "qwen3vl_local", why: "Hard layouts need a model that sees the page. The 8B vision model is the strongest reader you have; expect several minutes per invoice on this CPU.", alts: ["qwen35_local", "gemma_vl_local"] };
    return { id: "qwen35_local", why: "Hard layouts need a model that sees the page. Qwen3.5-4B is the fastest vision model you have, roughly half the time of the 8B.", alts: ["qwen3vl_local", "gemma_vl_local"] };
  }
  if (a.prio === "accuracy")
    return { id: "mineru", why: "Scanned but standard: MinerU keeps the table structure as Markdown, then the text model maps it. More reliable on tables than plain OCR.", alts: ["auto", "qwen35_local"] };
  return { id: "auto", why: "Scanned but standard: Auto sends scans to MinerU (Surya if MinerU is down) and then the text model. No vision model, so it stays fast.", alts: ["mineru", "qwen35_local"] };
}

function GuidedPicker({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const [a, setA] = useState<Answers>({ doc: "digital", prio: "speed", hard: "no" });
  const [direct, setDirect] = useState<string | null>(null);
  const rec = decide(a);
  const shownId = direct ?? rec.id;
  const shown = byId(shownId);
  const isCurrent = shownId === value;

  return (
    <div className="space-y-5">
      <div className="grid gap-5 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
        {/* Questions */}
        <div className="space-y-3">
          {QUESTIONS.map((q, i) => (
            <div key={q.k} role="group" aria-labelledby={`q-${q.k}`} className="space-y-2.5 rounded-xl border border-slate-200 bg-white p-4">
              <p id={`q-${q.k}`} className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                {i + 1} · {q.title}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {q.opts.map(([v, label]) => {
                  const on = a[q.k] === v;
                  return (
                    <button key={v} type="button" aria-pressed={on}
                      onClick={() => { setA({ ...a, [q.k]: v } as Answers); setDirect(null); }}
                      className={`min-h-9 rounded-lg border px-3 text-xs font-semibold transition-colors ${on ? "border-blue-800 bg-blue-800 text-white" : "border-slate-300 bg-white text-slate-700 hover:border-blue-400"}`}>
                      {label}
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] text-slate-500">{q.hint}</p>
            </div>
          ))}
        </div>

        {/* Recommendation */}
        <div className="space-y-3">
          <div className="space-y-4 rounded-2xl bg-slate-900 p-6 text-slate-200">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-widest text-amber-400">
                {direct ? "Your pick" : "Recommended for you"}
              </span>
              <span className="flex items-center gap-2 text-xs font-semibold text-slate-300">
                <PathBadge path={shown.path} dark />
                {shown.path === "B" ? "Vision" : "Read, then understand"}
              </span>
            </div>
            <div>
              <p className="font-heading text-3xl font-extrabold text-white">{shown.name}</p>
              <p className="text-sm text-slate-400">{shown.sub} · {shown.runtime}</p>
            </div>
            <p className="text-sm leading-relaxed text-slate-300">
              {direct ? `You picked this engine directly. ${shown.how}` : rec.why}
            </p>
            <Flow steps={flowFor(shown, a.doc)} dark />
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 pt-4">
              <div>
                <p className="text-base font-bold text-white">{shown.speed}</p>
                <p className="text-[11px] text-slate-400">{shown.measure}</p>
              </div>
              <button type="button" disabled={isCurrent} onClick={() => onChange(shownId)}
                className="inline-flex h-10 items-center gap-2 rounded-lg bg-amber-500 px-5 text-sm font-bold text-slate-900 transition-opacity hover:bg-amber-400 disabled:cursor-default disabled:bg-emerald-500 disabled:text-white">
                {isCurrent ? <><Check className="h-4 w-4" /> Current default</> : "Use as default"}
              </button>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {rec.alts.map((id, i) => {
              const e = byId(id);
              return (
                <button key={id} type="button" onClick={() => setDirect(id)}
                  className="rounded-xl border border-slate-200 bg-white p-3.5 text-left transition-colors hover:border-blue-400">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{i ? "Second opinion" : "Also consider"}</p>
                  <p className="text-sm font-bold text-slate-900">{e.name} <span className="text-xs font-medium text-slate-500">· {e.speed}</span></p>
                  <p className="text-xs leading-snug text-slate-600">{e.best}</p>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Direct pick */}
      <div className="space-y-2">
        <p className="text-xs font-bold text-slate-600">Or pick any engine directly</p>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
          {AVAILABLE.map(e => {
            const on = e.id === shownId;
            return (
              <button key={e.id} type="button" aria-pressed={on} onClick={() => setDirect(e.id)}
                className={`flex flex-col items-start gap-1 rounded-xl border-2 bg-white px-3 py-2.5 text-left transition-colors ${on ? "border-blue-800" : "border-slate-200 hover:border-slate-300"}`}>
                <span className="flex w-full items-center justify-between gap-2">
                  <span className="text-sm font-bold text-slate-900">{e.name}</span>
                  <PathBadge path={e.path} />
                </span>
                <span className="text-[11px] text-slate-500">
                  {e.speed}{e.id === value && <span className="ml-1 font-semibold text-emerald-600">· default</span>}
                </span>
              </button>
            );
          })}
        </div>
        <p className="text-[11px] text-slate-400">
          Not available on this machine: {OFF.map(o => o.name).join(", ")} — they need a GPU or conflict with installed libraries.
        </p>
      </div>
    </div>
  );
}

/* ── advanced comparison table ────────────────────────────────────────────── */

const GROUPS: { g: Group; title: string; note: string }[] = [
  { g: "rec", title: "Recommended", note: "Start here" },
  { g: "spec", title: "Specialist", note: "For particular documents" },
  { g: "cmp", title: "Comparison & experimental", note: "Mainly for the paper" },
];

function ComparisonTable({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const [filter, setFilter] = useState<"all" | "A" | "B">("all");
  const keep = (e: Engine) => filter === "all" || (filter === "A" ? e.path !== "B" : e.path !== "A");
  const cols = "grid-cols-[36px_minmax(150px,190px)_48px_minmax(0,1fr)_150px_130px]";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="grid gap-2 text-xs text-slate-600 md:grid-cols-2 md:gap-6">
          <p className="flex items-start gap-2"><PathBadge path="A" /> <span><b className="text-slate-900">Read, then understand.</b> A reader turns the PDF into text; Qwen2.5-3B maps it to fields.</span></p>
          <p className="flex items-start gap-2"><PathBadge path="B" /> <span><b className="text-slate-900">Vision.</b> A vision model reads the page image and writes the JSON. Minutes per page on a CPU.</span></p>
        </div>
        <div className="flex gap-1 rounded-lg bg-slate-200 p-1" role="group" aria-label="Filter by path">
          {([["all", "All"], ["A", "A · Read"], ["B", "B · Vision"]] as const).map(([k, l]) => (
            <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)}
              className={`h-8 rounded-md px-3 text-xs font-semibold ${filter === k ? "bg-white text-blue-800 shadow-sm" : "text-slate-600"}`}>
              {l}
            </button>
          ))}
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white" role="radiogroup" aria-label="Default extraction engine">
        <div className="min-w-[860px]">
          <div className={`grid ${cols} bg-slate-100 px-4 py-2 text-[10px] font-semibold uppercase tracking-wider text-slate-500`}>
            <span /><span>Engine</span><span>Path</span><span>How it works · best for</span><span>Speed on this CPU</span><span>Runtime</span>
          </div>
          {GROUPS.map(({ g, title, note }) => {
            const list = ENGINES.filter(e => e.group === g && keep(e));
            if (!list.length) return null;
            return (
              <div key={g}>
                <div className="border-t border-slate-200 px-4 pb-1 pt-3 text-xs font-bold text-slate-900">
                  {title} <span className="font-normal text-slate-500">· {note}</span>
                </div>
                {list.map(e => {
                  const on = e.id === value;
                  return (
                    <label key={e.id}
                      className={`grid ${cols} cursor-pointer items-start border-t border-slate-100 px-4 py-3 ${on ? "bg-blue-50 shadow-[inset_3px_0_0_#1e40af]" : "bg-white hover:bg-slate-50"}`}>
                      <input type="radio" name="vlm-engine" value={e.id} checked={on} onChange={() => onChange(e.id)}
                        className="mt-0.5 h-4 w-4 accent-blue-800" />
                      <span className="flex flex-col gap-0.5 pr-2">
                        <span className="text-sm font-bold text-slate-900">{e.name}</span>
                        <span className="text-[11px] text-slate-500">{e.sub}</span>
                        {e.group === "rec" && <span className="mt-1 self-start rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">Recommended</span>}
                        {e.experimental && <span className="mt-1 self-start rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">Experimental</span>}
                      </span>
                      <span><PathBadge path={e.path} /></span>
                      <span className="pr-4 text-xs leading-relaxed text-slate-600">
                        {e.how} <b className="font-semibold text-slate-900">{e.best}</b>
                      </span>
                      <span className="flex flex-col gap-1.5 pr-3">
                        <span className="text-xs font-semibold text-slate-900">{e.speed}</span>
                        <SpeedBar secs={e.secs} />
                        <span className="text-[10px] text-slate-500">{e.measure}</span>
                      </span>
                      <span className="text-[11px] text-slate-600">{e.runtime}</span>
                    </label>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>

      <details className="rounded-xl border border-slate-200 bg-white px-4 py-3">
        <summary className="cursor-pointer text-xs font-semibold text-slate-600">Not available on this machine ({OFF.length})</summary>
        <div className="mt-2 grid gap-x-6 gap-y-1 md:grid-cols-2">
          {OFF.map(o => (
            <p key={o.id} className="text-xs text-slate-500"><b className="text-slate-700">{o.name}</b> · {o.how}</p>
          ))}
        </div>
      </details>
    </div>
  );
}

/* ── wrapper ──────────────────────────────────────────────────────────────── */

export default function EngineSelector({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const [advanced, setAdvanced] = useState(false);
  const initial = useRef(value);
  const current = useMemo(() => byId(value || "auto"), [value]);
  const changed = value !== initial.current;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-medium text-slate-500">Default engine</p>
          <p className="font-heading text-lg font-extrabold text-slate-900">
            {advanced ? "Compare all extraction engines" : "Which engine fits your invoices?"}
          </p>
          <p className="text-xs text-slate-500">
            Runs on every new invoice. Any single invoice can be reprocessed with another engine from its detail page.
          </p>
        </div>
        <button type="button" aria-pressed={advanced} onClick={() => setAdvanced(v => !v)}
          className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:border-blue-400 hover:text-blue-800">
          {advanced ? <><Wand2 className="h-3.5 w-3.5" /> Back to guided picker</> : <><SlidersHorizontal className="h-3.5 w-3.5" /> Advanced: compare all engines</>}
          <ChevronDown className={`h-3.5 w-3.5 transition-transform ${advanced ? "rotate-180" : ""}`} />
        </button>
      </div>

      <div className="rounded-2xl bg-slate-50 p-4 md:p-5">
        {advanced ? <ComparisonTable value={current.id} onChange={onChange} /> : <GuidedPicker value={current.id} onChange={onChange} />}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-900 px-4 py-3 text-sm text-slate-300">
        <span className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-amber-400" aria-hidden="true" />
          Default engine: <b className="text-white">{current.name}</b>
          <span className="text-slate-400">· Path {current.path} · {current.sub}</span>
        </span>
        {changed && <span className="text-xs font-semibold text-amber-400">Changed — press Save Settings to keep it</span>}
      </div>
    </div>
  );
}
