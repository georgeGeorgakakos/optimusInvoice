/** Search box for one product of the list. */
import { Input } from "@/components/ui/input";
import { trpc } from "@/lib/trpc";
import { useEffect, useState } from "react";

export function useDebounced<T>(value: T, ms = 200): T {
    const [v, set] = useState(value);
    useEffect(() => {
        const t = setTimeout(() => set(value), ms);
        return () => clearTimeout(t);
    }, [value, ms]);
    return v;
}

export default function ProductPicker({ value = "", onPick, autoFocus, label = "Product" }: {
    value?: string; onPick: (erpCode: string) => void; autoFocus?: boolean; label?: string;
}) {
    const [text, setText] = useState(value);
    const [open, setOpen] = useState(false);
    const [at, setAt] = useState(0);
    const q = useDebounced(text.trim());
    const { data = [], isFetching } = trpc.products.search.useQuery({ query: q }, { enabled: open && q.length > 0 });
    useEffect(() => setText(value), [value]);
    useEffect(() => setAt(0), [q]);
    const pick = (code: string) => { setText(code); setOpen(false); onPick(code); };

    return (
        <div className="relative" onBlur={e => !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}>
            <Input value={text} autoFocus={autoFocus} aria-label={label} placeholder="Type a code or a name" className="h-9"
                role="combobox" aria-expanded={open}
                onChange={e => { setText(e.target.value); setOpen(true); }}
                onKeyDown={e => {
                    if (e.key === "ArrowDown") setAt(a => Math.min(a + 1, data.length - 1));
                    else if (e.key === "ArrowUp") setAt(a => Math.max(a - 1, 0));
                    else if (e.key === "Enter" && open && data[at]) pick(data[at].erpCode);
                    else if (e.key === "Escape" && open) { setOpen(false); e.stopPropagation(); }
                    else return;
                    e.preventDefault();
                }} />
            {open && q && (
                <ul role="listbox" className="absolute left-0 right-0 z-30 mt-1 max-h-64 min-w-72 overflow-auto rounded-md border bg-popover p-1 text-sm shadow-md">
                    {data.map((p, i) => (
                        <li key={p.id} role="option" aria-selected={i === at}>
                            <button type="button" onMouseDown={e => e.preventDefault()} onClick={() => pick(p.erpCode)}
                                className={`w-full rounded px-2 py-1.5 text-left ${i === at ? "bg-accent" : "hover:bg-accent"}`}>
                                <span className="font-mono font-medium">{p.erpCode}</span>
                                <span className="ml-2 text-muted-foreground">{p.description}</span>
                            </button>
                        </li>
                    ))}
                    {!data.length && <li className="px-2 py-1.5 text-muted-foreground">{isFetching ? "Searching…" : "Nothing in your product list"}</li>}
                </ul>
            )}
        </div>
    );
}
