#!/usr/bin/env python3
"""
payment_terms.py — when an invoice has to be paid, and what a supplier's statement says
========================================================================================

Both read the text of the PDF with fixed rules. No model takes part, so it takes a moment.

  due_date(pdf)    the printed due date, or the terms ("30 days"), with the text that says so
  statement(pdf)   the rows of an account statement: date, document, debit, credit, balance

"Λήξη" is also the best-before date of a product. So a date below a heading of the product
table is never taken, and the label must say that it is about paying, or stand in the header.
"""
from __future__ import annotations

import re
import unicodedata
from datetime import date
from typing import Any, Dict, List, Optional

import layout_template as lt
import reading_knowledge as kn
import template_fields as tf


def _plain(text: str) -> str:
    t = "".join(c for c in unicodedata.normalize("NFD", text or "") if not unicodedata.combining(c)).lower().replace("ς", "σ")
    return re.sub(r"\s+", " ", re.sub(r"[^\w/%+-]+", " ", t)).strip()


# Says by itself that it is about paying …
SURE = re.compile(r"(ημ\w*(/|\s)?(νια)? ?(ληξησ? )?(πληρωμησ|εξοφλησησ)|ληξη(σ)? (πληρωμησ|προθεσμιασ|τιμολογιου|πιστωσησ)|(πληρωτεο|πληρωμη|εξοφληση|εξοφλητεο) (εωσ|μεχρι)|προθεσμια (πληρωμησ|εξοφλησησ)"
                  r"|due date|payment due|date due|pay(able|ment)? (by|before|until)|due (on|by)|zahlbar bis|fallig(keit)?|echeance|scadenza|vencimiento)")
# … or only in the header of an invoice.
MAYBE = re.compile(r"^(ημ\w*(/|\s)?(νια)? ?)?ληξη(σ)?$|^due$")
TABLE = re.compile(r"ποσοτητα|ποσ\b|περιγραφη|ειδοσ|τιμη|αξια|quantity|qty|description|price|lot|παρτιδα")
DAYS = re.compile(r"(?:(?:πιστωση|προθεσμια|πληρωμη\w*|εξοφληση|οροι|επι πιστωσει|terms?|payment|payable|within|εντοσ|net|zahlungsziel|zahlbar)\D{0,25}?)(\d{1,3}) ?(ημερ\w*|ημ\b|days?|tage?n?|jours|giorni|dias)?")
CREDIT = re.compile(r"(\d{1,3}) ?(ημερ\w*|days?|tage?n?) ?(πιστωση|πιστωσησ|credit|net)")
CASH = re.compile(r"(τροποσ πληρωμησ|payment method|οροι πληρωμησ|terms).{0,12}?(μετρητ|τοισ μετρητοισ|cash|καρτα|\bcard\b|pos\b)")


def due_date(pdf, issued: Optional[str] = None) -> Dict[str, Any]:
    """{ date, days, text }. Everything is None when nothing is printed."""
    start = date.fromisoformat(issued) if issued else None

    def fits(d: str) -> bool:
        if start is None:
            return True
        return 0 <= (date.fromisoformat(d) - start).days <= 400

    maybe: List[Dict[str, Any]] = []
    terms: Optional[Dict[str, Any]] = None
    for page in pdf.pages[:lt.MAX_PAGES]:
        blocks = tf.page_blocks(page)
        rows: Dict[int, List[Dict[str, Any]]] = {}
        for b in blocks:
            rows.setdefault(b["row"], []).append(b)
        for b in blocks:
            t = _plain(tf.DATE.sub(" ", b["text"]))
            sure = SURE.search(t)
            if not sure and not MAYBE.search(t):
                continue
            row = rows[b["row"]]
            if TABLE.search(_plain(" ".join(x["text"] for x in row))) and not (sure and tf.find_dates(b["text"])):
                continue                                        # a column of the product table
            inside = tf.find_dates(b["text"])
            right = [x for x in row if x["x0"] >= b["x1"] - 1]
            beside = tf.find_dates(right[0]["text"]) if right else []
            below = [x for x in blocks if b["row"] < x["row"] <= b["row"] + 2 and x["x0"] < b["x1"] + 8 and x["x1"] > b["x0"] - 8]
            under = tf.find_dates(below[0]["text"]) if below else []
            for found, where in ((inside, b), (beside, right[0] if right else b), (under, below[0] if below else b)):
                d = next((x for x in found if fits(x)), None)
                if d:
                    hit = {"date": d, "days": None, "text": b["text"] if where is b else f"{b['text']} {where['text']}"}
                    if sure:
                        return hit
                    maybe.append(hit)
                    break
        for r in rows.values():
            line = " ".join(b["text"] for b in r)
            t = _plain(line)
            m = DAYS.search(t) or CREDIT.search(t)
            # "Net 1100" is an amount. Without the word "days" only the usual numbers count.
            if m and terms is None and 0 < int(m.group(1)) <= 240 and (m.group(2) or (re.search(r"\bnet \d", t) and int(m.group(1)) in (7, 10, 14, 15, 20, 30, 45, 60, 90, 120))):
                terms = {"date": None, "days": int(m.group(1)), "text": line.strip()[:200]}
            elif terms is None and CASH.search(t):
                terms = {"date": None, "days": 0, "text": line.strip()[:200]}
    return maybe[0] if maybe else terms or {"date": None, "days": None, "text": None}


