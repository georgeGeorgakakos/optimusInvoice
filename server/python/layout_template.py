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
import reading_knowledge as kn

log = logging.getLogger("layout_template")

LABELS = ("ignore", "code", "description", "quantity", "unit", "unit_price",
          "discount", "discount_amount", "net_amount", "vat_percent")
REQUIRED = ("description", "quantity", "unit_price", "net_amount")

# What one line means: which numbers are printed, and whether they include VAT.
#   unit          quantity × price = net amount                      (most invoices)
#   amount        only a net amount                                  (bills, services)
#   gross         quantity × price = amount that includes VAT        (retail)
#   gross_amount  only an amount that includes VAT
# With "gross" the price and amount columns hold the printed values, and the items
# that are returned have the net ones, which the app and the ERP need.
LINES = ("unit", "amount", "gross", "gross_amount")
AMOUNT_ONLY = ("amount", "gross_amount")
GROSS = ("gross", "gross_amount")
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
    base = kn.number(text)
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


def _mended(q: List[float], p: List[float], n: List[float], disc: float, off: float) -> Optional[Tuple[float, float, float]]:
    """
    OCR read one digit wrong: 36 × 2,15 = 99,00 can only be 36 × 2,75. The two other numbers give the
    right one. Only when exactly one digit of one number explains it; the total has to agree as well.
    """
    keep, found = 1 - disc / 100.0, set()

    def one_digit(a: float, b: float) -> bool:
        for places in (2, 3, 4):
            x, y = f"{a:.{places}f}", f"{b:.{places}f}"
            if abs(float(y) - b) < 1e-9 and abs(float(x) - a) < 1e-9:
                return len(x) == len(y) and sum(c != d for c, d in zip(x, y)) == 1
        return False
    for a, b, c in itertools.product(q[:1], p[:1], n[:1]):
        if a and keep:
            x = round((c + off) / (a * keep), 2)
            if one_digit(b, x) and abs(a * x * keep - off - c) <= 0.02:
                found.add((a, x, c))
        if b and keep:
            x = round((c + off) / (b * keep), 2)
            if one_digit(a, x) and abs(x * b * keep - off - c) <= 0.02:
                found.add((x, b, c))
        x = round(a * b * keep - off, 2)
        if one_digit(c, x):
            found.add((a, b, x))
    return found.pop() if len(found) == 1 else None


def _second(page, row: List[dict], segments: List[dict], cells: Dict[str, str], disc: float, off: float):
    """
    Small print: "2,75" was read as "215". The numbers of this line are read again, enlarged. Only one
    combination of the two readings may agree, and later the lines still have to give the printed total.
    """
    import scan_text
    read: Dict[str, List[float]] = {}
    for label in ("quantity", "unit_price", "net_amount"):
        own = [w for w in row if (i := _segment_of(w, segments, page.width)) is not None and segments[i]["label"] == label]
        if not own:
            return None
        box = {"x0": min(w["x0"] for w in own), "x1": max(w["x1"] for w in own), "y0": min(w["top"] for w in own) - 1, "y1": max(w["bottom"] for w in own) + 1}
        again, first = scan_text.read_box(page, box), cells.get(label, "")
        # A price of three digits without a comma: the second reading counts alone, if it has one.
        texts = [again] if label != "quantity" and _no_comma(first) and _numbers(again) and not _no_comma(again) else [first, again]
        read[label] = list(dict.fromkeys(v for t in texts for v in _numbers(t)[:1]))
    found = set()
    for q, p, n in itertools.product(*(read[k] for k in ("quantity", "unit_price", "net_amount"))):
        best, ok = _reconcile([q], [p], [n], disc, off)
        if ok:
            found.add(best)
    return found.pop() if len(found) == 1 else None


def _no_comma(text: str) -> bool:
    return bool(re.fullmatch(r"\W*\d{3,}\W*", text or ""))


