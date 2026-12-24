/** RuleLearning.tsx — /rules. Patterns between a supplier's codes and ours. */
import DashboardLayout from "@/components/DashboardLayout";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useDebounced } from "@/components/products/ProductPicker";
import type { RouterOutputs } from "@/lib/routerTypes";
import { trpc } from "@/lib/trpc";
import { ArrowRight, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

type Rule = RouterOutputs["rules"]["list"][number];
type Type = Rule["ruleType"];
const TYPES: [Type, string, string[]][] = [
    ["prefix_addition", "Put text in front", ["Text to put in front"]],
    ["suffix_addition", "Put text at the end", ["Text to put at the end"]],
    ["prefix_removal", "Remove text from the front", ["Text to remove"]],
    ["suffix_removal", "Remove text from the end", ["Text to remove"]],
    ["regex_pattern", "Replace the front", ["Old front", "New front"]],
    ["character_replacement", "Replace text anywhere", ["Old text", "New text"]],
    ["separator_removal", "Remove spaces, dashes and dots", []],
];
const say = (r: { ruleType: Type; pattern: string }) => {
    const [a, b = ""] = r.pattern.split(" => "), name = TYPES.find(t => t[0] === r.ruleType)![1];
    return r.ruleType === "separator_removal" ? name
        : r.pattern.includes(" => ") ? <>{name}: <code>{a}</code> <ArrowRight className="inline h-3.5 w-3.5" /> <code>{b || "nothing"}</code></>
        : <>{name}: <code>{a}</code></>;
};

export default function RuleLearning() {
    const u = trpc.useUtils();
    const { data: rules, error } = trpc.rules.list.useQuery();
    const { data: settings } = trpc.erpModel.settings.useQuery();
    const [adding, setAdding] = useState(false);
    const [asking, setAsking] = useState<number | null>(null);
    const status = trpc.rules.setStatus.useMutation({
        onSuccess: () => { setAsking(null); u.rules.invalidate(); u.knowledgeBase.stats.invalidate(); u.erpModel.waiting.invalidate(); }, onError: e => { toast.error(e.message); },
    });

    return (
        <DashboardLayout>
            <div className="max-w-5xl space-y-5">
                <header className="flex flex-wrap items-end justify-between gap-4">
                    <div>
                        <h1 className="text-2xl font-bold tracking-tight">Learned Rules</h1>
                        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
                            When {settings?.learnAfter ?? 3} of your choices for one supplier follow the same pattern, it becomes a rule. A rule is used only when its result is a product in your list.
                        </p>
                    </div>
                    <Button size="sm" onClick={() => setAdding(true)}><Plus className="h-4 w-4" /> Add a rule</Button>
                </header>

                {!rules ? <p className="py-10 text-center text-sm text-muted-foreground">{error?.message ?? "Loading…"}</p> : !rules.length ? (
                    <div className="rounded-xl border border-dashed px-6 py-14 text-center">
                        <p className="font-semibold">No rules yet</p>
                        <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">Choose products for the lines of a few invoices. Rules appear here by themselves, or you can add one now if you already know the pattern.</p>
                    </div>
                ) : (
                    <ul className="space-y-3">
                        {rules.map(r => {
                            let examples: { from: string; to: string }[] = [];
                            try { examples = JSON.parse(r.examples || "[]"); } catch { /* none */ }
                            const on = r.status !== "off", wrong = r.usageCount - r.successCount;
                            return (
                                <li key={r.id} className={`rounded-xl border bg-card p-4 ${on ? "" : "opacity-60"}`}>
                                    <div className="flex flex-wrap items-start justify-between gap-3">
                                        <div>
                                            <p className="font-medium [&_code]:rounded [&_code]:bg-muted [&_code]:px-1.5 [&_code]:py-0.5">{say(r)}</p>
                                            <p className="mt-1 text-sm text-muted-foreground">
                                                {r.supplierName || "Unknown supplier"}: {r.source === "manual" ? "added by hand" : `learned from ${examples.length} choices`}, {r.confidence}% certain.{" "}
                                                {r.usageCount ? `Used on ${r.usageCount} ${r.usageCount === 1 ? "line" : "lines"}${wrong ? `, corrected ${wrong === 1 ? "once" : `${wrong} times`}` : ""}.` : "Not used yet."}
                                            </p>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            {asking === r.id ? (
                                                <>
                                                    <span className="text-sm">Delete? It will not be learned again.</span>
                                                    <Button size="sm" variant="destructive" onClick={() => status.mutate({ id: r.id, status: "deleted" })}>Delete</Button>
                                                    <Button size="sm" variant="ghost" onClick={() => setAsking(null)}>Keep</Button>
                                                </>
                                            ) : (
                                                <>
                                                    <Switch aria-label="Rule is on" checked={on} onCheckedChange={v => status.mutate({ id: r.id, status: v ? "active" : "off" })} />
                                                    <Button size="icon" variant="ghost" aria-label="Delete rule" onClick={() => setAsking(r.id)}><Trash2 className="h-4 w-4" /></Button>
                                                </>
                                            )}
                                        </div>
                                    </div>
                                    {examples.length > 0 && (
                                        <p className="mt-3 flex flex-wrap gap-x-5 gap-y-1 font-mono text-xs text-muted-foreground">
                                            {examples.slice(-5).map((e, i) => <span key={i}>{e.from} <ArrowRight className="inline h-3 w-3" /> <span className="text-foreground">{e.to}</span></span>)}
                                        </p>
                                    )}
                                </li>
                            );
                        })}
                    </ul>
                )}
                {adding && <AddRule onClose={() => setAdding(false)} />}
            </div>
        </DashboardLayout>
    );
}

function AddRule({ onClose }: { onClose: () => void }) {
    const u = trpc.useUtils();
    const { data: suppliers = [] } = trpc.knowledgeBase.suppliers.useQuery();
    const [supplier, setSupplier] = useState("");
    const [type, setType] = useState<Type>("prefix_addition");
    const [text, setText] = useState(["", ""]);
    const [code, setCode] = useState("");
    const names = TYPES.find(t => t[0] === type)![2];
    const pattern = !names.length ? "- . / space" : names.length === 2 ? `${text[0].trim()} => ${text[1].trim()}` : text[0].trim();
    const filled = !names.length || !!text[0].trim();
    const probe = useDebounced(code.trim());
    const test = trpc.rules.tryOut.useQuery({ ruleType: type, pattern, code: probe }, { enabled: filled && !!probe });
    const add = trpc.rules.add.useMutation({
        onSuccess: () => { toast.success("Rule added"); u.rules.invalidate(); u.erpModel.waiting.invalidate(); onClose(); }, onError: e => { toast.error(e.message); },
    });
    const field = "mt-1 block h-9 w-full rounded-md border bg-background px-2 text-sm font-normal";
    return (
        <Dialog open onOpenChange={o => { if (!o) onClose(); }}>
            <DialogContent>
                <DialogHeader><DialogTitle>Add a rule</DialogTitle><DialogDescription>How this supplier's codes become your codes.</DialogDescription></DialogHeader>
                <div className="space-y-3">
                    <label className="block text-sm font-medium">Supplier
                        <select value={supplier} onChange={e => setSupplier(e.target.value)} className={field}>
                            <option value="">Choose</option>
                            {suppliers.map((s: any) => <option key={s.id} value={s.id}>{s.name}</option>)}
                        </select>
                        {!suppliers.length && <span className="font-normal text-muted-foreground">Suppliers appear after their first invoice.</span>}
                    </label>
                    <label className="block text-sm font-medium">What to do
                        <select value={type} onChange={e => setType(e.target.value as Type)} className={field}>{TYPES.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
                    </label>
                    <div className="grid grid-cols-2 gap-3">
                        {names.map((n, i) => <label key={n} className="block text-sm font-medium">{n}<Input value={text[i]} onChange={e => setText(i ? [text[0], e.target.value] : [e.target.value, text[1]])} className="mt-1 h-9 font-mono" /></label>)}
                    </div>
                    <label className="block text-sm font-medium">Try it with a code from an invoice<Input value={code} onChange={e => setCode(e.target.value)} className="mt-1 h-9 font-mono" /></label>
                    {probe && test.data && (
                        <p className={`rounded-lg p-3 text-sm ${test.data.product ? "bg-emerald-50 text-emerald-900" : "bg-amber-50 text-amber-900"}`}>
                            {!test.data.result ? "The rule does not change this code."
                                : test.data.product ? <>Gives <code>{test.data.product.erpCode}</code>, {test.data.product.description}</>
                                : <>Gives <code>{test.data.result}</code>, which is not in your product list</>}
                        </p>
                    )}
                    <div className="flex justify-end gap-2">
                        <Button variant="ghost" onClick={onClose}>Cancel</Button>
                        <Button disabled={!supplier || !filled || add.isPending} onClick={() => add.mutate({ supplierId: Number(supplier), ruleType: type, pattern })}>Add rule</Button>
                    </div>
                </div>
            </DialogContent>
        </Dialog>
    );
}
