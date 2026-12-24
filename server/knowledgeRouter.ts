/** knowledgeRouter.ts — the "Reading" tab of the Knowledge Base, and teaching from Template Studio. */
import { z } from "zod";
import { protectedProcedure, router } from "./_core/trpc";
import { changeKnowledge, forget, listKnowledge, PROMOTE_AT, remember, type Learned } from "./knowledgeDb";
import { callService, normaliseVat } from "./layoutTemplateRouter";
import { TRPCError } from "@trpc/server";

const id = z.number().int().positive();
/** Tell the other locations soon, without making the clerk wait. */
const share = () => void import("./sharedInvoices").then(m => m.syncNow());

export const knowledgeRouter = router({
    list: protectedProcedure.query(async () => ({ entries: await listKnowledge(), promoteAt: PROMOTE_AT })),

    /** The person gives the printed text and what it means; the service finds the rule in it. */
    teach: protectedProcedure
        .input(z.object({
            kind: z.enum(["date", "money", "vat"]), text: z.string().trim().min(1).max(300), value: z.string().trim().max(60),
            supplierVat: z.string().max(16).default(""), supplierName: z.string().max(256).default(""),
        }))
        .mutation(async ({ input }) => {
            const entry = await callService<Learned>("teach", { kind: input.kind, text: input.text, value: input.value });
            const vat = entry.kind === "supplier" ? String(entry.value.vat) : normaliseVat(input.supplierVat);
            if (!vat) throw new TRPCError({ code: "BAD_REQUEST", message: "First say who the supplier is: place the Supplier ΑΦΜ." });
            const saved = await remember(entry, { vat, name: input.supplierName });
            share();
            return { ...saved, vat };
        }),

    change: protectedProcedure
        .input(z.object({ id, active: z.boolean().optional(), forAll: z.boolean().optional() }))
        .mutation(async ({ input: { id, ...change } }) => { await changeKnowledge(id, change); share(); }),

    forget: protectedProcedure.input(z.object({ id })).mutation(async ({ input }) => { await forget(input.id); share(); }),

    offers: protectedProcedure.query(async () => {
        const { getSite } = await import("./sharedInvoices");
        if (!getSite()) return { sharing: false, offers: [], problem: null };
        try {
            const { listOffers } = await import("./sharedKnowledge");
            return { sharing: true, offers: await listOffers(), problem: null };
        } catch (err: any) {
            return { sharing: true, offers: [], problem: String(err.message) };
        }
    }),

    accept: protectedProcedure.input(z.object({ ids: z.array(z.string().max(300)).min(1).max(500) })).mutation(async ({ input }) => {
        const { acceptOffers } = await import("./sharedKnowledge");
        return { taken: await acceptOffers(input.ids) };
    }),
});
