/** What speaks for and against a suggested product: sizes and the usual price. */
import type { RouterOutputs } from "@/lib/routerTypes";

type S = Pick<RouterOutputs["products"]["match"]["matches"][number], "fits" | "differs" | "price">;
export default function Evidence({ of: s }: { of: S }) {
    const good = [...(s.fits ?? []).map(f => `${f} fits`), ...(s.price === "usual" ? ["Usual price"] : [])], bad = [...(s.differs ?? []).map(d => `${d.has} is not ${d.asked}`), ...(s.price === "higher" ? ["Costs more than usual"] : s.price === "lower" ? ["Costs less than usual"] : [])];
    if (!good.length && !bad.length) return null;
    return <span className="mt-1 flex flex-wrap gap-1">{bad.map(t => <span key={t} className="rounded-full bg-orange-100 px-2 py-0.5 text-xs font-medium text-orange-900">{t}</span>)}{good.map(t => <span key={t} className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-900">{t}</span>)}</span>;
}
