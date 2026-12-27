# Speed: how it is reached, and how to measure it

[← All guides](../README.md#guides)

* [What costs time](#what-costs-time)
* [Two lanes](#two-lanes)
* [Before and after](#before-and-after)
* [Measure it on your computer](#measure-it-on-your-computer)
* [Settings](#settings)
* [What to try, in this order](#what-to-try-in-this-order)

## What costs time

A computer without a graphics card reads a digital invoice in a fraction of a second, a scan in some seconds, and needs minutes as soon as a model has to read the whole page. So the time depends on two things: **how often a model is needed**, and **who waits behind it**.

| What was slow | What happens now |
|---|---|
| Every invoice waited until the one before it was finished, also when that one needed a model for minutes | Two lanes: what needs no model goes past |
| A clear scan with one doubtful field was read again by a model | It is shown at once, with that field marked |
| A lost comma in one total of a scan ("12115") sent the whole scan to a model | The amount is enlarged and read again. Two correct totals also prove the third |
| The text model read its 3,800 tokens of instructions again after every start and every short question | They are kept in a file and loaded in well under a second |
| Two scans were never read at the same time, and the second look at a scan started only after the first | Both run side by side |
| The queue looked for new invoices every two seconds | An upload wakes it |

## Two lanes

```mermaid
flowchart LR
  U["Upload"] --> Q["Quick lane<br/>2 at a time<br/>e-invoice, template,<br/>page layout, OCR"]
  Q -->|"proven"| D["Ready to check"]
  Q -->|"needs a model"| M["Model lane<br/>1 at a time<br/>short questions first"]
  M --> D
```

* Every invoice takes the quick lane first, in the order of the queue.
* One that needs a model shows **Waiting for the model** and keeps its place.
* A short question (number, date or ΑΦΜ is unclear) goes before a full reading, because it takes up to a minute and not several.
* When you choose an engine under Configuration, only your templates and e-invoice data are tried first. Everything else goes to that engine.

The model uses most cores while it works, so the quick lane is a little slower during that time.

In the code: `server/lanes.ts`, `server/queueWorker.ts`, and `quick=1` of `POST /extract-pdf` in `vlm_service.py`, which answers `{"needs": "question"}` or `{"needs": "model"}`.

## Before and after

The same 14 made-up invoices with version 23 and version 24, on a small computer with 2 cores: first one that needs a model, then ten digital ones and three scans. **The model was a stand-in that takes 30 seconds.** With a real one that takes minutes, the difference is larger, because the others no longer wait for it.

| | Version 23 | Version 24 |
|---|---|---|
| One digital invoice, from upload to ready | 0.5 to 2.3 s | 0.3 to 0.4 s |
| One scan, from upload to ready | 5.2 s | 3.3 to 4.1 s |
| With one invoice for the model in front: the first of the others is ready after | 32 s | **0.5 s** |
| … half of the others | 33 s | **1.7 s** |
| … all 13 others | 44 s | **11 s** |
| Scans of one form read without a model, 12 scans | 9 | **12** |

The time that a model itself needs is not in this table. It has to be measured on your computer.

## Measure it on your computer

### Your everyday invoices

**Test bench** in the menu starts with *How long your invoices took*: for each way of reading, how many invoices, the time that half of them stayed below, the time of nine out of ten, the waiting time, and where the time went. Nothing runs again, and it can be saved as CSV. The steps are recorded from version 24 on.

### All combinations

```powershell
node scripts\measure-speed.mjs C:\invoices
```

It reads up to five PDFs of a folder with every engine that is running, prints each time, and writes a table (`.md`) and all readings (`.csv`) to `speed-results\`. Nothing is saved in the app.

| Option | Meaning |
|---|---|
| `--only auto,text,qwen35` | Only these. All names: `auto layout text qwen35 gemma mineru paddle surya qwen3vl qwen25vl` |
| `--skip qwen3vl` | All but these |
| `--repeat 3` | Read everything three times |
| `--limit 10` | More PDFs |
| `--minutes 30` | Give up on one reading after this time |

* Don't upload invoices while it runs.
* The first reading of an engine includes loading its model. It has its own column.
* Take invoices that differ: digital and scanned, one and several pages.
* "Amounts agree" is only a sign of quality. For a real comparison of accuracy use the [Test bench](TEST_BENCH.md), which knows the right values.

### The best number of threads

**Test bench → Best number of threads → Find it.** The text model reads and writes a little with 34, 50, 67, 84 and 100% of the cores, and the quickest setting is kept in `threads.json` beside the model. More threads are not always better: many laptops have quick and slow cores, and the quick ones then wait for the slow ones. It is for the text model in Docker (`vlm`). The vision models have their own setting in `docker-compose.yml` (`--threads`).

## Settings

| Setting | Where | Default | Meaning |
|---|---|---|---|
| `WORKER_QUICK` | app | `2` | Invoices in the quick lane at a time |
| `QUICK_AT_ONCE` | vlm | `2` | The same limit in the reading service |
| `WORKER_CONCURRENCY` | app | `1` | Invoices in the model lane. More only helps with a graphics card |
| `AUTO_SCAN_CHECK` | vlm | `person` | A clear scan with one doubtful field: `person` = show it at once, `model` = read it again with a model |
| `SEMANTIC_KEEP_INSTRUCTIONS` | vlm | `1` | Keep the instructions of the text model in a file |
| `AUTO_ASK_SECONDS` | vlm | `60` | Longest wait for a short question |

## What to try, in this order

1. **See what needs a model.** Look at the first table on the Test bench page. A supplier that comes often and needs one is worth a [template](TEMPLATE_STUDIO.md).
2. **Find the best number of threads.**
3. **Measure the combinations** with scans that Auto doesn't finish. If Qwen3.5-4B is quicker than MinerU with the text model on your computer, choose it for such scans.
4. **Test again** with the same PDFs after each change, one change at a time.
