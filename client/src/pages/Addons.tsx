/** Addons.tsx — /addons. Models that the desktop app downloads when someone wants them. */
import DashboardLayout from "@/components/DashboardLayout";
import { Button } from "@/components/ui/button";
import type { RouterOutputs } from "@/lib/routerTypes";
import { trpc } from "@/lib/trpc";
import { CheckCircle2, Download, FolderOpen, Pause, Trash2, Upload } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

declare global {
    interface Window { optimusDesktop?: { pickModel(): Promise<string | null>; openModels(): Promise<string> } }
}
type Addon = RouterOutputs["addons"]["list"]["addons"][number];
const gb = (n: number) => `${(n / 1e9).toLocaleString("en", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} GB`;
const left = (a: Addon) => {
    if (!a.speed) return "connecting…";
    const min = Math.ceil((a.total - a.done) / a.speed / 60);
    return `${(a.speed / 1e6).toFixed(1)} MB/s, about ${min > 90 ? `${Math.round(min / 60)} hours` : `${min} min`} left`;
};

const WITHOUT = [
    ["Digital invoices with clear labels and totals", null],
    ["Invoices of suppliers you taught in Template Studio", null],
    ["Products, rules, approvals, ledger, payments and analytics", null],
    ["Digital invoices with an unclear layout", "text"],
    ["Scanned PDFs", "vision"],
    ["Search and product matching by meaning", "meaning"],
] as const;

