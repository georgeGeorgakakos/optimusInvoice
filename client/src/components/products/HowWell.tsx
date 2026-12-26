/** Measures the matching on the clerk's own choices: each one is hidden, and the app has to find it again. */
import { CARD, Empty, NoMeaning, Note, NUM, TD, TH } from "@/components/books/parts";
import { Button } from "@/components/ui/button";
import { csvBlob, download } from "@/lib/tableFile";
import { trpc } from "@/lib/trpc";
import { Loader2 } from "lucide-react";

const WAYS = [["words", "Words, codes and learned rules"], ["meaning", "Also by meaning"], ["locations", "Also with the other locations"]] as const;
export default function HowWell() {
    const run = trpc.erpModel.measure.useMutation(), d = run.data, pct = (n: number) => (d?.tested ? `${((100 * n) / d.tested).toLocaleString("el-GR", { maximumFractionDigits: 1 })}%` : "–");
    return (
        <div className="max-w-4xl space-y-5 text-sm" data-testid="measure">
            <section className={`${CARD} space-y-3`}>
                <h2 className="text-base font-semibold">How often is the right product found?</h2>
                <p className="text-slate-600">The app takes the choices that you made, up to the newest 200. It hides one, looks for its product again, and compares the answer with yours. So it measures how well new items will be matched, not the ones it already knows.</p>
                <Button disabled={run.isPending} onClick={() => run.mutate()}>{run.isPending && <Loader2 className="h-4 w-4 animate-spin" />} {run.isPending ? "Measuring" : d ? "Measure again" : "Measure"}</Button>
                {run.error && <Note>{run.error.message}</Note>}
            </section>
            {d && !d.ready && <NoMeaning what="So it can't be measured now." />}
            {d?.ready && !d.tested && <Empty title="There is nothing to measure yet">Match some lines first. Each choice with a description counts.</Empty>}
            {d?.ready && d.tested > 0 && <>
                {d.tested < 30 && <Note>{d.tested} {d.tested === 1 ? "choice is" : "choices are"} too few for a reliable result. From about 100 the percentages mean something.</Note>}
                <section className="rounded-xl border bg-white"><div className="overflow-x-auto"><table className="w-full min-w-[32rem]"><thead className="border-b"><tr><th scope="col" className={TH}>Way of matching</th><th scope="col" className={`${TH} ${NUM}`}>Right in first place</th><th scope="col" className={`${TH} ${NUM}`}>Among the first three</th></tr></thead>
                    <tbody className="divide-y">{WAYS.map(([w, t]) => <tr key={w}><th scope="row" className={`${TD} text-left font-medium`}>{t}</th><td className={`${TD} ${NUM}`}>{pct(d.result[w].first)} <span className="text-slate-600">({d.result[w].first} of {d.tested})</span></td><td className={`${TD} ${NUM}`}>{pct(d.result[w].three)} <span className="text-slate-600">({d.result[w].three})</span></td></tr>)}</tbody></table></div>
                    <div className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3"><p className="text-slate-600">{d.products} products, {d.choices} own choices, {d.elsewhere} from other locations, {d.seconds.toLocaleString("el-GR")} s</p><Button size="sm" variant="outline" onClick={() => download(csvBlob(["way", "tested", "first", "first three", "products", "own choices", "other locations"], WAYS.map(([w]) => [w, d.tested, d.result[w].first, d.result[w].three, d.products, d.choices, d.elsewhere])), "matching.csv")}>CSV</Button></div></section>
                {d.missed.length > 0 && <details className="rounded-xl border bg-white px-4 py-3"><summary className="cursor-pointer font-medium">Not found in first place</summary><ul className="mt-2 space-y-1">{d.missed.map((m, i) => <li key={i}>{m.description}: yours {m.right}, the app's {m.found ?? "nothing"}</li>)}</ul></details>}
            </>}
        </div>
    );
}
