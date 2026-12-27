# How OptimusInvoice works, and what calls what

[← All guides](../README.md#guides)

This guide follows an invoice through the system and names the code behind every action. To *use* Template Studio, read [TEMPLATE_STUDIO.md](TEMPLATE_STUDIO.md).

1. [The parts](#1-the-parts)
2. [From upload to approval](#2-from-upload-to-approval)
3. [How an invoice is read](#3-how-an-invoice-is-read)
4. [Which engine calls what](#4-which-engine-calls-what)
5. [Every action and its calls](#5-every-action-and-its-calls)
6. [Statuses](#6-statuses)
7. [Where the data is](#7-where-the-data-is)
8. [Settings](#8-settings)
9. [Follow an invoice in the logs](#9-follow-an-invoice-in-the-logs)

## 1. The parts

```mermaid
flowchart LR
  B["Browser<br/>client/src"] -->|"tRPC, /api/trpc"| A["app :3000<br/>server/"]
  A --> W["Queue worker<br/>inside the app"]
  A -->|"SQL over HTTP"| DB[("OptimusDB :8089")]
  W -->|"POST /extract-pdf"| V["vlm :8100<br/>reading service"]
  A -->|"POST /layout/*"| V
  V --> Q["Qwen2.5-3B<br/>inside vlm"]
  V --> E["Other engines<br/>one container each"]
  A -->|"approve and post"| ERP["SoftOne ERP"]
  DB <-->|"approved invoices"| P[("Other locations")]
```

| Part | What it does | Code |
|---|---|---|
| **Browser** | The pages. It never talks to a model or to the database | `client/src/pages/` |
| **app** | API, queue, product matching, approvals. The only part that writes to the database | `server/` |
| **Queue worker** | Takes one invoice at a time. It is a loop inside the app, not a container | `server/queueWorker.ts` |
| **vlm** | Reads PDFs. It knows nothing about users, products or the ERP | `vlm-service/app.py`, a copy of `server/python/vlm_service.py` |
| **OptimusDB** | Stores everything except the PDF files | `server/optimusdb/` |

From your PC, `vlm` answers on port **8300**. Inside Docker it is `http://vlm:8100`.

The desktop app has the same parts without Docker: see [DESKTOP.md](DESKTOP.md).

## 2. From upload to approval

```mermaid
sequenceDiagram
  actor U as Clerk
  participant A as app
  participant D as OptimusDB
  participant W as Queue worker
  participant V as vlm
  U->>A: Upload the PDF (invoices.upload)
  A->>D: Save the invoice as "queued"
  A-->>U: Answers at once
  W->>D: Take the next queued invoice, set "processing"
  W->>V: POST /extract-pdf with the PDF, engine and templates
  V-->>W: Invoice as JSON
  W->>D: Save the values and the lines
  W->>W: matchInvoice(): ERP code for each line
  W->>D: Set "review_needed"
  U->>A: Check, choose products, approve
  A->>D: Set "completed" and the approval
```

Step by step in the code:

| # | What happens | Function | File |
|---|---|---|---|
| 1 | The PDF is stored and the invoice is queued | `invoices.upload` → `storagePut()`, `createInvoice()`, `enqueueInvoice()` | `routers.ts`, `storage.ts`, `invoiceDb.ts` |
| 2 | The quick lane takes it, and the model lane if that is not enough ([why](SPEED.md#two-lanes)) | `claimNextQueuedInvoice()` | `queueWorker.ts`, `invoiceDb.ts` |
| 3 | The pipeline starts, with Stop ready | `runStoppable()` → `processInvoiceById()` | `stopping.ts`, `invoiceProcessor.ts` |
| 4 | The PDF goes to the reading service | `classifyAndExtract()` → `POST /extract-pdf` | `python-integration.ts` |
| 5 | The document type is decided (invoice, credit note, CMR, dispatch note, other) | `detectDocumentType()` | `python-integration.ts` |
| 6 | Values and lines are saved | `updateInvoiceExtractedData()`, `createInvoiceLineItem()` | `invoiceDb.ts` |
| 7 | The supplier is found by ΑΦΜ or name | `supplierOfInvoice()` | `matchingDb.ts` |
| 8 | Each line gets an ERP code, or suggestions | `matchInvoice()` | `matchingDb.ts`, `productMatching.ts`, [by meaning](PRODUCT_MATCHING.md): `productMeaning.ts` |
| 9 | A copy is written as a JSON file | `writeExtraction()` | `extractionExporter.ts` |
| 10 | The clerk is notified | `createNotification()` | `invoiceDb.ts` |

**One PDF with several invoices** is divided first: `splitIfNeeded()` in `server/splitInvoices.ts` adds a row for each. See [Several invoices in one PDF](SEVERAL_INVOICES.md).

**How sure the app is:** `reliability.assess()` in the reading service calculates a chance for each value, and `reliabilityOf()` in `server/accuracyDb.ts` corrects it with the invoices you checked. See [Accuracy](ACCURACY.md).

You can close the browser after step 1. The page only asks the app every few seconds how far it is.

## 3. How an invoice is read

This happens in `_do_extract_pdf()` in the reading service. It tries the quickest way first and stops at the first one that works. A PDF with e-invoice data inside (ZUGFeRD, Factur-X, UBL) needs none of them: `einvoice.read()` takes the values directly.

```mermaid
flowchart TD
  S["POST /extract-pdf"] --> T{"Template for<br/>this supplier?"}
  T -->|"yes, and the numbers agree"| R1["Done, no model"]
  T -->|no| E{"Engine is Auto?"}
  E -->|"no, one was chosen"| M["That engine reads it"]
  E -->|yes| L{"Lines and totals<br/>proven from the page?"}
  L -->|"yes, header clear"| R2["Done, no model"]
  L -->|"only the name is missing"| R3["Done, a person adds it"]
  L -->|"number, date or ΑΦΜ unclear"| H["One short question to the model<br/>60 seconds at most"]
  H --> R4["Done, or a person checks the header"]
  L -->|no| X{"Does the PDF<br/>contain text?"}
  X -->|yes| F["Qwen2.5-3B reads the text<br/>takes minutes on a CPU"]
  X -->|"no, a scan"| O["MinerU, Surya or a vision model<br/>turns the picture into text"]
  O --> F
```

A scan takes the same way: Tesseract first writes its words behind the picture (`scan_text.py`), then the template and the page layout read it.

| Step | Function | Result is marked as |
|---|---|---|
| Template | `read_direct()` in `template_fields.py` | `supplier_template` |
| Page layout, no model | `read_auto()` in `template_fields.py` | `auto_layout` |
| Short question about the header | `ask_header()` → `SemanticExtractor.ask()` | `auto_layout_llm` |
| Header left for a person | `_partly_read()` | `auto_layout_partial` |
| Full reading by the model | `SemanticExtractor.extract()` in `semantic_extractor.py` | depends on the engine |

**"Proven" means the invoice's own arithmetic agrees:** quantity × price = net for each line, the lines add up to the net total, and net + VAT = total. A reading without a model is accepted only when this holds.

**When a model reads the lines** and the supplier has a template, `apply_templates()` puts the template's lines in place of the model's, if they are proven.

**The desktop app never guesses.** Without a model, an invoice that cannot be proven is reported as not read.

## 4. Which engine calls what

The engine is chosen under Configuration. The app sends its name with each PDF, and `vlm` calls the right one.

| Engine | Where it runs | How `vlm` calls it | Gives |
|---|---|---|---|
| `auto` | in `vlm` | the steps of section 3 | invoice |
| `surya` | in `vlm` | `_run_surya()`, for PDFs without text | text → Qwen2.5-3B |
| `mineru` | `mineru-service:8700` | `POST /extract-pdf` | text → Qwen2.5-3B |
| `paddle_ocr` | `paddle-ocr:8900` | `POST /extract-pdf`; it can call `qwen35` itself | text or invoice |
| `qwen35_local` | `qwen35:8800` | `qwen35_engine.py` → `POST /v1/chat/completions` | invoice |
| `qwen3vl_local` | `qwen3vl:8600` | `qwen3vl_engine.py` → `POST /v1/chat/completions` | invoice |
| `qwen_vl_local` | `qwen-vl:8400` | `POST /extract-pdf` | invoice |
| `gemma_vl_local` | `gemma-vl:8500` | `POST /extract-pdf` | invoice |

`vlm` runs one model at a time. Invoices that need no model are read beside it ([two lanes](SPEED.md#two-lanes)). A template is tried first with every engine.

## 5. Every action and its calls

"Call" is the tRPC procedure in `server/routers.ts` or the router named beside it.

### Processing

| You press | Call | What it does |
|---|---|---|
| **Upload** | `invoices.upload` | Stores the PDF and queues it |
| **Process with ML** | `invoices.process` | Queues it again. Several at once: `invoices.batchEnqueue` |
| **Read again**, **Retry** | `invoices.retry` | Queues it again with its attempts set back to zero |
| **Stop**, **Stop all** | `invoices.stop` | See below |
| *(opening the queue page)* | `invoices.queueStatus`, `invoices.actions` | Asked again every 3 and 5 seconds |

**What Stop does**

```mermaid
flowchart LR
  A["invoices.stop"] --> B["stopRunning()<br/>stopping.ts"]
  B --> C["The app closes the<br/>connection to vlm"]
  C --> D["vlm sees it within<br/>half a second"]
  D --> E1["Qwen2.5-3B: stops at its next step"]
  D --> E2["qwen35, qwen3vl:<br/>connection closed"]
  D --> E3["Other containers stop their<br/>model, or restart after 30 s"]
  C --> F["saveWhatWasFound()<br/>POST /layout/found"]
  F --> G["The invoice appears under<br/>Needs your action"]
```

An invoice that is still waiting is only taken out of the queue. An invoice that was read before keeps its earlier values. The 10-minute limit (`VLM_TIMEOUT`) stops the model in the same way.

### Needs your action

`invoices.actions` → `listActions()` in `server/actionNeeded.ts`. `assess()` marks each value as found, to check or missing, and `actionFor()` picks the one next step. No model is involved.

| The card says | Its button | Leads to |
|---|---|---|
| Stopped, Failed, To complete | **Fix in Template Studio** | `/templates?invoice=…` |
| Stopped or Failed, but everything was found | **Read again** | `invoices.retry` |
| Products to choose | **Choose products** | `/invoices/…` |
| Waiting for approval | **Review and approve** | `/invoices/…` |

### Template Studio

Router: `server/layoutTemplateRouter.ts`. Service: `layout_routes.py`.

| You do | Call | Reading service | Model? |
|---|---|---|---|
| Open an invoice | `layoutTemplates.inspect` | `POST /layout/inspect` | no |
| Move a field or column | `layoutTemplates.preview` | `POST /layout/read` | no |
| **Try it on them** | `layoutTemplates.tryOut` | `POST /layout/read`, then `/layout/try` for each invoice | no |
| Write a sentence | `layoutTemplates.assist` | `POST /layout/assist` | yes, Qwen2.5-3B. Finding the table works without it |
| **Confirm this invoice** | `layoutTemplates.confirm` | `POST /layout/read` and `/layout/try` | no |

Teaching a date, number, supplier or line meaning, and the suggestions of a model, have their own calls: see [Reading knowledge](READING_KNOWLEDGE.md#what-calls-what).

Confirming checks everything again on the server and saves the template with `confirmTemplate()`. If something was still open on that invoice and all needed fields are placed, it is queued and read again with the template, also when the template is still learning.

A template is used for *other* invoices of the supplier after 3 confirmations, or at once with **Use it from the next invoice**.

### Products

Router: `server/productRouters.ts`.

| You do | Call | What it does |
|---|---|---|
| See suggestions for a line | `products.match` | `suggestForLine()`: remembered codes, learned rules, similar codes and descriptions |
| Choose a product | `products.confirmMatch` | `chooseProduct()`, see below |
| Edit the product list | `erpModel.add`, `update`, `bulkUpdate`, `remove` | Changes `products` |
| Import a list | `erpModel.planImport`, then `erpModel.import` | Shows the changes first, then saves them |
| **Match again** | `erpModel.matchWaiting` | `rematchWaiting()` for every open line |
| Switch a rule on or off | `rules.setStatus` | Changes `transformationRules` |

One choice does four things: it sets the ERP code on the line, remembers it for this supplier (`saveMapping()`), looks for a rule in all remembered codes (`relearn()`), and fills other waiting lines of the same supplier (`rematchWaiting()`). None of this uses an AI model.

### Approval, ERP and other locations

| You press | Call | What it does |
|---|---|---|
| **Submit for Approval** | `approvals.submit` | Adds it to the Approvals page |
| **Approve** | `approvals.decide` | Checks for duplicates, sets `completed`, calls `approveAndShare()` |
| **Reject** | `approvals.decide` | Saves the decision and the comment |
| **Push to ERP** | `softone.createInvoice` | Needs a product on every line. Posts it, then marks it approved |

`approveAndShare()` (`server/sharedInvoices.ts`) writes the approved invoice with OptimusDB's `crudput` to the replicated store `oi_shared_invoices`. OptimusDB copies it to the other nodes. This happens only when `SITE_ID` is set. If the network is down, the app tries again every 30 seconds. Drafts, the queue and users are never shared.

The same loop offers templates and reading knowledge to the other locations (`server/sharedKnowledge.ts`).

## 6. Statuses

```mermaid
stateDiagram-v2
  [*] --> queued: upload
  queued --> processing: worker takes it
  queued --> pending: Stop
  processing --> review_needed: read
  processing --> pending: Stop
  processing --> queued: error, up to 3 attempts
  processing --> failed: last attempt, or time limit
  pending --> queued: Read again
  failed --> queued: Read again
  review_needed --> queued: read again
  review_needed --> completed: approved or posted
```

- **The time limit is not repeated.** Another try would take as long.
- **`vlm` still starting is not an error.** The invoice goes to the back of the queue and the attempt does not count.
- **After a restart** of the app, invoices left in `processing` are queued again.
- **CMR and dispatch notes** go straight to `completed`.
- **A failed posting to SoftOne** also sets `failed`. The values and lines stay.

## 7. Where the data is

| Data | Table or place |
|---|---|
| Invoice, its status and all values as JSON | `invoices` (`extractedData`) |
| Lines with their ERP code | `invoiceLineItems` |
| Product list | `products` |
| Remembered codes per supplier | `productMappings` |
| Learned rules | `transformationRules` |
| Templates | `supplierTemplates` |
| What people taught about formats and words | `readingKnowledge` |
| Values that a person checked, right or wrong | `accuracyChecks` |
| Tests of the engines, and each answer | `benchRuns`, `benchReadings` |
| Vectors of product descriptions, for the search by meaning | `searchVectors` |
| Suppliers, approvals, notifications, settings | `suppliers`, `approvals`, `notifications`, `configuration` |
| Approved invoices of all locations | OptimusDB store `oi_shared_invoices` |
| Daily totals of all locations, for [Analytics](ANALYTICS.md) | OptimusDB store `oi_work_totals` |
| Knowledge and templates offered to other locations | OptimusDB store `oi_reading_knowledge` |
| PDF files | Docker volume `uploads` |
| JSON copies of each reading | Docker volume `extractions` |

In OptimusDB the tables start with `oi_`, for example `oi_invoices`. The app sends SQL with `POST /swarmkb/command` and the command `sqldml`.

## 8. Settings

| Variable | Container | Default | Meaning |
|---|---|---|---|
| `VLM_SERVICE_URL` | app | `http://vlm:8100` | Where the reading service is |
| `VLM_TIMEOUT` | app | `600000` | Longest reading, in ms |
| `WORKER_CONCURRENCY` | app | `1` | Invoices at the same time. Keep 1 on a CPU |
| `WORKER_MAX_RETRIES` | app | `3` | Attempts after an error |
| `SITE_ID`, `SITE_NAME` | app | empty | Turns on sharing between locations |
| `AUTO_READ` | vlm | `1` | `0` sends every invoice without a template to the model |
| `AUTO_ASK_SECONDS` | vlm | `60` | Longest wait for the short header question |
| `STOP_GRACE` | model containers | `30` | Seconds before a container that ignores Stop restarts itself |

## 9. Follow an invoice in the logs

```bash
docker compose logs -f app     # queue: claimed, stopped, failed, finished
docker compose logs -f vlm     # how it was read, and why a model was needed
```

| In the log | Meaning |
|---|---|
| `[QueueWorker] w1 claimed invoice #1` | The reading starts |
| `[Template] …: 4 lines and 8 fields in 0.4s, no model used` | The supplier's template read it |
| `[Auto] …: 1 lines and 8 fields in 1.2s, no model used` | Read from the page |
| `[Auto] the model reads this invoice: …` | The amounts could not be proven. The reason follows |
| `[Semantic] Reading: 640 of 2100 tokens, 12 tok/s` | The model is working, and how fast |
| `extract-pdf: the app no longer waits, stopping` | Stop was pressed, or the time limit passed |
| `[QueueWorker] w1 invoice #1 stopped by the user` | Stopped |
| `[QueueWorker] w1 invoice #1 → review_needed` | Finished, a person checks it |

**After a change in the code**, rebuild the part it belongs to: `docker compose up -d --build app` for `server/*.ts` and `client/`, and `vlm` for `vlm-service/`. The Python files in `server/python/` are the originals: copy a changed one to `vlm-service/` first (`vlm_service.py` is called `app.py` there).
