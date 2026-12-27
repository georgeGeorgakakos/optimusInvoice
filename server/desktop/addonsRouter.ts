import { TRPCError } from "@trpc/server";
import os from "node:os";
import { z } from "zod";
import { protectedProcedure, router } from "../_core/trpc";
import { ADDONS } from "./addonCatalog";
import { freeBytes, importFile, isDesktop, listAddons, modelFor, modelsDir, pauseDownload, removeAddon, startDownload } from "./addons";
import { modelStatus, stopModels } from "./modelGateway";

const desktopOnly = protectedProcedure.use(({ next }) => {
    if (!isDesktop()) throw new TRPCError({ code: "NOT_FOUND", message: "Add-ons are part of the desktop app." });
    return next();
});
const one = z.object({ id: z.string().max(40) });
/** The add-ons that turn on every function, without the ones that business use does not allow. */
const everything = () => { const out: string[] = []; for (const kind of ["vision", "text", "meaning"] as const) if (!modelFor(kind) && !ADDONS.some(a => out.includes(a.id) && a.does.includes(kind))) { const a = ADDONS.filter(x => x.does.includes(kind) && x.license.commercial).sort((x, y) => y.does.length - x.does.length)[0]; if (a) out.push(a.id); } return out; };
async function say<T>(work: () => T | Promise<T>): Promise<T> {
    try { return await work(); } catch (e: any) { throw new TRPCError({ code: "BAD_REQUEST", message: e?.message ?? String(e) }); }
}

export const addonsRouter = router({
    info: protectedProcedure.query(() => ({ desktop: isDesktop() })),
    list: desktopOnly.query(() => ({
        addons: listAddons(), everything: everything(), models: modelStatus(), folder: modelsDir(), freeBytes: freeBytes(), memoryGb: Math.round(os.totalmem() / 2 ** 30),
    })),
    download: desktopOnly.input(one.extend({ acceptLicense: z.boolean().default(false) })).mutation(({ input }) => say(() => {
        if (!ADDONS.find(a => a.id === input.id)?.license.commercial && !input.acceptLicense) throw new Error("Confirm the licence first.");
        startDownload(input.id);
    })),
    /** One model for each kind of work that has none yet. */
    downloadAll: desktopOnly.mutation(() => say(() => { for (const id of everything()) startDownload(id); })),
    pause: desktopOnly.input(one).mutation(({ input }) => say(() => pauseDownload(input.id))),
    remove: desktopOnly.input(one).mutation(({ input }) => say(async () => { await stopModels(); await removeAddon(input.id); })),
    importFile: desktopOnly.input(z.object({ path: z.string().min(1).max(4096) })).mutation(({ input }) => say(() => importFile(input.path))),
});
