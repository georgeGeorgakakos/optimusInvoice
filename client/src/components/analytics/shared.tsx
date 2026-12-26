/** shared.tsx — what the views of the page Analytics share: colours, filters, tooltips and the Excel button. */
import { day, FIELD, monthName, Note } from "@/components/books/parts";
import { Button } from "@/components/ui/button";
import { download, xlsxBlob } from "@/lib/tableFile";
import { Download } from "lucide-react";
import type { ReactNode } from "react";

export const euro = (n: number, digits = Math.abs(n) >= 100 ? 0 : 2) => n.toLocaleString("el-GR", { style: "currency", currency: "EUR", minimumFractionDigits: digits, maximumFractionDigits: digits });
export const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${euro(Math.abs(n))}`;
export const percent = (n: number, digits = 1) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${(100 * Math.abs(n)).toLocaleString("el-GR", { maximumFractionDigits: digits })}%`;
export const share = (n: number) => `${Math.round(100 * n)}%`;
export const number = (n: number, digits = 2) => n.toLocaleString("el-GR", { maximumFractionDigits: digits });
export const shortMonth = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" });
export const INK = "#0f172a", SOFT = "#64748b", GRID = "#e2e8f0", MORE = "#c2410c", LESS = "#2563eb";

/** The colour and the shape follow the place in the alphabet. From the sixth location on, only the name tells them apart. */
const COLOURS = ["#2563eb", "#d97706", "#0d9488", "#be185d", "#6d28d9"], OTHER = "#64748b";
export const colourOf = (locations: string[], l: string) => COLOURS[locations.indexOf(l)] ?? OTHER;
const SHAPES = ["M-5 0a5 5 0 1 0 10 0a5 5 0 1 0-10 0", "M-4.6-4.6h9.2v9.2h-9.2z", "M0-6L5.8 4.6H-5.8z", "M0-6.4L6.4 0L0 6.4L-6.4 0z", "M-6-1.8h4.2V-6h3.6v4.2H6v3.6H1.8V6h-3.6V1.8H-6z"];
export const shapeOf = (locations: string[], l: string) => SHAPES[locations.indexOf(l)] ?? SHAPES[0];
export const Mark = ({ of: l, locations, size = 14 }: { of: string; locations: string[]; size?: number }) => <svg aria-hidden="true" width={size} height={size} viewBox="-8 -8 16 16" className="inline-block shrink-0 overflow-visible"><path d={shapeOf(locations, l)} fill={colourOf(locations, l)} stroke="#fff" strokeWidth="1.5" paintOrder="stroke" /></svg>;
export const Legend = ({ locations }: { locations: string[] }) => locations.length < 2 ? null : <ul className="flex flex-wrap gap-x-4 gap-y-1 text-slate-700">{locations.map(l => <li key={l} className="flex items-center gap-1.5"><Mark of={l} locations={locations} />{l}</li>)}</ul>;

export interface Common { notes: string[]; locations: string[]; months: string[]; month: string | null; unfinished?: boolean }
export const Label = ({ text, children }: { text: string; children: ReactNode }) => <label className="text-xs text-slate-600">{text}{children}</label>;
export const Pick = ({ text, value, onChange, options, wide }: { text: string; value: string; onChange: (v: string) => void; options: (readonly [string, string])[]; wide?: boolean }) => <Label text={text}><select aria-label={text} className={`${FIELD} ${wide ? "w-56" : "w-44"}`} value={value} onChange={e => onChange(e.target.value)}>{options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></Label>;
export const MonthPick = ({ d, set, text = "Month" }: { d: Common; set: (m: string) => void; text?: string }) => <Pick text={text} value={d.month ?? ""} onChange={set} options={d.months.map(m => [m, monthName(m)] as const)} />;
export const PlacePick = ({ d, value, set }: { d: Common; value: string; set: (l: string) => void }) => d.locations.length < 2 ? null : <Pick text="Location" value={value} onChange={set} options={[["", "All locations"], ...d.locations.map(l => [l, l] as const)]} />;

type Cell = string | number | null;
export const Excel = ({ name, heads, rows }: { name: string; heads: string[]; rows: Cell[][] }) => <Button variant="outline" disabled={!rows.length} onClick={() => download(xlsxBlob(heads, rows, "Analytics", heads.map((h, i) => Math.max(12, h.length + 2, i ? 0 : 30))), `${name}.xlsx`)}><Download className="h-4 w-4" /> Excel</Button>;
/** The filters in one row, the button on the right, and what isn't counted. */
export const Bar = ({ d, children, action }: { d?: Common; children?: ReactNode; action?: ReactNode }) => <div className="space-y-3"><div className="flex flex-wrap items-end justify-between gap-3"><div className="flex flex-wrap items-end gap-3">{children}</div>{action}</div>{d?.unfinished && <Note>{monthName(d.month!)} is not over yet, so its amounts are still growing.</Note>}{d?.notes.map(n => <Note key={n}>{n}</Note>)}</div>;
export const Figure = ({ value, children }: { value: string; children: ReactNode }) => <div><p className="text-3xl font-semibold tracking-tight tabular-nums">{value}</p><p className="mt-0.5 max-w-2xl text-slate-600">{children}</p></div>;
export const Tip = ({ title, rows }: { title: string; rows: (readonly [string, string])[] }) => <div className="rounded-lg border bg-white px-3 py-2 text-xs shadow-md"><p className="font-semibold">{title}</p>{rows.map(([k, v]) => <p key={k} className="flex justify-between gap-4 text-slate-700"><span>{k}</span><span className="font-medium tabular-nums">{v}</span></p>)}</div>;
/** How it is calculated, with the way to the paper. */
export const How = ({ children, to }: { children: ReactNode; to: string }) => <details className="rounded-xl border bg-white px-5 py-3"><summary className="cursor-pointer font-medium">How this is calculated</summary><div className="mt-2 max-w-3xl space-y-2 text-slate-700">{children}<p className="text-slate-600">The papers behind it: docs/ANALYTICS.md, “{to}”.</p></div></details>;
export { day };
