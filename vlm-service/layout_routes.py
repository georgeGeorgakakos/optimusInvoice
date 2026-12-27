"""
layout_routes.py — HTTP endpoints of Template Studio (mounted by vlm_service.py)

  POST /layout/inspect  { pdf_b64, known }        page images, text blocks, suggested template
  POST /layout/read     { pdf_b64, ...template }  everything the template reads, and what is missing
  POST /layout/try      { pdf_b64, ...template }  the same, for another invoice of the supplier
  POST /layout/assist   { ..., instruction }      change the template from a sentence (local model)
  POST /layout/embed    { texts }                 vectors for the search by meaning (embeddings.py)
  POST /layout/due      { pdf_b64, issued }       the due date or the payment terms (payment_terms.py)
  POST /layout/statement { pdf_b64 }              the rows of a supplier's account statement

The first three work on the PDF's own text, need no AI model and answer in about
a second.
"""

from __future__ import annotations

import base64
import io
import time
from contextlib import contextmanager
from typing import Any, Dict, List

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

import embeddings
import scan_text
import layout_suggest
import layout_template as lt
import page_splitter
import payment_terms
import reading_knowledge as kn
import template_fields as tf

router = APIRouter(prefix="/layout", tags=["layout"])


class Request_(BaseModel):
    """What every request carries: the PDF, and what people taught the app (reading_knowledge.py)."""
    pdf_b64: str
    knowledge: List[Dict[str, Any]] = Field(default_factory=list)


class InspectRequest(Request_):
    known: Dict[str, Any] = Field(default_factory=dict)     # values from an earlier reading


class TemplateRequest(Request_):
    segments: List[Dict[str, Any]]
    top: float
    fields: List[Dict[str, Any]] = Field(default_factory=list)
    lines: str = "unit"                                     # what a line means: layout_template.LINES


class TryRequest(TemplateRequest):
    headings: Dict[str, str] = Field(default_factory=dict)


class AssistRequest(TemplateRequest):
    instruction: str = Field(min_length=3, max_length=500)


class TeachRequest(BaseModel):
    kind: str
    text: str = Field(max_length=300)
    value: str = Field(default="", max_length=60)


class CutRequest(BaseModel):
    pdf_b64: str
    groups: List[List[int]] = Field(min_length=1, max_length=500)


class SuggestRequest(Request_):
    key: str


class LocateRequest(Request_):
    values: List[Dict[str, Any]] = Field(max_length=1100)


class QuestionRequest(BaseModel):
    question: str = Field(min_length=3, max_length=500)
    today: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    suppliers: List[str] = Field(default_factory=list, max_length=60)


class JobRequest(BaseModel):
    key: str


@contextmanager
def _ready(req: Request_):
    """The open PDF, with the knowledge that applies to it."""
    data, pdf = _open(req.pdf_b64)
    with pdf, kn.using(req.knowledge, lt._pdf_text(pdf)) as rules:
        yield data, pdf, rules


def _open(pdf_b64: str):
    import pdfplumber
    try:
        # A scan gets the text that Tesseract reads, so everything below works on it as well.
        data = scan_text.prepare(base64.b64decode(pdf_b64))
        pdf = pdfplumber.open(io.BytesIO(data))
        if not pdf.pages:
            raise ValueError("no pages")
        return data, pdf
    except Exception as exc:
        raise HTTPException(422, f"Not a readable PDF: {exc}")


def _image(data: bytes, number: int) -> str:
    from pdf2image import convert_from_bytes
    image = convert_from_bytes(data, dpi=130, first_page=number, last_page=number)[0].convert("RGB")
    buf = io.BytesIO()
    image.save(buf, format="JPEG", quality=84)
    return "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode()


def _sheet(data: bytes, pdf, number: int) -> Dict[str, Any]:
    """One page for the editor: picture, size, and the text blocks to snap to."""
    page = pdf.pages[number - 1]
    w, h = float(page.width), float(page.height)
    return {"image": _image(data, number), "width": w, "height": h, "blocks": [
        {"text": b["text"], "x0": round(b["x0"] / w, 4), "x1": round(b["x1"] / w, 4),
         "y0": round(b["y0"] / h, 4), "y1": round(b["y1"] / h, 4)} for b in tf.page_blocks(page)]}


