#!/usr/bin/env python3
"""
locate.py — where does each value stand on the page?
====================================================

For checking an invoice side by side: a person chooses a value and sees its place. Digital
PDFs have the position of every word. For a scan, Tesseract gives it.

    places(pages, values) → {"grand_total": [{"page": 1, "x0": …, "y0": …, "x1": …, "y1": …}, …]}

The first place is the most likely one: the same amount is often printed several times. The
coordinates are fractions of the page. A value that is not printed has no place, which is
worth a look by itself.
"""
from __future__ import annotations

import csv
import io
import os
import re
import shutil
import subprocess
from typing import Any, Dict, List, Optional

import geometric_columns as gc
import page_splitter as ps
import template_fields as tf

DPI = 200
MAX_PAGES = 10
MOST = 4                # places for one value

Word = Dict[str, Any]   # text, x0, y0, x1, y1 as fractions of the page


# ── Words ─────────────────────────────────────────────────────────────────────
def digital_words(page) -> List[Word]:
    w, h = float(page.width), float(page.height)
    return [{"text": x["text"], "x0": x["x0"] / w, "x1": x["x1"] / w, "y0": x["top"] / h, "y1": x["bottom"] / h}
            for x in page.extract_words(x_tolerance=2, y_tolerance=3)]


def scanned_words(image) -> List[Word]:
    exe = shutil.which(os.getenv("TESSERACT", "tesseract"))
    if not exe:
        return []
    buf = io.BytesIO()
    image.convert("L").save(buf, "PNG")
    env = {**os.environ, "OMP_THREAD_LIMIT": os.getenv("OMP_THREAD_LIMIT", "1")}
    got = subprocess.run([exe, "stdin", "stdout", "-l", "ell+eng", "--dpi", str(DPI), "--psm", "6", "tsv"],
                         input=buf.getvalue(), capture_output=True, timeout=ps.OCR_SECONDS, env=env)
    out = []
    for r in csv.DictReader(io.StringIO(got.stdout.decode("utf-8", "replace")), delimiter="\t", quoting=csv.QUOTE_NONE):
        if r.get("level") == "5" and (r.get("text") or "").strip():
            x, y, w, h = (int(r[k]) for k in ("left", "top", "width", "height"))
            out.append({"text": r["text"].strip(), "x0": x / image.width, "x1": (x + w) / image.width, "y0": y / image.height, "y1": (y + h) / image.height})
    return out


def rows_of(words: List[Word]) -> List[List[Word]]:
    """Words on one line, from left to right."""
    rows: List[List[Word]] = []
    for w in sorted(words, key=lambda w: (w["y0"] + w["y1"]) / 2):
        mid = (w["y0"] + w["y1"]) / 2
        last = rows[-1] if rows else None
        if last and last[0]["y0"] <= mid <= last[0]["y1"]:
            last.append(w)
        else:
            rows.append([w])
    return [sorted(r, key=lambda w: w["x0"]) for r in rows]


# ── Finding ───────────────────────────────────────────────────────────────────
class _Row:
    def __init__(self, page: int, words: List[Word]):
        self.page, self.words, self.text, self.at = page, words, "", []
        self.compact, self.compact_at = "", []
        for i, w in enumerate(words):
            self.text += (" " if i else "") + w["text"]
            self.at += [i] * (len(self.text) - len(self.at))
            for c in re.sub(r"[\W_]", "", ps._plain(w["text"]).translate(ps._LATIN)):
                self.compact += c
                self.compact_at.append(i)
        self.label = f" {gc._norm(self.text)} "
        self.money: List[tuple] = []                # (cents, first word, last word)
        for m in ps.MONEY.finditer(self.text):
            s = re.sub(r"\s", "", m.group(0))
            self.money.append((int(re.sub(r"[.,'’]", "", s[:-3]) or 0) * 100 + int(s[-2:]), self.at[m.start()], self.at[m.end() - 1]))
        self.numbers = {c for c, _, _ in self.money}
        for i, w in enumerate(words):
            if re.fullmatch(r"\d{1,7}", w["text"]):
                self.numbers.add(int(w["text"]) * 100)
            elif m := re.fullmatch(r"(\d{1,6})[.,](\d{1,4})", w["text"]):      # 2,5 or 0,1234
                self.numbers.add(round(float(f"{m[1]}.{m[2]}") * 100))

    def box(self, first: int, last: int) -> Dict[str, Any]:
        ws = self.words[first:last + 1]
        return {"page": self.page, **{k: round(f(w[k] for w in ws), 4) for k, f in (("x0", min), ("y0", min), ("x1", max), ("y1", max))}}


