import sys
from diag import Diagram, T

NAVY, SLATE, BORDER, TEAL, TEAL_L, ORG, ORG_L = "#0f1629", "#475569", "#cbd5e1", "#0b7a75", "#e6f4f2", "#E8472A", "#fdecea"
GF, GS, MY = "#eef2f6", "#dbe3ea", "#1e3a5f"
d = Diagram("optimusdb_data_layer", 1320, 800)

def group(id, x, y, w, h, title, **kw):
    kw.setdefault("fill", GF); kw.setdefault("stroke", GS)
    return d.node(id, x, y, w, h, [T(title, 11, 700, kw.pop("tc", SLATE), caps=True)], kind="group", radius=12, pad=12, **kw)

def box(id, x, y, w, h, title, sub=(), parent=None, fill="#ffffff", stroke=BORDER, tc=NAVY, **kw):
    lines = [T(title, 13, 700, tc)] + [s if isinstance(s, dict) else T(s, 11.5, 400, SLATE) for s in sub]
    return d.node(id, x, y, w, h, lines, parent=parent, fill=fill, stroke=stroke, **kw)

def cyl(id, x, y, w, h, lines, parent=None, stroke=TEAL):
    return d.node(id, x, y, w, h, lines, kind="cyl", parent=parent, fill="#ffffff", stroke=stroke, sw=1.5)

d.node("hdr", 0, 0, 1320, 66, [T("OptimusDB in OptimusInvoice — data layer", 20, 700, "#ffffff"),
       T("how a Drizzle query reaches a peer-to-peer node · three integration levels (L1 · L2 · L3) · Dec 2026", 12.5, 400, "#cbd5e1")],
       fill=NAVY, stroke=NAVY, radius=14, pad=16, valign="middle")
d.node("badge", 1150, 19, 150, 28, [T("Optimus Research", 12.5, 700, "#ffffff")], fill=ORG, stroke=ORG, radius=14, pad=0, align="center", valign="middle")

# ---- OptimusInvoice side
group("g_app", 24, 88, 410, 626, "OptimusInvoice app · Node 22")
box("q", 40, 120, 378, 50, "invoiceDb.ts", ["~80 Drizzle queries · users · queue · invoices · rules"], parent="g_app")
box("sw", 40, 184, 378, 50, "DB_BACKEND switch  (db.ts)", [T("mysql (default)  |  optimusdb", 11.5, 600, TEAL)], parent="g_app", fill=TEAL_L, stroke=TEAL, sw=1.8)
box("mp", 40, 248, 378, 50, "drizzle mysql-proxy driver", ["hands every statement to the adapter"], parent="g_app")
group("g_ad", 40, 316, 378, 294, "L2 adapter · server/optimusdb/ · patch", parent="g_app", fill="#ffffff", stroke=TEAL, tc=TEAL)
steps = [("t1", "MySQL → RDBMS translator", "dialect rewrite · values written as hex literals"),
         ("t2", "Peer-fallback guard", "sentinel row, so a SELECT never pulls peers' rows"),
         ("t3", "Exact row counts", "SELECT COUNT(*) runs before each UPDATE / DELETE"),
         ("t4", "Id allocator", "ids assigned in-process · reload + retry on clash"),
         ("t5", "Schema bootstrap", "oi_* DDL generated from drizzle/schema.ts")]
for i, (id, t, s) in enumerate(steps):
    box(id, 52, 346 + i * 52, 354, 44, t, [s], parent="g_ad", fill="#f7fbfa", stroke="#bfe0db")
box("l1", 40, 628, 378, 34, "L1 · optimusDbClient.ts → /catalog/entries", [], parent="g_app", stroke=ORG, tc=ORG, dash=True, fill=ORG_L, valign="middle")
box("l3", 40, 672, 378, 34, "L3 · invoice document sync (planned)", [], parent="g_app", stroke=TEAL, tc=TEAL, dash=True, valign="middle")

# ---- MySQL (default)
cyl("mysql", 470, 92, 420, 86, [T("optimus-mysql  :3306 — default backend", 13, 700, NAVY),
    T("MySQL 8 · drizzle mysql2 · queue claim with FOR UPDATE SKIP LOCKED", 11.5, 400, SLATE)], stroke=MY)

