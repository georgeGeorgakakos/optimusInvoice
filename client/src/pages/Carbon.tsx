/** Carbon.tsx — /carbon: an estimate of the emissions behind the purchases (shared/carbon.ts). */
import { CARD, Chip, Empty, FIELD, money, monthName, NoMeaning, NUM, Page, plainMoney, TD, TH, Waiting } from "@/components/books/parts";
import { Button } from "@/components/ui/button";
import { download, xlsxBlob } from "@/lib/tableFile";
import { trpc } from "@/lib/trpc";
import { GROUP_IDS, GROUPS, USD_PER_EUR_2022, type CarbonSettings, type GroupId } from "@shared/carbon";
import { Download } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Link } from "wouter";

const kg = (n: number) => `${n.toLocaleString("el-GR", { maximumFractionDigits: Math.abs(n) < 10 ? 1 : 0 })} kg`;
const byName = [...GROUP_IDS].sort((a, b) => GROUPS[a].name.localeCompare(GROUPS[b].name));

export default function Carbon() {
    return <Page title="Carbon estimate" intro="What your purchases cost the climate, estimated from the lines of your approved invoices.">{() => <Estimate />}</Page>;
}
function Estimate() {
    const [month, setMonth] = useState<string>(), u = trpc.useUtils(), q = trpc.books.carbon.useQuery({ month }, { placeholderData: p => p }), d = q.data;
    const choose = trpc.books.choose.useMutation({ onSettled: () => { void u.books.invalidate(); }, onError: e => { toast.error(e.message); } });
    if (!d) return <Waiting of={q} />;
    if (!d.month) return <Empty title="No approved invoice yet">The estimate starts with your first approved invoice.</Empty>;
    const most = Math.max(...d.groups.map(g => g.kg), 1), share = d.net > 0 ? Math.round((100 * d.counted) / d.net) : 0, name = (g: GroupId | "none" | null) => (g && g !== "none" ? GROUPS[g].name : g === "none" ? "Not counted" : "No group");
    const file = () => download(xlsxBlob(["Item", "Supplier", "Net €", "Group", "Found by", "kg CO2e"], d.rows.map(r => [r.text, r.supplier, r.net / 100, name(r.group), r.groupHow === "person" ? "your choice" : r.groupHow, r.kg === null ? null : Math.round(r.kg * 10) / 10]), "Carbon", [40, 30, 12, 26, 14, 12]), `carbon-${d.month}.xlsx`);
    return (
        <div className="space-y-5">
            <div className="flex flex-wrap items-end justify-between gap-3"><label className="text-xs text-slate-600">Month<select className={`${FIELD} w-48`} value={d.month} onChange={e => setMonth(e.target.value)}>{d.months.map(m => <option key={m} value={m}>{monthName(m)}</option>)}</select></label><Button variant="outline" onClick={file}><Download className="h-4 w-4" /> Excel</Button></div>
            {!d.ready && <NoMeaning what="So some items have no group." />}
            <div className="grid items-start gap-5 lg:grid-cols-2">
                <section className={`${CARD} space-y-4`} data-testid="carbon">
                    <div><p className="text-3xl font-semibold tracking-tight tabular-nums">{kg(d.total)} CO₂e</p><p className="text-slate-600">An estimate from {share}% of the {money(d.net)} spent. Not a measurement.</p></div>
                    <ul className="space-y-3">{d.groups.slice(0, 8).map(g => <li key={g.id}><div className="flex justify-between gap-4"><span>{g.name} <span className="text-slate-500">{money(g.net)}</span></span><span className="shrink-0 font-medium tabular-nums">{kg(g.kg)}</span></div><div className="mt-1 h-2 rounded-full bg-slate-100"><div className="h-full rounded-full bg-primary" style={{ width: `${Math.max(1, (100 * Math.max(0, g.kg)) / most)}%` }} /></div></li>)}</ul>
                </section>
                <section className={`${CARD} space-y-3`}>
                    <h2 className="font-semibold">How a line gets its number</h2>
                    <ol className="list-decimal space-y-1 pl-5"><li>Clear words or the meaning of the line find its group.</li><li>The group has a factor from the table of the US Environmental Protection Agency.</li><li>Amount without VAT × dollars for one euro in 2022 × factor.</li></ol>
                    <p className="text-slate-600">The factors describe the US economy. For Greece they show where to look first. For a report, ask your suppliers for their own values. Electricity has no factor, because it depends on the kWh and the country.</p>
                    <a className="underline underline-offset-4" href="https://doi.org/10.23719/1531143" target="_blank" rel="noreferrer">EPA, Supply Chain GHG Emission Factors v1.3</a>
                </section>
            </div>
            <section className="rounded-xl border bg-white"><div className="overflow-x-auto"><table className="w-full min-w-[44rem]">
                <thead className="border-b"><tr><th scope="col" className={TH}>Item</th><th scope="col" className={`${TH} ${NUM}`}>Net €</th><th scope="col" className={TH}>Group</th><th scope="col" className={TH}>Found by</th><th scope="col" className={`${TH} ${NUM}`}>Estimate</th></tr></thead>
                <tbody className="divide-y">{d.rows.slice(0, 200).map(r => <tr key={r.supplierKey + r.itemKey}><td className={TD}><Link className="underline underline-offset-4" href={`/invoices/${r.lastInvoice}`}>{r.text}</Link><span className="block text-xs text-slate-600">{r.supplier}</span></td><td className={`${TD} ${NUM}`}>{plainMoney(r.net)}</td>
                    <td className={TD}><select aria-label={`Group for ${r.text}`} className="h-9 w-52 rounded-lg border border-input bg-white px-2" value={r.group ?? ""} disabled={choose.isPending} onChange={e => choose.mutate({ items: [{ supplierKey: r.supplierKey, itemKey: r.itemKey, text: r.text }], carbon: (e.target.value || null) as GroupId | null })}><option value="">{r.groupHow === "person" ? "Forget the choice" : "No group"}</option><option value="none">Not counted</option>{byName.map(g => <option key={g} value={g}>{GROUPS[g].name}</option>)}</select></td>
                    <td className={TD}>{r.groupHow ? <Chip tone={r.groupHow === "person" ? "good" : r.groupHow === "meaning" ? "look" : "info"}>{r.groupHow === "person" ? "Your choice" : r.groupHow === "meaning" ? "Meaning, please check" : "Words"}</Chip> : "–"}</td><td className={`${TD} ${NUM} font-medium`}>{r.kg === null ? "–" : kg(r.kg)}</td></tr>)}</tbody>
            </table></div></section>
            <Factors settings={d.settings} />
        </div>
    );
}
function Factors({ settings }: { settings: CarbonSettings }) {
    const start = () => ({ rate: String(settings.usdPerEur), own: Object.fromEntries(Object.entries(settings.own).map(([k, v]) => [k, String(v)])) as Record<string, string> }), [f, setF] = useState(start), u = trpc.useUtils();
    useEffect(() => setF(start()), [JSON.stringify(settings)]); // eslint-disable-line react-hooks/exhaustive-deps
    const save = trpc.books.saveCarbon.useMutation({ onSuccess: () => { toast.success("Saved"); void u.books.carbon.invalidate(); }, onError: () => { toast.error("A factor must be a number between 0 and 100."); } }), num = (t: string) => Number(t.replace(",", "."));
    return (
        <details className="rounded-xl border bg-white"><summary className="cursor-pointer px-5 py-4 font-semibold">The factors</summary>
            <form className="space-y-4 px-5 pb-5" onSubmit={e => { e.preventDefault(); save.mutate({ usdPerEur: num(f.rate), own: Object.fromEntries(Object.entries(f.own).filter(([, v]) => v.trim()).map(([k, v]) => [k, num(v)])) }); }}>
                <label className="block text-xs text-slate-600">US dollars for one euro in 2022 (average of the European Central Bank: {USD_PER_EUR_2022.toLocaleString("el-GR")})<input inputMode="decimal" className={`${FIELD} max-w-40`} value={f.rate} onChange={e => setF(s => ({ ...s, rate: e.target.value }))} /></label>
                <div className="overflow-x-auto"><table className="w-full min-w-[34rem]"><thead className="border-b"><tr><th scope="col" className={TH}>Group</th><th scope="col" className={TH}>NAICS</th><th scope="col" className={`${TH} ${NUM}`}>EPA, kg per $</th><th scope="col" className={TH}>Your own, kg per €</th></tr></thead>
                    <tbody className="divide-y">{byName.map(g => <tr key={g}><th scope="row" className={`${TD} text-left font-medium`}>{GROUPS[g].name}</th><td className={TD}>{GROUPS[g].naics || "–"}</td><td className={`${TD} ${NUM}`}>{GROUPS[g].factor === null ? "–" : GROUPS[g].factor.toLocaleString("el-GR")}</td><td className={TD}><input inputMode="decimal" aria-label={`Your factor for ${GROUPS[g].name}`} className="h-9 w-28 rounded-lg border border-input px-2" value={f.own[g] ?? ""} onChange={e => setF(s => ({ ...s, own: { ...s.own, [g]: e.target.value } }))} /></td></tr>)}</tbody></table></div>
                <Button disabled={save.isPending}>Save</Button>
            </form>
        </details>
    );
}