def _cents(v) -> Optional[int]:
    try:
        return round(abs(float(v)) * 100)
    except (TypeError, ValueError):
        return None


def _find(row: _Row, key: str, value: Any) -> List[Dict[str, Any]]:
    if key in ("net_total", "vat_total", "grand_total"):
        want = _cents(value)
        return [row.box(a, b) for c, a, b in row.money if c == want]
    if key == "invoice_date":
        want = str(value)[:10]
        for size in range(1, 6):        # "30/11/2026" is one word, "30 November 2026" three
            hits = [row.box(i, i + size - 1) for i in range(len(row.words) - size + 1)
                    if want in tf.find_dates(" ".join(w["text"] for w in row.words[i:i + size]))]
            if hits:
                return hits[:1]
        return []
    want = re.sub(r"[\W_]", "", ps._plain(str(value)).translate(ps._LATIN))
    if key == "supplier_vat":
        want = re.sub(r"^(EL|GR)(?=\d{9}$)", "", want)
    if len(want) < 1 or len(want) == 1 and not want.isdigit():
        return []
    out, at = [], row.compact.find(want)
    while at >= 0:
        a, b = row.compact_at[at], row.compact_at[at + len(want) - 1]
        inside = "".join(re.sub(r"[\W_]", "", ps._plain(w["text"]).translate(ps._LATIN)) for w in row.words[a:b + 1])
        # A short number must be the whole word: 62 does not stand in 1862.
        if len(want) > 5 or inside == want or inside.endswith(want) and not inside[-len(want) - 1].isdigit():
            out.append(row.box(a, b))
        at = row.compact.find(want, at + 1)
    return out


def places(pages: List[List[Word]], values: List[Dict[str, Any]]) -> Dict[str, List[Dict[str, Any]]]:
    """values: [{"key", "value"}], and for lines also "quantity", "price" and "description"."""
    rows = [_Row(n + 1, r) for n, words in enumerate(pages) for r in rows_of(words)]
    out: Dict[str, List[Dict[str, Any]]] = {}
    used: set = set()
    for v in values:
        key, value = v["key"], v.get("value")
        if value in (None, ""):
            continue
        if key.startswith("line_"):
            want = [c for c in (_cents(v.get("value")), _cents(v.get("price")), _cents(v.get("quantity"))) if c is not None]
            words = {w for w in gc._norm(str(v.get("description") or "")).split() if len(w) > 2}
            best, points = None, 0.0
            for i, r in enumerate(rows):
                if i in used or not want or want[0] not in r.numbers:
                    continue
                have = set(r.label.split())
                p = sum(c in r.numbers for c in want) + (len(words & have) / len(words) if words else 0)
                if p > points:
                    best, points = i, p
            if best is not None:
                used.add(best)
                out[key] = [rows[best].box(0, len(rows[best].words) - 1)]
            continue
        found = []
        known = tf.labels(key) or {"supplier_vat": tf.VAT_LABELS, "supplier_name": tf.NAME_LABELS}.get(key, [])
        for i, r in enumerate(rows):
            for box in _find(r, key, value):
                # The label stands on the same line, or on the one above. Totals are at the end, the rest at the start.
                near = 2 if any(f" {k} " in r.label for k in known) else 1 if i and any(f" {k} " in rows[i - 1].label for k in known) else 0
                found.append((-near, -i if key.endswith("_total") else i, box))
        if not found and key == "supplier_name":        # a long name can go over two lines
            first = " ".join(str(value).split()[:2])
            found = [(0, i, b) for i, r in enumerate(rows) for b in (_find(r, key, first) if len(first) > 5 else [])]
        if found:
            out[key] = [b for _, _, b in sorted(found, key=lambda f: f[:2])[:MOST]]
    return out


def locate(data: bytes, pdf, values: List[Dict[str, Any]]) -> Dict[str, Any]:
    """`pdf` is `data`, open in pdfplumber."""
    pages, scan = [], False
    for page in pdf.pages[:MAX_PAGES]:
        words = digital_words(page)
        scan = scan or ps.is_scan(page)         # the words of a scan come from scan_text.py
        if not words:
            from pdf2image import convert_from_bytes
            scan = True
            pages.append(scanned_words(convert_from_bytes(data, dpi=DPI, first_page=page.page_number, last_page=page.page_number)[0]))
        else:
            pages.append(words)
    return {"scan": scan, "readable": any(pages), "places": places(pages, values)}
