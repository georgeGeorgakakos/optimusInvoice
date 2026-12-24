#!/usr/bin/env python3
"""
layout_template.py — Template Studio: read line items with a confirmed layout
=============================================================================

A clerk confirms, on the page image, where each column of a supplier's invoice
starts and ends. This module

  1. suggests those columns for a new supplier          suggest_layout()
  2. finds which supplier an invoice belongs to (ΑΦΜ)    find_vats()
  3. reads the line items with a confirmed layout        read_with_template()
  4. plugs the result into the live extraction           apply_templates()

A layout is a list of side-by-side segments, as fractions of the page width:

    {"segments": [{"label": "code", "x0": 0.06, "x1": 0.17}, ...],
     "headings": {"code": "Κωδικός", ...},     # captured on confirmation
     "top": 0.31}                              # where the first line starts

Why edges and not centres: geometric_columns.py gives each word to the nearest
column CENTRE, so the first words of a long description can land in the code
column. With edges each word goes where it is printed.

A result is `trusted` only when the invoice proves it:
  * every line has quantity, price and net, and quantity × price (minus the
    line discount) equals the net amount, and
  * the sum of the lines is printed somewhere else on the invoice.
If not, the caller keeps the normal extraction. A template can therefore never
make an invoice worse by misreading numbers. (It cannot notice a wrong product
code or description: nothing on the page contradicts those.)

Digital PDFs only: scans have no word positions.
Dependencies: pdfplumber + geometric_columns.py (same folder).
"""

from __future__ import annotations

import io
import itertools
import logging
import re
from typing import Any, Dict, List, Optional, Tuple

import geometric_columns as gc

log = logging.getLogger("layout_template")

LABELS = ("ignore", "code", "description", "quantity", "unit", "unit_price",
          "discount", "discount_amount", "net_amount", "vat_percent")
REQUIRED = ("description", "quantity", "unit_price", "net_amount")
MAX_PAGES = 10

EU_PREFIXES = {"AT", "BE", "BG", "CY", "CZ", "DE", "DK", "EE", "ES", "FI", "FR",
               "HR", "HU", "IE", "IT", "LT", "LU", "LV", "MT", "NL", "PL", "PT",
               "RO", "SE", "SI", "SK"}


# ── Numbers ───────────────────────────────────────────────────────────────────
def _numbers(text: str) -> List[float]:
    """Possible readings of a printed number, most likely first.

    "12,000" is twelve on many Greek invoices (three decimals) and twelve
    thousand on others. Both readings are returned; the arithmetic decides.
    """
    base = gc.parse_number(text)
    if base is None:
        return []
    out = [base]
    s = re.sub(r"[€$£¥%\s]", "", text)
    if re.fullmatch(r"-?\d{1,3}[.,]\d{3}", s):
        alt = float(s.replace(",", "."))
        if alt != base:
            out.append(alt)
    return out


def _reconcile(q: List[float], p: List[float], n: List[float],
               disc: float = 0.0, off: float = 0.0) -> Tuple[Optional[Tuple[float, float, float]], bool]:
    """Pick the readings that satisfy q × p × (1 − disc%) − off€ = net."""
    best, best_err = None, None
    for a, b, c in itertools.product(q, p, n):
        err = abs(a * b * (1 - disc / 100.0) - off - c)
        if best_err is None or err < best_err - 1e-9:
            best, best_err = (a, b, c), err
    if best is None:
        return None, False
    return best, best_err <= max(0.02, abs(best[2]) * 0.001)


# ── Words and rows ────────────────────────────────────────────────────────────
def _rows(page) -> List[List[dict]]:
    words = page.extract_words(x_tolerance=2, y_tolerance=3, keep_blank_chars=False)
    for w in words:
        w["text"] = w["text"].replace("\x00", "")
    rows = gc._cluster_rows([w for w in words if w["text"].strip()], 4.0)
    rows = [sorted(r, key=lambda w: w["x0"]) for r in rows]
    return sorted(rows, key=_mid)


def _mid(row: List[dict]) -> float:
    return sum((w["top"] + w["bottom"]) / 2 for w in row) / len(row)


def _height(row: List[dict]) -> float:
    return max(w["bottom"] - w["top"] for w in row)


