"""
E-invoices, the form for vision models, proven headers, and how likely each value is right.

    pytest server/python/test_reliability.py
"""
import copy
import hashlib
import io
import json
import math

import httpx
import pytest
from pypdf import PdfReader, PdfWriter

import einvoice
import page_splitter as ps
import reliability as rl
import vision_answer as va
from test_layout_template import CLIENT, SUPPLIER
from test_page_splitter import A, ROWS, book, head

LINE = """<ram:IncludedSupplyChainTradeLineItem><ram:SpecifiedTradeProduct><ram:SellerAssignedID>{code}</ram:SellerAssignedID><ram:Name>{name}</ram:Name></ram:SpecifiedTradeProduct>
<ram:SpecifiedLineTradeAgreement><ram:GrossPriceProductTradePrice><ram:ChargeAmount>99</ram:ChargeAmount></ram:GrossPriceProductTradePrice><ram:NetPriceProductTradePrice><ram:ChargeAmount>{price}</ram:ChargeAmount>{basis}</ram:NetPriceProductTradePrice></ram:SpecifiedLineTradeAgreement>
<ram:SpecifiedLineTradeDelivery><ram:BilledQuantity unitCode="C62">{qty}</ram:BilledQuantity></ram:SpecifiedLineTradeDelivery>
<ram:SpecifiedLineTradeSettlement><ram:ApplicableTradeTax><ram:RateApplicablePercent>19</ram:RateApplicablePercent></ram:ApplicableTradeTax><ram:SpecifiedTradeSettlementLineMonetarySummation><ram:LineTotalAmount>{net}</ram:LineTotalAmount></ram:SpecifiedTradeSettlementLineMonetarySummation></ram:SpecifiedLineTradeSettlement></ram:IncludedSupplyChainTradeLineItem>"""


def cii(lines=True, allowance="", total="226.10"):
    rows = LINE.format(code="B-1", name="Büro Stuhl", price="100.00", basis="", qty="1", net="100.00") + LINE.format(
        code="S-2", name="Schrauben", price="50.00", basis="<ram:BasisQuantity>100</ram:BasisQuantity>", qty="200", net="100.00")
    return f"""<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100" xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100" xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">
<rsm:ExchangedDocument><ram:ID>RE-2026-77</ram:ID><ram:TypeCode>380</ram:TypeCode><ram:IssueDateTime><udt:DateTimeString format="102">20261130</udt:DateTimeString></ram:IssueDateTime></rsm:ExchangedDocument>
<rsm:SupplyChainTradeTransaction>{rows if lines else ""}
<ram:ApplicableHeaderTradeAgreement><ram:SellerTradeParty><ram:Name>Muster GmbH</ram:Name><ram:PostalTradeAddress><ram:PostcodeCode>10115</ram:PostcodeCode><ram:LineOne>Weg 1</ram:LineOne><ram:CityName>Berlin</ram:CityName><ram:CountryID>DE</ram:CountryID></ram:PostalTradeAddress>
<ram:SpecifiedTaxRegistration><ram:ID schemeID="FC">12/345</ram:ID></ram:SpecifiedTaxRegistration><ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">DE123456789</ram:ID></ram:SpecifiedTaxRegistration></ram:SellerTradeParty>
<ram:BuyerTradeParty><ram:Name>Πελάτης ΑΕ</ram:Name><ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">EL{CLIENT}</ram:ID></ram:SpecifiedTaxRegistration></ram:BuyerTradeParty></ram:ApplicableHeaderTradeAgreement>
<ram:ApplicableHeaderTradeSettlement><ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode><ram:SpecifiedTradeSettlementHeaderMonetarySummation>
<ram:LineTotalAmount>200.00</ram:LineTotalAmount>{allowance}<ram:TaxBasisTotalAmount>190.00</ram:TaxBasisTotalAmount><ram:TaxTotalAmount currencyID="EUR">36.10</ram:TaxTotalAmount><ram:GrandTotalAmount>{total}</ram:GrandTotalAmount><ram:DuePayableAmount>{total}</ram:DuePayableAmount>
</ram:SpecifiedTradeSettlementHeaderMonetarySummation></ram:ApplicableHeaderTradeSettlement></rsm:SupplyChainTradeTransaction></rsm:CrossIndustryInvoice>""".encode()


