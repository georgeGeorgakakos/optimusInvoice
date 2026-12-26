/** Analytics.tsx — /analytics: nine views of the approved invoices of all locations (shared/analytics.ts). */
import { Page, Waiting } from "@/components/books/parts";
import { lazy, Suspense, type ComponentType } from "react";

const VIEWS: Record<string, ComponentType> = {
    overview: lazy(() => import("@/components/analytics/Overview")), changes: lazy(() => import("@/components/analytics/Changes")), suppliers: lazy(() => import("@/components/analytics/Suppliers")), prices: lazy(() => import("@/components/analytics/Prices")), index: lazy(() => import("@/components/analytics/Inflation")),
    together: lazy(() => import("@/components/analytics/BuyTogether")), forecast: lazy(() => import("@/components/analytics/Forecast")), unusual: lazy(() => import("@/components/analytics/Unusual")), work: lazy(() => import("@/components/analytics/Work")),
};
const TABS = [["overview", "All locations"], ["changes", "Changes"], ["suppliers", "Suppliers"], ["prices", "Price by location"], ["index", "Own inflation"], ["together", "Buy together"], ["forecast", "Forecast"], ["unusual", "Unusual"], ["work", "Work"]] as const;
export default function Analytics() {
    return <Page title="Analytics" intro="Calculated here, from the approved invoices of this location and of those that share with it. Amounts are in euro without VAT." base="/analytics" tabs={TABS}>{tab => { const View = VIEWS[tab] ?? VIEWS.overview; return <Suspense fallback={<Waiting of={{ isLoading: true, error: null }} />}><View /></Suspense>; }}</Page>;
}
