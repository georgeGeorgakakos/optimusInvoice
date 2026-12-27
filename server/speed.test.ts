import { beforeEach, describe, expect, it } from "vitest";
import { quantile, speedOf, tookOf, wayOf } from "../shared/speed";
import { forgetLane, nextFor, sendToModel, sleepOrWake, wakeQueue } from "./lanes";

describe("the two lanes", () => {
    const queue = [1, 2, 3, 4].map(id => ({ id }));
    beforeEach(() => queue.forEach(r => forgetLane(r.id)));
    it("tries everything without a model first, in the order of the queue", () => { expect(nextFor("quick", queue)).toEqual({ id: 1 }); expect(nextFor("model", queue)).toBeNull(); });
    it("goes on with the next invoice while one waits for the model", () => { sendToModel(1, "model"); expect(nextFor("quick", queue)).toEqual({ id: 2 }); expect(nextFor("model", queue)).toEqual({ id: 1 }); });
    it("answers a short question before a full reading", () => { sendToModel(1, "model"); sendToModel(3, "question"); expect(nextFor("model", queue)).toEqual({ id: 3 }); });
    it("tries it without a model again when it is queued again", () => { sendToModel(1, "model"); forgetLane(1); expect(nextFor("quick", queue)).toEqual({ id: 1 }); });
    it("wakes at once for a new invoice", async () => { const t = Date.now(), p = sleepOrWake(5000); wakeQueue(); await p; expect(Date.now() - t).toBeLessThan(200); });
});
describe("times", () => {
    const d = (how: string, seconds: number, o: any = {}, engine = "x") => ({ _vlm_extraction_method: how, _vlm_engine: engine, _timing: { extractionSeconds: seconds, waitedSeconds: 1, startedAt: "2026-12-27T10:00:00Z", ...o } });
    it("knows the way", () => {
        expect(wayOf(d("supplier_template", 1))).toBe("template"); expect(wayOf(d("auto_layout_partial", 1, { scan: true }))).toBe("scan_layout"); expect(wayOf(d("native_text", 1, {}, "pdfplumber"))).toBe("text");
        expect(wayOf(d("vlm", 1, {}, "gemma_vl_local"))).toBe("vision"); expect(wayOf(d("unknown", 1, {}, "qwen35_local"))).toBe("vision"); expect(wayOf(d("markdown", 1, {}, "mineru"))).toBe("ocr_text"); expect(wayOf({})).toBeNull();
    });
    it("gives the middle, and what nine of ten stay below", () => { expect(quantile([4, 1, 3, 2], 0.5)).toBe(2.5); expect(quantile([], 0.5)).toBeNull(); expect(quantile([0, 10], 0.9)).toBe(9); });
    it("lists each way, the quickest first", () => {
        const s = speedOf([d("native_text", 90, { steps: { model_read: 60, model_write: 28, page: 0.01 }, tokens: { gen_tok_per_s: 9 } }), d("auto_layout", 0.2), d("auto_layout", 0.4), d("vlm", 100, {}, "gemma_vl_local"), d("vlm", 200, {}, "qwen35_local"), { nothing: true }].map(tookOf).filter(t => !!t) as any);
        expect(s).toMatchObject({ n: 5, without: 2, median: 90, waited: 1 }); expect(s.rows.map(r => [r.way, r.engine, r.n])).toEqual([["layout", null, 2], ["text", null, 1], ["vision", "gemma_vl_local", 1], ["vision", "qwen35_local", 1]]);
        expect(s.rows[1]).toMatchObject({ writes: 9, steps: [{ key: "model_read", seconds: 60 }, { key: "model_write", seconds: 28 }] });
    });
});