def _segment_of(word: dict, segments: List[dict], width: float) -> Optional[int]:
    best, best_overlap = None, 0.0
    for i, s in enumerate(segments):
        overlap = min(word["x1"], s["x1"] * width) - max(word["x0"], s["x0"] * width)
        if overlap > best_overlap:
            best, best_overlap = i, overlap
    return best


def _cells(row: List[dict], segments: List[dict], width: float) -> Tuple[Dict[str, str], bool]:
    """({label: text}, True when a word lies outside every used column)."""
    cells: Dict[str, List[str]] = {}
    outside = False
    for w in row:
        i = _segment_of(w, segments, width)
        if i is None or segments[i]["label"] == "ignore":
            outside = True
        else:
            cells.setdefault(segments[i]["label"], []).append(w["text"])
    return {k: " ".join(v) for k, v in cells.items()}, outside


def _is_stop(row: List[dict]) -> bool:
    text = gc._norm(" ".join(w["text"] for w in row))
    return any(s in text for s in gc.STOP_TOKENS)


# ── Template checks ───────────────────────────────────────────────────────────
def layout_problems(template: Dict[str, Any]) -> List[str]:
    segs = template.get("segments") or []
    used = [s.get("label") for s in segs if s.get("label") != "ignore"]
    problems = []
    names = {"description": "Description", "quantity": "Quantity",
             "unit_price": "Unit price", "net_amount": "Net amount"}
    for label in REQUIRED:
        if label not in used:
            problems.append(f"Mark the {names[label]} column")
    for label in sorted({l for l in used if used.count(l) > 1}):
        problems.append(f"Two columns are marked as {str(label).replace('_', ' ')}")
    if any(s.get("label") not in LABELS for s in segs):
        problems.append("Unknown column type")
    prev = 0.0
    for s in segs:
        if not (prev - 1e-6 <= s["x0"] < s["x1"] <= 1.0 + 1e-6):
            problems.append("Column edges overlap or leave the page")
            break
        prev = s["x1"]
    return problems


def capture_headings(page, segments: List[dict], top: float) -> Dict[str, str]:
    """Text printed in each column on the row just above the first line."""
    above = [r for r in _rows(page) if _mid(r) < top * page.height]
    if not above or top * page.height - _mid(above[-1]) > 60:
        return {}
    cells, _ = _cells(above[-1], segments, page.width)
    return cells


# ── Reading ───────────────────────────────────────────────────────────────────
def _first_line(rows: List[List[dict]], template: Dict[str, Any], page,
                first_page: bool) -> int:
    """Index of the first row under the headings."""
    headings = {k: gc._norm(v) for k, v in (template.get("headings") or {}).items() if gc._norm(v)}
    if headings:
        need = min(2, len(headings))
        for i, row in enumerate(rows):
            cells, _ = _cells(row, template["segments"], page.width)
            if sum(gc._norm(cells.get(k, "")) == v for k, v in headings.items()) >= need:
                return i + 1
    if first_page:
        limit = float(template.get("top") or 0) * page.height
        return next((i for i, r in enumerate(rows) if _mid(r) >= limit), len(rows))
    return 0        # continuation page without repeated headings


def _group_descriptions(body: List[dict], only_text) -> bool:
    """
    A description can wrap below its numbers, or be centred with lines above and
    below them. The lines of one cell are evenly spaced and the step to the next
    cell is larger, so they form blocks. With one block per line, this sets "owner"
    on the text rows and returns True.
    """
    lines = [b for b in body if b["line"]]
    texts = [b for b in body if only_text(b) or (b["line"] and b["cells"].get("description"))]
    if not lines or len(texts) == sum(b["line"] for b in texts):
        return False
    gaps = [_mid(b["row"]) - _mid(a["row"]) for a, b in zip(texts, texts[1:])]
    step = 1.35 * min(gaps) if gaps else 0
    blocks: List[List[dict]] = [[texts[0]]]
    for b, gap in zip(texts[1:], gaps):
        blocks[-1].append(b) if gap <= step else blocks.append([b])
    if len(blocks) != len(lines):
        return False
    for block, line in zip(blocks, lines):
        reach = _height(line["row"])
        if not _mid(block[0]["row"]) - reach <= _mid(line["row"]) <= _mid(block[-1]["row"]) + reach:
            return False
    for block, line in zip(blocks, lines):
        for b in block:
            if b is not line:
                b["owner"] = line
    return True


