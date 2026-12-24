#!/usr/bin/env python3
"""
reading_knowledge.py — what people taught the app about how invoices are printed
================================================================================

The app stores the knowledge and sends it with every request. Each entry is

    {"id": 7, "kind": "date", "key": "...", "value": {...}, "all": false, "vats": ["DE123456789"]}

  kind       key                      value
  date       the shape of the text    {"parts": ["MON", " ", "D", ", ", "Y"], "months": {"dezember": 12}}
  money      the separators           {"thousands": "'", "decimal": "."}
  supplier   the printed text         {"vat": "DK12345678"}   this text identifies the supplier
  word       a printed label          {"field": "payable"}
  heading    a column heading         {"column": "net_amount"}

An entry is used for the suppliers it was confirmed for (`vats`), or for everyone
(`all`). `supplier` entries are always used: they say who the supplier is.

`with using(knowledge, text):` makes the entries for one invoice valid for the code
inside, in this thread only. `teach()` turns an example that a person gave (the
printed text and what it means) into such an entry.
"""
from __future__ import annotations

import hashlib
import re
from contextlib import contextmanager
from contextvars import ContextVar
from datetime import date
from typing import Any, Dict, Iterator, List, Optional, Set, Tuple

import geometric_columns as gc

DATE_TOKEN = re.compile(r"\d+|[^\W\d_]+")


class Rules:
    def __init__(self, entries: Optional[List[Dict[str, Any]]] = None):
        self.dates: List[Tuple[Any, re.Pattern, Dict[str, Any]]] = []
        self.money: List[Tuple[Any, Dict[str, str]]] = []
        self.suppliers: List[Tuple[Any, str, str]] = []
        self.words: Dict[str, Tuple[Any, str]] = {}
        self.headings: Dict[str, Tuple[Any, str]] = {}
        self.used: Set[Any] = set()
        for e in entries or []:
            try:
                v, at = e["value"], e.get("id")
                if e["kind"] == "date":
                    self.dates.append((at, _date_pattern(v["parts"]), v))
                elif e["kind"] == "money":
                    self.money.append((at, v))
                elif e["kind"] == "supplier":
                    self.suppliers.append((at, squeeze(e["key"]), v["vat"]))
                elif e["kind"] == "word":
                    self.words[gc._norm(e["key"])] = (at, v["field"])
                elif e["kind"] == "heading":
                    self.headings[gc._norm(e["key"])] = (at, v["column"])
            except (KeyError, TypeError, re.error):
                continue            # an entry of a newer version must not stop an invoice


_current: ContextVar[Rules] = ContextVar("reading_knowledge", default=Rules())
current = _current.get


def squeeze(text: str) -> str:
    """For comparing printed texts: no spaces, no case."""
    return re.sub(r"\s+", "", text or "").casefold()


@contextmanager
def using(entries: Optional[List[Dict[str, Any]]], text: str = "") -> Iterator[Rules]:
    entries = entries or []
    who = [e for e in entries if e.get("kind") == "supplier"]
    token = _current.set(Rules(who))
    try:
        if any(e.get("kind") != "supplier" for e in entries):
            import layout_template as lt
            here = set(lt.find_vats(text))
            fits = [e for e in entries if e.get("kind") == "supplier" or e.get("all") or here & set(e.get("vats") or [])]
            _current.reset(token)
            token = _current.set(Rules(fits))
        yield _current.get()
    finally:
        _current.reset(token)


def run(entries, pdf_bytes: bytes, fn, *args):
    """fn(*args) with the knowledge for this PDF. Returns (result, ids of the entries that were used)."""
    text = ""
    if any(e.get("kind") != "supplier" for e in entries or []):
        try:
            import io
            import layout_template as lt
            import pdfplumber
            with pdfplumber.open(io.BytesIO(pdf_bytes)) as pdf:
                text = lt._pdf_text(pdf)
        except Exception:
            pass
    with using(entries, text) as rules:
        out = fn(*args)
        return out, sorted(x for x in rules.used if x is not None)


# ── Using it ──────────────────────────────────────────────────────────────────
CURRENCY = re.compile(r"(?<![A-Za-z])(EUR|USD|GBP|CHF|DKK|SEK|NOK|PLN|CZK|HUF|RON|BGN|TRY)(?![A-Za-z])")


def number(text: Optional[str]) -> Optional[float]:
    """A printed number. The separators that a person taught come first."""
    rules = _current.get()
    text = CURRENCY.sub("", text) if text else text
    if text and rules.money:
        for at, v in rules.money:
            got = _with_separators(text, v)
            if got is not None:
                if got != gc.parse_number(text):
                    rules.used.add(at)
                return got
    return gc.parse_number(text)


