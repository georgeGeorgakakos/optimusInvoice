"""Tiny diagram model that writes one file which is both an SVG (renders on GitHub)
and a draw.io diagram (open/edit in diagrams.net or the VS Code Draw.io extension).
Every node and edge is emitted twice from the same coordinates, so the two never drift."""
from xml.sax.saxutils import escape, quoteattr
import math

FONT = "Segoe UI, Helvetica, Arial, sans-serif"
MONO = "Consolas, Menlo, monospace"

class Node:
    def __init__(self, d, id, x, y, w, h, lines, fill="#ffffff", stroke="#cbd5e1", kind="box",
                 parent=None, radius=8, dash=False, sw=1.2, pad=10, align="left", valign="top", title=None):
        self.d, self.id, self.x, self.y, self.w, self.h = d, id, x, y, w, h
        self.lines, self.fill, self.stroke, self.kind = lines, fill, stroke, kind
        self.parent, self.radius, self.dash, self.sw, self.pad = parent, radius, dash, sw, pad
        self.align, self.valign = align, valign
    def anchor(self, fx, fy):
        return (self.x + self.w * fx, self.y + self.h * fy)

class Diagram:
    def __init__(self, name, W, H, bg="#f8fafc"):
        self.name, self.W, self.H, self.bg = name, W, H, bg
        self.nodes, self.edges, self.texts = [], [], []
    def node(self, id, x, y, w, h, lines, **kw):
        n = Node(self, id, x, y, w, h, lines, **kw); self.nodes.append(n); return n
    def text(self, id, x, y, w, h, lines, **kw):
        kw.setdefault("fill", "none"); kw.setdefault("stroke", "none"); kw.setdefault("pad", 0)
        return self.node(id, x, y, w, h, lines, kind="text", **kw)
    def edge(self, src, tgt, s=(1, .5), t=(0, .5), pts=(), label=None, color="#475569", dash=False,
             width=1.6, arrow="end", lpos=None):
        self.edges.append(dict(src=src, tgt=tgt, s=s, t=t, pts=list(pts), label=label, color=color,
                               dash=dash, width=width, arrow=arrow, lpos=lpos))

    # ---------- line helpers ----------
    @staticmethod
    def _lh(size): return size * 1.32

    def _svg_lines(self, n):
        out = []
        sizes = [l.get("size", 12) for l in n.lines]
        total = sum(self._lh(s) for s in sizes)
        if n.valign == "middle": y = n.y + (n.h - total) / 2
        else: y = n.y + n.pad
        for l in n.lines:
            size = l.get("size", 12); y += self._lh(size)
            if n.align == "center": x, anc = n.x + n.w / 2, "middle"
            elif n.align == "right": x, anc = n.x + n.w - n.pad, "end"
            else: x, anc = n.x + n.pad, "start"
            fam = MONO if l.get("mono") else FONT
            ls = ' letter-spacing="0.8"' if l.get("caps") else ""
            out.append(f'<text x="{x:.1f}" y="{y - size*0.3:.1f}" font-family="{fam}" font-size="{size}" '
                       f'font-weight="{l.get("weight", 400)}" fill="{l.get("color", "#0f1629")}" '
                       f'text-anchor="{anc}"{ls}>{escape(l["t"])}</text>')
        return out

    def _html(self, n):
        parts = []
        for l in n.lines:
            fam = MONO if l.get("mono") else FONT
            ls = "letter-spacing:0.8px;" if l.get("caps") else ""
            parts.append(f'<span style="font-family:{fam};font-size:{l.get("size",12)}px;'
                         f'font-weight:{l.get("weight",400)};color:{l.get("color","#0f1629")};{ls}">'
                         f'{escape(l["t"])}</span>')
        return "<br>".join(parts)

    # ---------- geometry ----------
    def _path(self, e):
        a = self.byid[e["src"]].anchor(*e["s"]); b = self.byid[e["tgt"]].anchor(*e["t"])
        return [a] + [tuple(p) for p in e["pts"]] + [b]

    @staticmethod
    def _mid(path):
        segs = [(path[i], path[i+1], math.dist(path[i], path[i+1])) for i in range(len(path)-1)]
        half = sum(s[2] for s in segs) / 2
        for p, q, L in segs:
            if half <= L and L > 0:
                f = half / L; return (p[0] + (q[0]-p[0])*f, p[1] + (q[1]-p[1])*f)
            half -= L
        return path[-1]

    # ---------- output ----------
    def mxfile(self):
        self.byid = {n.id: n for n in self.nodes}
        cells = ['<mxCell id="0"/>', '<mxCell id="1" parent="0"/>',
                 f'<mxCell id="bg" value="" style="rounded=1;arcSize=2;fillColor={self.bg};strokeColor=none;" '
                 f'vertex="1" parent="1"><mxGeometry width="{self.W}" height="{self.H}" as="geometry"/></mxCell>']
        for n in self.nodes:
            px, py, par = 0, 0, "1"
            if n.parent:
                p = self.byid[n.parent]; px, py, par = p.x, p.y, n.parent
            base = (f"html=1;whiteSpace=nowrap;align={n.align};verticalAlign={n.valign};"
                    f"spacingLeft={n.pad};spacingRight={n.pad};spacingTop={max(n.pad-4,0)};spacing=0;")
            if n.kind == "text":
                style = "text;" + base + "fillColor=none;strokeColor=none;"
            elif n.kind == "cyl":
                style = (f"shape=cylinder3;boundedLbl=1;size=10;{base}fillColor={n.fill};strokeColor={n.stroke};"
                         f"strokeWidth={n.sw};" + ("dashed=1;" if n.dash else ""))
            else:
                arc = max(1, min(50, int(n.radius * 100 / max(1, min(n.w, n.h)))))
                style = (f"rounded={1 if n.radius else 0};arcSize={arc};absoluteArcSize=0;{base}"
                         f"fillColor={n.fill};strokeColor={n.stroke};strokeWidth={n.sw};"
                         + ("dashed=1;dashPattern=6 4;" if n.dash else "")
                         + ("container=1;collapsible=0;" if n.kind == "group" else ""))
            cells.append(f'<mxCell id="{n.id}" value={quoteattr(self._html(n))} style="{style}" vertex="1" '
                         f'parent="{par}"><mxGeometry x="{n.x-px:.1f}" y="{n.y-py:.1f}" width="{n.w}" '
                         f'height="{n.h}" as="geometry"/></mxCell>')
        for i, e in enumerate(self.edges):
            path = self._path(e)
            st = (f"edgeStyle=none;rounded=0;html=1;strokeColor={e['color']};strokeWidth={e['width']};"
                  f"exitX={e['s'][0]};exitY={e['s'][1]};exitDx=0;exitDy=0;entryX={e['t'][0]};entryY={e['t'][1]};"
                  f"entryDx=0;entryDy=0;fontSize=11;fontColor={e['color']};labelBackgroundColor={self.bg};"
                  f"endArrow={'block' if e['arrow'] in ('end','both') else 'none'};endFill=1;endSize=6;"
                  f"startArrow={'block' if e['arrow'] in ('start','both') else 'none'};startFill=1;startSize=6;"
                  + ("dashed=1;dashPattern=5 4;" if e["dash"] else ""))
            pts = "".join(f'<mxPoint x="{x}" y="{y}"/>' for x, y in e["pts"])
            geo = (f'<mxGeometry relative="1" as="geometry">'
                   + (f'<Array as="points">{pts}</Array>' if pts else "") + '</mxGeometry>')
            val = quoteattr(e["label"] or "")
            cells.append(f'<mxCell id="e{i}" value={val} style="{st}" edge="1" parent="1" '
                         f'source="{e["src"]}" target="{e["tgt"]}">{geo}</mxCell>')
        model = (f'<mxGraphModel dx="{self.W}" dy="{self.H}" grid="1" gridSize="10" guides="1" tooltips="1" '
                 f'connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="{self.W}" '
                 f'pageHeight="{self.H}" math="0" shadow="0"><root>{"".join(cells)}</root></mxGraphModel>')
        return (f'<mxfile host="optimus-diagram-gen" type="device"><diagram id="{self.name}" '
                f'name="{self.name}">{model}</diagram></mxfile>')

    def svg(self):
        mx = self.mxfile()
        o = [f'<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" version="1.1" '
             f'width="{self.W}" height="{self.H}" viewBox="0 0 {self.W} {self.H}" content={quoteattr(mx)}>',
             '<defs><filter id="sh" x="-5%" y="-5%" width="110%" height="120%"><feDropShadow dx="0" dy="1.5" '
             'stdDeviation="2" flood-color="#0f1629" flood-opacity="0.10"/></filter></defs>',
             f'<rect width="{self.W}" height="{self.H}" rx="14" fill="{self.bg}"/>']
        colors = sorted({e["color"] for e in self.edges})
        mk = {c: f"m{i}" for i, c in enumerate(colors)}
        o.append("<defs>" + "".join(
            f'<marker id="{mk[c]}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" '
            f'orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="{c}"/></marker>' for c in colors) + "</defs>")
        def draw_node(n):
            o = []
            if n.kind == "text":
                return o
            elif n.kind == "cyl":
                r = 10
                da = ' stroke-dasharray="6 4"' if n.dash else ""
                o.append(f'<g filter="url(#sh)"><path d="M{n.x},{n.y+r} A{n.w/2},{r} 0 0 1 {n.x+n.w},{n.y+r} '
                         f'L{n.x+n.w},{n.y+n.h-r} A{n.w/2},{r} 0 0 1 {n.x},{n.y+n.h-r} Z" fill="{n.fill}" '
                         f'stroke="{n.stroke}" stroke-width="{n.sw}"{da}/>'
                         f'<path d="M{n.x},{n.y+r} A{n.w/2},{r} 0 0 0 {n.x+n.w},{n.y+r}" fill="none" '
                         f'stroke="{n.stroke}" stroke-width="{n.sw}"/></g>')
            else:
                da = ' stroke-dasharray="6 4"' if n.dash else ""
                flt = ' filter="url(#sh)"' if n.kind == "box" and n.fill not in ("none",) else ""
                o.append(f'<rect x="{n.x}" y="{n.y}" width="{n.w}" height="{n.h}" rx="{n.radius}" fill="{n.fill}" '
                         f'stroke="{n.stroke}" stroke-width="{n.sw}"{da}{flt}/>')
            if n.kind != "cyl":
                o += self._svg_lines(n)
            else:
                save = n.pad; n.pad = save + 8; o += self._svg_lines(n); n.pad = save
            return o
        for n in self.nodes:
            if n.kind == "group": o += draw_node(n)
        for e in self.edges:
            path = self._path(e)
            d = "M" + " L".join(f"{x:.1f},{y:.1f}" for x, y in path)
            da = ' stroke-dasharray="5 4"' if e["dash"] else ""
            me = f' marker-end="url(#{mk[e["color"]]})"' if e["arrow"] in ("end", "both") else ""
            ms = f' marker-start="url(#{mk[e["color"]]})"' if e["arrow"] in ("start", "both") else ""
            o.append(f'<path d="{d}" fill="none" stroke="{e["color"]}" stroke-width="{e["width"]}"{da}{me}{ms}/>')
            if e["label"]:
                mx_, my_ = e["lpos"] or self._mid(path)
                w = len(e["label"]) * 6.1 + 10
                o.append(f'<rect x="{mx_-w/2:.1f}" y="{my_-9:.1f}" width="{w:.1f}" height="18" rx="4" fill="{self.bg}"/>'
                         f'<text x="{mx_:.1f}" y="{my_+4:.1f}" font-family="{FONT}" font-size="11" '
                         f'fill="{e["color"]}" text-anchor="middle" font-weight="600">{escape(e["label"])}</text>')
        for n in self.nodes:
            if n.kind not in ("group", "text"): o += draw_node(n)
        # text-only nodes last so they sit above lines
        for n in self.nodes:
            if n.kind == "text": o += self._svg_lines(n)
        o.append("</svg>")
        return "\n".join(o)

    def save(self, folder):
        import os
        with open(os.path.join(folder, f"{self.name}.drawio.svg"), "w", encoding="utf-8") as f: f.write(self.svg())
        return os.path.join(folder, f"{self.name}.drawio.svg")

# convenience line builders
def T(t, size=12, weight=400, color="#0f1629", mono=False, caps=False):
    return dict(t=t, size=size, weight=weight, color=color, mono=mono, caps=caps)
