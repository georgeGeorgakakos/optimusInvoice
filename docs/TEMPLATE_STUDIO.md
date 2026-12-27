# Template Studio

[← All guides](../README.md#guides)

> The app does not understand a date, an amount or a line? See [Reading knowledge](READING_KNOWLEDGE.md).

Teach OptimusInvoice a supplier's invoice once. The next invoices from that supplier are read in under a second, without an AI model.

![Template Studio with a finished template](figures/template_studio.png)

* [When you need it](#when-you-need-it)
* [Teach a template](#teach-a-template)
* [Change it with a sentence](#change-it-with-a-sentence)
* [What happens to the next invoice](#what-happens-to-the-next-invoice)
* [Fields and columns](#fields-and-columns)
* [What the app checks, and what you must check](#what-the-app-checks-and-what-you-must-check)
* [Limits](#limits)
* [Troubleshooting](#troubleshooting)
* [How it works](#how-it-works)
* [API and settings](#api-and-settings)
* [Tests](#tests)

## When you need it

Many invoices need no template. With the **Auto** engine, a digital PDF with clear labels and totals that agree is read directly, even from a new supplier. Its page says *Read from the PDF in … s, no model*.

Teach a template when a supplier's digital invoices:

* still go to the model and take minutes, or
* are read with a wrong code, description or number.

## Teach a template

1. Open an invoice from the supplier and click **Teach layout**, or choose it in **Template Studio** (`/templates`).
2. Look at what is already placed. The studio places the fields it recognises when the invoice opens.
3. Drag what is missing from the list on the left onto its **value** on the page, not onto its label. The box snaps to the text, and the value it reads appears in the list.
4. Correct the table. Drag the edges between columns, and drag a column type onto a column to change it. The dashed line belongs just under the table's headings.
5. Watch the box at the top right. It turns green and says **No model needed** when everything is proven. Until then it lists what is missing.
6. Click **Try it on them** to read earlier invoices of this supplier without saving anything. Untick any with a wrong number or total.
7. Check the supplier's name and ΑΦΜ, then save.

![Dragging the invoice number onto the page](figures/template_studio_drag.png)

A template goes live after **3 confirmed invoices**. The ones ticked in the try-out count, so one visit can be enough. **Use it from the next invoice** starts it at once.

| To do this | Use |
|---|---|
| Place a field without dragging | Click it, then click the page. `Esc` cancels |
| Move the selected box | Drag it, or use the arrow keys (`Shift` for larger steps) |
| Remove it | `Delete` |
| Undo / redo | `Ctrl+Z` / `Ctrl+Shift+Z` |
| Start again | **Place automatically** |
| Reach totals on another page | **Last page**, above the invoice |

## Change it with a sentence

Write what to change in the bar under the page, in Greek or English:

> Το σύνολο που θέλω είναι το πληρωτέο
>
> The discount column is in euros

The local text model (Qwen2.5-3B) chooses the texts and the app moves the boxes. The changes are listed and can be undone. The page is read by your own model and is not sent anywhere.

* A value that cannot belong to the field is refused, for example a name as the date. The model can still choose a wrong value of the right kind, so check what it moved.
* It works on the CPU, so it can take a while. It answers *The model is reading an invoice now* while the queue uses it.
* **Also remember this for the supplier** adds the sentence to the *Note for the model*. The note is sent with this supplier's scans, and with any invoice the template cannot finish.

## What happens to the next invoice

```mermaid
flowchart TD
    IN(["PDF"]) --> T{"Active template for<br/>an ΑΦΜ on the page?"}
    T -->|"yes"| R["Read fields and lines<br/>with the template"]
    R --> P{"Everything proven?"}
    P -->|"yes"| DONE(["Done, no model"])
    T -->|"no"| A
    P -->|"no"| A{"Auto engine: clear labels,<br/>totals agree?"}
    A -->|"yes"| DONE
    A -->|"only the header is unclear"| Q["One short question<br/>to the text model"]
    Q -->|"answers are printed<br/>on the invoice"| DONE2(["Done"])
    A -->|"no"| M["Full extraction with the chosen engine.<br/>The text model also gets the template's note"]
    Q -->|"not enough"| M
    M --> L["Proven template lines<br/>replace the model's lines"]
    L --> DONE2
    style DONE fill:#047857,color:#fff
```

The template runs first whichever engine is chosen. Reading without a template happens only with **Auto**. Every invoice still ends in *review needed*.

The last step, where proven template lines replace the model's lines, applies to the text route (Path A). The vision engines return their own result.

## Fields and columns

**Needed** to skip the model: Invoice number · Invoice date · Net total · VAT total · Total, and the columns Description · Quantity · Unit price · Net amount. Quantity and Unit price are not needed when each line has only an amount: say so under **What one line means** ([guide](READING_KNOWLEDGE.md#say-what-one-line-means)).

| Group | Fields |
|---|---|
| Document | Series, Invoice number, Invoice date, ΜΑΡΚ, Payment method |
| Parties | Supplier name, Supplier ΑΦΜ, Customer name, Customer ΑΦΜ |
| Totals | Net total, VAT total, Total, Withholding tax, Payable, Invoice discount |
| Columns | Code, Description, Quantity, Unit, Unit price, Discount %, Discount €, Net amount, VAT %, Not used |

* Series and Invoice number are joined: `Α` and `62` become `Α 62`.
* Use **Discount €** when the column prints an amount. The app converts it to a percentage for the ERP.
* Leave **VAT %** out only when the whole invoice has one rate. The rate is then worked out from the totals.

**Use for other suppliers too** is for forms that many suppliers print, such as ΑΑΔΕ's timologio. The template is then recognised by its table headings, and the supplier's name and ΑΦΜ are read from the page, so both must be placed.

## What the app checks, and what you must check

The model is skipped only when all of these are true:

* quantity × price, less the discount, gives the net amount on every line
* the lines add up to a sum printed on the invoice, and to the net total
* net + VAT = total
* total − withholding = payable, when both are placed
* the invoice number is present and the date is a real date

Arithmetic cannot prove **names, product codes, descriptions, the ΜΑΡΚ or which number is the invoice number**. Compare those with the page when you teach a template.

## Scanned invoices

A scan is only a picture. Tesseract reads its words, and the app puts each one exactly over its printed word. After that, everything in the Studio works as with a digital PDF: dragging, automatic placement, trying it out and saving. The Studio says *This is a scan* at the top.

1. The page is straightened, and the lines of the table are removed for reading.
2. Tesseract reads it in two ways, because each one finds words that the other misses.
3. Short numbers that stand alone, such as the quantity "1", are often missed. They are enlarged and read again.
4. Amounts that don't fit are read again, and the number, date, ΑΦΜ and ΜΑΡΚ always are. When the two readings differ, the value is marked for checking.

A template works for both kinds: one that you taught on a scan reads digital invoices of the same form, and the other way round. An invoice is finished without a model only when the amounts prove it, as always.

| Test with made-up invoices as scans, 150 to 300 dpi, up to 1.5° tilted | Result |
|---|---|
| Template taught on another scan, 15 scans | 14 read without a model, 1 left to the model |
| No template, 24 scans of a new supplier | 17 complete, 6 without a certain invoice number, 1 left to the model |
| Wrong amounts or numbers accepted | None in these tests |

One page takes about 2 to 4 seconds in Docker and 3 to 10 in the desktop app. Handwriting, very pale prints and photos with folds or shadows still need a vision model, and letters in names can be wrong: compare them with the page.

## Limits

* **One template per supplier ΑΦΜ.** Confirming a different layout replaces it and starts learning again, with a new version number.
* **The ΑΦΜ must be printed as text**, unless the template is used for other suppliers.
* **Your own invoices.** The ΑΦΜ in *Corporate Details* is treated as the customer, so invoices that you issue cannot be taught.
* **At most 10 pages** per invoice.
* **Bank details are never stored** in a template, because a wrong IBAN would be repeated on every invoice.
* Other locations are offered your templates, and a person there accepts them ([guide](READING_KNOWLEDGE.md#share-it-with-other-locations)).

## Troubleshooting

| What you see | What to do |
|---|---|
| The page says *Check the columns on a supplier's invoice* | That is the old version. Run `.\deployDockerFull.ps1`, then press `Ctrl+F5` |
| *The extraction service is an older version* | The app was rebuilt but `vlm` was not. Run `.\deployDockerFull.ps1` |
| *This is a scan* | Compare the values with the page before you save |
| *No words found on this scan* | Scan it again at 300 dpi, upright |
| *The words of this scan can't be read here* | Rebuild `vlm` with `.\deployDockerFull.ps1`: it needs Tesseract with Greek |
| *Lines are ready. The model is still needed* | Place the fields in the list under the message |
| *The lines add up to …, which is not printed* | The Net amount column is on the wrong place, often on the total with VAT |
| *Quantity × price does not give the net amount* | Check the discount column (% or €) and the column edges |
| *Part of a description could not be matched to its line* | Check the Description column's edges. If they are right, this layout needs the model |
| *The PDF of this invoice is no longer stored* | Upload the invoice again |
| An active template is not used | Look for `[Template]` in `docker compose logs vlm`. It says what did not agree |

## How it works

| File | Role |
|---|---|
| `client/src/pages/TemplateStudio.tsx` | Page, invoice picker, list of templates |
| `client/src/components/studio/` | Editor: `Studio`, `Canvas`, `Palette`, and `useDraft` for undo and redo |
| `server/layoutTemplateRouter.ts` | API. Checks every confirmed invoice again on the server |
| `server/layoutTemplateDb.ts` | Storage, confirmations and versions |
| `server/python/layout_template.py` | Table: column suggestion, line reading, arithmetic check, ΑΦΜ recognition |
| `server/python/template_fields.py` | Fields: placement, labels, `read_direct()`, `read_auto()`, `ask_header()`, `assist()` |
| `server/python/layout_routes.py` | HTTP endpoints of `vlm-service` |

**Fields follow their label.** Totals move down when an invoice has more lines, so a box alone is not enough. On saving, each field remembers the printed text to its left or above it, such as `Πληρωτέο (€):`. The next invoice is searched for that text and the box moves with it. Numbers in a label are ignored, so `ΦΠΑ 24%` also matches `ΦΠΑ 13%`.

**Columns use edges, not centres**, so the first words of a long description don't slip into the code column. Descriptions can wrap below their line or be centred beside it.

**The model cannot answer freely.** A sentence is answered in JSON, limited to existing fields and to numbered texts from the page. Each choice is then checked against the kind of value the field needs.

**Storage.** One row per supplier in `supplierTemplates` (`oi_supplierTemplates` in OptimusDB). Columns, fields, labels, note and options are JSON in `layoutJson`. Positions are fractions of the page. Templates from before 24 December 2026 contain only columns and keep working for the lines.

## API and settings

| tRPC `layoutTemplates.` | Purpose |
|---|---|
| `list` | Saved templates |
| `inspect` | Page images, text blocks and automatic placement |
| `preview` | Everything the template reads on one invoice |
| `tryOut` | The same on up to 12 earlier invoices, without saving |
| `assist` | Change the template from a sentence |
| `confirm` | Check again and save |
| `setPaused` · `remove` | Pause or resume · delete |

`vlm-service` answers `POST /layout/inspect`, `/layout/read`, `/layout/try` and `/layout/assist`. Only the last one uses a model.

| Variable | Container | Default | Purpose |
|---|---|---|---|
| `TEMPLATE_MIN_CONFIRMATIONS` | app | `3` | Confirmed invoices before a template goes live |
| `AUTO_READ` | vlm | `1` | Read clear digital invoices without a template or model. `0` = always use the model |

Neither is in `docker-compose.yml`. To change one, add it under `environment:` of that service.

## Tests

```powershell
pip install pytest pdfplumber reportlab
pytest server/python/test_layout_template.py server/python/test_template_fields.py    # 42 tests
pnpm test:optimusdb                                                                    # includes layoutTemplates.test.ts
```

The Python tests generate their own Greek invoices, including the style of the timologio form. The model's answers in them are written by hand. How well Qwen2.5-3B understands your sentences has to be tried on a real installation.

## The confirm button is grey

| At the top it says | What to do |
|---|---|
| No lines found under the headings | Press **Place automatically**, or write "Find the table again" under the page. By hand: drag the dashed line between the headings and the first line, then the column edges |
| Quantity × price does not give the net amount | A column has the wrong type, often the price before the discount |
| The lines add up to …, which is not printed | A line is missing, or the net column stands over another amount |

Also check **Supplier ΑΦΜ**. Your own ΑΦΜ is on every invoice you receive, and the page warns when it is chosen.

## Needs your action

The Processing Queue lists every invoice that waits for a person, with what was found, what is missing, and one next step.

| Mark | Meaning |
|---|---|
| Stopped | Someone pressed Stop. The values that can be read without a model are shown |
| Failed | The reading, or the posting to the ERP, failed. The reason is on the card |
| To complete | A value is missing, has no clear label, or the amounts do not agree |
| Products to choose | Everything was read, but a line has no ERP product |
| Waiting for approval | Everything is ready |

**Fix in Template Studio** opens the invoice there. When you confirm it with all needed fields placed, that invoice is read again with your template at once, also when the template is still learning. Scans cannot be fixed there: they need an engine that reads pictures.

## Stop

**Stop** is on each invoice in the queue and on the invoice page. **Stop all** also empties the queue. It works with every engine: the app closes the connection, and the engine ends at its next step. If a Qwen2.5-VL, Gemma, MinerU or PaddleOCR container does not react within 30 seconds (`STOP_GRACE`), it restarts itself, and Docker brings it back. An invoice that was already read keeps its earlier values.

## Invoices from abroad

- **Dates** can have the month in words, in English or Greek: `November 30, 2026`, `30 Νοεμβρίου 2026`.
- **VAT numbers** of EU countries, the UK and Switzerland are recognised, also with letters: `IE4276970QH`. Choose the supplier's one, not your own ΑΦΜ.
- **No VAT total** (reverse charge): leave the field empty. It is read as 0 when the net total and the total are the same and no line has VAT.
- **A supplier that prints no VAT number** is recognised by another text, such as its website. Place **Supplier ΑΦΜ** on it.
- **Another date or number format**, such as `30. Dezember 2026` or `2'600.00`: select the field, and the app asks what it means. See [Reading knowledge](READING_KNOWLEDGE.md).
