"""
Tests for whole-invoice templates, on generated invoices in the style of the
ΑΑΔΕ timologio form (centred descriptions, discount in euros, totals that move).

    pytest server/python/test_template_fields.py
"""
import io
import json

import pytest

from test_layout_template import CLIENT, SUPPLIER, gr, pdfplumber
from reportlab.pdfgen import canvas

import layout_template as lt
import template_fields as tf

OTHER = "094014201"
LINES = [("3", ["Υπηρεσίες που", "περιγράφονται", "αναλυτικά βάσει", "σύμβασης"], 1, 1100.0, 0.0)]
MORE = LINES + [
    ("7", ["Συντήρηση"], 12, 45.5, 6.0),
    ("8", ["Άδεια χρήσης", "λογισμικού"], 3, 1250.0, 0.0),
    ("9", ["Εκπαίδευση", "προσωπικού στις", "εγκαταστάσεις"], 2, 180.0, 10.0),
]


def form(lines=LINES, number="62", day="30/11/2026", rate=24, held=0.2, vat=SUPPLIER,
         name="ΔΕΙΓΜΑΤΙΔΗΣ ΠΕΤΡΟΣ", customer="ΠΕΛΑΤΗΣ ΑΝΩΝΥΜΗ ΕΤΑΙΡΕΙΑ", wrong_total=0.0, payable="Πληρωτέο (€):"):
    buf = io.BytesIO()
    c = canvas.Canvas(buf, (595, 842))
    y = lambda t: 842 - t  # noqa: E731

    def put(x, t, s, size=8.5, align="l"):
        c.setFont("Greek", size)
        {"l": c.drawString, "r": c.drawRightString, "c": c.drawCentredString}[align](x, y(t), s)

    for t, (a, b) in zip((36, 59, 82), (("Επωνυμία", name), ("Α.Φ.Μ.", vat), ("Δ.Ο.Υ.", "ΑΘΗΝΩΝ"))):
        put(33, t, a), put(153, t, b)
    put(297, 162, "Τιμολόγιο Παροχής Υπηρεσιών", 12, "c")
    for x, a, b in ((33, "Σειρά", "Α"), (91, "Α.Α.", number), (143, "Ημερομηνία", day),
                    (240, "ΜΑΡΚ", "400016216084235"), (356, "Τρόπος Πληρωμής", "Web Banking")):
        put(x, 192, a), put(x, 215, b)
    put(29, 249, "Στοιχεία Πελάτη")
    put(33, 272, "Α.Φ.Μ.:"), put(106, 272, CLIENT)
    put(33, 295, "Επωνυμία:")
    for i, part in enumerate(customer.split("\n")):
        put(106, 295 + 10 * i, part)
    if "\n" in customer:
        put(33, 330, "Διεύθυνση:"), put(106, 330, "ΠΑΤΗΣΙΩΝ 42 - ΑΘΗΝΑ 10682")
    cols = (38, 73, 140, 206, 248, 291, 342, 393, 440, 481, 533)
    for x, h in zip(cols, ("A/A", "Κωδ.", "Περιγραφή", "Ποσότ.", "Μ.Μ.", "Τιμή (€)", "Έκπτ. (€)",
                           "Αξία (€)", "ΦΠΑ %", "ΦΠΑ (€)", "Τελ. Αξία")):
        put(x, 346, h, 8, "c")
    t, net, tax = 358, 0.0, 0.0
    for i, (code, desc, q, p, off) in enumerate(lines):
        value = q * p - off
        v = round(value * rate / 100, 2)
        net, tax = net + value, tax + v
        mid = t + 12 + 10.5 * (len(desc) - 1) / 2
        for x, s in zip(cols, (str(i + 1), code, None, str(q), None, gr(p), gr(off), gr(value), f"{rate}%", gr(v), gr(value + v))):
            if s:
                put(x, mid, s, 8, "c")
        for k, d in enumerate(desc):
            put(cols[2], t + 12 + 10.5 * k, d, 8, "c")
        t += 10.5 * len(desc) + 14
    total = net + tax
    put(316, t + 12, "Σύνολα", 8.5, "r")
    for x, v in ((342, sum(l[4] for l in lines)), (393, net), (481, tax), (533, total + wrong_total)):
        put(x, t + 12, gr(v), 8.5, "c")
    for x, h, v in ((58, "Συνολ. Αξία", total + wrong_total), (129, "(-) Παρακρατούμενοι", net * held), (284, "(-) Κρατήσεις", 0)):
        put(x, t + 37, h, 6.5, "c"), put(x, t + 62, gr(v), 7, "c")
    put(457, t + 90, payable, 12, "r"), put(466, t + 90, gr(total + wrong_total - net * held), 12)
    c.save()
    expected = [(code, " ".join(d), float(q), p, round(q * p - off, 2)) for code, d, q, p, off in lines]
    return buf.getvalue(), expected, round(net, 2), round(tax, 2), round(total, 2)


