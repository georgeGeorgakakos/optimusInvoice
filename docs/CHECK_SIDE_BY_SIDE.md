# Check side by side

[← All guides](../README.md#guides)

The PDF on the left, the values on the right. Choose a value, and its place on the page is marked. Most invoices can be checked with the Enter key alone.

![Page and values](figures/check_side.png)

## How to check

Open an invoice and choose **Check side by side**. Or open **Accuracy** and choose **Check a random invoice**: after saving, the next one comes by itself.

| Key | What it does |
|---|---|
| **Enter** | This value is right. Goes to the next one. When all are checked, it saves |
| **E** | Correct it. Enter confirms the new value |
| **X** | It is wrong, but you don't know the right value |
| **S** or **↓** | Later |
| **↑** | Back |

* **The orange frame** is the most likely place. Dashed frames show where the same value is printed again.
* **No frame** means that the value is not printed in this form. Look twice.
* **Lines** can be corrected, too: quantity, price and amount. The VAT of the line is calculated again.
* **Missing lines:** type how many lines of the PDF are not in the list.

Say what the app **read**, right or wrong. Only honest answers make the numbers useful. For this reason the page doesn't show how sure the app is.

An approved invoice can be checked, but its values can't be changed.

## What your check is used for

| Where | What |
|---|---|
| The invoice | Corrected values are saved |
| [Accuracy](ACCURACY.md) | The measured accuracy, and better estimates for new invoices |
| [Test bench](TEST_BENCH.md) | The right values that every engine is compared with |

## How the places are found

`locate.py` looks the values up in the reading service. No AI model is used.

* **Digital PDF:** the file holds the position of every word.
* **Scan:** Tesseract finds the words and their positions. On a bad scan some values have no frame.
* An amount can be printed several times. The place beside its usual label comes first, and for totals the lowest one on the page.
* The first 10 pages are shown.

API: `accuracy.pages` (pictures and places), `accuracy.check` (saves). Tests: `server/python/test_side_and_bench.py`.
