#!/usr/bin/env python3
"""
vision_answer.py — the form that a vision model has to fill in, and how sure it was
====================================================================================

SCHEMA   llama.cpp turns it into a grammar: the model cannot write anything that does not
         fit. No broken JSON, no invented fields, and empty fields can be left out, which
         saves time.
Answer   the text, with the probability of every token.
surety   the least probable token of each value. "124.00" with one doubtful digit is a
         doubtful amount.
"""
from __future__ import annotations

import math
import os
import re
from typing import Any, Dict, List, Optional, Tuple

ON = os.getenv("VISION_SCHEMA", "1").lower() in ("1", "true", "yes")

_T, _N = {"type": ["string", "null"]}, {"type": ["number", "null"]}


def _obj(need: List[str], **props) -> Dict[str, Any]:
    return {"type": "object", "properties": props, "required": need, "additionalProperties": False}


SCHEMA = _obj(
    ["invoiceNumber", "invoiceDate", "documentType", "currency", "issuer", "recipient", "lineItems", "totals"],
    invoiceNumber=_T, invoiceDate=_T,
    documentType={"type": "string", "enum": ["invoice", "credit_note", "receipt", "dispatch_note"]},
    orderNumber=_T, currency=_T, paymentMethod=_T,
    issuer=_obj(["name", "vatNumber"], name=_T, vatNumber=_T, taxId=_T, address=_T, city=_T, postCode=_T, country=_T, registrationNumber=_T, doy=_T),
    recipient=_obj(["name", "vatNumber"], name=_T, contactPerson=_T, vatNumber=_T, taxId=_T, address=_T, city=_T, postCode=_T, country=_T),
    lineItems={"type": "array", "items": _obj(
        ["description", "quantity", "unitPrice", "totalPrice"],
        description=_T, supplierCode=_T, quantity=_N, unit=_T, unitPrice=_N, totalPrice=_N, vatRate=_N, discount1=_N)},
    totals=_obj(["subtotal", "vat", "total"], subtotal=_N, vat=_N, total=_N, payable=_N),
    withholdingTax=_N, mark=_T, uid=_T, authenticationCode=_T, provider=_T, dispatchDate=_T, vehicleNumber=_T, purpose=_T,
)

EXTRA: Dict[str, Any] = {"response_format": {"type": "json_object", "schema": SCHEMA}, "logprobs": True} if ON else {}


def plain(payload: Dict[str, Any]) -> Dict[str, Any]:
    """The same question without the form, for a server that does not know it."""
    return {k: v for k, v in payload.items() if k not in EXTRA}


class Answer(str):
    """The model's text. `tokens`: (text, probability)."""
    tokens: List[Tuple[str, float]] = []


def answer(data: Dict[str, Any]) -> Answer:
    choice = (data.get("choices") or [{}])[0]
    out = Answer((choice.get("message") or {}).get("content") or "")
    try:
        out.tokens = [(t["token"], math.exp(min(0.0, float(t["logprob"])))) for t in (choice.get("logprobs") or {}).get("content") or []]
    except (KeyError, TypeError, ValueError):
        out.tokens = []
    return out


_VALUE = r'\s*:\s*("(?:[^"\\]|\\.)*"|-?[\d.]+(?:[eE][+-]?\d+)?)'


def surety(a: str) -> Optional[Dict[str, Any]]:
    """{"invoiceNumber": 0.99, …, "lines": [0.8, …]}: how sure the model was of each value."""
    tokens = getattr(a, "tokens", None)
    if not tokens:
        return None
    text = "".join(t for t, _ in tokens)
    ends, n = [], 0
    for t, p in tokens:
        ends.append((n, n + len(t), p))
        n += len(t)

    def least(m) -> Optional[float]:
        s, e = m.span(1)
        if text[s] == '"':
            s, e = s + 1, e - 1
        return round(min((p for x, y, p in ends if x < e and y > s), default=0.0), 4) if e > s else None

    def find(key: str, start: int = 0):
        m = re.compile(f'"{key}"{_VALUE}').search(text, start)
        return least(m) if m else None

    issuer, totals = max(0, text.find('"issuer"')), max(0, text.find('"totals"'))
    out = {"invoiceNumber": find("invoiceNumber"), "invoiceDate": find("invoiceDate"), "name": find("name", issuer), "vatNumber": find("vatNumber", issuer),
           "subtotal": find("subtotal", totals), "vat": find("vat", totals), "total": find("total", totals)}
    lines = []
    for block in re.finditer(r"\{[^{}]*\}", text[max(0, text.find('"lineItems"')):totals or None]):
        off = max(0, text.find('"lineItems"')) + block.start()
        got = [least(m) for k in ("quantity", "unitPrice", "totalPrice") if (m := re.compile(f'"{k}"{_VALUE}').search(text, off, off + len(block.group(0))))]
        lines.append(min((g for g in got if g is not None), default=None))
    return {**{k: v for k, v in out.items() if v is not None}, "lines": lines}
