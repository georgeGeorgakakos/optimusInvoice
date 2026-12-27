#!/usr/bin/env python3
"""
page_splitter.py — how many invoices are in this PDF, and which pages belong to each
=====================================================================================

Every page belongs to one invoice, and an invoice can have several pages. So there is
one question for each page: does a new invoice start here, or does the previous one
continue?

  evidence()   what identifies the invoice on one page
  decide()     compares a page with the invoice before it
  split()      the groups of pages, each with a reason

Signs that prove something ("strong"), then hints ("weak"):

  UID          the 40-character myDATA code. It is calculated from the supplier's ΑΦΜ, the
               date, the branch, the type, the series and the number, so it can also be
               recalculated: then ΑΦΜ, date and number are proven to be read correctly
  ΜΑΡΚ         15 digits
  QR code      of an e-invoicing service
  page mark    "Σελίδα 2 από 3", "Εις μεταφορά"
  number       the same number, or another one, on pages of the same supplier
  supplier     another ΑΦΜ
  weak         net + VAT = total: the invoice is finished; the title of an invoice

A value that is missing proves nothing. When strong signs disagree, a new invoice starts:
two invoices that belong together are easy to join, a lost invoice is not noticed.

Scans have no text, so the page is read with Tesseract (1 to 3 seconds). That is good
enough for codes and amounts, not for product lines: those are read later as usual.
"""
from __future__ import annotations

import base64
import hashlib
import io
import itertools
import logging
import os
import re
import shutil
import subprocess
import time
import unicodedata
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional, Set, Tuple

import layout_template as lt
import reading_knowledge as kn
import template_fields as tf

log = logging.getLogger("page_splitter")


def _one_at_a_time() -> None:
    """
    PDFium, which draws the pages, ends the whole program when two threads call it together. Several
    invoices are read at a time, so every call into it takes its turn. All other work goes on in parallel.
    """
    import functools
    import threading
    import pypdfium2.raw as raw
    if getattr(raw, "_takes_turns", False):
        return
    lock = threading.RLock()

    def turn(call):
        @functools.wraps(call, assigned=("__name__",), updated=())
        def wait(*args):
            with lock:
                return call(*args)
        return wait
    for name in dir(raw):
        call = getattr(raw, name)
        if name.startswith("FPDF") and hasattr(call, "argtypes") and hasattr(call, "restype"):
            setattr(raw, name, turn(call))
    raw._takes_turns = True


try:
    _one_at_a_time()
except ImportError:
    pass

DPI = int(os.getenv("SPLIT_DPI", "250"))
MAX_PAGES = int(os.getenv("SPLIT_MAX_PAGES", "60"))
OCR_SECONDS = 60

