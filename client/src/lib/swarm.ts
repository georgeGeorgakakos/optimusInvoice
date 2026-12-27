/** swarm.ts — the small network on the page About. Every node keeps its own copy, and neighbours pass on the newest version. */
export interface Peer { on: boolean; version: number }
export const LINKS: [number, number][] = [[0, 1], [0, 2], [1, 3], [2, 3], [2, 4], [3, 5], [4, 5], [1, 5]];
export const START: Peer[] = Array.from({ length: 6 }, () => ({ on: true, version: 1 }));

/** One round: each node that is on takes the newest version of its neighbours that are on. */
export function spread(peers: Peer[]): Peer[] {
    return peers.map((p, i) => !p.on ? p : { ...p, version: Math.max(p.version, ...LINKS.filter(l => l.includes(i)).map(([a, b]) => peers[a === i ? b : a]).filter(n => n.on).map(n => n.version)) });
}
export const settled = (peers: Peer[]) => spread(peers).every((p, i) => p.version === peers[i].version);
export const toggle = (peers: Peer[], i: number): Peer[] => peers.map((p, k) => (k === i ? { ...p, on: !p.on } : p));
/** A new version is written on one node. The others hear of it from their neighbours. */
export function write(peers: Peer[]): Peer[] {
    const at = peers.findIndex(p => p.on), next = Math.max(...peers.map(p => p.version)) + 1;
    return peers.map((p, i) => (i === at ? { ...p, version: next } : p));
}
/** What a reader should notice. */
export function say(peers: Peer[]): string {
    const on = peers.filter(p => p.on), off = peers.length - on.length, best = Math.max(...peers.map(p => p.version)), have = on.filter(p => p.version === best).length;
    if (!on.length) return "Every node is off. Switch one on: its copy is still there.";
    if (!settled(peers)) return `Version ${best} is spreading from neighbour to neighbour.`;
    if (!have) return `Version ${best} is only on a node that is off. The others still have an older one.`;
    if (have < on.length) return "The network is cut in two parts. Each part goes on working, and they agree again when they are connected.";
    if (off) return `${off} of ${peers.length} nodes ${off === 1 ? "is" : "are"} off. The record can still be read from ${on.length} ${on.length === 1 ? "copy" : "copies"}.`;
    return `All ${peers.length} nodes have version ${best}. None of them is in charge.`;
}
