"""
pdf2image.py — page pictures for the desktop app, without Poppler

Same call as the pdf2image package, done with PDFium, which pdfplumber already
brings along on Windows and Linux.
"""
import pypdfium2 as pdfium


def convert_from_bytes(pdf_file, dpi=200, first_page=None, last_page=None, **_):
    pdf = pdfium.PdfDocument(pdf_file)
    try:
        last = min(last_page or len(pdf), len(pdf))
        return [pdf[i].render(scale=dpi / 72).to_pil().convert("RGB") for i in range((first_page or 1) - 1, last)]
    finally:
        pdf.close()
