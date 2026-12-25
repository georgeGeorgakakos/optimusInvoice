#!/usr/bin/env python3
"""
einvoice.py — invoices that carry their own data
=================================================

ZUGFeRD (Germany) and Factur-X (France) are normal looking PDFs with the invoice as XML
inside. The program that issued the invoice wrote that XML, so nothing has to be read
from the picture: no model, no OCR, no mistakes in reading.

  CII   Cross Industry Invoice: ZUGFeRD, Factur-X, XRechnung
  UBL   Invoice or CreditNote: Peppol, XRechnung

Some profiles (MINIMUM, BASIC WL) have no lines. Then the header is taken from here, and
the lines are read from the page as usual.
"""
from __future__ import annotations

import logging
import re
import xml.etree.ElementTree as ET
from typing import Any, Dict, Optional

log = logging.getLogger("einvoice")
LIMIT = 20_000_000      # bytes


def _name(e) -> str:
    return e.tag.rsplit("}", 1)[-1]


def _all(e, *path: str) -> list:
    """All elements at the path, by local name. A step also matches deeper levels."""
    found = [e]
    for step in path:
        found = [x for f in found for x in f.iter() if x is not f and _name(x) == step]
    return found


def _child(e, *path: str):
    """Only direct children: a name such as ID is used on many levels."""
    for step in path:
        e = next((x for x in (e if e is not None else []) if _name(x) == step), None)
    return e


def _text(e) -> Optional[str]:
    t = re.sub(r"\s+", " ", (e.text or "") if e is not None else "").strip()
    return t or None


def _number(e) -> Optional[float]:
    try:
        n = float(_text(e) or "")
        return n if abs(n) < 1e12 else None
    except ValueError:
        return None


def _date(t: Optional[str]) -> Optional[str]:
    m = re.match(r"(\d{4})-?(\d{2})-?(\d{2})", t or "")
    return "-".join(m.groups()) if m else None


def _party(name, vat, street=None, city=None, post=None, country=None) -> Dict[str, Any]:
    v = re.sub(r"[^A-Z0-9]", "", (vat or "").upper()) or None
    if v and re.fullmatch(r"(EL|GR)\d{9}", v):
        v = v[2:]
    return {"name": name, "vatNumber": v, "taxId": None, "address": street, "city": city, "postCode": post, "country": country}


def _line(name, code, qty, unit, price, net, rate) -> Dict[str, Any]:
    qty = 1.0 if qty is None else qty
    if price is None:
        price = net / qty if net is not None and qty else 0.0
    return {"description": name or "", "supplierCode": code or "", "quantity": qty, "unit": unit or "", "unitPrice": round(price, 6),
            "totalPrice": round(qty * price, 2) if net is None else net, "vatRate": rate, "discount1": None}


def _cii(root) -> Dict[str, Any]:
    doc = next(iter(_all(root, "ExchangedDocument") or _all(root, "HeaderExchangedDocument")), None)

    def party(tag):
        p = next(iter(_all(root, tag)), None)
        if p is None:
            return _party(None, None)
        ids = [i for r in p if _name(r) == "SpecifiedTaxRegistration" for i in r if _name(i) == "ID"]
        vat = next((_text(i) for i in ids if i.get("schemeID") == "VA"), None)
        a = _child(p, "PostalTradeAddress")
        return _party(_text(_child(p, "Name")), vat, _text(_child(a, "LineOne")), _text(_child(a, "CityName")), _text(_child(a, "PostcodeCode")), _text(_child(a, "CountryID")))

    items = []
    for li in _all(root, "IncludedSupplyChainTradeLineItem"):
        price = next(iter(_all(li, "NetPriceProductTradePrice")), None)
        basis = _number(_child(price, "BasisQuantity")) or 1.0
        amount = _number(_child(price, "ChargeAmount"))
        qty = next(iter(_all(li, "BilledQuantity")), None)
        net = _number(next(iter(_all(li, "SpecifiedTradeSettlementLineMonetarySummation", "LineTotalAmount")
                                or _all(li, "SpecifiedTradeSettlementMonetarySummation", "LineTotalAmount")), None))
        rate = next(iter(_all(li, "ApplicableTradeTax", "RateApplicablePercent") or _all(li, "ApplicableTradeTax", "ApplicablePercent")), None)
        product = next(iter(_all(li, "SpecifiedTradeProduct")), None)
        if net is None and amount is None:
            continue                # a text line
        items.append(_line(_text(_child(product, "Name")), _text(_child(product, "SellerAssignedID")), _number(qty),
                           qty.get("unitCode") if qty is not None else None, amount / basis if amount is not None else None, net, _number(rate)))
    settle = next(iter(_all(root, "ApplicableHeaderTradeSettlement") or _all(root, "ApplicableSupplyChainTradeSettlement")), None)
    sums = _child(settle, "SpecifiedTradeSettlementHeaderMonetarySummation")
    if sums is None:
        sums = _child(settle, "SpecifiedTradeSettlementMonetarySummation")
    currency = _text(_child(settle, "InvoiceCurrencyCode"))
    taxes = [e for e in (sums if sums is not None else []) if _name(e) == "TaxTotalAmount"]
    vat = next((e for e in taxes if e.get("currencyID") in (None, currency)), taxes[0] if taxes else None)
    date = _child(doc, "IssueDateTime")
    return {
        "number": _text(_child(doc, "ID")), "type": _text(_child(doc, "TypeCode")),
        "date": _date(_text(next(iter(date), None)) if date is not None else None),
        "issuer": party("SellerTradeParty"), "recipient": party("BuyerTradeParty"), "currency": currency, "items": items,
        "net": _number(_child(sums, "TaxBasisTotalAmount")), "vat": _number(vat), "total": _number(_child(sums, "GrandTotalAmount")),
        "payable": _number(_child(sums, "DuePayableAmount")),
        "less": _number(_child(sums, "AllowanceTotalAmount")), "more": _number(_child(sums, "ChargeTotalAmount")),
    }