def learn(data, **extra):
    with pdfplumber.open(io.BytesIO(data)) as pdf:
        t = lt.suggest_layout(pdf.pages[0])
        t["headings"] = lt.capture_headings(pdf.pages[0], t["segments"], t["top"])
        t["fields"] = tf.capture_fields(pdf, {**t, "fields": tf.suggest_fields(pdf, t)})
    return {"id": 5, "vat": SUPPLIER, "name": "ΔΕΙΓΜΑΤΙΔΗΣ ΠΕΤΡΟΣ", **t, **extra}


def document(data, template):
    with pdfplumber.open(io.BytesIO(data)) as pdf:
        return tf.read_document(pdf, template)


@pytest.fixture(scope="module")
def template():
    return learn(form()[0])


def test_everything_is_placed_automatically(template):
    values = {k: f["value"] for k, f in document(form()[0], template)["fields"].items()}
    assert values == {
        "invoice_series": "Α", "invoice_number": "62", "invoice_date": "2026-11-30", "mark": "400016216084235",
        "payment_method": "Web Banking", "supplier_vat": SUPPLIER, "customer_vat": CLIENT,
        "supplier_name": "ΔΕΙΓΜΑΤΙΔΗΣ ΠΕΤΡΟΣ", "customer_name": "ΠΕΛΑΤΗΣ ΑΝΩΝΥΜΗ ΕΤΑΙΡΕΙΑ",
        "net_total": 1100.0, "vat_total": 264.0, "grand_total": 1364.0, "withholding": 220.0, "payable": 1144.0}


@pytest.mark.parametrize("kwargs", [
    {"lines": MORE}, {"lines": MORE[1:3]}, {"rate": 13}, {"number": "10482", "day": "1/2/2027"},
    {"customer": "ΜΕΓΑΛΗ ΕΜΠΟΡΙΚΗ ΚΑΙ ΒΙΟΜΗΧΑΝΙΚΗ ΕΤΑΙΡΕΙΑ ΔΕΙΓΜΑΤΩΝ Α.Ε."},
], ids=["more lines", "other lines", "13% VAT", "longer number", "longer customer"])
def test_next_invoice_needs_no_model(template, kwargs):
    data, lines, net, tax, total = form(**kwargs)
    got = tf.read_direct(data, [template])
    assert got, document(data, template)["missing"] + document(data, template)["reasons"]
    inv = got["invoice"]
    assert [(i["supplierCode"], i["description"], i["quantity"], i["unitPrice"], i["totalPrice"]) for i in inv["lineItems"]] == lines
    assert (inv["subtotal"], inv["vatAmount"], inv["total"]) == (net, tax, total)
    assert inv["invoiceNumber"] == f"Α {kwargs.get('number', '62')}"
    assert inv["client"] == kwargs.get("customer", "ΠΕΛΑΤΗΣ ΑΝΩΝΥΜΗ ΕΤΑΙΡΕΙΑ")
    assert {i["vatRate"] for i in inv["lineItems"]} == {kwargs.get("rate", 24)}
    assert got["info"]["direct"] and got["seconds"] < 5


def test_euro_discount_becomes_a_percentage(template):
    data = form(lines=MORE)[0]
    line = tf.read_direct(data, [template])["invoice"]["lineItems"][1]
    assert line["discount1"] == pytest.approx(100 * 6 / (12 * 45.5), abs=0.001)


@pytest.mark.parametrize("kwargs, why", [
    ({"wrong_total": 10.0}, "does not give the total"),
    ({"day": "άγνωστη"}, "Invoice date"),
    ({"payable": "Υπόλοιπο:"}, None),
])
def test_unproven_invoices_go_to_the_model(template, kwargs, why):
    data = form(**kwargs)[0]
    doc = document(data, template)
    if why is None:         # payable is not needed: its label is gone, the rest is proven
        assert doc["complete"] and doc["fields"]["payable"]["value"] is None
    else:
        assert not doc["complete"] and any(why in m for m in doc["missing"])
        assert tf.read_direct(data, [template]) is None


