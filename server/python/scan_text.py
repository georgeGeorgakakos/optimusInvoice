#!/usr/bin/env python3
"""
scan_text.py — gives a scanned page the text and the places that a digital PDF has
==================================================================================

Template Studio, the page layout reader and the checks beside the PDF all work with words and their
places. A scan has only a picture. Here the picture is straightened, Tesseract reads the words, and
they are written behind the picture as invisible text, each one exactly over its printed word. After
that the page is read like a digital one, by the same code.

A letter can still be misread. So nobody treats such a page as digital when it says how sure a value
is (reliability.py), and an invoice is only finished without a model when its numbers prove it.

OCR runs with the program `tesseract` (Docker), or behind OCR_SERVICE_URL (desktop app).
"""
from __future__ import annotations

import hashlib
import io
import logging
import os
import re
import shutil
import subprocess
import threading
import unicodedata
from collections import OrderedDict
from typing import Dict, List, NamedTuple, Optional, Tuple

import page_splitter as ps

log = logging.getLogger("scan_text")

DPI = int(os.getenv("SCAN_DPI", "300"))
SECONDS = float(os.getenv("SCAN_SECONDS", "120"))
SERVICE = os.getenv("OCR_SERVICE_URL", "").rstrip("/")
MAX_PAGES = int(os.getenv("SCAN_MAX_PAGES", "10"))
SURE = 25                   # below it Tesseract mostly sees dirt or a line of the table


class Word(NamedTuple):
    text: str
    x0: float
    y0: float
    x1: float
    y1: float
    line: Tuple[int, ...]
    sure: float = 0.0


def available() -> bool:
    return bool(SERVICE or shutil.which(os.getenv("TESSERACT", "tesseract")))


