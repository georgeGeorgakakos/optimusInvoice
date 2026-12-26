/** Ledger.tsx — /ledger: entries, supplier accounts, tax and categories. The parts are in components/books/. */
import Categories from "@/components/books/Categories";
import Entries from "@/components/books/Entries";
import { Page } from "@/components/books/parts";
import Suppliers from "@/components/books/Suppliers";
import Tax from "@/components/books/Tax";

const TABS = [["entries", "Entries"], ["suppliers", "Supplier accounts"], ["tax", "VAT and withheld tax"], ["categories", "myDATA categories"]] as const;
export default function Ledger() {
    return <Page title="Ledger" base="/ledger" tabs={TABS} intro="Each approved invoice writes its own entry. Every amount leads back to its invoice.">
        {(tab, search) => (tab === "suppliers" ? <Suppliers chosen={search.get("supplier")} /> : tab === "tax" ? <Tax /> : tab === "categories" ? <Categories /> : <Entries />)}
    </Page>;
}