def _read_page(page, template: Dict[str, Any], first_page: bool):
    """→ (items, numbers printed outside the item rows, bottom of the last item,
    description rows that belong to no line)"""
    segments = template["segments"]
    rows = _rows(page)
    start = _first_line(rows, template, page, first_page)
    items: List[dict] = []
    other: List[float] = []

    def leave(row):
        for w in row:
            other.extend(_numbers(w["text"]))

    for row in rows[:start]:
        leave(row)
    # Lines first: rows with at least two of quantity, price and net.
    body: List[dict] = []
    for k, row in enumerate(rows[start:], start):
        cells, outside = _cells(row, segments, page.width)
        q = _numbers(cells.get("quantity", ""))
        p = _numbers(cells.get("unit_price", ""))
        n = _numbers(cells.get("net_amount", ""))
        present = sum(bool(v) for v in (q, p, n))
        disc = (_numbers(cells.get("discount", "")) or [0.0])[0]
        off = (_numbers(cells.get("discount_amount", "")) or [0.0])[0]
        best, ok = _reconcile(q, p, n, disc, off) if present == 3 else (None, False)
        if _is_stop(row) and not ok:
            for rest in rows[k:]:
                leave(rest)
            break
        body.append({"row": row, "cells": cells, "outside": outside, "q": q, "p": p, "n": n,
                     "disc": disc, "off": off, "best": best, "ok": ok, "line": present >= 2})

    def only_text(b):
        return not b["line"] and not b["outside"] and set(b["cells"]) == {"description"}

    grouped = _group_descriptions(body, only_text)
    last, loose = None, 0
    for b in body:
        row, cells = b["row"], b["cells"]
        if not b["line"]:
            if b.get("owner") is not None:
                continue                    # already part of a line
            close = last is not None and _mid(row) - _mid(last) <= 2.0 * _height(last)
            if items and close and only_text(b):
                # second line of a wrapped description
                items[-1]["description"] = f"{items[-1]['description']} {cells['description']}".strip()
                last = row
            else:
                loose += only_text(b)
                leave(row)
            continue
        best, disc = b["best"], b["disc"]
        if b["off"] and best and best[0] * best[1]:
            disc = round(100 * b["off"] / (best[0] * best[1]), 4)   # the app stores a percentage
        vat = (_numbers(cells.get("vat_percent", "")) or [None])[0]
        parts = [cells.get("description", "")]
        if grouped:
            parts = [o["cells"]["description"] for o in body
                     if (o is b or o.get("owner") is b) and o["cells"].get("description")]
        items.append({
            "supplierCode": cells.get("code", ""),
            "description": " ".join(parts).strip(),
            "quantity": best[0] if best else (b["q"] or [None])[0],
            "unit": cells.get("unit") or None,
            "unitPrice": best[1] if best else (b["p"] or [None])[0],
            "discount1": disc or None,
            "totalPrice": best[2] if best else (b["n"] or [None])[0],
            "vatRate": vat if vat is not None and 0 <= vat <= 100 else None,
            "ok": b["ok"],
        })
        last = row
    bottom = max((w["bottom"] for b in body if b["line"] or b.get("owner") for w in b["row"]), default=0.0)
    return items, other, bottom, loose


def read_with_template(pdf, template: Dict[str, Any]) -> Dict[str, Any]:
    """Read every page of an open pdfplumber PDF."""
    problems = layout_problems(template)
    if problems:
        return {"items": [], "trusted": False, "reasons": problems, "sum": 0.0}

    items: List[dict] = []
    other: List[float] = []
    bottom = 0.0            # end of the lines on the last page
    loose = 0
    for i, page in enumerate(pdf.pages[:MAX_PAGES]):
        got, rest, low, stray = _read_page(page, template, first_page=(i == 0))
        items.extend(got)
        bottom = low
        loose += stray
        other.extend(rest)

    if not items:
        return {"items": [], "trusted": False, "sum": 0.0,
                "reasons": ["No lines found under the headings"]}

    reasons = []
    bad = [i + 1 for i, it in enumerate(items) if not it["ok"]]
    if bad:
        reasons.append("Quantity × price does not give the net amount on line "
                       + ", ".join(map(str, bad[:5])) + ("…" if len(bad) > 5 else ""))
    if loose:
        reasons.append("Part of a description could not be matched to its line")
    if any(len(it["description"].strip()) < 2 for it in items):
        reasons.append("A line has no description")
    total = round(sum(it["totalPrice"] or 0.0 for it in items), 2)
    if not any(abs(v - total) <= 0.02 for v in other):
        shown = f"{total:,.2f}".replace(",", " ").replace(".", ",").replace(" ", ".")
        reasons.append(f"The lines add up to {shown}, which is not printed on the invoice")
    return {"items": items, "trusted": not reasons, "reasons": reasons, "sum": total, "bottom": bottom}


