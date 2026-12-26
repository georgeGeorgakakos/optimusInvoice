/** Payments.tsx — /payments: what to pay and when, and invoices that did not arrive. */
import Missing from "@/components/books/Missing";
import { Page } from "@/components/books/parts";
import ToPay from "@/components/books/ToPay";

const TABS = [["due", "What to pay, and when"], ["missing", "Invoices that didn't arrive"]] as const;
export default function Payments() {
    return <Page title="Payments" base="/payments" tabs={TABS} intro="Due dates are read from your invoices. You see what each week costs, and which invoice never came.">{tab => (tab === "missing" ? <Missing /> : <ToPay />)}</Page>;
}
