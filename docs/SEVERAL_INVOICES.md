# Several invoices in one PDF

[← All guides](../README.md#guides)

Scan a pile of invoices into one PDF and upload it. The app finds where each invoice starts, and each one appears separately on the **Invoices** page. An invoice can have one page or many.

![One upload, two invoices](figures/split_list.png)

* [What you see](#what-you-see)
* [How the app decides](#how-the-app-decides)
* [When the signs disagree](#when-the-signs-disagree)
* [Correct it](#correct-it)
* [Codes that prove the invoice](#codes-that-prove-the-invoice)
* [Scans with useless hidden text](#scans-with-useless-hidden-text)
* [Invoices with several pages](#invoices-with-several-pages)
* [How it works](#how-it-works)
* [Settings](#settings)
* [Limits](#limits)
* [Troubleshooting](#troubleshooting)
* [Tests](#tests)

## What you see

1. Upload the PDF as usual.
2. After a few seconds, the other invoices appear in the list. Each one has a label such as **Page 3 of 3** or **Pages 1-2 of 3**, and is read on its own.
3. A notification says how many were found.

The app assumes that **each page belongs to one invoice**. Several receipts on one page are not separated.

## How the app decides

For each page there is one question: *does a new invoice start here, or does the previous one continue?* The page is compared with the invoice before it.

| Sign | Same on both | Different |
|---|---|---|
| **UID**, the 40-character myDATA code | Continues, whatever the other signs say | New |
| **ΜΑΡΚ**, 15 digits | Continues | New |
| **QR code** of an e-invoicing service | Continues | New |
| **Page mark**: "Σελίδα 2 από 3", "Page 2 of 3", "Seite 2 von 3" | Continues when it follows the page before | "Page 1 of …" is new |
| **Carried forward**: "Εις μεταφορά", "Übertrag", "A riportare" | Continues | |
| **Invoice number** | Continues | New |
| **Supplier's VAT number** | Says nothing | New |

If a page has none of these, the app looks at hints: is the previous invoice finished (net + VAT = total), and does this page have a title, a date or a total of its own?

**It works for invoices from any country.** UID and ΜΑΡΚ exist only in Greece. Page marks, invoice numbers, VAT numbers and totals are recognised on English, German, French, Italian, Spanish, Polish and other invoices. Labels and date formats that you taught in [Template Studio](READING_KNOWLEDGE.md) are used too.

**A missing sign proves nothing.** Only two values that were both read are compared.

**A page without anything of an invoice**, such as a blank back or terms and conditions, stays with the invoice before it.

## When the signs disagree

Then the app makes a **separate invoice** and marks it with **check the pages**. One invoice too many is easy to see and to join. A lost invoice is not noticed.

The same happens when a page of a scan cannot be read.

## Correct it

Open the invoice. The box shows its pages and the reason.

![The pages of an invoice](figures/split_card.png)

| Button | What it does |
|---|---|
| **Join with the previous invoice** | Adds these pages to the invoice before, and removes this one |
| **A new invoice starts on page …** | Splits this invoice in two |

The invoices are then read again. The uploaded file is always kept, so you can change your mind. This is not possible while an invoice is being read, or after it was approved.

## Codes that prove the invoice

The UID is not a random number. It is calculated (SHA-1) from the supplier's ΑΦΜ, the date, the branch, the type, the series and the number. The app calculates it again from what it read:

* **It matches:** ΑΦΜ, date and number are certain. They replace what a model reads later, and the number is shown in the list at once.
* **The number could not be read:** the app tries the numbers from 1 to 29,999. Only the right one gives the printed code.

Example, from a real scan: a card receipt covered the supplier on the invoice. The QR code gave the ΑΦΜ, and the UID confirmed the number and the date.

Not every invoice prints its UID, and some use a series or branch that the app does not try. Then nothing is proven, and a person checks the header as before.

## Scans with useless hidden text

Scanning apps put invisible text under the picture. Some of them do not know Greek, and write `TIMOAOrIO` for `ΤΙΜΟΛΟΓΙΟ`. The app used to take such a scan for a digital PDF and read the wrong text.

Now that text is removed when a picture covers the page, the text has no Greek, and it has no usual invoice words of another language either. The page is then read as a scan. This also applies to files with one page.

## Invoices with several pages

| Reader | Pages |
|---|---|
| Templates and the page layout | All, up to 10 |
| MinerU, Surya, PaddleOCR | All, up to 10 |
| Qwen3.5-4B, Qwen3-VL-8B | All with something of the invoice on them, up to 6. One page at a time: the header comes from the first page, the totals from the last, the lines from all |
| Gemma | The first page only |

Each page of a scan takes a vision model several minutes on a computer without a graphics card.

## How it works

```mermaid
flowchart TD
    U[Upload] --> S["splitIfNeeded()"]
    W[Queue worker takes the invoice] --> S
    S -->|"POST /layout/split"| E["evidence(): what is on each page"]
    E --> T{Text on the page?}
    T -- yes --> D
    T -- no, a scan --> O[Tesseract, 1 to 3 seconds] --> D
    Q[QR codes] --> D["decide(): new, or continues"]
    D --> P["prove(): calculate the UID"]
    P --> C["cut(): one PDF for each invoice"]
    C --> R1[First invoice: the uploaded row]
    C --> R2[Each other one: a new row in the queue]
```

| File | What it does |
|---|---|
| `server/python/page_splitter.py` | Signs, decision, proof, cutting, removing useless text, merging pages |
| `server/python/layout_routes.py` | `POST /layout/split` and `/layout/cut` |
| `server/splitInvoices.ts` | New rows, joining and splitting by hand |
| `client/src/components/PagesCard.tsx` | The box on the invoice |

| You do | App (tRPC) | Reading service |
|---|---|---|
| Upload | `invoices.upload` | `/layout/split` |
| Open an invoice | `invoices.pages` | – |
| Join | `invoices.joinPrevious` | `/layout/cut` |
| Split | `invoices.splitBefore` | `/layout/cut` |

New columns in `invoices`: `sourceFileKey` (the uploaded file), `sourcePages` (`1` or `2-3`) and `splitInfo` (reason, certain or not, proven values). The app adds them when it starts.

The text that Tesseract reads is used only for the signs. Product lines of a scan are still read by MinerU, Surya or a vision model, because light OCR is not good enough for them.

## Settings

| Setting | Where | Default | Meaning |
|---|---|---|---|
| `SPLIT_PDF` | app | on | `off` reads every PDF as one invoice |
| `SPLIT_MAX_PAGES` | vlm | `60` | A longer file is not divided |
| `SPLIT_DPI` | vlm | `250` | Sharpness for Tesseract |
| `VISION_MAX_PAGES` | vlm | `6` | Pages of one invoice that Qwen reads |
| `VLM_TIMEOUT` | app | `2400000` | Longest reading of one invoice, in milliseconds (40 minutes) |

## Limits

* **The pages of an invoice must follow each other** in the file.
* **A copy** of an invoice with the same UID or number stays with the first one, so its lines can appear twice. Leave copies out of the scan.
* **The desktop app has no Tesseract.** It uses the text and the QR codes. A scanned page without a readable code becomes a separate invoice, marked for checking. If Tesseract with Greek (`ell`) is installed on the computer, it is used.
* **Handwriting and very pale prints** give no signs.

## Troubleshooting

| You see | Do this |
|---|---|
| Still one invoice | Rebuild both containers: `docker compose up -d --build app vlm`. Then press **Reprocess** on the invoice: it is divided then |
| Every page became an invoice | The pages have no page marks and no repeated number. Join them. The reason is on the invoice |
| "The page could not be read" | Check in the log whether Tesseract is there: `docker compose exec vlm tesseract --list-langs` must show `ell` |
| QR codes are not used | `docker compose exec vlm python -c "import zxingcpp"` must not give an error |

The log shows every decision: `docker compose logs vlm | grep "\[Split\]"`.

## Tests

```bash
pytest server/python/test_page_splitter.py
npx vitest run --config vitest.optimusdb.config.ts server/splitInvoices.test.ts
```
