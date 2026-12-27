/** Speed.tsx — how long invoices really took on this computer, and where the time went. */
import { Button } from "@/components/ui/button";
import type { RouterOutputs } from "@/lib/routerTypes";
import { trpc } from "@/lib/trpc";
import { engineOf } from "@shared/bench";
import { STEPS, WAYS, type SpeedRow } from "@shared/speed";
import { Download, Gauge, Loader2 } from "lucide-react";
import { useState } from "react";

const time = (s: number | null) => (s === null ? "–" : s < 10 ? `${s.toFixed(1)} s` : s < 100 ? `${Math.round(s)} s` : `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`);
const DAYS = [["Last 24 hours", 1], ["Last 7 days", 7], ["Last 30 days", 30], ["All", null]] as const;
const nameOf = (r: SpeedRow) => (r.engine ? engineOf(r.engine)?.name ?? r.engine : WAYS[r.way].name);
const TH = "px-3 py-2 text-left text-xs font-medium text-slate-600 align-bottom", TD = "px-3 py-2.5 align-top";

function save(rows: SpeedRow[]) {
    const head = ["way", "invoices", "median_s", "nine_of_ten_s", "waited_s", ...Object.keys(STEPS), "writes_tokens_per_s"];
    const text = [head, ...rows.map(r => [nameOf(r), r.n, r.median.toFixed(2), r.slow.toFixed(2), r.waited?.toFixed(1) ?? "", ...Object.keys(STEPS).map(k => r.steps.find(s => s.key === k)?.seconds.toFixed(2) ?? ""), r.writes?.toFixed(1) ?? ""])].map(l => l.map(c => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\r\n");
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([`\uFEFF${text}`], { type: "text/csv;charset=utf-8" })); a.download = "speed.csv"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

export default function Speed() {
    const [days, setDays] = useState<number | null>(30), { data, isLoading, error } = trpc.bench.speed.useQuery({ days });
    return (
        <section aria-labelledby="speed" className="space-y-4 rounded-xl border bg-white p-5">
            <div className="flex flex-wrap items-center gap-3">
                <h2 id="speed" className="font-semibold">How long your invoices took</h2>
                <select aria-label="Period" className="ml-auto h-9 rounded-md border bg-white px-2" value={days ?? 0} onChange={e => setDays(Number(e.target.value) || null)}>{DAYS.map(([l, d]) => <option key={l} value={d ?? 0}>{l}</option>)}</select>
                {!!data?.rows.length && <Button size="sm" variant="outline" onClick={() => save(data.rows)}><Download className="h-4 w-4" /> CSV</Button>}
            </div>
            {isLoading && <p className="flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> Loading</p>}
            {error && <p role="alert" className="text-red-700">{error.message}</p>}
            {data && !data.n && <p className="text-slate-600">No invoice was read in this period.</p>}
            {data && data.n > 0 && <>
                <p className="max-w-3xl text-slate-700"><strong>{data.without} of {data.n}</strong> invoices needed no model. Half of all took less than {time(data.median)}{data.waited !== null && <>, after waiting {time(data.waited)} in the queue</>}.</p>
                <div className="overflow-x-auto"><table className="w-full min-w-[760px] border-collapse text-sm tabular-nums">
                    <thead><tr className="border-b"><th scope="col" className={TH}>Read with</th><th scope="col" className={`${TH} text-right`}>Invoices</th><th scope="col" className={`${TH} text-right`}>Half took less than</th><th scope="col" className={`${TH} text-right`}>Nine of ten less than</th><th scope="col" className={`${TH} text-right`}>Waited</th><th scope="col" className={TH}>Where the time went</th></tr></thead>
                    <tbody>{data.rows.map(r => (
                        <tr key={r.way + (r.engine ?? "")} className="border-b last:border-0">
                            <th scope="row" className={`${TD} text-left font-medium text-slate-900`}>{nameOf(r)}<span className="block text-xs font-normal text-slate-600">{r.engine ? (r.way === "vision" ? "Looks at the page" : "OCR, then the text model") : WAYS[r.way].note}</span></th>
                            <td className={`${TD} text-right`}>{r.n}</td><td className={`${TD} text-right font-semibold`}>{time(r.median)}</td><td className={`${TD} text-right`}>{time(r.slow)}</td><td className={`${TD} text-right`}>{time(r.waited)}</td>
                            <td className={`${TD} text-slate-700`}>{r.steps.length ? [...r.steps].sort((a, b) => b.seconds - a.seconds).slice(0, 3).map(s => `${STEPS[s.key]} ${time(s.seconds)}`).join(", ") : "Not recorded"}{r.writes !== null && <span className="block text-xs text-slate-600">Writes {r.writes.toFixed(1)} tokens per second</span>}</td>
                        </tr>))}</tbody>
                </table></div>
                {data.canTune && <Threads />}
            </>}
        </section>
    );
}

function Threads() {
    const run = trpc.bench.threads.useMutation(), d: RouterOutputs["bench"]["threads"] | undefined = run.data;
    return (
        <div className="space-y-3 border-t pt-4">
            <div className="flex flex-wrap items-center gap-3"><p className="max-w-2xl flex-1 basis-72 text-slate-700"><strong className="text-slate-900">Best number of threads.</strong> More threads are not always quicker. The text model is tried with several numbers, and the quickest is used from now on. It takes one or two minutes.</p>
                <Button variant="outline" disabled={run.isPending} onClick={() => run.mutate()}>{run.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Gauge className="h-4 w-4" />} {run.isPending ? "Measuring" : "Find it"}</Button></div>
            {run.error && <p role="alert" className="text-red-700">{run.error.message}</p>}
            {d && <><table className="border-collapse tabular-nums"><thead><tr className="border-b"><th scope="col" className={TH}>Threads</th><th scope="col" className={`${TH} text-right`}>Reads, tokens per second</th><th scope="col" className={`${TH} text-right`}>Writes, tokens per second</th></tr></thead><tbody>{d.rows.map(r => <tr key={r.threads} className="border-b last:border-0"><th scope="row" className={`${TD} text-left font-medium`}>{r.threads}</th><td className={`${TD} text-right ${r.threads === d.best.read ? "font-bold text-emerald-800" : ""}`}>{r.read}</td><td className={`${TD} text-right ${r.threads === d.best.write ? "font-bold text-emerald-800" : ""}`}>{r.write}</td></tr>)}</tbody></table>
                <p aria-live="polite" className="text-slate-700">Now used: {d.best.read} threads for reading and {d.best.write} for writing. The setting before was {d.before.read} and {d.before.write}.</p></>}
        </div>
    );
}