def _with_separators(text: str, v: Dict[str, str]) -> Optional[float]:
    t, d = re.escape(v.get("thousands") or ""), re.escape(v.get("decimal") or "")
    s = re.sub(r"[€$£¥%\s]", "", str(text))
    body = rf"\d{{1,3}}(?:{t}\d{{3}})+|\d+" if t else r"\d+"
    tail = rf"(?:{d}(\d{{1,4}}|[-–—]{{1,2}}))?" if d else ""
    m = re.fullmatch(rf"(-?)({body}){tail}(?:[-–—]{{1,2}})?", s)
    if not m:
        return None
    whole = re.sub(r"\D", "", m.group(2))
    part = m.group(3) if d and m.group(3) and m.group(3).isdigit() else "0"
    value = float(f"{whole}.{part}")
    return -value if m.group(1) else value


def dates(text: str) -> List[Tuple[int, int, int, int]]:
    """(position, year, month, day) of every date in a taught form."""
    rules, found = _current.get(), []
    for at, pattern, v in rules.dates:
        for m in pattern.finditer(text or ""):
            got = m.groupdict()
            month = int(got["M"]) if got.get("M") else month_number(got["MON"], v.get("months"))
            if month:
                rules.used.add(at)
                found.append((m.start(), int(got["Y"]) + (2000 if len(got["Y"]) == 2 else 0), month, int(got["D"])))
    return found


MONTHS = [("jan", "ιαν"), ("feb", "φεβ"), ("mar", "μαρ"), ("apr", "απρ"), ("may", "μαι", "μαϊ"), ("jun", "ιουν"), ("jul", "ιουλ"),
          ("aug", "αυγ"), ("sep", "σεπ"), ("oct", "οκτ"), ("nov", "νοε"), ("dec", "δεκ")]


def month_number(word: str, taught: Optional[Dict[str, int]] = None) -> Optional[int]:
    w = word.casefold()
    if taught and w in taught:
        return taught[w]
    n = gc._norm(word)
    return next((i for i, short in enumerate(MONTHS, 1) if n.startswith(short)), None)


def _date_pattern(parts: List[str]) -> re.Pattern:
    names = {"D": r"(?P<D>\d{1,2})", "M": r"(?P<M>\d{1,2})", "Y": r"(?P<Y>\d{4}|\d{2})", "MON": r"(?P<MON>[^\W\d_]{2,})"}
    body = "".join(names.get(p) or r"\s*".join(re.escape(x) for x in p.split()).join((r"\s*", r"\s*")) for p in parts)
    return re.compile(rf"(?<!\w){body}(?!\w)")


def supplier_marks(text: str) -> List[Tuple[int, str]]:
    """(position, id) of the taught texts that identify a supplier."""
    rules, flat = _current.get(), squeeze(text)
    out = []
    for at, mark, vat in rules.suppliers:
        i = flat.find(mark)
        if mark and i >= 0:
            rules.used.add(at)
            out.append((i, vat))
    return out


def taught_suppliers() -> Set[str]:
    """The numbers that people gave to suppliers: never the receiving company."""
    return {vat for _, _, vat in _current.get().suppliers}


def words_for(field: str) -> List[str]:
    return [w for w, (_, f) in _current.get().words.items() if f == field]


def field_of(label: str) -> Optional[str]:
    rules = _current.get()
    hit = rules.words.get(gc._norm(label))
    if hit:
        rules.used.add(hit[0])
    return hit[1] if hit else None


def heading(text: str) -> Optional[str]:
    """The column type of a printed heading."""
    rules = _current.get()
    hit = rules.headings.get(gc._norm(text))
    if hit:
        rules.used.add(hit[0])
        return hit[1]
    return gc._best_label(text)


# ── Learning it ───────────────────────────────────────────────────────────────
def teach(kind: str, text: str, meaning: str) -> Dict[str, Any]:
    """
    One example from a person → {"kind", "key", "value", "says"}.
    Raises ValueError with a message for the person when the two do not belong together.
    """
    text = re.sub(r"\s+", " ", text or "").strip()
    if not text:
        raise ValueError("Nothing is printed here.")
    if kind == "date":
        return _teach_date(text, meaning)
    if kind == "money":
        return _teach_money(text, meaning)
    if kind == "vat":
        return _teach_supplier(text, meaning)
    raise ValueError("This kind of value needs no teaching.")