# ── Account statements ────────────────────────────────────────────────────────
HEADS = {
    "debit": ["χρεωση", "χρεωσεισ", "debit", "χρεωσ"],
    "credit": ["πιστωση", "πιστωσεισ", "credit", "πιστωσ"],
    "balance": ["υπολοιπο", "balance", "υπολ", "προοδευτικο"],
}
AMOUNT = re.compile(r"^-?\(?€?\d[\d.,'’\s]*\d\)?-?€?$|^\d$")


def _amount(text: str) -> Optional[float]:
    t = text.strip()
    if not AMOUNT.match(t) or not re.search(r"[.,]\d{2}\)?-?€?$", t):
        return None
    minus = t.startswith(("-", "(")) or t.endswith("-")
    v = kn.number(t.strip("()-€ "))
    return None if v is None else (-v if minus else v)


def _heads(row: List[dict]) -> Dict[str, dict]:
    out: Dict[str, dict] = {}
    for w in row:
        t = _plain(w["text"])
        for k, names in HEADS.items():
            if k not in out and t in names:
                out[k] = w
    return out


def statement(pdf) -> Dict[str, Any]:
    """The rows of a statement. Raises ValueError when there is no table with debit and credit."""
    rows: List[Dict[str, Any]] = []
    heads: Dict[str, dict] = {}
    words = 0
    for page in pdf.pages[:40]:
        for row in lt._rows(page):
            words += len(row)
            new = _heads(row)
            if "debit" in new and "credit" in new:
                heads = new
                continue
            if not heads:
                continue
            values: Dict[str, float] = {}
            rest: List[dict] = []
            first_column = min(h["x0"] for h in heads.values()) - 30
            for w in row:
                v = _amount(w["text"])
                if v is None or w["x1"] < first_column:
                    rest.append(w)
                    continue
                # Numbers are aligned to the right edge of their heading, or centred below it.
                k = min(heads, key=lambda h: min(abs(heads[h]["x1"] - w["x1"]), abs((heads[h]["x0"] + heads[h]["x1"]) / 2 - (w["x0"] + w["x1"]) / 2)))
                if k in values:
                    rest.append(w)
                else:
                    values[k] = v
            text = " ".join(w["text"] for w in rest)
            days = tf.find_dates(text)
            if not values:
                # A long description goes on in the next row.
                if rows and text and not days and rows[-1]["date"] and len(rows[-1]["document"]) < 120 and not re.search(r"σελ|page", _plain(text)):
                    rows[-1]["document"] += " " + text
                continue
            plain = _plain(text)
            opening = re.search(r"μεταφορα|προηγουμενο υπολοιπο|αρχικο υπολοιπο|opening|brought forward|previous balance|απο μεταφ", plain)
            if not days and not opening:
                continue                                        # totals
            document = re.sub(r"\s+", " ", tf.WORD_DATE.sub(" ", tf.DATE.sub(" ", text))).strip(" -|")
            rows.append({"date": None if opening else days[0], "document": document,
                         "debit": values.get("debit", 0.0), "credit": values.get("credit", 0.0), "balance": values.get("balance")})
            if opening and not rows[-1]["debit"] and not rows[-1]["credit"] and rows[-1]["balance"]:
                b = rows[-1]["balance"]
                rows[-1]["debit" if b > 0 else "credit"] = abs(b)
    if not words:
        raise ValueError("This PDF is a scan without text. Ask the supplier for the original PDF, or use an Excel or CSV file.")
    if not heads:
        raise ValueError("No table with the headings Χρέωση and Πίστωση (debit and credit) was found. An Excel or CSV file works too.")
    if not any(r["date"] for r in rows):
        raise ValueError("The table has no rows with a date and an amount.")
    text = lt._pdf_text(pdf)
    return {"rows": rows, "vats": lt.find_vats(text)}
