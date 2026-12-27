/** speedDb.ts — the times of this user's invoices, and the best number of threads for the text model. */
import { TRPCError } from "@trpc/server";
import { eq } from "drizzle-orm";
import { invoices } from "../drizzle/schema";
import { speedOf, tookOf, type Took } from "../shared/speed";
import { parseData } from "./actionNeeded";
import { getDb } from "./db";
import { isDesktop } from "./desktop/addons";

const URL_ = process.env.VLM_SERVICE_URL || "http://localhost:8100";

export async function speed(user: number, days: number | null) {
    const db = await getDb(); if (!db) throw new Error("Database not available");
    const from = days ? new Date(Date.now() - days * 86400_000).toISOString() : "", rows = await db.select({ data: invoices.extractedData }).from(invoices).where(eq(invoices.userId, user));
    const all = rows.map(r => tookOf(parseData(r.data))).filter((t): t is Took => !!t && t.at >= from);
    return { ...speedOf(all), canTune: !isDesktop() };
}

export interface Tuned { cores: number; rows: { threads: number; read: number; write: number }[]; best: { read: number; write: number }; before: { read: number; write: number } }
/** Runs for a minute or two, and only when the text model is free. */
export async function tuneThreads(): Promise<Tuned> {
    if (isDesktop()) throw new TRPCError({ code: "NOT_FOUND", message: "The desktop app chooses the threads itself." });
    const form = new FormData(); form.append("keep", "1");
    const r = await fetch(`${URL_}/speed/threads`, { method: "POST", body: form, signal: AbortSignal.timeout(290_000) }).catch(e => { throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: e?.name === "TimeoutError" ? "The model is busy. Try again when the queue is empty." : "The reading service does not answer." }); });
    const body = await r.json().catch(() => null) as any;
    if (r.status === 404) throw new TRPCError({ code: "NOT_FOUND", message: "The reading service is an older version. Run deployDockerFull.ps1." });
    if (!r.ok) throw new TRPCError({ code: "CONFLICT", message: body?.detail ?? `The reading service answered ${r.status}.` });
    return body;
}
