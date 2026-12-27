#!/usr/bin/env python3
"""
reliability.py — how likely is it that each value is right
===========================================================

A model's own opinion of its answer is a poor guide. This module asks another question:

    If this value were WRONG, how likely is it that it would still pass this check?

That chance is known, or can be estimated, for each check. A wrong date passes the check
of the 40-character UID practically never. A wrong ΑΦΜ passes its check digit one time in
ten. With Bayes' rule each passed check raises the odds:

    odds = start × (passes when right / passes when wrong) × …

start      how often this kind of reader is right, before any check
WRONG      the chance that a wrong value passes. The smaller, the stronger the proof

The numbers below are starting values. The app corrects them with the invoices that people
have checked (server/accuracyDb.ts), so in the end your own invoices decide.
"""
from __future__ import annotations

import re
from typing import Any, Dict, List, Optional

import page_splitter as ps
import template_fields as tf
import layout_template as lt

#             right → passes, wrong → passes
CHECKS = {
    "xml":      (1.0, 1e-5),    # written by the program that issued the invoice
    "uid":      (1.0, 1e-9),    # SHA-1 over ΑΦΜ, date and number
    "sum":      (0.97, 0.005),  # net + VAT = total, with a real VAT rate
    "lines":    (0.95, 0.01),   # the lines add up to the net total
    "product":  (0.97, 0.03),   # quantity × price = amount
    "party":    (0.99, 0.7),    # not the ΑΦΜ of the customer
    "digit":    (1.0, 0.1),     # check digit of the ΑΦΜ
    "template": (0.98, 0.05),   # the place that a person confirmed for this supplier
    "known":    (0.9, 0.05),    # a supplier that was confirmed before
    "again":    (0.9, 0.4),     # the same OCR read it in another picture of the page. Weak: it can make the same mistake twice
    "second":   (0.8, 0.12),    # another reader found the same value on the page
    "printed":  (0.97, 0.35),   # the value is printed on the page. Weak: it can be another field's value
    "label":    (0.95, 0.25),   # beside its own label
}
START = {"e_invoice": 0.99, "supplier_template": 0.95, "auto_layout": 0.92, "scan_template": 0.88, "scan_layout": 0.8, "text": 0.85, "vision": 0.8, "ocr": 0.72}
KIND = {"invoice_number": "id", "invoice_date": "id", "supplier_vat": "id", "supplier_name": "name", "net_total": "money", "vat_total": "money", "grand_total": "money"}
SURETY = {"invoice_number": "invoiceNumber", "invoice_date": "invoiceDate", "supplier_vat": "vatNumber", "supplier_name": "name", "net_total": "subtotal", "vat_total": "vat", "grand_total": "total"}
PLACED, LABELLED = ("supplier_template", "scan_template"), ("auto_layout", "scan_layout")      # read from the place on the page
CAP = 0.999         # nothing but a real proof goes above


def _num(v) -> Optional[float]:
    try:
        return round(float(v), 4) if v not in (None, "") else None
    except (TypeError, ValueError):
        return None


def values(inv: Dict[str, Any]) -> Dict[str, Any]:
    t, issuer = inv.get("totals") or {}, inv.get("issuer") or {}

    def first(*vs):
        return next((v for v in vs if v not in (None, "")), None)
    vat = str(first(inv.get("supplierVat"), issuer.get("vatNumber")) or "")
    return {
        "invoice_number": first(inv.get("invoiceNumber")), "invoice_date": first(inv.get("invoiceDate"), inv.get("date")),
        "supplier_vat": re.sub(r"[^A-Z0-9]", "", re.sub(r"^(EL|GR)(?=\d{9}$)", "", vat.upper().replace(" ", ""))) or None,
        "supplier_name": first(inv.get("supplier") if isinstance(inv.get("supplier"), str) else None, issuer.get("name")),
        "net_total": _num(first(inv.get("subtotal"), t.get("subtotal"))), "vat_total": _num(first(inv.get("vatAmount"), inv.get("vat"), t.get("vat"))),
        "grand_total": _num(first(inv.get("total"), inv.get("totalAmount"), t.get("total"))),
    }


