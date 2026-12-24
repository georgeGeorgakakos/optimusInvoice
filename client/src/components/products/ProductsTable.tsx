/** The ERP product list: click a cell to change it. Import, export, bulk changes. */
import { Button } from "@/components/ui/button";
import {
    DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import type { RouterOutputs } from "@/lib/routerTypes";
import { csvBlob, download, today, xlsxBlob } from "@/lib/tableFile";
import { trpc } from "@/lib/trpc";
import { ArrowDown, ArrowUp, Download, MoreHorizontal, Plus, Search, Trash2, Upload } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import ImportProducts from "./ImportProducts";
import { useDebounced } from "./ProductPicker";

type Product = RouterOutputs["erpModel"]["all"][number];
type Key = "erpCode" | "description" | "category" | "unit" | "vatRate" | "price";
const PAGE = 50;
const fail = (e: { message: string }) => toast.error(e.message);
const money = (v: string | null) =>
    v && Number.isFinite(Number(v)) ? Number(v).toLocaleString("el-GR", { minimumFractionDigits: 2, maximumFractionDigits: 6 }) : v ?? "";
const COLUMNS: { key: Key; label: string; className: string; sort?: "erpCode" | "description" | "category" }[] = [
    { key: "erpCode", label: "Code", className: "w-40 font-mono font-medium", sort: "erpCode" },
    { key: "description", label: "Description", className: "min-w-64", sort: "description" },
    { key: "category", label: "Category", className: "w-40", sort: "category" },
    { key: "unit", label: "Unit", className: "w-24" },
    { key: "vatRate", label: "VAT %", className: "w-20 text-right tabular-nums" },
    { key: "price", label: "Price €", className: "w-28 text-right tabular-nums" },
];
const EXPORT = ["Κωδικός ERP", "Περιγραφή", "Κατηγορία", "Μονάδα", "ΦΠΑ %", "Τιμή", "Ενεργό"];
const WIDTHS = [18, 48, 20, 10, 8, 12, 9];
const num = (v: string | null) => (v && Number.isFinite(Number(v)) ? Number(v) : v);
const exportRow = (p: Product) =>
    [p.erpCode, p.description, p.category, p.unit, num(p.vatRate), num(p.price), p.active === 0 ? "όχι" : "ναι"];

/** After any change: the list, the numbers and the suggestions are read again. */
export function useProductsChanged() {
    const u = trpc.useUtils();
    return () => { u.erpModel.invalidate(); u.products.invalidate(); u.knowledgeBase.invalidate(); };
}

export default function ProductsTable() {
    const [search, setSearch] = useState("");
    const [category, setCategory] = useState("");
    const [status, setStatus] = useState<"" | "active" | "inactive">("");
    const [sort, setSort] = useState<{ by: "erpCode" | "description" | "category"; desc: boolean }>({ by: "erpCode", desc: false });
    const [page, setPage] = useState(1);
    const [picked, setPicked] = useState<Set<number>>(new Set());
    const [adding, setAdding] = useState(false);
    const [importing, setImporting] = useState(false);
    const [asking, setAsking] = useState(false);
    const [group, setGroup] = useState("");
    const q = useDebounced(search.trim());
    useEffect(() => { setPage(1); setPicked(new Set()); }, [q, category, status]);

    const u = trpc.useUtils(), changed = useProductsChanged();
    const { data, isLoading, error } = trpc.erpModel.list.useQuery(
        { search: q || undefined, category: category || undefined, status: status || undefined, sort: sort.by, desc: sort.desc, page, pageSize: PAGE },
        { placeholderData: old => old }
    );
    const { data: categories = [] } = trpc.erpModel.categories.useQuery();
    const { data: stats } = trpc.erpModel.stats.useQuery();
    const update = trpc.erpModel.update.useMutation({ onSettled: changed, onError: fail });
    const bulk = trpc.erpModel.bulkUpdate.useMutation({ onSuccess: () => { toast.success("Changed"); setPicked(new Set()); setGroup(""); }, onSettled: changed, onError: fail });
    const remove = trpc.erpModel.remove.useMutation({ onSuccess: () => { toast.success("Deleted"); setPicked(new Set()); setAsking(false); }, onSettled: changed, onError: fail });
    const addDefault = trpc.erpModel.addDefault.useMutation({ onSuccess: r => { toast.success(r.added ? `${r.added} sample products added` : "The default list is already here"); }, onSettled: changed, onError: fail });
    const removeDefault = trpc.erpModel.removeDefault.useMutation({ onSuccess: r => { toast.success(`${r.removed} sample products removed`); }, onSettled: changed, onError: fail });

    const save = async (as: "xlsx" | "csv", only?: Set<number>) => {
        const all = (await u.erpModel.all.fetch()).filter(p => !only?.size || only.has(p.id)).map(exportRow);
        download(as === "xlsx" ? xlsxBlob(EXPORT, all, "Προϊόντα", WIDTHS) : csvBlob(EXPORT, all), `erp-products-${today()}.${as}`);
    };

    const rows = data?.rows ?? [], total = data?.total ?? 0, pages = Math.max(1, Math.ceil(total / PAGE));
    useEffect(() => { if (data && page > pages) setPage(pages); }, [data, page, pages]);
    const allPicked = total > 0 && picked.size === total;
    const used = [...picked].length && stats
        ? rows.filter(p => picked.has(p.id)).reduce((n, p) => n + (stats.perProduct[p.erpCode] ?? 0), 0) : 0;

    if (stats?.products === 0 && !adding)
        return (
            <>
                <div className="rounded-xl border border-dashed px-6 py-14 text-center">
                    <p className="text-lg font-semibold">Your product list is empty</p>
                    <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
                        Import the list from your ERP as Excel or CSV. To try things out first, start with the default list of sample products. You can remove it later with one click.
                    </p>
                    <div className="mt-5 flex flex-wrap justify-center gap-2">
                        <Button onClick={() => setImporting(true)}><Upload className="h-4 w-4" /> Import from Excel or CSV</Button>
                        <Button variant="outline" disabled={addDefault.isPending} onClick={() => addDefault.mutate()}>Start with the default list</Button>
                        <Button variant="ghost" onClick={() => setAdding(true)}><Plus className="h-4 w-4" /> Add one product</Button>
                    </div>
                </div>
                <ImportProducts open={importing} onClose={() => setImporting(false)} />
            </>
        );

    return (
        <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
                <div className="relative w-72 max-w-full">
                    <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                    <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search code, name or category" aria-label="Search products" className="h-9 pl-9" />
                </div>
                <select aria-label="Category" value={category} onChange={e => setCategory(e.target.value)} className="h-9 rounded-md border bg-background px-2 text-sm">
                    <option value="">All categories</option>
                    {categories.map(c => <option key={c}>{c}</option>)}
                </select>
                <select aria-label="Status" value={status} onChange={e => setStatus(e.target.value as typeof status)} className="h-9 rounded-md border bg-background px-2 text-sm">
                    <option value="">Active and inactive</option>
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                </select>
                <div className="ml-auto flex gap-2">
                    <Button size="sm" variant="outline" onClick={() => setImporting(true)}><Upload className="h-4 w-4" /> Import</Button>
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild><Button size="sm" variant="outline"><Download className="h-4 w-4" /> Export</Button></DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                            <DropdownMenuItem onSelect={() => save("xlsx")}>All products as Excel</DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => save("csv")}>All products as CSV</DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                    <Button size="sm" onClick={() => setAdding(true)}><Plus className="h-4 w-4" /> Add product</Button>
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild><Button size="sm" variant="ghost" aria-label="Default list"><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                            <DropdownMenuItem onSelect={() => addDefault.mutate()}>Add the default list</DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem disabled={!stats?.samples} onSelect={() => removeDefault.mutate()}>Remove the {stats?.samples ?? 0} sample products</DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                </div>
            </div>

            {picked.size > 0 && (
                <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-accent/50 px-3 py-2 text-sm">
                    <strong>{picked.size} selected</strong>
                    {!allPicked && total > rows.length && <button className="text-primary underline" onClick={() => setPicked(new Set(data?.ids))}>Select all {total}</button>}
                    <span className="mx-1 h-5 border-l" />
                    {asking ? (
                        <>
                            <span>Delete {picked.size} {picked.size === 1 ? "product" : "products"}?{used > 0 && ` ${used} known supplier codes point to them and will need a new product.`}</span>
                            <Button size="sm" variant="destructive" disabled={remove.isPending} onClick={() => remove.mutate({ ids: [...picked] })}>Delete</Button>
                            <Button size="sm" variant="ghost" onClick={() => setAsking(false)}>Keep</Button>
                        </>
                    ) : (
                        <>
                            <Button size="sm" variant="outline" onClick={() => bulk.mutate({ ids: [...picked], active: 1 })}>Switch on</Button>
                            <Button size="sm" variant="outline" onClick={() => bulk.mutate({ ids: [...picked], active: 0 })}>Switch off</Button>
                            <form className="flex gap-1" onSubmit={e => { e.preventDefault(); if (group.trim()) bulk.mutate({ ids: [...picked], category: group.trim() }); }}>
                                <Input list="categories" value={group} onChange={e => setGroup(e.target.value)} placeholder="New category" aria-label="New category" className="h-8 w-36 bg-background" />
                                <Button size="sm" variant="outline" disabled={!group.trim()}>Set</Button>
                            </form>
                            <Button size="sm" variant="outline" onClick={() => save("xlsx", picked)}>Export</Button>
                            <Button size="sm" variant="outline" onClick={() => setAsking(true)}><Trash2 className="h-4 w-4" /> Delete</Button>
                        </>
                    )}
                </div>
            )}
            <datalist id="categories">{categories.map(c => <option key={c} value={c} />)}</datalist>

            <div className="overflow-x-auto rounded-xl border bg-card">
                <table className="w-full text-sm">
                    <thead className="border-b bg-muted/50 text-left text-xs text-muted-foreground">
                        <tr>
                            <th className="w-10 px-3 py-2">
                                <input type="checkbox" aria-label="Select this page" checked={rows.length > 0 && rows.every(r => picked.has(r.id))}
                                    onChange={e => setPicked(e.target.checked ? new Set([...picked, ...rows.map(r => r.id)]) : new Set())} />
                            </th>
                            {COLUMNS.map(c => (
                                <th key={c.key} className={`px-3 py-2 font-medium ${c.className.replace("font-mono font-medium", "")}`}>
                                    {c.sort ? (
                                        <button className="inline-flex items-center gap-1 hover:text-foreground" onClick={() => setSort(s => ({ by: c.sort!, desc: s.by === c.sort && !s.desc }))}>
                                            {c.label}{sort.by === c.sort && (sort.desc ? <ArrowDown className="h-3 w-3" /> : <ArrowUp className="h-3 w-3" />)}
                                        </button>
                                    ) : c.label}
                                </th>
                            ))}
                            <th className="w-24 px-3 py-2 text-right font-medium">Supplier codes</th>
                            <th className="w-20 px-3 py-2 font-medium">Active</th>
                        </tr>
                    </thead>
                    <tbody>
                        {adding && <NewRow onClose={() => setAdding(false)} onAdded={changed} />}
                        {rows.map(p => (
                            <tr key={p.id} className={`border-b last:border-0 ${picked.has(p.id) ? "bg-accent/40" : "hover:bg-muted/30"} ${p.active === 0 ? "text-muted-foreground" : ""}`}>
                                <td className="px-3">
                                    <input type="checkbox" aria-label={`Select ${p.erpCode}`} checked={picked.has(p.id)}
                                        onChange={e => setPicked(s => { const n = new Set(s); e.target.checked ? n.add(p.id) : n.delete(p.id); return n; })} />
                                </td>
                                {COLUMNS.map(c => (
                                    <td key={c.key} className={`p-0 ${c.className}`}>
                                        <EditCell label={`${c.label} of ${p.erpCode}`} value={p[c.key] ?? ""} shown={c.key === "price" ? money(p.price) : p[c.key] ?? ""}
                                            right={c.className.includes("text-right")} list={c.key === "category" ? "categories" : undefined}
                                            onSave={v => update.mutateAsync({ id: p.id, [c.key]: v })} />
                                    </td>
                                ))}
                                <td className="px-3 text-right tabular-nums text-muted-foreground">
                                    {stats?.perProduct[p.erpCode]
                                        ? <a className="text-primary underline" href={`/knowledge-base?q=${encodeURIComponent(p.erpCode)}`}>{stats.perProduct[p.erpCode]}</a>
                                        : p.source === "default" ? <span className="text-xs">sample</span> : "–"}
                                </td>
                                <td className="px-3"><Switch aria-label={`${p.erpCode} is active`} checked={p.active !== 0} onCheckedChange={v => update.mutate({ id: p.id, active: v ? 1 : 0 })} /></td>
                            </tr>
                        ))}
                    </tbody>
                </table>
                {!rows.length && !adding && (
                    <p className="px-4 py-10 text-center text-sm text-muted-foreground">{error ? error.message : isLoading ? "Loading…" : "No product fits this search."}</p>
                )}
            </div>

            <div className="flex items-center justify-between text-sm text-muted-foreground">
                <span>{total.toLocaleString("el-GR")} {total === 1 ? "product" : "products"}. Click a cell to change it.</span>
                {pages > 1 && (
                    <span className="flex items-center gap-2">
                        <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
                        {page} of {pages}
                        <Button size="sm" variant="outline" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</Button>
                    </span>
                )}
            </div>
            <ImportProducts open={importing} onClose={() => setImporting(false)} />
        </div>
    );
}

