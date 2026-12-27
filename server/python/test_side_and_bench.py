"""
Places of values on the page, the plan for a question, and the readings of the Test bench.

    pytest server/python/test_side_and_bench.py
"""
import io
import json

import pdfplumber
import pytest

import invoice_question as iq
import locate as lo
from test_page_splitter import book

ROWS = ["Muster Ltd", "ΑΦΜ: 123456783", "Αριθμός τιμολογίου: Α 62", "Ημερομηνία: 30/11/2026", "Order 1862 of 1.364,00",
        "Χαρτί A4 10 42,00 420,00", "Φάκελοι 20 18,00 360,00", "Μελάνι 8 45,00 360,00", "Καθαρή αξία 1.100,00", "ΦΠΑ 24% 264,00", "Σύνολο 1.364,00"]
VALUES = [{"key": "invoice_number", "value": "Α 62"}, {"key": "invoice_date", "value": "2026-11-30"}, {"key": "supplier_vat", "value": "123456783"}, {"key": "supplier_name", "value": "Muster Ltd"},
          {"key": "net_total", "value": 1100}, {"key": "vat_total", "value": 264}, {"key": "grand_total", "value": 1364},
          {"key": "line_1", "value": 420, "quantity": 10, "price": 42, "description": "Χαρτί A4"}, {"key": "line_2", "value": 360, "quantity": 20, "price": 18, "description": "Φάκελοι"},
          {"key": "line_3", "value": 360, "quantity": 8, "price": 45, "description": "Μελάνι"}, {"key": "payable", "value": None}]


def find(data, values):
    with pdfplumber.open(io.BytesIO(data)) as pdf:
        return pdf, lo.locate(data, pdf, values)


def text_at(data, box):
    with pdfplumber.open(io.BytesIO(data)) as pdf:
        p = pdf.pages[box["page"] - 1]
        w, h = float(p.width), float(p.height)
        return p.crop((max(0, box["x0"] * w - 1), max(0, box["y0"] * h - 1), min(w, box["x1"] * w + 1), min(h, box["y1"] * h + 1))).extract_text()


def test_every_value_is_found_at_its_own_place():
    data = book(ROWS)
    _, got = find(data, VALUES)
    at = {k: text_at(data, v[0]) for k, v in got["places"].items()}
    assert at["invoice_number"].endswith("62") and "1862" not in at["invoice_number"]
    assert (at["invoice_date"], at["supplier_vat"], at["supplier_name"]) == ("30/11/2026", "123456783", "Muster Ltd")
    assert (at["net_total"], at["vat_total"], at["grand_total"]) == ("1.100,00", "264,00", "1.364,00")
    assert got["places"]["grand_total"][0]["y0"] > got["places"]["grand_total"][1]["y0"]        # the total, before the one in the order line
    assert at["line_2"].startswith("Φάκελοι") and at["line_3"].startswith("Μελάνι")              # the same amount twice
    assert "payable" not in got["places"] and got["readable"] and not got["scan"]


def test_a_value_that_is_not_printed_has_no_place():
    _, got = find(book(ROWS), [{"key": "grand_total", "value": 999}, {"key": "invoice_date", "value": "2026-12-01"}, {"key": "invoice_number", "value": "86"}])
    assert got["places"] == {}


def test_second_page_and_words_as_dates():
    data = book(["Muster Ltd", "Invoice number: R-7", "Date: 30 November 2026"], ["Total 12,40"])
    _, got = find(data, [{"key": "invoice_date", "value": "2026-11-30"}, {"key": "grand_total", "value": 12.4}])
    assert text_at(data, got["places"]["invoice_date"][0]) == "30 November 2026" and got["places"]["grand_total"][0]["page"] == 2


@pytest.mark.skipif(not __import__("page_splitter").ocr_ready(), reason="Tesseract is not installed")
def test_scan():
    import pypdfium2 as pdfium
    image = pdfium.PdfDocument(book(ROWS))[0].render(scale=200 / 72).to_pil()
    buf = io.BytesIO()
    image.save(buf, "PDF", resolution=200)
    _, got = find(buf.getvalue(), VALUES[4:7])
    _, digital = find(book(ROWS), VALUES[4:7])
    assert got["scan"]
    for k in ("net_total", "grand_total"):
        assert abs(got["places"][k][0]["y0"] - digital["places"][k][0]["y0"]) < 0.01


