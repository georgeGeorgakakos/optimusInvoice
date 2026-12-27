#!/usr/bin/env python3
"""
template_fields.py — read a whole invoice with a template, without an AI model
==============================================================================

layout_template.py reads the line items. This module adds the rest of the
invoice (number, date, ΑΦΜ, totals …) and decides whether the model is needed:

  suggest_fields()     place the fields on a new invoice from its printed labels
  capture_fields()     remember the label next to each placed field
  read_document()      read everything, with the reasons when something is missing
  read_direct()        called by /extract-pdf before any model starts
  read_auto()          the same for a supplier without a template
  supplier_hint()      what the template knows, as text for the model's prompt
  assist()             change a template from a sentence, with the local model

A field is a box, as fractions of the page: {"key", "x0", "y0", "x1", "y1"}.
Totals move down when an invoice has more lines, so a box is not enough: the
printed label beside or above it is stored too, and the box follows that label.

`complete` means the model can be skipped. It needs the line check of
layout_template.py and, in addition, a number, a valid date, and
net + VAT = total. Anything less, and the normal extraction runs as before.

Digital PDFs only. Dependencies: pdfplumber, layout_template.py.
"""

from __future__ import annotations

import io
import json
import logging
import re
import time
from datetime import date
from typing import Any, Dict, List, Optional, Tuple

import geometric_columns as gc
import reading_knowledge as kn
import layout_template as lt

log = logging.getLogger("template_fields")

# key → (kind, name shown to people and to the model)
FIELDS: Dict[str, Tuple[str, str]] = {
    "invoice_series": ("text", "Series"),
    "invoice_number": ("text", "Invoice number"),
    "invoice_date": ("date", "Invoice date"),
    "mark": ("mark", "ΜΑΡΚ"),
    "payment_method": ("name", "Payment method"),
    "supplier_name": ("name", "Supplier name"),
    "supplier_vat": ("vat", "Supplier ΑΦΜ"),
    "customer_name": ("name", "Customer name"),
    "customer_vat": ("vat", "Customer ΑΦΜ"),
    "net_total": ("money", "Net total"),
    "vat_total": ("money", "VAT total"),
    "grand_total": ("money", "Total"),
    "withholding": ("money", "Withholding tax"),
    "payable": ("money", "Payable"),
    "discount_total": ("money", "Invoice discount"),
}
NEEDED = ("invoice_number", "invoice_date", "net_total", "vat_total", "grand_total")

# Printed labels, normalised with gc._norm. The first entries are the best ones.
LABELS: Dict[str, List[str]] = {
    "invoice_series": ["σειρα", "series"],
    "invoice_number": ["α α", "αριθμος τιμολογιου", "αρ τιμολογιου", "αριθμος παραστατικου",
                       "αρ παραστατικου", "invoice number", "invoice no", "αριθμος", "αρ", "no"],
    "invoice_date": ["ημερομηνια εκδοσης", "ημερομηνια", "ημ νια", "ημ νια εκδοσης",
                     "invoice date", "date of issue", "date"],
    "mark": ["μαρκ", "m αρ κ", "mark"],
    "payment_method": ["τροπος πληρωμης", "payment method"],
    "net_total": ["συνολο καθαρης αξιας", "καθαρη αξια", "καθαρο ποσο", "καθαρο συνολο",
                  "αξια προ φπα", "υποσυνολο", "sub total", "subtotal", "net total", "net amount", "total excluding tax"],
    "vat_total": ["συνολο φπα", "ποσο φπα", "αξια φπα", "φπα", "vat amount", "vat", "tax"],
    "grand_total": ["συνολικη αξια", "τελικο συνολο", "γενικο συνολο", "συνολ αξια", "συνολο",
                    "grand total", "invoice total", "total"],
    "withholding": ["παρακρατουμενοι", "παρακρατηση φορου", "παρακρατηση", "withholding"],
    "payable": ["πληρωτεο", "πληρωτεο ποσο", "τελικο πληρωτεο", "amount due", "total due"],
    "discount_total": ["εκπτωση συνολου", "συνολο εκπτωσης", "εκπτωση", "invoice discount", "total discount", "discount"],
}
NAME_LABELS = ["επωνυμια", "ονομα", "name", "ονομ μο", "ονοματεπωνυμο"]
VAT_LABELS = ["α φ μ", "αφμ", "vat number", "vat no", "tax id", "vat registration", "vat id", "vat reg no", "vat"]


def labels(key: str) -> List[str]:
    """The known labels of a field, and the ones that people taught."""
    return LABELS.get(key, []) + kn.words_for(key)


CUSTOMER_WORDS = ["πελατη", "πελατης", "παραληπτης", "λογαριασμος", "bill to", "customer", "client"]
VAT_RATES = (24, 17, 13, 9, 6, 4, 0, 19, 20, 21, 22, 23, 25)

DATE = re.compile(r"(?<!\d)(\d{4})-(\d{1,2})-(\d{1,2})(?!\d)|(?<!\d)(\d{1,2})[./-](\d{1,2})[./-](\d{4}|\d{2})(?!\d)")
# "November 30, 2026", "30 Nov 2026", "30 Νοεμβρίου 2026"
WORD_DATE = re.compile(r"(?<!\w)(?:([^\W\d_]{3,12})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?|(\d{1,2})(?:st|nd|rd|th)?\s+([^\W\d_]{3,12})\.?,?)\s+(\d{4})(?!\d)")


def find_dates(text: str) -> List[str]:
    """Every date in a text, in reading order, as 2026-11-30."""
    found = kn.dates(text)          # a form that a person taught decides about 11/05/2026
    taught = {at for at, *_ in found}
    for m in DATE.finditer(text or ""):
        if any(abs(m.start() - at) <= 2 for at in taught):
            continue
        y, mo, d = m.group(1, 2, 3) if m.group(1) else m.group(6, 5, 4)
        found.append((m.start(), int(y) + (2000 if len(y) == 2 else 0), int(mo), int(d)))
    for m in WORD_DATE.finditer(text or ""):
        month = kn.month_number(m.group(1) or m.group(4))
        if month and m.start() not in taught:
            found.append((m.start(), int(m.group(5)), month, int(m.group(2) or m.group(3))))
    out = []
    for _, y, mo, d in sorted(found):
        try:
            out.append(date(y, mo, d).isoformat())
        except ValueError:
            pass
    return out


MONEY = re.compile(r"-?\d[\d.,]*")


# ── Values ────────────────────────────────────────────────────────────────────
def parse_value(kind: str, text: str) -> Any:
    """The value of a field, or None when the text is not of that kind."""
    text = (text or "").strip()
    if not text:
        return None
    if kind == "date":
        return next(iter(find_dates(text)), None)
    if kind == "money":
        if kn.current().money and kn.number(text) is not None:
            return kn.number(text)
        found = [t for t in MONEY.findall(text) if kn.number(t) is not None]
        return kn.number(found[-1]) if len(found) == 1 else None
    if kind == "mark":
        m = re.search(r"(?<!\d)\d{15}(?!\d)", text)
        return m.group(0) if m else None
    if kind == "vat":
        vats = lt.find_vats(text)
        return vats[0] if len(vats) == 1 else None
    if kind == "text":
        text = text.strip(" :#")
        return text if re.search(r"\w", text) and len(text) <= 60 else None
    return text if len(text) <= 200 else None


# ── Text blocks ───────────────────────────────────────────────────────────────
def page_blocks(page, gap: float = 0.45) -> List[Dict[str, Any]]:
    """Words of one row that belong together, as [{text, x0, y0, x1, y1, row}]."""
    out: List[Dict[str, Any]] = []
    for r, row in enumerate(lt._rows(page)):
        for w in row:
            h = w["bottom"] - w["top"]
            b = out[-1] if out and out[-1]["row"] == r else None
            if b and w["x0"] - b["x1"] <= gap * h:
                b["text"] += " " + w["text"]
                b["x1"] = max(b["x1"], w["x1"])
                b["y0"], b["y1"] = min(b["y0"], w["top"]), max(b["y1"], w["bottom"])
            else:
                out.append({"text": w["text"], "x0": w["x0"], "x1": w["x1"],
                            "y0": w["top"], "y1": w["bottom"], "row": r})
    return out