def test_other_suppliers_only_when_allowed(template):
    data = form(vat=OTHER, name="ΑΛΛΟΣ ΕΚΔΟΤΗΣ")[0]
    assert tf.read_direct(data, [template]) is None
    inv = tf.read_direct(data, [{**template, "anySupplier": True}])["invoice"]
    assert (inv["supplier"], inv["supplierVat"]) == ("ΑΛΛΟΣ ΕΚΔΟΤΗΣ", OTHER)


def test_columns_only_templates_still_work(template):
    old = {k: v for k, v in template.items() if k != "fields"}
    assert tf.read_direct(form()[0], [old]) is None
    inv = {"lineItems": []}
    assert lt.apply_templates(form()[0], inv, [old])["used"] and len(inv["lineItems"]) == 1


def test_known_values_place_a_field_without_a_label():
    from test_layout_template import PRODUCTS, invoice
    data = invoice(PRODUCTS[:3])[0]
    with pdfplumber.open(io.BytesIO(data)) as pdf:
        layout = lt.suggest_layout(pdf.pages[0])
        assert "invoice_number" not in [f["key"] for f in tf.suggest_fields(pdf, layout)]
        fields = tf.suggest_fields(pdf, layout, {"invoice_number": "ΤΔΑ-2048"})
        captured = tf.capture_fields(pdf, {**layout, "fields": fields})
        assert tf.read_fields(pdf, captured)["invoice_number"]["value"] == "ΤΔΑ-2048"


def test_hint_for_the_model(template):
    text = lt._pdf_text(pdfplumber.open(io.BytesIO(form()[0])))
    hint = tf.supplier_hint(text, [{**template, "note": "Η έκπτωση είναι σε ευρώ"}])
    assert "Η έκπτωση είναι σε ευρώ" in hint and 'total is printed' in hint and "Πληρωτέο" in hint
    assert tf.supplier_hint("χωρίς ΑΦΜ", [template]) == ""


def _assist(template, answer, instruction="βάλε το πληρωτέο"):
    seen = {}

    def ask(system, prompt, schema):
        seen.update(prompt=prompt, schema=schema)
        return answer(prompt) if callable(answer) else answer

    with pdfplumber.open(io.BytesIO(form()[0])) as pdf:
        return tf.assist(pdf, template, instruction, ask), seen


def test_prompt_moves_fields_and_columns(template):
    def answer(prompt):
        line = next(l for l in prompt.splitlines() if l.endswith(": 1.144,00"))
        return json.dumps({"fields": {"grand_total": int(line.split(":")[0]), "mark": None}, "columns": {"D": "ignore"}})

    out, seen = _assist(template, answer)
    fields = {f["key"]: f for f in out["fields"]}
    assert "mark" not in fields and len(out["changes"]) == 3 and not out["refused"]
    with pdfplumber.open(io.BytesIO(form()[0])) as pdf:
        got = tf.read_fields(pdf, tf.capture_fields(pdf, {**template, "fields": out["fields"]}))
    assert got["grand_total"]["value"] == 1144.0
    assert "βάλε το πληρωτέο" in seen["prompt"]
    assert set(seen["schema"]["properties"]["fields"]["properties"]) == set(tf.FIELDS)


def test_prompt_answers_that_do_not_fit_are_refused(template):
    out, _ = _assist(template, '{"fields":{"invoice_date":0,"nonsense":3,"payable":9999},"columns":{"Z":"code","A":"x"}}')
    assert out["changes"] == [] and len(out["refused"]) == 1
    assert out["fields"] == template["fields"]
    out, _ = _assist(template, "sorry")
    assert out["refused"] and out["fields"] == template["fields"]


def test_bad_files_are_skipped(template):
    assert tf.read_direct(b"not a pdf", [template]) is None
    assert tf.read_direct(form()[0], []) is None


# ── Without a template ────────────────────────────────────────────────────────
@pytest.mark.parametrize("kwargs", [{}, {"lines": MORE}, {"rate": 13}, {"vat": OTHER, "name": "ΑΛΛΟΣ ΕΚΔΟΤΗΣ"}],
                         ids=["one line", "more lines", "13% VAT", "other supplier"])