def _ubl(root) -> Dict[str, Any]:
    def party(tag):
        p = _child(root, tag, "Party")
        name = _text(_child(p, "PartyLegalEntity", "RegistrationName")) or _text(_child(p, "PartyName", "Name"))
        a = _child(p, "PostalAddress")
        vat = next((_text(_child(x, "CompanyID")) for x in (p if p is not None else []) if _name(x) == "PartyTaxScheme"), None)
        return _party(name, vat, _text(_child(a, "StreetName")), _text(_child(a, "CityName")), _text(_child(a, "PostalZone")), _text(_child(a, "Country", "IdentificationCode")))

    items = []
    for li in (x for x in root if _name(x) in ("InvoiceLine", "CreditNoteLine")):
        qty = _child(li, "InvoicedQuantity")
        qty = qty if qty is not None else _child(li, "CreditedQuantity")
        price, basis = _number(_child(li, "Price", "PriceAmount")), _number(_child(li, "Price", "BaseQuantity")) or 1.0
        items.append(_line(_text(_child(li, "Item", "Name")), _text(_child(li, "Item", "SellersItemIdentification", "ID")), _number(qty),
                           qty.get("unitCode") if qty is not None else None, price / basis if price is not None else None,
                           _number(_child(li, "LineExtensionAmount")), _number(_child(li, "Item", "ClassifiedTaxCategory", "Percent"))))
    sums = _child(root, "LegalMonetaryTotal")
    return {
        "number": _text(_child(root, "ID")), "type": _text(_child(root, "InvoiceTypeCode")) or ("381" if _name(root) == "CreditNote" else None),
        "date": _date(_text(_child(root, "IssueDate"))), "issuer": party("AccountingSupplierParty"), "recipient": party("AccountingCustomerParty"),
        "currency": _text(_child(root, "DocumentCurrencyCode")), "items": items,
        "net": _number(_child(sums, "TaxExclusiveAmount")), "vat": _number(_child(root, "TaxTotal", "TaxAmount")),
        "total": _number(_child(sums, "TaxInclusiveAmount")), "payable": _number(_child(sums, "PayableAmount")),
        "less": _number(_child(sums, "AllowanceTotalAmount")), "more": _number(_child(sums, "ChargeTotalAmount")),
    }


def parse(xml: bytes) -> Optional[Dict[str, Any]]:
    """The invoice in the app's own form, or None. An XML with its own entities is refused: it can be an attack."""
    if len(xml) > LIMIT or re.search(rb"<!(DOCTYPE|ENTITY)", xml, re.I):
        return None
    try:
        root = ET.fromstring(xml)
    except (ET.ParseError, ValueError, LookupError):
        return None
    kind = _name(root)
    d = _cii(root) if kind in ("CrossIndustryInvoice", "CrossIndustryDocument") else _ubl(root) if kind in ("Invoice", "CreditNote") else None
    if not d or not d["number"] or d["total"] is None:
        return None
    if d["vat"] is None and d["net"] is not None:
        d["vat"] = round(d["total"] - d["net"], 2)
    items = d["items"]
    if items:       # a discount or a charge on the whole invoice is a line of its own, so that the lines add up
        for amount, text in ((-(d["less"] or 0), "Discount on the invoice"), (d["more"] or 0, "Extra charges")):
            if amount:
                items.append(_line(text, None, 1.0, None, amount, amount, None))
    fits = bool(items) and d["net"] is not None and abs(sum(i["totalPrice"] for i in items) - d["net"]) <= 0.02 + 0.005 * len(items)
    issuer, recipient = d["issuer"], d["recipient"]
    return {
        "complete": fits, "format": "UBL" if kind in ("Invoice", "CreditNote") else "CII",
        "invoice": {
            "documentType": "credit_note" if d["type"] == "381" else "invoice",
            "invoiceNumber": d["number"], "invoiceDate": d["date"], "currency": d["currency"],
            "issuer": issuer, "recipient": recipient, "supplier": issuer["name"], "supplierVat": issuer["vatNumber"], "supplierAddress": issuer["address"],
            "client": recipient["name"], "clientVat": recipient["vatNumber"], "lineItems": [{**i, "currency": d["currency"]} for i in items],
            "subtotal": d["net"], "vatAmount": d["vat"], "total": d["total"], "payableAmount": d["payable"], "withholdingTax": None,
            "confidence": 100, "_extraction_method": "e_invoice",
        },
    }


def read(pdf_bytes: bytes) -> Optional[Dict[str, Any]]:
    """The data inside a PDF. Never raises."""
    try:
        import pypdfium2 as pdfium
        doc = pdfium.PdfDocument(pdf_bytes)
        try:
            for i in range(min(doc.count_attachments(), 20)):
                a = doc.get_attachment(i)
                if not a.get_name().lower().endswith(".xml"):
                    continue
                got = parse(bytes(a.get_data()))
                if got:
                    log.info("[E-invoice] %s: %s, %d line(s)%s", a.get_name(), got["format"], len(got["invoice"]["lineItems"]), "" if got["complete"] else ", header only")
                    return got
        finally:
            doc.close()
    except Exception as exc:
        log.warning("[E-invoice] not read: %s", exc)
    return None
