import { describe, expect, it } from "vitest";
import { say, settled, spread, START, toggle, write, type Peer } from "../client/src/lib/swarm";
import { PAPERS, TOPICS } from "../client/src/lib/research";

const rest = (p: Peer[]) => { let n = 0; while (!settled(p) && n++ < 20) p = spread(p); return p; };
const versions = (p: Peer[]) => p.map(x => x.version);

describe("the network on the page About", () => {
    it("brings a new version to every node", () => { const p = rest(write(START)); expect(versions(p)).toEqual([2, 2, 2, 2, 2, 2]); expect(say(p)).toContain("All 6 nodes have version 2"); });
    it("goes on without a node, which catches up later", () => {
        let p = rest(write(toggle(START, 3))); expect(versions(p)).toEqual([2, 2, 2, 1, 2, 2]); expect(say(p)).toBe("1 of 6 nodes is off. The record can still be read from 5 copies.");
        p = rest(toggle(p, 3)); expect(versions(p)).toEqual([2, 2, 2, 2, 2, 2]);
    });
    it("can be cut in two parts, and agrees again", () => {
        let p = START; for (const i of [1, 2]) p = toggle(p, i);
        p = rest(write(p)); expect(versions(p)).toEqual([2, 1, 1, 1, 1, 1]); expect(say(p)).toContain("cut in two");
        expect(versions(rest(toggle(p, 1)))).toEqual([2, 2, 1, 2, 2, 2]);
    });
    it("says so when the newest version is on a node that is off, or all are off", () => {
        let p = START; for (const i of [1, 2]) p = toggle(p, i);
        p = toggle(rest(write(p)), 0); expect(say(p)).toContain("only on a node that is off"); for (const i of [3, 4, 5]) p = toggle(p, i); expect(say(p)).toContain("Every node is off");
    });
});
it("links each topic to a paper that exists", () => { for (const t of TOPICS) if (t.paper) expect(PAPERS.map(p => p.id)).toContain(t.paper); });
