/** TestBench.tsx — every engine reads the same checked invoices: time, accuracy, and which one is really better. */
import Speed from "@/components/bench/Speed";
import DashboardLayout from "@/components/DashboardLayout";
import { Button } from "@/components/ui/button";
import { trpc } from "@/lib/trpc";
import type { RouterOutputs } from "@/lib/routerTypes";
import { engineOf, toCsv, toLatex, type EngineResult } from "@shared/bench";
import { fieldName } from "@shared/accuracy";
import { Download, Loader2, Pause, Play, Square, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Link } from "wouter";

type Overview = RouterOutputs["bench"]["overview"];
type Run = RouterOutputs["bench"]["run"];
const pc = (p: number | null) => (p === null ? "–" : p < 1 && p > 0.9995 ? "> 99.9%" : `${(100 * p).toFixed(1)}%`);
export const time = (s: number | null) => (s === null ? "–" : s < 10 ? `${s.toFixed(1)} s` : s < 120 ? `${Math.round(s)} s` : s < 7200 ? `${Math.floor(s / 60)} min ${Math.round(s % 60)} s` : `${(s / 3600).toFixed(1)} h`);
const TH = "px-3 py-2.5 text-left text-xs font-medium text-slate-600 align-bottom", TD = "px-3 py-3 align-top";
const STATE = { waiting: "Planned", running: "Running", paused: "Paused", done: "Finished", stopped: "Stopped" } as Record<string, string>;
const local = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

function save(name: string, text: string, type: string) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([type === "text/csv" ? `\uFEFF${text}` : text], { type: `${type};charset=utf-8` }));
    a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

