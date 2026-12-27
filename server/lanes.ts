/**
 * lanes.ts — two lanes for the queue
 *
 * Most invoices are read in seconds without a model. They must not wait behind one that needs a
 * model for minutes. So every invoice goes through the quick lane first (template, page layout,
 * OCR). Only one that needs more goes to the model lane, and keeps its place in the queue.
 *
 * Which invoices wait for the model is kept in memory. After a restart they take the quick lane once
 * more, which costs a second or two.
 */
export type Need = "question" | "model";

/** The quick lane could not finish this invoice. Not an error. */
export class NeedsModel extends Error {
    constructor(public need: Need) { super("This invoice needs the model"); this.name = "NeedsModel"; }
}

const forModel = new Map<number, Need>();
export const sendToModel = (id: number, need: Need) => void forModel.set(id, need);
export const forgetLane = (id: number) => void forModel.delete(id);
export const modelLane = (): ReadonlyMap<number, Need> => forModel;

/** The next invoice for a lane. `queued` is in the order of the queue. A short question goes before a full reading. */
export function nextFor<T extends { id: number }>(lane: "quick" | "model", queued: T[]): T | null {
    if (lane === "quick") return queued.find(r => !forModel.has(Number(r.id))) ?? null;
    const mine = queued.filter(r => forModel.has(Number(r.id)));
    return mine.find(r => forModel.get(Number(r.id)) === "question") ?? mine[0] ?? null;
}

// ── Nobody waits for the next look at the queue ─────────────────────────────
let sleepers: (() => void)[] = [];
export function wakeQueue(): void { const all = sleepers; sleepers = []; for (const f of all) f(); }
export function sleepOrWake(ms: number): Promise<void> {
    return new Promise(resolve => {
        const done = () => { clearTimeout(timer); sleepers = sleepers.filter(f => f !== done); resolve(); };
        const timer = setTimeout(done, ms);
        sleepers.push(done);
    });
}
