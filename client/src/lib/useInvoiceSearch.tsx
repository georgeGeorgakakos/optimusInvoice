import { keepPreviousData } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { FIELDS } from "@shared/search";
import { trpc } from "@/lib/trpc";

/** One search for the Invoices page and for Ctrl+K. It waits until the person stops typing. */
export function useInvoiceSearch(text: string, enabled = true) {
  const [q, setQ] = useState(text.trim());
  useEffect(() => { const t = setTimeout(() => setQ(text.trim()), 250); return () => clearTimeout(t); }, [text]);
  const on = enabled && !!q && !!text.trim();
  const query = trpc.search.find.useQuery({ q: q.slice(0, 200) || "-" }, { enabled: on, placeholderData: keepPreviousData, retry: false });
  return { data: on ? query.data : undefined, error: on ? query.error : null, busy: !!text.trim() && enabled && (q !== text.trim() || query.isFetching) };
}
export type InvoiceSearch = NonNullable<ReturnType<typeof useInvoiceSearch>["data"]>;
export type FoundInvoice = InvoiceSearch["results"][number];

/** Why an invoice was found. */
export function Why({ found }: { found: Pick<FoundInvoice, "kind" | "similarity" | "why"> }) {
  return (
    <span className="block truncate text-xs text-muted-foreground" data-testid="why">
      {found.kind === "meaning" && <span className="mr-1.5 rounded bg-violet-100 px-1.5 py-0.5 font-medium text-violet-900">Similar {Math.round((found.similarity ?? 0) * 100)}%</span>}
      {found.why.slice(0, 3).map((r, i) => <span key={i}>{i > 0 && " · "}{FIELDS[r.field]}{r.line ? (r.field === "line" ? ` ${r.line}` : ` in line ${r.line}`) : ""}: <span className="text-foreground">{r.field === "date" ? r.text.split("-").reverse().join("/") : r.text}</span></span>)}
    </span>
  );
}

/** What the search could not do. Nothing when everything works. */
export function searchProblem(d: InvoiceSearch | undefined): string | null {
  if (!d) return null;
  if (d.note) return d.note;
  if (!d.meaning.used) return null;
  if (d.meaning.state === "loading") return "Search by meaning is being prepared. Only the exact words are searched now.";
  if (d.meaning.state === "failed") return `Search by meaning is not available: ${d.meaning.message ?? "the reading service did not answer"}`;
  if (d.meaning.state === "ready" && d.meaning.waiting) return `${d.meaning.waiting} new descriptions are not ready for the search by meaning yet.`;
  return null;
}