def _is_label(text: str) -> bool:
    # "ΤΔΑ-2048" is a value: it changes on every invoice.
    return len(re.findall(r"[^\W\d_]", text)) >= 2 and not DATE.search(text) and not re.search(r"\d{3}", text)


def _my(b: Dict[str, Any]) -> float:
    return (b["y0"] + b["y1"]) / 2


def _box(field: Dict[str, Any], page) -> Dict[str, float]:
    return {"x0": field["x0"] * page.width, "x1": field["x1"] * page.width,
            "y0": field["y0"] * page.height, "y1": field["y1"] * page.height}


# ── Labels that a field follows ───────────────────────────────────────────────
def _find_label(page, box: Dict[str, float]) -> Optional[Dict[str, Any]]:
    """The printed label left of the box on its row, else the one just above it."""
    words = [w for r in lt._rows(page) for w in r]
    row = [w for w in words if box["y0"] <= (w["top"] + w["bottom"]) / 2 <= box["y1"]]
    left = sorted((w for w in row if (w["x0"] + w["x1"]) / 2 < box["x0"]), key=lambda w: w["x0"])
    # Nearest run of words with letters; numbers in between are other columns.
    run: List[dict] = []
    for w in reversed(left):
        near = not run or run[0]["x0"] - w["x1"] <= 0.45 * (w["bottom"] - w["top"])
        if run and not near:
            if _is_label(" ".join(x["text"] for x in run)):
                break
            run = []
        run.insert(0, w)
    text = " ".join(w["text"] for w in run)
    if run and _is_label(text):
        return {"text": text, "side": "left", "x0": run[0]["x0"], "x1": run[-1]["x1"],
                "y": sum((w["top"] + w["bottom"]) / 2 for w in run) / len(run)}
    above = [b for b in page_blocks(page)
             if b["y1"] <= box["y0"] + 2 and _is_label(b["text"])
             and min(b["x1"], box["x1"] + 12) > max(b["x0"], box["x0"] - 12)
             and box["y0"] - b["y1"] <= 40]
    if above:
        b = max(above, key=lambda b: b["y1"])
        return {"text": b["text"], "side": "above", "x0": b["x0"], "x1": b["x1"], "y": _my(b)}
    return None