_LATIN = str.maketrans("ΑΒΕΖΗΙΚΜΝΟΡΤΥΧ", "ABEZHIKMNOPTYX")
MONEY = re.compile(r"(?<![\d.,'’])\d{1,3}(?:[.,\s'’]?\d{3})*[.,]\s?\d{2}(?![\d%]|[.,]\d)")
UID = re.compile(r"(?<![0-9A-FO])[0-9A-FO]{40}(?![0-9A-FO])")
MARK = re.compile(r"(?<!\d)4\d{14}(?!\d)")
_PAGE = r"(?:\w{0,3}[εe]λ[ιi]δ[αa]|σελ\.?|pages?|pag\.?|p[aá]gina|p\.|seite|strona|sivu|side|sida|sayfa|str\.?|stran[ae]?|oldal|pagină)"
PAGE_OF = re.compile(rf"(?<!\w){_PAGE}\s*[:.]?\s*(\d{{1,3}})\s*(?:απ[οό]|and|/|of|von|de|di|du|van|z|af|av|sur|din|-)\s*(\d{{1,3}})(?!\d)", re.I)
PAGE_ONE = re.compile(rf"(?<!\w){_PAGE}\s*[:.]?\s*(\d{{1,3}})\s*$", re.I | re.M)
CARRY_OUT = re.compile(r"ΕΙΣ ΜΕΤΑΦΟΡ|ΣΕ ΜΕΤΑΦΟΡ|ΣΥΝΕΧΙΖΕΤΑΙ|ΣΥΝΕΧΕΙΑ ΣΤΗΝ ΕΠΟΜΕΝ|CARRIED (?:FORWARD|OVER)|CONTINUED ON|(?:UBERTRAG|FORTSETZUNG) AUF|A REPORTER|A RIPORTARE|SEGUE A PAG|SUMA Y SIGUE|CONTINUA EN")
CARRY_IN = re.compile(r"ΕΚ ΜΕΤΑΦΟΡ|ΑΠΟ ΜΕΤΑΦΟΡ|BROUGHT FORWARD|CONTINUED FROM|UBERTRAG VON|REPORT DE LA PAGE|SUMA ANTERIOR")
TITLE = re.compile(r"ΤΙΜΟΛΟΓΙ|ΠΙΣΤΩΤΙΚΟ|ΑΠΟΔΕΙΞΗ|ΔΕΛΤΙΟ ΑΠΟΣΤΟΛ|ΕΙΔΟΣ ΠΑΡΑΣΤΑΤΙΚΟΥ|INVOICE|CREDIT NOTE|RECEIPT|RECHNUNG|GUTSCHRIFT|FACTURE|FATTURA|FACTURA|FATURA|FACTUUR|FAKTUR|FAKTÚR|FAKTURA|ΦΑΚΤΥΡ|ФАКТУРА")
# The number beside its label, for the languages that Template Studio does not know by itself.
NUMBER = re.compile(
    r"(?:\b(?:INVOICE|CREDIT NOTE|RECEIPT|RECHNUNGS?|BELEG|FACTURE|FATTURA|FACTURA|FATURA|FACTUUR|FAKTURA?)[ -]?(?:NUMBER|NUMMER|NUMERO|NUMER|NR|NO|NUM|N[°ºO]|#|№)?"
    r"|\b(?:NUMERO|NUMBER|NUMER|NR|N[°ºO]|№)\.? (?:DE LA |DE |DI |OF )?(?:INVOICE|FACTURE|FATTURA|FACTURA|FAKTURY)"
    r"|ΑΡΙΘΜΟΣ ΤΙΜΟΛΟΓΙΟΥ|ΑΡ\.? ?ΤΙΜΟΛΟΓΙΟΥ|ΑΡ\.? ?ΠΑΡ(?:ΑΣΤΑΤΙΚΟΥ|ΑΣΤ)?)\s*[.:#°]*\s*((?=[A-ZΑ-Ω0-9/._-]*\d)[A-ZΑ-Ω0-9][A-ZΑ-Ω0-9/._-]{1,24})")
KNOWN_WORDS = re.compile(r"\b(invoice|total|amount|date|description|quantity|price|tax|vat|payment|due|number|"
                         r"rechnung|betrag|datum|menge|facture|montant|quantit\w|fattura|totale|importo|factura|fecha)\b", re.I)
RATES = [r for r in tf.VAT_RATES if r]


def _plain(text: str) -> str:
    """Capitals without accents."""
    t = unicodedata.normalize("NFD", text or "")
    return re.sub(r"[^\S\n]+", " ", "".join(c for c in t if not unicodedata.combining(c)).upper())


# ── The text of a scan ────────────────────────────────────────────────────────
def is_scan(page) -> bool:
    """A picture covers the page."""
    area = page.width * page.height
    return any((min(i["x1"], page.width) - max(i["x0"], 0)) * (min(i["bottom"], page.height) - max(i["top"], 0)) > 0.75 * area for i in page.images)


def bad_text(page) -> bool:
    """
    Scanning apps put a hidden text under the picture. Some of them do not know Greek and
    write TIMOAOrIO for ΤΙΜΟΛΟΓΙΟ. That is worse than no text: the page looks digital.
    """
    if not is_scan(page):
        return False
    text = page.extract_text() or ""
    letters = re.findall(r"[^\W\d_]", text)
    if len(letters) < 25:
        return False
    greek = sum("\u0370" <= c <= "\u03ff" or "\u1f00" <= c <= "\u1fff" for c in letters)
    if greek > 0.05 * len(letters):
        return False
    return len({w.lower() for w in KNOWN_WORDS.findall(text)}) < 3


