/**
 * ErpDataModel.tsx — /erp-model
 * The product list of our ERP, the invoice lines that still wait for a product,
 * and how matching decides. The parts are in components/products/.
 */
import DashboardLayout from "@/components/DashboardLayout";
import ComparePrices from "@/components/products/ComparePrices";
import HowWell from "@/components/products/HowWell";
import MatchSettings from "@/components/products/MatchSettings";
import ProductsTable from "@/components/products/ProductsTable";
import WaitingLines from "@/components/products/WaitingLines";
import { trpc } from "@/lib/trpc";
import { useLocation, useSearch } from "wouter";

const TABS = [["products", "Products"], ["waiting", "Waiting lines"], ["prices", "Compare prices"], ["measure", "How well it works"], ["settings", "Matching settings"]] as const;

export default function ErpDataModel() {
    const [, go] = useLocation();
    const tab = new URLSearchParams(useSearch()).get("tab") ?? "products";
    const { data: s } = trpc.erpModel.stats.useQuery();
    const { data: waiting } = trpc.erpModel.waiting.useQuery();
    const facts = [
        ["Products", s ? s.products.toLocaleString("el-GR") : "–", s && s.products !== s.active ? `${s.products - s.active} switched off` : "in your list"],
        ["Supplier codes known", s ? s.supplierCodes.toLocaleString("el-GR") : "–", "in the Knowledge Base"],
        ["Matched automatically", s?.automatic == null ? "–" : `${s.automatic}%`, s?.lines ? `of ${s.lines} lines, last 30 days` : "no lines in the last 30 days"],
        ["Waiting for a product", waiting ? String(waiting.total) : "–", "lines on invoices under review"],
    ];

    return (
        <DashboardLayout>
            <div className="space-y-5">
                <header>
                    <h1 className="text-2xl font-bold tracking-tight">ERP Products</h1>
                    <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
                        Your own product codes. Invoice lines are matched to this list, so nothing can be matched to a product that is not in it.
                    </p>
                </header>

                <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                    {facts.map(([label, value, note]) => (
                        <div key={label} className="rounded-xl border bg-card px-4 py-3">
                            <dt className="text-xs text-muted-foreground">{label}</dt>
                            <dd className="mt-0.5 text-2xl font-semibold tabular-nums">{value}</dd>
                            <dd className="text-xs text-muted-foreground">{note}</dd>
                        </div>
                    ))}
                </dl>

                <nav className="flex gap-1 overflow-x-auto border-b" aria-label="ERP Products">
                    {TABS.map(([key, label]) => (
                        <button key={key} type="button" aria-current={tab === key ? "page" : undefined}
                            onClick={() => go(key === "products" ? "/erp-model" : `/erp-model?tab=${key}`)}
                            className={`shrink-0 border-b-2 px-4 py-2 text-sm font-medium ${tab === key ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}>
                            {label}
                            {key === "waiting" && !!waiting?.total && (
                                <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-900">{waiting.total}</span>
                            )}
                        </button>
                    ))}
                </nav>

                {tab === "waiting" ? <WaitingLines /> : tab === "prices" ? <ComparePrices /> : tab === "measure" ? <HowWell /> : tab === "settings" ? <MatchSettings /> : <ProductsTable />}
            </div>
        </DashboardLayout>
    );
}