TEN = "<ram:AllowanceTotalAmount>10.00</ram:AllowanceTotalAmount>"
UBL = f"""<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="a" xmlns:cbc="b"><cbc:ID>N-5</cbc:ID><cbc:IssueDate>2026-12-01</cbc:IssueDate><cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode>
<cac:AccountingSupplierParty><cac:Party><cac:PartyName><cbc:Name>Shop</cbc:Name></cac:PartyName><cac:PartyTaxScheme><cbc:CompanyID>EL{SUPPLIER}</cbc:CompanyID></cac:PartyTaxScheme><cac:PartyLegalEntity><cbc:RegistrationName>Shop Α.Ε.</cbc:RegistrationName></cac:PartyLegalEntity></cac:Party></cac:AccountingSupplierParty>
<cac:TaxTotal><cbc:TaxAmount currencyID="EUR">2.40</cbc:TaxAmount></cac:TaxTotal><cac:LegalMonetaryTotal><cbc:TaxExclusiveAmount>10.00</cbc:TaxExclusiveAmount><cbc:TaxInclusiveAmount>12.40</cbc:TaxInclusiveAmount><cbc:PayableAmount>12.40</cbc:PayableAmount></cac:LegalMonetaryTotal>
<cac:InvoiceLine><cbc:ID>1</cbc:ID><cbc:InvoicedQuantity unitCode="EA">4</cbc:InvoicedQuantity><cbc:LineExtensionAmount>10.00</cbc:LineExtensionAmount><cac:Item><cbc:Name>Στυλό</cbc:Name><cac:ClassifiedTaxCategory><cbc:Percent>24</cbc:Percent></cac:ClassifiedTaxCategory></cac:Item><cac:Price><cbc:PriceAmount>2.50</cbc:PriceAmount></cac:Price></cac:InvoiceLine></Invoice>""".encode()


def with_xml(pdf, xml, name="factur-x.xml"):
    w = PdfWriter(clone_from=PdfReader(io.BytesIO(pdf)))
    w.add_attachment(name, xml)
    buf = io.BytesIO()
    w.write(buf)
    return buf.getvalue()


PAGE = book(["Muster GmbH", "Rechnung RE-2026-77", "30.11.2026", "Gesamt 226,10 EUR und noch etwas Text"])


def test_e_invoice():
    got = einvoice.read(with_xml(PAGE, cii(allowance=TEN)))
    inv = got["invoice"]
    assert got["complete"] and (inv["invoiceNumber"], inv["invoiceDate"], inv["supplierVat"], inv["clientVat"]) == ("RE-2026-77", "2026-11-30", "DE123456789", CLIENT)
    assert (inv["subtotal"], inv["vatAmount"], inv["total"]) == (190.0, 36.1, 226.1)
    assert [(i["description"], i["quantity"], i["unitPrice"], i["totalPrice"]) for i in inv["lineItems"]] == [
        ("Büro Stuhl", 1, 100, 100), ("Schrauben", 200, 0.5, 100), ("Discount on the invoice", 1, -10, -10)]
    ubl = einvoice.parse(UBL)
    assert ubl["complete"] and ubl["invoice"]["supplier"] == "Shop Α.Ε." and ubl["invoice"]["supplierVat"] == SUPPLIER and ubl["invoice"]["lineItems"][0]["vatRate"] == 24


def test_e_invoice_without_lines_or_not_usable():
    assert einvoice.parse(cii(lines=False))["complete"] is False
    assert einvoice.parse(cii())["complete"] is False                    # the lines do not add up to the net total
    bad = cii(allowance=TEN).replace(b"<rsm:Cross", b'<!DOCTYPE x [<!ENTITY a "b">]><rsm:Cross', 1)
    for xml in (bad, b"<a/>", b"no xml", b"<Invoice><ID>1</ID></Invoice>"):
        assert einvoice.parse(xml) is None
    assert einvoice.read(PAGE) is None and einvoice.read(b"no pdf") is None
    assert einvoice.read(with_xml(PAGE, b"<note/>", "note.xml")) is None


# ── Vision models ─────────────────────────────────────────────────────────────
def tokens(text, doubt):
    """Characters as tokens; those of `doubt` are improbable."""
    at = text.index(doubt)
    return [{"token": c, "logprob": math.log(0.4 if at <= i < at + len(doubt) else 0.99)} for i, c in enumerate(text)]


REPLY = json.dumps({"invoiceNumber": "A-1", "invoiceDate": "2026-11-30", "documentType": "invoice", "currency": "EUR", "issuer": {"name": "Shop", "vatNumber": SUPPLIER}, "recipient": {"name": None, "vatNumber": None},
                    "lineItems": [{"description": "a {x}", "quantity": 1, "unitPrice": 60, "totalPrice": 60}, {"description": "b", "quantity": 1, "unitPrice": 41.5, "totalPrice": 41.5}], "totals": {"subtotal": 101.5, "vat": 24.36, "total": 125.86}})


@pytest.mark.parametrize("name", ["qwen35_engine", "qwen3vl_engine"])
def test_vision_models_fill_in_a_form(monkeypatch, name):
    import importlib
    engine = importlib.import_module(name)
    asked = []

    def post(url, payload, timeout, stop=None):
        asked.append(payload)
        data = {"choices": [{"message": {"content": REPLY}, "logprobs": {"content": tokens(REPLY, "125.86")}}]}
        if "response_format" in payload and len(asked) == 1 and post.old:
            return httpx.Response(400, request=httpx.Request("POST", url), json={"error": "x"})
        return httpx.Response(200, request=httpx.Request("POST", url), json=data)
    post.old = False
    monkeypatch.setattr(engine, "_post", post)
    monkeypatch.setattr(engine, "wait_until_ready", lambda *a: True)
    got = engine.extract_invoice_from_pdf_bytes(book(head("A-1") + A))["structured"]
    assert asked[0]["response_format"]["schema"] is va.SCHEMA and asked[0]["logprobs"]
    assert got["_surety"]["total"] == 0.4 and got["_surety"]["invoiceNumber"] == 0.99 and len(got["_surety"]["lines"]) == 2
    asked.clear()
    post.old = True             # a server that does not know the form is asked again, without it
    assert engine.extract_invoice_from_pdf_bytes(book(head("A-1") + A))["structured"]["invoiceNumber"] == "A-1"
    assert len(asked) == 2 and "response_format" not in asked[1]