def _missed(page, row: List[dict], segments: List[dict], q: List[float], p: List[float], n: List[float], disc: float, off: float):
    """
    OCR often misses a digit that stands alone, and "1" is the most common quantity. So the empty cell is
    read again, enlarged. When that gives nothing, price and net amount give a quantity of one digit, but
    only if exactly one sign is printed there.
    """
    import scan_text
    label = "quantity" if not q else "unit_price" if not p else "net_amount"
    s = next((s for s in segments if s["label"] == label), None)
    if s is None:
        return None
    box = {"x0": s["x0"] * page.width + 1, "x1": s["x1"] * page.width - 1, "y0": min(w["top"] for w in row) - 1, "y1": max(w["bottom"] for w in row) + 1}
    seen = _numbers(scan_text.read_box(page, box))[:1]
    if seen:
        best, ok = _reconcile(q or seen, p or seen, n or seen, disc, off)
        if ok:
            return best
    keep = 1 - disc / 100.0
    if label == "quantity" and p[0] and keep:
        x = round((n[0] + off) / (p[0] * keep))
        if 1 <= x <= 9 and abs(x * p[0] * keep - off - n[0]) <= 0.01 and scan_text.one_sign(page, box):
            return float(x), p[0], n[0]
    return None


def from_ocr(page) -> bool:
    """The text of this page was written by scan_text.py."""
    return bool(page.chars) and str(page.chars[0].get("fontname", "")).endswith("Behind")


def rate_of(text: str) -> Optional[float]:
    """The VAT rate in a cell. "0%[1]" is 0% with a footnote, not 1."""
    m = re.search(r"(\d{1,3}(?:[.,]\d+)?)\s*%", text or "")
    found = _numbers(m.group(1) if m else text or "")
    return found[0] if found and 0 <= found[0] <= 100 else None


def clean(text: str) -> str:
    """
    Some programs (Stripe's invoices, for one) save "-", ":" and "[" as an empty
    character. Between letters and digits it was a dash: "UP6BUX9I-0015". In a word
    without digits it can be a joined "fi", so there it is only removed.
    """
    if "\x00" not in text:
        return text
    return " ".join(re.sub(r"(?<=[^\W_])\x00(?=[^\W_])", "-" if re.search(r"\d", part) else "", part).replace("\x00", "")
                    for part in text.split(" "))


# ── Words and rows ────────────────────────────────────────────────────────────
def _rows(page) -> List[List[dict]]:
    words = page.extract_words(x_tolerance=2, y_tolerance=3, keep_blank_chars=False)
    for w in words:
        w["text"] = clean(w["text"])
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
    return any(s in text for s in gc.STOP_TOKENS) or re.match(r"(subtotal|sub total|amount due|total (excluding|due))\b", text) is not None


# ── Template checks ───────────────────────────────────────────────────────────
def layout_problems(template: Dict[str, Any]) -> List[str]:
    segs = template.get("segments") or []
    used = [s.get("label") for s in segs if s.get("label") != "ignore"]
    problems = []
    names = {"description": "Description", "quantity": "Quantity",
             "unit_price": "Unit price", "net_amount": "Net amount"}
    amount_only = template.get("lines") in AMOUNT_ONLY
    for label in REQUIRED:
        if label not in used and not (amount_only and label in ("quantity", "unit_price")):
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