def test_clear_invoice_needs_neither_template_nor_model(kwargs):
    data, lines, net, tax, total = form(**kwargs)
    got = tf.read_auto(data)
    assert got["complete"]
    inv = got["invoice"]
    assert [(i["supplierCode"], i["description"], i["quantity"], i["unitPrice"], i["totalPrice"]) for i in inv["lineItems"]] == lines
    assert (inv["subtotal"], inv["vatAmount"], inv["total"]) == (net, tax, total)
    assert (inv["invoiceNumber"], inv["supplierVat"], inv["clientVat"]) == ("Α 62", kwargs.get("vat", SUPPLIER), CLIENT)
    assert inv["supplier"] == kwargs.get("name", "ΔΕΙΓΜΑΤΙΔΗΣ ΠΕΤΡΟΣ") and inv["issuer"]["doy"] == "ΑΘΗΝΩΝ"


def test_wrong_totals_and_scans_go_to_the_model():
    assert tf.read_auto(form(wrong_total=10.0)[0]) is None
    assert tf.read_auto(b"not a pdf") is None


def _unlabelled():
    """Number and supplier are printed without a label."""
    from test_layout_template import PRODUCTS, invoice
    return tf.read_auto(invoice(PRODUCTS[:4])[0])


GOOD = {"invoiceNumber": "ΤΔΑ-2048", "invoiceDate": "14/12/2026", "issuerName": "Αφοί Δειγματίδη Α.Ε.",
        "issuerVat": SUPPLIER, "recipientName": None, "recipientVat": f"EL{CLIENT}"}


def test_unclear_header_needs_one_short_question():
    auto = _unlabelled()
    assert not auto["complete"]
    seen = {}

    def ask(system, prompt, schema):
        seen.update(prompt=prompt, schema=schema)
        return json.dumps(GOOD)

    inv = tf.ask_header(auto, ask)
    assert (inv["invoiceNumber"], inv["invoiceDate"], inv["supplier"], inv["supplierVat"], inv["clientVat"]) == (
        "ΤΔΑ-2048", "2026-12-14", "Αφοί Δειγματίδη Α.Ε.", SUPPLIER, CLIENT)
    assert len(inv["lineItems"]) == 4 and inv["total"]
    assert len(seen["prompt"]) < 2500 and set(seen["schema"]["required"]) == set(GOOD)


@pytest.mark.parametrize("wrong", [
    {"invoiceNumber": "999-X"}, {"invoiceNumber": None}, {"invoiceDate": "15/12/2026"}, {"issuerName": "Άλλη Α.Ε."},
    {"issuerVat": "094014201"}, {"issuerVat": CLIENT},
], ids=["number not printed", "no number", "other date", "name not printed", "ΑΦΜ not printed", "customer as supplier"])
def test_answers_that_are_not_on_the_invoice_are_refused(wrong):
    assert tf.ask_header(_unlabelled(), lambda *a: json.dumps({**GOOD, **wrong})) is None
    assert tf.ask_header(_unlabelled(), lambda *a: "no idea") is None


def test_a_sentence_also_finds_a_misplaced_table():
    """The columns stand in the wrong place and no model is there: the table is still found."""
    from test_layout_template import PRODUCTS, invoice
    data, truth = invoice(PRODUCTS[:4])
    wrong = {"segments": [{"label": l, "x0": a, "x1": b} for l, a, b in (
        ("description", .1, .2), ("quantity", .2, .3), ("unit_price", .3, .35), ("net_amount", .35, .4))], "top": .9, "fields": []}

    def ask(*_):
        raise RuntimeError("no model")
    import io
    import pdfplumber
    with pdfplumber.open(io.BytesIO(data)) as pdf:
        got = tf.assist(pdf, wrong, "Find the table", ask)
        assert "columns placed" in got["changes"][0] and "no model" in got["refused"][0]
        assert len(tf.lt.read_with_template(pdf, got)["items"]) == len(truth)