# ---- OptimusDB node
group("g_node", 470, 196, 420, 488, "OptimusDB node · Go", fill=TEAL_L, stroke=TEAL, tc=TEAL, sw=1.8)
box("api", 486, 228, 388, 50, "HTTP API  :8089", ["POST /swarmkb/command · one JSON command per request"], parent="g_node")
box("sq", 486, 294, 190, 66, "sqldml", ["SQLDMLWithPeerFallback()", "0 local rows → asks peers"], parent="g_node")
box("cr", 684, 294, 190, 66, "crudput · crudget", ["crudupdate · cruddelete", "CRUD document API"], parent="g_node")
cyl("kb", 486, 376, 190, 96, [T("RDBMS kbrdbms.db", 12.5, 700, NAVY), T("oi_* tables (L2)", 11.5, 400, SLATE), T("node-local, no replication", 11.5, 600, TEAL)], parent="g_node")
cyl("ob", 684, 376, 190, 96, [T("CRUD stores", 12.5, 700, NAVY), T("invoice documents (L3)", 11.5, 400, SLATE), T("replicated to every peer", 11.5, 600, TEAL)], parent="g_node")
box("vec", 486, 488, 190, 56, "sqlite-vec index", ["semantic search · future use"], parent="g_node")
box("el", 684, 488, 190, 56, "Election", ["coordinator = single ERP poster"], parent="g_node")
box("p2p", 486, 560, 388, 44, "libp2p  :4001", ["peer discovery and transport"], parent="g_node")
box("miss", 486, 620, 388, 50, "Not served: /catalog/entries · /health", ["so every L1 push fails quietly (logged, non-blocking)"], parent="g_node", stroke=ORG, tc=ORG, dash=True, fill=ORG_L)

# ---- peers
group("g_peers", 920, 88, 376, 300, "Peers · other sites")
peers = [("p1", "Store node · Glyfada", "own RDBMS · shares CRUD documents", False),
         ("p2", "Store node · Thessaloniki", "own RDBMS · shares CRUD documents", False),
         ("p3", "Dock tablet · edge node", "offline-first · syncs when back online", False),
         ("p4", "Head office · coordinator", "elected · the only node that posts to the ERP", True)]
for i, (id, t, s, dash) in enumerate(peers):
    box(id, 936, 120 + i * 66, 344, 56, t, [s], parent="g_peers", stroke=TEAL, dash=dash)

group("g_st", 920, 408, 376, 306, "Integration levels")
lv = [("L1 · catalogue push", "in main · not working", ORG, True),
      ("L2 · OptimusDB as the database", "tested patch · not merged", TEAL, False),
      ("L3 · multi-site documents + coordinator", "design only", TEAL, True)]
for i, (t, s, c, dash) in enumerate(lv):
    y = 452 + i * 52
    d.text(f"la{i}", 936, y, 1, 1, [], parent="g_st"); d.text(f"lb{i}", 984, y, 1, 1, [], parent="g_st")
    d.edge(f"la{i}", f"lb{i}", s=(0, 0), t=(0, 0), color=c, dash=dash, width=2)
    d.text(f"lt{i}", 994, y - 18, 290, 38, [T(t, 12.5, 700, NAVY), T(s, 11.5, 400, SLATE)], parent="g_st")
d.text("lnote", 936, 604, 350, 100, [T("What replicates", 12.5, 700, NAVY),
    T("SQL tables stay on the node you call.", 11.5, 400, SLATE),
    T("Only CRUD documents travel between peers,", 11.5, 400, SLATE),
    T("so finished invoices go there (L3).", 11.5, 400, SLATE)], parent="g_st")

d.text("foot", 24, 730, 1272, 56, [
    T("Why the adapter has guards: sqldml takes one SQL string with no parameters, its replies carry no insert id or row count,", 12, 400, SLATE),
    T("and an empty SELECT is re-run on peers. Source: OptimusDB app/service.go · OptimusInvoice docs/DATABASE_BACKENDS.md (L2 patch).", 12, 400, SLATE)])

# ---- edges
d.edge("q", "sw", s=(.5, 1), t=(.5, 0), color=SLATE)
d.edge("sw", "mp", s=(.5, 1), t=(.5, 0), label="optimusdb", color=TEAL)
d.edge("sw", "mysql", s=(1, .5), t=(0, .5), pts=[(444, 209), (444, 135)], label="mysql", color=MY, lpos=(444, 172))
d.edge("mp", "g_ad", s=(.5, 1), t=(.5, 0), color=TEAL)
d.edge("g_ad", "api", s=(1, .5), t=(0, .5), pts=[(448, 463), (448, 253)], label="sqldml", color=TEAL, width=2, lpos=(448, 360))
d.edge("api", "sq", s=(.255, 1), t=(.5, 0), color=TEAL)
d.edge("api", "cr", s=(.745, 1), t=(.5, 0), color=TEAL, dash=True)
d.edge("sq", "kb", s=(.5, 1), t=(.5, 0), color=TEAL)
d.edge("cr", "ob", s=(.5, 1), t=(.5, 0), color=TEAL, dash=True)
d.edge("l1", "miss", s=(1, .5), t=(0, .5), pts=[(452, 645), (452, 645)], color=ORG, dash=True)
d.edge("l3", "cr", s=(1, .5), t=(1, .5), pts=[(896, 689), (896, 327)], color=TEAL, dash=True)
d.edge("p2p", "g_peers", s=(1, .5), t=(0, .5), pts=[(910, 582), (910, 238)], label="libp2p", color=TEAL, dash=True, arrow="both", lpos=(910, 410))

print(d.save(sys.argv[1]))
