"""Due dates and supplier statements, read from real PDFs that are made here."""
import io

import pdfplumber
import pytest
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

import payment_terms as pt

FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
pdfmetrics.registerFont(TTFont("D", FONT))


def pdf(*texts, right=()):
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=(595, 842))
    c.setFont("D", 9)
    for x, y, t in texts:
        c.drawString(x, 842 - y, t)
    for x, y, t in right:
        c.drawRightString(x, 842 - y, t)
    c.save()
    return pdfplumber.open(io.BytesIO(buf.getvalue()))


def due(*texts, issued="2026-11-30"):
    r = pt.due_date(pdf(*texts), issued)
    return r["date"], r["days"]


@pytest.mark.parametrize("label", ["Ημερομηνία πληρωμής:", "Ημ/νία λήξης πληρωμής", "Πληρωτέο έως", "Προθεσμία πληρωμής:", "Due date", "Payment due", "Λήξη:", "Ημερομηνία λήξης", "Ημ. εξόφλησης"])
def test_a_printed_date(label):
    assert due((40, 60, "Ημερομηνία"), (150, 60, "30/11/2026"), (40, 80, label), (200, 80, "30/12/2026")) == ("2026-12-30", None)


def test_date_in_the_same_text_and_below():
    assert due((40, 80, "Πληρωτέο έως 30/12/2026")) == ("2026-12-30", None)
    assert due((40, 80, "Αριθμός"), (140, 80, "Ημερομηνία"), (260, 80, "Ημερομηνία λήξης"), (40, 95, "62"), (140, 95, "30/11/2026"), (260, 95, "14/01/2027")) == ("2027-01-14", None)


def test_the_best_before_date_of_a_product_is_not_a_due_date():
    head = ((40, 200, "Περιγραφή"), (200, 200, "Λήξη"), (300, 200, "Ποσότητα"), (400, 200, "Αξία"), (40, 215, "Γάλα"), (200, 215, "20/12/2026"), (300, 215, "10"), (400, 215, "12,00"))
    assert due(*head) == (None, None)
    assert due((40, 60, "Παρτίδα 44"), (200, 60, "Ημ. λήξης"), (300, 60, "20/12/2026")) == (None, None)


def test_impossible_dates_are_left_out():
    assert due((40, 80, "Due date"), (200, 80, "01/01/2025")) == (None, None)


@pytest.mark.parametrize("text,days", [("Πίστωση 30 ημερών", 30), ("Τρόπος πληρωμής: Επί πιστώσει 60 ημέρες", 60), ("Payment terms: net 30", 30), ("Payable within 14 days", 14), ("30 ημέρες πίστωση", 30), ("Τρόπος πληρωμής: Μετρητά", 0), ("Τρόπος πληρωμής: Κατάθεση σε τράπεζα", None),
                                       ("Net 1100", None), ("Παράδοση σε 5 ημέρες", None), ("Net total 30", None)])
def test_terms(text, days):
    assert due((40, 80, text)) == (None, days)


ROWS = [("01/11/2026", "Από μεταφορά", "", "", "50,00"), ("05/11/2026", "ΤΙΜ Α58", "620,00", "", "670,00"), ("30/11/2026", "Τιμολόγιο πώλησης Α 62", "1.364,00", "", "2.034,00"), ("10/12/2026", "Είσπραξη 991", "", "620,00", "1.414,00")]


def sheet(names, rows=ROWS):
    left, right = [(40, 100, names[0]), (120, 100, names[1])], [(390, 100, names[2]), (470, 100, names[3]), (550, 100, names[4])]
    for i, r in enumerate(rows):
        y = 118 + 14 * i
        left += [(40, y, r[0]), (120, y, r[1])]
        right += [(x, y, v) for x, v in zip((390, 470, 550), r[2:]) if v]
    y = 130 + 14 * len(rows)
    left.append((40, y, "Σύνολα"))
    right += [(390, y, "1.984,00"), (470, y, "620,00")]
    return pdf(*left, right=right)


@pytest.mark.parametrize("names", [("Ημερομηνία", "Παραστατικό", "Χρέωση", "Πίστωση", "Υπόλοιπο"), ("Date", "Document", "Debit", "Credit", "Balance")])
def test_a_statement(names):
    r = pt.statement(sheet(names))["rows"]
    assert [(x["date"], x["document"], x["debit"], x["credit"], x["balance"]) for x in r] == [
        (None, "Από μεταφορά", 50.0, 0.0, 50.0), ("2026-11-05", "ΤΙΜ Α58", 620.0, 0.0, 670.0),
        ("2026-11-30", "Τιμολόγιο πώλησης Α 62", 1364.0, 0.0, 2034.0), ("2026-12-10", "Είσπραξη 991", 0.0, 620.0, 1414.0)]


def test_other_pdfs_are_refused_with_a_reason():
    with pytest.raises(ValueError, match="Χρέωση"):
        pt.statement(pdf((40, 40, "Τιμολόγιο 62")))
    with pytest.raises(ValueError, match="scan"):
        pt.statement(pdf())
