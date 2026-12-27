"""
The quick lane of the reading service: what needs no model is read while a model works.

Run:  pytest server/python/test_quick_lane.py
"""
import asyncio
import io

import pytest

pytest.importorskip("fastapi")
import scan_text as st
import vlm_service as v
from test_template_fields import form


class Pdf:
    filename = "invoice.pdf"

    def __init__(self, data):
        self.data = data

    async def read(self):
        return self.data


class Request:
    async def is_disconnected(self):
        return False


def ask(data, quick="1", engine="auto"):
    return v.extract_pdf(Request(), file=Pdf(data), engine=engine, doc_type="auto", extract_invoice="1", use_native_text="0",
                         layout_templates="", knowledge="", bench="", quick=quick)


@pytest.fixture
def unclear():
    """A letter: there is text, but no table that proves anything."""
    from reportlab.pdfgen import canvas
    out = io.BytesIO()
    page = canvas.Canvas(out)
    page.drawString(80, 700, "Dear customer, please pay the amount that we agreed on the phone. Thank you very much.")
    page.save()
    return out.getvalue()


def test_a_clear_invoice_needs_no_model_and_says_how_long_each_step_took():
    r = asyncio.run(ask(form()[0]))
    assert r["extraction_method"].startswith("auto_layout") and "needs" not in r
    assert {"page", "layout", "all"} <= set(r["steps"]) and r["steps"]["all"] >= r["steps"]["layout"]


def test_the_rest_is_handed_on(unclear):
    assert asyncio.run(ask(unclear)) == {"needs": "model"}


def test_a_chosen_engine_is_not_replaced():
    assert asyncio.run(ask(form()[0], engine="gemma_vl_local")) == {"needs": "model"}


def test_it_does_not_wait_for_the_model(unclear, monkeypatch):
    stopped = []
    monkeypatch.setattr(type(v.get_extractor()), "stop", lambda self: stopped.append(1))

    async def both():
        gate = asyncio.Event()

        async def slow(*_a, **_k):
            await gate.wait()
            return {"invoice": None}
        real = v._do_extract_pdf
        monkeypatch.setattr(v, "_do_extract_pdf", lambda f, *a: slow() if f.data == unclear and not v._QUICK.get() else real(f, *a))
        model = asyncio.create_task(ask(unclear, quick=""))
        await asyncio.sleep(0.1)
        quick = await asyncio.wait_for(ask(form()[0]), 20)
        assert not model.done()
        gate.set()
        await model
        return quick
    assert asyncio.run(both())["invoice"]
    assert not stopped      # the model that reads the other invoice was left alone


@pytest.mark.skipif(not st.available(), reason="no Tesseract with Greek")
def test_a_scan_with_one_doubt_is_shown_at_once(monkeypatch):
    from test_scan_text import scan
    real = v.read_auto
    monkeypatch.setattr(v, "read_auto", lambda data: {**real(data), "complete": False})
    r = asyncio.run(ask(scan(form()[0])))
    assert r["scan"] and r["extraction_method"] == "auto_layout_partial"
    monkeypatch.setattr(v, "SCAN_CHECK", "model")
    assert asyncio.run(ask(scan(form()[0], 0.4))) == {"needs": "model"}
