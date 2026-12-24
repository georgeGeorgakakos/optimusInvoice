/**
 * stopping.ts — the Stop button
 *
 * The worker runs each invoice inside runStoppable(). Whatever it waits for (the
 * extraction service, a Python script, the pause before another try) looks at
 * stopSignal(), so nothing has to be passed through every function. Closing the
 * connection makes the extraction service stop its model, whichever one it is.
 */
import { AsyncLocalStorage } from "node:async_hooks";

export class StoppedError extends Error {
    constructor() {
        super("Stopped");
        this.name = "StoppedError";
    }
}

const running = new Map<number, AbortController>();
const current = new AsyncLocalStorage<AbortSignal>();

export async function runStoppable<T>(invoiceId: number, work: () => Promise<T>): Promise<T> {
    const controller = new AbortController();
    running.set(invoiceId, controller);
    try {
        return await current.run(controller.signal, work);
    } finally {
        running.delete(invoiceId);
    }
}

/** False when this app is not reading the invoice. */
export function stopRunning(invoiceId: number): boolean {
    const controller = running.get(invoiceId);
    controller?.abort();
    return !!controller;
}

export const stopSignal = () => current.getStore();
export const isStopped = () => stopSignal()?.aborted === true;

export function throwIfStopped(): void {
    if (isStopped()) throw new StoppedError();
}

/** A pause that ends early when the invoice is stopped. */
export function pause(ms: number): Promise<void> {
    const signal = stopSignal();
    return new Promise(resolve => {
        if (signal?.aborted) return resolve();
        const done = () => { clearTimeout(timer); signal?.removeEventListener("abort", done); resolve(); };
        const timer = setTimeout(done, ms);
        signal?.addEventListener("abort", done);
    });
}