export default function TestBench() {
    const { data, isLoading, error } = trpc.bench.overview.useQuery();
    const [chosen, setChosen] = useState<number | null>(null);
    const open = data?.runs.find(r => ["waiting", "running", "paused"].includes(r.state)), id = chosen ?? open?.id ?? data?.runs[0]?.id ?? null;
    return (
        <DashboardLayout>
            <div className="mx-auto max-w-6xl space-y-6 text-sm">
                <header>
                    <h1 className="text-2xl font-semibold tracking-tight">Test bench</h1>
                    <p className="mt-1 max-w-3xl text-slate-600">Every engine reads the same invoices, and each value is compared with what a person confirmed. The times are measured on this computer.</p>
                </header>
                {isLoading && <p className="flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> Loading</p>}
                {error && <p role="alert" className="text-red-700">{error.message}</p>}
                <Speed />
                {data && !open && <Setup data={data} onStarted={setChosen} />}
                {data && id !== null && <Results id={id} />}
                {data && data.runs.length > 1 && (
                    <section className="rounded-xl border bg-white p-5">
                        <h2 className="font-semibold">All tests</h2>
                        <ul className="mt-2 divide-y">
                            {data.runs.map(r => (
                                <li key={r.id} className="flex items-center justify-between gap-3 py-2">
                                    <button className={`text-left underline-offset-4 hover:underline ${r.id === id ? "font-semibold" : ""}`} aria-current={r.id === id} onClick={() => setChosen(r.id)}>{new Date(r.createdAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}, {r.invoices} invoices, {r.engines} engines</button>
                                    <span className="text-slate-600">{STATE[r.state]}</span>
                                </li>
                            ))}
                        </ul>
                    </section>
                )}
            </div>
        </DashboardLayout>
    );
}

function Setup({ data, onStarted }: { data: Overview; onStarted: (id: number) => void }) {
    const utils = trpc.useUtils();
    const [engines, setEngines] = useState(() => new Set(["app", "layout", "text", "qwen35_local"].filter(e => data.engines.some(x => x.id === e))));
    const [rounds, setRounds] = useState(1), [some, setSome] = useState<Set<number> | null>(null), [when, setWhen] = useState("");
    const create = trpc.bench.create.useMutation({ onSuccess: r => { utils.bench.invalidate(); onStarted(r.id); } });
    const n = some?.size ?? data.truths.length, lines = data.truths.filter(t => t.lines !== null && (!some || some.has(t.id))).length;
    const tonight = () => { const d = new Date(); d.setHours(20, 0, 0, 0); if (d.getTime() < Date.now()) d.setDate(d.getDate() + 1); setWhen(local(d)); };
    if (data.truths.length < 2) return (
        <section className="rounded-xl border bg-white p-6" data-testid="setup">
            <h2 className="font-semibold">First, some checked invoices</h2>
            <p className="mt-1 max-w-2xl text-slate-700">The test needs invoices whose right values are known. You have {data.truths.length}. At least 2 are needed, and about 40 give a useful result.</p>
            <Button className="mt-4" asChild><Link href="/accuracy">Check invoices</Link></Button>
        </section>
    );
    return (
        <section className="space-y-5 rounded-xl border bg-white p-5" data-testid="setup">
            <h2 className="font-semibold">New test</h2>
            <fieldset className="min-w-0">
                <legend className="mb-2 text-slate-600">Engines</legend>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {data.engines.map(e => (
                        <label key={e.id} className={`flex cursor-pointer gap-3 rounded-lg border p-3 ${engines.has(e.id) ? "border-primary bg-blue-50/50" : ""}`}>
                            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[var(--primary)]" checked={engines.has(e.id)} onChange={() => setEngines(s => { const t = new Set(s); t.has(e.id) ? t.delete(e.id) : t.add(e.id); return t; })} />
                            <span><span className="block font-medium">{e.name}</span><span className="block text-xs text-slate-600">{e.note}</span></span>
                        </label>
                    ))}
                </div>
            </fieldset>
            <div className="flex flex-wrap items-end gap-x-6 gap-y-4">
                <label className="text-slate-600">Readings of each invoice
                    <select className="mt-1 block h-10 rounded-lg border border-input bg-white px-3 text-foreground" value={rounds} onChange={e => setRounds(Number(e.target.value))}>{[1, 2, 3, 5].map(r => <option key={r} value={r}>{r === 1 ? "1, the quickest" : r}</option>)}</select>
                </label>
                <label className="text-slate-600">Start
                    <span className="mt-1 flex flex-wrap gap-2"><input type="datetime-local" className="h-10 rounded-lg border border-input bg-white px-3 text-foreground" value={when} min={local(new Date())} onChange={e => setWhen(e.target.value)} />
                        <Button type="button" variant="outline" className="h-10" onClick={when ? () => setWhen("") : tonight}>{when ? "Start now" : "Tonight at 20:00"}</Button></span>
                </label>
            </div>
            <details>
                <summary className="cursor-pointer font-medium">{n} checked invoices, {lines} with all lines known</summary>
                <ul className="mt-2 max-h-56 columns-1 gap-6 overflow-y-auto sm:columns-2">
                    {data.truths.map(t => (
                        <li key={t.id}><label className="flex gap-2 py-1"><input type="checkbox" className="mt-0.5 h-4 w-4" checked={!some || some.has(t.id)} onChange={() => setSome(s => { const k = new Set(s ?? data.truths.map(x => x.id)); k.has(t.id) ? k.delete(t.id) : k.add(t.id); return k; })} /> {t.label}</label></li>
                    ))}
                </ul>
            </details>
            <div className="flex flex-wrap items-center gap-3 border-t pt-4">
                <Button disabled={!engines.size || n < 2 || create.isPending} onClick={() => create.mutate({ engines: [...engines], rounds, invoiceIds: some ? [...some] : undefined, startsAt: when ? new Date(when) : undefined })}>{create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />} {when ? "Plan the test" : "Start the test"}</Button>
                <span className="text-slate-600">{engines.size * (n * rounds + 1)} readings. Slow models need minutes for each one. New invoices always go first.</span>
                {create.error && <span role="alert" className="text-red-700">{create.error.message}</span>}
            </div>
        </section>
    );
}

function Results({ id }: { id: number }) {
    const utils = trpc.useUtils();
    const { data, error } = trpc.bench.run.useQuery({ id }, { refetchInterval: q => (q.state.data && ["waiting", "running"].includes(q.state.data.state) ? 3000 : false) });
    const done = { onSuccess: () => { utils.bench.invalidate(); }, onError: (e: { message: string }) => { toast.error(e.message); } };
    const pause = trpc.bench.pause.useMutation(done), resume = trpc.bench.resume.useMutation(done), stop = trpc.bench.stop.useMutation(done), remove = trpc.bench.remove.useMutation(done);
    const use = trpc.bench.useEngine.useMutation({ onSuccess: () => { utils.configuration.invalidate(); toast.success("New invoices are now read with this engine", { description: "You can change it in Configuration." }); }, onError: done.onError });
    const [look, setLook] = useState<number | null>(null);
    if (error) return <p role="alert" className="text-red-700">{error.message}</p>;
    if (!data) return null;
    const live = data.state === "running" || data.state === "waiting", measured = data.rows.some(r => r.invoices), slowest = Math.max(...data.rows.map(r => r.seconds ?? 0));
    const day = new Date(data.createdAt).toISOString().slice(0, 10), name = (e: string) => engineOf(e)?.name ?? e;
    return (
        <section className="space-y-4 rounded-xl border bg-white p-5" data-testid="results">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <h2 className="font-semibold">Test of {new Date(data.createdAt).toLocaleDateString("en-GB", { dateStyle: "long" })}: {STATE[data.state].toLowerCase()}</h2>
                    <p className="mt-0.5 text-slate-600">{data.invoices.length} invoices, {data.rounds} {data.rounds === 1 ? "reading" : "readings"} each. {data.machine && `${data.machine.cpu}, ${data.machine.cores} threads, ${data.machine.memoryGb} GB.`}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                    {live && <Button size="sm" variant="outline" disabled={pause.isPending} onClick={() => pause.mutate({ id })}><Pause className="h-4 w-4" /> Pause</Button>}
                    {data.state === "paused" && <Button size="sm" disabled={resume.isPending} onClick={() => resume.mutate({ id })}><Play className="h-4 w-4" /> Go on</Button>}
                    {(live || data.state === "paused") && <Button size="sm" variant="outline" disabled={stop.isPending} onClick={() => stop.mutate({ id })}><Square className="h-4 w-4" /> Stop</Button>}
                    {!live && data.state !== "paused" && <Button size="sm" variant="ghost" disabled={remove.isPending} onClick={() => { if (window.confirm("Delete this test and its results?")) remove.mutate({ id }); }}><Trash2 className="h-4 w-4" /> Delete</Button>}
                    {measured && <>
                        <Button size="sm" variant="outline" onClick={() => save(`test-bench-${day}.tex`, toLatex(data.rows, data.machine, data.rounds, day), "application/x-tex")}><Download className="h-4 w-4" /> LaTeX</Button>
                        <Button size="sm" variant="outline" onClick={() => save(`test-bench-${day}.csv`, toCsv(data.rows, data.machine), "text/csv")}><Download className="h-4 w-4" /> CSV</Button>
                    </>}
                </div>
            </div>
            {live && <p className="rounded-lg bg-sky-50 px-3 py-2 text-sky-950" role="status">
                {data.now ? <>{name(data.now.engine)} reads {data.now.label}{data.now.round === 0 && ". The first reading loads the model and is not counted"}.</> : data.waitsForQueue ? "Waiting: new invoices go first." : data.state === "waiting" ? `Starts on ${new Date(data.startsAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}. The app must be running then.` : "Getting ready."}
            </p>}
            {live && measured && <p className="text-slate-600">These are interim results. Wait for the end before you compare.</p>}

            <div className="relative overflow-x-auto">
                <table className="w-full min-w-[56rem]">
                    <thead className="border-b"><tr><th scope="col" className={TH}>Engine</th><th scope="col" className={TH}>Time per invoice</th><th scope="col" className={TH}>Values right</th><th scope="col" className={TH}>Answered</th><th scope="col" className={TH}>Lines, F1</th><th scope="col" className={TH}>No mistake</th><th scope="col" className={TH}>Same each time</th><th scope="col" className={TH}><span className="sr-only">Action</span></th></tr></thead>
                    <tbody className="divide-y">{data.rows.map(r => <Row key={r.engine} r={r} name={name(r.engine)} slowest={slowest} onUse={engineOf(r.engine)?.setting && r.state === "done" ? () => use.mutate({ engine: r.engine }) : undefined} />)}</tbody>
                </table>
            </div>
            {data.best && data.state === "done" && (
                <p className="rounded-lg bg-slate-50 px-3 py-2.5" data-testid="best">
                    <strong>{name(data.best.engine)}</strong> has the most values right. Compared with {name(data.best.other)}, it is better on {data.best.better} invoices, worse on {data.best.worse} and equal on {data.best.equal}. {data.best.sure ? "This is unlikely to be luck." : "This difference can be luck. More checked invoices would tell."}
                </p>
            )}
            {measured && (
                <div className="space-y-3 border-t pt-4">
                    <label className="flex flex-wrap items-center gap-2">What did they read on
                        <select className="h-10 max-w-full rounded-lg border border-input bg-white px-3" value={look ?? ""} onChange={e => setLook(Number(e.target.value) || null)}><option value="">Choose an invoice</option>{data.invoices.map(i => <option key={i.id} value={i.id}>{i.label}</option>)}</select>
                    </label>
                    {look && <Compared id={id} invoiceId={look} />}
                </div>
            )}
            <p className="text-xs text-slate-600">
                Time: the median, and below it the range of 80% of the readings. Values right: with a 95% margin; an invoice without an answer counts as wrong. Lines are compared on {data.withLines} invoices.
                {data.rows.some(r => r.memoryMb) && ` Highest memory use of the whole computer during the test: ${(Math.max(...data.rows.map(r => r.memoryMb ?? 0)) / 1024).toFixed(1)} GB.`}
            </p>
        </section>
    );
}

function Row({ r, name, slowest, onUse }: { r: EngineResult; name: string; slowest: number; onUse?: () => void }) {
    if (r.state === "missing") return <tr><th scope="row" className={`${TD} text-left font-medium`}>{name}</th><td colSpan={7} className={`${TD} text-slate-700`}>Not available, so it was left out. {r.problem}</td></tr>;
    return (
        <tr data-engine={r.engine}>
            <th scope="row" className={`${TD} text-left font-medium`}>{name}<span className="block text-xs font-normal text-slate-600">{r.state === "done" ? `${r.invoices} invoices` : r.state === "running" ? `${r.done} of ${r.of} readings` : "Waiting"}</span></th>
            <td className={`${TD} w-44 tabular-nums`}><span className="font-semibold">{time(r.seconds)}</span>
                {r.seconds !== null && <><span className="mt-1 block h-1.5 rounded-full bg-slate-100"><span className="block h-full rounded-full bg-primary" style={{ width: `${Math.max(2, (100 * r.seconds) / (slowest || 1))}%` }} /></span><span className="mt-1 block text-xs text-slate-600">{time(r.from)} to {time(r.to)}</span></>}</td>
            <td className={`${TD} tabular-nums`}><span className="font-semibold">{pc(r.accuracy)}</span>{r.range && <span className="block text-xs text-slate-600">{pc(r.range[0])} to {pc(r.range[1])}</span>}</td>
            <td className={`${TD} tabular-nums`}>{r.invoices ? `${r.answered} of ${r.invoices}` : "–"}{r.answered < r.invoices && r.whenAnswered !== null && <span className="block text-xs text-slate-600">{pc(r.whenAnswered)} right there</span>}</td>
            <td className={`${TD} tabular-nums`}>{pc(r.lineF1)}</td><td className={`${TD} tabular-nums`}>{pc(r.perfect)}</td><td className={`${TD} tabular-nums`}>{pc(r.steady)}</td>
            <td className={TD}>{onUse && <Button size="sm" variant="outline" onClick={onUse}>Use by default</Button>}</td>
        </tr>
    );
}

function Compared({ id, invoiceId }: { id: number; invoiceId: number }) {
    const { data, error } = trpc.bench.invoice.useQuery({ id, invoiceId });
    if (error) return <p role="alert" className="text-red-700">{error.message}</p>;
    if (!data) return null;
    const cell = (v: unknown) => (v === null || v === undefined || v === "" ? "–" : typeof v === "number" ? v.toLocaleString("el-GR", { minimumFractionDigits: 2 }) : String(v)), line = (l: { quantity: number | null; price: number | null; amount: number | null }) => `${cell(l.quantity)} × ${cell(l.price)} = ${cell(l.amount)}`;
    return (
        <div className="relative overflow-x-auto"><table className="w-full min-w-[40rem]" data-testid="compared">
            <thead className="border-b"><tr><th scope="col" className={TH}>Value</th><th scope="col" className={TH}>Right</th>{data.readings.map(r => <th scope="col" key={r.engine} className={TH}>{engineOf(r.engine)?.name}<span className="block font-normal">{time(r.seconds)}</span></th>)}</tr></thead>
            <tbody className="divide-y">
                {Object.entries(data.truth.values).map(([k, v]) => <tr key={k}><th scope="row" className={`${TD} text-left font-normal text-slate-600`}>{fieldName(k)}</th><td className={`${TD} font-medium`}>{cell(v)}</td>{data.readings.map(r => <td key={r.engine} className={`${TD} ${r.wrong.includes(k) ? "font-medium text-red-800" : ""}`}>{r.answer ? <>{cell(r.answer.values[k])}{r.wrong.includes(k) && <span className="block text-xs">Wrong</span>}</> : r.problem ?? "No answer"}</td>)}</tr>)}
                <tr><th scope="row" className={`${TD} text-left font-normal text-slate-600`}>Lines</th><td className={TD}>{data.truth.lines?.map((l, i) => <span key={i} className="block">{line(l)}</span>) ?? "Not all known"}</td>{data.readings.map(r => <td key={r.engine} className={TD}>{r.answer?.lines.map((l, i) => <span key={i} className={`block ${r.wrong.includes(`line_${i + 1}`) ? "font-medium text-red-800" : ""}`}>{line(l)}</span>)}{!!r.missing && <span className="block text-xs text-red-800">{r.missing} missing</span>}</td>)}</tr>
            </tbody>
        </table></div>
    );
}
