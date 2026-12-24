"""
What people teach the app, on invoices that it could not read before.

    pytest server/python/test_knowledge.py
"""
import io
import json

import pytest
from reportlab.pdfgen import canvas

from test_layout_template import CLIENT, SUPPLIER, pdfplumber
import layout_suggest as ls
import layout_template as lt
import reading_knowledge as kn
import template_fields as tf


def page(texts):
    """texts: (x, y from the top, text), with "r" as a 4th value for right-aligned."""
    buf = io.BytesIO()
    c = canvas.Canvas(buf, (595, 842))
    c.setFont("Greek", 9)
    for x, y, s, *right in texts:
        (c.drawRightString if right else c.drawString)(x, 842 - y, s)
    c.save()
    return buf.getvalue()


def header(vat=SUPPLIER, number="A-100", day="30/11/2026"):
    return [(40, 40, "Supplier Ltd"), (40, 55, "VAT number"), (110, 55, vat), (40, 70, "Invoice number"), (120, 70, number),
            (40, 85, "Invoice date"), (120, 85, day), (330, 40, "Bill to"), (330, 55, "Buyer Ltd"), (330, 70, "VAT number"), (400, 70, CLIENT)]


def totals(rows, y=420):
    return [t for i, (label, value) in enumerate(rows) for t in ((360, y + 15 * i, label), (550, y + 15 * i, value, "r"))]


def table(heads, rows, y=200):
    """heads: (x, text, right?)"""
    out = [(x, y, h) if not r else (x, y, h, "r") for x, h, r in heads]
    for i, row in enumerate(rows):
        for (x, _, r), cell in zip(heads, row):
            if cell:
                out.append((x, y + 20 + 16 * i, cell, "r") if r else (x, y + 20 + 16 * i, cell))
    return out


BILL = header() + table([(40, "Description", 0), (550, "Amount", 1)], [["Internet connection", "30,00"], ["Phone calls in November", "12,40"], ["Router rental", "7,60"]]) \
    + totals([("Net total", "50,00"), ("VAT 24%", "12,00"), ("Total", "62,00"), ("Amount due", "62,00")])
SHOP = header() + table([(40, "Description", 0), (350, "Qty", 1), (450, "Price", 1), (550, "Amount", 1)],
                        [["Coffee machine", "1", "124,00", "124,00"], ["Coffee beans", "3", "9,99", "29,97"], ["Paper filters", "2", "3,50", "7,00"]]) \
    + totals([("Net total", "129,81"), ("VAT 24%", "31,16"), ("Total", "160,97")])
DISCOUNT = header() + table([(40, "Description", 0), (350, "Qty", 1), (450, "Price", 1), (550, "Amount", 1)],
                            [["Office chair", "2", "100,00", "200,00"], ["Desk lamp", "4", "25,00", "100,00"]]) \
    + totals([("Invoice discount", "30,00"), ("Net total", "270,00"), ("VAT 24%", "64,80"), ("Total", "334,80")])


def taught(data, knowledge=()):
    """What Template Studio shows when the invoice is opened."""
    pdf = pdfplumber.open(io.BytesIO(data))
    with kn.using(list(knowledge), lt._pdf_text(pdf)):
        t = lt.suggest_layout(pdf.pages[0])
        t["headings"] = lt.capture_headings(pdf.pages[0], t["segments"], t["top"])
        t["fields"] = tf.capture_fields(pdf, {**t, "fields": tf.suggest_fields(pdf, t)})
        meanings = tf.line_meanings(pdf, t)
        t["lines"] = tf.best_meaning(meanings)
        return t, tf.read_document(pdf, t), {m["lines"]: m for m in meanings}


# ── What a line means ─────────────────────────────────────────────────────────
@pytest.mark.parametrize("texts, meaning, net, first", [
    (BILL, "amount", 50.0, (1, 30.0, 30.0, None)),
    (SHOP, "gross", 129.81, (1, 100.0, 100.0, None)),
    (DISCOUNT, "unit", 270.0, (2, 100.0, 180.0, 10.0)),
], ids=["bill with amounts only", "prices with VAT", "discount on the whole invoice"])
def test_meaning_of_a_line(texts, meaning, net, first):
    t, got, all_ = taught(page(texts))
    assert t["lines"] == meaning, {k: (m["fits"], m["complete"], m["why"]) for k, m in all_.items()}
    assert got["complete"], (got["reasons"], got["missing"])
    items = got["items"]
    assert round(sum(i["totalPrice"] for i in items), 2) == net
    assert (items[0]["quantity"], items[0]["unitPrice"], items[0]["totalPrice"], items[0]["discount1"]) == first
    assert {i["vatRate"] for i in items} == {24}


def test_the_screen_shows_what_is_printed():
    _, got, all_ = taught(page(SHOP))
    assert all_["gross"]["example"] == {"quantity": 1.0, "price": 124.0, "amount": 124.0, "description": "Coffee machine", "vat": 24, "net": 100.0}
    assert not all_["unit"]["fits"]             # 1 × 124 = 124 is right, but the net total is another one