@pytest.mark.parametrize("text, name", [
    ("NEXT SHOPS ΜΟΝΟΠΡΟΣΩΠΗ ΑΝΩΝΥΜΗ ΕΤΑΙΡΕΙΑ ΕΔΡΑ: ΑΘΗΝΑ ΑΦΜ: 1", "NEXT SHOPS ΜΟΝΟΠΡΟΣΩΠΗ ΑΝΩΝΥΜΗ ΕΤΑΙΡΕΙΑ"),
    ("ΔΕΙΓΜΑ Ε.Π.Ε. ΑΦΜ: 1", "ΔΕΙΓΜΑ Ε.Π.Ε."), ("Sample Trading Ltd VAT: 1", "Sample Trading Ltd"),
    ("ΟΔΟΣ ΑΘΗΝΑΣ 90 ΑΦΜ: 1", None),
])
def test_company_name_ends_with_its_legal_form(monkeypatch, text, name):
    from types import SimpleNamespace
    block = {"text": text, "x0": 10, "x1": 500, "y0": 10, "y1": 20, "row": 0}
    monkeypatch.setattr(tf, "page_blocks", lambda *a, **k: [block])
    at = {"x0": .4, "x1": .5, "y0": .01, "y1": .02}
    assert tf._company_name(SimpleNamespace(width=1000, height=1000), at) == name


def test_the_model_is_not_asked_for_a_name_alone(monkeypatch):
    monkeypatch.setattr(tf, "_unclear", lambda fields: ["supplier_name"])
    monkeypatch.setattr(tf, "_company_name", lambda *a: None)
    got = tf.read_auto(form()[0])
    assert not got["complete"] and got["ask"] == [] and got["invoice"]["lineItems"]


def test_a_stopped_invoice_still_shows_what_is_printed():
    got = tf.read_found(form(wrong_total=10.0)[0])
    inv = got["invoice"]
    assert got["digital"] and inv["invoiceNumber"] == "Α 62" and inv["supplierVat"] == SUPPLIER and inv["lineItems"]
    assert inv["_unsure"] == []


# ── Foreign invoices ──────────────────────────────────────────────────────────
@pytest.mark.parametrize("text, days", [
    ("November 30, 2026", ["2026-11-30"]), ("30 Nov 2026", ["2026-11-30"]), ("30 Νοεμβρίου 2026", ["2026-11-30"]),
    ("Μαΐου 3, 2026", ["2026-05-03"]), ("1st March 2026", ["2026-03-01"]), ("30/11/2026", ["2026-11-30"]),
    ("Street 30, 2026", []), ("February 31, 2026", []), ("€90.00 due December 1, 2026", ["2026-12-01"]),
])
def test_dates_with_the_month_in_words(text, days):
    assert tf.find_dates(text) == days


def test_vat_numbers_with_letters():
    text = f"EU VAT IE4276970QH, NL123456789B01, ATU12345678, GR VAT EL{CLIENT}, order IE4276970QHX"
    assert lt.find_vats(text) == ["IE4276970QH", "NL123456789B01", "ATU12345678", CLIENT]


def test_footnotes_and_empty_characters():
    assert lt.rate_of("0%1") == 0 and lt.rate_of("24%") == 24 and lt.rate_of("13,5 %") == 13.5 and lt.rate_of("24") == 24
    assert lt.clean("UP6BUX9I\x000015") == "UP6BUX9I-0015" and lt.clean("VAT\x00") == "VAT" and lt.clean("con\x00rm") == "conrm"


def stripe(vat=None, number="AB12-0015", day="November 30, 2026"):
    """The form of Stripe: month in words, no VAT total with reverse charge, a footnote on the rate."""
    buf = io.BytesIO()
    c = canvas.Canvas(buf, (612, 792))

    def put(x, t, s, size=9, right=False):
        c.setFont("Greek", size)
        (c.drawRightString if right else c.drawString)(x, 792 - t, s)
    for t, a, b in ((70, "Invoice number", number), (84, "Date of issue", day), (98, "Date due", day), (112, "VAT Registration", "EU VAT: IE4276970QH")):
        put(30, t, a), put(110, t, b)
    put(30, 140, "Sample, PBC"), put(250, 140, "Bill to")
    for i, (a, b) in enumerate((("548 Sample Street", "Maria"), ("PMB 90375", "ODOS 30"), ("San Francisco 94104", "16561 ATHENS"), ("United States", f"GR VAT EL{CLIENT}"))):
        put(30, 156 + 14 * i, a), put(250, 156 + 14 * i, b)
    put(30, 262, f"€90.00 due {day}", 14)
    for x, s in ((30, "Description"), (407, "Qty"), (472, "Unit price"), (522, "Tax"), (582, "Amount")):
        put(x, 330, s, 7.5, x > 30)
    total = 90 if vat is None else 90 + vat
    put(30, 356, "Sample Max"), put(407, 356, "1", right=True), put(472, 356, "€90.00", right=True)
    put(514, 356, "0%" if vat is None else "24%", right=True), put(582, 356, "€90.00", right=True)
    if vat is None:
        put(514.5, 352, "[1]", 5)
    put(30, 370, "Nov 30-Dec 31, 2026")
    rows = [("Subtotal", 90)] + ([("VAT", vat)] if vat is not None else []) + [("Total", total), ("Amount due", total)]
    for i, (a, b) in enumerate(rows):
        put(306, 400 + 15 * i, a), put(582, 400 + 15 * i, f"€{b:.2f}", right=True)
    put(30, 500, "[1] Tax to be paid on reverse charge basis", 7)
    c.save()
    return buf.getvalue()