def _teach_date(text: str, meaning: str) -> Dict[str, Any]:
    try:
        day = date.fromisoformat(meaning)
    except ValueError:
        raise ValueError("Choose the date that is printed.")
    tokens = [(m.group(0), m.start(), m.end()) for m in DATE_TOKEN.finditer(text)]
    best = None
    # Three neighbouring parts in any order: day, month (number or word) and year.
    for i in range(len(tokens) - 2):
        # "30th of November 2026", "de": short words may stand between them.
        for picked in _three(tokens[i:i + 6]):
            roles = _roles([t for t, _, _ in picked], day)
            if roles and (best is None or picked[-1][2] - picked[0][1] < best[0][-1][2] - best[0][0][1]):
                best = (picked, roles)
    if not best:
        raise ValueError(f"{day.strftime('%d/%m/%Y')} does not match the printed text “{text}”.")
    picked, roles = best
    parts, months, at = [], {}, picked[0][1]
    for (word, a, b), role in zip(picked, roles):
        if a > at:
            parts.append(text[at:a])
        parts.append(role)
        if role == "MON" and month_number(word) != day.month:
            months[word.casefold()] = day.month
        at = b
    shape = "".join({"D": "dd", "M": "mm", "Y": "yyyy", "MON": "month"}.get(p, p) for p in parts)
    says = f"“{text[picked[0][1]:picked[-1][2]]}” is {day.strftime('%d/%m/%Y')}"
    if months:
        says += f", and “{next(iter(months))}” is month {day.month}"
    return {"kind": "date", "key": shape + "".join(f" {w}={n}" for w, n in months.items()),
            "value": {"parts": parts, "months": months}, "says": says}


def _three(window):
    for j in range(1, len(window)):
        for k in range(j + 1, len(window)):
            between = window[1:j] + window[j + 1:k]
            if all(not t.isdigit() and len(t) <= 3 for t, _, _ in between):
                yield window[0], window[j], window[k]


def _roles(words: List[str], day: date) -> Optional[List[str]]:
    import itertools
    fits = []
    for order in itertools.permutations(("D", "M", "Y")):
        roles = []
        for w, r in zip(words, order):
            if r == "Y" and w.isdigit() and w in (str(day.year), f"{day.year % 100:02d}"):
                roles.append("Y")
            elif r == "D" and w.isdigit() and int(w) == day.day and len(w) <= 2:
                roles.append("D")
            elif r == "M" and w.isdigit() and int(w) == day.month and len(w) <= 2:
                roles.append("M")
            elif r == "M" and not w.isdigit() and len(w) >= 2 and month_number(w) in (None, day.month):
                roles.append("MON")
            else:
                break
        if len(roles) == 3:
            fits.append(roles)
    if len({tuple(f) for f in fits}) > 1:
        raise ValueError("Day and month are the same number here, so the order stays unknown. Teach it on another invoice.")
    return fits[0] if fits else None


def _teach_money(text: str, meaning: str) -> Dict[str, Any]:
    try:
        want = float(str(meaning).replace(",", "."))
    except ValueError:
        raise ValueError("Write the amount as a number, for example 1234.50.")
    # The printed number with its separators, without words and currency.
    for m in re.finditer(r"-?\d(?:[\d.,'’·\s]*\d)?(?:[.,][-–—]{1,2})?", text):
        s = m.group(0)
        for decimal in (".", ",", "·", ""):
            for thousands in ("", ".", ",", "'", "’"):
                if thousands and thousands == decimal:
                    continue
                v = {"thousands": thousands, "decimal": decimal}
                if (thousands and thousands not in s) or (decimal and decimal not in s):
                    continue
                if _with_separators(s, v) == want:
                    says = f"In “{s}” " + ", ".join(filter(None, [
                        f"“{thousands}” separates thousands" if thousands else "", f"“{decimal}” starts the decimals" if decimal else "there are no decimals"]))
                    return {"kind": "money", "key": f"thousands {thousands or 'none'} decimal {decimal or 'none'}", "value": v, "says": says}
    raise ValueError(f"{meaning} does not match the printed text “{text}”.")


def _teach_supplier(text: str, meaning: str) -> Dict[str, Any]:
    """Any text that this supplier always prints. With a VAT number in it, that is the id."""
    if len(squeeze(text)) < 6 or len(text) > 80:
        raise ValueError("Choose a text of 6 to 80 characters that this supplier prints on every invoice, such as its VAT number, website or full name.")
    vat = re.sub(r"[^A-Z0-9]", "", (meaning or "").upper())
    if vat and vat not in re.sub(r"[^A-Z0-9]", "", text.upper()):
        raise ValueError(f"{meaning} is not printed in “{text}”.")
    if vat and not (8 <= len(vat) <= 14 and re.search(r"\d", vat)):
        raise ValueError("A VAT number has 8 to 14 letters and digits. Leave it empty to recognise the supplier by this text alone.")
    if not vat:
        vat = "ID" + str(int(hashlib.sha256(squeeze(text).encode()).hexdigest(), 16) % 10 ** 10).zfill(10)
    return {"kind": "supplier", "key": text, "value": {"vat": vat}, "says": f"“{text}” identifies this supplier"}