def _group_descriptions(body: List[dict], only_text, ocr: bool = False) -> bool:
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
    if ocr and 1 < len(lines) <= len(gaps):
        # The words of a scan don't stand exactly on their line. The widest gaps are the borders, if they are clearly wider.
        wide = sorted(gaps, reverse=True)
        if wide[len(lines) - 2] > 1.3 * wide[len(lines) - 1]:
            step = wide[len(lines) - 1]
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
    amount_only = template.get("lines") in AMOUNT_ONLY
    rows = _rows(page)
    start = _first_line(rows, template, page, first_page)
    items: List[dict] = []
    other: List[float] = []
    ocr = from_ocr(page)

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
        if present == 3 and ocr and not amount_only and (not ok or _no_comma(cells["unit_price"]) or _no_comma(cells["net_amount"])):
            second = _second(page, row, segments, cells, disc, off)
            if second:
                best, ok = second, True
        if present == 3 and not ok and ocr:
            # "Έκπτ. (€)" is often read as "(ε)", so a discount in euro looks like one in percent. The amounts tell.
            euro = _reconcile(q, p, n, 0.0, disc) if disc and not off else (None, False)
            mended = euro[0] if euro[1] else _mended(q, p, n, disc, off)
            if euro[1]:
                disc, off = 0.0, disc
            if mended:
                best, ok = mended, True
        if present == 2 and ocr and not amount_only and not _is_stop(row) and not _is_total(row, template):
            missed = _missed(page, row, segments, q, p, n, disc, off)
            if missed:
                best, ok = missed, True
        if amount_only:
            # Any row with a text and an amount is a line, so the totals need a clear end.
            if _is_total(row, template):
                for rest in rows[k:]:
                    leave(rest)
                break
            text = bool(re.search(r"[^\W\d_]{2,}", cells.get("description", "")))
            best, ok = ((1.0, n[0], n[0]), True) if n and text else (None, False)
            present = 3 if ok else 0
        if not ok and not amount_only and (_is_stop(row) or _is_total(row, template)):
            for rest in rows[k:]:
                leave(rest)
            break
        body.append({"row": row, "cells": cells, "outside": outside, "q": q, "p": p, "n": n,
                     "disc": disc, "off": off, "best": best, "ok": ok, "line": present >= 2})

    def only_text(b):
        return not b["line"] and not b["outside"] and set(b["cells"]) == {"description"}

    grouped = _group_descriptions(body, only_text, ocr)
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
        vat = rate_of(cells.get("vat_percent", ""))
        parts = [cells.get("description", "")]
        if grouped:
            parts = [o["cells"]["description"] for o in body
                     if (o is b or o.get("owner") is b) and o["cells"].get("description")]
        items.append({
            "supplierCode": cells.get("code", "") if re.search(r"[^\W_]", cells.get("code", "")) else "",     # "-" is no code
            "description": " ".join(parts).strip(),
            "quantity": best[0] if best else (b["q"] or [None])[0],
            "unit": cells.get("unit") or None,
            "unitPrice": best[1] if best else (b["p"] or [None])[0],
            "discount1": disc or None,
            "totalPrice": best[2] if best else (b["n"] or [None])[0],
            "vatRate": vat,
            "ok": b["ok"],
            "printed": {"quantity": None if amount_only else best and best[0], "price": None if amount_only else best and best[1],
                        "amount": best[2] if best else None},
        })
        last = row
    bottom = max((w["bottom"] for b in body if b["line"] or b.get("owner") for w in b["row"]), default=0.0)
    return items, other, bottom, loose


def _is_total(row: List[dict], template: Dict[str, Any]) -> bool:
    """A row of the totals: its words are a label that is known or was taught."""
    import template_fields as tf
    text = gc._norm(" ".join(w["text"] for w in row if kn.number(w["text"]) is None))
    keys = ("net_total", "vat_total", "grand_total", "payable", "withholding", "discount_total")
    taught = {gc._norm((f.get("label") or {}).get("text", "")) for f in template.get("fields") or [] if f.get("key") in keys}
    return bool(text) and (text in taught or any(text == w or (len(w) > 3 and text.startswith(w + " ")) for k in keys for w in tf.labels(k))
                           or _is_stop(row))


def _to_net(items: List[dict], totals: Dict[str, Optional[float]]) -> Optional[str]:
    """Lines whose printed amounts include VAT → net amounts. Returns a problem, or None."""
    net, vat = totals.get("net_total"), totals.get("vat_total")
    rate = None
    if net and vat is not None:
        import template_fields as tf
        rate = next((r for r in tf.VAT_RATES if abs(net * r / 100 - vat) <= max(0.02, 0.01 * len(items))), None)
    for it in items:
        r = it["vatRate"] if it["vatRate"] is not None else rate
        if r is None:
            return "The VAT rate of the lines is not known. Mark the VAT % column, or place net and VAT total"
        it["vatRate"] = r
        for k in ("unitPrice", "totalPrice"):
            if it[k] is not None:
                it[k] = it[k] / (1 + r / 100)
                if k == "totalPrice":
                    it["exact"] = it[k]
                it[k] = round(it[k], 4 if k == "unitPrice" else 2)
    return None


