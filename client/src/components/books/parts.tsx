/** parts.tsx — small pieces that the pages Ledger, Payments and Carbon estimate share. Amounts are whole cents. */
import DashboardLayout from "@/components/DashboardLayout";
import { trpc } from "@/lib/trpc";
import { Loader2 } from "lucide-react";
import type { ReactNode } from "react";
import { useLocation, useSearch } from "wouter";

export const money = (cents: number, currency = "EUR") => { const n = cents / 100; try { return n.toLocaleString("el-GR", { style: "currency", currency }); } catch { return `${n.toLocaleString("el-GR", { minimumFractionDigits: 2 })} ${currency}`; } };
/** For tables where the currency stands in the heading. */
export const plainMoney = (cents: number) => (cents / 100).toLocaleString("el-GR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const day = (d: string | null | undefined) => (d ? d.split("-").reverse().join("/") : "–");
export const monthName = (m: string, short = false) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: short ? "short" : "long", year: "numeric", timeZone: "UTC" });
/** "1.364,00", "1364.00" and "1364" → 136400. Null when it is no amount. */
export function toCents(text: string): number | null {
    const t = text.replace(/[\s€]/g, "");
    if (!/^\d{1,3}([.,]?\d{3})*([.,]\d{1,2})?$|^\d+([.,]\d{1,2})?$/.test(t)) return null;
    const cents = /[.,](\d{1,2})$/.exec(t), whole = (cents ? t.slice(0, cents.index) : t).replace(/[.,]/g, "");
    return Number(whole) * 100 + Number((cents?.[1] ?? "0").padEnd(2, "0"));
}
export const TH = "px-3 py-2 text-left text-xs font-medium text-slate-600", TD = "px-3 py-2.5 align-top", NUM = "text-right tabular-nums";
export const FIELD = "mt-1 block h-10 w-full rounded-lg border border-input bg-white px-3 text-sm text-foreground";
export const CARD = "rounded-xl border bg-white p-5";

const COLOURS = { good: "bg-emerald-100 text-emerald-900", look: "bg-orange-100 text-orange-900", info: "bg-blue-100 text-blue-900", none: "bg-slate-100 text-slate-700" };
export const Chip = ({ tone = "none", children }: { tone?: keyof typeof COLOURS; children: ReactNode }) => <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${COLOURS[tone]}`}>{children}</span>;
export const Note = ({ children }: { children: ReactNode }) => <p role="alert" className="rounded-lg bg-amber-50 px-3 py-2 text-amber-950">{children}</p>;
export const Empty = ({ title, children }: { title: string; children?: ReactNode }) => <div className="rounded-xl border border-dashed bg-white px-6 py-12 text-center"><p className="text-base font-semibold">{title}</p>{children && <div className="mx-auto mt-1 max-w-xl text-slate-600">{children}</div>}</div>;
/** Why something was not compared by meaning. */
export function NoMeaning({ what }: { what: string }) {
    const { data } = trpc.erpModel.meaning.useQuery(undefined, { refetchInterval: 15000 });
    return <Note>{data?.state === "off" || data?.state === "failed" ? `The comparison by meaning is not available${data.message ? `: ${data.message}` : "."}` : "The model for the comparison by meaning is still being prepared."} {what}</Note>;
}
/** While loading, and when it failed. */
export function Waiting({ of }: { of: { isLoading: boolean; error: { message: string } | null } }) {
    return of.error ? <Note>{of.error.message}</Note> : of.isLoading ? <p className="flex items-center gap-2 py-10 text-slate-600"><Loader2 className="h-4 w-4 animate-spin" /> Loading</p> : null;
}

export function Page({ title, intro, base, tabs, children }: { title: string; intro: string; base?: string; tabs?: readonly (readonly [string, string])[]; children: (tab: string, search: URLSearchParams) => ReactNode }) {
    const search = new URLSearchParams(useSearch()), [, go] = useLocation(), tab = search.get("tab") ?? tabs?.[0][0] ?? "";
    return (
        <DashboardLayout>
            <div className="mx-auto max-w-6xl space-y-6 text-sm">
                <header>
                    <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
                    <p className="mt-1 max-w-3xl text-slate-600">{intro}</p>
                </header>
                {tabs && <nav className="flex gap-1 overflow-x-auto border-b" aria-label={title}>{tabs.map(([key, label], i) => (
                    <button key={key} type="button" aria-current={tab === key ? "page" : undefined} onClick={() => go(i ? `${base}?tab=${key}` : base!)}
                        className={`shrink-0 border-b-2 px-4 py-2.5 font-medium ${tab === key ? "border-primary text-foreground" : "border-transparent text-slate-600 hover:text-foreground"}`}>{label}</button>
                ))}</nav>}
                {children(tab, search)}
            </div>
        </DashboardLayout>
    );
}
