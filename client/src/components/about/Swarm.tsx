/** Swarm.tsx — a network without a centre. Switch nodes off and on, or write something new. */
import { LINKS, say, settled, spread, START, toggle, write } from "@/lib/swarm";
import { useEffect, useState } from "react";

const AT: [number, number][] = [[96, 62], [262, 44], [70, 206], [226, 184], [150, 318], [330, 286]];
const press = (f: () => void) => (e: React.KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); f(); } };

export default function Swarm() {
    const [peers, setPeers] = useState(START), best = Math.max(...peers.map(p => p.version)), quiet = settled(peers);
    useEffect(() => { if (quiet) return; const t = setTimeout(() => setPeers(spread), 550); return () => clearTimeout(t); }, [peers, quiet]);
    const flip = (i: number) => setPeers(p => toggle(p, i)), none = peers.every(p => !p.on);
    return (
        <figure className="w-full max-w-[420px]">
            <svg viewBox="0 0 400 372" className="w-full" role="group" aria-label="Six connected nodes. Each one can be switched off and on.">
                {LINKS.map(([a, b]) => { const live = peers[a].on && peers[b].on, moving = live && peers[a].version !== peers[b].version; return <line key={`${a}${b}`} x1={AT[a][0]} y1={AT[a][1]} x2={AT[b][0]} y2={AT[b][1]} strokeWidth={moving ? 3.5 : 1.75} strokeDasharray={live ? undefined : "3 7"} className={`transition-[stroke] duration-500 motion-reduce:transition-none ${moving ? "stroke-amber-300" : live ? "stroke-indigo-400" : "stroke-slate-700"}`} />; })}
                {peers.map((p, i) => { const [x, y] = AT[i], fresh = p.version === best; return (
                    <g key={i} role="switch" aria-checked={p.on} tabIndex={0} aria-label={`Node ${i + 1}, version ${p.version}`} onClick={() => flip(i)} onKeyDown={press(() => flip(i))} className="group cursor-pointer outline-none">
                        <circle cx={x} cy={y} r={37} className="fill-transparent stroke-transparent group-hover:stroke-slate-500 group-focus-visible:stroke-white" strokeWidth={2} />
                        <circle cx={x} cy={y} r={29} strokeWidth={2.5} strokeDasharray={p.on ? undefined : "4 6"} className={`transition-colors duration-500 motion-reduce:transition-none ${!p.on ? "fill-slate-900 stroke-slate-600" : fresh ? "fill-indigo-500 stroke-indigo-300" : "fill-slate-700 stroke-amber-300"}`} />
                        <text x={x} y={y + 6} textAnchor="middle" className={`select-none text-[17px] font-bold tabular-nums ${p.on ? "fill-white" : "fill-slate-400"}`}>{p.on ? `v${p.version}` : "off"}</text>
                    </g>); })}
            </svg>
            <figcaption className="mt-2 space-y-3">
                <p aria-live="polite" className="min-h-[3rem] text-[15px] leading-relaxed text-slate-200">{say(peers)}</p>
                <div className="flex flex-wrap gap-2">
                    <button type="button" disabled={none} onClick={() => setPeers(write)} className="rounded-lg bg-white px-4 py-2 text-sm font-semibold text-slate-900 hover:bg-indigo-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:opacity-40">Write a new version</button>
                    <button type="button" onClick={() => setPeers(START)} className="rounded-lg px-4 py-2 text-sm font-semibold text-slate-200 hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">Start again</button>
                </div>
                <p className="text-[13px] text-slate-400">Press a node to switch it off. This is a drawing of the idea, not your real network: see <a className="underline hover:text-white" href="/locations">Locations</a>.</p>
            </figcaption>
        </figure>
    );
}