# ── Suggesting a layout ───────────────────────────────────────────────────────
def _default_layout() -> Dict[str, Any]:
    edges = [0.06, 0.18, 0.55, 0.67, 0.80, 0.94]
    labels = ["code", "description", "quantity", "unit_price", "net_amount"]
    return {"segments": [{"label": l, "x0": edges[i], "x1": edges[i + 1]}
                         for i, l in enumerate(labels)],
            "top": 0.35, "detected": False}


def _line_height(rows: List[List[dict]]) -> float:
    heights = sorted(w["bottom"] - w["top"] for r in rows for w in r)
    return heights[len(heights) // 2] if heights else 9.0


def _heading_row(rows: List[List[dict]], first: int) -> Optional[int]:
    """The row above the first line with the most known column names."""
    best, score = None, 1
    for i in range(first - 1, -1, -1):
        if _mid(rows[first]) - _mid(rows[i]) > 90:
            break
        names = {gc._best_label(w["text"]) for w in rows[i]} - {None}
        if len(names) > score:
            best, score = i, len(names)
    if best is None and first and _mid(rows[first]) - _mid(rows[first - 1]) < 60:
        best = first - 1
    return best


def _find_table(rows: List[List[dict]]) -> Tuple[List[List[dict]], Optional[int], int]:
    """
    (rows with numbers, index of the first, index of the end) of the lines.

    An address with a street number, a postcode and a phone also has three numbers.
    So the table is the block under the row with the most column headings, not the
    first block with numbers.
    """
    names = [{gc._best_label(w["text"]) for w in r} - {None} for r in rows]
    heads = [i for i, n in enumerate(names) if len(n) >= 3]
    for head in sorted(heads, key=lambda i: (-len(names[i]), i)):
        grid, first, stop = _table_rows(rows, head + 1)
        if grid and _mid(rows[first]) - _mid(rows[head]) <= 90:
            return grid, first, stop
    return _table_rows(rows, 0)


def _table_rows(rows: List[List[dict]], begin: int) -> Tuple[List[List[dict]], Optional[int], int]:
    grid, first, stop = [], None, len(rows)
    for i, row in enumerate(rows[begin:], begin):
        nums = [w for w in row if gc.parse_number(w["text"]) is not None]
        text = any(re.search(r"[^\W\d_]{2,}", w["text"]) for w in row)
        if _is_stop(row):
            if grid:
                stop = i
                break
        # A description that wraps can leave a row with only its numbers.
        elif (len(nums) >= 3 and text) or len(nums) >= 5:
            first = i if first is None else first
            grid.append(row)
    return grid, first, stop


def suggest_layout(page) -> Dict[str, Any]:
    """Find the columns of an unknown layout from the white space between them."""
    rows = _rows(page)
    grid, first, stop = _find_table(rows)
    if not grid:
        return _default_layout()

    head_at = _heading_row(rows, first)
    head = rows[head_at] if head_at is not None else None
    # Text rows between the numbers belong to the description column.
    begin = head_at + 1 if head_at is not None else first
    reach = 5 * _line_height(rows)
    beside = [r for r in rows[begin:stop] if all(r is not g for g in grid)
              and min(abs(_mid(r) - _mid(g)) for g in grid) <= reach
              and not any(gc.parse_number(w["text"]) is not None for w in r)]

    spans: List[List[float]] = []
    for x0, x1 in sorted((w["x0"], w["x1"]) for row in grid + beside for w in row):
        if spans and x0 - spans[-1][1] < 4.0:
            spans[-1][1] = max(spans[-1][1], x1)
        else:
            spans.append([x0, x1])

    # Give each heading word to the column under it. A heading over nothing is a
    # column that this invoice leaves empty.
    names = [[] for _ in spans]
    wide = [list(s) for s in spans]
    previous, extra = None, []
    for w in head or []:
        over = [min(w["x1"], s[1]) - max(w["x0"], s[0]) for s in spans]
        i = max(range(len(spans)), key=lambda n: over[n]) if spans else 0
        if spans and over[i] > 0:
            target = (names[i], wide[i])
        elif previous and w["x0"] - previous[1][1] < 6:
            target = previous
        else:
            extra.append(([], [w["x0"], w["x1"]]))
            target = extra[-1]
        target[0].append(w["text"])
        target[1][0], target[1][1] = min(target[1][0], w["x0"]), max(target[1][1], w["x1"])
        previous = target
    # (outer width with heading, width of the printed values, heading)
    cols = sorted([(wide[i], spans[i], " ".join(names[i])) for i in range(len(spans))]
                  + [(x, x, " ".join(n)) for n, x in extra], key=lambda c: c[1][0])
    if len(cols) < 4:
        return _default_layout()

    k = len(cols)
    names = [c[2] for c in cols]
    spans = [c[1] for c in cols]
    edges = [max(0.0, cols[0][0][0] - 4)]
    for a, b in zip(cols, cols[1:]):
        lo, hi = (a[0][1], b[0][0]) if a[0][1] < b[0][0] else (a[1][1], b[1][0])
        edges.append((lo + hi) / 2)
    edges.append(min(float(page.width), cols[-1][0][1] + 4))
    segs = [{"label": "ignore", "x0": edges[i] / page.width, "x1": edges[i + 1] / page.width}
            for i in range(k)]
    # "ΤΙΜΗ / ΜΟΝ." on two lines: the upper words count for the name of the column too.
    over = rows[head_at - 1] if head_at else []
    if over and _mid(head) - _mid(over) <= 1.8 * _height(head) and all(gc.parse_number(w["text"]) is None for w in over):
        for w in reversed(over):
            i = _segment_of(w, segs, page.width)
            if i is not None:
                names[i] = f"{w['text']} {names[i]}".strip()
    known = [gc._best_label(n) if n else None for n in names]
    known = ["discount_amount" if l == "discount" and "€" in n else l for l, n in zip(known, names)]

    texts = [[""] * k for _ in grid]
    for r, row in enumerate(grid):
        for w in row:
            i = _segment_of(w, segs, page.width)
            if i is not None:
                texts[r][i] = f"{texts[r][i]} {w['text']}".strip()
    numeric = [i for i in range(k)
               if sum(gc.parse_number(t[i]) is not None for t in texts) >= 0.8 * len(texts)]

    # "ΤΙΜΗ ΜΟΝ." over amounts is the price of one unit, not the unit.
    known = ["unit_price" if l == "unit" and i in numeric else l for i, l in enumerate(known)]

    # 1. The arithmetic names three columns: quantity × price = net. Where more
    #    than one trio fits (a line number of 1, say), the headings decide.
    best, hits, score = None, 0, 0.0
    for a, b, c in itertools.permutations(numeric, 3):
        if a > b or c < a:
            continue
        ok = sum(_reconcile(_numbers(t[a]), _numbers(t[b]), _numbers(t[c]))[1] for t in texts)
        agree = sum(known[i] == l for i, l in ((a, "quantity"), (b, "unit_price"), (c, "net_amount")))
        # List price and price after discount can both fit: take the one nearer to the net.
        points = ok + 0.1 * agree + 0.001 * b
        if ok and points > score:
            best, hits, score = (a, b, c), ok, points
    used = set()

    def put(i: int, label: str):
        segs[i]["label"] = label
        used.add(label)

    if best and hits >= 0.8 * len(texts):
        put(best[0], "quantity"); put(best[1], "unit_price"); put(best[2], "net_amount")

    # 2. Printed headings name the rest.
    amounts = ("quantity", "unit_price", "net_amount", "discount", "discount_amount", "vat_percent")
    for i, label in enumerate(known):
        if segs[i]["label"] == "ignore" and label in LABELS and label not in used:
            if (i in numeric) if label in amounts else (label == "code" or i not in numeric):
                put(i, label)

    # 3. Shape: the widest text column is the description, a short one the code.
    free = [i for i in range(k) if segs[i]["label"] == "ignore"]
    if "description" not in used:
        wordy = [i for i in free if i not in numeric]
        if wordy:
            put(max(wordy, key=lambda i: spans[i][1] - spans[i][0]), "description")
    if "code" not in used:
        desc = next((i for i in range(k) if segs[i]["label"] == "description"), 0)
        for i in range(desc):
            vals = [t[i] for t in texts]
            if segs[i]["label"] == "ignore" and all(v and " " not in v for v in vals) \
                    and any(len(v) >= 3 for v in vals):
                put(i, "code")
                break

    start = min(w["top"] for r in [grid[0]] + beside for w in r)
    above = max(w["bottom"] for w in head) if head else start - 6
    top = (above + start) / 2 / page.height
    for s in segs:
        s["x0"], s["x1"] = round(s["x0"], 4), round(s["x1"], 4)
    return {"segments": segs, "top": round(top, 4), "detected": True}


# ── Supplier recognition ──────────────────────────────────────────────────────
def _valid_afm(d: str) -> bool:
    if len(d) != 9 or d == "000000000":
        return False
    s = sum(int(d[i]) * 2 ** (8 - i) for i in range(8))
    return s % 11 % 10 == int(d[8])


def normalise_vat(vat: str) -> str:
    v = re.sub(r"[\s.\-]", "", (vat or "").upper())
    return v[2:] if v[:2] in ("EL", "GR") else v


def find_vats(text: str) -> List[str]:
    """Greek ΑΦΜ (checksum verified) and EU VAT numbers, in reading order."""
    found: List[str] = []
    for m in re.finditer(r"(?<![\dA-Za-z])([A-Z]{2})?\s?(\d{8,12})(?!\d)", text or ""):
        prefix, digits = m.group(1), m.group(2)
        if prefix in EU_PREFIXES:
            vat = prefix + digits
        elif _valid_afm(digits):
            vat = digits
        else:
            continue
        if vat not in found:
            found.append(vat)
    return found


def _pdf_text(pdf) -> str:
    return "\n".join((p.extract_text() or "") for p in pdf.pages[:MAX_PAGES]).replace("\x00", "")


def supplier_vats(text: str) -> List[str]:
    """find_vats() without the receiving company's own numbers."""
    vats = find_vats(text)
    try:
        from client_profile import get_client_profile
        profile = get_client_profile()
        vats = [v for v in vats if not profile.is_client_vat(v)]
    except Exception as exc:  # no profile configured: keep all
        log.debug("client profile not used: %s", exc)
    return vats


# ── Live extraction ───────────────────────────────────────────────────────────
def apply_templates(pdf_bytes: bytes, invoice: Dict[str, Any],
                    templates: List[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    """
    Replace invoice["lineItems"] when a confirmed template fits this supplier.

    Returns None when no template matches, otherwise
    {"id", "vat", "used", "lines", "reasons"}. Never raises.
    """
    if not templates:
        return None
    try:
        import pdfplumber
        by_vat = {normalise_vat(t.get("vat", "")): t for t in templates}
        with pdfplumber.open(io.BytesIO(pdf_bytes)) as pdf:
            matches = [by_vat[v] for v in supplier_vats(_pdf_text(pdf)) if v in by_vat]
            if not matches:
                return None
            tried = [(t, read_with_template(pdf, t)) for t in matches]
    except Exception as exc:
        log.warning("[Template] skipped: %s", exc)
        return None

    template, res = next(((t, r) for t, r in tried if r["trusted"]), tried[0])
    info = {"id": template.get("id"), "vat": normalise_vat(template.get("vat", "")),
            "used": res["trusted"], "lines": len(res["items"]), "reasons": res["reasons"]}
    if not res["trusted"]:
        log.info("[Template] %s not used: %s", info["vat"], "; ".join(res["reasons"]))
        return info

    old = [li for li in (invoice.get("lineItems") or []) if isinstance(li, dict)]
    rates = {li.get("vatRate") for li in old if li.get("vatRate") is not None}
    new = []
    for i, it in enumerate(res["items"]):
        it = {k: v for k, v in it.items() if k != "ok"}
        if it["vatRate"] is None:           # no VAT column: keep what was extracted
            if len(old) == len(res["items"]):
                it["vatRate"] = old[i].get("vatRate")
            elif len(rates) == 1:
                it["vatRate"] = next(iter(rates))
        it["currency"] = invoice.get("currency")
        new.append(it)
    invoice["lineItems"] = new
    if invoice.get("_validation_issues"):   # was about the replaced lines
        invoice["_validation_issues"] = [
            s for s in invoice["_validation_issues"] if not str(s).startswith("sum(lineItems")]
    log.info("[Template] %s: %d lines read by template", info["vat"], len(new))
    return info
