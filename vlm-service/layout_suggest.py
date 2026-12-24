#!/usr/bin/env python3
"""
layout_suggest.py — a model points at the fields of an invoice, a person confirms
==================================================================================

The model gets the picture of the page and a numbered list of the texts printed on it.
It answers only with numbers: "text 14 is the supplier's VAT number". It cannot write a
value, so it cannot invent one. What it points at is shown to a person, who places it or
not, and the invoice's own arithmetic still has to agree.

Which model: Qwen3.5-4B or Qwen3-VL-8B when its container (or the desktop add-on) runs,
otherwise the text model, which sees the texts and their places but no picture.

Reading a page takes minutes on a CPU, so it runs as a job: start(), state(), stop().
"""
from __future__ import annotations

import base64
import io
import json
import logging
import os
import threading
import time
from typing import Any, Dict, List, Optional

import layout_template as lt
import reading_knowledge as kn
import template_fields as tf

log = logging.getLogger("layout_suggest")
DPI = int(os.getenv("SUGGEST_DPI", "110"))

SYSTEM = "You look at an invoice and say what each printed text means. You answer only with JSON."

LINE_MEANING = {
    "unit": "each line has a quantity and a unit price, and quantity x unit price = amount WITHOUT VAT",
    "amount": "each line has only a description and an amount WITHOUT VAT",
    "gross": "each line has a quantity and a unit price, and the prices INCLUDE VAT",
    "gross_amount": "each line has only a description and an amount that INCLUDES VAT",
}


def prompt(blocks: List[Dict[str, Any]], width: float, height: float) -> str:
    listing = "\n".join(f"{i}: [{b['x0'] / width:.2f},{b['y0'] / height:.2f}] {b['text'][:70]}" for i, b in enumerate(blocks))
    fields = "\n".join(f"{k} = {name}" for k, (_, name) in tf.FIELDS.items())
    return (
        "Every text printed on the invoice, with its number and its place [left, top] from 0 to 1:\n" + listing +
        "\n\n\"fields\": for each field, the number of the text that is its VALUE, not its label. null when it is not printed.\n" + fields +
        "\nThe supplier issued the invoice. The customer receives it.\n"
        "\n\"columns\": the headings of the table with the products or services, from left to right. For each one the number of its text and its type: "
        + ", ".join(l for l in lt.LABELS if l != "ignore") +
        "\n\n\"lines\": what one line of the table means:\n" + "\n".join(f"{k} = {v}" for k, v in LINE_MEANING.items()) +
        "\nJSON:")


def schema(n: int) -> Dict[str, Any]:
    text = {"type": "integer", "minimum": 0, "maximum": max(0, n - 1)}
    return {
        "type": "object", "additionalProperties": False, "required": ["fields", "columns", "lines"],
        "properties": {
            "fields": {"type": "object", "additionalProperties": False, "required": list(tf.FIELDS),
                       "properties": {k: {"anyOf": [text, {"type": "null"}]} for k in tf.FIELDS}},
            "columns": {"type": "array", "maxItems": 12, "items": {
                "type": "object", "additionalProperties": False, "required": ["text", "type"],
                "properties": {"text": text, "type": {"type": "string", "enum": [l for l in lt.LABELS if l != "ignore"]}}}},
            "lines": {"type": "string", "enum": list(lt.LINES)},
        },
    }


