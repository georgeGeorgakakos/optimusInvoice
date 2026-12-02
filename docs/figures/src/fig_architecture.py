import sys
from diag import Diagram, T

NAVY, SLATE, BORDER, TEAL, TEAL_L, ORG, PURP, PURP_L = "#0f1629", "#475569", "#cbd5e1", "#0b7a75", "#e6f4f2", "#E8472A", "#7c3aed", "#f3efff"
GF, GS = "#eef2f6", "#dbe3ea"

d = Diagram("optimusinvoice_architecture", 1320, 900)

def group(id, x, y, w, h, title, **kw):
    kw.setdefault("fill", GF); kw.setdefault("stroke", GS)
    return d.node(id, x, y, w, h, [T(title, 11, 700, SLATE, caps=True)], kind="group", radius=12, pad=12, **kw)

def box(id, x, y, w, h, title, sub=(), parent=None, fill="#ffffff", stroke=BORDER, tc=NAVY, **kw):
    lines = [T(title, 13, 700, tc)] + [T(s, 11.5, 400, SLATE, mono=s.startswith("`")) if isinstance(s, str) else s for s in sub]
    for l in lines: l["t"] = l["t"].strip("`")
    return d.node(id, x, y, w, h, lines, parent=parent, fill=fill, stroke=stroke, **kw)

# header
d.node("hdr", 0, 0, 1320, 66, [T("OptimusInvoice — runtime architecture", 20, 700, "#ffffff"),
       T("app · database (MySQL or OptimusDB) · extraction dispatcher · 6 model sidecars · network optimus_ai_net · CPU-first · Dec 2026", 12.5, 400, "#cbd5e1")],
       fill=NAVY, stroke=NAVY, radius=14, pad=16, valign="middle")
d.node("badge", 1150, 19, 150, 28, [T("Optimus Research", 12.5, 700, "#ffffff")], fill=ORG, stroke=ORG, radius=14, pad=0, align="center", valign="middle")

# column A: users + external systems
group("g_users", 24, 88, 250, 152, "Users")
box("browser", 36, 118, 226, 108, "Browser / Electron app", ["React 19 SPA · 13 pages", "Upload · Queue · Review · Approve", "Windows · macOS · Linux builds"], parent="g_users")
group("g_ext", 24, 260, 250, 262, "External systems")
box("erp", 36, 290, 226, 62, "ERP connector", ["login · products · suppliers · post"], parent="g_ext")
box("gemi", 36, 364, 226, 62, "ΓΕΜΗ Business Portal API", ["ΑΦΜ lookup → client profile draft"], parent="g_ext")
box("other", 36, 438, 226, 62, "SAP B1 · Dynamics · Custom", ["config UI only, no connector yet"], parent="g_ext", dash=True, fill="#f8fafc")

# column B: application
group("g_app", 300, 88, 360, 418, "Application · optimus-app :3000")
rows = [("a1", "Express + tRPC 11 API", "15 routers · ~100 procedures · OAuth/JWT"),
        ("a2", "Queue worker  (queueWorker.ts)", "claims · retries · warm-up deferral"),
        ("a3", "invoiceProcessor.ts", "extract → classify → line items → match"),
        ("a4", "Python ML (child processes)", "ml_product_matcher_v2 · rule_learning_engine"),
        ("a5", "extractionExporter.ts · optimusDbClient.ts", "JSON archive · L1 catalogue push"),
        ("a6", "Client profiles + approvals", "hot-reload · duplicate auto-reject"),
        ("a7", "invoiceDb.ts · db.ts  (Drizzle)", "DB_BACKEND = mysql | optimusdb")]
for i, (id, t, s) in enumerate(rows):
    hl = id == "a7"
    box(id, 312, 120 + i * 54, 336, 46, t, [T(s, 11.5, 600 if hl else 400, TEAL if hl else SLATE)], parent="g_app",
        stroke=TEAL if hl else BORDER, fill=TEAL_L if hl else "#ffffff", sw=1.8 if hl else 1.2)

