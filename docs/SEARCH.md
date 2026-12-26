# Search

[← All guides](../README.md#guides)

One search finds invoices by product, number, supplier, amount or date, also at your other locations. It works on the **Invoices** page and with **Ctrl+K** on every page.

![Invoices found by meaning](figures/search.png)

*The picture was made with a stand-in for the model. Its percentages mean nothing.*

* [What you can type](#what-you-can-type)
* [Words first, then meaning](#words-first-then-meaning)
* [How the vectors get into OptimusDB](#how-the-vectors-get-into-optimusdb)
* [Other locations](#other-locations)
* [Search or Ask your invoices?](#search-or-ask-your-invoices)
* [Settings, files and API](#settings-files-and-api)
* [Limits](#limits)
* [Troubleshooting](#troubleshooting)

## What you can type

| You look for | Examples |
|---|---|
| A product | `χαρτί Α4`, `ερευν προγρ`, `paper` |
| A product code or ERP code | `297503`, `SRV-01` |
| An invoice number | `Α 40`, `A40`, `40` |
| A supplier or customer | `Γεωργακάκος`, `121194734` |
| A ΜΑΡΚ | `400012403019041`, or its first digits |
| An amount: net, VAT, total, payable or withheld | `1512`, `1.512,00`, `1209.60` |
| A date | `26/01/2026`, `01/2026`, `2026` |
| A location, file, status or uploader | `Θεσσαλονίκη`, `scan_12`, `failed` |

* **Every word must be found**, in any order and any field: `γεωργακάκος πρόγραμμα 01/2026`.
* Accents and capitals make no difference. Greek Α and Latin A are the same.
* The start of a word is enough. A number must be the same, so `40` doesn't find 1.540,00.
* An amount without cents also finds 1.512,40. With cents it must be exact.

Under each result you see why it was found.

## Words first, then meaning

```mermaid
flowchart LR
  Q["paper 2026"] --> W["1. Words<br/>every word is found"] --> R["Results"]
  Q --> S{"What can be<br/>replaced?"}
  S -->|"2026: a date, stays"| F["Filter"]
  S -->|"paper"| E["bge-m3<br/>makes a vector"] --> D[("OptimusDB<br/>nearest vectors")] --> F --> M["Similar 78%:<br/>χαρτί φωτοτυπικό"] --> R
```

1. **Words.** Exact results are always first.
2. **Meaning.** For the other invoices, the descriptions of the lines are compared by their meaning. These results are marked **Similar**, with a percentage.

Numbers, dates, suppliers and locations are never replaced by something similar. `paper 2026` can find "χαρτί", but only in 2026.

**The percentage** is the cosine similarity of the two texts. It is not a chance that the result is right.

## How the vectors get into OptimusDB

An *embedding* is a list of numbers (a *vector*) that describes the meaning of a text. Texts with a similar meaning get vectors that point in a similar direction.

| Step | Where |
|---|---|
| Every 20 seconds, look for descriptions without a vector. Only when no invoice is being read | `server/searchIndex.ts` |
| Make the vector: 1,024 numbers | `embeddings.py` in the `vlm` container, model **bge-m3** |
| Store it: 1 KB for each different text | Table `oi_searchVectors` in **OptimusDB** |
| Compare | `vec_distance_cosine()` of **sqlite-vec**, inside OptimusDB |

* A product that is on 500 invoices is stored once.
* When the last invoice with a text is deleted, its vector is deleted, too.
* Nothing leaves your computer. The model is downloaded once (438 MB) and checked.
* 20,000 texts were compared in about 60 ms on a test PC with sqlite-vec 0.1.6, the version in the OptimusDB image.

### Why not OptimusDB's own semantic index?

OptimusDB has one (`/semantic/search`). It makes its vectors with TinyLlama, an English chat model that wasn't trained to place similar texts together, and it is not meant for Greek. It also has fixed vectors of 2,048 numbers, so bge-m3 doesn't fit. The app therefore uses the same extension of OptimusDB with its own table and a model made for this. OptimusDB doesn't have to be changed.

## Other locations

Approved invoices of the other locations are searched, too, by words and by meaning. They are listed under **Approved at other locations**. Choose one to see its lines. The PDF stays at its location.

This needs sharing: a `SITE_ID` at each location and connected OptimusDB nodes. See [Sharing approved invoices](../README.md#26-sharing-approved-invoices-between-locations).

The vectors aren't sent between locations. Each location makes its own from the invoices it receives. Only the invoices travel.

## Search or Ask your invoices?

| | Search | [Ask your invoices](ASK_YOUR_INVOICES.md) |
|---|---|---|
| Use it to | Find invoices | Get an amount, a number or a list of prices |
| You type | Some words | A question |
| Embeddings | Yes, for the meaning of products | No |
| Calculates | Nothing | Sums, averages, changes |

**Is this RAG?** Only its first half: it *retrieves*. No model writes an answer, so nothing can be invented.

## Settings, files and API

| Setting | Container | Default | |
|---|---|---|---|
| `SEARCH_MIN_SIMILARITY` | app | `0.5` | Higher: fewer but closer results. Between 0 and 1 |
| `SEARCH_INDEX_MS` | app | `20000` | How often new descriptions are looked for |
| `EMBED_ENABLED` | vlm | `1` | `0` turns off the search by meaning, and nothing is downloaded |
| `EMBED_THREADS` | vlm | `4` | Processor threads for the model |
| `EMBED_REPO`, `EMBED_FILE`, `EMBED_REVISION`, `EMBED_SHA256` | vlm | bge-m3 Q4_K_M | Another GGUF embedding model. All vectors are made again |

| File | What it does |
|---|---|
| `shared/search.ts` | The rules for words, numbers, amounts and dates |
| `server/searchRouter.ts` | Loads the invoices, and joins both kinds of results |
| `server/searchIndex.ts` | Makes, stores and compares the vectors |
| `server/python/embeddings.py` | The model |
| `client/src/lib/useInvoiceSearch.tsx` | The search on both places of the interface |

API: `search.find` with `q`. Service: `POST /layout/embed` with up to 32 `texts`.

## Limits

* **The quality for Greek product names hasn't been measured.** It was built with a stand-in for the model. The limit of 0.5 is a first guess: change it when you see too many or too few similar results.
* Only descriptions are compared by meaning, not notes on the PDF or supplier names.
* Typing mistakes aren't corrected in the search by words.
* Up to 200 invoices found by words and 20 similar ones are shown.
* A very short text, such as "A4", has little meaning. Use words.
* The desktop app and MySQL have the search by words only.
* All invoices are loaded for a search and kept for 4 seconds. With many thousands this can become slow. This hasn't been measured.

## Troubleshooting

| You see | Reason |
|---|---|
| "Search by meaning is being prepared" | The model is being downloaded or loaded. Look for `[Embeddings]` in the log of `vlm` |
| "Search by meaning is not available" | The message says why. Without internet, copy `bge-m3-Q4_K_M.gguf` to `model_cache/llama/` and restart `vlm` |
| "The extraction service is an older version" | Run `docker compose up -d --build app vlm` |
| "This database has no sqlite-vec" in the log of `app` | The app compares the vectors itself. The results are the same |
| No invoices of other locations | `SITE_ID` isn't set, the nodes aren't connected, or nothing is approved there |

```bash
npx vitest run --config vitest.optimusdb.config.ts server/search.test.ts server/searchIndex.test.ts
cd server/python && python -m pytest test_embeddings.py      # one test needs llama-cpp-python and gguf
```

With `SQLITE_VEC=/path/to/vec0.so` the tests compare the vectors in the database, as OptimusDB does.