export default function Addons() {
    const u = trpc.useUtils();
    const { data: info } = trpc.addons.info.useQuery();
    const { data, error } = trpc.addons.list.useQuery(undefined, {
        enabled: !!info?.desktop, refetchInterval: q => (q.state.data?.addons.some(a => a.state === "downloading" || a.state === "checking") ? 1000 : 10_000),
    });
    const opts = { onError: (e: { message: string }) => { toast.error(e.message); }, onSettled: () => u.addons.invalidate() };
    const importFile = trpc.addons.importFile.useMutation({ ...opts, onSuccess: m => { toast.success(m); } });
    const pick = async () => { const path = await window.optimusDesktop?.pickModel(); if (path) importFile.mutate({ path }); };
    const has = (kind: string | null) => !kind || !!data?.models.find(m => m.kind === kind)?.installed;
    const all = trpc.addons.downloadAll.useMutation(opts), rest = data?.addons.filter(a => data.everything.includes(a.id) && a.state !== "installed" && a.state !== "downloading" && a.state !== "checking") ?? [];

    return (
        <DashboardLayout>
            <div className="max-w-4xl space-y-6">
                <header>
                    <h1 className="text-2xl font-bold tracking-tight">Add-ons</h1>
                    <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
                        The app works without a model. With them it also reads scans and difficult invoices, and searches by meaning. They run on this PC, and invoices are not sent anywhere.
                    </p>
                </header>
                {info && !info.desktop && <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">Add-ons belong to the desktop app. This installation gets its models through Docker.</p>}
                {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error.message}</p>}
                {data && (
                    <>
                        <ul className="grid gap-x-8 gap-y-2 rounded-xl border bg-card p-5 text-sm sm:grid-cols-2">
                            {WITHOUT.map(([what, kind]) => (
                                <li key={what} className="flex items-start gap-2">
                                    <CheckCircle2 className={`mt-0.5 h-4 w-4 shrink-0 ${has(kind) ? "text-emerald-600" : "text-slate-300"}`} />
                                    <span>{what}{!has(kind) && <span className="text-muted-foreground"> (needs a model)</span>}</span>
                                </li>
                            ))}
                        </ul>
                        {rest.length > 0 && <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/40 bg-card p-5 text-sm"><p><b>Turn on everything.</b> Downloads {rest.map(a => `“${a.name}”`).join(" and ")}, {gb(rest.reduce((n, a) => n + a.bytes - a.done, 0))} together. You can keep working.</p><Button disabled={all.isPending} onClick={() => all.mutate()}><Download className="h-4 w-4" /> Download everything</Button></div>}
                        {data.addons.map(a => <Card key={a.id} a={a} memory={data.memoryGb} opts={opts} />)}
                        <section className="flex flex-wrap items-center justify-between gap-3 border-t pt-4 text-sm">
                            <p className="max-w-lg text-muted-foreground">
                                {gb(data.freeBytes)} free on the disk. No internet here? Download the .gguf files on another PC from the links above and add them from a USB stick.
                            </p>
                            <div className="flex gap-2">
                                <Button size="sm" variant="outline" disabled={importFile.isPending} onClick={pick}><Upload className="h-4 w-4" /> {importFile.isPending ? "Checking…" : "Add from a file"}</Button>
                                <Button size="sm" variant="ghost" onClick={() => window.optimusDesktop?.openModels()}><FolderOpen className="h-4 w-4" /> Open folder</Button>
                            </div>
                        </section>
                    </>
                )}
            </div>
        </DashboardLayout>
    );
}

function Card({ a, memory, opts }: { a: Addon; memory: number; opts: { onError: (e: { message: string }) => void; onSettled: () => void } }) {
    const [accepted, setAccepted] = useState(false);
    const [asking, setAsking] = useState(false);
    const start = trpc.addons.download.useMutation(opts), pause = trpc.addons.pause.useMutation(opts);
    const remove = trpc.addons.remove.useMutation({ ...opts, onSettled: () => { setAsking(false); opts.onSettled(); } });
    const busy = a.state === "downloading" || a.state === "checking";
    const pct = a.total ? Math.min(100, (100 * a.done) / a.total) : 0;
    const locked = !a.license.commercial && !accepted;
    return (
        <section className="rounded-xl border bg-card p-5" data-testid={`addon-${a.id}`}>
            <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="max-w-xl">
                    <h2 className="font-semibold">{a.name}</h2>
                    <p className="mt-1 text-sm text-muted-foreground">{a.summary}</p>
                    <p className="mt-2 text-sm text-muted-foreground">
                        {gb(a.bytes)}, needs {a.memoryGb} GB of memory. Licence: <a className="underline" href={a.license.url} target="_blank" rel="noreferrer">{a.license.name}</a>{a.license.commercial ? ", also for business use." : "."}
                    </p>
                    {memory < a.memoryGb && a.state !== "installed" && <p className="mt-2 text-sm text-amber-800">This PC has {memory} GB of memory. The model may not start, or run very slowly.</p>}
                </div>
                {a.state === "installed" ? (
                    asking ? (
                        <div className="flex items-center gap-2 text-sm">Delete the files?
                            <Button size="sm" variant="destructive" disabled={remove.isPending} onClick={() => remove.mutate({ id: a.id })}>Delete</Button>
                            <Button size="sm" variant="ghost" onClick={() => setAsking(false)}>Keep</Button>
                        </div>
                    ) : (
                        <div className="flex items-center gap-2">
                            <span className="flex items-center gap-1.5 text-sm font-medium text-emerald-700"><CheckCircle2 className="h-4 w-4" /> Installed</span>
                            <Button size="icon" variant="ghost" aria-label={`Delete ${a.name}`} onClick={() => setAsking(true)}><Trash2 className="h-4 w-4" /></Button>
                        </div>
                    )
                ) : a.state === "downloading" ? (
                    <Button size="sm" variant="outline" onClick={() => pause.mutate({ id: a.id })}><Pause className="h-4 w-4" /> Pause</Button>
                ) : a.state !== "checking" && (
                    <div className="flex gap-2">
                        <Button size="sm" disabled={locked || start.isPending} onClick={() => start.mutate({ id: a.id, acceptLicense: accepted })}>
                            <Download className="h-4 w-4" /> {a.done > 0 ? "Continue" : "Download"}
                        </Button>
                        {a.done > 0 && <Button size="icon" variant="ghost" aria-label="Delete the unfinished download" onClick={() => remove.mutate({ id: a.id })}><Trash2 className="h-4 w-4" /></Button>}
                    </div>
                )}
            </div>
            {!a.license.commercial && a.state !== "installed" && !busy && (
                <label className="mt-3 flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={accepted} onChange={e => setAccepted(e.target.checked)} />
                    I use it for research or evaluation only. Its licence does not allow business use.</label>
            )}
            {(busy || a.done > 0) && a.state !== "installed" && (
                <div className="mt-4">
                    <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} aria-label={`Download of ${a.name}`}>
                        <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${pct}%` }} />
                    </div>
                    <p className="mt-1.5 text-sm tabular-nums text-muted-foreground">
                        {a.state === "checking" ? `Checking the file, ${Math.round(pct)}%` : a.state === "downloading" ? `${gb(a.done)} of ${gb(a.total)}, ${left(a)}` : `${gb(a.done)} of ${gb(a.total)} is here`}
                    </p>
                </div>
            )}
            {a.error && <p className="mt-2 text-sm text-red-700">{a.error}</p>}
        </section>
    );
}
