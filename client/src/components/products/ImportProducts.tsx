/** Import of the product list: choose a file, check the columns and the changes, then write. */
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { download, guessColumns, readTable, xlsxBlob, type Table } from "@/lib/tableFile";
import { trpc } from "@/lib/trpc";
import { FileSpreadsheet, Loader2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useProductsChanged } from "./ProductsTable";

const FIELDS = {
    erpCode: { label: "Product code", names: ["κωδικός erp", "erp code", "κωδικός είδους", "κωδικός προϊόντος", "κωδικός", "product code", "item code", "sku", "code", "erpcode"] },
    description: { label: "Description", names: ["περιγραφή", "description", "περιγραφή είδους", "ονομασία", "είδος", "όνομα", "name", "product"] },
    category: { label: "Category", names: ["κατηγορία", "category", "ομάδα", "group", "οικογένεια"] },
    unit: { label: "Unit", names: ["μονάδα", "μμ", "μον", "μονάδα μέτρησης", "unit", "uom"] },
    vatRate: { label: "VAT %", names: ["φπα %", "φπα", "vat %", "vat rate", "vat", "συντελεστής φπα"] },
    price: { label: "Price", names: ["τιμή", "price", "τιμή πώλησης", "τιμή χονδρικής", "τιμή μονάδας", "unit price"] },
    active: { label: "Active", names: ["ενεργό", "active", "ενεργός", "κατάσταση"] },
} as const;
type Key = keyof typeof FIELDS;
const KEYS = Object.keys(FIELDS) as Key[];

export function DropFile({ onFile, busy, hint }: { onFile: (f: File) => void; busy?: boolean; hint: string }) {
    const [over, setOver] = useState(false);
    return (
        <label onDragOver={e => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
            onDrop={e => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f) onFile(f); }}
            className={`flex cursor-pointer flex-col items-center rounded-xl border-2 border-dashed px-6 py-10 text-center focus-within:border-primary ${over ? "border-primary bg-accent" : "hover:border-primary/50"}`}>
            {busy ? <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" /> : <FileSpreadsheet className="h-8 w-8 text-muted-foreground" />}
            <span className="mt-2 font-medium">Drop an Excel or CSV file here, or click to choose</span>
            <span className="mt-1 text-sm text-muted-foreground">{hint}</span>
            <input type="file" accept=".xlsx,.xlsm,.csv,.txt,.tsv" className="sr-only" onChange={e => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ""; }} />
        </label>
    );
}