def _spread(items: List[dict], want: Optional[float]) -> None:
    """Rounding leaves a cent or two. They go to the lines that were rounded the most in the other direction."""
    exact = [it.pop("exact", it["totalPrice"] or 0) for it in items]
    if want is None or not items:
        return
    cents = round(100 * (want - sum(it["totalPrice"] or 0 for it in items)))
    if not cents or abs(cents) > len(items) + 1:
        return
    step = 1 if cents > 0 else -1
    order = sorted(range(len(items)), key=lambda i: -step * (exact[i] - (items[i]["totalPrice"] or 0)))
    for n in range(abs(cents)):
        it = items[order[n % len(order)]]
        it["totalPrice"] = round((it["totalPrice"] or 0) + step * 0.01, 2)


def read_with_template(pdf, template: Dict[str, Any], totals: Optional[Dict[str, Optional[float]]] = None) -> Dict[str, Any]:
    """
    Read every page of an open pdfplumber PDF. `totals`: the values of the total
    fields, needed for lines that include VAT and for a discount on the whole invoice.
    """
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
    total = round(sum(it["totalPrice"] or 0.0 for it in items), 2)      # as printed on the lines
    totals = totals or {}
    kind = template.get("lines") or "unit"
    net, cut = totals.get("net_total"), totals.get("discount_total")
    printed = any(abs(v - total) <= 0.02 for v in other)
    if kind in GROSS:
        problem = _to_net(items, totals)
        if problem:
            reasons.append(problem)
        cut = cut / (1 + (items[0]["vatRate"] or 0) / 100) if cut and not problem else cut
    if cut and net and not reasons:
        # A discount on the whole invoice belongs to every line in the same share.
        before = sum(it["totalPrice"] or 0 for it in items)
        if abs(before - abs(cut) - net) <= 0.02 + 0.01 * len(items):
            keep = net / before if before else 1
            for it in items:
                it["discount1"] = round(100 - (100 - (it["discount1"] or 0)) * keep, 4)
                it["exact"] = it.get("exact", it["totalPrice"] or 0) * keep
                it["totalPrice"] = round(it["exact"], 2)
            printed = True
    if kind in GROSS or cut:
        _spread(items, net)
    for it in items:
        it.pop("exact", None)
    if kind in GROSS or cut:
        if printed and not reasons:
            total = round(sum(it["totalPrice"] or 0.0 for it in items), 2)
    if not printed and not any(abs(v - total) <= 0.02 for v in other):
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
        names = {kn.heading(w["text"]) for w in rows[i]} - {None}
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
    names = [{kn.heading(w["text"]) for w in r} - {None} for r in rows]
    heads = [i for i, n in enumerate(names) if len(n) >= 3]
    for head in sorted(heads, key=lambda i: (-len(names[i]), i)):
        grid, first, stop = _table_rows(rows, head + 1)
        if grid and _mid(rows[first]) - _mid(rows[head]) <= 90:
            return grid, first, stop
    return _table_rows(rows, 0)


def _number_columns(row: List[dict]) -> int:
    """How many separate places of a row have a number. "Nov 30-Dec 31, 2026" is one."""
    groups: List[List[dict]] = []
    for w in row:
        if groups and w["x0"] - groups[-1][-1]["x1"] <= 0.45 * (w["bottom"] - w["top"]):
            groups[-1].append(w)
        else:
            groups.append([w])
    return sum(any(kn.number(w["text"]) is not None for w in g) for g in groups)


def _table_rows(rows: List[List[dict]], begin: int) -> Tuple[List[List[dict]], Optional[int], int]:
    """Rows whose numbers stand apart. Where columns touch, any row with enough numbers."""
    apart = _table_rows_by(rows, begin, _number_columns)
    return apart if apart[0] else _table_rows_by(
        rows, begin, lambda row: sum(kn.number(w["text"]) is not None for w in row))


