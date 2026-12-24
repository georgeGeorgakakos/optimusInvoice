"""
Tests for Template Studio's reader, on generated Greek invoices.

    pip install pytest pdfplumber reportlab
    pytest server/python/test_layout_template.py
"""
import io
import os
import sys

import pytest

pytest.importorskip("reportlab")
pdfplumber = pytest.importorskip("pdfplumber")
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import layout_template as lt  # noqa: E402
from reportlab.pdfbase import pdfmetrics  # noqa: E402
from reportlab.pdfbase.ttfonts import TTFont  # noqa: E402
from reportlab.pdfgen import canvas  # noqa: E402

FONT = next((p for p in (
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    r"C:\Windows\Fonts\arial.ttf",
    "/System/Library/Fonts/Supplemental/Arial.ttf",
) if os.path.exists(p)), None)
if FONT is None:
    pytest.skip("no font with Greek letters found", allow_module_level=True)
pdfmetrics.registerFont(TTFont("Greek", FONT))

W, H = 595, 842
SUPPLIER = "123456783"      # made up, valid checksum
CLIENT = "987654324"


def gr(v, d=2):
    return f"{v:,.{d}f}".replace(",", "_").replace(".", ",").replace("_", ".")


PRODUCTS = [
    ("74245", "Ελαιόλαδο", 12, 38.50), ("74333", "Φέτα ΠΟΠ", 40, 9.80),
    ("74677", "Ρύζι Καρολίνα", 60, 1.45), ("74810", "Φακές ψιλές", 48, 1.65),
    ("75001", "Μέλι θυμαρίσιο", 10, 11.90), ("75120", "Γίγαντες", 30, 2.35),
    ("75233", "Αλάτι", 1, 1437.00),
]