export default function ImportProducts({ open, onClose }: { open: boolean; onClose: () => void }) {
    const [file, setFile] = useState<{ name: string; table: Table } | null>(null);
    const [map, setMap] = useState<Partial<Record<Key, number>>>({});
    const [replace, setReplace] = useState(false);
    const changed = useProductsChanged();
    const plan = trpc.erpModel.planImport.useMutation();
    const write = trpc.erpModel.import.useMutation({
        onSuccess: r => {
            toast.success(`${r.created} new, ${r.changed} changed${r.removed ? `, ${r.removed} deleted` : ""}`);
            changed();
            close();
        },
        onError: e => { toast.error(e.message); },
    });
    const close = () => { setFile(null); setReplace(false); plan.reset(); onClose(); };

    const load = async (f: File) => {
        try {
            const table = await readTable(f);
            if (table.rows.length > 50_000) throw new Error("The file has more than 50,000 rows. Split it into smaller files.");
            setMap(guessColumns(table.headers, Object.fromEntries(KEYS.map(k => [k, [...FIELDS[k].names]])) as Record<Key, string[]>));
            setFile({ name: f.name, table });
        } catch (e: any) {
            toast.error(e.message);
        }
    };
    const rows = useMemo(() => file?.table.rows.map(r => ({
        row: r.row, ...Object.fromEntries(KEYS.filter(k => map[k] !== undefined).map(k => [k, r.cells[map[k]!] ?? ""])),
    })) ?? [], [file, map]);
    const ready = !!file && map.erpCode !== undefined;
    useEffect(() => { if (ready) plan.mutate({ rows, replace }); }, [rows, replace, ready]); // eslint-disable-line react-hooks/exhaustive-deps

    const p = ready ? plan.data : undefined;
    const writes = p ? p.created + p.changed + p.removed : 0;

    return (
        <Dialog open={open} onOpenChange={o => { if (!o) close(); }}>
            <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-4xl">
                <DialogHeader>
                    <DialogTitle>Import products</DialogTitle>
                    <DialogDescription>{file ? `${file.name}, ${file.table.rows.length} rows` : "Nothing is changed until you have seen what the file would do."}</DialogDescription>
                </DialogHeader>

                {!file ? (
                    <>
                        <DropFile onFile={load} hint="The first sheet is read. Greek and English headings both work." />
                        <Button variant="link" className="justify-self-start px-0" onClick={() =>
                            download(xlsxBlob(["Κωδικός ERP", "Περιγραφή", "Κατηγορία", "Μονάδα", "ΦΠΑ %", "Τιμή", "Ενεργό"],
                                [["ΗΛ-001", "Προβολέας LED 50W", "Ηλεκτρολογικά", "ΤΕΜ", 24, 18.5, "ναι"]], "Προϊόντα", [18, 48, 20, 10, 8, 12, 9]), "erp-products-example.xlsx")}>
                            Download an example file
                        </Button>
                    </>
                ) : (
                    <div className="space-y-4">
                        <fieldset>
                            <legend className="text-sm font-medium">Which column is what?</legend>
                            <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                                {KEYS.map(k => (
                                    <label key={k} className="text-xs text-muted-foreground">
                                        {FIELDS[k].label}{k === "erpCode" && " (needed)"}
                                        <select value={map[k] ?? ""} onChange={e => setMap({ ...map, [k]: e.target.value === "" ? undefined : Number(e.target.value) })}
                                            className="mt-1 block h-9 w-full rounded-md border bg-background px-2 text-sm text-foreground">
                                            <option value="">Not in the file</option>
                                            {file.table.headers.map((h, i) => <option key={i} value={i}>{h || `Column ${i + 1}`}</option>)}
                                        </select>
                                    </label>
                                ))}
                            </div>
                        </fieldset>
                        <fieldset className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
                            <legend className="mb-1 text-sm font-medium">Products that are not in the file</legend>
                            <label className="flex items-center gap-2"><input type="radio" name="mode" checked={!replace} onChange={() => setReplace(false)} /> Keep them</label>
                            <label className="flex items-center gap-2"><input type="radio" name="mode" checked={replace} onChange={() => setReplace(true)} /> Delete them, the file is the whole list</label>
                        </fieldset>

                        {!ready ? <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Choose the column with the product code.</p>
                            : plan.error ? <p className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{plan.error.message}</p>
                            : !p ? <p className="text-sm text-muted-foreground">Checking…</p> : (
                                <>
                                    <p className="text-sm" data-testid="plan">
                                        <strong>{p.created}</strong> new, <strong>{p.changed}</strong> changed, <strong>{p.same}</strong> already the same
                                        {p.problemCount > 0 && <>, <strong className="text-amber-800">{p.problemCount}</strong> {p.problemCount === 1 ? "row" : "rows"} with a problem</>}
                                    </p>
                                    {p.removed > 0 && (
                                        <p className="rounded-lg bg-red-50 p-3 text-sm text-red-800">
                                            {p.removed} {p.removed === 1 ? "product" : "products"} will be deleted: {p.removedCodes.join(", ")}{p.removed > p.removedCodes.length && " …"}
                                        </p>
                                    )}
                                    {p.problemCount > 0 && (
                                        <details className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
                                            <summary>Rows with a problem are left out. Show them</summary>
                                            <ul className="mt-2 max-h-32 overflow-auto">{p.problems.map((x, i) => <li key={i}>Row {x.row}: {x.reason}</li>)}</ul>
                                        </details>
                                    )}
                                    <div className="max-h-64 overflow-auto rounded-lg border">
                                        <table className="w-full text-xs">
                                            <thead className="sticky top-0 bg-muted text-left"><tr><th className="px-2 py-1.5" />{KEYS.filter(k => map[k] !== undefined).map(k => <th key={k} className="px-2 py-1.5 font-medium">{FIELDS[k].label}</th>)}</tr></thead>
                                            <tbody>
                                                {p.sample.map(s => (
                                                    <tr key={s.row} className="border-t">
                                                        <td className={`px-2 py-1 font-medium ${s.status === "new" ? "text-emerald-700" : s.status === "changed" ? "text-blue-700" : "text-muted-foreground"}`}>{s.status}</td>
                                                        {KEYS.filter(k => map[k] !== undefined).map(k => {
                                                            const v = s.product[k];
                                                            return <td key={k} className={`px-2 py-1 ${(s.changes as string[]).includes(k) ? "bg-blue-50 font-medium" : ""}`}>
                                                                {k === "active" ? (v === undefined ? "" : v ? "yes" : "no") : k === "price" && v ? Number(v).toLocaleString("el-GR", { minimumFractionDigits: 2, maximumFractionDigits: 6 }) : v ?? ""}
                                                            </td>;
                                                        })}
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                </>
                            )}

                        <div className="flex justify-end gap-2">
                            <Button variant="ghost" onClick={() => { setFile(null); plan.reset(); }}>Another file</Button>
                            <Button variant={p?.removed ? "destructive" : "default"} disabled={!writes || plan.isPending || write.isPending} onClick={() => write.mutate({ rows, replace })}>
                                {write.isPending ? "Saving…" : p && !writes ? "Nothing to change" : p?.removed ? `Import and delete ${p.removed}` : `Import ${writes} products`}
                            </Button>
                        </div>
                    </div>
                )}
            </DialogContent>
        </Dialog>
    );
}