/** Enter or leaving the cell saves, Escape puts the old value back. */
function EditCell({ value, shown, label, right, list, onSave }: {
    value: string; shown: string; label: string; right?: boolean; list?: string; onSave: (v: string) => Promise<unknown>;
}) {
    const [draft, setDraft] = useState<string | null>(null);
    const align = right ? "text-right" : "text-left";
    if (draft === null)
        return (
            <button type="button" aria-label={`${label}: ${shown || "empty"}`} onClick={() => setDraft(value)}
                className={`block min-h-10 w-full px-3 py-2 ${align} hover:bg-accent focus-visible:outline-2 focus-visible:outline-primary`}>
                {shown || <span className="text-muted-foreground/50">–</span>}
            </button>
        );
    const done = async (save: boolean) => {
        const v = draft.trim();
        setDraft(null);
        if (save && v !== value) await onSave(v).catch(() => {}); // the message is shown by the mutation
    };
    return (
        <input autoFocus aria-label={label} value={draft} list={list} onChange={e => setDraft(e.target.value)} onFocus={e => e.target.select()}
            onBlur={() => done(true)}
            onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") done(false); }}
            className={`h-10 w-full bg-background px-3 outline-2 -outline-offset-2 outline-primary ${align}`} />
    );
}

function NewRow({ onClose, onAdded }: { onClose: () => void; onAdded: () => void }) {
    const empty = { erpCode: "", description: "", category: "", unit: "ΤΕΜ", vatRate: "24", price: "" };
    const [p, setP] = useState(empty);
    const add = trpc.erpModel.add.useMutation({
        onSuccess: () => { toast.success(`${p.erpCode} added`); setP({ ...empty, category: p.category, unit: p.unit, vatRate: p.vatRate }); onAdded(); },
        onError: fail,
    });
    const submit = () => p.erpCode.trim() && add.mutate(p);
    return (
        <tr className="border-b bg-accent/30" onKeyDown={e => { if (e.key === "Enter") submit(); if (e.key === "Escape") onClose(); }}>
            <td />
            {COLUMNS.map((c, i) => (
                <td key={c.key} className="p-1">
                    <Input key={add.data?.id} autoFocus={i === 0} aria-label={`New ${c.label}`} placeholder={c.label} list={c.key === "category" ? "categories" : undefined}
                        value={p[c.key]} onChange={e => setP({ ...p, [c.key]: e.target.value })} className={`h-9 bg-background ${c.className.includes("right") ? "text-right" : ""}`} />
                </td>
            ))}
            <td colSpan={2} className="whitespace-nowrap p-1">
                <Button size="sm" disabled={!p.erpCode.trim() || add.isPending} onClick={submit}>Add</Button>
                <Button size="sm" variant="ghost" onClick={onClose}>Close</Button>
            </td>
        </tr>
    );
}
