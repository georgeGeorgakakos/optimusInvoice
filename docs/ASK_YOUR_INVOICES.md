# Ask your invoices

[← All guides](../README.md#guides)

Write a question in Greek or English. The app calculates the answer from your invoices, on your own computer.

![A question and its answer](figures/ask.png)

* [What you can ask](#what-you-can-ask)
* [How it works](#how-it-works)
* [An example, step by step](#an-example-step-by-step)
* [Which model is used](#which-model-is-used)
* [Where the data comes from](#where-the-data-comes-from)
* [What is counted](#what-is-counted)
* [Is RAG used? Are embeddings used?](#is-rag-used-are-embeddings-used)
* [Limits](#limits)
* [Files, API and tests](#files-api-and-tests)

## What you can ask

| Question | Answer |
|---|---|
| How much did we buy from Paper House since September, by month? | Amounts for each month |
| Πόσα τιμολόγια ανά προμηθευτή; | Number of invoices |
| Which prices went up this month? | Each price with the one before |
| Which invoices wait longer than a week? | A list to work through |
| Τι αγοράσαμε από Θεσσαλονίκη; | Products of one location |
| Show the 5 biggest invoices in Q3 2026 | A list |
| Ποιο τιμολόγιο είναι πιο πρόσφατο; | One invoice |
| Which month was the most expensive? | The months, the highest first |
| Ποιοι είναι οι προμηθευτές μου; | Each supplier, with its amount |
| How much VAT did we pay in October? | An amount |
| Price of "paper A4" | Every price that was paid |

It can filter by supplier, product, location, dates, amount and approval, and divide by month, supplier, product or location. It can't answer why something happened, or questions about anything but invoices.

## How it works

```mermaid
flowchart LR
  Q["Question"] --> R{"Do the fixed rules<br/>know every word?"}
  R -->|yes| P["Plan: what, whose,<br/>from when"]
  R -->|no| M["Text model fills<br/>in the plan"] --> P
  P --> C["The app checks the plan<br/>and calculates"] --> A["Answer, and how<br/>it was understood"]
  A -.->|"you change the plan"| P
```

**The model never calculates and never writes a query.** At most it fills in a form with fixed choices. The app does the arithmetic, so the same plan always gives the same answer.

Beside each answer you see **How it was understood**. If something is wrong, change it there and choose **Calculate again**.

If the text model isn't ready, the app says which words it didn't understand and answers without them.

This feature uses the text model of the reading service (Qwen2.5-3B), not the search built into OptimusDB.

## An example, step by step

> How much did we buy from Paper House since September, by month?

| Step | What happens |
|---|---|
| 1. Load | The app loads the saved invoices and the names of their suppliers |
| 2. Understand | The rules find "how much", "Paper House", "since September" and "by month". They know every word, so the model isn't asked |
| 3. Plan | Calculate: total amount. Supplier: Paper House. From: 1 September. Divide: by month |
| 4. Check | Only allowed choices, real dates and known suppliers are accepted |
| 5. Filter | Every invoice that fits the plan is taken, not a sample |
| 6. Calculate | The app adds the amounts of each month |
| 7. Show | The amounts, notes about anything left out, the plan, and the invoices behind the answer |

`server/askQuestions.test.ts` holds more than 60 everyday questions that the rules understand without the model. Add a question there when one is misunderstood.

**When the question isn't about invoices,** the app doesn't calculate and doesn't ask the model. "What can you do for me?", "help" and "hello" get a short explanation with examples, in Greek or English. "What is the weather?" gets "This doesn't look like a question about invoices".

**The model is not trusted.** A small model likes to fill in every field. In a real test with Qwen2.5-3B, the question "what can you do for me?" came back with a supplier, today's date and "only approved", all invented. So each value from the model is kept only if the question says something like it: a date needs a word about time, a supplier needs a word that looks like its name (also in the other alphabet), "approved" needs a word about approval.

**When the model helps,** it fills in the same form. Dates, names and limits that the rules already found stay as they are.

## Which model is used

Most answers use **no model**. Rules read the question, and code calculates.

| Job | Model |
|---|---|
| A question with words that the rules don't know | **Qwen2.5-3B-Instruct**, 4-bit, with llama.cpp in the container `vlm` |
| Calculating the answer | None |
| The separate [Search](SEARCH.md) | bge-m3, for similar meaning |

Everything runs on your computer. The TinyLlama inside OptimusDB isn't used.

* Qwen2.5-3B is small. On an office PC it needed 18 and 32 seconds for two questions, and it invented values in both.
* Its licence allows research only, no commercial use. See [Technologies](TECHNOLOGIES.md#before-you-give-it-to-a-customer).
* This is not a chatbot. It understands everyday questions about invoices, not every question.

## Where the data comes from

From **OptimusDB**, where the app saves the values of each invoice after reading it. The PDF isn't opened again, and nothing comes from the internet.

```mermaid
flowchart LR
  PDF["PDF"] -->|"read once"| DB[("OptimusDB")]
  L["Other locations<br/>approved invoices"] -->|"shared by OptimusDB"| DB
  DB -->|"loaded for each question"| C["Calculation"] --> A["Answer"]
```

| Data | Stored in |
|---|---|
| Supplier, number, date, net, VAT, total, currency, approval | `invoices` |
| Products, quantities, prices, ERP codes | `invoiceLineItems` |
| Approved invoices of the other locations | The invoices shared through OptimusDB, only when `SITE_ID` is set |

The values are loaded again for each question, so a new or corrected invoice counts at once.

| Included | Not included |
|---|---|
| Your invoices and credit notes with the status Completed or Review needed | Invoices that wait, are being read, or failed |
| Approved invoices of other locations | Invoices of other locations that aren't approved |
| Values that the app saved | Other text on the PDF, such as a note at the bottom |
| ERP codes on the lines | Data of your ERP system |

"Your invoices" are those uploaded with your user account.

**What the model sees:** the question, today's date and up to 60 names of suppliers. It never sees amounts or invoices.

If another location can't be reached, the answer says that only this location is counted.

## What is counted

* Invoices and credit notes that were read, also those not approved yet. **Only approved** is a choice in the plan.
* Approved invoices of the other locations, when `SITE_ID` is set.
* Credit notes are subtracted.
* The same invoice at two locations counts once.
* Different currencies are never added together.
* Amounts are without VAT unless you ask otherwise. "How much did we pay" means with VAT.
* Suppliers with the same VAT number are one supplier, even if the name was read differently.

Invoices without a date, or with a value that wasn't read, are left out, and the answer says how many.

## Is RAG used? Are embeddings used?

**Not here.** The question becomes a plan with fixed choices, and code calculates the answer from the saved values.

*RAG* finds the pieces of text that are most similar to a question and lets a model write the answer from them. *Embeddings* are lists of numbers that describe the meaning of a text. RAG often uses them to find those pieces.

| | RAG with embeddings | Text-to-SQL | Ask your invoices |
|---|---|---|---|
| Data used | Usually the few most similar pieces | All rows that fit | All invoices that fit |
| The model writes | The answer | A database query | At most a form with fixed choices |
| Who calculates | The model | The database | The app |
| Same question again | The answer can differ | The query can differ | The same plan on the same invoices gives the same answer |
| A mistake shows as | A wrong sentence or number | A wrong query, hard to read | A wrong plan, which you can see and change |
| Good for | Questions about texts, such as contracts | Free questions about tables | Amounts, numbers, prices and lists |

**Why not RAG?** If 80 invoices fit and only the 10 most similar are found, the total is wrong, and nobody may notice.

### In the rest of the app

| Part | Embeddings? | How it works |
|---|---|---|
| Matching to ERP products | No | Product codes, past choices and rules. Descriptions are compared by common words (60%, rare words count more) and groups of three letters (40%). See `server/productMatching.ts` |
| Templates and taught knowledge | No | Found by rules, such as the VAT number of the supplier |
| [Search](SEARCH.md) | **Yes** | bge-m3 makes the vectors. They are stored in OptimusDB and compared with `sqlite-vec` |
| OptimusDB's own semantic index | Yes, made with TinyLlama | Not used by the app. [Why](SEARCH.md#why-not-optimusdbs-own-semantic-index) |
| PaddleOCR with `PADDLE_KIE_BACKEND=ppchatocr` | Has its own retrieval step | Off by default. It would need changes before it works, because it needs the PDF and only gets the text |

### Where embeddings could help later

The [Search](SEARCH.md) already finds "copy paper A4" when you look for "χαρτί Α4". The same vectors could help questions about products and the matching to ERP products. Even then, they should only find the products. The app should still calculate.

## Limits

### Questions it can't answer

When the rules recognise one of these, a yellow message says so above the answer. In other words or another language, the message can be missing.

| Question | Why, and what to do instead |
|---|---|
| "Except Paper House" | It can't leave something out. Ask by supplier |
| "From Paper House and Muster" | One supplier at a time. Ask by supplier |
| "Compare 2025 with 2026" | One period at a time. Ask twice |
| "By supplier and month" | It divides in one way at a time |
| "Per week", "per quarter" | Time is divided only by month |
| "What percentage…" | It shows amounts, not percentages |
| "What do we owe?", "Which are due?" | See the page **Payments** ([guide](LEDGER_AND_PAYMENTS.md#payments-and-due-dates)). Ask doesn't use it yet |
| "VAT at 13%" | It can't filter by the rate |
| "Show invoice 1523" | Use the [Search](SEARCH.md) |
| "Which are duplicates?" | It counts them once, but doesn't list them |
| "Why?", "What will we spend next year?" | It only calculates from invoices that exist |

### Understanding

* The rules know Greek and English. Other languages depend on the model.
* It doesn't remember the last question. "And in October?" is a new question about all suppliers.
* A product is found by its words or its code. Other names of the same product aren't found.
* The model gets only the first 60 suppliers in alphabetical order. The rules know all of them.
* The model can misunderstand a question. Look at **How it was understood**.

### Data and calculation

* **The answer is only as good as the reading.** Open the invoices behind it when the amount matters. An invoice that isn't approved can still hold mistakes, and it counts unless you choose **Only approved**.
* Invoices uploaded with another user account aren't counted.
* Amounts of single products are always without VAT.
* A price is compared with the one before from the same supplier, by product code, or by description if there is no code. If the unit changed (piece, box), the comparison is wrong.
* Quantities are added even when their units are different.
* Currencies aren't converted.
* It shows up to 500 invoices and 100 groups or prices. Totals count everything.
* All invoices are loaded for each question. With many thousands it can become slow. This hasn't been measured.

### Not tested yet

The rules and the calculation have automatic tests. The step with the model was tested with a stand-in that repeats one real wrong answer of Qwen2.5-3B. How many questions of real users are understood hasn't been measured.

## Files, API and tests

| File | What it does |
|---|---|
| `shared/ask.ts` | The rules for Greek and English, and the check of a plan |
| `server/invoiceAnswers.ts` | The calculation |
| `server/askRouter.ts` | Loads the invoices, and asks the model when needed |
| `server/python/invoice_question.py` | The form for the model |

API: `ask.question` with `question` or `plan`. Link to a question: `/ask?q=…`. Tests: `server/ask.test.ts`.
