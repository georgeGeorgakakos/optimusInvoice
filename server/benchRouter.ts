/** benchRouter.ts — the Test bench: compare the engines on checked invoices. */
import { z } from "zod";
import { protectedProcedure, router } from "./_core/trpc";
import { createRun, MOST, overview, removeRun, ROUNDS, setState, useEngine, viewInvoice, viewRun } from "./benchDb";

import { speed, tuneThreads } from "./speedDb";

const id = z.number().int().positive();
export const benchRouter = router({
    speed: protectedProcedure.input(z.object({ days: z.number().int().positive().nullable().default(30) })).query(({ input, ctx }) => speed(ctx.user.id, input.days)),
    threads: protectedProcedure.mutation(() => tuneThreads()),
    overview: protectedProcedure.query(({ ctx }) => overview(ctx.user.id)),
    run: protectedProcedure.input(z.object({ id })).query(({ input, ctx }) => viewRun(input.id, ctx.user.id)),
    invoice: protectedProcedure.input(z.object({ id, invoiceId: id })).query(({ input, ctx }) => viewInvoice(input.id, input.invoiceId, ctx.user.id)),
    create: protectedProcedure
        .input(z.object({ engines: z.array(z.string().max(40)).min(1).max(20), invoiceIds: z.array(id).max(MOST).optional(), rounds: z.number().int().min(1).max(ROUNDS).default(1), startsAt: z.coerce.date().optional() }))
        .mutation(async ({ input, ctx }) => ({ id: await createRun(input, ctx.user.id) })),
    pause: protectedProcedure.input(z.object({ id })).mutation(({ input, ctx }) => setState(input.id, ctx.user.id, "paused")),
    resume: protectedProcedure.input(z.object({ id })).mutation(({ input, ctx }) => setState(input.id, ctx.user.id, "running")),
    stop: protectedProcedure.input(z.object({ id })).mutation(({ input, ctx }) => setState(input.id, ctx.user.id, "stopped")),
    remove: protectedProcedure.input(z.object({ id })).mutation(({ input, ctx }) => removeRun(input.id, ctx.user.id)),
    useEngine: protectedProcedure.input(z.object({ engine: z.string().max(40) })).mutation(({ input, ctx }) => useEngine(input.engine, ctx.user.id)),
});
