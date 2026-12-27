/**
 * Locations.tsx — /locations
 * The connected locations and the invoices each of them has approved (read only).
 */
import DashboardLayout from "@/components/DashboardLayout";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { trpc } from "@/lib/trpc";
import { AlertTriangle, Loader2, MapPin, RefreshCw } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { useLocation } from "wouter";

const when = (d: string | null) =>
    d ? new Date(d).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }) : "None yet";
const day = (d: string | null) => (d ? d.split("-").reverse().join("/") : "–");
const amount = (v: string | null, currency: string) => (v ? `${v} ${currency}` : "–");

export default function Locations() {
    const settings = trpc.locations.settings.useQuery();
    return (
        <DashboardLayout>
            <div className="max-w-6xl space-y-6">
                <header>
                    <h1 className="text-2xl font-bold tracking-tight">Locations</h1>
                    <p className="mt-1 text-sm text-muted-foreground">Invoices approved at any location, on every location.</p>
                </header>
                {settings.isLoading ? (
                    <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                ) : settings.error ? (
                    <Problem text={settings.error.message} />
                ) : settings.data?.site ? (
                    <><Overview />{settings.data.desktop && <Node node={settings.data.node} />}</>
                ) : settings.data?.desktop ? (
                    <Connect />
                ) : (
                    <SetUp />
                )}
            </div>
        </DashboardLayout>
    );
}

function Problem({ text }: { text: string }) {
    return (
        <p role="alert" className="flex gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {text}
        </p>
    );
}

function SetUp() {
    return (
        <div className="rounded-xl border bg-card p-6 text-sm">
            <p className="font-semibold">This location has no name yet, so nothing is shared.</p>
            <p className="mt-2 text-muted-foreground">Add these lines to the .env file and run deployDockerFull.ps1:</p>
            <pre className="mt-3 rounded-lg bg-muted p-3 font-mono text-xs">SITE_ID=athens{"\n"}SITE_NAME=Αθήνα</pre>
            <p className="mt-3 text-muted-foreground">Every location needs a different SITE_ID.</p>
        </div>
    );
}

/** Desktop app: name and address, tested before they are saved. */
function Connect() {
    const u = trpc.useUtils(), [name, setName] = useState(""), [node, setNode] = useState("");
    const connect = trpc.locations.connect.useMutation({ onSuccess: () => { toast.success("Connected"); void u.locations.invalidate(); } });
    return (
        <form className="max-w-xl space-y-4 rounded-xl border bg-card p-6 text-sm" onSubmit={e => { e.preventDefault(); connect.mutate({ name, node }); }}>
            <div><p className="text-base font-semibold">Share with other locations</p><p className="mt-1 text-muted-foreground">Approved invoices then appear at every connected location, with their lines and product codes. The PDFs, and invoices that are not approved, stay on this PC.</p></div>
            <label className="block font-medium">Name of this location<Input className="mt-1" required minLength={2} maxLength={60} placeholder="Αθήνα" value={name} onChange={e => setName(e.target.value)} /></label>
            <label className="block font-medium">Address of an OptimusDB node<Input className="mt-1" required placeholder="192.168.1.20:8089" value={node} onChange={e => setNode(e.target.value)} /><span className="mt-1 block text-xs font-normal text-muted-foreground">On this PC, on a server of your office, or at another location. Whoever looks after your OptimusDB knows it.</span></label>
            {connect.error && <Problem text={connect.error.message} />}
            <Button disabled={connect.isPending}>{connect.isPending ? "Testing the connection…" : "Connect"}</Button>
            <p className="text-xs text-muted-foreground">Invoices that were approved before are shared too. The node keeps what it receives, also if you disconnect later.</p>
        </form>
    );
}
function Node({ node }: { node: string | null }) {
    const u = trpc.useUtils(), [sure, setSure] = useState(false), off = trpc.locations.disconnect.useMutation({ onSuccess: () => { void u.locations.invalidate(); } });
    return <p className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">Shared through {node ?? "no node"}.{sure ? <>Stop sharing? What was shared stays at the other locations.<Button size="sm" variant="destructive" disabled={off.isPending} onClick={() => off.mutate()}>Stop sharing</Button><Button size="sm" variant="ghost" onClick={() => setSure(false)}>Keep</Button></> : <Button size="sm" variant="outline" onClick={() => setSure(true)}>Disconnect</Button>}</p>;
}