@pytest.mark.parametrize("vat, rate", [(None, 0), (21.6, 24)], ids=["reverse charge", "with VAT"])
def test_stripe_invoice(vat, rate):
    data = stripe(vat)
    with pdfplumber.open(io.BytesIO(data)) as pdf:
        t = lt.suggest_layout(pdf.pages[0])
        t["headings"] = lt.capture_headings(pdf.pages[0], t["segments"], t["top"])
        t["fields"] = tf.capture_fields(pdf, {**t, "fields": tf.suggest_fields(pdf, t)})
        got = tf.read_document(pdf, t)
    assert got["complete"], (got["reasons"], got["missing"])
    v = {k: f["value"] for k, f in got["fields"].items()}
    assert (v["invoice_date"], v["supplier_vat"], v["customer_vat"], v["supplier_name"], v["customer_name"]) == (
        "2026-11-30", "IE4276970QH", CLIENT, "Sample, PBC", "Maria")
    assert (v["net_total"], v["vat_total"], v["grand_total"]) == (90.0, vat or 0.0, 90 + (vat or 0))
    assert got["items"][0]["vatRate"] == rate and got["items"][0]["description"] == "Sample Max Nov 30-Dec 31, 2026"
    # The next invoice of this supplier is read with the taught template.
    template = {**t, "id": 1, "vat": "IE4276970QH", "name": "Sample, PBC"}
    again = tf.read_direct(stripe(vat, "AB12-0016", "December 30, 2026"), [template])
    assert again["invoice"]["invoiceNumber"] == "AB12-0016" and again["invoice"]["invoiceDate"] == "2026-12-30"


def test_a_missing_vat_total_is_not_guessed():
    """Net and total differ, or a line has a rate: then a person has to place it."""
    with pdfplumber.open(io.BytesIO(stripe(21.6))) as pdf:
        t = lt.suggest_layout(pdf.pages[0])
        t["fields"] = [f for f in tf.capture_fields(pdf, {**t, "fields": tf.suggest_fields(pdf, t)}) if f["key"] != "vat_total"]
        assert any("VAT total" in m for m in tf.read_document(pdf, t)["missing"])


@pytest.mark.parametrize("rate, held", [(0, 0.2), (24, 0.2), (0, 0.03), (0, 0.04), (0, 0.08), (0, 0)])
def test_withholding_tax_is_not_taken_for_vat(rate, held):
    """1.209,60 payable + 302,40 withheld = 1.512,00 looks like a net total with 25% VAT."""
    data, lines, net, vat, total = form([("-", ["ΣΥΜΜΕΤΟΧΗ ΣΕ", "ΕΡΕΥΝΗΤΙΚΟ", "ΠΡΟΓΡΑΜΜΑ"], 1, 1512.0, 0.0)], rate=rate, held=held,
                                        customer="ΕΡΕΥΝΗΤΙΚΟ ΠΑΝΕΠΙΣΤΗΜΙΑΚΟ\nΙΝΣΤΙΤΟΥΤΟ ΣΥΣΤΗΜΑΤΩΝ")
    got = tf.read_auto(data)
    assert got and got["complete"], got
    inv = got["invoice"]
    assert (inv["subtotal"], inv["vatAmount"], inv["total"]) == (net, vat, total)
    if held:
        assert (inv["withholdingTax"], inv["payableAmount"]) == (round(1512 * held, 2), round(total - 1512 * held, 2))
    assert inv["client"] == "ΕΡΕΥΝΗΤΙΚΟ ΠΑΝΕΠΙΣΤΗΜΙΑΚΟ ΙΝΣΤΙΤΟΥΤΟ ΣΥΣΤΗΜΑΤΩΝ"
    assert inv["lineItems"][0]["supplierCode"] == ""         # "-" is no code