def test_a_template_remembers_the_meaning():
    t, *_ = taught(page(BILL))
    template = {**t, "id": 1, "vat": SUPPLIER, "name": "Supplier Ltd"}
    more = header(number="A-101", day="30/12/2026") + table([(40, "Description", 0), (550, "Amount", 1)], [["Internet connection", "30,00"], ["Installation", "70,00"]]) \
        + totals([("Net total", "100,00"), ("VAT 24%", "24,00"), ("Total", "124,00"), ("Amount due", "124,00")], 404)
    got = tf.read_direct(page(more), [template])
    assert [i["description"] for i in got["invoice"]["lineItems"]] == ["Internet connection", "Installation"]
    assert (got["invoice"]["total"], got["info"]["meaning"]) == (124.0, "amount")
    wrong = header(number="A-102") + table([(40, "Description", 0), (550, "Amount", 1)], [["Internet connection", "30,00"]]) \
        + totals([("Net total", "100,00"), ("VAT 24%", "24,00"), ("Total", "124,00")], 404)
    assert tf.read_direct(page(wrong), [template]) is None


def test_without_a_template_a_person_confirms_the_meaning_once():
    auto = tf.read_auto(page(BILL))
    assert not auto["complete"] and "lines" in auto["invoice"]["_unsure"] and auto["invoice"]["_lines"] == "amount"
    assert auto["invoice"]["total"] == 62.0


# ── Formats and words ─────────────────────────────────────────────────────────
GERMAN = [(40, 40, "Muster GmbH"), (40, 55, "USt-IdNr"), (110, 55, "DE123456789"), (40, 70, "Rechnungsnummer"), (160, 70, "R-7001"),
          (40, 85, "Rechnungsdatum"), (160, 85, "30. Dezember 2026"), (330, 40, "Rechnung an"), (330, 55, "Buyer Ltd"), (330, 70, "ΑΦΜ"), (400, 70, CLIENT)] \
    + table([(40, "Bezeichnung", 0), (350, "Menge", 1), (450, "Einzelpreis", 1), (550, "Betrag", 1)],
            [["Beratung", "2", "1'250.00", "2'500.00"], ["Reisekosten", "1", "100.00", "100.00"]]) \
    + totals([("Nettobetrag", "2'600.00"), ("MwSt 19%", "494.00"), ("Rechnungsbetrag", "3'094.00")])


def entries(*learned, vats=("DE123456789",), everyone=False):
    return [{**e, "id": i, "vats": list(vats), "all": everyone} for i, e in enumerate(learned, 1)]


def test_a_german_invoice_after_a_few_examples():
    data = page(GERMAN)
    assert tf.read_auto(data) is None
    date_, money = kn.teach("date", "30. Dezember 2026", "2026-12-30"), kn.teach("money", "2'600.00", "2600")
    words = [{"kind": "word", "key": k, "value": {"field": f}} for k, f in (
        ("Rechnungsnummer", "invoice_number"), ("Rechnungsdatum", "invoice_date"), ("Nettobetrag", "net_total"), ("MwSt", "vat_total"), ("Rechnungsbetrag", "grand_total"))]
    heads = [{"kind": "heading", "key": k, "value": {"column": c}} for k, c in (
        ("Bezeichnung", "description"), ("Menge", "quantity"), ("Einzelpreis", "unit_price"), ("Betrag", "net_amount"))]
    t, got, _ = taught(data, entries(date_, money, *words, *heads))
    assert got["complete"], (got["reasons"], got["missing"])
    v = {k: f["value"] for k, f in got["fields"].items()}
    assert (v["invoice_number"], v["invoice_date"], v["net_total"], v["vat_total"], v["grand_total"]) == ("R-7001", "2026-12-30", 2600.0, 494.0, 3094.0)
    assert [(i["quantity"], i["unitPrice"], i["totalPrice"]) for i in got["items"]] == [(2, 1250.0, 2500.0), (1, 100.0, 100.0)]
    assert 5 in kn.run(entries(date_, money, *words, *heads), data, tf.read_auto, data)[1]      # a taught label counts as used
    # The next invoice of the supplier: read without a model, and it says which knowledge it used.
    result, used = kn.run(entries(date_, money), data, tf.read_direct, data, [{**t, "id": 5, "vat": "DE123456789", "name": "Muster GmbH"}])
    assert result["invoice"]["invoiceDate"] == "2026-12-30" and used == [1, 2]