def invoice(lines, long=False, wrap=False, headings=None, discount=0, qty3=False,
            dx=0, print_sum=True, vat=SUPPLIER, pages=1):
    """→ (pdf bytes, expected lines)"""
    names = headings or ["Κωδικός", "Περιγραφή", "Ποσότητα", "Τιμή", "Εκπτ.", "Αξία"]
    x = [40, 92, 385, 440, 480, 555]
    buf = io.BytesIO()
    c = canvas.Canvas(buf, (W, H))
    truth, total, per = [], 0.0, -(-len(lines) // pages)

    def put(i, y, text):
        (c.drawString if i < 2 else c.drawRightString)(x[i] + dx, y, text)

    for pg in range(pages):
        c.setFont("Greek", 9)
        c.drawString(40, 805, "Αφοί Δειγματίδη Α.Ε.")
        c.drawString(40, 791, f"ΑΦΜ: {vat}  Τηλ. 2101234567")
        c.drawString(330, 805, "ΤΔΑ-2048  14/12/2026")
        c.drawString(330, 791, f"Πελάτης ΑΦΜ: EL{CLIENT}")
        y = 700
        if pg == 0 or not wrap:
            for i, n in enumerate(names):
                if i != 4 or discount:
                    put(i, y, n)
        for code, desc, q, p in lines[pg * per:(pg + 1) * per]:
            y -= 18
            if long:
                desc += " εξαιρετικής ποιότητας σε συσκευασία"
            net = round(q * p * (1 - discount / 100), 2)
            total += net
            cells = [code, desc, gr(q, 3) if qty3 else str(q), gr(p),
                     gr(discount) if discount else "", gr(net)]
            for i, t in enumerate(cells):
                if t:
                    put(i, y, t)
            if wrap:
                y -= 12
                put(1, y, "παρτίδα Α7")
                desc += " παρτίδα Α7"
            truth.append((code, desc, float(q), p, net))
        if pg == pages - 1:
            y -= 40
            if print_sum:
                c.drawRightString(480, y, "Καθαρή αξία")
                c.drawRightString(555, y, gr(total))
            c.drawRightString(480, y - 14, "ΦΠΑ 24%")
            c.drawRightString(555, y - 14, gr(total * 0.24))
            c.drawRightString(480, y - 28, "Σύνολο")
            c.drawRightString(555, y - 28, gr(total * 1.24))
        c.showPage()
    c.save()
    return buf.getvalue(), truth


def got(res):
    return [(i["supplierCode"], i["description"], i["quantity"], i["unitPrice"], i["totalPrice"])
            for i in res["items"]]


def learn(data):
    """What Template Studio does: suggest, then store with the headings."""
    with pdfplumber.open(io.BytesIO(data)) as pdf:
        layout = lt.suggest_layout(pdf.pages[0])
        layout["headings"] = lt.capture_headings(pdf.pages[0], layout["segments"], layout["top"])
    return layout


def read(data, template):
    with pdfplumber.open(io.BytesIO(data)) as pdf:
        return lt.read_with_template(pdf, template)


CASES = {
    "simple": {},
    "long descriptions": {"long": True},
    "wrapped descriptions": {"long": True, "wrap": True},
    "unusual headings": {"headings": ["Αρ.Υλ.", "Εμπόρευμα", "Τμχ", "Χονδρ.", "Έκπτ.", "Ποσό"]},
    "line discount": {"discount": 10},
    "three-decimal quantities": {"qty3": True},
}


@pytest.mark.parametrize("kwargs", CASES.values(), ids=CASES.keys())
def test_learn_from_one_invoice_read_the_next(kwargs):
    template = learn(invoice(PRODUCTS[:4], **kwargs)[0])
    assert template["detected"]
    data, truth = invoice(PRODUCTS[2:], **kwargs)
    res = read(data, template)
    assert res["trusted"], res["reasons"]
    assert got(res) == truth


def test_second_page_without_headings():
    template = learn(invoice(PRODUCTS[:4], wrap=True)[0])
    data, truth = invoice(PRODUCTS, wrap=True, pages=2)
    res = read(data, template)
    assert res["trusted"], res["reasons"]
    assert got(res) == truth


def test_changed_layout_is_refused():
    template = learn(invoice(PRODUCTS[:4])[0])
    assert not read(invoice(PRODUCTS[:4], dx=-35)[0], template)["trusted"]


def test_missing_sum_is_refused():
    template = learn(invoice(PRODUCTS[:4])[0])
    res = read(invoice(PRODUCTS[:4], print_sum=False)[0], template)
    assert not res["trusted"] and "not printed" in res["reasons"][0]


def test_layout_problems():
    seg = lambda l, a, b: {"label": l, "x0": a, "x1": b}  # noqa: E731
    assert lt.layout_problems({"segments": [seg("description", 0, .5), seg("net_amount", .5, 1)]})
    ok = [seg("description", 0, .4), seg("quantity", .4, .6), seg("unit_price", .6, .8), seg("net_amount", .8, 1)]
    assert lt.layout_problems({"segments": ok}) == []
    assert lt.layout_problems({"segments": ok[:3] + [seg("net_amount", .7, 1)]})


def test_address_with_three_numbers_is_not_the_table():
    """Kotsovolos: street, postcode and ΑΦΜ in one row, then "ΣΥΝΟΛΟ" above the table."""
    from reportlab.pdfgen import canvas
    data, truth = invoice(PRODUCTS[:4])
    from pypdf import PdfReader, PdfWriter
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=(595, 842))
    c.setFont("Helvetica", 6)
    c.drawString(300, 800, "Street 90 TK 141 21 tel 2102899999 no 3759")
    c.drawString(300, 790, "TOTAL 349.99")
    c.save()
    page = PdfReader(io.BytesIO(data)).pages[0]
    page.merge_page(PdfReader(io.BytesIO(buf.getvalue())).pages[0])
    out, w = io.BytesIO(), PdfWriter()
    w.add_page(page)
    w.write(out)
    template = learn(out.getvalue())
    assert template["detected"]
    assert got(read(out.getvalue(), template)) == truth


def test_find_vats():
    assert lt.find_vats(f"ΑΦΜ {SUPPLIER} EL{CLIENT} DE123456789 τηλ 2101234567 123456789") == [
        SUPPLIER, CLIENT, "DE123456789"]


def test_apply_templates_replaces_lines_and_keeps_vat():
    template = {"id": 7, "vat": SUPPLIER, **learn(invoice(PRODUCTS[:4])[0])}
    data, truth = invoice(PRODUCTS[2:])
    inv = {"currency": "EUR", "lineItems": [{"description": "wrong", "totalPrice": 1, "vatRate": 24}]}
    info = lt.apply_templates(data, inv, [template])
    assert info["used"] and info["id"] == 7 and info["lines"] == len(truth)
    assert [li["totalPrice"] for li in inv["lineItems"]] == [t[4] for t in truth]
    assert {li["vatRate"] for li in inv["lineItems"]} == {24}


def test_apply_templates_leaves_others_alone():
    template = {"id": 7, "vat": SUPPLIER, **learn(invoice(PRODUCTS[:4])[0])}
    before = [{"description": "model", "totalPrice": 1}]
    inv = {"lineItems": list(before)}
    assert lt.apply_templates(invoice(PRODUCTS[:3], vat="123456795")[0], inv, [template]) is None
    info = lt.apply_templates(invoice(PRODUCTS[:3], dx=-35)[0], inv, [template])
    assert info["used"] is False and inv["lineItems"] == before
    assert lt.apply_templates(b"not a pdf", inv, [template]) is None
