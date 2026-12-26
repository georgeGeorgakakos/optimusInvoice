/** When a match is accepted without asking, and when a rule is learned. Same values as Configuration. */
import { Switch } from "@/components/ui/switch";
import { trpc } from "@/lib/trpc";
import { useEffect, useState } from "react";
import { toast } from "sonner";

const METHODS = [
    ["exact", "Known and identical codes", "Codes chosen before for this supplier, and our own code printed on the invoice"],
    ["pattern", "Learned rules", "For example: put 317- in front of this supplier's codes"],
    ["fuzzy", "Similar codes", "One code contains the other, or one character differs"],
    ["tfidf", "Similar descriptions", "The words are alike. Different sizes, like 50W and 100W, count against it"],
] as const;

export default function MatchSettings() {
    const u = trpc.useUtils();
    const { data } = trpc.erpModel.settings.useQuery();
    const { data: config } = trpc.configuration.get.useQuery();
    const save = trpc.configuration.save.useMutation({
        onSuccess: () => { toast.success("Saved"); u.configuration.invalidate(); u.erpModel.invalidate(); }, onError: e => { toast.error(e.message); },
    });
    const [limit, setLimit] = useState(90);
    useEffect(() => { if (data) setLimit(data.autoAccept); }, [data]);
    if (!data || config === undefined) return <p className="py-10 text-center text-sm text-muted-foreground">Loading…</p>;

    const put = (change: Record<string, unknown>) => {
        let old = {};
        try { old = JSON.parse(config?.settingsJson || "{}"); } catch { /* start again */ }
        save.mutate({ settingsJson: JSON.stringify({ ...old, ...change }) });
    };
    return (
        <div className="grid max-w-5xl gap-4 lg:grid-cols-2">
            <section className="space-y-4 rounded-xl border bg-card p-5">
                <div>
                    <label htmlFor="limit" className="flex justify-between font-medium"><span>Accept without asking from</span><span className="tabular-nums">{limit}%</span></label>
                    <input id="limit" type="range" min={50} max={100} step={5} value={limit} className="mt-2 w-full accent-primary"
                        onChange={e => setLimit(Number(e.target.value))}
                        onPointerUp={() => limit !== data.autoAccept && put({ autoAcceptThreshold: limit })}
                        onKeyUp={() => limit !== data.autoAccept && put({ autoAcceptThreshold: limit })} />
                    <p className="text-sm text-muted-foreground">
                        {limit > 85 ? "Products that only look similar are always shown to you first." : "Careful: at this level the app also accepts products that only look similar."}
                    </p>
                </div>
                {METHODS.map(([key, name, text]) => (
                    <label key={key} className="flex items-start gap-3">
                        <Switch checked={data.methods.includes(key)} className="mt-0.5"
                            onCheckedChange={on => put({ matchingMethods: on ? [...data.methods, key] : data.methods.filter(m => m !== key) })} />
                        <span><span className="block text-sm font-medium">{name}</span><span className="text-sm text-muted-foreground">{text}</span></span>
                    </label>
                ))}
                <label className="flex items-start gap-3">
                    <Switch checked={data.meaning} className="mt-0.5" onCheckedChange={on => put({ matchByMeaning: on })} />
                    <span><span className="block text-sm font-medium">Same meaning, and other locations</span><span className="text-sm text-muted-foreground">“Copy paper A4” finds “Χαρτί Α4”. These are always suggestions: a person decides, whatever limit is set above</span></span>
                </label>
            </section>
            <section className="space-y-4 self-start rounded-xl border bg-card p-5">
                <label className="flex items-start gap-3">
                    <Switch checked={data.learn} onCheckedChange={on => put({ autoLearn: on })} className="mt-0.5" />
                    <span><span className="block text-sm font-medium">Remember my choices</span><span className="text-sm text-muted-foreground">The next invoice of the supplier uses them. Rules are learned from them.</span></span>
                </label>
                <label className="block text-sm font-medium">
                    Learn a rule after
                    <select value={data.learnAfter} disabled={!data.learn} onChange={e => put({ learnAfterN: Number(e.target.value) })} className="ml-2 h-9 rounded-md border bg-background px-2 font-normal">
                        {[2, 3, 4, 5, 8].map(n => <option key={n} value={n}>{n} different products</option>)}
                    </select>
                </label>
                <p className="text-sm text-muted-foreground">With fewer examples the app learns sooner, but a chance similarity can become a rule.</p>
            </section>
        </div>
    );
}