# Plain `def`: FastAPI runs these in a worker thread, so a long extraction in
# progress on the event loop is not blocked by them.
@router.post("/inspect")
def inspect(req: InspectRequest) -> Dict[str, Any]:
    with _ready(req) as (data, pdf, rules):
        page = pdf.pages[0]
        digital = len((page.extract_text() or "").strip()) > 50
        layout = lt.suggest_layout(page) if digital else lt._default_layout()
        layout["fields"] = tf.suggest_fields(pdf, layout, req.known) if digital else []
        if digital and layout["detected"]:
            read = {**layout, "headings": {}, "fields": tf.capture_fields(pdf, layout)}
            layout["lines"] = tf.best_meaning(tf.line_meanings(pdf, read)) or layout.get("lines") or "unit"
        pages = min(len(pdf.pages), lt.MAX_PAGES)
        sheets = [_sheet(data, pdf, 1)] + ([_sheet(data, pdf, pages)] if pages > 1 else [])
        vats = lt.supplier_vats(lt._pdf_text(pdf))
        party = {}
        words = page.extract_words(x_tolerance=2) if digital else []
        for f in layout["fields"]:
            if f["key"] in ("supplier_vat", "customer_vat"):    # words, because close lines overlap
                inside = " ".join(w["text"] for w in words
                                  if f["x0"] * page.width <= (w["x0"] + w["x1"]) / 2 <= f["x1"] * page.width
                                  and f["y0"] * page.height <= (w["top"] + w["bottom"]) / 2 <= f["y1"] * page.height)
                party[f["key"]] = next(iter(lt.find_vats(inside)), None)
    return {"digital": digital, "scan": page_splitter.is_scan(page), "ocr": scan_text.available(), "pages": pages, "sheets": sheets, "vats": vats, "layout": layout,
            "supplier_vat": party.get("supplier_vat"), "customer_vat": party.get("customer_vat")}


@router.post("/found")
def found(req: Request_) -> Dict[str, Any]:
    with _ready(req) as (data, _, _rules):
        return tf.read_found(data)


@router.post("/teach")
def teach(req: TeachRequest) -> Dict[str, Any]:
    """An example from a person → an entry of the knowledge. Saves nothing."""
    try:
        return kn.teach(req.kind, req.text, req.value)
    except ValueError as exc:
        raise HTTPException(422, str(exc))


@router.post("/meanings")
def meanings(req: TemplateRequest) -> Dict[str, Any]:
    """What a line can mean here: each possibility, and whether the invoice agrees with it."""
    with _ready(req) as (_, pdf, _rules):
        template = {"segments": req.segments, "top": req.top, "fields": req.fields, "headings": {}}
        try:
            template["fields"] = tf.capture_fields(pdf, template)
            found = tf.line_meanings(pdf, template)
        except (KeyError, TypeError) as exc:
            raise HTTPException(422, f"Invalid template: {exc}")
    return {"meanings": found, "best": tf.best_meaning(found)}


@router.post("/suggest")
def suggest(req: SuggestRequest) -> Dict[str, Any]:
    data, pdf = _open(req.pdf_b64)
    pdf.close()
    try:
        return layout_suggest.start(req.key, data, req.knowledge)
    except RuntimeError as exc:
        raise HTTPException(503, str(exc))


@router.post("/suggest/state")
def suggest_state(req: JobRequest) -> Dict[str, Any]:
    return layout_suggest.state(req.key)


@router.post("/suggest/stop")
def suggest_stop(req: JobRequest) -> Dict[str, Any]:
    return layout_suggest.stop(req.key)


@router.post("/read")
def read(req: TemplateRequest) -> Dict[str, Any]:
    t0 = time.perf_counter()
    with _ready(req) as (_, pdf, rules):
        template: Dict[str, Any] = {"segments": req.segments, "top": req.top, "fields": req.fields, "lines": req.lines}
        try:
            template["headings"] = lt.capture_headings(pdf.pages[0], req.segments, req.top)
            template["fields"] = tf.capture_fields(pdf, template)
            result = tf.read_document(pdf, template)
            learn = tf.learnable(template)
        except (KeyError, TypeError) as exc:
            raise HTTPException(422, f"Invalid template: {exc}")
        used = sorted(x for x in rules.used if x is not None)
    return {**result, "learn": learn, "knowledge": used, "headings": template["headings"], "captured": template["fields"],
            "seconds": round(time.perf_counter() - t0, 3)}