def test_knowledge_of_one_supplier_is_not_used_for_another():
    american = kn.teach("date", "11/05/2026", "2026-11-05")
    mine = entries(american, vats=["DE123456789"])
    with kn.using(mine, "USt-IdNr DE123456789"):
        assert tf.find_dates("12/01/2026") == ["2026-12-01"]
    with kn.using(mine, f"ΑΦΜ {SUPPLIER}"):
        assert tf.find_dates("12/01/2026") == ["2026-01-12"]
    with kn.using(entries(american, everyone=True), f"ΑΦΜ {SUPPLIER}"):
        assert tf.find_dates("12/01/2026") == ["2026-12-01"]
    assert tf.find_dates("12/01/2026") == ["2026-01-12"]             # nothing stays behind


def test_a_supplier_without_a_vat_number():
    data = page([(40, 100, "www.sample-shop.example")] + [t for t in BILL if t[2] not in ("VAT number", SUPPLIER, CLIENT)])
    mark = kn.teach("vat", "www.sample-shop.example", "")
    t, got, _ = taught(data)
    assert got["complete"]
    auto, _ = kn.run(entries(mark, vats=()), data, tf.read_auto, data)          # known before there is a template
    assert auto["invoice"]["supplierVat"] == mark["value"]["vat"] and not auto["invoice"]["clientVat"]
    template = {**t, "id": 1, "vat": mark["value"]["vat"], "name": "Sample shop"}
    assert tf.read_direct(data, [template]) is None
    result, used = kn.run(entries(mark, vats=()), data, tf.read_direct, data, [template])
    assert result["invoice"]["supplierVat"] == mark["value"]["vat"] and used == [1]


@pytest.mark.parametrize("kind, text, value", [
    ("date", "30/11/2026", "2026-11-29"), ("date", "11/11/2026", "2026-11-11"), ("date", "hello", "2026-11-11"), ("money", "12,50", "13"),
    ("vat", "abc", ""), ("vat", "CVR 12345678", "87654321"),
])
def test_wrong_examples_are_refused(kind, text, value):
    with pytest.raises(ValueError):
        kn.teach(kind, text, value)


def test_unknown_labels_are_learned_from_a_template():
    t, *_ = taught(page(GERMAN), entries(kn.teach("money", "2'600.00", "2600")))
    x = lambda a, b, y: {"x0": a / 595, "x1": b / 595, "y0": (y - 9) / 842, "y1": (y + 3) / 842, "end": False}  # noqa: E731
    with pdfplumber.open(io.BytesIO(page(GERMAN))) as pdf:
        t["fields"] = tf.capture_fields(pdf, {**t, "fields": [{"key": "net_total", **x(500, 552, 420)}, {"key": "invoice_number", **x(158, 200, 70)}]})
        got = {(e["kind"], e["key"]): e["value"] for e in tf.learnable(t)}
    assert got[("word", "Nettobetrag")] == {"field": "net_total"} and got[("word", "Rechnungsnummer")] == {"field": "invoice_number"}


# ── Suggestions of a model ────────────────────────────────────────────────────
def pointing(data, fields, columns=(), lines="unit"):
    """A model that points at these texts."""
    def ask(system, prompt, schema):
        n = lambda s: next(i for i, l in enumerate(prompt.splitlines()[1:]) if l.split("] ", 1)[-1] == s)  # noqa: E731
        answer = {"fields": {k: None for k in tf.FIELDS} | {k: n(s) for k, s in fields.items()},
                  "columns": [{"text": n(s), "type": c} for s, c in columns], "lines": lines}
        assert set(schema["properties"]["fields"]["properties"]) == set(tf.FIELDS)
        return "Here it is: " + json.dumps(answer)
    with pdfplumber.open(io.BytesIO(data)) as pdf:
        return ls.suggest(pdf, ask), pdf


def test_a_model_points_and_the_app_reads():
    got, _ = pointing(page(GERMAN), {"invoice_number": "R-7001", "invoice_date": "30. Dezember 2026", "net_total": "2'600.00", "mark": "Beratung", "vat_total": "Beratung"},
                      [("Bezeichnung", "description"), ("Menge", "quantity"), ("Einzelpreis", "unit_price"), ("Betrag", "net_amount")])
    by = {f["key"]: f for f in got["fields"]}
    assert by["invoice_number"]["ok"] and by["invoice_number"]["value"] == "R-7001"
    assert set(by) == {"invoice_number", "invoice_date", "net_total"}        # a word is no ΜΑΡΚ and no amount
    assert got["table"] == "model" and [s["label"] for s in got["segments"]] == ["description", "quantity", "unit_price", "net_amount"]
    money = entries(kn.teach("money", "2'600.00", "2600"), everyone=True)
    with pdfplumber.open(io.BytesIO(page(GERMAN))) as pdf, kn.using(money):
        lines = lt.read_with_template(pdf, {**got, "fields": []})
    assert [i["totalPrice"] for i in lines["items"]] == [2500.0, 100.0]


def test_an_answer_that_is_no_json():
    with pdfplumber.open(io.BytesIO(page(BILL))) as pdf, pytest.raises(ValueError):
        ls.suggest(pdf, lambda *_: "I am not sure")
