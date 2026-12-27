# Accuracy

[← All guides](../README.md#guides)

How likely is it that a value was read right? This guide explains the percentage on each invoice, and how the **Accuracy** page measures what is really true.

![The evidence for each value](figures/accuracy_invoice.png)

* [Where the 90% came from](#where-the-90-came-from)
* [Chance, confidence and accuracy](#chance-confidence-and-accuracy)
* [What a model says about itself](#what-a-model-says-about-itself)
* [The same algorithm for every model](#the-same-algorithm-for-every-model)
* [What was added on top of the models](#what-was-added-on-top-of-the-models)
* [How the chance is calculated](#how-the-chance-is-calculated)
* [The checks](#the-checks)
* [An example](#an-example)
* [It learns from your checks](#it-learns-from-your-checks)
* [Measuring the real accuracy](#measuring-the-real-accuracy)
* [Fewer mistakes in the first place](#fewer-mistakes-in-the-first-place)
* [What is new, and what comes from papers](#what-is-new-and-what-comes-from-papers)
* [A first experiment](#a-first-experiment)
* [Limits](#limits)
* [Settings, API and storage](#settings-api-and-storage)
* [Troubleshooting](#troubleshooting)
* [Tests](#tests)

## Where the 90% came from

It was not an accuracy. `semantic_extractor.py` added points for what it had **found**:

| | Points |
|---|---|
| Start | 80 |
| At least one line | + 10 |
| A total | + 5 |
| A supplier name | + 3 |
| A customer name | + 2 |

**90 is 80 + 10: "lines were found".** A wrong total gave the same points as a right one. Other ways of reading had a fixed number: 100 for a template, 95 for the page layout, 70 when nothing was said.

The formula still exists inside the reading service, where it only decides whether a second engine tries. The app no longer shows it.

The **match %** beside a line is something else: how well the line fits a product of your ERP list. It has not changed, and 90 is also the limit for accepting a product automatically.

## Chance, confidence and accuracy

| Word | Who produces it | What it says | Example |
|---|---|---|---|
| **Model confidence** | The model | How sure the model is of its own text | "I am 98% sure" |
| **Chance** | The app, from its checks | How likely this value is right | Net + VAT is not the total, so the chance is low |
| **Expected** | The app | The average chance: which share of the values is probably right | "99.0% of the values are expected to be right" |
| **Accuracy** | A person, with the PDF | Which share **was** right | 17 of 18 values: 94.4% |

* **Confidence is an opinion, chance is a judgement from evidence.** A model that misreads a digit can still say 98%. The chance drops, because the sums no longer fit.
* **Only accuracy is measured.** No model can give it, because no model has the right answers.
* **A good chance can be tested:** of 100 values with a chance of 90%, about 90 should be right. The Accuracy page shows whether that is so.

Two other numbers look similar:

| You see | Meaning |
|---|---|
| **Match %** beside a line | How well the line fits a product of your ERP list. Not about reading |
| **"With 95% confidence between 62.9% and 99.4%"** | The margin of the measured accuracy. It gets narrower with more checked invoices |

For a paper, these words avoid confusion: *model confidence*, *estimated probability of correctness*, *accuracy*, and *confidence interval*.

## What a model says about itself

A model writes one small piece of text, a **token**, at a time. For each one it calculates how probable the possible next pieces are. Reading the total 1.364,00, it comes to the "6":

| Possible next piece | Probability |
|---|---|
| 6 | 55% |
| 8 | 40% |
| 5 | 5% |

It writes "6", with a token probability of 55%. (The numbers are an example.)

* This says **how strongly the model preferred this piece**, not whether it is right. Nothing is compared with the invoice, so a model can be 99% sure and wrong.
* It is **not a similarity** between tokens, and **not an accuracy**.
* It works like this in every model that writes text, but **the numbers of two models can't be compared**. Each model divides text differently and was trained differently.

**How the app uses it:** for Qwen3.5 and Qwen3-VL, it takes the **least certain token** of each value. If that is lower than the starting chance, it takes its place. In the example, the total starts at 55% and not at 80%. High confidence never raises a chance.

**What does compare values** is the check "A second reader found it too". On a scan, Tesseract reads the page on its own, and the app looks for the finished value in that text. Spaces and punctuation don't matter.

## The same algorithm for every model

`reliability.assess()` runs after the reading is finished, whatever did the reading. So the same percentage means the same everywhere. Two things depend on the reader:

| How it was read | Starting chance | Own confidence |
|---|---|---|
| E-invoice data | 99% | – |
| Your template | 95% | – |
| Page layout, no AI model | 92% | – |
| Your template on a scan | 88% | – |
| Page layout on a scan, no AI model | 80% | – |
| Text of a digital PDF, read by the text model. Also Surya, PaddleOCR and MinerU on a digital PDF | 85% | Not used |
| Qwen3.5, Qwen3-VL | 80% | **Used, can only lower the chance** |
| Gemma and older Qwen-VL | 80% | Not used |
| Surya, PaddleOCR or MinerU on a scan | 72% | Not used |

If a value is marked as unclear by the page layout reader, it starts at 60% at most.

Some steps have small scores of their own, such as 80 + 10. They choose between two readings, or decide whether a second engine tries. They are not part of the percentage.

**Models of the same type share one starting chance**, and your checks correct them together. To measure each model separately, use the [Test bench](TEST_BENCH.md).

## What was added on top of the models

A model gives a text and, at best, its own opinion. Everything below is added by the app. The first table makes the **values** better, the second makes the **percentage** honest.

**Fewer wrong values**

| Added | What it does | Guide |
|---|---|---|
| Reading without a model | Clear digital invoices are read from their text and layout, and accepted only when the numbers prove the result | [How it works](HOW_IT_WORKS.md) |
| E-invoice data | The issuer's own data is used, and nothing is read from the picture | [Below](#fewer-mistakes-in-the-first-place) |
| UID and QR code | Prove the number, date and ΑΦΜ, and correct them when they were read wrong | [Several invoices](SEVERAL_INVOICES.md#codes-that-prove-the-invoice) |
| Templates | A person shows once where each value is | [Template Studio](TEMPLATE_STUDIO.md) |
| Reading knowledge | Date and number formats, suppliers, and what a line means | [Reading knowledge](READING_KNOWLEDGE.md) |
| Dividing a PDF | Pages of different invoices are not mixed | [Several invoices](SEVERAL_INVOICES.md) |
| Fixed answer form | Qwen can't write broken JSON or invent fields | [Below](#fewer-mistakes-in-the-first-place) |
| Your corrections | A wrong value you correct is right on the invoice from then on | [Below](#it-learns-from-your-checks) |

**An honest percentage**

| Added | What it does |
|---|---|
| Thirteen checks | Each one weighed by the chance that a wrong value passes it by coincidence |
| Doubt only | The model's confidence can lower a chance and never raise it |
| A second, different reader | Tesseract, on scans |
| Learning | Your checks correct the calculated chance, counted per invoice |
| Random checks | The measured accuracy doesn't depend on which invoices people like to open |
| Margins | Wilson interval, design effect and error limits: no number without its uncertainty |

```mermaid
flowchart LR
  P["PDF"] --> R["Reader:<br/>data, template, layout or model"]
  R --> V["Values"]
  R -.->|"doubt, Qwen only"| C
  V --> C["12 checks<br/>and Bayes' rule"]
  C --> X["Chance per value"]
  X --> K["Corrected by<br/>your checks"]
  K --> S["Percentage on the invoice"]
  H["A person compares<br/>a random invoice"] --> K
  H --> A["Measured accuracy<br/>with its margin"]
```

## How the chance is calculated

The app does not ask the model how sure it is. It asks this about each check:

> If this value were **wrong**, how likely is it that it would still pass?

A wrong ΑΦΜ passes its check digit about one time in ten. A wrong date practically never fits a 40-character myDATA UID. The smaller that chance, the stronger the proof. Bayes' rule puts the checks together:

```text
odds   = start ÷ (1 − start)
odds   = odds × (passes when right ÷ passes when wrong)            for each check that passed
odds   = odds × (fails when right ÷ fails when wrong)              for each check that failed
chance = odds ÷ (1 + odds)
```

* **Start** depends on the way of reading. See the [table above](#the-same-algorithm-for-every-model).
* **Doubt of the model counts, confidence does not.** When the least certain token of a value is lower than the start, it takes its place. The start never goes up.
* **Upper limit:** 99.9%. Only a UID or e-invoice data can reach 99.99%.
* **Everything right:** 1 − the sum of (1 − chance) of all values. This holds however the mistakes depend on each other, so it is a careful number.

## The checks

These are starting values, chosen by reasoning. [Your checks](#it-learns-from-your-checks) correct the result.

| Check | Name in the code | Passes when right | Passes when wrong |
|---|---|---|---|
| Proven by the myDATA code (UID) | `uid` | 100% | 0.0000001% |
| Written by the issuer's own program | `xml` | 100% | 0.001% |
| Net + VAT = total, with a possible VAT rate | `sum` | 97% | 0.5% |
| The lines add up to the net total | `lines` | 95% | 1% |
| Quantity × price − discount = amount | `product` | 97% | 3% |
| Read from the place you confirmed | `template` | 98% | 5% |
| A supplier you confirmed before | `known` | 90% | 5% |
| The enlarged field reads the same, on scans | `again` | 90% | 40% |
| The check digit of the ΑΦΜ is right | `digit` | 100% | 10% |
| A second reader found it too | `second` | 80% | 12% |
| Beside its own label | `label` | 95% | 25% |
| Printed on the page | `printed` | 97% | 35% |
| Not the customer's number | `party` | 99% | 70% |

"Printed on the page" is weak on purpose. A model often takes a real number from the wrong place.

For scans, the second reader is Tesseract. It works in a different way from the vision model, so the two seldom make the same mistake.

When quantity × price is not the amount, only that counts for the line. The amount can be right, but then the quantity or the price is not.

## An example

The ΑΦΜ of a supplier, read by a vision model from a digital PDF:

| Step | Odds | Chance |
|---|---|---|
| Start, vision model | 0.80 ÷ 0.20 = 4 | 80% |
| The check digit is right: × 1 ÷ 0.1 | 40 | 97.6% |
| Not the customer's number: × 0.99 ÷ 0.7 | 56.6 | 98.3% |
| Printed on the page: × 0.97 ÷ 0.35 | 156.8 | **99.4%** |

If it were the customer's number, the last three steps would give 40, then 40 × 0.02 ÷ 0.3 = 2.7, then 7.4: **88%**, with the reason in orange. An unconfirmed supplier's number that fails its check digit goes far lower.

## It learns from your checks

Open an invoice and choose **Check side by side**. Each value is marked on the page, and you say whether it was read right. For a wrong value you can type the right one, and the invoice is corrected. See [Check side by side](CHECK_SIDE_BY_SIDE.md).

Values are counted in groups: the kind of value, and how strong its evidence was.

```text
used now = (20 × calculated chance + right) ÷ (20 + checked invoices)
```

The calculation counts as much as 20 checked invoices. After 20 real ones, your invoices weigh as much. After 200, they decide.

**An invoice counts once in a group, however many values it has.** A bad scan spoils several values together, so ten values of one page are not ten independent observations.

## Measuring the real accuracy

![The Accuracy page](figures/accuracy_page.png)

1. Open **Accuracy** and choose **Check a random invoice**.
2. Compare all values with the PDF and save.
3. Repeat. From 10 random invoices on, only the random ones count.

Why random? People open the invoices that look difficult, so an accuracy from those would be too low, and one from easy invoices too high.

| On the page | How it is calculated |
|---|---|
| Values that were read right | Right ÷ checked. A value that is on the invoice but was not found is wrong |
| The margin | Wilson interval, 95%, widened by the design effect: how strongly mistakes come together on the same invoice. Until 10 invoices with a mistake among them, the margin uses a factor of 2 |
| Lines, F1 score | Precision (read lines that are right) and recall (lines of the PDF that were read right) together. This is how the DocILE benchmark counts |
| Does the app know when it is unsure? | What was calculated **before** the check, against what was right. The average gap is the expected calibration error |
| What could be approved without a look? | For each group, the highest error rate the checks still allow (Clopper-Pearson). A group is safe at 5% or less, with 90% confidence for all groups together (Bonferroni) |

**How many checks are needed?** With one group, 45 invoices without a mistake. With more groups it is more, and the page says how many. The app never approves anything by itself.

## Fewer mistakes in the first place

| | What happens |
|---|---|
| **E-invoices** | ZUGFeRD, Factur-X, XRechnung and UBL data inside a PDF is read directly: no model, less than a second. If the profile has no lines, the header comes from the data and the lines from the page. If the total is not printed on the page, you see a warning |
| **UID on every invoice** | The UID and the QR code are now checked on each invoice, not only when a PDF has several. If the UID proves another number, date or ΑΦΜ, the value is corrected, and you see what was read before |
| **Fixed form for Qwen3.5 and Qwen3-VL** | llama.cpp turns the JSON schema into a grammar, so the model can't write broken JSON or invent fields. It can still write a wrong value. A server that refuses the form gets the same question without it |

## What is new, and what comes from papers

| Idea | Source |
|---|---|
| A vision model's own confidence hardly shows whether a field is right (AUROC 0.54 to 0.74). Separate signals for reading, layout and validation do better (0.90 to 0.99) | Jin et al. 2026, [arXiv 2609.20110](https://arxiv.org/abs/2609.20110) |
| Token probabilities, stated confidence and repeated answers all say "fine" almost always. Disagreement between two different readers is useful | Kumar 2026, [arXiv 2606.24420](https://arxiv.org/abs/2606.24420) |
| Accuracy can be estimated without labels: when a logical rule is broken, at least one value is wrong | Platanios et al., NIPS 2017, [arXiv 1705.07086](https://arxiv.org/abs/1705.07086) |
| Error limits per field must respect that the fields of one document belong together | [arXiv 2608.14639](https://arxiv.org/abs/2608.14639) |
| Counting lines with F1 | DocILE, [arXiv 2302.05658](https://arxiv.org/abs/2302.05658) |

The combination is our own, and we have not found it in these papers:

1. **Each check is weighed by the chance of passing by coincidence.** No training data is needed on the first day.
2. **The myDATA UID is used as a cryptographic proof of reading.** It is a SHA-1 over ΑΦΜ, date and number, so it proves these values without any labelled invoice.
3. **The same scale is then corrected by your checks**, counted per invoice.

This is not a full literature review. Before you call it novel in a publication, search for related work again.

## A first experiment

12 test invoices, read 300 times each with simulated mistakes: a wrong digit, a number from another place, the customer's ΑΦΜ, a wrong quantity. Digital and scanned, 64,609 values.

| | Old number | New number |
|---|---|---|
| Tells invoices with a mistake from those without (AUROC; 0.5 is guessing) | 0.50 | **0.945** |
| Same for single values, digital | – | 0.989 |
| Same for single values, scanned | – | 0.976 |

The old formula gave 100% to all of them, while 48% were completely right.

| Calculated chance | Really right |
|---|---|
| 20% | 39% |
| 72% | 98% |
| 94% | 99% |
| 98.9% | 99.7% |
| 99.9% | 99.9% |

In the middle, the calculation is too careful. Your checks correct that.

**Read this as a first sign, not as a result.** The mistakes were simulated, two checks were improved with the same simulation, and no real model was involved. A result for a paper needs real invoices with values that people have checked.

## Limits

* The starting chances and the strength of the checks were chosen by reasoning, not measured. Your checks correct the result, not these values themselves.
* Models of one type are not told apart: Qwen3-VL and Gemma count as "vision model".
* The checks are treated as independent. Net, VAT and total share one check, so they can be wrong together.
* A value can be wrong and pass everything, for example when it is wrong on the invoice itself.
* Invoice number, date and name have few checks unless there is a UID, a template or e-invoice data. Their chance is lower for that reason.
* The amounts are not part of the UID. It does not prove them.
* Checks are kept per user account, and are not shared between locations.

## Settings, API and storage

| Setting | Default | |
|---|---|---|
| `VISION_SCHEMA` | `1` | `0` turns the fixed form off |

| `accuracy.` | What it does |
|---|---|
| `invoice` | Values, evidence and chance of one invoice |
| `pages` | The pages as pictures, and the place of each value |
| `check` | Saves a check, and corrects the invoice |
| `draw` | An unchecked invoice, chosen by lot |
| `overview` | Everything on the Accuracy page |

| File | What it does |
|---|---|
| `server/python/reliability.py` | Checks, starting values, calculation |
| `server/python/einvoice.py` | Data inside e-invoices |
| `server/python/vision_answer.py` | The fixed form, and the doubt of the model |
| `server/python/page_splitter.py` | `header_facts()`: UID, QR code, second reader |
| `shared/accuracy.ts` | Learning and measuring |
| `server/accuracyDb.ts` | Saves checks, corrects invoices, draws by lot |

Checks are in the table `accuracyChecks`. The evidence is in the invoice's data, under `_reliability`.

## Troubleshooting

| You see | Reason |
|---|---|
| No percentage on an invoice | It was read before this version. Choose **Reprocess** |
| "Not measured yet" | Nobody has checked an invoice. Choose **Check a random invoice** |
| A right value has a low chance | A check failed or is missing. **Show all** names it. A template or a check by you raises it |
| "Right" is grey | The value was not found, so it can't have been read right. Choose **Wrong** and type it |
| Qwen3.5 or Qwen3-VL gives an error about the schema | Your llama.cpp server is older. The app repeats the question without the form by itself. `VISION_SCHEMA=0` saves that first try |

## Tests

```bash
cd server/python && python -m pytest test_reliability.py
npx vitest run --config vitest.optimusdb.config.ts server/accuracy.test.ts
```
