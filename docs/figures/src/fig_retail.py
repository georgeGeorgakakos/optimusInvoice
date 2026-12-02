import sys
from diag import Diagram, T

NAVY, SLATE, BORDER, TEAL, TEAL_L, ORG, ORG_L = "#0f1629", "#475569", "#cbd5e1", "#0b7a75", "#e6f4f2", "#E8472A", "#fdecea"
GF, GS, AMB, AMB_L, BLU, BLU_L = "#eef2f6", "#dbe3ea", "#b26b00", "#fff4e0", "#1e3a5f", "#e8eef7"
d = Diagram("decentralized_retail_topology", 1320, 810)

def group(id, x, y, w, h, title, sub=None, **kw):
    kw.setdefault("fill", GF); kw.setdefault("stroke", GS)
    lines = [T(title, 13, 700, kw.pop("tc", NAVY))] + ([T(sub, 11.5, 400, SLATE)] if sub else [])
    return d.node(id, x, y, w, h, lines, kind="group", radius=12, pad=12, **kw)

def box(id, x, y, w, h, title, sub=(), parent=None, fill="#ffffff", stroke=BORDER, tc=NAVY, **kw):
    lines = [T(title, 12.5, 700, tc)] + [s if isinstance(s, dict) else T(s, 11.5, 400, SLATE) for s in sub]
    return d.node(id, x, y, w, h, lines, parent=parent, fill=fill, stroke=stroke, **kw)

def cyl(id, x, y, w, h, title, sub, parent):
    return d.node(id, x, y, w, h, [T(title, 12.5, 700, NAVY)] + [T(s, 11.5, 400, SLATE) for s in sub],
                  kind="cyl", parent=parent, fill="#ffffff", stroke=TEAL, sw=1.5)

d.node("hdr", 0, 0, 1320, 66, [T("Decentralized invoice management — retail chain", 20, 700, "#ffffff"),
       T("OptimusInvoice on OptimusDB nodes · stores and a dock tablet work offline · one coordinator posts to the ERP · L3 reference design", 12.5, 400, "#cbd5e1")],
       fill=NAVY, stroke=NAVY, radius=14, pad=16, valign="middle")
d.node("badge", 1150, 19, 150, 28, [T("Design · not shipped", 12.5, 700, "#ffffff")], fill=ORG, stroke=ORG, radius=14, pad=0, align="center", valign="middle")

# head office
group("g_hq", 430, 88, 460, 146, "Head office · Athens", fill=TEAL_L, stroke=TEAL, tc=TEAL, sw=1.8)
cyl("hqn", 446, 118, 200, 102, "OptimusDB node", ["coordinator (elected)", "CRUD + RDBMS"], "g_hq")
box("hqa", 662, 118, 212, 102, "OptimusInvoice · full", ["GPU · Qwen3-VL-8B · MinerU", "re-checks edge flags", "central AP · approvals"], parent="g_hq")
box("erp", 960, 130, 320, 92, "ERP", ["posted by the coordinator only", "refuses an invoice id it already has", T("idempotency key = invoice id", 11.5, 600, ORG)],
    fill=ORG_L, stroke=ORG, tc=ORG, sw=1.6)

# stores
stores = [("gly", 40, "Store · Glyfada", "Send to head office", "store scans · HQ extracts and approves", BLU, BLU_L),
          ("the", 510, "Store · Thessaloniki", "Daily accounting close", "CPU extraction · clerk approves the batch", AMB, AMB_L),
          ("pat", 980, "Store · Patras", "Local auto-approve", "matches dock captures to goods received", TEAL, TEAL_L)]
