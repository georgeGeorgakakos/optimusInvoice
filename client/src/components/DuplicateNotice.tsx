/**
 * DuplicateNotice — warns that the same invoice was already approved, here or at
 * another location. useDuplicates() gives the same information to a form.
 */
import { trpc } from "@/lib/trpc";
import { AlertTriangle } from "lucide-react";

export function useDuplicates(invoiceId: number | null) {
    return trpc.locations.duplicates.useQuery({ invoiceId: invoiceId ?? 0 }, { enabled: !!invoiceId });
}

const when = (d: string) => new Date(d).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });

export default function DuplicateNotice({ invoiceId }: { invoiceId: number | null }) {
    const { data, error } = useDuplicates(invoiceId);
    if (error) {
        return (
            <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                Other locations could not be checked for this invoice. {error.message}
            </p>
        );
    }
    if (data && !data.checked) {
        return (
            <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                Not checked for duplicates: the supplier's ΑΦΜ, the invoice number or the date was not read.
            </p>
        );
    }
    if (!data?.found.length) return null;
    return (
        <div role="alert" className="flex gap-2.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2.5 text-xs text-amber-900">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
                <p className="font-semibold">This invoice was already approved</p>
                {data.found.map(d => (
                    <p key={d._id} className="mt-0.5">
                        {d.siteName}
                        {d.approvedBy && `, by ${d.approvedBy}`}, {when(d.approvedAt)}
                        {d.totalAmount && `, total ${d.totalAmount} ${d.currency}`}
                    </p>
                ))}
            </div>
        </div>
    );
}