def _table_rows_by(rows: List[List[dict]], begin: int, count) -> Tuple[List[List[dict]], Optional[int], int]:
    grid, first, stop = [], None, len(rows)
    for i, row in enumerate(rows[begin:], begin):
        nums = count(row)
        text = any(re.search(r"[^\W\d_]{2,}", w["text"]) for w in row)
        if _is_stop(row) or (grid and _is_total(row, {})):
            if grid:
                stop = i
                break
        # A description that wraps can leave a row with only its numbers.
        elif (nums >= 3 and text) or nums >= 5:
            first = i if first is None else first
            grid.append(row)
    return grid, first, stop


def _amount_table(page, rows: List[List[dict]]) -> Dict[str, Any]:
    """A table with only descriptions and amounts, as on bills: found by its headings."""
    for i, row in enumerate(rows):
        heads = [(w, kn.heading(w["text"])) for w in row]
        texts = [w for w, l in heads if l == "description"]
        sums = [w for w, l in heads if l in ("net_amount", "unit_price")]
        if not texts or not sums or texts[0]["x0"] > sums[-1]["x0"] or len(row) > 6:
            continue
        amount = sums[-1]
        # Rows under it that start with words and end with an amount under the heading.
        lines = []
        for r in rows[i + 1:i + 40]:
            if _is_total(r, {}):
                break
            last = r[-1]
            if kn.number(last["text"]) is not None and last["x1"] > amount["x0"] - 25 and re.search(r"[^\W\d_]{2,}", r[0]["text"]):
                lines.append(r)
        if not lines or _mid(lines[0]) - _mid(row) > 60:
            continue
        right = max([amount["x1"]] + [r[-1]["x1"] for r in lines])
        left = min([amount["x0"]] + [r[-1]["x0"] for r in lines])
        start = min([texts[0]["x0"]] + [r[0]["x0"] for r in lines])
        # Between them there can be a rate or a number that is not needed.
        middle = max([texts[0]["x1"]] + [w["x1"] for r in lines for w in r[:-1] if kn.number(w["text"]) is None and "%" not in w["text"]])
        rate = [w for r in lines for w in r[:-1] if "%" in w["text"] and rate_of(w["text"]) is not None and w["x0"] > middle]
        cuts = [start - 4, (middle + left) / 2, right + 4]
        labels = ["description", "net_amount"]
        if len(rate) == len(lines):
            a, b = min(w["x0"] for w in rate), max(w["x1"] for w in rate)
            cuts, labels = [start - 4, (middle + a) / 2, (b + left) / 2, right + 4], ["description", "vat_percent", "net_amount"]
        edge = [round(min(max(c, 0), page.width) / page.width, 4) for c in cuts]
        top = (max(w["bottom"] for w in row) + min(w["top"] for w in lines[0])) / 2 / page.height
        return {"segments": [{"label": l, "x0": edge[n], "x1": edge[n + 1]} for n, l in enumerate(labels)],
                "top": round(top, 4), "detected": True, "lines": "amount"}
    return _default_layout()


