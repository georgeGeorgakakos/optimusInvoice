"""
How many invoices are in one PDF, and which pages belong together.

    pytest server/python/test_page_splitter.py
"""
import base64
import hashlib
import io
import shutil

import pytest
from PIL import Image
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas

from test_layout_template import CLIENT, SUPPLIER, pdfplumber
import page_splitter as ps

OTHER = "094014201"
needs_ocr = pytest.mark.skipif(not ps.ocr_ready(), reason="Tesseract is not installed")


def book(*pages, pictures=None, hidden=False):
    """Each page is a list of lines. `pictures`: a picture for each page, with the lines hidden under it."""
    buf = io.BytesIO()
    c = canvas.Canvas(buf, (595, 842))
    for i, lines in enumerate(pages):
        c.setFont("Greek", 9)
        text = c.beginText(40, 790)
        text.setFont("Greek", 9)
        text.setLeading(15)
        if hidden:
            text.setTextRenderMode(3)
        for line in lines:
            text.textLine(line)
        c.drawText(text)
        if pictures:
            c.drawImage(ImageReader(pictures[i]), 0, 0, 595, 842)
        c.showPage()
    c.save()
    return buf.getvalue()


def picture(lines):
    pdf = pdfplumber.open(io.BytesIO(book(lines)))
    return pdf.pages[0].to_image(resolution=200).original.convert("RGB")


def starts(data, **k):
    got = ps.split(data, **k)
    assert [p for i in got["invoices"] for p in i["pages"]] == list(range(1, got["pages"] + 1))      # no page is lost
    return [i["pages"] for i in got["invoices"]], got["invoices"]


def head(number, vat=SUPPLIER, day="30/11/2026", title="ΤΙΜΟΛΟΓΙΟ ΠΩΛΗΣΗΣ"):
    return ["Προμηθευτής Α.Ε.", f"ΑΦΜ: {vat}", title, f"Αριθμός τιμολογίου: {number}", f"Ημερομηνία: {day}", f"Πελάτης ΑΦΜ: {CLIENT}"]


def total(net, vat, all_):
    return [f"Καθαρή αξία {net}", f"ΦΠΑ {vat}", f"Σύνολο {all_}"]


A, B = total("100,00", "24,00", "124,00"), total("200,00", "48,00", "248,00")
ROWS = [f"Προϊόν {i}   2   5,00   10,00" for i in range(12)]


@pytest.mark.parametrize("pages, want", [
    ([head("A-1") + A, head("A-2") + B], [[1], [2]]),
    ([head("A-1") + ROWS, head("A-1") + A, head("A-2") + B], [[1, 2], [3]]),                              # the header is repeated
    ([head("A-1") + ROWS + ["Σελίδα 1 από 3"], ROWS + ["Σελίδα 2 από 3"], A + ["Σελίδα 3 από 3"], head("A-2") + B + ["Σελίδα 1 από 1"]], [[1, 2, 3], [4]]),
    ([head("A-1") + ROWS + ["Εις μεταφορά 60,00"], ["Εκ μεταφοράς 60,00"] + ROWS + A], [[1, 2]]),
    ([head("A-1") + ROWS, ROWS + A], [[1, 2]]),                                                           # nothing but the total at the end
    ([head("A-1") + A, ["Όροι πώλησης", "Τα εμπορεύματα ταξιδεύουν με ευθύνη του αγοραστή"], head("A-2") + B], [[1, 2], [3]]),
    ([head("A-1") + A, [], head("A-2") + B, []], [[1, 2], [3, 4]]),                                        # blank backs
    ([head("A-1") + A, head("A-1", vat=OTHER) + B], [[1], [2]]),                                          # the same number of another supplier
    ([head("A-1") + A, head("A-1") + A], [[1, 2]]),
], ids=["two", "repeated header", "page marks", "carried forward", "total at the end", "terms", "blank backs", "other supplier", "a copy"])
def test_which_pages_belong_together(pages, want):
    got, notes = starts(book(*pages))
    assert got == want, [n["why"] for n in notes]