@router.post("/try")
def try_out(req: TryRequest) -> Dict[str, Any]:
    """Read another invoice with labels and headings that were captured before."""
    t0 = time.perf_counter()
    with _ready(req) as (_, pdf, _rules):
        vats = lt.supplier_vats(lt._pdf_text(pdf))
        try:
            result = tf.read_document(pdf, {"segments": req.segments, "top": req.top,
                                            "fields": req.fields, "headings": req.headings, "lines": req.lines})
        except (KeyError, TypeError) as exc:
            raise HTTPException(422, f"Invalid template: {exc}")
    return {**result, "vats": vats, "seconds": round(time.perf_counter() - t0, 3)}


@router.post("/assist")
def assist(req: AssistRequest) -> Dict[str, Any]:
    from semantic_extractor import get_extractor
    t0 = time.perf_counter()
    with _ready(req) as (_, pdf, _rules):
        try:
            result = tf.assist(pdf, {"segments": req.segments, "top": req.top, "fields": req.fields, "lines": req.lines},
                               req.instruction, get_extractor().ask)
        except RuntimeError as exc:
            raise HTTPException(503, str(exc))
    return {**result, "seconds": round(time.perf_counter() - t0, 1)}


# ── Checking side by side ─────────────────────────────────────────────────────
@router.post("/locate")
def locate(req: LocateRequest) -> Dict[str, Any]:
    """The pages as pictures, and the place of each value on them."""
    import locate as lo
    t0 = time.perf_counter()
    with _ready(req) as (data, pdf, _rules):
        found = lo.locate(data, pdf, req.values)
        pages = [{"image": _image(data, n + 1), "width": float(p.width), "height": float(p.height)} for n, p in enumerate(pdf.pages[:lo.MAX_PAGES])]
        return {**found, "pages": pages, "total_pages": len(pdf.pages), "seconds": round(time.perf_counter() - t0, 2)}


# ── Questions about invoices ──────────────────────────────────────────────────
@router.post("/question")
def question(req: QuestionRequest) -> Dict[str, Any]:
    """The plan for a question that the app's own rules do not understand."""
    import invoice_question
    from semantic_extractor import get_extractor
    t0 = time.perf_counter()
    try:
        return {"plan": invoice_question.plan(req.question, req.today, req.suppliers, get_extractor().ask), "seconds": round(time.perf_counter() - t0, 1)}
    except RuntimeError as exc:
        raise HTTPException(503, str(exc))


# ── Several invoices in one PDF ───────────────────────────────────────────────
@router.post("/split")
def split(req: Request_):
    """Which pages belong to which invoice. With more than one invoice, a PDF for each."""
    try:
        data = base64.b64decode(req.pdf_b64)
        out = page_splitter.split(data, req.knowledge)
        if len(out["invoices"]) > 1:
            for invoice, pdf in zip(out["invoices"], page_splitter.cut(data, [i["pages"] for i in out["invoices"]])):
                invoice["pdf_b64"] = base64.b64encode(pdf).decode()
        return out
    except Exception as exc:
        raise HTTPException(422, f"The pages could not be checked: {exc}")


@router.post("/cut")
def cut(req: CutRequest):
    """The PDFs for groups of pages that a person chose."""
    try:
        return {"pdfs": [base64.b64encode(p).decode() for p in page_splitter.cut(base64.b64decode(req.pdf_b64), req.groups)]}
    except Exception as exc:
        raise HTTPException(422, str(exc))


# ── Payments ──────────────────────────────────────────────────────────────────
class DueRequest(Request_):
    issued: str | None = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")


@router.post("/due")
def due(req: DueRequest) -> Dict[str, Any]:
    """When the invoice has to be paid, if it is printed. A scan has no text, so nothing is found."""
    with _ready(req) as (_data, pdf, _rules):
        return payment_terms.due_date(pdf, req.issued)


@router.post("/statement")
def statement(req: Request_) -> Dict[str, Any]:
    with _ready(req) as (_data, pdf, _rules):
        try:
            return payment_terms.statement(pdf)
        except ValueError as exc:
            raise HTTPException(422, str(exc))


class EmbedRequest(BaseModel):
    texts: List[str] = Field(max_length=embeddings.MAX_TEXTS)       # empty: only prepares the model, and says if it is ready


@router.post("/embed")
def embed(req: EmbedRequest):
    """Vectors for the search by meaning. `state`: ready, loading, failed or off."""
    e = embeddings.embedder
    try:
        return {"state": "ready", "model": e.name, "vectors": e.embed([t[:2000] for t in req.texts])}
    except embeddings.NotReady as exc:
        return {"state": exc.state, "model": e.name, "vectors": [], "message": str(exc)}
    except RuntimeError as exc:
        raise HTTPException(500, str(exc))