function Overview() {
    const utils = trpc.useUtils();
    const refresh = { refetchInterval: 15000 };
    const overview = trpc.locations.overview.useQuery(undefined, refresh);
    const list = trpc.locations.invoices.useQuery(undefined, refresh);
    const sync = trpc.locations.syncNow.useMutation({ onSettled: () => utils.locations.invalidate() });

    const [site, setSite] = useState<string | null>(null);
    const [search, setSearch] = useState("");
    const [open, setOpen] = useState<string | null>(() => new URLSearchParams(window.location.search).get("open"));

    const rows = useMemo(() => {
        const all = list.data ?? [];
        const copies = new Map<string, number>();
        for (const i of all) if (i.key) copies.set(i.key, (copies.get(i.key) ?? 0) + 1);
        const q = search.trim().toLowerCase();
        return all
            .filter(i => !site || i.siteId === site)
            .filter(i => !q || [i.supplierName, i.supplierVat, i.invoiceNumber].some(v => v?.toLowerCase().includes(q)))
            .map(i => ({ ...i, duplicate: !!i.key && copies.get(i.key)! > 1 }));
    }, [list.data, site, search]);

    const error = overview.error ?? list.error;
    const d = overview.data;

    return (
        <>
            {error && <Problem text={error.message} />}
            {d?.sameIdInUse && (
                <Problem text={`Another location also uses SITE_ID "${d.site.id}". Give one of them a different SITE_ID.`} />
            )}
            {!!d?.waiting && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                    <span>
                        {d.waiting} approved {d.waiting === 1 ? "invoice is" : "invoices are"} waiting to be shared. The app retries by itself.
                    </span>
                    <Button size="sm" variant="outline" disabled={sync.isPending} onClick={() => sync.mutate()}>
                        <RefreshCw className={`h-3.5 w-3.5 ${sync.isPending ? "animate-spin" : ""}`} /> Try now
                    </Button>
                </div>
            )}

            <section aria-label="Locations" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" data-testid="locations">
                {d?.locations.map(l => (
                    <button
                        key={l.id}
                        type="button"
                        aria-pressed={site === l.id}
                        onClick={() => setSite(site === l.id ? null : l.id)}
                        className={`rounded-xl border bg-card p-4 text-left transition-colors hover:border-primary/50 ${
                            site === l.id ? "border-primary ring-1 ring-primary" : ""
                        }`}
                    >
                        <span className="flex items-center justify-between gap-2">
                            <span className="flex min-w-0 items-center gap-2 font-semibold">
                                <MapPin className="h-4 w-4 shrink-0 text-muted-foreground" />
                                <span className="truncate">{l.name}</span>
                            </span>
                            <span
                                className={`shrink-0 rounded-full border px-2 py-0.5 text-xs ${
                                    l.connected
                                        ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                                        : "border-slate-200 bg-slate-100 text-slate-700"
                                }`}
                            >
                                {l.self ? "This location" : l.connected ? "Connected" : "Not connected"}
                            </span>
                        </span>
                        <span className="mt-3 block text-sm">
                            {l.invoices} approved {l.invoices === 1 ? "invoice" : "invoices"}
                        </span>
                        <span className="block text-xs text-muted-foreground">Latest: {when(l.lastApprovedAt)}</span>
                    </button>
                ))}
            </section>

            <section className="rounded-xl border bg-card">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b p-4">
                    <h2 className="font-semibold">Approved invoices</h2>
                    <Input
                        aria-label="Search approved invoices"
                        placeholder="Supplier, ΑΦΜ or invoice number"
                        className="h-9 max-w-xs"
                        value={search}
                        onChange={e => setSearch(e.target.value)}
                    />
                </div>
                {list.isLoading ? (
                    <Loader2 className="m-6 h-5 w-5 animate-spin text-muted-foreground" />
                ) : rows.length === 0 ? (
                    <p className="p-6 text-sm text-muted-foreground">
                        {list.data?.length ? "No approved invoice matches." : "No approved invoices yet. They appear here after approval."}
                    </p>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm" data-testid="shared-invoices">
                            <thead className="text-left text-xs text-muted-foreground">
                                <tr>
                                    {["Location", "Supplier", "Invoice", "Date"].map(h => (
                                        <th key={h} className="px-4 py-2 font-medium">{h}</th>
                                    ))}
                                    <th className="px-4 py-2 text-right font-medium">Total</th>
                                    <th className="px-4 py-2 font-medium">Approved</th>
                                </tr>
                            </thead>
                            <tbody>
                                {rows.map(i => (
                                    <tr key={i._id} className="border-t">
                                        <td className="whitespace-nowrap px-4 py-2.5">{i.siteName}</td>
                                        <td className="px-4 py-2.5">
                                            {i.supplierName ?? "Unknown supplier"}
                                            {i.supplierVat && <span className="block text-xs text-muted-foreground">{i.supplierVat}</span>}
                                        </td>
                                        <td className="px-4 py-2.5">
                                            <button
                                                type="button"
                                                className="font-medium text-primary underline-offset-2 hover:underline"
                                                onClick={() => setOpen(i._id)}
                                            >
                                                {i.invoiceNumber ?? `#${i.invoiceId}`}
                                            </button>
                                            {i.duplicate && (
                                                <span className="ml-2 rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-xs text-amber-900">
                                                    Duplicate
                                                </span>
                                            )}
                                        </td>
                                        <td className="whitespace-nowrap px-4 py-2.5 tabular-nums">{day(i.invoiceDate)}</td>
                                        <td className="whitespace-nowrap px-4 py-2.5 text-right tabular-nums">
                                            {amount(i.totalAmount, i.currency)}
                                        </td>
                                        <td className="whitespace-nowrap px-4 py-2.5">
                                            {when(i.approvedAt)}
                                            {i.approvedBy && <span className="block text-xs text-muted-foreground">{i.approvedBy}</span>}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </section>
            <Details id={open} ownSite={d?.site.id} onClose={() => setOpen(null)} />
        </>
    );
}

function Details({ id, ownSite, onClose }: { id: string | null; ownSite?: string; onClose: () => void }) {
    const [, setLocation] = useLocation();
    const { data: inv, error } = trpc.locations.invoice.useQuery({ id: id ?? "" }, { enabled: !!id });
    return (
        <Dialog open={!!id} onOpenChange={o => !o && onClose()}>
            <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-3xl">
                <DialogHeader>
                    <DialogTitle>{inv ? `Invoice ${inv.invoiceNumber ?? `#${inv.invoiceId}`}` : "Invoice"}</DialogTitle>
                    <DialogDescription>
                        {inv
                            ? `${inv.supplierName ?? "Unknown supplier"}, approved at ${inv.siteName}${inv.approvedBy ? ` by ${inv.approvedBy}` : ""}, ${when(inv.approvedAt)}`
                            : "Loading"}
                    </DialogDescription>
                </DialogHeader>
                {error && <Problem text={error.message} />}
                {inv && (
                    <>
                        <dl className="grid grid-cols-3 gap-3 text-sm">
                            {([["Net", inv.netAmount], ["VAT", inv.vatAmount], ["Total", inv.totalAmount]] as const).map(([k, v]) => (
                                <div key={k}>
                                    <dt className="text-xs text-muted-foreground">{k}</dt>
                                    <dd className="font-medium tabular-nums">{amount(v, inv.currency)}</dd>
                                </div>
                            ))}
                        </dl>
                        <div className="overflow-x-auto">
                            <table className="w-full text-sm">
                                <thead className="text-left text-xs text-muted-foreground">
                                    <tr>
                                        <th className="py-2 pr-3 font-medium">Code</th>
                                        <th className="py-2 pr-3 font-medium">Description</th>
                                        <th className="py-2 pr-3 text-right font-medium">Quantity</th>
                                        <th className="py-2 pr-3 text-right font-medium">Price</th>
                                        <th className="py-2 text-right font-medium">Net</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {inv.lineItems.map((l, n) => (
                                        <tr key={n} className="border-t">
                                            <td className="py-2 pr-3">{l.erpCode ?? l.supplierCode ?? "–"}</td>
                                            <td className="py-2 pr-3">{l.description ?? "–"}</td>
                                            <td className="py-2 pr-3 text-right tabular-nums">{l.quantity ?? "–"}</td>
                                            <td className="py-2 pr-3 text-right tabular-nums">{l.unitPrice ?? "–"}</td>
                                            <td className="py-2 text-right tabular-nums">{l.netAmount ?? "–"}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                        {inv.siteId === ownSite ? (
                            <Button variant="outline" className="justify-self-start" onClick={() => setLocation(`/invoices/${inv.invoiceId}`)}>
                                Open the full invoice
                            </Button>
                        ) : (
                            <p className="text-xs text-muted-foreground">The PDF stays at {inv.siteName}.</p>
                        )}
                    </>
                )}
            </DialogContent>
        </Dialog>
    );
}