@pytest.mark.parametrize("pages, want", [
    ([["Muster GmbH", "USt-IdNr. DE123456789", "Rechnung", "Rechnungsnummer: R-7001", "Rechnungsdatum: 30.12.2026", "Beratung 100,00", "Seite 1 von 2"],
      ["Muster GmbH", "Nettobetrag 100,00", "MwSt 19% 19,00", "Rechnungsbetrag 119,00", "Seite 2 von 2"],
      ["Muster GmbH", "USt-IdNr. DE123456789", "Rechnung", "Rechnungsnummer: R-7002", "Nettobetrag 200,00", "MwSt 19% 38,00", "Rechnungsbetrag 238,00", "Seite 1 von 1"]], [[1, 2], [3]]),
    ([["Exemple SARL", "TVA FR40303265045", "Facture n° F2026-118", "Date: 02/12/2026", "Total HT 100,00", "TVA 20,00", "Total TTC 120,00"],
      ["Exemple SARL", "TVA FR40303265045", "Facture n° F2026-119", "Date: 02/12/2026", "Total HT 50,00", "TVA 10,00", "Total TTC 60,00"]], [[1], [2]]),
    ([["Acme Inc", "Invoice", "Invoice number INV-0042", "Date of issue November 30, 2026", "Subscription $1,200.00", "Page 1 of 2"], ["Subtotal $1,200.00", "Total $1,200.00", "Page 2 of 2"],
      ["Widget LLC", "Invoice", "Invoice number 9-77", "Total $80.00", "Page 1 of 1"]], [[1, 2], [3]]),
    ([["Esempio S.r.l.", "P.IVA IT12345678901", "Fattura n. 15/2026", "Imponibile 100,00", "IVA 22,00", "Totale 122,00"],
      ["Esempio S.r.l.", "P.IVA IT12345678901", "Fattura n. 16/2026", "Imponibile 10,00", "IVA 2,20", "Totale 12,20"]], [[1], [2]]),
    ([["Przyklad Sp. z o.o.", "Faktura nr FV/12/2026", "Strona 1 z 2"], ["Razem 123,00", "Strona 2 z 2"], ["Przyklad Sp. z o.o.", "Faktura nr FV/13/2026", "Strona 1 z 1"]], [[1, 2], [3]]),
    ([["Ejemplo SL", "Factura N.º 2026-5", "Página 1 de 2"], ["Total 121,00", "Página 2 de 2"], ["Ejemplo SL", "Factura N.º 2026-6", "Total 50,00"]], [[1, 2], [3]]),
], ids=["German", "French", "English", "Italian", "Polish", "Spanish"])
def test_invoices_from_abroad(pages, want):
    got, notes = starts(book(*pages))
    assert got == want, [n["why"] for n in notes]


def test_signs_against_each_other_give_a_separate_invoice():
    got, notes = starts(book(head("A-1") + ROWS + ["Σελίδα 1 από 2"], head("A-9") + A + ["Σελίδα 2 από 2"]))
    assert got == [[1], [2]] and not notes[1]["sure"] and "another invoice number, but" in notes[1]["why"]


def uid(vat, day, kind, series, number):
    return hashlib.sha1(f"{vat}-{day}-0-{kind}-{series}-{number}".encode("iso-8859-7")).hexdigest().upper()


def test_the_uid_proves_the_header():
    code = uid(SUPPLIER, "2026-11-30", "1.1", "Α", "77")
    lines = ["Προμηθευτής Α.Ε.", f"ΑΦΜ {SUPPLIER}", "Παραστατικό Α 77", "30/11/2026"] + A
    got, notes = starts(book(lines + [f"UID {code}"], lines + [f"UID {code[:14]} {code[14:]}"], head("Α 78") + B))
    assert got == [[1, 2], [3]]
    assert notes[0]["proven"] and (notes[0]["vat"], notes[0]["date"], notes[0]["number"]) == (SUPPLIER, "2026-11-30", "Α 77")
    # A digit that was read wrongly proves nothing.
    ev = ps.Evidence(1, uids={code}, vats=[SUPPLIER], dates=["2026-11-30"], text="Α 71")
    ps._prove(ev, [])
    assert not ev.proven


def test_a_number_that_cannot_be_read_is_recovered():
    ev = ps.Evidence(1, uids={uid(OTHER, "2026-12-07", "1.1", "0", "1611")}, vats=[OTHER], text="16l1")
    ps._prove(ev, [ps.Evidence(2, dates=["2026-12-07"])])
    assert ev.proven and ev.number == "1611"


def test_qr_codes():
    code = uid(OTHER, "2026-12-07", "2.1", "0", "1439")
    ev = ps.Evidence(1)
    ps._qr(["https://service.example/qr?QrCode=" + base64.b64encode(f"{code}-{OTHER}-07mAfj1Sx2VQP/4zNB".encode()).decode(), "https://www.supplier.example"], ev)
    assert ev.uids == {code} and ev.vats == [OTHER] and len(ev.codes) == 1       # a website is no sign