class _Page:
    """What is printed, prepared for looking values up."""
    def __init__(self, text: str):
        plain = ps._plain(text or "").translate(ps._LATIN)
        self.empty = len(plain.strip()) < 40
        self.compact = re.sub(r"[\W_]", "", plain)
        self.dates = set(tf.find_dates(text or ""))
        self.money = set()
        for m in ps.MONEY.finditer(text or ""):
            s = re.sub(r"\s", "", m.group(0))
            self.money.add(int(re.sub(r"[.,'’]", "", s[:-3]) or 0) * 100 + int(s[-2:]))

    def has(self, key: str, v) -> bool:
        if isinstance(v, (int, float)):
            return round(abs(v) * 100) in self.money
        if key == "invoice_date":
            return str(v)[:10] in self.dates
        want = re.sub(r"[\W_]", "", ps._plain(str(v)).translate(ps._LATIN))
        return len(want) > 1 and want in self.compact


def _reader(method: str, digital: bool) -> str:
    m = method or ""
    if m.split(" ")[0] in ("e_invoice", "supplier_template", "scan_template", "scan_layout"):
        return m.split(" ")[0]
    if m.startswith("auto_layout"):
        return "auto_layout"
    return "vision" if "vision" in m or "qwen" in m or "gemma" in m or "vl" in m else "text" if digital else "ocr"


