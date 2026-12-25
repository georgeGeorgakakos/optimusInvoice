/** accuracyRouter.ts — how reliable an invoice's values are, checking them, and the Accuracy page. */
import { z } from "zod";
import { protectedProcedure, router } from "./_core/trpc";
import { accuracyOverview, drawInvoice, pagesOf, reliabilityOf, saveCheck } from "./accuracyDb";

const invoiceId = z.number().int().positive();
export const accuracyRouter = router({
    invoice: protectedProcedure.input(z.object({ invoiceId })).query(({ input, ctx }) => reliabilityOf(input.invoiceId, ctx.user.id)),
    /** The pages as pictures, and where each value stands. */
    pages: protectedProcedure.input(z.object({ invoiceId })).query(({ input, ctx }) => pagesOf(input.invoiceId, ctx.user.id)),
    check: protectedProcedure
        .input(z.object({
            invoiceId, sampled: z.boolean().default(false), missing: z.number().int().min(0).max(1000).default(0),
            values: z.array(z.object({ key: z.string().max(40), ok: z.boolean(), correct: z.string().max(256).optional(), line: z.object({ quantity: z.string().max(32), price: z.string().max(32), amount: z.string().max(32) }).optional() })).min(1).max(2000),
        }))
        .mutation(({ input, ctx }) => saveCheck(input, ctx.user.id)),
    /** An unchecked invoice, chosen by lot. */
    draw: protectedProcedure.mutation(async ({ ctx }) => ({ invoiceId: await drawInvoice(ctx.user.id) })),
    overview: protectedProcedure.query(({ ctx }) => accuracyOverview(ctx.user.id)),
});