BAD = ["TIMOAOrIO nOAHIHE", "nPOMHOEYTHE A.E.", "A.<l>.M. 123456783", "ENONYMIA nEAATHE AIEYOYNIH", "KA8APH AEIA 100,00", "TEAIKH AEIA 124,00"]


def test_hidden_text_without_greek_is_removed():
    pic = picture(head("A-1") + A)
    data = book(BAD, pictures=[pic], hidden=True)
    out = ps.without_bad_text(data)
    with pdfplumber.open(io.BytesIO(out)) as pdf:
        assert not (pdf.pages[0].extract_text() or "").strip() and len(pdf.pages[0].images) == 1
    for good in (head("A-1") + A, ["Invoice", "Invoice date", "Description Quantity Amount", "Total"]):
        same = book(good, pictures=[pic], hidden=True)
        assert ps.without_bad_text(same) == same
    digital = book(BAD * 3)                     # no picture: a digital invoice with capitals
    assert ps.without_bad_text(digital) == digital
    assert ps.without_bad_text(b"no pdf") == b"no pdf"


@needs_ocr
def test_scans():
    pages = [head("A-1") + ROWS + ["Σελίδα 1 από 2"], head("A-1") + A + ["Σελίδα 2 από 2"], head("A-2", vat=OTHER) + B + ["Σελίδα 1 από 1"]]
    blank = Image.new("RGB", (1240, 1754), "white")
    data = book(BAD, [], BAD, BAD, pictures=[picture(pages[0]), picture(pages[1]), blank, picture(pages[2])], hidden=True)
    got, notes = starts(data)
    assert got == [[1, 2, 3], [4]], [n["why"] for n in notes]


def test_a_scan_that_cannot_be_read(monkeypatch):
    monkeypatch.setattr(ps, "_ocr", lambda image: "")
    pic = picture(head("A-1") + A)
    got, notes = starts(book([], [], pictures=[pic, pic]))
    assert got == [[1], [2]] and not notes[1]["sure"]


def test_cutting():
    data = book(["one"], ["two"], ["three"])
    parts = ps.cut(data, [[1], [2, 3]])
    texts = [[p.extract_text() for p in pdfplumber.open(io.BytesIO(d)).pages] for d in parts]
    assert texts == [["one"], ["two", "three"]]
    with pytest.raises(ValueError):
        ps.cut(data, [[4]])
    assert ps.split(book(["one"]))["invoices"][0]["pages"] == [1]


def test_an_invoice_with_several_pages_for_a_model():
    got = ps.merge_pages([
        {"invoiceNumber": "A-1", "issuer": {"name": "Supplier", "vatNumber": None}, "subtotal": 60.0, "total": None, "lineItems": [{"description": "a"}]},
        None,
        {"invoiceNumber": "A1", "issuer": {"name": "Suplier", "vatNumber": SUPPLIER}, "subtotal": 100.0, "total": 124.0, "lineItems": [{"description": "b"}, {"description": "c"}]},
    ])
    assert got == {"invoiceNumber": "A-1", "issuer": {"name": "Supplier", "vatNumber": SUPPLIER}, "subtotal": 100.0, "total": 124.0,
                   "lineItems": [{"description": "a"}, {"description": "b"}, {"description": "c"}]}
    assert ps.merge_pages([None]) is None and ps.merge_pages([{"a": 1}]) == {"a": 1}
    data = book(head("A-1") + ROWS, ["Όροι πώλησης"], ROWS, A, [])
    assert ps.pages_to_read(data, 6) == [1, 3, 4] and ps.pages_to_read(data, 2) == [1, 4]


@pytest.mark.parametrize("name", ["qwen35_engine", "qwen3vl_engine"])
def test_the_vision_models_read_every_page(monkeypatch, name):
    import importlib
    import json
    engine = importlib.import_module(name)
    answers = iter([{"invoiceNumber": "A-1", "lineItems": [{"description": "a"}]}, {"total": 124, "lineItems": [{"description": "b"}]}])
    monkeypatch.setattr(engine, "_post_chat", lambda b64, n: json.dumps(next(answers)))
    got = engine.extract_invoice_from_pdf_bytes(book(head("A-1") + ROWS, ROWS + A))["structured"]
    assert got["invoiceNumber"] == "A-1" and got["total"] == 124 and [i["description"] for i in got["lineItems"]] == ["a", "b"]