# data layer
group("g_data", 24, 540, 636, 336, "Data layer")
d.node("mysql", 44, 578, 230, 112, [T("optimus-mysql  :3306", 13, 700, NAVY), T("MySQL 8 · drizzle mysql2", 11.5, 400, SLATE),
       T("data + job queue", 11.5, 400, SLATE), T("default backend", 11.5, 600, "#1e3a5f")], kind="cyl", parent="g_data", fill="#ffffff", stroke="#1e3a5f", sw=1.6)
box("vol", 44, 712, 230, 66, "Bind-mounted volumes", ["uploads/ · extractions/ · client profiles"], parent="g_data")
box("tx", 44, 792, 230, 66, "L2 adapter  (server/optimusdb/)", ["MySQL→RDBMS · hex values · guards"], parent="g_data", stroke=TEAL, tc=TEAL)
d.node("odb", 300, 572, 340, 200, [T("optimusdb  :8089 HTTP · :4001 P2P", 13, 700, TEAL), T("OptimusDB node · Go · libp2p · sqlite-vec", 11.5, 400, SLATE)],
       kind="group", parent="g_data", fill=TEAL_L, stroke=TEAL, sw=1.8, radius=10, pad=12)
d.node("kb", 314, 628, 152, 128, [T("RDBMS kbrdbms.db", 12.5, 700, NAVY), T("oi_* tables (L2)", 11.5, 400, SLATE), T("cmd: sqldml", 11.5, 400, SLATE, mono=True), T("node-local", 11.5, 600, TEAL)],
       kind="cyl", parent="odb", fill="#ffffff", stroke=TEAL, sw=1.4)
d.node("orbit", 476, 628, 152, 128, [T("CRUD doc stores", 12.5, 700, NAVY), T("invoice docs (L3)", 11.5, 400, SLATE), T("crudput · crudget", 11.5, 400, SLATE, mono=True), T("replicated", 11.5, 600, TEAL)],
       kind="cyl", parent="odb", fill="#ffffff", stroke=TEAL, sw=1.4)
box("peers", 300, 796, 340, 62, "OptimusDB peers  (other sites · K3s)", ["libp2p · CRUD replication · coordinator election"], parent="g_data", dash=True, stroke=TEAL, tc=TEAL)

# column C: dispatcher
group("g_vlm", 690, 88, 300, 418, "Extraction dispatcher · vlm-service")
vrows = [("v0", "vlm-service  :8100 → host 8300", "POST /extract-pdf  (engine=…)", "#ffffff", BORDER),
         ("v1", "pdfplumber pre-flight", "text-layer PDFs in ≈0.1 s", "#ffffff", BORDER),
         ("v2", "Surya OCR 0.6.13", "det + rec · el,en · transformers 4.46.3", "#ffffff", BORDER),
         ("v3", "Semantic LLM · Qwen2.5-3B Q4_K_M", "llama-cpp · text / Markdown → JSON", PURP_L, PURP),
         ("v4", "Regex parser", "fallback while the LLM is not ready", "#ffffff", BORDER),
         ("v5", "Quality layer", "vision_validator · client_profile · myDATA", "#ffffff", BORDER),
         ("v6", "Disabled in UI", "got_ocr2 · marker · olmocr · qwen_vl", "#f8fafc", BORDER)]
for i, (id, t, s, f, st) in enumerate(vrows):
    box(id, 702, 120 + i * 54, 276, 46, t, [s], parent="g_vlm", fill=f, stroke=st, dash=id == "v6")

