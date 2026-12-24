import { AlertTriangle } from "lucide-react";
import type { ReactNode } from "react";

export default function Notice({ title, text, children }: { title: string; text: string; children?: ReactNode }) {
    return (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl bg-amber-50 p-5 text-amber-950">
            <div>
                <p className="flex items-center gap-2 font-semibold"><AlertTriangle className="h-4 w-4" /> {title}</p>
                <p className="mt-1 text-sm">{text}</p>
            </div>
            {children}
        </div>
    );
}
