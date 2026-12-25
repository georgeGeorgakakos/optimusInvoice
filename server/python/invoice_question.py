#!/usr/bin/env python3
"""
invoice_question.py — a question about invoices becomes a plan
==============================================================

The model never calculates and never writes a query. It only fills in a form: what to
calculate, for which supplier, from when. The app checks the form, shows it to the person,
and calculates the answer itself (server/invoiceAnswers.ts).

Most questions do not come here: the app understands them with its own rules.
"""
from __future__ import annotations

import json
from typing import Any, Callable, Dict, List

WHAT = ["sum", "count", "average", "quantity", "list", "prices", "price_changes"]
BY = ["none", "month", "supplier", "product", "location"]
STATUS = ["any", "approved", "open"]

SYSTEM = "You turn a question about supplier invoices into a form. You answer only with JSON. You never answer the question itself."
PROMPT = """Today is {TODAY}.
Suppliers: {SUPPLIERS}

Fill in the form for the question below. It can be in Greek or English.
- what: sum (money), count (how many invoices), average (average invoice), quantity (units bought), list (which invoices), prices (price of a product over time), price_changes (which prices went up or down)
- amount: net (without VAT), vat, or total (with VAT). Use net when the question does not say.
- by: month, supplier, product or location when the answer should be divided, else none
- supplier: one of the suppliers above, copied exactly, else null
- product: the product words of the question, else null
- from, to: first and last day as YYYY-MM-DD, else null
- status: approved, open (not approved yet) or any
- min, max: amount limits, else null
- limit: how many results, else null

Question: {QUESTION}
JSON:"""


def schema(suppliers: List[str]) -> Dict[str, Any]:
    def maybe(t):
        return {"anyOf": [t, {"type": "null"}]}
    text, number = {"type": "string"}, {"type": "number"}
    props = {
        "what": {"enum": WHAT}, "amount": {"enum": ["net", "vat", "total"]}, "by": {"enum": BY},
        "supplier": maybe({"enum": suppliers}) if suppliers else {"type": "null"}, "product": maybe(text),
        "from": maybe(text), "to": maybe(text), "status": {"enum": STATUS}, "min": maybe(number), "max": maybe(number), "limit": maybe({"type": "integer"}),
    }
    return {"type": "object", "properties": props, "required": list(props), "additionalProperties": False}


def plan(question: str, today: str, suppliers: List[str], ask: Callable[..., str]) -> Dict[str, Any]:
    prompt = PROMPT.replace("{TODAY}", today).replace("{SUPPLIERS}", "; ".join(suppliers) or "none").replace("{QUESTION}", " ".join(question.split()))
    raw = ask(SYSTEM, prompt, schema(suppliers))
    try:
        got = json.loads(raw[raw.index("{"):raw.rindex("}") + 1])
    except ValueError as exc:
        raise RuntimeError("The model did not give a usable answer. Ask in other words.") from exc
    return got if isinstance(got, dict) else {}
