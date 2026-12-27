"""
Scanned pages: the picture gets words with places, and then Template Studio reads it like a digital PDF.

Run:  pytest server/python/test_scan_text.py        (needs Tesseract with Greek, else skipped)
"""
import io
import random

import pdfplumber
import pytest
from pdf2image import convert_from_bytes
from PIL import Image, ImageFilter

import layout_template as lt
import page_splitter as ps
import scan_text as st
import template_fields as tf
from test_layout_template import SUPPLIER
from test_template_fields import MORE, form, learn

ready = pytest.mark.skipif(not st.available(), reason="no Tesseract with Greek")


def scan(pdf: bytes, angle=0.6, dpi=200) -> bytes:
    """A page from an office scanner: grey, not straight, a little blurred, with noise, as JPEG."""
    pages = []
    for page in convert_from_bytes(pdf, dpi=dpi):
        page = page.convert("L").rotate(angle, resample=Image.BICUBIC, fillcolor=250).filter(ImageFilter.GaussianBlur(0.5))
        page = Image.blend(page, Image.frombytes("L", page.size, random.Random(1).randbytes(page.width * page.height)), 0.05)
        jpeg = io.BytesIO()
        page.save(jpeg, "JPEG", quality=72, dpi=(dpi, dpi))
        pages.append(Image.open(jpeg))
    out = io.BytesIO()
    pages[0].save(out, "PDF", resolution=dpi, save_all=True, append_images=pages[1:])
    return out.getvalue()


def test_a_digital_pdf_stays_as_it_is():
    data = form()[0]
    assert st.with_text(data) == (data, False)


@ready
def test_words_stand_over_their_printed_words():
    digital = form()[0]
    data, was_scan = st.with_text(scan(digital))
    assert was_scan
    with pdfplumber.open(io.BytesIO(digital)) as a, pdfplumber.open(io.BytesIO(data)) as b:
        there = {w["text"]: w for w in b.pages[0].extract_words()}
        wide, tall = b.pages[0].width / a.pages[0].width, b.pages[0].height / a.pages[0].height
        words = [w for w in a.pages[0].extract_words() if len(w["text"]) > 5]
        found = [w for w in words if w["text"] in there]
        assert len(found) > 0.7 * len(words)
        near = [w for w in found if abs(there[w["text"]]["x0"] - w["x0"] * wide) < 12 and abs(there[w["text"]]["top"] - w["top"] * tall) < 12]
        assert len(near) > 0.8 * len(found)     # the same word can stand twice on a page


@ready
@pytest.mark.parametrize("taught_on_a_scan", [False, True], ids=["taught on a digital one", "taught on a scan"])
def test_a_template_reads_scans(taught_on_a_scan):
    taught = form()[0]
    if taught_on_a_scan:
        taught = st.with_text(scan(taught))[0]
    data, lines, net, tax, total = form(lines=MORE)
    got = tf.read_direct(st.with_text(scan(data, -0.8))[0], [learn(taught)])
    assert got, "no template matched"
    inv = got["invoice"]
    assert [(i["quantity"], i["unitPrice"], i["totalPrice"]) for i in inv["lineItems"]] == [(q, p, t) for _, _, q, p, t in lines]
    assert (inv["subtotal"], inv["vatAmount"], inv["total"]) == (net, tax, total)
    assert inv["supplierVat"] == SUPPLIER


@pytest.mark.parametrize("read, sign, price, net, want", [
    ("1", True, [50.0], [50.0], (1.0, 50.0, 50.0)),
    ("i", True, [50.0], [150.0], (3.0, 50.0, 150.0)),
    ("i", False, [50.0], [150.0], None),       # nothing printed there
    ("i", True, [50.0], [160.0], None),        # no whole quantity
    ("i", True, [50.0], [600.0], None),        # 12 is not one sign
    ("4", True, [50.0], [160.0], None),
])
def test_a_missed_quantity(monkeypatch, read, sign, price, net, want):
    monkeypatch.setattr(st, "read_box", lambda *_: read)
    monkeypatch.setattr(st, "one_sign", lambda *_: sign)
    page = type("Page", (), {"width": 600, "height": 800})
    row = [{"top": 100, "bottom": 110}]
    assert lt._missed(page, row, [{"label": "quantity", "x0": 0.3, "x1": 0.4}], [], price, net, 0.0, 0.0) == want


@pytest.mark.parametrize("net, vat, total, rates, want", [
    (504.80, 121.49, 625.95, [24], ("vat_total", 121.15)),
    (189.80, 45.55, 239.30, [24], ("grand_total", 235.35)),
    (189.80, 45.55, 239.30, [13], None),           # the lines say 13%
    (189.80, 40.00, 239.30, [], None),             # nothing proves either of them
])
def test_two_totals_prove_the_third(net, vat, total, rates, want):
    assert tf.third_total(net, vat, total, rates) == want


@ready
def test_a_lost_comma_is_found_again():
    from PIL import ImageDraw, ImageFont
    font = ImageFont.truetype("DejaVuSans.ttf", 30)
    page = Image.new("RGB", (900, 400), "white")
    draw = ImageDraw.Draw(page)
    words = []
    for n, (shown, read) in enumerate((("504,80", "504,80"), ("121,15", "12115"), ("625,95", "625,95"))):
        wide = draw.textlength(shown, font=font)
        draw.text((700 - wide, 80 + 70 * n), shown, fill="black", font=font)
        words.append(st.Word(read, 700 - wide, 84 + 70 * n, 700, 114 + 70 * n, (0, n)))
    words.append(st.Word("16561", 100, 84, 190, 114, (0, 9)))      # a postcode stands alone
    assert [w.text for w in st._amounts(page, words)] == ["504,80", "121,15", "625,95", "16561"]


@ready
def test_a_page_is_read_once(monkeypatch):
    data = scan(form()[0])
    first = st.prepare(data)
    monkeypatch.setattr(st, "_read", lambda *_: pytest.fail("read again"))
    assert st.prepare(data) == first


def test_without_tesseract_the_scan_goes_to_the_model(monkeypatch):
    data = scan(form()[0])
    monkeypatch.setattr(st, "available", lambda: False)
    assert st.with_text(data)[0] == data
    with pdfplumber.open(io.BytesIO(data)) as pdf:
        assert ps.is_scan(pdf.pages[0])


def test_no_name_is_missing():
    """The service has many ways through it, and a forgotten import shows only on one of them."""
    flakes = pytest.importorskip("pyflakes.api")
    from pathlib import Path
    from pyflakes import reporter
    said = io.StringIO()
    for name in ("vlm_service", "layout_routes", "scan_text", "layout_template", "template_fields", "page_splitter", "reliability", "locate"):
        flakes.checkPath(str(Path(st.__file__).with_name(f"{name}.py")), reporter.Reporter(said, said))
    assert "undefined name" not in said.getvalue()