# column D: sidecars
group("g_side", 1016, 88, 280, 492, "Model sidecars · same HTTP contract")
srows = [("s1", "qwen-vl  :8400", "Qwen2.5-VL-3B · transformers fp32", "Path B · qwen_vl_local"),
         ("s2", "gemma-vl  :8500", "Gemma 3 4B-it Q4_K_M · llama-cpp", "Path B · gemma_vl_local"),
         ("s3", "qwen3vl  :8600", "Qwen3-VL-8B · llama-server b6907", "Path B · qwen3vl_local"),
         ("s4", "qwen35  :8800", "Qwen3.5-4B · llama-server b9828", "Path B · qwen35_local · KIE LLM"),
         ("s5", "mineru-service  :8700", "MinerU pipeline (CPU) → Markdown", "Path A · auto for scans"),
         ("s6", "paddle-ocr  :8900", "PP-StructureV3 (el) + optional KIE", "Path A / B · paddle_ocr")]
for i, (id, t, s, p) in enumerate(srows):
    box(id, 1028, 118 + i * 74, 256, 66, t, [s, T(p, 11, 600, ORG if p.startswith("Path B") else "#1e3a5f")], parent="g_side")

# legend + status
group("g_leg", 690, 600, 606, 276, "Legend & status")
leg = [("HTTP · tRPC · REST", SLATE, False), ("database: SQL / sqldml", TEAL, False),
       ("P2P replication (libp2p · CRUD)", TEAL, True), ("L1 catalogue push: calls routes OptimusDB lacks", ORG, True)]
for i, (lbl, c, dash) in enumerate(leg):
    y = 640 + i * 28
    d.text(f"la{i}", 706, y, 1, 1, [], parent="g_leg"); d.text(f"lb{i}", 760, y, 1, 1, [], parent="g_leg")
    d.edge(f"la{i}", f"lb{i}", s=(0, 0), t=(0, 0), color=c, dash=dash)
    d.text(f"lt{i}", 770, y - 9, 500, 18, [T(lbl, 12, 400, NAVY)], parent="g_leg")
d.text("status", 706, 752, 580, 110, [
    T("Status, December 2026", 12.5, 700, NAVY),
    T("• main runs on MySQL only.", 12, 400, SLATE),
    T("• OptimusDB backend (L2) is a tested patch, not merged yet.", 12, 400, SLATE),
    T("• Multi-site replication and coordinator posting (L3) are design only.", 12, 400, SLATE),
    T("• Every sidecar has its own container: their torch / transformers / llama.cpp pins conflict.", 12, 400, SLATE)], parent="g_leg")

# edges
d.edge("browser", "a1", s=(1, .23), t=(0, .5), color=SLATE)                     # 143
d.edge("a2", "erp", s=(0, .5), t=(1, .5), pts=[(290, 197), (290, 321)], label="REST", color=SLATE, lpos=(290, 262))
d.edge("a6", "gemi", s=(0, .2), t=(1, .5677), color=SLATE)
d.edge("a3", "v0", s=(1, .5), t=(0, .5), pts=[(672, 251), (672, 143)], label="HTTP", color=SLATE)
for i in range(6):
    y = 118 + i * 74 + 33
    d.edge("v0", f"s{i+1}", s=(1, .5), t=(0, .5), pts=[(1003, 143), (1003, y)], color=SLATE)
d.edge("s4", "s6", s=(1, .5), t=(1, .5), pts=[(1306, 373), (1306, 521)], label="KIE", color=SLATE, dash=True, lpos=(1306, 447))
d.edge("a7", "mysql", s=(.3, 1), t=(.5, 0), pts=[(412.8, 524), (159, 524)], label="mysql2 · default", color="#1e3a5f")
d.edge("a7", "odb", s=(.75, 1), t=(.7765, 0), label="sqldml (L2)", color=TEAL, width=2)
d.edge("odb", "peers", s=(.5, 1), t=(.5, 0), label="libp2p", color=TEAL, dash=True, arrow="both")
d.edge("a5", "odb", s=(1, .5), t=(1, .15), pts=[(670, 359), (670, 602)], label="L1", color=ORG, dash=True, lpos=(670, 480))

print(d.save(sys.argv[1]))