def columns_from(page, heads: List[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    """Column edges from the headings and from the values printed under them."""
    heads = sorted(heads, key=lambda h: h["x0"])
    if len(heads) < 2 or max(h["y0"] for h in heads) - min(h["y1"] for h in heads) > 25:
        return None
    bottom = max(h["y1"] for h in heads)
    reach = [[h["x0"], h["x1"]] for h in heads]
    # Four rows are enough to see how far the values reach, and stay above the totals.
    under = sorted((b for b in tf.page_blocks(page) if b["y0"] >= bottom - 1), key=lambda b: b["y0"])
    for row in list(dict.fromkeys(b["row"] for b in under))[:4]:
        for b in (x for x in under if x["row"] == row):
            over = [i for i, r in enumerate(reach) if min(b["x1"], r[1]) > max(b["x0"], r[0])]
            if len(over) == 1:
                i = over[0]
                lo = reach[i - 1][1] if i else 0
                hi = reach[i + 1][0] if i + 1 < len(reach) else page.width
                reach[i] = [max(lo, min(reach[i][0], b["x0"])), min(hi, max(reach[i][1], b["x1"]))]
    edges = [max(0.0, reach[0][0] - 4)] + [(a[1] + b[0]) / 2 for a, b in zip(reach, reach[1:])] + [min(float(page.width), reach[-1][1] + 4)]
    seen, segments = set(), []
    for i, h in enumerate(heads):
        label = h["type"] if h["type"] not in seen else "ignore"
        seen.add(label)
        segments.append({"label": label, "x0": round(edges[i] / page.width, 4), "x1": round(edges[i + 1] / page.width, 4)})
    first = min((b["y0"] for b in under), default=bottom + 6)
    return {"segments": segments, "top": round((bottom + max(first, bottom)) / 2 / page.height, 4)}


def suggest(pdf, ask) -> Dict[str, Any]:
    """`ask(system, prompt, schema)` → the model's text. Raises ValueError when it is no answer."""
    pages = pdf.pages[:lt.MAX_PAGES]
    page = pages[0]
    blocks = [{**b, "end": False} for b in tf.page_blocks(page)][:140]
    if len(pages) > 1:
        blocks += [{**b, "end": True} for b in tf.page_blocks(pages[-1])][:60]
    raw = ask(SYSTEM, prompt(blocks, page.width, page.height), schema(len(blocks)))
    try:
        answer = json.loads(raw[raw.index("{"):raw.rindex("}") + 1])
    except ValueError:
        raise ValueError("The model's answer could not be read.")
    at = lambda n: blocks[n] if isinstance(n, int) and 0 <= n < len(blocks) else None  # noqa: E731

    # The table: what the app finds by itself is proven by arithmetic, so it comes first.
    own = lt.suggest_layout(page)
    by = "app"
    if not (own["detected"] and lt.read_with_template(pdf, own)["trusted"]):
        heads = [{**b, "type": c["type"]} for c in answer.get("columns") or [] if (b := at(c.get("text"))) and not b["end"]]
        table = columns_from(page, heads)
        if table:
            own, by = {**table, "lines": answer.get("lines") or "unit"}, "model"
        elif not own["detected"]:
            by = "none"

    found, taken = [], set()
    for key, n in (answer.get("fields") or {}).items():
        b = at(n)
        if key not in tf.FIELDS or not b or n in taken:
            continue
        kind, name = tf.FIELDS[key]
        value = tf.parse_value(kind, b["text"])
        if value is None and (kind == "mark" or (kind in ("date", "money") and not any(c.isdigit() for c in b["text"]))):
            continue                                    # it cannot be this field in any form
        taken.add(n)
        w, h = (pages[-1] if b["end"] else page).width, (pages[-1] if b["end"] else page).height
        found.append({"key": key, "text": b["text"], "value": value, "ok": value is not None, "box": {
            "key": key, "end": b["end"],
            "x0": round(max(0, b["x0"] - 2) / w, 4), "x1": round(min(w, b["x1"] + 2) / w, 4),
            "y0": round(max(0, b["y0"] - 1.5) / h, 4), "y1": round(min(h, b["y1"] + 1.5) / h, 4)}})
    return {"fields": found, "segments": own["segments"], "top": own["top"], "lines": own.get("lines") or answer.get("lines") or "unit",
            "table": by}


# ── Which model ───────────────────────────────────────────────────────────────
def _picture(pdf_bytes: bytes) -> str:
    from pdf2image import convert_from_bytes
    buf = io.BytesIO()
    convert_from_bytes(pdf_bytes, dpi=DPI, first_page=1, last_page=1)[0].convert("RGB").save(buf, format="JPEG", quality=88)
    return base64.b64encode(buf.getvalue()).decode()


def _model(pdf_bytes: bytes, stop: threading.Event):
    """(name, ask) of the best model that runs now."""
    import importlib
    for module, name, url in (("qwen35_engine", "Qwen3.5-4B", "QWEN35_SERVICE_URL"), ("qwen3vl_engine", "Qwen3-VL-8B", "QWEN3VL_SERVICE_URL")):
        try:
            engine = importlib.import_module(module)
            if not engine.health():
                continue
        except ImportError:
            continue

        def ask(system, text, form, engine=engine, url=url):
            payload = {
                "messages": [{"role": "system", "content": system}, {"role": "user", "content": [
                    {"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{_picture(pdf_bytes)}"}}, {"type": "text", "text": text}]}],
                "temperature": 0, "max_tokens": 900, "stream": False, "response_format": {"type": "json_object", "schema": form},
                "chat_template_kwargs": {"enable_thinking": False},
            }
            while not engine._REQUEST_LOCK.acquire(timeout=0.5):        # an invoice is being read
                if stop.is_set():
                    raise engine.Stopped()
            try:
                r = engine._post(f"{getattr(engine, url)}/v1/chat/completions", payload, 1800, stop)
            finally:
                engine._REQUEST_LOCK.release()
            r.raise_for_status()
            return (r.json().get("choices") or [{}])[0].get("message", {}).get("content") or ""
        return name, ask
    from semantic_extractor import get_extractor
    extractor = get_extractor()
    if extractor.is_available() and extractor.is_loaded():
        return "the text model, without seeing the page", lambda s, p, f: extractor.ask(s, p, f, max_tokens=700, seconds=900)
    raise RuntimeError("No model is running. Start the qwen35 container, or open Add-ons in the desktop app. You can always place the fields by hand.")


# ── Jobs ──────────────────────────────────────────────────────────────────────
_jobs: Dict[str, Dict[str, Any]] = {}
_guard = threading.Lock()


def _public(job: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    if not job:
        return {"state": "none"}
    out = {k: job[k] for k in ("state", "model", "result", "error") if job.get(k) is not None}
    out["seconds"] = round((job.get("ended") or time.time()) - job["started"])
    return out


def state(key: str) -> Dict[str, Any]:
    return _public(_jobs.get(key))


def stop(key: str) -> Dict[str, Any]:
    job = _jobs.get(key)
    if job and job["state"] == "running":
        job["stop"].set()
        job["state"], job["ended"] = "stopped", time.time()
        if job.get("text_model"):
            from semantic_extractor import get_extractor
            get_extractor().stop()
    return state(key)


def start(key: str, pdf_bytes: bytes, knowledge: List[Dict[str, Any]]) -> Dict[str, Any]:
    with _guard:
        if (_jobs.get(key) or {}).get("state") == "running":
            return state(key)
        if any(j["state"] == "running" for j in _jobs.values()):
            raise RuntimeError("The model is looking at another invoice. Try again when it has finished.")
        end = threading.Event()
        name, ask = _model(pdf_bytes, end)
        job = _jobs[key] = {"state": "running", "started": time.time(), "model": name, "stop": end, "text_model": name.startswith("the text")}
        for old in sorted(_jobs, key=lambda k: _jobs[k]["started"])[:-20]:
            del _jobs[old]

    def work():
        import pdfplumber
        done: Dict[str, Any] = {}
        try:
            with pdfplumber.open(io.BytesIO(pdf_bytes)) as pdf, kn.using(knowledge, lt._pdf_text(pdf)):
                done = {"state": "done", "result": suggest(pdf, ask)}
            log.info("[Suggest] %s pointed at %d fields", name, len(done["result"]["fields"]))
        except ValueError as exc:
            done = {"state": "failed", "error": str(exc)}
        except BaseException as exc:                    # Stopped is a BaseException
            log.warning("[Suggest] ended: %r", exc)
            done = {"state": "failed", "error": "The model could not finish. Is its container still running?"}
        if job["state"] == "running":
            job.update(done, ended=time.time())
    threading.Thread(target=work, daemon=True).start()
    return state(key)
