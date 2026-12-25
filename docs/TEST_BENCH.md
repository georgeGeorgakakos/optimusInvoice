# Test bench

[← All guides](../README.md#guides)

Which engine is the best for **your** invoices, on **your** computer? The Test bench lets every engine read the same checked invoices and measures time and accuracy.

![Results of a test](figures/test_bench.png)

*The picture shows a trial with three sample invoices and a stand-in for the model. Its numbers mean nothing.*

* [Before you start](#before-you-start)
* [Run a test](#run-a-test)
* [Read the results](#read-the-results)
* [How it is measured](#how-it-is-measured)
* [For a paper](#for-a-paper)
* [Settings, API and storage](#settings-api-and-storage)
* [Troubleshooting](#troubleshooting)

## Before you start

The test needs invoices whose right values are known. You make them by [checking invoices side by side](CHECK_SIDE_BY_SIDE.md).

| Checked invoices | What you can expect |
|---|---|
| 2 | The least that is possible. Only useful to try it |
| About 40 | Clear differences become visible |
| 100 and more | Small differences, too |

**Choose them by lot** (Accuracy › Check a random invoice). If you check only difficult invoices, the result is about difficult invoices.

When a value was wrong, **type the right one**. A value that is only marked as wrong can't be compared.

## Run a test

1. Open **Test bench**.
2. Choose the engines, and how often each invoice is read.
3. Choose **Start the test**, or **Tonight at 20:00**. The app must be running then.

You can close the browser. **Pause** and **Stop** work at any time, and after a restart the test goes on where it was. New invoices always go first.

**How long does it take?** Invoices × readings × time per invoice. Forty invoices with an engine that needs 4 minutes take about 2 hours 45 minutes.

| Engine | What exactly is tested |
|---|---|
| The app as it is | The way every invoice is read: e-invoice data, templates, taught knowledge, UID, and a model only when needed |
| Page layout, no model | Only reading without a model |
| PDF text + Qwen2.5-3B | The text of a digital PDF and the text model |
| MinerU, Surya, PaddleOCR | That reader on the picture of the page, then the text model |
| Qwen, Gemma | That vision model alone |

Only "The app as it is" uses templates, taught knowledge and the UID. All others work alone, so the comparison is fair.

## Read the results

| Column | Meaning |
|---|---|
| Time per invoice | The median. Below it, the range of 80% of the readings |
| Values right | Share of all values that are right, with its 95% margin. An invoice without an answer counts as wrong |
| Answered | How many invoices got an answer, and how much was right on those |
| Lines, F1 | Lines that were read right, against missed and invented ones |
| No mistake | Share of invoices with everything right |
| Same each time | Share of invoices with the same answer in each reading |

Below the table, the app says whether the best engine is **really** better or whether it can be luck. **What did they read on** shows each answer beside the right value.

**Use by default** reads new invoices with that engine. "The app as it is" sets the engine back to Auto.

## How it is measured

* **The clock starts when the engine starts.** Waiting for other invoices doesn't count.
* **The first reading of each engine is not counted**, because it can include loading the model.
* **The same invoice never comes twice in a row.** Otherwise a model would find its last answer half finished in its cache.
* **An engine that steps in for another is not counted.** If MinerU isn't running and Surya answers, MinerU is shown as not available.
* **The right values are copied when the test is created.** Later corrections don't change an old test.
* **Is it the same value?** Amounts to the cent. "Α 62" and "62" are the same number, "162" is not. Names may differ in up to 20% of their letters. A line needs the right quantity, price and amount.
* **The margin** is a Wilson interval, made wider when mistakes come together on the same invoice.
* **Luck** is judged by a sign test: on how many invoices one engine is better, and on how many worse. Below 5% the app says "unlikely to be luck".

**Limits**

* Memory is measured for the whole computer. With Docker all models are loaded at the same time, so it says nothing about a single engine.
* Other programs make the times longer. Leave the computer alone during a test for a paper.
* The accuracy of "The app as it is" can be a little too good: its templates may come from the same invoices.
* The checked values are only as good as the person who checked them.

## For a paper

**LaTeX** saves a finished table (`booktabs`) and **CSV** all numbers. The caption names the number of invoices and readings, the processor, the memory and the date.

Add yourself: which model files and versions were used, how the invoices were chosen, how many are scans, and who checked them.

## Settings, API and storage

| Setting | Default | |
|---|---|---|
| `VLM_TIMEOUT` | `2400000` | An answer after this time (ms) counts as no answer |
| `BENCH_IDLE_MS` | `5000` | How often the app looks for work |

`bench.`: `overview`, `run`, `invoice`, `create`, `pause`, `resume`, `stop`, `remove`, `useEngine`.

| File | What it does |
|---|---|
| `shared/bench.ts` | Engines, comparing, order of readings, statistics, export |
| `server/benchDb.ts` | Runs, right values, the runner |
| `server/python/vlm_service.py` | `_bench()`: one engine alone, with its time |
| `client/src/pages/TestBench.tsx` | The page |

Tables: `benchRuns` (a test, with its right values and the computer) and `benchReadings` (each answer).

## Troubleshooting

| You see | Reason |
|---|---|
| "Not available, so it was left out" | The engine isn't running. The text beside it says why. Start its container and test again |
| "Waiting: new invoices go first" | An invoice is in the queue |
| "The extraction service is an older version" | Run `docker compose up -d --build app vlm` |
| Fewer invoices than checked | The PDF was deleted, or no right value is known |

```bash
npx vitest run --config vitest.optimusdb.config.ts server/bench.test.ts
cd server/python && python -m pytest test_side_and_bench.py
```