def test_the_form_covers_the_question():
    from qwen35_engine import _INVOICE_USER_PROMPT as q
    for part in (va.SCHEMA, va.SCHEMA["properties"]["issuer"], va.SCHEMA["properties"]["lineItems"]["items"], va.SCHEMA["properties"]["totals"]):
        assert all(f'"{k}"' in q for k in part["properties"]) and set(part["required"]) <= set(part["properties"])


# ── Proof by UID, for one page too ────────────────────────────────────────────
def test_the_uid_of_a_single_invoice():
    code = hashlib.sha1(f"{SUPPLIER}-2026-11-30-0-1.1-0-77".encode()).hexdigest().upper()
    got = ps.header_facts(book(["Προμηθευτής Α.Ε.", f"ΑΦΜ {SUPPLIER}", "Παραστατικό 77", "30/11/2026"] + A + [f"UID {code}", "ΜΑΡΚ 400016287167727"]))
    assert got["facts"] == {"source": "uid", "invoice_number": "77", "invoice_date": "2026-11-30", "supplier_vat": SUPPLIER}
    assert got["digital"] and got["mark"] == "400016287167727"
    inv = {"invoiceNumber": "11", "invoiceDate": "2026-11-30", "supplierVat": SUPPLIER, "issuer": {}, "_unsure": ["invoice_number", "supplier_name"]}
    assert rl.apply_facts(inv, got["facts"]) == ["invoice_number"] and inv["invoiceNumber"] == "77" and inv["_unsure"] == ["supplier_name"]
    keep = {"invoiceNumber": "ΤΔΑ 0077"}        # the same number with its series stays as it is printed
    rl.apply_facts(keep, got["facts"])
    assert keep["invoiceNumber"] == "ΤΔΑ 0077"
    assert ps.header_facts(b"no pdf")["facts"] == {} and ps.header_facts(book(head("A-1") + A))["facts"] == {}


# ── How likely ────────────────────────────────────────────────────────────────
TRUE = {"invoiceNumber": "A-1053", "invoiceDate": "2026-11-30", "supplier": "Προμηθευτής Α.Ε.", "supplierVat": SUPPLIER, "subtotal": 130.0, "vatAmount": 31.2, "total": 161.2,
        "lineItems": [{"description": "x", "quantity": 2, "unitPrice": 40, "totalPrice": 80}, {"description": "y", "quantity": 5, "unitPrice": 10, "totalPrice": 50}]}
TEXT = "\n".join(head("A-1053") + ["x 2 40,00 80,00", "y 5 10,00 50,00", "Καθαρή αξία 130,00", "ΦΠΑ 31,20", "Σύνολο 161,20"])


def p(inv, **k):
    got = rl.assess(inv, TEXT, TEXT, method=k.pop("method", "qwen35 vision"), digital=k.pop("digital", False), **k)
    return {f["key"]: f["p"] for f in got["fields"]}, got


def test_checks_raise_and_lower_the_chance():
    good, all_ = p(TRUE)
    assert min(good.values()) > 0.95 and 0 < all_["all"] < all_["score"] < 1
    wrong = copy.deepcopy(TRUE) | {"total": 167.2}
    bad, _ = p(wrong)
    assert max(bad["grand_total"], bad["vat_total"]) < 0.8 and bad["grand_total"] < 0.2 and bad["invoice_number"] == good["invoice_number"]
    proven, _ = p(TRUE, facts={"source": "uid", "invoice_number": "A-1053"})
    assert proven["invoice_number"] == 0.9999 and good["invoice_number"] < 0.999
    doubt, _ = p(TRUE, surety={"invoiceNumber": 0.3, "lines": [0.99, 0.2]})
    assert doubt["invoice_number"] < good["invoice_number"] and doubt["line_2"] <= doubt["line_1"]
    missing, _ = p({**TRUE, "invoiceNumber": None})
    assert missing["invoice_number"] == 0
    assert rl.summary([{"p": 0.9}, {"p": 0.8}]) == {"score": 0.85, "all": 0.7}


def test_it_never_claims_certainty():
    for method in ("supplier_template", "auto_layout_llm", "vlm qwen35", "vlm surya"):
        for digital in (True, False):
            got, _ = p(TRUE, method=method, digital=digital, known=True)
            assert max(got.values()) <= rl.CAP