def capture_fields(pdf, template: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Store with each field the label it follows. Returns the finished fields."""
    out = []
    last = len(pdf.pages[:lt.MAX_PAGES]) - 1
    for f in template.get("fields") or []:
        if f.get("key") not in FIELDS or not (0 <= f["x0"] < f["x1"] <= 1 and 0 <= f["y0"] < f["y1"] <= 1):
            raise KeyError(f"field {f.get('key')}")
        end = bool(f.get("end")) and last > 0          # placed on the last page
        page = pdf.pages[last if end else 0]
        f = {k: f[k] for k in ("key", "x0", "y0", "x1", "y1")} | {"end": end}
        label = _find_label(page, _box(f, page))
        if label:
            f["label"] = {"text": label["text"], "side": label["side"],
                          "x0": round(label["x0"] / page.width, 4), "x1": round(label["x1"] / page.width, 4),
                          "y": round(label["y"] / page.height, 4)}
        # Fields under the table move with it.
        f["floats"] = end or f["y0"] > float(template.get("top") or 1)
        out.append(f)
    return out


def _label_parts(text: str) -> List[str]:
    """Words of a label without numbers: "ΦΠΑ 24%" and "ΦΠΑ 13%" are one label."""
    return [p for p in gc._norm(text).split() if not re.fullmatch(r"\d+%?", p)]


def _label_places(page, label: Dict[str, Any]) -> List[Dict[str, float]]:
    """Every place where the label is printed at the same distance from the left."""
    want = _label_parts(label["text"])
    if not want:
        return []
    found = []
    for row in lt._rows(page):
        flat = [(part, w) for w in row for part in _label_parts(w["text"])]
        for i in range(len(flat) - len(want) + 1):
            if [p for p, _ in flat[i:i + len(want)]] != want:
                continue
            ws = [w for _, w in flat[i:i + len(want)]]
            x0, x1 = ws[0]["x0"], ws[-1]["x1"]
            if min(abs(x0 - label["x0"] * page.width), abs(x1 - label["x1"] * page.width)) <= 0.03 * page.width:
                found.append({"x0": x0, "x1": x1, "y": sum((w["top"] + w["bottom"]) / 2 for w in ws) / len(ws)})
    return found


def _read_box(page, field: Dict[str, Any], place: Optional[Dict[str, float]]) -> Tuple[str, Dict[str, float]]:
    """Text under the box. Values can be longer than the taught one, so whole
    word groups that touch the box are read, but never the label itself."""
    kind = FIELDS[field["key"]][0]
    box = _box(field, page)
    label = field.get("label")
    if place and label:
        dy = place["y"] - label["y"] * page.height
        box["y0"] += dy
        box["y1"] += dy
    floor = place["x1"] - 0.5 if place and label and label["side"] == "left" and place["x1"] <= box["x0"] + 12 else -1.0
    gap = 1.1 if kind == "name" else 0.45
    parts, area = [], None
    for row in lt._rows(page):
        ws = [w for w in row if box["y0"] - 1 <= (w["top"] + w["bottom"]) / 2 <= box["y1"] + 1 and w["x0"] >= floor]
        groups: List[List[dict]] = []
        for w in ws:
            if groups and w["x0"] - groups[-1][-1]["x1"] <= gap * (w["bottom"] - w["top"]):
                groups[-1].append(w)
            else:
                groups.append([w])
        for g in groups:
            if min(g[-1]["x1"], box["x1"] - 1) > max(g[0]["x0"], box["x0"] + 1):
                parts.append(" ".join(w["text"] for w in g))
                new = {"x0": g[0]["x0"], "x1": g[-1]["x1"],
                       "y0": min(w["top"] for w in g), "y1": max(w["bottom"] for w in g)}
                area = new if area is None else {
                    "x0": min(area["x0"], new["x0"]), "x1": max(area["x1"], new["x1"]),
                    "y0": min(area["y0"], new["y0"]), "y1": max(area["y1"], new["y1"])}
    return " ".join(parts), area or box


AGAIN = ("invoice_series", "invoice_number", "invoice_date", "supplier_vat", "mark")       # no arithmetic proves them


def _on_scan(key: str, kind: str, text: str) -> Any:
    """The value in a text from OCR. A number needs a digit, and dirt around it is not part of it."""
    value = parse_value(kind, text)
    if value is None or key not in ("invoice_number", "invoice_series"):
        return value
    parts = [p for p in re.findall(r"[^\W_]+(?:[-/.][^\W_]+)*", str(value))]
    if key == "invoice_series":
        return parts[0] if len(parts) == 1 and len(parts[0]) <= 6 else None
    while parts and not re.search(r"\d", parts[0]) and len(parts) > 1 and len(parts[0]) == 1:
        parts.pop(0)
    return " ".join(parts) if any(re.search(r"\d", p) for p in parts) else None


def _like(a: Any, b: Any) -> bool:
    import page_splitter as ps
    x, y = (re.sub(r"[\W_]", "", ps._plain(str(v)).translate(ps._LATIN)) for v in (a, b))
    return x == y


def _look_again(page, field: Dict[str, Any], got: Dict[str, Any], place: Optional[Dict[str, float]]) -> Dict[str, Any]:
    """A letter or digit can be misread on a scan. So the box is read a second time, enlarged. `doubt`: the two differ."""
    import scan_text
    key, kind, label = field["key"], FIELDS[field["key"]][0], field.get("label")
    first = _on_scan(key, kind, got["text"])
    if key not in AGAIN and first is not None:
        return got
    box = _box(field, page)
    if place and label:
        dy = place["y"] - label["y"] * page.height
        box["y0"], box["y1"] = box["y0"] + dy, box["y1"] + dy
    if got["value"] is not None and got["box"]:      # a longer value than the taught one
        at = {k: v * (page.width if k[0] == "x" else page.height) for k, v in got["box"].items()}
        if at["x1"] - at["x0"] < 0.5 * page.width:
            box = {"x0": min(box["x0"], at["x0"]), "x1": max(box["x1"], at["x1"]), "y0": min(box["y0"], at["y0"]), "y1": max(box["y1"], at["y1"])}
    if place and label and label["side"] == "left" and place["x1"] < box["x1"]:
        box["x0"] = max(box["x0"], place["x1"] + 1)
    text = scan_text.read_box(page, box)
    second = _on_scan(key, kind, text)
    value = second if second is not None else first
    return {**got, "text": text if second is not None else got["text"], "value": value, "ok": value is not None,
            "doubt": first is None or second is None or not _like(first, second)}


def read_fields(pdf, fields: List[Dict[str, Any]]) -> Dict[str, Dict[str, Any]]:
    pages = pdf.pages[:lt.MAX_PAGES]
    out: Dict[str, Dict[str, Any]] = {}
    for f in fields:
        key, label = f["key"], f.get("label")
        kind = FIELDS[key][0]
        order = list(range(len(pages) - 1, -1, -1)) if f.get("floats") else [0]
        best = None
        for n in order:
            page = pages[n]
            places: List[Optional[Dict[str, float]]] = list(_label_places(page, label)) if label else []
            places.sort(key=lambda p: abs(p["y"] - label["y"] * page.height))
            if not places and not f.get("floats"):
                places = [None]                 # header fields stay where they are
            for place in places:
                text, area = _read_box(page, f, place)
                value = parse_value(kind, text)
                got = {"text": text, "value": value, "page": n, "ok": value is not None,
                       "box": {k: round(v / (page.width if k[0] == "x" else page.height), 4)
                               for k, v in area.items()}}
                if lt.from_ocr(page):
                    got = _look_again(page, f, got, place)
                if got["ok"]:
                    best = got
                    break
                best = best or got
            if best and best["ok"]:
                break
        out[key] = best or {"text": "", "value": None, "page": 0, "ok": False, "box": None}
        out[key]["label"] = label["text"] if label else None
    return out


# ── The whole invoice ─────────────────────────────────────────────────────────
def _show(v: float) -> str:
    return f"{v:,.2f}".replace(",", " ").replace(".", ",").replace(" ", ".")


def third_total(net: Optional[float], vat: Optional[float], total: Optional[float], printed: List[float]) -> Optional[Tuple[str, float]]:
    """
    One of the three totals of a scan was misread. The net total is proven by the lines, and one of the
    others is exactly net × a VAT rate: then the last one is certain too. `printed`: the rates on the lines.
    """
    if not net or net < 5:
        return None
    for r in [r for r in VAT_RATES if r and (not printed or r in printed)]:
        due = round(net * r / 100 + 1e-9, 2)
        if total is not None and abs(net + due - total) <= 0.011:
            return "vat_total", round(total - net, 2)
        if vat is not None and abs(due - vat) <= 0.011:
            return "grand_total", round(net + vat, 2)
    return None


def read_document(pdf, template: Dict[str, Any]) -> Dict[str, Any]:
    """Lines and fields. `trusted`: the lines are proven. `complete`: everything is."""
    fields = read_fields(pdf, template.get("fields") or [])
    value = {k: f["value"] for k, f in fields.items()}
    lines = lt.read_with_template(pdf, template, value)
    # Reverse charge and exempt invoices print no VAT total. When net and total are the
    # same and no line has VAT, it is zero.
    if value.get("vat_total") is None and value.get("net_total") is not None and value.get("grand_total") is not None \
            and abs(value["net_total"] - value["grand_total"]) <= 0.005 and lines["items"] and not any(it["vatRate"] for it in lines["items"]):
        value["vat_total"] = 0.0
        fields["vat_total"] = {"text": "", "value": 0.0, "page": 0, "ok": True, "box": None, "label": None, "derived": True}
    net, vat, total = (value.get(k) for k in ("net_total", "vat_total", "grand_total"))
    if lines["trusted"] and net is not None and abs(lines["sum"] - net) <= 0.02 and (vat is None or total is None or abs(net + vat - total) > 0.02) and pdf.pages and lt.from_ocr(pdf.pages[0]):
        found = third_total(net, vat, total, [it["vatRate"] for it in lines["items"] if it["vatRate"]])
        if found and found[0] in fields:        # a person looks at it: the page shows something else to the OCR
            value[found[0]] = found[1]
            fields[found[0]].update(value=found[1], ok=True, doubt=True, derived=True)
    missing = []
    for key in NEEDED:
        name = FIELDS[key][1]
        if key not in fields:
            missing.append(f"Place the field “{name}”")
        elif value[key] is None:
            missing.append(f"“{name}” could not be read here")
    net, vat, total = (value.get(k) for k in ("net_total", "vat_total", "grand_total"))
    if None not in (net, vat, total):
        if abs(net + vat - total) > 0.02:
            missing.append(f"Net {_show(net)} + VAT {_show(vat)} does not give the total {_show(total)}")
        if lines["trusted"] and abs(lines["sum"] - net) > 0.02:
            # The lines mean something else, for example prices that include VAT.
            text = f"The lines add up to {_show(lines['sum'])}, but the net total is {_show(net)}"
            lines.update(trusted=False, reasons=lines["reasons"] + [text])
    held, pay = value.get("withholding"), value.get("payable")
    if None not in (total, pay) and held is not None and abs(total - held - pay) > 0.02:
        missing.append(f"Total {_show(total)} less withholding {_show(held)} does not give the payable {_show(pay)}")

    rate = None
    if net and vat is not None:
        rate = next((r for r in VAT_RATES if abs(net * r / 100 - vat) <= max(0.02, 0.005 * len(lines["items"]))), None)
    for it in lines["items"]:
        if it["vatRate"] is None:
            it["vatRate"] = rate
    if lines["items"] and any(it["vatRate"] is None for it in lines["items"]) and vat is not None:
        missing.append("Mark the VAT % column: this invoice has more than one rate")
    lines.pop("bottom", None)
    return {**lines, "fields": fields, "missing": missing,
            "complete": lines["trusted"] and not missing}


def line_meanings(pdf, template: Dict[str, Any]) -> List[Dict[str, Any]]:
    """
    Reads the invoice with every meaning that a line can have, the likely one first.
    "fits": the whole invoice agrees with it.
    """
    out = []
    for kind in lt.LINES:
        got = read_document(pdf, {**template, "lines": kind})
        first = next((it for it in got["items"] if it.get("printed", {}).get("amount") is not None), None)
        out.append({"lines": kind, "fits": got["trusted"], "complete": got["complete"],
                    "why": "" if got["trusted"] else next(iter(got["reasons"]), ""),
                    "example": first and {**first["printed"], "description": first["description"][:60], "vat": first["vatRate"],
                                          "net": first["totalPrice"]}})
    return out


def best_meaning(meanings: List[Dict[str, Any]]) -> Optional[str]:
    """The first that makes everything agree, else the first with proven lines."""
    return next((m["lines"] for m in meanings if m["complete"]), None) or next((m["lines"] for m in meanings if m["fits"]), None)


def learnable(template: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Labels and headings on this invoice that the app did not know, with what they turned out to mean."""
    out = []
    plain = lambda s: 2 < len(gc._norm(s)) <= 40 and not re.search(r"\d", s) and re.search(r"[^\W\d_]{3}", s)  # noqa: E731
    everyone = {w for k in LABELS for w in labels(k)}
    for f in template.get("fields") or []:
        label = (f.get("label") or {}).get("text", "").strip(" :#.")
        if f["key"] in ("supplier_name", "customer_name", "payment_method", "invoice_series", "supplier_vat", "customer_vat"):
            continue
        if plain(label) and gc._norm(label) not in everyone:
            out.append({"kind": "word", "key": label, "value": {"field": f["key"]}, "says": f"“{label}” means {FIELDS[f['key']][1]}"})
    for column, text in (template.get("headings") or {}).items():
        if plain(text) and column != "ignore" and kn.heading(text) != column:
            out.append({"kind": "heading", "key": text, "value": {"column": column}, "says": f"The heading “{text}” is the column {column.replace('_', ' ')}"})
    return out


def _currency(text: str) -> Optional[str]:
    marks = [("€", "EUR"), ("EUR", "EUR"), ("$", "USD"), ("USD", "USD"), ("£", "GBP"), ("GBP", "GBP")]
    found = {code for sign, code in marks if sign in text}
    return found.pop() if len(found) == 1 else None


def build_invoice(doc: Dict[str, Any], template: Dict[str, Any], text: str) -> Dict[str, Any]:
    """The same shape that semantic_extractor.extract() returns."""
    v = {k: f["value"] for k, f in doc["fields"].items()}
    currency = _currency(text)
    issuer = dict(template.get("issuer") or {})
    issuer["name"] = v.get("supplier_name") or template.get("name") or issuer.get("name")
    issuer["vatNumber"] = v.get("supplier_vat") or template.get("vat") or issuer.get("vatNumber")
    recipient = {"name": v.get("customer_name"), "vatNumber": v.get("customer_vat")}
    doubt = sorted({"invoice_number" if k == "invoice_series" else k for k, f in doc["fields"].items() if f.get("doubt") and f["ok"]})
    number = " ".join(str(x) for x in (v.get("invoice_series"), v.get("invoice_number")) if x)
    return {
        "invoiceNumber": number,
        "invoiceDate": v.get("invoice_date"),
        "mark": v.get("mark"),
        "paymentMethod": v.get("payment_method"),
        "currency": currency,
        "issuer": issuer,
        "recipient": recipient,
        "supplier": issuer["name"],
        "supplierVat": issuer["vatNumber"],
        "supplierAddress": issuer.get("address"),
        "client": recipient["name"],
        "clientVat": recipient["vatNumber"],
        "lineItems": [{**{k: x for k, x in it.items() if k not in ("ok", "printed")}, "currency": currency}
                      for it in doc["items"]],
        "subtotal": v.get("net_total"),
        "vatAmount": v.get("vat_total"),
        "total": v.get("grand_total"),
        "withholdingTax": v.get("withholding"),
        "payableAmount": v.get("payable"),
        "confidence": 100,
        "_extraction_method": "supplier_template",
        **({"_unsure": doubt} if doubt else {}),
    }


def _same_form(pdf, template: Dict[str, Any]) -> bool:
    """The table headings of the template are printed on this invoice."""
    want = {k: gc._norm(h) for k, h in (template.get("headings") or {}).items() if gc._norm(h)}
    if len(want) < 3:
        return False
    page = pdf.pages[0]
    for row in lt._rows(page):
        cells, _ = lt._cells(row, template["segments"], page.width)
        if all(gc._norm(cells.get(k, "")) == h for k, h in want.items()):
            return True
    return False


def read_direct(pdf_bytes: bytes, templates: List[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    """
    Read an invoice without a model. None when no template can read it completely;
    the caller then runs the normal extraction. Never raises.
    """
    if not templates:
        return None
    t0 = time.perf_counter()
    try:
        import pdfplumber
        with pdfplumber.open(io.BytesIO(pdf_bytes)) as pdf:
            text = lt._pdf_text(pdf)
            if len(text.strip()) <= 50 or len(pdf.pages) > lt.MAX_PAGES:
                return None
            vats = lt.supplier_vats(text)
            by_vat = {lt.normalise_vat(t.get("vat", "")): t for t in templates}
            tries = [(by_vat[x], False) for x in vats if x in by_vat]
            if not tries and pdf.pages and lt.from_ocr(pdf.pages[0]):      # a digit of the ΑΦΜ was misread: the enlarged field decides
                near = [t for v, t in by_vat.items() if v and any(len(x) == len(v) and sum(a != b for a, b in zip(x, v)) <= 2 for x in re.findall(r"\d{8,12}", text))]
                for t in near[:3]:
                    own = [f for f in t.get("fields") or [] if f["key"] == "supplier_vat"]
                    if own and lt.normalise_vat(str(read_fields(pdf, own)["supplier_vat"]["value"] or "")) == lt.normalise_vat(t.get("vat", "")):
                        tries = [(t, False)]
                        break
            if not tries:       # a form that many suppliers use, such as timologio
                tries = [(t, True) for t in templates if t.get("anySupplier") and _same_form(pdf, t)]
            for template, other in tries:
                if not template.get("fields"):
                    continue
                if other:
                    template = {**template, "name": None, "vat": None, "issuer": None}
                doc = read_document(pdf, template)
                if other and not all(doc["fields"].get(k, {}).get("ok") for k in ("supplier_name", "supplier_vat")):
                    continue
                if not doc["complete"]:
                    log.info("[Template] %s needs the model: %s", template.get("vat"),
                             "; ".join(doc["reasons"] + doc["missing"]))
                    continue
                invoice = build_invoice(doc, template, text)
                seconds = round(time.perf_counter() - t0, 2)
                log.info("[Template] %s: %d lines and %d fields in %ss, no model used",
                         invoice["supplierVat"], len(doc["items"]), len(doc["fields"]), seconds)
                return {
                    "text": text, "invoice": invoice, "seconds": seconds,
                    "info": {"id": template.get("id"), "vat": invoice["supplierVat"], "used": True,
                             "direct": True, "seconds": seconds, "lines": len(doc["items"]), "reasons": [],
                             "name": template.get("name"), "meaning": template.get("lines") or "unit"},
                }
    except Exception as exc:
        log.warning("[Template] direct reading skipped: %s", exc)
    return None


# ── Invoices without a template ───────────────────────────────────────────────
DETAILS = {"address": ["διευθυνση", "address"], "doy": ["δ ο υ", "δου"],
           "profession": ["επαγγελμα", "δραστηριοτητα"], "phone": ["τηλεφωνο", "τηλ"],
           "city": ["πολη"], "postCode": ["τ κ", "ταχ κωδικας"]}


def _party_details(page, top: float) -> Tuple[Dict[str, str], Dict[str, str]]:
    """Address, ΔΟΥ and so on of the supplier and the customer, where a printed
    label names them. Only for forms that list the customer below the supplier."""
    supplier: Dict[str, str] = {}
    customer: Dict[str, str] = {}
    blocks = [b for b in page_blocks(page, gap=1.1) if b["y1"] <= top]
    title = next((b for b in blocks if _label_score(b["text"], CUSTOMER_WORDS) > 0), None)
    if not title:
        return supplier, customer
    for label in blocks:
        key = next((k for k, names in DETAILS.items() if gc._norm(label["text"]) in names), None)
        right = [b for b in blocks if b["row"] == label["row"] and b["x0"] > label["x1"]]
        if key and right:
            party = customer if _my(label) > _my(title) else supplier
            party.setdefault(key, min(right, key=lambda b: b["x0"])["text"][:200])
    return supplier, customer


# The end of a company's registered name, on normalised text (no accents, no dots).
LEGAL_FORM = re.compile(r"(ανωνυμη (\S+ )?εταιρ[ει]*α|περιορισμενης ευθυνης|κεφαλαιουχικη εταιρ[ει]*α|"
                        r"\bα ?ε( ?β ?ε)?|\bε ?π ?ε|\bι ?κ ?ε|\bο ?ε|\bε ?ε|\bs ?a|\bltd|\bgmbh|\bllc|\binc|\bplc)$")


def _company_name(page, field: Optional[Dict[str, Any]]) -> Optional[str]:
    """
    The registered name printed just above the supplier's ΑΦΜ, when it ends with a
    legal form: "… ΑΝΩΝΥΜΗ ΕΤΑΙΡΕΙΑ ΕΔΡΑ: …". Large shops print their brand as a
    picture and their name only there.
    """
    if not field:
        return None
    box, blocks = _box(field, page), page_blocks(page, gap=0.9)
    at = next((b for b in blocks if b["y0"] <= (box["y0"] + box["y1"]) / 2 <= b["y1"] and b["x0"] - 2 <= box["x0"] <= b["x1"]), None)
    if not at:
        return None
    lines = [at]
    for b in reversed(blocks[:blocks.index(at)]):
        if b["row"] != lines[0]["row"] and abs(b["x0"] - at["x0"]) <= 8:
            if lines[0]["y0"] - b["y0"] > 2.0 * (at["y1"] - at["y0"]) or len(lines) == 5:
                break
            lines.insert(0, b)
    words, end = " ".join(b["text"] for b in lines).split(), 0
    for i, w in enumerate(words[:30]):
        if ":" in w or re.search(r"\d{5}", w):
            break
        if i and LEGAL_FORM.search(gc._norm(" ".join(words[:i + 1]))):
            end = i + 1
    return " ".join(words[:end]).strip(" ,-·") or None


def _whole_name(page, field: Optional[Dict[str, Any]], name: Optional[str]) -> Optional[str]:
    """A long name goes on under its first line: beside the label "Επωνυμία:", until the row of the next label."""
    if not field or not name or (field.get("label") or {}).get("side") != "left" or _label_score(field["label"]["text"], NAME_LABELS) < 0.5:
        return name
    box, blocks = _box(field, page), page_blocks(page)
    lines = [b for b in blocks if b["y0"] <= (box["y0"] + box["y1"]) / 2 <= b["y1"] and b["x0"] - 2 <= box["x0"] + 2 <= b["x1"]][:1]
    if not lines or gc._norm(lines[0]["text"]) != gc._norm(name):
        return name
    for b in blocks:
        last = lines[-1]
        if b["y0"] <= last["y0"] + 1 or abs(b["x0"] - last["x0"]) > 4:
            continue
        beside = any(o["row"] == b["row"] and o["x1"] < b["x0"] for o in blocks)
        if beside:                      # the next label: the name ended before it
            return " ".join(l["text"] for l in lines)
        if b["y0"] - last["y0"] > 2 * (last["y1"] - last["y0"]) or re.search(r"\d|:", b["text"]) or len(lines) == 4:
            break
        lines.append(b)
    return name                         # nothing says where the name ends


def _unclear(fields: List[Dict[str, Any]]) -> List[str]:
    """Arithmetic proves the amounts, but not the number, the date or the parties.
    Without a clerk's template these need their usual printed label beside them.
    Returns the ones that do not have it."""
    label = {f["key"]: (f.get("label") or {}).get("text", "") for f in fields}
    wanted = {"invoice_number": labels("invoice_number"), "invoice_date": labels("invoice_date"),
              "supplier_name": NAME_LABELS + kn.words_for("supplier_name"), "supplier_vat": VAT_LABELS + kn.words_for("supplier_vat")}

    def ok(text, known):        # "ΑΕ Α.Φ.Μ.:" too: the label is what stands right before the value
        n = gc._norm(text)
        return n in known or any(n.endswith(" " + k) for k in known)
    return [k for k, known in wanted.items() if not ok(label.get(k, ""), known)]


def _label_in_line(fields: List[Dict[str, Any]], doc: Dict[str, Any], vat: Any) -> None:
    """"… ΑΤΤΙΚΗΣ Α.Φ.Μ.: 094077783 …": the label stands in one line with the address."""
    text = (doc["fields"].get("supplier_vat") or {}).get("text") or ""
    near = re.search(r"([^\W\d_][^:\d]{0,14}):?\s*(?:EL)?\s*" + re.escape(str(vat)), text)
    if near and any(gc._norm(near.group(1)).endswith(k) for k in VAT_LABELS):
        for f in fields:
            if f["key"] == "supplier_vat":
                f["label"] = {"text": "ΑΦΜ", "side": "left"}


def _header(page, template: Dict[str, Any], doc: Dict[str, Any], invoice: Dict[str, Any]) -> List[str]:
    """Completes the supplier's name, and returns the header fields that are not certain."""
    _label_in_line(template["fields"], doc, invoice["supplierVat"])
    placed = {f["key"]: f for f in template["fields"]}
    whole = _whole_name(page, placed.get("customer_name"), invoice["client"])
    if whole:
        invoice["client"] = invoice["recipient"]["name"] = whole
    whole = _whole_name(page, placed.get("supplier_name"), invoice["supplier"])
    if whole:
        invoice["supplier"] = invoice["issuer"]["name"] = whole
    unclear = _unclear(template["fields"])
    if "supplier_name" in unclear:
        company = _company_name(page, next((f for f in template["fields"] if f["key"] == "supplier_vat"), None))
        if company:
            invoice["supplier"] = invoice["issuer"]["name"] = company
            unclear.remove("supplier_name")
    unclear += [k for k in invoice.get("_unsure") or [] if k not in unclear and k != "mark"]
    invoice["_unsure"] = unclear
    return unclear


def read_auto(pdf_bytes: bytes) -> Optional[Dict[str, Any]]:
    """
    Read a digital invoice of any supplier without a model.

    {"complete": True, "invoice", ...}  everything is proven or clearly labelled
    {"complete": False, "invoice", "ask", ...}  lines and totals are proven; the
                                       model only has to find the fields in "ask".
                                       "ask" is empty when only a name is missing:
                                       a clerk types that faster than a model reads
    None                               the model has to read the invoice
    Never raises.
    """
    t0 = time.perf_counter()
    try:
        import pdfplumber
        with pdfplumber.open(io.BytesIO(pdf_bytes)) as pdf:
            text = lt._pdf_text(pdf)
            if len(text.strip()) <= 50 or len(pdf.pages) > lt.MAX_PAGES:
                return None
            page = pdf.pages[0]
            template = lt.suggest_layout(page)
            if not template["detected"]:
                return None
            template["headings"] = lt.capture_headings(page, template["segments"], template["top"])
            template["fields"] = capture_fields(pdf, {**template, "fields": suggest_fields(pdf, template)})
            for f in template["fields"]:        # counts the taught labels that were used
                if f.get("label"):
                    kn.field_of(f["label"]["text"])
            doc = read_document(pdf, template)
            other = bool(template.get("lines"))
            if not doc["complete"]:
                kind = best_meaning([m for m in line_meanings(pdf, template) if m["complete"]])
                if kind and kind != "unit":
                    template["lines"], other = kind, True
                    doc = read_document(pdf, template)
            # Every complaint except a missing number or date means an open question
            # about the amounts.
            header = [f"“{FIELDS[k][1]}”" for k in ("invoice_number", "invoice_date")]
            if not doc["trusted"] or any(not any(h in m for h in header) for m in doc["missing"]):
                log.info("[Auto] the model reads this invoice: %s", "; ".join(doc["reasons"] + doc["missing"]))
                return None
            invoice = build_invoice(doc, template, text)
            supplier, customer = _party_details(page, template["top"] * page.height)
            invoice["issuer"].update(supplier)
            invoice["recipient"].update(customer)
            invoice["supplierAddress"] = invoice["issuer"].get("address")
            invoice["_extraction_method"] = "auto_layout"
            unclear = _header(page, template, doc, invoice)
            certain = doc["complete"] and not set(unclear) - {"supplier_name"}
            if other:           # proven, but a person has to say once that a line means this
                unclear.append("lines")
            invoice["_lines"] = template.get("lines") or "unit"
            complete = certain and not unclear
    except Exception as exc:
        log.warning("[Auto] skipped: %s", exc)
        return None
    seconds = round(time.perf_counter() - t0, 2)
    out = {"text": text, "invoice": invoice, "seconds": seconds, "complete": complete,
           "info": {"id": None, "vat": invoice["supplierVat"], "used": True, "direct": complete, "auto": True,
                    "seconds": seconds, "lines": len(doc["items"]), "reasons": [], "meaning": template.get("lines") or "unit"}}
    if complete:
        log.info("[Auto] %s: %d lines and %d fields in %ss, no model used",
                 invoice["supplierVat"], len(doc["items"]), len(doc["fields"]), seconds)
    else:
        out["ask"] = [] if certain else ["invoiceNumber", "invoiceDate", "issuerName", "issuerVat", "recipientName", "recipientVat"]
        log.info("[Auto] lines and totals are proven in %ss, %s", seconds,
                 "only the supplier's name is missing" if certain else "the number, the date or the ΑΦΜ is not clear")
    return out


def read_found(pdf_bytes: bytes) -> Dict[str, Any]:
    """
    Whatever can be read without a model, proven or not, for an invoice that was
    stopped or that failed. A person sees it and corrects it in Template Studio.
    """
    import pdfplumber
    with pdfplumber.open(io.BytesIO(pdf_bytes)) as pdf:
        text = lt._pdf_text(pdf)
        if len(text.strip()) <= 50:
            return {"digital": False, "invoice": None}
        page = pdf.pages[0]
        template = lt.suggest_layout(page)
        template["headings"] = lt.capture_headings(page, template["segments"], template["top"]) if template["detected"] else {}
        template["fields"] = capture_fields(pdf, {**template, "fields": suggest_fields(pdf, template)})
        template["lines"] = best_meaning(line_meanings(pdf, template)) or template.get("lines") or "unit"
        doc = read_document(pdf, template)
        invoice = build_invoice(doc, template, text)
        _header(page, template, doc, invoice)
        return {"digital": True, "invoice": {**invoice, "confidence": 40, "_extraction_method": "auto_layout_partial"}}


HEADER_SYSTEM = "You read the header of an invoice. You answer only with JSON."
HEADER_PROMPT = """Text of an invoice, which can be in Greek:
---
{TEXT}
---
Copy these values exactly as they are printed. Use null when a value is not printed.
- invoiceNumber: the number of the invoice, with its series if there is one (Σειρά Α, Α.Α. 62 → "Α 62"). Never the 15-digit ΜΑΡΚ.
- invoiceDate: the date of issue
- issuerName, issuerVat: the company that ISSUES the invoice (seller), and its VAT number (ΑΦΜ)
- recipientName, recipientVat: the customer (Πελάτης, Bill to), and its VAT number
JSON:"""


def header_schema(keys: List[str]) -> Dict[str, Any]:
    value = {"anyOf": [{"type": "string"}, {"type": "null"}]}
    return {"type": "object", "properties": {k: value for k in keys}, "required": keys, "additionalProperties": False}


def ask_header(auto: Dict[str, Any], ask) -> Optional[Dict[str, Any]]:
    """
    Complete the invoice of read_auto() with one short question. Every answer must
    be printed on the invoice. None when the number, the date or the supplier is
    still unknown: then the full extraction has to run.
    """
    text = auto["text"]
    short = text if len(text) <= 3500 else text[:2300] + "\n...\n" + text[-1000:]
    raw = ask(HEADER_SYSTEM, HEADER_PROMPT.replace("{TEXT}", short), header_schema(auto["ask"]))
    try:
        got = json.loads(raw[raw.index("{"):raw.rindex("}") + 1])
    except ValueError:
        return None
    plain = gc._norm(text).replace(" ", "")

    def printed(key):
        v = got.get(key)
        n = gc._norm(v).replace(" ", "") if isinstance(v, str) else ""
        return v.strip() if n and n in plain else None

    # "Α 62" is not printed as one text when the series has its own box.
    number = got.get("invoiceNumber")
    if not isinstance(number, str) or not re.search(r"\d", number) or re.search(r"\d{15}", number) \
            or not all(gc._norm(p) in gc._norm(text).split() or gc._norm(p).replace(" ", "") in plain for p in number.split()):
        number = None
    day = parse_value("date", got.get("invoiceDate") or "")
    dates = set(find_dates(text))
    vats = lt.find_vats(text)
    vat = lt.normalise_vat(got.get("issuerVat") or "")
    vat = vat if vat in vats else None
    other = lt.normalise_vat(got.get("recipientVat") or "")
    name = printed("issuerName")
    if not number or day not in dates or not name or not vat or vat == other:
        return None
    inv = dict(auto["invoice"])
    inv["issuer"] = {**inv["issuer"], "name": name, "vatNumber": vat}
    inv["recipient"] = {**inv["recipient"], "name": printed("recipientName"), "vatNumber": other if other in vats else None}
    inv.update(invoiceNumber=number.strip(), invoiceDate=day, supplier=name, supplierVat=vat,
               client=inv["recipient"]["name"], clientVat=inv["recipient"]["vatNumber"],
               confidence=95, _extraction_method="auto_layout_llm")
    return inv


# ── Automatic placement ───────────────────────────────────────────────────────
def _same(kind: str, a: Any, b: Any) -> bool:
    if a is None or b is None or b == "":
        return False
    if kind == "money":
        try:
            return abs(float(a) - float(b)) <= 0.005
        except (TypeError, ValueError):
            return False
    if kind == "date":
        return a == parse_value("date", str(b))
    if kind == "vat":
        return a == lt.normalise_vat(str(b))
    return gc._norm(str(a)) == gc._norm(str(b))


def _label_score(text: str, wanted: List[str]) -> float:
    n = gc._norm(text)
    for i, w in enumerate(wanted):
        if n == w:
            return 1.0 - 0.02 * i
    for i, w in enumerate(wanted):
        if len(w) > 2 and re.search(rf"(^| ){re.escape(w)}( |$)", n):
            return 0.6 - 0.02 * i
    return 0.0


def suggest_fields(pdf, layout: Dict[str, Any], known: Optional[Dict[str, Any]] = None) -> List[Dict[str, Any]]:
    """
    Place the fields from the printed labels, the arithmetic of the totals, and
    `known`: values that an earlier reading of this same invoice produced.
    """
    known = known or {}
    pages = pdf.pages[:lt.MAX_PAGES]
    first, last = pages[0], pages[-1]
    top = float(layout.get("top") or 0.5) * first.height
    out: List[Dict[str, Any]] = []

    def values(page, end):
        """Every block on the page, and the part of it that follows a label."""
        found = []
        for b in page_blocks(page):
            box = {k: b[k] for k in ("x0", "x1", "y0", "y1")}
            found.append((b["text"], box, end))
            m = re.match(r"^(.*?[^\W\d_]\.?\s*[:#])\s*(\S.*)$", b["text"])
            if m:                               # "ΑΦΜ: 123456783" printed as one
                share = (len(m.group(1)) + 1) / max(1, len(b["text"]))
                x0 = _value_start(page, b, m.group(1)) or b["x0"] + share * (b["x1"] - b["x0"])
                found.append((m.group(2), {**box, "x0": x0}, end))
        return found

    head = [v for v in values(first, False) if v[1]["y1"] <= top]
    foot = [v for v in values(last, len(pages) > 1) if len(pages) > 1 or v[1]["y0"] > top]
    lines: Dict[str, Any] = {}
    try:
        lines = lt.read_with_template(pdf, layout)
    except Exception:
        pass
    foot = [v for v in foot if v[1]["y0"] >= lines.get("bottom", 0) - 1]      # not from the table itself
    target = lines.get("sum") or None               # the net total, or the total when the lines include VAT
    all_labels = {l for k in LABELS for l in labels(k)} | set(NAME_LABELS + VAT_LABELS)
    cache: Dict[Tuple, Optional[Dict[str, Any]]] = {}

    def label(v):
        key = (v[2], v[1]["x0"], v[1]["y0"])
        if key not in cache:
            cache[key] = _find_label(last if v[2] else first, v[1])
        return cache[key]

    def put(key, v):
        page = last if v[2] else first
        b = v[1]
        out.append({"key": key, "end": v[2],
                    "x0": round(max(0, b["x0"] - 2) / page.width, 4), "x1": round(min(page.width, b["x1"] + 2) / page.width, 4),
                    "y0": round(max(0, b["y0"] - 1.5) / page.height, 4), "y1": round(min(page.height, b["y1"] + 1.5) / page.height, 4)})

    def choose(key, pool, wanted):
        kind = FIELDS[key][0]
        best, score = None, 0.35
        for v in pool:
            value = parse_value(kind, v[0])
            if value is None or (kind in ("text", "name") and gc._norm(v[0]) in all_labels):
                continue
            if key == "invoice_number" and not re.search(r"\d", str(value)):
                continue
            l = label(v)
            s = _label_score(l["text"], wanted) if l else 0.0
            if _same(kind, value, known.get(key)):
                s += 0.7
            if kind in ("date", "mark", "vat") and s == 0:
                s = 0.4                         # the shape alone says a lot
            if s > score:
                best, score = v, s
        if best:
            put(key, best)
        return best

    for key in ("invoice_series", "invoice_number", "invoice_date", "mark", "payment_method"):
        choose(key, head, labels(key))

    # Two parties: the customer's block starts at its title, or it is on the right.
    titles = [v for v in head if _label_score(v[0], CUSTOMER_WORDS) > 0]
    # "ΣΤΟΙΧΕΙΑ ΠΕΛΑΤΗ" is a title, "ΚΩΔΙΚΟΣ ΠΕΛΑΤΗ: 3018" is a field.
    title = next((v for v in titles if not re.search(r"\d|ΚΩΔ", gc._norm(v[0]))), titles[0] if titles else None)
    vats = []
    for v in head:
        n = parse_value("vat", v[0])
        if n and (n, v[1]["y0"]) not in [(a, b[1]["y0"]) for a, b in vats]:
            vats.append((n, v))
    own = set()
    try:
        own = {n for n, _ in vats} - set(lt.supplier_vats(" ".join(n for n, _ in vats))) - kn.taught_suppliers()
    except Exception:
        pass
    known_vat = lt.normalise_vat(str(known.get("supplier_vat") or ""))
    # An earlier reading can have mixed up the two: what stands in the customer's block is not the supplier's.
    outside = [(n, v) for n, v in vats if n not in own
               and not (title and v[1]["y0"] >= title[1]["y0"] - 1           # the title can be centred over it
                        and title[1]["x0"] - 150 <= v[1]["x0"] <= title[1]["x1"] + 150)]
    # Only the customer's number found: better none than the wrong company.
    sure = title and not re.search(r"\d|ΚΩΔ", gc._norm(title[0]).upper())
    pool = outside or ([] if sure else vats)
    supplier = next((v for n, v in pool if n == known_vat), None) or next((v for n, v in pool if n not in own), None)
    customer = next((v for n, v in vats if supplier is None or v is not supplier and n != parse_value("vat", supplier[0])), None)

    def tight(v):       # the value without its label, when both were printed as one
        return min((w for w in head if w[1]["y0"] == v[1]["y0"] and w[1]["x1"] == v[1]["x1"]
                    and parse_value("vat", w[0]) == parse_value("vat", v[0])), key=lambda w: len(w[0]))

    for key, v in (("supplier_vat", supplier), ("customer_vat", customer)):
        if v:
            put(key, tight(v))
    for key, v in (("supplier_name", supplier), ("customer_name", customer)):
        pool = head
        if title:
            below = lambda w: w[1]["y0"] >= title[1]["y0"] - 1 and title[1]["x0"] - 150 <= w[1]["x0"] <= title[1]["x1"] + 150  # noqa: E731
            pool = [w for w in head if below(w) == (key == "customer_name")]
        named = [w for w in pool if (l := label(w)) and _label_score(l["text"], NAME_LABELS) >= 0.5
                 and _is_label(w[0]) and _label_score(w[0], NAME_LABELS) < 0.5]
        exact = [w for w in head if _same("name", w[0], known.get(key))]
        named.sort(key=lambda w: -_label_score(label(w)["text"], NAME_LABELS))
        # "Anthropic, PBC        Bill to": the seller beside the title, the buyer under it.
        if not named and title and gc._norm(title[0]) in ("bill to", "billed to", "sold to", "customer"):
            near = [w for w in pool if re.search(r"[^\W\d_]{2}", w[0]) and gc._norm(w[0]) not in all_labels and w is not title]
            if key == "supplier_name":
                near = [w for w in near if abs(_my(w[1]) - _my(title[1])) <= 3 and w[1]["x1"] < title[1]["x0"]]
            else:
                near = [w for w in near if abs(w[1]["x0"] - title[1]["x0"]) <= 4 and 0 < _my(w[1]) - _my(title[1]) <= 40]
            named = sorted(near, key=lambda w: w[1]["y0"])[:1]
        got = (exact or named or [None])[0]
        if got:
            put(key, got)

    # Totals: net + VAT = total, with a real VAT rate, decides.
    money = [(n, v) for v in foot if (n := parse_value("money", v[0])) is not None
             and "%" not in v[0] and not _is_label(v[0])]
    if len(money) > 60:
        money = money[-60:]

    def fit(key, v):
        l = label(v)
        s = _label_score(l["text"], labels(key)) if l else 0.0
        return s + (0.7 if _same("money", parse_value("money", v[0]), known.get(key)) else 0)

    def is_a(key, v):       # printed under its own label, so it is nothing else
        l = label(v)
        s = _label_score(l["text"], labels(key)) if l else 0.0
        return s >= 0.5 and s > max(_label_score(l["text"], labels(k)) for k in ("net_total", "vat_total", "grand_total"))

    # 20% withholding tax looks like 25% VAT: 1.209,60 payable + 302,40 withheld = 1.512,00.
    held = [v for _, v in money if is_a("withholding", v)]
    paid = [v for _, v in money if is_a("payable", v)]
    best, score = None, 0.0
    for a, va in money:
        if a <= 0 or any(va is v for v in held + paid):
            continue
        for b, vb in money:
            if vb is va or b < 0 or any(vb is v for v in held + paid) or not any(abs(a * r / 100 - b) <= max(0.02, a * 0.0005) for r in VAT_RATES):
                continue
            for c, vc in money:
                if vc is va or vc is vb or any(vc is v for v in held) or abs(a + b - c) > 0.02:
                    continue
                s = 0.5 + (2 if target and min(abs(a - target), abs(c - target)) <= 0.02 else 0)
                s += fit("net_total", va) + fit("vat_total", vb) + fit("grand_total", vc)
                s += 0.3 * (abs(_my(va[1]) - _my(vc[1])) < 2) - abs(_my(va[1]) - _my(vc[1])) / 1000
                if b == 0:
                    s -= 0.6 if fit("vat_total", vb) < 0.5 else 0
                if s > score:
                    best, score = (va, vb, vc), s
    used = []
    trio = ("net_total", "vat_total", "grand_total")
    if not (best and score >= 1):           # no VAT printed: net and total are the same amount
        nets = [(n, v) for n, v in money if fit("net_total", v) >= 0.5 and (not target or abs(n - target) <= 0.02)]
        alls = [(n, v) for n, v in money if fit("grand_total", v) >= 0.5]
        pair = next(((a, b) for n, a in nets for m, b in sorted(alls, key=lambda x: -fit("grand_total", x[1]))
                     if a is not b and abs(n - m) <= 0.005), None)
        if pair:
            best, score, trio = pair, 1, ("net_total", "grand_total")
    if not (best and score >= 1) and target and lt.from_ocr(last):        # one of the three was misread
        own = {k: max((x for x in money if fit(k, x[1]) >= 0.5), key=lambda x: fit(k, x[1]), default=None) for k in ("net_total", "vat_total", "grand_total")}
        if all(own.values()) and len({id(x[1]) for x in own.values()}) == 3 and abs(own["net_total"][0] - target) <= 0.02 \
                and third_total(own["net_total"][0], own["vat_total"][0], own["grand_total"][0], []):
            best, score, trio = tuple(x[1] for x in own.values()), 1, tuple(own)
    if best and score >= 1:
        for key, v in zip(trio, best):
            put(key, v)
            used.append(v)
        total = parse_value("money", best[-1][0])
        for key in ("withholding", "payable"):
            pool = [v for _, v in money if all(v is not u for u in used)]
            v = max(pool, key=lambda v: fit(key, v), default=None)
            if v and fit(key, v) >= 0.5:
                put(key, v)
                used.append(v)
        # A discount on the whole invoice: what the lines are more than the net total (or the total).
        net_ = parse_value("money", best[0][0])
        for v in money and [v for n, v in money if target and min(abs(target - n - net_), abs(target - n - total)) <= 0.02 and fit("discount_total", v) >= 0.5][:1]:
            put("discount_total", v)
        got = {f["key"]: f for f in out}
        # Placing only one of the two is fine; placing two that disagree is not.
        if "withholding" in got and "payable" in got:
            vals = {f: next(n for n, v in money if v is u) for f, u in zip(("withholding", "payable"), used[len(trio):])}
            if abs(total - vals["withholding"] - vals["payable"]) > 0.02:
                out[:] = [f for f in out if f["key"] != "withholding"]
    return out


def _value_start(page, block: Dict[str, Any], label: str) -> Optional[float]:
    """Where the first word after a label starts, inside one block."""
    seen = 0
    for w in lt._rows(page)[block["row"]]:
        if w["x0"] < block["x0"] - 0.1 or w["x1"] > block["x1"] + 0.1:
            continue
        if seen >= len(label):
            return w["x0"]
        seen += len(w["text"]) + 1
    return None


# ── Prompt for the model ──────────────────────────────────────────────────────
COLUMN_NAMES = {"code": "supplierCode", "description": "description", "quantity": "quantity",
                "unit": "unit", "unit_price": "unitPrice", "net_amount": "totalPrice (net, before VAT)",
                "vat_percent": "vatRate", "discount": "line discount in %", "discount_amount": "line discount in €"}
JSON_KEYS = {"invoice_series": "invoiceNumber (first part)", "invoice_number": "invoiceNumber",
             "invoice_date": "invoiceDate", "mark": "mark", "payment_method": "paymentMethod",
             "supplier_name": "issuer.name", "supplier_vat": "issuer.vatNumber",
             "customer_name": "recipient.name", "customer_vat": "recipient.vatNumber",
             "net_total": "subtotal", "vat_total": "vatAmount", "grand_total": "total",
             "withholding": "withholdingTax", "payable": "payableAmount"}


def supplier_hint(text: str, templates: List[Dict[str, Any]]) -> str:
    """What a clerk taught about this supplier, for invoices that need the model
    (scans too: the supplier is found by the ΑΦΜ in the recognised text)."""
    by_vat = {lt.normalise_vat(t.get("vat", "")): t for t in templates or []}
    t = next((by_vat[v] for v in lt.supplier_vats(text) if v in by_vat), None)
    if not t:
        return ""
    lines = [f"- The issuer is {t.get('name')}, VAT number {t.get('vat')}."] if t.get("name") else []
    for f in t.get("fields") or []:
        if f.get("label") and f["key"] in JSON_KEYS:
            where = "next to" if f["label"]["side"] == "left" else "under"
            lines.append(f"- {JSON_KEYS[f['key']]} is printed {where} \"{f['label']['text'][:60]}\".")
    cols = [f"{COLUMN_NAMES[s['label']]}" + (f" (\"{h}\")" if (h := (t.get("headings") or {}).get(s["label"])) else "")
            for s in t.get("segments") or [] if s["label"] in COLUMN_NAMES]
    if cols:
        lines.append("- Table columns from left to right: " + ", ".join(cols) + ".")
    if t.get("note"):
        lines.append(f"- Note from the clerk: {str(t['note'])[:500]}")
    return "What is known about this supplier's invoices:\n" + "\n".join(lines) if lines else ""


# ── Changing a template from a sentence ───────────────────────────────────────
ASSIST_SYSTEM = "You place fields on an invoice. You answer only with JSON."


def assist_prompt(instruction: str, blocks: List[Dict[str, Any]], headings: List[str]) -> str:
    listing = "\n".join(f"{i}: {b['text'][:60]}" for i, b in enumerate(blocks))
    fields = "\n".join(f"{k} = {name}" for k, (_, name) in FIELDS.items())
    return (
        "Texts printed on the invoice, each with a number:\n" + listing +
        "\n\nTable headings from left to right, each with a letter:\n" +
        "\n".join(f"{chr(65 + i)}: {h}" for i, h in enumerate(headings)) +
        "\n\nFields:\n" + fields +
        "\n\nColumn types: " + ", ".join(lt.LABELS) +
        "\n\nThe clerk says: " + json.dumps(instruction, ensure_ascii=False) +
        "\n\nDo only what the clerk asks. \"fields\" maps a field to the number of the text that is its VALUE "
        "(not its label), or to null to remove it. \"columns\" maps a table letter to its column type. "
        "Leave out everything the clerk did not mention.\n"
        "Example: {\"fields\":{\"invoice_date\":14},\"columns\":{\"C\":\"quantity\"}}\nJSON:")


def assist_schema(n_blocks: int, n_columns: int) -> Dict[str, Any]:
    """The model cannot answer with anything but existing fields and columns."""
    return {
        "type": "object",
        "properties": {
            "fields": {"type": "object", "additionalProperties": False, "properties": {
                k: {"anyOf": [{"type": "integer", "minimum": 0, "maximum": max(0, n_blocks - 1)}, {"type": "null"}]}
                for k in FIELDS}},
            "columns": {"type": "object", "additionalProperties": False, "properties": {
                chr(65 + i): {"type": "string", "enum": list(lt.LABELS)} for i in range(n_columns)}},
        },
        "required": ["fields", "columns"],
        "additionalProperties": False,
    }


def assist(pdf, template: Dict[str, Any], instruction: str, ask) -> Dict[str, Any]:
    """`ask(system, prompt, schema)` returns the model's text. The answer is only
    used where the chosen text really has the kind of value that the field needs."""
    # No sentence can help while the columns stand in the wrong place. Find the table first, without a model.
    placed: List[str] = []
    if not lt.read_with_template(pdf, template)["items"]:
        found = lt.suggest_layout(pdf.pages[0])
        if found["detected"] and lt.read_with_template(pdf, found)["items"]:
            template = {**template, "segments": found["segments"], "top": found["top"]}
            if not template.get("fields"):
                template["fields"] = suggest_fields(pdf, template)
            placed = ["Table: found, and the columns placed on it"]
    pages = pdf.pages[:lt.MAX_PAGES]
    blocks = [{**b, "end": False} for b in page_blocks(pages[0])]
    if len(pages) > 1:
        blocks += [{**b, "end": True} for b in page_blocks(pages[-1])]
    blocks = blocks[:160]
    segments = [dict(s) for s in template["segments"]]
    page = pages[0]
    rows = [r for r in lt._rows(page) if lt._mid(r) < template["top"] * page.height]
    heads = [""] * len(segments)
    for w in rows[-1] if rows else []:
        i = lt._segment_of(w, segments, page.width)
        if i is not None:
            heads[i] = f"{heads[i]} {w['text']}".strip()
    n = min(len(segments), 26)
    try:
        raw = ask(ASSIST_SYSTEM, assist_prompt(instruction, blocks, [h or "(no heading)" for h in heads[:n]]),
                  assist_schema(len(blocks), n))
    except RuntimeError as exc:
        if not placed:
            raise
        return {"changes": placed, "refused": [f"The rest of the sentence was not used: {exc}"],
                "fields": template["fields"], "segments": segments, "top": template["top"]}
    try:
        answer = json.loads(raw[raw.index("{"):raw.rindex("}") + 1])
    except ValueError:
        return {"changes": placed, "refused": ["The model's answer could not be read"], "fields": template["fields"],
                "segments": segments, "top": template["top"]}

    fields = {f["key"]: f for f in template.get("fields") or []}
    changes, refused = list(placed), []
    for key, at in (answer.get("fields") or {}).items():
        if key not in FIELDS:
            continue
        kind, name = FIELDS[key]
        if at is None:
            if fields.pop(key, None):
                changes.append(f"{name}: removed")
        elif isinstance(at, int) and 0 <= at < len(blocks):
            b = blocks[at]
            if parse_value(kind, b["text"]) is None:
                refused.append(f"{name}: “{b['text'][:40]}” does not fit this field")
                continue
            p = pages[-1] if b["end"] else page
            fields[key] = {"key": key, "end": b["end"],
                           "x0": round((b["x0"] - 2) / p.width, 4), "x1": round((b["x1"] + 2) / p.width, 4),
                           "y0": round((b["y0"] - 1.5) / p.height, 4), "y1": round((b["y1"] + 1.5) / p.height, 4)}
            changes.append(f"{name}: “{b['text'][:40]}”")
    for letter, label in (answer.get("columns") or {}).items():
        i = ord(letter[:1] or " ") - 65
        if label in lt.LABELS and 0 <= i < n and segments[i]["label"] != label:
            for s in segments:
                if label != "ignore" and s["label"] == label:
                    s["label"] = "ignore"
            segments[i]["label"] = label
            changes.append(f"Column “{heads[i] or letter}”: {label.replace('_', ' ')}")
    return {"changes": changes, "refused": refused, "fields": list(fields.values()), "segments": segments,
            "top": template["top"]}
