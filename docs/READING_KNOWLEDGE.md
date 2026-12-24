# Reading knowledge: teach the app what an invoice means

[← All guides](../README.md#guides)

When the app does not understand a date, an amount, a VAT number or a line, it asks a person what it means and remembers the answer. The next invoices use that answer without an AI model.

* [What the app can learn](#what-the-app-can-learn)
* [Teach a date, an amount or a supplier](#teach-a-date-an-amount-or-a-supplier)
* [Say what one line means](#say-what-one-line-means)
* [Let a model suggest the fields](#let-a-model-suggest-the-fields)
* [See how an invoice was read](#see-how-an-invoice-was-read)
* [Manage the knowledge](#manage-the-knowledge)
* [Share it with other locations](#share-it-with-other-locations)
* [How it works](#how-it-works)
* [What calls what](#what-calls-what)
* [Where it is stored](#where-it-is-stored)
* [Settings](#settings)
* [Limits](#limits)
* [Troubleshooting](#troubleshooting)
* [Tests](#tests)

## What the app can learn

| What | Example | How it is learned |
|---|---|---|
| **Date** | "30. Dezember 2026" is 30/12/2026, and "dezember" is month 12 | You choose the date |
| **Number** | In "2'600.00" the `'` separates thousands and the `.` starts the decimals | You type the amount |
| **Supplier** | "www.sample-shop.example" identifies this supplier | You confirm the text, with or without a VAT number |
| **Label** | "Nettobetrag" means Net total | By itself, when you confirm a template |
| **Column** | The heading "Menge" is the column quantity | By itself, when you confirm a template |
| **Line meaning** | Each line has only an amount, and VAT is included | You choose one of four. It is saved in the supplier's template |

A **template** says *where* a value is printed. **Knowledge** says *what the printed text means*. A template belongs to one supplier. Knowledge can be used for all of them.

## Teach a date, an amount or a supplier

1. Open the invoice in **Template Studio**.
2. Drag the field onto the right text, for example **Net total** onto `2'600.00`.
3. If the app does not understand the text, select the field. The panel on the right asks what it means.
4. Give the answer and press **Remember**.

![The app asks which amount is printed](figures/reading_teach.png)

The page is read again at once with the new knowledge. Every other text in the same format is then understood too: one amount is enough for the whole invoice.

**The answer must match the printed text.** If you type `26` for `2'600.00`, the app refuses it and says why. A typing mistake is not remembered.

**A value was understood, but wrongly?** Select the field and press **This value is wrong**. This happens with American dates: `11/05/2026` can be 5 November or 11 May.

**A supplier without a VAT number.** Place **Supplier ΑΦΜ** on a text that the supplier prints on every invoice, such as its website or full name (6 to 80 characters). Leave the box empty. The app creates an internal number that starts with `ID` and recognises the supplier by the text.

> The internal `ID…` number is not a VAT number. If your ERP needs one, type it on the invoice before you approve it.

## Say what one line means

The panel **What one line means** tries four possibilities on the invoice in front of you, and shows the first line as each one would read it.

| Choice | The line prints | The app calculates |
|---|---|---|
| **Quantity × price = net amount** | `2 × 100,00 = 200,00` | Nothing. This is the normal case |
| **Only a net amount** | `Internet connection  30,00` | Quantity 1, price 30,00 |
| **Quantity × price, VAT included** | `1 × 124,00 = 124,00` | Net 100,00, VAT 24% |
| **Only an amount, VAT included** | `Lunch  12,40` | Quantity 1, net 10,00, VAT 24% |

A green line, **The whole invoice agrees**, means that the lines, net total, VAT and total fit together. If one choice fits and another is selected, a button offers the one that fits.

The choice is saved with the template when you press **Confirm this invoice**.

When prices include VAT, the net of each line is rounded to cents. A cent that is left over goes to the line that was rounded the most, so the lines always add up to the printed net total.

**A discount on the whole invoice** has its own field, **Invoice discount**. The app spreads it over the lines in proportion to their amounts.

**Without a template**, an invoice with one of the last three meanings is still read. It waits under **Needs your action** with the note *Say once what a line means*, because the numbers can agree while the meaning is another one.

## Let a model suggest the fields

Under **Ask a model**, press **Suggest fields**. A model on this computer looks at the page and points at the texts. You see its list, untick what is wrong, and press **Place the ticked ones**.

* The model answers only with the **numbers of printed texts**, for example "text 14 is the net total". It cannot write a value, so it cannot invent one.
* Nothing is saved until you confirm the template, and the invoice's own numbers still have to agree.
* Fields that the app already reads are not ticked.
* A text that the app does not know yet is marked *not known yet, you can teach it*. Place it, then teach it as above.
* The table is only suggested when the app cannot find a table whose numbers agree.

It takes minutes on a computer without a graphics card. You can continue working and come back, or press **Stop**. An invoice that is being read at that moment goes first.

Models, in this order:

| Model | Runs when |
|---|---|
| Qwen3.5-4B | The `qwen35` container or the desktop add-on is running |
| Qwen3-VL-8B | The `qwen3vl` container or the desktop add-on is running |
| The text model | Neither of the two is running. It sees the texts and their positions, not the picture |

## See how an invoice was read

Each invoice has a box **How it was read**, with:

* **Template:** the template's name, or *None, from the page itself*
* **What one line means:** one of the four meanings
* **Knowledge used:** every sentence that was needed, for example *"30. Dezember 2026" is 30/12/2026*

If a value on the invoice is wrong, look here first. It shows what to correct or switch off.

The box appears for digital invoices that were read from the page or with a template. An invoice that a model read in full does not have it.

## Manage the knowledge

Open **Knowledge Base → Reading**.

![The Reading tab](figures/reading_knowledge.png)

| Action | What it does |
|---|---|
| **Use for all** | Uses the entry for every supplier, new ones too |
| **Only its supplier** | Takes that back |
| **On / off** | Stops using the entry, and keeps it |
| **Delete** | Forgets it. The next invoice that needs it asks again |

New knowledge is used **only for the supplier it was taught for**. When the same entry has been confirmed for **3 suppliers**, the page suggests using it for all. The app never does this by itself.

Be careful with dates and **Use for all**. If one American supplier prints `11/05/2026` for 5 November, using that for all would swap day and month at your Greek suppliers. Month names and labels are safe.

## Share it with other locations

Locations that are connected through OptimusDB ([README §2.6](../README.md#26-sharing-approved-invoices-between-locations)) offer each other what they taught. No setting is needed besides `SITE_ID`.

![What another location taught](figures/reading_offers.png)

1. Athens teaches a supplier.
2. OptimusDB copies the knowledge and the template to Patra.
3. In Patra it appears under **Knowledge Base → Reading → From other locations**. In Template Studio, a banner says that Athens already taught this supplier.
4. A person in Patra accepts it. Only then is it used there.

| Shared | Not shared |
|---|---|
| Dates, numbers, labels, columns, supplier texts | Your note for the model |
| Templates: columns, fields, line meaning | The supplier's address |
| Supplier names and VAT numbers | The field with the customer's name |
| | The invoices that a template was confirmed on |

* A template that is **Active** at the other location is used from the next invoice after you accept it. One that is still **Learning** there needs your own confirmations too.
* An offer never replaces a template that you already have.
* What you accept keeps the name of its location, and is not sent on as your own.
* Changes do not follow. If Athens later corrects or deletes an entry, your accepted copy stays. Delete yours and accept again.

## How it works

```mermaid
flowchart TD
    A[New digital invoice] --> B[App sends the PDF, templates and knowledge]
    B --> C{Template for this supplier?}
    C -- yes --> D[Read with the template]
    C -- no --> E[Find table and fields on the page]
    K[(Knowledge)] -. dates, numbers, labels, columns, supplier texts .-> D
    K -.-> E
    D --> F{Do the numbers agree?}
    E --> F
    F -- yes --> G[Invoice read, no model]
    F -- no --> H[A model reads it]
    G --> I[How it was read]
    H --> J[Something is still missing]
    J --> T[Template Studio: a person explains]
    M[Ask a model: suggestions] -.-> T
    T --> K
    T --> L[(Template)]
    L --> C
    K <-. offered, a person accepts .-> O[(Other locations)]
```

1. The app sends all active entries with every request. The reading service stores nothing.
2. The service looks for the supplier's VAT number, or a text that identifies the supplier, in the PDF.
3. It takes the entries for that supplier and the entries for all, and uses them for this invoice only.
4. It returns the numbers of the entries it used. The app counts them (**Times used**) and shows them on the invoice.

Taught knowledge comes before the built-in rules. If the two disagree about a date, the taught one wins.

**The example becomes a rule.** You do not write a pattern. From `30. Dezember 2026` and the date 30/12/2026, the app finds the order (day, month, year), the separators, and that *dezember* is month 12. If day and month are the same number, such as `11/11/2026`, the order cannot be known, and the app asks for another invoice.

## What calls what

| You do | App (tRPC) | Reading service | Result |
|---|---|---|---|
| Press **Remember** | `readingKnowledge.teach` | `POST /layout/teach` | New row in `readingKnowledge` |
| Look at **What one line means** | `layoutTemplates.meanings` | `POST /layout/meanings` | The four possibilities, tried |
| Press **Suggest fields** | `layoutTemplates.suggest` | `POST /layout/suggest` | A job starts |
| Wait for it | `layoutTemplates.suggestState` | `POST /layout/suggest/state` | State, every 2 seconds |
| Press **Stop** | `layoutTemplates.suggestStop` | `POST /layout/suggest/stop` | The job ends |
| Press **Confirm this invoice** | `layoutTemplates.confirm` | `POST /layout/read` | Template saved, new labels and columns remembered |
| Open the **Reading** tab | `readingKnowledge.list`, `.offers` | – | Entries and offers |
| Switch, **Use for all** | `readingKnowledge.change` | – | Row changed |
| Delete | `readingKnowledge.forget` | – | Row deleted, and marked as deleted for the others |
| Accept an offer | `readingKnowledge.accept` | – | Local copy |
| Process an invoice | queue worker | `POST /extract-pdf` with the form field `knowledge` | Entries used are counted |

| File | What it does |
|---|---|
| `server/python/reading_knowledge.py` | Turns an example into a rule, and applies the rules |
| `server/python/layout_template.py` | Line meanings, VAT included, invoice discount |
| `server/python/template_fields.py` | Tries the four meanings, finds new labels |
| `server/python/layout_suggest.py` | Suggestions of a model |
| `server/python/layout_routes.py` | The `/layout/…` calls |
| `server/knowledgeDb.ts` · `server/knowledgeRouter.ts` | Storage and API |
| `server/sharedKnowledge.ts` | Offers between locations |
| `shared/lineMeaning.ts` | Names of the line meanings |
| `client/src/components/studio/Teach.tsx` | The three panels in Template Studio |
| `client/src/components/ReadingKnowledge.tsx` | The Reading tab, and **How it was read** |

`vlm-service/` holds copies of the Python files. After a change in `server/python/`, copy the file there and rebuild the `vlm` container.

## Where it is stored

**Table `readingKnowledge`** (`oi_readingKnowledge` in OptimusDB). The app creates it when it starts.

| Column | Content |
|---|---|
| `kind` | `date`, `money`, `supplier`, `word` (label) or `heading` (column) |
| `entryKey` | The printed text, or the shape of the date or number |
| `valueJson` | What it means |
| `says` | The sentence shown on the page |
| `usedForSuppliers` | The suppliers it was confirmed for |
| `forAll` | 1 when it is used for every supplier |
| `status` | `active` or `off` |
| `source` | `person`, or the name of the location it came from |
| `usageCount`, `lastUsed` | How often and when it was used |

The line meaning is part of the template, in `supplierTemplates`.

**Shared store `oi_reading_knowledge`:** documents that OptimusDB copies to the connected nodes. `_id` starts with the `SITE_ID`, then `:e:` for an entry or `:t:` for a template. The app checks every document from another location, and skips one that does not have the expected form.

## Settings

| Setting | Default | Meaning |
|---|---|---|
| `SUGGEST_DPI` | `110` | Sharpness of the picture for the suggesting model. Higher is slower. To change it, add it to the `environment` of the `vlm` service |
| `SITE_ID`, `SITE_NAME` | – | This location. Without `SITE_ID` nothing is shared |
| `SHARE_SYNC_MS` | `30000` | Time between attempts to send |
| `PROMOTE_AT` | `3` | Suppliers before **Use for all** is suggested. A constant in `server/knowledgeDb.ts` |

## Limits

* **Digital PDFs only.** Scans and photos have no text positions, so teaching does not apply. A model reads them.
* **Agreeing numbers do not prove names.** The number, the date and the names must be checked by eye.
* **One meaning per template.** A supplier that prints some invoices with VAT and others without needs a check each time.
* **Several VAT rates with VAT-included prices** need a VAT % column. Without it the app cannot know the net of each line.
* **Currency** is not converted.
* The suggestions were tested with a stand-in model, not with the real Qwen models. How often a real model points at the right text is not measured yet.

## Troubleshooting

| You see | Do this |
|---|---|
| *… does not match the printed text* | The answer and the text are different values. Check the typed number, or whether the field covers the whole text |
| *Day and month are the same number here* | Teach the date on an invoice from another day |
| *First say who the supplier is* | Place **Supplier ΑΦΜ** first |
| *No model is running* | Start the `qwen35` container, or open **Add-ons** in the desktop app. You can always place the fields by hand |
| Every line meaning says that the lines do not add up | Look at the columns and the dashed line above the first row. A column is probably on the wrong place, or an amount is not understood yet |
| Taught, but the next invoice asks again | Check in the Reading tab that the entry is on and shows this supplier. If the supplier's number is read differently, use the text on that invoice too |
| Dates of other suppliers are suddenly wrong | A date entry is used for all. Press **Only its supplier** |
| Nothing under **From other locations** | Check **Locations**: both must be connected. Each location needs its own `SITE_ID` |

Logs: `docker compose logs vlm | grep -E "\[Auto\]|\[Template\]|\[Suggest\]"` and `docker compose logs app | grep "\[Knowledge\]"`.

## Tests

```bash
pytest server/python/test_knowledge.py        # teaching, line meanings, suggestions
npx vitest run --config vitest.optimusdb.config.ts server/readingKnowledge.test.ts   # storage and sharing between two mock nodes
```
