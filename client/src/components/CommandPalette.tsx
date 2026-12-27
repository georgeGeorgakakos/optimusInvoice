import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import {
  CommandDialog,
  CommandInput,
  CommandList,
  CommandEmpty,
  CommandGroup,
  CommandItem,
} from "@/components/ui/command";
import { trpc } from "@/lib/trpc";
import { searchProblem, useInvoiceSearch, Why } from "@/lib/useInvoiceSearch";
import {
  LayoutDashboard,
  Upload,
  FileText,
  Archive,
  ShieldCheck,
  Layers,
  Brain,
  Database,
  Settings,
  Building2,
  Moon,
  Sun,
  FileSearch,
  Columns3,
  MapPin,
} from "lucide-react";
import { useTheme } from "@/contexts/ThemeContext";

/**
 * Global command palette. Mount once near the app root (inside the
 * authenticated shell). Opens on ⌘K / Ctrl-K, or via the `open`/`onOpenChange`
 * props if you want to trigger it from a button.
 */
export function CommandPalette({
  open,
  onOpenChange,
}: {
  open?: boolean;
  onOpenChange?: (o: boolean) => void;
}) {
  const [internalOpen, setInternalOpen] = useState(false);
  const isControlled = open !== undefined;
  const isOpen = isControlled ? open : internalOpen;
  const setOpen = isControlled ? onOpenChange ?? (() => {}) : setInternalOpen;

  const [, setLocation] = useLocation();
  const [search, setSearch] = useState("");

  // Theme toggle (ThemeProvider is always mounted at the app root).
  const { theme, setTheme } = useTheme();

  const typed = search.trim();
  const found = useInvoiceSearch(search, isOpen);
  // Without a search: the newest invoices.
  const { data: invoices } = trpc.invoices.list.useQuery(undefined, { enabled: isOpen && !typed });
  const problem = found.error ? found.error.message : searchProblem(found.data);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if ((e.key === "k" || e.key === "K") && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen(!isOpen);
      }
    };
    document.addEventListener("keydown", down);
    return () => document.removeEventListener("keydown", down);
  }, [isOpen, setOpen]);

  const go = (path: string) => {
    setOpen(false);
    setLocation(path);
  };

  const nav = [
    { icon: LayoutDashboard, label: "Dashboard", path: "/dashboard" },
    { icon: Upload, label: "Upload invoice", path: "/invoices/upload" },
    { icon: FileText, label: "Invoices", path: "/invoices" },
    { icon: Archive, label: "Extractions", path: "/extractions" },
    { icon: ShieldCheck, label: "Approvals", path: "/approvals" },
    { icon: Database, label: "Analytics", path: "/analytics" },
    { icon: Database, label: "Ledger", path: "/ledger" },
    { icon: Database, label: "Payments", path: "/payments" },
    { icon: Database, label: "Carbon estimate", path: "/carbon" },
    { icon: MapPin, label: "Locations", path: "/locations" },
    { icon: Layers, label: "ERP products", path: "/erp-model" },
    { icon: Columns3, label: "Template Studio", path: "/templates" },
    { icon: Brain, label: "Learned rules", path: "/rules" },
    { icon: Database, label: "Knowledge base", path: "/knowledge-base" },
    { icon: Database, label: "Ask your invoices", path: "/ask" },
    { icon: Database, label: "Accuracy", path: "/accuracy" },
    { icon: Database, label: "About the research", path: "/about" },
    { icon: Database, label: "Test bench", path: "/test-bench" },
    { icon: Settings, label: "Configuration", path: "/configuration" },
    { icon: Building2, label: "Corporate details", path: "/settings/client-profile" },
  ];

  return (
    <CommandDialog open={isOpen} onOpenChange={setOpen}>
      <CommandInput
        placeholder="Product, number, supplier, amount, date, or a page…"
        value={search}
        onValueChange={setSearch}
      />
      <CommandList>
        <CommandEmpty>{found.busy ? "Searching…" : "No results found."}</CommandEmpty>

        {/* The server has already searched. cmdk filters by "value", so what is typed is part of it. */}
        {!typed && !!invoices?.length && (
          <CommandGroup heading="Newest invoices">
            {(invoices as any[]).slice(0, 5).map(inv => (
              <CommandItem key={inv.id} value={`invoice ${inv.id}`} onSelect={() => go(`/invoices/${inv.id}`)}>
                <FileSearch className="mr-2 h-4 w-4 text-muted-foreground" />
                <span className="flex-1 truncate">{inv.pdfFileKey?.split("/").pop()?.replace(/^\d{13}-/, "") ?? `Invoice #${inv.id}`}</span>
                {inv.supplierName && <span className="ml-2 max-w-[180px] truncate text-xs text-muted-foreground">{inv.supplierName}</span>}
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {typed && !!found.data?.results.length && (
          <CommandGroup heading="Invoices">
            {found.data.results.slice(0, 8).map(r => (
              <CommandItem key={r.shared ?? r.id} value={`${typed} ${r.shared ?? r.id}`} onSelect={() => go(r.shared ? `/locations?open=${encodeURIComponent(r.shared)}` : `/invoices/${r.id}`)}>
                <FileSearch className="mr-2 h-4 w-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{r.supplier ?? r.file ?? "Invoice"}{r.number ? ` · ${r.number}` : ""}</span>
                  <Why found={r} />
                </span>
                {r.shared && <span className="ml-2 shrink-0 rounded-full border px-2 py-0.5 text-xs">{r.location}</span>}
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {typed && problem && <p role="status" className="px-4 py-2 text-xs text-amber-900">{problem}</p>}

        <CommandGroup heading="Navigate">
          {nav.map(item => (
            <CommandItem
              key={item.path}
              value={`go ${item.label}`}
              onSelect={() => go(item.path)}
            >
              <item.icon className="mr-2 h-4 w-4 text-muted-foreground" />
              {item.label}
            </CommandItem>
          ))}
        </CommandGroup>

        <CommandGroup heading="Actions">
          <CommandItem
            value="toggle theme dark light mode"
            onSelect={() => {
              setTheme(theme === "dark" ? "light" : "dark");
              setOpen(false);
            }}
          >
            {theme === "dark" ? (
              <Sun className="mr-2 h-4 w-4 text-muted-foreground" />
            ) : (
              <Moon className="mr-2 h-4 w-4 text-muted-foreground" />
            )}
            Toggle {theme === "dark" ? "light" : "dark"} mode
          </CommandItem>
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}