# ── The picture ───────────────────────────────────────────────────────────────
def tilt(image) -> float:
    """How many degrees the page has to be turned. The rows of text are then the sharpest."""
    from PIL import Image, ImageOps
    small = ImageOps.invert(ImageOps.autocontrast(image.convert("L").resize((700, max(1, 700 * image.height // image.width)), Image.BILINEAR)))
    w, h = small.size

    def sharp(angle: float) -> float:
        turned = small.rotate(angle, resample=Image.BILINEAR, fillcolor=0).crop((w // 20, h // 20, w - w // 20, h - h // 20))
        rows = turned.resize((1, turned.height), Image.BOX).tobytes()
        return sum((a - b) ** 2 for a, b in zip(rows, rows[1:]))
    best = max((a / 2 for a in range(-10, 11)), key=sharp)
    best = max((best + a / 10 for a in range(-4, 5)), key=sharp)
    return best if abs(best) >= 0.1 and sharp(best) > 1.03 * sharp(0) else 0.0


def _tsv(png: bytes, mode: str) -> str:
    if SERVICE:
        import httpx
        r = httpx.post(f"{SERVICE}/read?dpi={DPI}&mode={mode}", content=png, headers={"Content-Type": "image/png"}, timeout=SECONDS, trust_env=False)
        r.raise_for_status()
        return r.text
    exe = shutil.which(os.getenv("TESSERACT", "tesseract"))
    if not exe:
        raise RuntimeError("Tesseract is not installed")
    env = {**os.environ, "OMP_THREAD_LIMIT": os.getenv("OMP_THREAD_LIMIT", "1")}
    got = subprocess.run([exe, "stdin", "stdout", "-l", "ell+eng", "--dpi", str(DPI), "--psm", mode, "tsv"], input=png, capture_output=True, timeout=SECONDS, env=env)
    if got.returncode:
        raise RuntimeError(got.stderr.decode("utf-8", "replace")[:200])
    return got.stdout.decode("utf-8", "replace")


def without_lines(image):
    """The lines of tables and boxes are removed, only for reading. In a narrow cell Tesseract takes them for letters."""
    from PIL import Image, ImageChops
    grey = image.convert("L")
    dark = grey.point(lambda v: 255 if v < 150 else 0)
    marks = Image.new("L", grey.size, 0)
    for down, long in ((True, DPI // 5), (False, DPI // 3)):        # 5 and 8 mm: longer than any part of a letter
        run, reach = dark, 1
        while reach < long:                                         # what stays is the start of a run of that length
            step = min(reach, long - reach)
            run, reach = ImageChops.darker(run, _moved(run, 0 if down else -step, -step if down else 0)), reach + step
        reach = 1
        while reach < long:                                         # and back to its whole length
            step = min(reach, long - reach)
            run, reach = ImageChops.lighter(run, _moved(run, 0 if down else step, step if down else 0)), reach + step
        for d in (-2, -1, 0, 1, 2):                                 # the grey edges of the line
            marks = ImageChops.lighter(marks, _moved(run, d if down else 0, 0 if down else d))
    return Image.composite(Image.new("L", grey.size, 255), grey, marks)


def _moved(image, dx: int, dy: int):
    from PIL import Image
    out = Image.new("L", image.size, 0)
    out.paste(image, (dx, dy))
    return out


# 11 finds words anywhere, 4 reads line by line. "n": from the picture without the lines of the tables.
# Each one sees words that the other one misses.
MODES = tuple(os.getenv("SCAN_MODES", "11n,4").split(","))


def _read(image) -> List[Word]:
    from concurrent.futures import ThreadPoolExecutor

    def one(mode: str) -> str:
        buf = io.BytesIO()
        (without_lines(image) if mode.endswith("n") else image.convert("L")).save(buf, "PNG", compress_level=1)
        return _tsv(buf.getvalue(), mode.rstrip("n"))
    with ThreadPoolExecutor(len(MODES)) as pool:
        found = [words_of(t, n) for n, t in enumerate(pool.map(one, MODES))]
    words = together(found)
    return _amounts(image, words) + _lone(image, words)


AMOUNT = re.compile(r"-?(\d{1,3}([.,]\d{3})+|\d+)[.,]\d{2}")


def _amounts(image, words: List[Word]) -> List[Word]:
    """
    In a column of amounts, "12115" or "3:136;21" is an amount whose signs were lost. One comma decides
    whether the totals can be proven, so these few are enlarged and read once more, together.
    """
    from PIL import Image
    good = [w for w in words if AMOUNT.fullmatch(w.text)]

    def damaged(w: Word) -> bool:
        if not re.fullmatch(r"[\d.,:;'·]{4,}", w.text) or AMOUNT.fullmatch(w.text) or sum(c.isdigit() for c in w.text) < 3:
            return False
        tall = w.y1 - w.y0      # amounts are aligned on the right
        return any(abs(g.x1 - w.x1) < 0.5 * tall and abs(g.y0 - w.y0) > 0.5 * tall for g in good)
    bad = [i for i, w in enumerate(words) if damaged(w)][:30]
    if not bad:
        return words
    clean, parts = without_lines(image), []
    for i in bad:
        w = words[i]
        room = 0.25 * (w.y1 - w.y0)
        part = clean.crop((int(w.x0 - 2 * room), int(w.y0 - room), int(w.x1 + 2 * room), int(w.y1 + room)))
        parts.append(part.resize((max(1, round(72 * part.width / part.height)), 72), Image.LANCZOS))
    sheet = Image.new("L", (max(p.width for p in parts) + 160, 130 * len(parts) + 60), 255)
    for n, p in enumerate(parts):
        sheet.paste(p, (80, 60 + 130 * n))
    buf = io.BytesIO()
    sheet.save(buf, "PNG")
    lines: Dict[int, List[Word]] = {}
    for w in words_of(_tsv(buf.getvalue(), "6")):
        lines.setdefault(int(((w.y0 + w.y1) / 2 - 31) // 130), []).append(w)
    out = list(words)
    for n, i in enumerate(bad):
        text = "".join(w.text for w in sorted(lines.get(n, []), key=lambda w: w.x0))
        if AMOUNT.fullmatch(text):
            out[i] = out[i]._replace(text=text)
    return out


def _lone(image, words: List[Word]) -> List[Word]:
    """
    Tesseract often leaves out a short number that stands alone: "1" is the most common quantity, and "71" can
    be the invoice number. Signs that belong to no word are put side by side and read together.
    """
    from PIL import Image
    rows: List[List[Word]] = []
    for w in sorted(words, key=lambda w: w.y0 + w.y1):
        if rows and abs((w.y0 + w.y1) - (rows[-1][-1].y0 + rows[-1][-1].y1)) < w.y1 - w.y0:
            rows[-1].append(w)
        else:
            rows.append([w])
    rows = [r for r in rows if len(r) >= 2]
    if not rows:
        return []
    clean = without_lines(image)
    dark, signs = clean.point(lambda v: 255 if v < 140 else 0), []
    for n, row in enumerate(rows):
        tall = sorted(w.y1 - w.y0 for w in row)[len(row) // 2]
        top, bottom = int(min(w.y0 for w in row) - 0.15 * tall), int(max(w.y1 for w in row) + 0.15 * tall)
        ink = dark.crop((0, top, dark.width, bottom)).resize((dark.width, 1), Image.BOX).tobytes()
        runs: List[List[int]] = []
        for x, v in enumerate(ink):
            if v:
                if runs and x - runs[-1][1] < 0.6 * tall:
                    runs[-1][1] = x + 1
                else:
                    runs.append([x, x + 1])
        for a, b in runs:
            if not 3 <= b - a <= 2.4 * tall or any(w.x0 - 0.3 * tall < b and a < w.x1 + 0.3 * tall and w.y0 < bottom and top < w.y1 for w in words):
                continue
            up, down = dark.crop((a, top, b, bottom)).getbbox()[1::2]
            if 0.6 * tall <= down - up <= 1.25 * tall:
                signs.append((a, top + up, b, top + down, n))
    signs = signs[:60]
    if not signs:
        return []
    strip, x, places = Image.new("L", (200 * len(signs) + 100, 128), 255), 60, []
    for a, up, b, down, _ in signs:
        part = clean.crop((a - 2, up - 2, b + 2, down + 2))
        part = part.resize((max(1, round(48 * part.width / part.height)), 48), Image.LANCZOS)
        strip.paste(part, (x, 40))
        places.append(x + part.width / 2)
        x += 200
    buf = io.BytesIO()
    strip.save(buf, "PNG")
    out = []
    for w in words_of(_tsv(buf.getvalue(), "7")):
        if re.fullmatch(r"\d{1,4}", w.text):
            i = min(range(len(places)), key=lambda i: abs(places[i] - (w.x0 + w.x1) / 2))
            if abs(places[i] - (w.x0 + w.x1) / 2) < 40:
                a, up, b, down, n = signs[i]
                out.append(Word(w.text, a, up, b, down, (len(MODES), n, i), w.sure))
    return out


def together(found: List[List[Word]]) -> List[Word]:
    """One word for each place: the one that Tesseract was surer of."""
    out: List[Word] = []
    for w in sorted((w for ws in found for w in ws), key=lambda w: (-w.sure, w.x0)):
        area = (w.x1 - w.x0) * (w.y1 - w.y0)
        if not any((min(w.x1, o.x1) - max(w.x0, o.x0)) > 0 and (min(w.y1, o.y1) - max(w.y0, o.y0)) > 0
                   and (min(w.x1, o.x1) - max(w.x0, o.x0)) * (min(w.y1, o.y1) - max(w.y0, o.y0)) > 0.3 * min(area, (o.x1 - o.x0) * (o.y1 - o.y0)) for o in out):
            out.append(w)
    return out


def words_of(tsv: str, mode: int = 0) -> List[Word]:
    out = []
    for row in tsv.splitlines():
        c = row.split("\t")
        if len(c) < 12 or c[0] != "5":
            continue
        text = unicodedata.normalize("NFC", c[11].strip().replace("\u00b5", "μ"))     # the micro sign is a Greek m
        x, y, w, h = (float(v) for v in c[6:10])
        if float(c[10]) < SURE or w < 2 or h < 4 or not re.search(r"[\w%€$£]", text):
            continue
        text = text.strip("|[]{}_~‘’“”«»\\") or text
        out.append(Word(text, x, y, x + w, y + h, (mode, *(int(v) for v in c[1:5])), float(c[10])))
    return out


def read_picture(image) -> Tuple[object, List[Word]]:
    """The straight picture and its words. A page on its side is turned."""
    best: Tuple[object, List[Word]] = (image, [])
    for quarter in (0, 90, 270, 180):
        turned = image.rotate(quarter, expand=True) if quarter else image
        angle = tilt(turned)
        if angle:
            from PIL import Image
            turned = turned.rotate(angle, resample=Image.BICUBIC, fillcolor=(255, 255, 255) if turned.mode == "RGB" else 255)
        words = _read(turned)
        if _sense(words) > _sense(best[1]) or not best[1]:
            best = (turned, words)
        if _sense(best[1]) >= 12:
            break
    return best


def _sense(words: List[Word]) -> int:
    """Longer words and numbers. A page that is upside down gives almost none."""
    return sum(bool(re.fullmatch(r"[^\W\d_]{4,}[.:,]?|\d{1,3}(?:[.,]\d{3})*[.,]\d{2}|\d{2}[/.-]\d{2}[/.-]\d{2,4}|\d{8,}", w.text)) for w in words)


def read_box(page, box: Dict[str, float]) -> str:
    """One value, enlarged and alone. `page` is a pdfplumber page, `box` in its points."""
    key = (hash(tuple((c["text"], round(c["x0"])) for c in page.chars[:400])), *(round(box[k]) for k in ("x0", "y0", "x1", "y1")))
    if key not in _boxes:
        if len(_boxes) > 500:
            _boxes.clear()
        _boxes[key] = _read_box(page, box)
    return _boxes[key]


_boxes: Dict[tuple, str] = {}


def _enlarged(page, box: Dict[str, float], room: float):
    zoom = 400 / 72
    whole = getattr(page, "_big", None)
    if whole is None:
        whole = page._big = without_lines(page.to_image(resolution=400).original.convert("RGB"))
    return whole.crop(tuple(int(v * zoom) for v in (max(0, box["x0"] - room), max(0, box["y0"] - 2.5), min(page.width, box["x1"] + room), min(page.height, box["y1"] + 2.5))))


def one_sign(page, box: Dict[str, float]) -> bool:
    """There is something printed in the box, not wider than one digit."""
    part = _enlarged(page, box, 0)
    ink = part.point(lambda v: 255 if v < 140 else 0).getbbox()
    return bool(ink) and ink[3] - ink[1] >= 0.25 * part.height and ink[2] - ink[0] <= ink[3] - ink[1]


def _read_box(page, box: Dict[str, float]) -> str:
    from PIL import Image
    part = _enlarged(page, box, 3)
    if min(part.size) < 12:
        return ""
    room = Image.new("L", (part.width + 80, part.height + 80), 255)
    room.paste(part, (40, 40))
    buf = io.BytesIO()
    room.save(buf, "PNG")
    try:
        return " ".join(w.text for w in words_of(_tsv(buf.getvalue(), "7")))
    except Exception as exc:
        log.warning("[Scan] a box was not read again: %s", str(exc)[:120])
        return ""


# ── The new page ──────────────────────────────────────────────────────────────
def page_pdf(image, words: List[Word]) -> bytes:
    """One page: the picture, and behind it the words. Each word is stretched to the width of the printed one."""
    k = 72 / DPI
    width, height = image.width * k, image.height * k
    lines: Dict[Tuple[int, ...], List[Word]] = {}
    for w in words:
        lines.setdefault(w.line, []).append(w)
    text = ["BT 3 Tr"]
    used = set()
    for row in lines.values():
        # One size and one height for the whole line, as in print. "ag" and "62" are not equally tall.
        size = max(3.0, sorted(w.y1 - w.y0 for w in row)[len(row) // 2] * k)
        middle = height - sorted(w.y0 + w.y1 for w in row)[len(row) // 2] / 2 * k
        for w in row:
            codes = [ord(c) for c in w.text if ord(c) < 0x10000]
            if not codes:
                continue
            used.update(codes)
            scale = 100 * (w.x1 - w.x0) * k / (len(codes) * 0.5 * size)
            text.append(f"/F {size:.2f} Tf {scale:.2f} Tz 1 0 0 1 {w.x0 * k:.2f} {middle - size / 2:.2f} Tm <{''.join(f'{c:04X}' for c in codes)}> Tj")
    text.append("ET")
    jpeg = io.BytesIO()
    image.convert("RGB").save(jpeg, "JPEG", quality=85)
    content = "\n".join(text + [f"q {width:.2f} 0 0 {height:.2f} 0 0 cm /I Do Q"]).encode()
    letters = sorted(used)
    maps = b"".join(f"{len(letters[i:i + 100])} beginbfchar\n".encode() + b"".join(f"<{c:04X}> <{c:04X}>\n".encode() for c in letters[i:i + 100]) + b"endbfchar\n" for i in range(0, len(letters), 100))
    cmap = (b"/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /U def /CMapType 2 def\n1 begincodespacerange <0000> <FFFF> endcodespacerange\n" + maps + b"endcmap CMapName currentdict /CMap defineresource pop end end")

    def stream(head: str, body: bytes) -> bytes:
        return f"<< {head} /Length {len(body)} >>\nstream\n".encode() + body + b"\nendstream"
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {width:.2f} {height:.2f}] /Contents 4 0 R /Resources << /Font << /F 5 0 R >> /XObject << /I 9 0 R >> >> >>".encode(),
        stream("", content),
        b"<< /Type /Font /Subtype /Type0 /BaseFont /Behind /Encoding /Identity-H /DescendantFonts [6 0 R] /ToUnicode 8 0 R >>",
        b"<< /Type /Font /Subtype /CIDFontType2 /BaseFont /Behind /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /DW 500 /FontDescriptor 7 0 R >>",
        b"<< /Type /FontDescriptor /FontName /Behind /Flags 4 /FontBBox [0 0 500 1000] /ItalicAngle 0 /Ascent 1000 /Descent 0 /CapHeight 1000 /StemV 80 >>",
        stream("", cmap),
        stream(f"/Type /XObject /Subtype /Image /Width {image.width} /Height {image.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode", jpeg.getvalue()),
    ]
    out, places = bytearray(b"%PDF-1.5\n"), []
    for n, body in enumerate(objects, 1):
        places.append(len(out))
        out += f"{n} 0 obj\n".encode() + body + b"\nendobj\n"
    start = len(out)
    out += f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode() + b"".join(f"{p:010d} 00000 n \n".encode() for p in places)
    out += f"trailer << /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{start}\n%%EOF".encode()
    return bytes(out)


# ── The whole PDF ─────────────────────────────────────────────────────────────
_done: "OrderedDict[str, Tuple[bytes, bool]]" = OrderedDict()
_lock = threading.Lock()
_busy: Dict[str, threading.Lock] = {}


def scanned_pages(data: bytes) -> List[int]:
    import pdfplumber
    with pdfplumber.open(io.BytesIO(data)) as pdf:
        return [i for i, p in enumerate(pdf.pages[:MAX_PAGES]) if len((p.extract_text() or "").strip()) <= 50]


_ready: "OrderedDict[str, bytes]" = OrderedDict()


def prepare(data: bytes) -> bytes:
    """For the studio: hidden text without Greek removed, and text for scans. It asks at every click, so the result is kept."""
    key = hashlib.sha256(data).hexdigest()
    if key not in _ready:
        _ready[key] = with_text(ps.without_bad_text(data))[0]
        while len(_ready) > 6:
            _ready.popitem(last=False)
    return _ready[key]


def with_text(data: bytes) -> Tuple[bytes, bool]:
    """The PDF with text on its scanned pages, and whether there was such a page. Never raises: without OCR it stays as it is."""
    key = hashlib.sha256(data).hexdigest()
    with _lock:
        mine = _busy.setdefault(key, threading.Lock())
    with mine:                              # the studio asks several times for one invoice; other scans go on
        with _lock:
            if key in _done:
                _done.move_to_end(key)
                return _done[key]
        out = data, False
        try:
            scans = scanned_pages(data)
            if scans and available():
                out = _rebuild(data, scans), True
        except Exception as exc:
            log.warning("[Scan] no text for this scan: %s", str(exc)[:200] or type(exc).__name__)
            return data, False
        with _lock:
            _done[key] = out
            while len(_done) > 6:
                _done.popitem(last=False)
            for old in [k for k, lock in _busy.items() if k != key and k not in _done and not lock.locked()]:
                del _busy[old]
        return out


def forget() -> None:
    """For measuring: the next reading starts from nothing."""
    with _lock:
        _done.clear()
        _ready.clear()


def _rebuild(data: bytes, scans: List[int]) -> bytes:
    import time
    import pypdfium2 as pdfium
    t0, found = time.perf_counter(), 0
    pdf, new = pdfium.PdfDocument(data), pdfium.PdfDocument.new()
    try:
        for i in range(len(pdf)):
            if i not in scans:
                new.import_pages(pdf, [i])
                continue
            image, words = read_picture(pdf[i].render(scale=DPI / 72).to_pil().convert("RGB"))
            found += len(words)
            one = pdfium.PdfDocument(page_pdf(image, words))
            new.import_pages(one)
            one.close()
        buf = io.BytesIO()
        new.save(buf)
    finally:
        new.close()
        pdf.close()
    log.info("[Scan] %d words on %d page(s) in %.1fs", found, len(scans), time.perf_counter() - t0)
    return buf.getvalue()