for id, x, name, mode, desc, c, cl in stores:
    group(f"g_{id}", x, 372, 300, 212, name)
    cyl(f"{id}_n", x + 164, 404, 120, 86, "OptimusDB", ["store node", "RDBMS + CRUD"], f"g_{id}")
    box(f"{id}_a", x + 16, 404, 138, 86, "OptimusInvoice", ["lite · CPU", "Qwen3.5-4B", "pdfplumber"], parent=f"g_{id}")
    box(f"{id}_m", x + 16, 500, 268, 70, "Mode: " + mode, [desc], parent=f"g_{id}", fill=cl, stroke=c, tc=c, sw=1.5)

# tablet
group("g_tab", 980, 606, 300, 184, "Dock tablet · Patras", "offline-first edge node", fill="#ffffff", stroke=TEAL, dash=True)
cyl("tab_n", 996, 660, 120, 86, "Edge node", ["CRUD only", "keeps captures"], "g_tab")
box("tab_c", 1126, 660, 138, 86, "Camera capture", ["invoice +", "delivery note", "no network needed"], parent="g_tab")

# rules + legend
group("g_rules", 40, 606, 910, 184, "Design rules")
rules = ["1. One id per invoice: hash of supplier ΑΦΜ, invoice number and date. A second scan is the same document.",
         "2. Working tables stay on each node (RDBMS). Finished invoices replicate as CRUD documents.",
         "3. Status only moves forward when copies merge: captured → extracted → approved → posted.",
         "4. Only the elected coordinator posts to the ERP. A store takes over if head office is down.",
         "5. Learned supplier-code rules replicate too, so a fix in one store helps every store."]
d.text("rl", 56, 640, 600, 140, [T(r, 12, 400, SLATE) for r in rules], parent="g_rules")
leg = [("CRUD replication (libp2p)", TEAL, False, "both"), ("peer mesh · sync when online", TEAL, True, "both"), ("ERP posting, once", ORG, False, "end")]
for i, (lbl, c, dash, arr) in enumerate(leg):
    y = 656 + i * 30
    d.text(f"la{i}", 700, y, 1, 1, [], parent="g_rules"); d.text(f"lb{i}", 750, y, 1, 1, [], parent="g_rules")
    d.edge(f"la{i}", f"lb{i}", s=(0, 0), t=(0, 0), color=c, dash=dash, arrow=arr, width=2)
    d.text(f"lt{i}", 760, y - 9, 180, 18, [T(lbl, 12, 400, NAVY)], parent="g_rules")
d.text("lnk", 700, 748, 240, 30, [T("Interactive version:", 11.5, 600, NAVY), T("docs/demo/decentralized-retail.html", 11, 400, SLATE, mono=True)], parent="g_rules")

# edges
d.edge("hqn", "gly_n", s=(.1, 1), t=(.5, 0), pts=[(466, 320), (264, 320)], label="replication", color=TEAL, arrow="both", width=2, lpos=(365, 320))
d.edge("hqn", "the_n", s=(.6, 1), t=(.5, 0), pts=[(566, 344), (734, 344)], color=TEAL, arrow="both", width=2)
d.edge("hqn", "pat_n", s=(.9, 1), t=(.5, 0), pts=[(626, 320), (1204, 320)], label="replication", color=TEAL, arrow="both", width=2, lpos=(915, 320))
d.edge("hqa", "erp", s=(1, .5), t=(0, .5), pts=[(917, 169), (917, 176)], label="post once", color=ORG, width=2, lpos=(917, 150))
d.edge("g_gly", "g_the", s=(1, .5), t=(0, .5), label="peer mesh", color=TEAL, dash=True, arrow="both")
d.edge("g_the", "g_pat", s=(1, .5), t=(0, .5), label="peer mesh", color=TEAL, dash=True, arrow="both")
d.edge("g_tab", "g_pat", s=(1, .4), t=(1, .5), pts=[(1302, 679.6), (1302, 478)], label="sync", color=TEAL, dash=True, arrow="both", lpos=(1302, 592))
d.edge("tab_c", "tab_n", s=(0, .5), t=(1, .5), color=SLATE)

print(d.save(sys.argv[1]))
