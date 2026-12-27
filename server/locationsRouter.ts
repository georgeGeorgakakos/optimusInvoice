/** locationsRouter.ts — tRPC routes for the Locations page and duplicate checks. */
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import type { User } from "../drizzle/schema";
import { ENV } from "./_core/env";
import { protectedProcedure, router } from "./_core/trpc";
import { isDesktop } from "./desktop/addons";
import { connectNode, disconnectNode } from "./desktop/sharing";
import { shareUrl } from "./optimusdb/config";
import { findDuplicates, getLocations, getSite, listSharedInvoices, syncNow, type SharedInvoice } from "./sharedInvoices";

const summary = ({ lineItems, ...rest }: SharedInvoice) => ({ ...rest, lineCount: lineItems.length });

/** Without a login server everyone is the same user, so the clerk types a name. */
export function clerkName(user: User, typed: unknown): string | null {
    if (ENV.oAuthServerUrl) return user.name || user.email || null;
    return String(typed ?? "").trim().slice(0, 100) || null;
}

/** Stops an approval or ERP post when the invoice was already approved, unless confirmed. */
export async function assertNotDuplicate(invoiceId: number, allowDuplicate: boolean): Promise<void> {
    if (allowDuplicate || !getSite()) return;
    const { getInvoiceById } = await import("./invoiceDb");
    const invoice = await getInvoiceById(invoiceId);
    if (!invoice) throw new TRPCError({ code: "NOT_FOUND", message: "Invoice not found" });
    const found = await findDuplicates(invoice);
    if (found?.length) {
        throw new TRPCError({
            code: "CONFLICT",
            message: `This invoice was already approved at ${found.map(d => d.siteName).join(", ")}.`,
        });
    }
}

export const locationsRouter = router({
    settings: protectedProcedure.query(() => ({ site: getSite(), askClerkName: !ENV.oAuthServerUrl, desktop: isDesktop(), node: isDesktop() ? shareUrl() : null })),

    overview: protectedProcedure.query(() => getLocations()),

    invoices: protectedProcedure.query(async () => (getSite() ? (await listSharedInvoices()).map(summary) : [])),

    invoice: protectedProcedure.input(z.object({ id: z.string().min(1).max(200) })).query(async ({ input }) => {
        const doc = getSite() && (await listSharedInvoices()).find(d => d._id === input.id);
        if (!doc) throw new TRPCError({ code: "NOT_FOUND", message: "Invoice not found" });
        return doc;
    }),

    duplicates: protectedProcedure
        .input(z.object({ invoiceId: z.number().int().positive() }))
        .query(async ({ input, ctx }) => {
            const { getInvoiceById } = await import("./invoiceDb");
            const invoice = await getInvoiceById(input.invoiceId);
            if (!invoice || invoice.userId !== ctx.user.id) {
                throw new TRPCError({ code: "NOT_FOUND", message: "Invoice not found" });
            }
            const found = await findDuplicates(invoice);
            return { checked: found !== null, found: (found ?? []).map(summary) };
        }),

    /** Desktop app: the clerk types a name and an address instead of editing settings.env. */
    connect: protectedProcedure.input(z.object({ name: z.string().trim().min(2).max(60), node: z.string().trim().min(3).max(200) })).mutation(async ({ input }) => {
        if (!isDesktop()) throw new TRPCError({ code: "BAD_REQUEST", message: "Set SITE_ID and SITE_NAME in the .env file." });
        try { return await connectNode(input.name, input.node); } catch (e: any) { throw new TRPCError({ code: "BAD_REQUEST", message: e?.message ?? String(e) }); }
    }),
    disconnect: protectedProcedure.mutation(() => {
        if (!isDesktop()) throw new TRPCError({ code: "BAD_REQUEST", message: "Remove SITE_ID from the .env file." });
        disconnectNode();
        return { success: true };
    }),

    syncNow: protectedProcedure.mutation(async () => {
        await syncNow();
        return { success: true };
    }),
});
