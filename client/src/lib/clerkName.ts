import { trpc } from "@/lib/trpc";
import { useState } from "react";

const KEY = "optimus.clerkName";

export function savedClerkName(): string {
    try {
        return localStorage.getItem(KEY) ?? "";
    } catch {
        return "";
    }
}

/** The name recorded on approvals. Asked for only when there is no real login. */
export function useClerkName() {
    const { data } = trpc.locations.settings.useQuery();
    const [name, setName] = useState(savedClerkName);
    return {
        ask: !!data?.site && data.askClerkName,
        name,
        setName: (value: string) => {
            setName(value);
            try {
                localStorage.setItem(KEY, value);
            } catch {
                /* the name is still used for this approval */
            }
        },
    };
}