def without_bad_text(data: bytes) -> bytes:
    """The same PDF, with the useless hidden text removed. Never raises."""
    try:
        import pdfplumber
        with pdfplumber.open(io.BytesIO(data)) as pdf:
            bad = [i for i, p in enumerate(pdf.pages[:MAX_PAGES]) if bad_text(p)]
        if not bad:
            return data
        out = _strip(data, bad)
        with pdfplumber.open(io.BytesIO(out)) as pdf:
            left = [i for i in bad if len((pdf.pages[i].extract_text() or "").strip()) > 20]
        if left:                # the text is inside a form: keep only the picture of the page
            out = _strip(data, bad, pictures=True)
        log.info("[Scan] hidden text without Greek removed from %d page(s)", len(bad))
        return out
    except Exception as exc:
        log.warning("[Scan] hidden text not removed: %s", exc)
        return data


def _strip(data: bytes, pages: List[int], pictures: bool = False) -> bytes:
    import pypdfium2 as pdfium
    import pypdfium2.raw as raw
    pdf = pdfium.PdfDocument(data)
    out = pdf
    try:
        if pictures:
            out = pdfium.PdfDocument.new()
            for i in range(len(pdf)):
                if i not in pages:
                    out.import_pages(pdf, [i])
                    continue
                w, h = pdf[i].get_size()
                buf = io.BytesIO()
                pdf[i].render(scale=200 / 72).to_pil().convert("RGB").save(buf, "JPEG", quality=90)
                buf.seek(0)
                image = pdfium.PdfImage.new(out)
                image.load_jpeg(buf)
                image.set_matrix(pdfium.PdfMatrix().scale(w, h))
                page = out.new_page(w, h)
                page.insert_obj(image)
                page.gen_content()
        else:
            for i in pages:
                page = pdf[i]
                for obj in list(page.get_objects(max_depth=1)):
                    if obj.type == raw.FPDF_PAGEOBJ_TEXT:
                        page.remove_obj(obj)
                page.gen_content()
        buf = io.BytesIO()
        out.save(buf)
        return buf.getvalue()
    finally:
        if out is not pdf:
            out.close()
        pdf.close()


def ocr_ready() -> bool:
    return bool(os.getenv("OCR_SERVICE_URL") or shutil.which(os.getenv("TESSERACT", "tesseract")))


def _ocr(image) -> str:
    service, exe = os.getenv("OCR_SERVICE_URL", "").rstrip("/"), shutil.which(os.getenv("TESSERACT", "tesseract"))
    if not exe and not service:
        return ""
    buf = io.BytesIO()
    image.convert("L").save(buf, "PNG")
    if service:                 # the desktop app
        import httpx
        return httpx.post(f"{service}/read?dpi={DPI}&mode=6&as=text", content=buf.getvalue(), timeout=OCR_SECONDS, trust_env=False).raise_for_status().text
    # One thread for each page is as fast, and leaves the other cores to the model.
    env = {**os.environ, "OMP_THREAD_LIMIT": os.getenv("OMP_THREAD_LIMIT", "1")}
    got = subprocess.run([exe, "stdin", "stdout", "-l", "ell+eng", "--dpi", str(DPI), "--psm", "6"],
                         input=buf.getvalue(), capture_output=True, timeout=OCR_SECONDS, env=env)
    if got.returncode:
        log.warning("[Split] Tesseract: %s", got.stderr.decode("utf-8", "replace")[:200])
    return got.stdout.decode("utf-8", "replace")


def _codes(image) -> List[str]:
    try:
        import zxingcpp
    except ImportError:
        return []
    found: List[str] = []
    for size in (1, 2):
        im = image if size == 1 else image.resize((image.width * 2, image.height * 2))
        found += [b.text for b in zxingcpp.read_barcodes(im) if b.text and b.text not in found]
        if found:
            break
    return found