def suggest_layout(page) -> Dict[str, Any]:
    """Find the columns of an unknown layout from the white space between them."""
    rows = _rows(page)
    grid, first, stop = _find_table(rows)
    if not grid:
        return _amount_table(page, rows)

    head_at = _heading_row(rows, first)
    head = rows[head_at] if head_at is not None else None
    # Text rows between the numbers belong to the description column.
    begin = head_at + 1 if head_at is not None else first
    reach = 5 * _line_height(rows)
    beside = [r for r in rows[begin:stop] if all(r is not g for g in grid)
              and min(abs(_mid(r) - _mid(g)) for g in grid) <= reach
              and not any(kn.number(w["text"]) is not None for w in r)]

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
        return _amount_table(page, rows)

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
    if over and _mid(head) - _mid(over) <= 1.8 * _height(head) and all(kn.number(w["text"]) is None for w in over):
        for w in reversed(over):
            i = _segment_of(w, segs, page.width)
            if i is not None:
                names[i] = f"{w['text']} {names[i]}".strip()
    known = [kn.heading(n) if n else None for n in names]
    known = ["discount_amount" if l == "discount" and ("€" in n or re.search(r"\([εeEc£]\)", n)) else l for l, n in zip(known, names)]

    texts = [[""] * k for _ in grid]
    for r, row in enumerate(grid):
        for w in row:
            i = _segment_of(w, segs, page.width)
            if i is not None:
                texts[r][i] = f"{texts[r][i]} {w['text']}".strip()
    numeric = [i for i in range(k)
               if sum(kn.number(t[i]) is not None for t in texts) >= 0.8 * len(texts)]

    # "ΤΙΜΗ ΜΟΝ." over amounts is the price of one unit, not the unit.
    known = ["unit_price" if l == "unit" and i in numeric else l for i, l in enumerate(known)]

    # "Tax" over "24%" is the rate. Without the percent sign it would be an amount.
    known = ["vat_percent" if gc._norm(names[i]) in ("tax", "vat", "φπα") and all("%" in t[i] for t in texts) else l
             for i, l in enumerate(known)]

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


# VAT numbers with letters in them, which the simple pattern below cannot see.
LETTER_VATS = re.compile(r"(?<![\dA-Za-z])(IE\d{7}[A-Z]{1,2}|IE\d[A-Z]\d{5}[A-Z]|ATU\d{8}|NL\d{9}B\d{2}|CY\d{8}[A-Z]"
                         r"|ES[A-Z]\d{7}[A-Z0-9]|ES\d{8}[A-Z]|FR[A-Z0-9]{2}\d{9}|GB\d{9}|EU\d{9}|CHE\d{9})(?![\dA-Za-z])")


def find_vats(text: str) -> List[str]:
    """Greek ΑΦΜ (checksum verified) and EU VAT numbers, in reading order."""
    text = text or ""
    at = [(m.start(), m.group(1)) for m in LETTER_VATS.finditer(re.sub(r"(?<=CHE)-(?=\d)", "", text))]
    at += [(m.start(), v) for m, v in _plain_vats(text)]
    at += kn.supplier_marks(text)
    return list(dict.fromkeys(v for _, v in sorted(at)))


def _plain_vats(text: str):
    for m in re.finditer(r"(?<![\dA-Za-z])([A-Z]{2})?\s?(\d{8,12})(?![\dA-Za-z])", text or ""):
        prefix, digits = m.group(1), m.group(2)
        if prefix in EU_PREFIXES:
            vat = prefix + digits
        elif _valid_afm(digits):
            vat = digits
        else:
            continue
        yield m, vat


def _pdf_text(pdf) -> str:
    return "\n".join(clean(line) for p in pdf.pages[:MAX_PAGES] for line in (p.extract_text() or "").split("\n"))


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
            import template_fields as tf        # the totals say how much VAT is in the lines
            tried = [(t, tf.read_document(pdf, t)) for t in matches]
    except Exception as exc:
        log.warning("[Template] skipped: %s", exc)
        return None

    template, res = next(((t, r) for t, r in tried if r["trusted"]), tried[0])
    info = {"id": template.get("id"), "vat": normalise_vat(template.get("vat", "")),
            "used": res["trusted"], "lines": len(res["items"]), "reasons": res["reasons"],
            "name": template.get("name"), "meaning": template.get("lines") or "unit"}
    if not res["trusted"]:
        log.info("[Template] %s not used: %s", info["vat"], "; ".join(res["reasons"]))
        return info

    old = [li for li in (invoice.get("lineItems") or []) if isinstance(li, dict)]
    rates = {li.get("vatRate") for li in old if li.get("vatRate") is not None}
    new = []
    for i, it in enumerate(res["items"]):
        it = {k: v for k, v in it.items() if k not in ("ok", "printed")}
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