def test_plan():
    seen = {}

    def ask(system, prompt, schema):
        seen.update(prompt=prompt, schema=schema)
        return 'Here: {"what": "sum", "by": "month"} ok'
    assert iq.plan("Πόσα\nδώσαμε;", "2026-12-25", ["Muster Ltd"], ask) == {"what": "sum", "by": "month"}
    assert "Πόσα δώσαμε;" in seen["prompt"] and "2026-12-25" in seen["prompt"]
    assert seen["schema"]["properties"]["supplier"]["anyOf"][0]["enum"] == ["Muster Ltd"] and iq.schema([])["properties"]["supplier"] == {"type": "null"}
    with pytest.raises(RuntimeError):
        iq.plan("x", "2026-12-25", [], lambda *a: "no idea")


# ── Test bench ────────────────────────────────────────────────────────────────
@pytest.fixture
def client(monkeypatch):
    import vlm_service as s
    from contextlib import asynccontextmanager
    from fastapi.testclient import TestClient

    @asynccontextmanager
    async def life(_):
        yield
    s.app.router.lifespan_context = life
    with TestClient(s.app) as c:
        yield s, c


def bench(c, mode, engine="auto", data=None):
    r = c.post("/extract-pdf", data={"bench": mode, "engine": engine}, files={"file": ("a.pdf", data or book(ROWS), "application/pdf")})
    assert r.status_code == 200, r.text
    return r.json()["bench"]


def answer(used, invoice=None, **more):
    async def read(*a, **k):
        read.kw = k
        return {"engines_used": [used], "invoice": invoice, **more}
    return read


INV = {"invoiceNumber": "Α 62", "invoiceDate": "2026-11-30", "issuer": {"vatNumber": "EL123456783", "name": "Muster"}, "totals": {"subtotal": 1100, "vat": 264, "total": 1364},
       "lineItems": [{"quantity": "10", "unitPrice": 42, "totalPrice": 420}]}


def test_bench_reads_with_one_engine_only(client, monkeypatch):
    s, c = client
    monkeypatch.setattr(s, "_read_pdf", answer("qwen35_local", structured=INV))
    got = bench(c, "raw", "qwen35_local")
    assert got["answered"] and got["available"] and got["values"]["supplier_vat"] == "123456783" and got["values"]["grand_total"] == 1364
    assert got["lines"] == [{"quantity": 10, "price": 42, "amount": 420}] and got["seconds"] >= 0
    monkeypatch.setattr(s, "_read_pdf", answer("surya", INV))
    assert (bench(c, "raw", "mineru")["available"], bench(c, "raw", "mineru")["problem"]) == (False, "surya answered in its place")
    assert bench(c, "raw", "surya")["available"] and s._read_pdf.kw["force_ocr"] and not bench(c, "text")["available"]
    monkeypatch.setattr(s, "_read_pdf", answer("pdfplumber", {**INV, "_extraction_method": "regex_fallback"}))
    assert not bench(c, "text")["available"]                                       # the model was not there
    monkeypatch.setattr(s, "_read_pdf", answer("qwen3vl_local", None, error="sidecar unavailable"))
    assert bench(c, "raw", "qwen3vl_local") | {"seconds": 0} == {"answered": False, "available": False, "engine": "qwen3vl_local", "seconds": 0, "scan": None, "problem": "sidecar unavailable", "values": {}, "lines": []}


def test_layout_alone_says_when_it_cannot(client):
    _, c = client
    got = bench(c, "layout", data=book(["Just a letter with enough words to be a digital page", "and no table at all in it"]))
    assert (got["answered"], got["available"]) == (False, True) and got["problem"]


def test_a_vision_answer_gets_its_percentage(client, monkeypatch):
    s, c = client
    monkeypatch.setattr(s, "_read_pdf", answer("qwen35_local", structured={**INV, "_surety": {"total": 0.4}}, extraction_method="vlm"))
    r = c.post("/extract-pdf", data={"engine": "qwen35_local", "extract_invoice": "1"}, files={"file": ("a.pdf", book(ROWS), "application/pdf")}).json()
    rel = r["structured"]["_reliability"]
    assert rel["reader"] == "vision" and rel["score"] > 0.8 and "_surety" not in r["structured"]
