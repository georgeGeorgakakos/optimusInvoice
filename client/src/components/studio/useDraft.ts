import { useCallback, useState } from "react";
import type { Draft } from "./model";

const LIMIT = 60;
const EMPTY: Draft = { segments: [], top: 0.35, fields: [], lines: "unit" };

/**
 * The template being edited, with undo and redo. During a drag, `set` with
 * step=false changes the picture without adding a step for every pixel.
 */
export function useDraft() {
    const [state, setState] = useState({ past: [] as Draft[], now: EMPTY, next: [] as Draft[], base: null as Draft | null });

    const set = useCallback((change: (d: Draft) => Draft, step = true) => {
        setState(s => {
            const now = change(s.now);
            if (now === s.now && !(step && s.base)) return s;
            if (!step) return { ...s, now, base: s.base ?? s.now };
            return { past: [...s.past, s.base ?? s.now].slice(-LIMIT), now, next: [], base: null };
        });
    }, []);
    const undo = useCallback(() => {
        setState(s => {
            const last = s.past[s.past.length - 1];
            return last ? { past: s.past.slice(0, -1), now: last, next: [s.now, ...s.next], base: null } : s;
        });
    }, []);
    const redo = useCallback(() => {
        setState(s => (s.next[0] ? { past: [...s.past, s.now], now: s.next[0], next: s.next.slice(1), base: null } : s));
    }, []);
    const reset = useCallback((now: Draft) => setState({ past: [], now, next: [], base: null }), []);

    return {
        draft: state.now,
        dragging: state.base !== null,
        canUndo: state.past.length > 0,
        canRedo: state.next.length > 0,
        set, undo, redo, reset,
    };
}