# ── One page ──────────────────────────────────────────────────────────────────
@dataclass
class Evidence:
    page: int
    scan: bool = False
    blank: bool = False
    text: str = ""
    uids: Set[str] = field(default_factory=set)
    marks: Set[str] = field(default_factory=set)
    codes: Set[str] = field(default_factory=set)        # QR codes of e-invoicing services
    vats: List[str] = field(default_factory=list)       # without the receiving company
    dates: List[str] = field(default_factory=list)
    number: Optional[str] = None
    proven: bool = False                                # number, ΑΦΜ and date agree with the UID
    page_of: Optional[Tuple[int, int]] = None
    carry_in: bool = False
    carry_out: bool = False
    title: bool = False
    totals: Optional[Tuple[float, float, float]] = None

    @property
    def silent(self) -> bool:
        """Nothing of an invoice is on it: a blank back, terms and conditions."""
        return not (self.uids or self.marks or self.codes or self.vats or self.number or self.page_of or self.totals or self.title)


def _qr(codes: List[str], ev: Evidence) -> None:
    """What the QR codes say. The code of a website is on every invoice of a supplier, so it does not count."""
    for text in codes:
        parts = [text]
        for token in re.findall(r"[A-Za-z0-9+/_-]{40,}", text.replace("%2b", "+").replace("%2f", "/")):
            try:        # some services put "UID-ΑΦΜ-…" in base64
                parts.append(base64.b64decode(token[:len(token) // 4 * 4], altchars=b"-_" if "_" in token else None).decode("latin-1"))
            except ValueError:
                pass
        for part in parts:
            if m := UID.search(part.upper()):
                ev.uids.add(m.group(0).replace("O", "0"))
            ev.marks |= set(MARK.findall(part))
            if part is not text:
                for v in re.findall(r"(?<!\d)\d{9}(?!\d)", part):
                    if lt._valid_afm(v) and v in lt.supplier_vats(v) and v not in ev.vats:
                        ev.vats.insert(0, v)
        if re.search(r"[A-Za-z0-9+/%_=-]{24,}", re.sub(r"^\w+://[^/]+", "", text)):
            ev.codes.add(text.strip())


def _totals(text: str) -> Optional[Tuple[float, float, float]]:
    """Net + VAT = total with a real VAT rate: the invoice is finished on this page."""
    numbers = []
    for m in MONEY.finditer(text):
        s = re.sub(r"\s", "", m.group(0))
        try:
            numbers.append(float(re.sub(r"[.,]", "", s[:-3]) + "." + s[-2:]))
        except ValueError:
            pass
    numbers = list(dict.fromkeys(n for n in numbers[-120:] if n > 0))
    have = {round(n, 2) for n in numbers}
    best = None
    for net in numbers:
        for r in RATES:
            for vat in {round(net * r / 100 + d, 2) for d in (-0.02, -0.01, 0, 0.01, 0.02)}:
                total = round(net + vat, 2)
                if vat > 0 and vat in have and total in have and (best is None or total > best[2]):
                    best = (net, vat, total)
    return best


TYPES = [f"{a}.{b}" for a, n in ((1, 6), (2, 4), (3, 2), (5, 2), (6, 2), (7, 1), (8, 6), (9, 3), (11, 5)) for b in range(1, n + 1)]


def _prove(ev: Evidence, others: List[Evidence]) -> None:
    """
    Finds the ΑΦΜ, date and number that give the printed UID. A date or ΑΦΜ that is hard to
    read here can come from another page of the file: only the right one gives the code.
    """
    vats = list(dict.fromkeys(ev.vats[:3] + [v for e in others for v in e.vats[:2]]))[:6]
    dates = list(dict.fromkeys(ev.dates[:3] + [d for e in others for d in e.dates[:2]]))[:6]
    if not ev.uids or not vats or not dates:
        return
    numbers = list(dict.fromkeys(n.lstrip("0") for n in ([ev.number.split()[-1]] if ev.number else []) + re.findall(r"(?<![\d.,/:-])\d{1,10}(?![\d.,/:-])", ev.text) if n.strip("0")))[:60]
    series = ["0", ""] + ([" ".join(ev.number.split()[:-1])] if ev.number and " " in ev.number else [])
    series += [s for s in dict.fromkeys(re.findall(r"(?<![\w])([Α-ΩA-Z]{1,4}\d?)(?![\w])", _plain(ev.text))) if s not in series][:40]
    until = time.perf_counter() + 1.5
    for s, branch, vat, day in itertools.product(series, ("0", "1"), vats, dates):
        if time.perf_counter() > until:
            break
        for kind, n in itertools.product(TYPES, numbers):
            text = f"{vat}-{day}-{branch}-{kind}-{s}-{n}".encode("iso-8859-7", "replace")
            if hashlib.sha1(text).hexdigest().upper() in ev.uids:
                ev.number, ev.proven = (f"{s} {n}" if s not in ("", "0") else n), True
                ev.vats, ev.dates = [vat] + [v for v in ev.vats if v != vat], [day]
                return
    if not ev.number:
        _recover(ev, vats, dates)


def evidence(pdf, doc, i: int) -> Evidence:
    """`pdf` is open in pdfplumber and `doc` in pypdfium2."""
    page = pdf.pages[i]
    ev = Evidence(i + 1, scan=is_scan(page))
    text = lt._pdf_text(_One(page))
    if len(text.strip()) <= 50 or ev.scan and bad_text(page):
        ev.scan = True
    image = None
    if ev.scan or page.images or page.curves or len(page.rects) > 60:       # a QR code can be drawn, too
        image = doc[i].render(scale=(DPI if ev.scan else 200) / 72).to_pil().convert("RGB")
    if ev.scan:
        # Without the edges, where scanners leave shadows.
        w, h = image.size
        gray = image.convert("L").crop((w // 20, h // 20, w - w // 20, h - h // 20))
        ev.blank = sum(gray.histogram()[:128]) < 0.0004 * w * h
        keep = text if len(text.strip()) > 50 and not bad_text(page) else ""
        text = "" if ev.blank else keep or _ocr(image)
    elif not text.strip():
        ev.blank = True
    ev.text = text
    up = _plain(text)
    digits = up.replace("Ο", "O")
    for line in digits.split("\n"):
        # OCR puts a space into long codes and reads 0 as O.
        for candidate in (line, re.sub(r"(?<=[0-9A-FO]) (?=[0-9A-FO])", "", re.sub(MARK, " | ", line))):
            ev.uids |= {u.replace("O", "0") for u in UID.findall(candidate) if re.search(r"\d", u) and re.search(r"[A-F]", u)}
    ev.marks = set(MARK.findall(text))
    ev.vats = [v for v in lt.supplier_vats(text) if not v.isdigit() or len(v) == 9 and lt._valid_afm(v)]
    ev.dates = tf.find_dates(text)
    if m := PAGE_OF.search(up):
        a, b = int(m.group(1)), int(m.group(2))
        ev.page_of = (a, b) if 1 <= a <= b else None
    elif m := PAGE_ONE.search(up):
        ev.page_of = (int(m.group(1)), 0) if m.group(1) != "0" else None
    label = NUMBER.search(up)
    if label and not tf.find_dates(label.group(1)):
        ev.number = label.group(1).strip("./-_")
    ev.carry_in, ev.carry_out = bool(CARRY_IN.search(up)), bool(CARRY_OUT.search(up))
    ev.title = bool(TITLE.search(up))
    ev.totals = _totals(text)
    if image is not None and not ev.blank:
        _qr(_codes(image), ev)
    if not ev.scan and text.strip():
        try:
            one = _One(page)
            got = {f["key"]: f for f in tf.capture_fields(one, {"segments": [], "top": 0.45, "fields": tf.suggest_fields(one, {**lt.suggest_layout(page)})})}
            if f := got.get("invoice_number"):
                box = page.crop((f["x0"] * page.width, f["y0"] * page.height, f["x1"] * page.width, f["y1"] * page.height), strict=False)
                ev.number = _number(box.extract_text() or "") or ev.number
        except Exception as exc:
            log.debug("header of page %d: %s", i + 1, exc)
    return ev


def _recover(ev: Evidence, vats: List[str], dates: List[str]) -> None:
    """The number could not be read: the one that gives the printed UID is the right one."""
    until = time.perf_counter() + 2
    for vat, day, kind, s in itertools.product(vats[:3], dates[:3], ("1.1", "2.1", "5.1", "1.4", "11.1", "11.2"), ("0", "")):
        start = hashlib.sha1(f"{vat}-{day}-0-{kind}-{s}-".encode())
        for n in range(1, 30000):
            h = start.copy()
            h.update(b"%d" % n)
            if h.hexdigest().upper() in ev.uids:
                ev.number, ev.proven, ev.vats, ev.dates = str(n), True, [vat] + [v for v in ev.vats if v != vat], [day]
                return
        if time.perf_counter() > until:
            return


def _number(text: str) -> Optional[str]:
    t = re.sub(r"\s+", " ", text).strip()
    return t if re.search(r"\d", t) and len(t) <= 40 else None


class _One:
    """One page as a document, for the functions that expect a PDF."""
    def __init__(self, page):
        self.pages = [page]


# ── Two neighbours ────────────────────────────────────────────────────────────
def _sig(number: str) -> str:
    return re.sub(r"[\W_]", "", _plain(number).translate(_LATIN)).lstrip("0")


def decide(before: List[Evidence], now: Evidence) -> Dict[str, Any]:
    """
    before: the pages of the invoice so far. → {"new", "sure", "why"}

    "sure" is False when a person should look at it.
    """
    last = before[-1]
    union = lambda k: set().union(*(getattr(e, k) for e in before))  # noqa: E731
    same: List[str] = []
    new: List[str] = []
    hints: List[str] = []

    def compare(name, a, b):
        if a and b:
            (same if a & b else new).append(f"the same {name}" if a & b else f"another {name}")

    if now.silent or now.blank:
        if now.scan and not now.blank and not now.text.strip():
            return {"new": True, "sure": False, "why": "the page could not be read"}
        return {"new": False, "sure": True, "why": "no invoice on this page"}

    compare("UID", union("uids"), now.uids)
    if same:                    # the code of the invoice itself: nothing can speak against it
        return {"new": False, "sure": True, "why": same[0]}
    compare("ΜΑΡΚ", union("marks"), now.marks)
    host = lambda codes: {re.sub(r"^\w+://([^/]+).*", r"\1", c) for c in codes}  # noqa: E731
    codes = union("codes")
    if codes & now.codes or host(codes) & host(now.codes):
        compare("QR code", codes, now.codes)
    if now.page_of:
        at, of = now.page_of
        mark = f"“page {at} of {of}”" if of else f"“page {at}”"
        pages = [e.page_of for e in before if e.page_of]
        if at == 1:
            new.append(mark)
        elif pages and pages[-1] == (at - 1, of) or not pages:
            same.append(mark)
        else:
            new.append(f"{mark} does not follow")
    elif last.page_of and last.page_of[0] == last.page_of[1] and last.page_of[1] > 1:
        new.append("the previous page was the last one")
    if last.carry_out or now.carry_in:
        same.append("the amount is carried forward")
    vats = {v for e in before for v in e.vats}
    numbers = {_sig(e.number) for e in before if e.number}
    if now.number and numbers:
        if _sig(now.number) in numbers:
            same.append("the same invoice number")
            if vats - set(now.vats) and set(now.vats) - vats:
                new.append("another supplier")
        else:
            # On a scan one wrong digit looks like another number: only a hint there.
            (hints if now.scan and not (now.proven and any(e.proven for e in before)) else new).append("another invoice number")
    if vats and now.vats and not vats & set(now.vats):
        new.append("another supplier")
    elif vats - set(now.vats) and set(now.vats) - vats:         # only the customer is the same
        hints.append("another supplier")
    if new and same:
        # Two signs against each other: rather one invoice too many than one that is lost.
        return {"new": True, "sure": False, "why": f"{new[0]}, but {same[0]}"}
    if new:
        return {"new": True, "sure": True, "why": new[0]}
    if same:
        return {"new": False, "sure": True, "why": same[0]}

    if hints:
        return {"new": True, "sure": False, "why": hints[0]}

    # Only hints.
    if last.scan != now.scan:
        return {"new": True, "sure": False, "why": "one page is a scan, the other is not"}
    done = next((e.totals for e in reversed(before) if e.totals), None)
    dates = set(last.dates[:1]), set(now.dates[:1])
    if done and now.totals and now.totals != done and (now.title or now.vats and now.dates):
        return {"new": True, "sure": False, "why": "the previous invoice has its total, and this page has another one"}
    if not done and now.totals and not now.scan:
        return {"new": False, "sure": True, "why": "the total is on this page"}
    if now.scan and now.title and (now.totals or now.vats):
        return {"new": True, "sure": False, "why": "this page looks like the first one of an invoice"}
    if done and now.title and all(dates) and not dates[0] & dates[1]:
        return {"new": True, "sure": False, "why": "another date, and the previous invoice has its total"}
    if now.scan and (done or not now.totals):
        return {"new": True, "sure": False, "why": "not clear if this page belongs to the previous one"}
    return {"new": False, "sure": not now.scan, "why": "no sign of a new invoice"}


# ── The whole file ────────────────────────────────────────────────────────────
def cut(data: bytes, groups: List[List[int]]) -> List[bytes]:
    """One PDF for each group of pages (counted from 1)."""
    import pypdfium2 as pdfium
    src = pdfium.PdfDocument(data)
    try:
        out = []
        for pages in groups:
            if not pages or not all(1 <= p <= len(src) for p in pages):
                raise ValueError("These pages are not in the file.")
            new = pdfium.PdfDocument.new()
            new.import_pages(src, [p - 1 for p in pages])
            buf = io.BytesIO()
            new.save(buf)
            new.close()
            out.append(buf.getvalue())
        return out
    finally:
        src.close()


def split(data: bytes, knowledge: Optional[List[Dict[str, Any]]] = None) -> Dict[str, Any]:
    """{"pages": n, "invoices": [{"pages": [1, 2], "why", "sure", "number", "vat", "date", "total", "proven"}]}"""
    import pdfplumber
    import pypdfium2 as pdfium
    t0 = time.perf_counter()
    with pdfplumber.open(io.BytesIO(data)) as pdf:
        n = len(pdf.pages)
        if n < 2 or n > MAX_PAGES:
            return {"pages": n, "invoices": [{"pages": list(range(1, n + 1)), "why": "one page" if n < 2 else "too many pages to check", "sure": n < 2}], "seconds": 0}
        doc = pdfium.PdfDocument(data)
        try:
            found = []
            for i in range(n):
                with kn.using(knowledge or [], pdf.pages[i].extract_text() or ""):       # taught dates and labels
                    found.append(evidence(pdf, doc, i))
                pdf.pages[i].flush_cache()
        finally:
            doc.close()
    for ev in found:
        _prove(ev, found[max(0, ev.page - 4):ev.page + 3])
    groups: List[List[Evidence]] = [[found[0]]]
    notes = [{"why": "the first page", "sure": True, "pages": []}]
    for ev in found[1:]:
        d = decide(groups[-1], ev)
        log.info("[Split] page %d: %s (%s%s)", ev.page, "new invoice" if d["new"] else "continues", d["why"], "" if d["sure"] else ", to check")
        if d["new"]:
            groups.append([ev])
            notes.append({"why": d["why"], "sure": d["sure"]})
            continue
        groups[-1].append(ev)
        if notes[-1]["why"] == "the first page" or "continues" in notes[-1]["why"]:
            notes[-1]["why"] = f"page {ev.page} continues ({d['why']})"
        if not d["sure"]:
            notes[-1].update(sure=False, why=f"page {ev.page}: {d['why']}")
    invoices = []
    for pages, note in zip(groups, notes):
        first = lambda k: next((getattr(e, k) for e in pages if getattr(e, k)), None)  # noqa: E731
        proven = next((e for e in pages if e.proven), None)
        totals = next((e.totals for e in reversed(pages) if e.totals), None)
        invoices.append({
            "pages": [e.page for e in pages], "why": note["why"], "sure": note["sure"], "proven": bool(proven),
            "number": proven.number if proven else first("number"),
            "vat": (proven or pages[0]).vats[0] if (proven or pages[0]).vats else (first("vats") or [None])[0],
            "date": proven.dates[0] if proven else (first("dates") or [None])[0],
            "total": totals[2] if totals else None,
        })
    seconds = round(time.perf_counter() - t0, 1)
    log.info("[Split] %d page(s), %d invoice(s) in %ss", n, len(invoices), seconds)
    return {"pages": n, "invoices": invoices, "seconds": seconds, "ocr": ocr_ready()}


# ── An invoice with several pages, for models that see one page at a time ─────
def pages_to_read(data: bytes, limit: int) -> List[int]:
    """The pages (from 1) with something of the invoice on them. Never raises, never empty."""
    try:
        import pdfplumber
        import pypdfium2 as pdfium
        with pdfplumber.open(io.BytesIO(data)) as pdf:
            n = len(pdf.pages)
            if n == 1:
                return [1]
            doc = pdfium.PdfDocument(data)
            try:
                found = [evidence(pdf, doc, i) for i in range(min(n, 3 * limit))]
            finally:
                doc.close()
        keep = [e.page for e in found if e.page == 1 or not e.blank and (not e.silent or MONEY.search(e.text) or not e.text.strip())]
        if len(keep) > limit:
            log.warning("[Pages] only %d of %d pages are read (VISION_MAX_PAGES)", limit, len(keep))
            keep = keep[:limit - 1] + keep[-1:]         # the totals are on the last one
        return keep
    except Exception as exc:
        log.warning("[Pages] only the first page is read: %s", exc)
        return [1]


AT_THE_END = re.compile(r"total|vat(?!number|_number)|payable|withh|deduct|discount", re.I)


def merge_pages(pages: List[Optional[Dict[str, Any]]]) -> Optional[Dict[str, Any]]:
    """One invoice from the answers for its pages: header from the first, totals from the last, lines from all."""
    pages = [p for p in pages if p]
    if len(pages) < 2:
        return pages[0] if pages else None
    empty = lambda v: v in (None, "", [], {}) or isinstance(v, (int, float)) and v == 0  # noqa: E731

    def merge(parts: List[Dict[str, Any]]) -> Dict[str, Any]:
        out: Dict[str, Any] = {}
        for key in dict.fromkeys(k for p in parts for k in p):
            values = [p[key] for p in parts if key in p]
            full = [v for v in values if not empty(v)]
            if not full:
                out[key] = values[0]
            elif key in ("lineItems", "items", "lines") and all(isinstance(v, list) for v in full):
                out[key] = [line for v in full for line in v]
            elif all(isinstance(v, dict) for v in full):
                out[key] = merge(full)
            else:
                out[key] = full[-1] if AT_THE_END.search(key) else full[0]
        return out

    return merge(pages)


# ── The header of any invoice, proven by its UID ──────────────────────────────
def header_facts(data: bytes, knowledge: Optional[List[Dict[str, Any]]] = None) -> Dict[str, Any]:
    """
    {"text", "digital", "facts": {"source": "uid", "invoice_number", …}, "mark"}. Never raises.

    `text` of a scan is Tesseract's: a second reader, independent of the model.
    """
    out: Dict[str, Any] = {"text": "", "digital": False, "facts": {}, "mark": None}
    try:
        import pdfplumber
        import pypdfium2 as pdfium
        with pdfplumber.open(io.BytesIO(data)) as pdf:
            n = len(pdf.pages)
            doc = pdfium.PdfDocument(data)
            try:
                found = []
                for i in sorted({0, 1, n - 2, n - 1} & set(range(n))):
                    with kn.using(knowledge or [], pdf.pages[i].extract_text() or ""):
                        found.append(evidence(pdf, doc, i))
            finally:
                doc.close()
        out["digital"] = not found[0].scan
        out["text"] = "\n".join(e.text for e in found)
        for ev in found:
            _prove(ev, [e for e in found if e is not ev])
        proven = [e for e in found if e.proven]
        if proven and len({(_sig(e.number), e.dates[0], e.vats[0]) for e in proven}) == 1:
            e = proven[0]
            out["facts"] = {"source": "uid", "invoice_number": e.number, "invoice_date": e.dates[0], "supplier_vat": e.vats[0]}
            log.info("[UID] number %s, date and ΑΦΜ are proven", e.number)
        marks = set().union(*(e.marks for e in found))
        out["mark"] = next(iter(marks)) if len(marks) == 1 else None
    except Exception as exc:
        log.warning("[UID] not checked: %s", exc)
    return out