def assess(inv: Dict[str, Any], text: str, second: str = "", facts: Optional[Dict[str, Any]] = None, method: str = "",
           digital: bool = True, known: bool = False, surety: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """
    text     the page's own text (digital invoices)
    second   the text of an independent reader (scans)
    facts    proven values: {"source": "uid" | "xml", "invoice_number": …}
    surety   how sure the model was of each value
    """
    v, facts, surety = values(inv), facts or {}, surety or {}
    reader = _reader(method, digital)
    page, other = _Page(text if digital else ""), _Page(second if not digital else "")
    unsure = set(inv.get("_unsure") or [])
    lines = [li for li in inv.get("lineItems") or [] if isinstance(li, dict)]
    amounts = [_num(li.get("totalPrice")) for li in lines]
    net, vat, total = v["net_total"], v["vat_total"], v["grand_total"]

    adds: Optional[bool] = None
    if None not in (net, vat, total) and total:
        rate = 100 * vat / net if net else None
        adds = abs(net + vat - total) <= 0.021 and (vat == 0 or rate is not None and 0 < rate <= 27.5)
    fits: Optional[bool] = None
    if amounts and None not in amounts and net:
        fits = abs(sum(amounts) - net) <= 0.021 + 0.005 * len(amounts)

    def judge(start: float, checks: List[tuple], proof: bool) -> tuple:
        odds, used = start / (1 - start), []
        for name, ok in checks:
            if ok is None:
                continue
            right, wrong = CHECKS[name]
            odds *= right / wrong if ok else max(1 - right, 0.02) / (1 - wrong)
            used.append({"e": name, "ok": bool(ok)})
        p = odds / (1 + odds)
        return round(min(p, 0.9999 if proof else CAP), 4), used

    def begin(key: Optional[str], line: Optional[int] = None) -> float:
        p = START[reader]
        if key in unsure:
            p = min(p, 0.6)
        lines_p = surety.get("lines") or []
        q = surety.get(SURETY.get(key or "", "")) if key else lines_p[line] if line is not None and line < len(lines_p) else None
        # Models are too sure of themselves: doubt counts, confidence does not.
        return max(0.05, min(p, q)) if isinstance(q, (int, float)) and q < 0.9 else p

    out: List[Dict[str, Any]] = []
    for key, kind in KIND.items():
        x = v[key]
        if x is None:
            out.append({"key": key, "kind": kind, "value": None, "p": 0.0, "checks": []})
            continue
        proven = facts.get("source") if key in facts and _same(key, facts[key], x) else None
        checks: List[tuple] = [(proven, True)] if proven else []
        if kind == "money":
            checks += [("sum", adds)] + ([("lines", fits)] if key == "net_total" else [])
        if key == "supplier_vat":
            checks.append(("digit", lt._valid_afm(x) if re.fullmatch(r"\d{9}", str(x)) else None))
            client = re.sub(r"^(EL|GR)(?=\d{9}$)", "", re.sub(r"[^A-Z0-9]", "", str(inv.get("clientVat") or (inv.get("recipient") or {}).get("vatNumber") or "").upper()))
            checks.append(("party", x != client if client else None))
        if known and kind != "money":
            checks.append(("known", True))
        if reader in PLACED and key not in unsure:
            checks.append(("template", True))
        elif reader in LABELLED:
            checks.append(("label", True if key not in unsure else None))
        elif not page.empty:
            checks.append(("printed", page.has(key, x)))
        if not other.empty:
            checks.append(("again" if reader.startswith("scan_") else "second", True if other.has(key, x) else None if kind == "name" else False))
        p, used = judge(begin(key), checks, bool(proven))
        out.append({"key": key, "kind": kind, "value": x, "p": p, "checks": used})

    for i, li in enumerate(lines):
        q, price, amount = _num(li.get("quantity")), _num(li.get("unitPrice")), _num(li.get("totalPrice"))
        off = 1.0
        for d in ("discount1", "discount2", "discount3"):
            off *= 1 - (_num(li.get(d)) or 0) / 100
        product = None if None in (q, price, amount) or not amount else abs(q * price * off - amount) <= max(0.021, 0.006 * abs(q))
        xml = facts.get("source") == "xml" and "lines" in facts
        seen = page.has("line", amount) if not page.empty and amount and reader not in PLACED + LABELLED else None
        checks = ([("xml", True)] if xml else []) + [("product", product), ("lines", fits), ("template", True if reader in PLACED else None), ("printed", seen),
                                                     ("again" if reader.startswith("scan_") else "second", True if not other.empty and amount and other.has("line", amount) else None)]
        if product is False and not xml:       # the amount can be right, but then the quantity or the price is not
            checks = [("product", False)]
        p, used = judge(begin(None, i), checks, xml)
        out.append({"key": f"line_{i + 1}", "kind": "line", "value": amount, "p": p, "checks": used})
    return {"fields": out, "reader": reader, **summary(out)}


def summary(fields: List[Dict[str, Any]]) -> Dict[str, Any]:
    ps_ = [f["p"] for f in fields]
    return {
        # The share of values that is expected to be right.
        "score": round(sum(ps_) / len(ps_), 4) if ps_ else 0.0,
        # All of them right: at least this likely, however the errors depend on each other (union bound).
        "all": round(max(0.0, 1 - sum(1 - p for p in ps_)), 4),
    }


def _same(key: str, a, b) -> bool:
    if isinstance(a, (int, float)) and isinstance(b, (int, float)):
        return abs(a - b) < 0.006
    if key == "invoice_number":         # "Α 77" and "77": the series is often printed in another place
        x, y = ps._sig(str(a)), ps._sig(str(b))
        return bool(x and y) and (x == y or x.endswith(y) or y.endswith(x))
    if key == "supplier_name":
        return ps._plain(str(a)) == ps._plain(str(b))
    return str(a) == str(b)


# ── Proven values go over what was read ───────────────────────────────────────
def apply_facts(inv: Dict[str, Any], facts: Dict[str, Any]) -> List[str]:
    """Corrects the invoice in place. → the fields that were changed"""
    now, changed = values(inv), []
    for key, x in facts.items():
        if key not in KIND or x is None or now.get(key) is not None and _same(key, x, now[key]):
            continue
        changed.append(key)
        if key == "invoice_number":
            inv["invoiceNumber"] = x
        elif key == "invoice_date":
            inv["invoiceDate"] = x
        elif key in ("supplier_vat", "supplier_name"):
            flat, deep = ("supplierVat", "vatNumber") if key == "supplier_vat" else ("supplier", "name")
            inv[flat] = x
            inv["issuer"] = {**(inv.get("issuer") or {}), deep: x}
        else:
            flat, deep = {"net_total": ("subtotal", "subtotal"), "vat_total": ("vatAmount", "vat"), "grand_total": ("total", "total")}[key]
            inv[flat] = x
            if isinstance(inv.get("totals"), dict):
                inv["totals"][deep] = x
    if isinstance(inv.get("_unsure"), list):
        inv["_unsure"] = [k for k in inv["_unsure"] if k not in facts]
    return changed
