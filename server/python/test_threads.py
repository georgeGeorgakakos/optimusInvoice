"""
Several invoices at a time. PDFium ends the program when two threads use it together, so this runs in its own.

Run:  pytest server/python/test_threads.py
"""
import subprocess
import sys
from pathlib import Path

WORK = """
import sys; sys.dont_write_bytecode = True
from concurrent.futures import ThreadPoolExecutor
import pdfplumber, io
import page_splitter as ps, einvoice
from test_template_fields import form
pdfs = [form()[0] + b"\\n%%%d" % n for n in range(6)]
def one(n):
    data = pdfs[n % 6]
    ps.header_facts(data, []); ps.split(data, []); einvoice.read(data)
    with pdfplumber.open(io.BytesIO(data)) as pdf:
        return pdf.pages[0].to_image(resolution=150).original.size
with ThreadPoolExecutor(8) as pool:
    assert len(set(pool.map(one, range(64)))) == 1
print("fine")
"""


def test_pages_are_drawn_in_turn():
    here = Path(__file__).parent
    done = subprocess.run([sys.executable, "-c", WORK], cwd=here, capture_output=True, text=True, timeout=240)
    assert done.returncode == 0 and "fine" in done.stdout, done.stderr[-800:]
