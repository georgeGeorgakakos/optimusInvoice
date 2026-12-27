# Search

[← All guides](../README.md#guides)

> **Interactive version:** open [`docs/search/index.html`](search/index.html) in a browser. It runs the real search code on sample invoices and shows each step, with the paper behind it. GitHub shows that file as code, so download it or open it from your copy of the project.

One search finds invoices by product, number, supplier, amount or date, also at your other locations. It works on the **Invoices** page and with **Ctrl+K** on every page.

![Invoices found by meaning](figures/search.png)

*The picture was made with a stand-in for the model. Its percentages mean nothing.*

* [What you can type](#what-you-can-type)
* [Words first, then meaning](#words-first-then-meaning)
* [The research behind each step](#the-research-behind-each-step)
* [How the vectors get into OptimusDB](#how-the-vectors-get-into-optimusdb)
* [Where the embeddings are stored](#where-the-embeddings-are-stored)
* [From a vector back to the invoice](#from-a-vector-back-to-the-invoice)
* [Other locations](#other-locations)
* [Search or Ask your invoices?](#search-or-ask-your-invoices)
* [Settings, files and API](#settings-files-and-api)
* [Limits](#limits)
* [Troubleshooting](#troubleshooting)
* [Papers](#papers)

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

## The research behind each step

Open a step to see what the research says, and what we do differently.

<details>
<summary><b>1. Read what was typed</b>: accents, capitals, numbers, dates</summary>

Rules of our own, in `shared/search.ts`. No paper behind them. They were written for Greek invoices: Greek Α and Latin A are the same, and "Γεωργακάκου" finds "Γεωργακάκος".

</details>

<details>
<summary><b>2. Look for every word</b>: always the first results</summary>

Word search is old, but hard to beat. In the BEIR benchmark, vector models often did worse than BM25, the classic word search, on data they were not trained for [\[2\]](#ref-beir).

**Different here:** we don't use BM25, which gives rare words more weight. Everything must be found, and a found invoice number counts more than a found status.

</details>

<details>
<summary><b>3. Decide what may be replaced</b>: "paper" yes, "2026" no</summary>

This is *filtered vector search*. The fixed condition can run before, after or during the comparison [\[5\]](#ref-fvs). Filtering afterwards can leave too few results [\[6\]](#ref-vdbms).

**Different here:** OptimusDB compares every vector and returns up to 400 texts, and the app filters afterwards. With more than 400 similar texts, some could be missed.

</details>

<details>
<summary><b>4. Compare the meaning</b>: bge-m3 and sqlite-vec</summary>

* bge-m3 puts more than 100 languages into one space, so a question can find a text in another language [\[1\]](#ref-m3).
* SQL with a similarity function is enough for an exact search, without a special index [\[6\]](#ref-vdbms).
* The original text can often be rebuilt from a vector [\[12\]](#ref-inversion). That is why vectors never leave the location that made them.

**Different here:** large systems use an approximate index. We compare with every vector.

</details>

<details>
<summary><b>5. Put the results in order</b>: words first, other locations included</summary>

* Most systems join both lists by score. A weighted sum did better than Reciprocal Rank Fusion [\[4\]](#ref-rrf) in one careful comparison, and needed only a few examples to be tuned [\[3\]](#ref-fusion).
* ZeroRAG searches many computers in another way: the question goes from peer to peer, towards the ones with similar documents [\[11\]](#ref-zerorag). Its authors say that this can leak information.

**Different here:** the lists aren't mixed, because there are no examples to tune a weight yet. Approved invoices are copied to each location, so the question stays on your PC and the search works offline. The price: every location stores all of them.

</details>

### Results for Greek

A Greek study from 2026 with 868 book records and 104 questions, judged by experts [\[7\]](#ref-cup). Books are not invoices, but we found no study of Greek invoices.

| Method | Right one first (Hits@1) | Order of the first 9 (nDCG@9) |
|---|---|---|
| Words (BM25) | 56.7% | 0.544 |
| **bge-m3 alone** | 59.6% | 0.520 |
| Best model for Greek only | 42.3% | 0.372 |
| Best single model | 66.3% | 0.582 |
| **Words and vectors, weighted** | **74.0%** | **0.673** |

The last row is a tuned sum of BM25 and two other models. It is not our search.

It isn't always so: on product descriptions of Brazilian e-invoices, joining both lists did not improve the order. A second model that sorts the first results again was best [\[8\]](#ref-linkage).

### What could make it better

| Idea | Paper | Needs |
|---|---|---|
| A weighted sum of both lists | [\[3\]](#ref-fusion) | Some searches with known answers |
| A second model that sorts the first results again | [\[8\]](#ref-linkage) | Another model, more time for each search |
| Training for Greek and English | [\[10\]](#ref-orpheas) | Training data. No download of ORPHEAS was found |
| Learning from the choices of the clerk | [\[9\]](#ref-lines) | The choices are already stored for the ERP products |

**How to measure it:** write down 50 to 100 real searches with the invoices they should find. Compare words only, vectors only, our order and a weighted sum, with nDCG@10 and Recall@10.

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

## Where the embeddings are stored

In **OptimusDB**, in the table `oi_searchVectors`. It is part of the SQLite file `kbrdbms.db` in the Docker volume `optimusdb-data`, so the embeddings stay when the containers are built again.

One row for each different description:

| Column | What it holds | Example |
|---|---|---|
| `id` | Hash of the model and the text, 40 characters | `3f9a…` |
| `content` | The description | ΣΥΜΜΕΤΟΧΗ ΣΕ ΕΡΕΥΝΗΤΙΚΟ ΠΡΟΓΡΑΜΜΑ |
| `model` | Vectors of different models can't be compared | `bge-m3-Q4_K_M` |
| `vector` | 1,024 numbers, one byte each | |
| `usedFor` | 1 = line of an invoice, 2 = product of your list, 3 = both. The search uses only lines | `1` |
| `createdAt` | When it was made | |

Five invoices with the same description have one row.

**See it yourself**, in PowerShell:

```powershell
$body = @{ method = @{ cmd = "sqldml"; argcnt = 1 }; sqldml = "SELECT content, model, length(vector) AS bytes FROM oi_searchVectors" } | ConvertTo-Json
(Invoke-RestMethod -Method Post -Uri http://localhost:8089/swarmkb/command -ContentType "application/json" -Body $body).data.records
```

`bytes` should be 1024. PowerShell can show Greek letters wrongly, even when they are stored correctly. If the list is empty, look for `[Embeddings]` in `docker logs vlm`.

## From a vector back to the invoice

A vector only says which **descriptions** are similar. It doesn't hold an invoice number.

```mermaid
flowchart LR
  Q["research project"] --> V["Vector of the question"] --> D[("oi_searchVectors")]
  D -->|"id and similarity"| L["Lines with the same id"] --> I["Their invoices"]
```

1. OptimusDB returns the `id` and the similarity of the nearest descriptions.
2. The app calculates the same `id` for the description of each invoice line. Equal `id`, equal text.
3. It shows the invoices of these lines, if the fixed words, such as a date, fit as well.

| Data | Comes from |
|---|---|
| Similar descriptions | `oi_searchVectors` |
| The invoice: number, supplier, date, amounts | `oi_invoices` |
| Its lines | `oi_invoiceLineItems` |
| Approved invoices of other locations | The shared store `oi_shared_invoices` |

[Ask your invoices](ASK_YOUR_INVOICES.md) doesn't use the embeddings. [Product matching](PRODUCT_MATCHING.md) does.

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
* In the desktop app the search by meaning needs the add-on *Search by meaning* (0.4 GB). MySQL has the search by words only.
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

## Papers

For LaTeX: [`references.bib`](search/references.bib).

<!-- references: written by docs/search/make.mjs -->
| | Paper | Why it matters here |
|---|---|---|
| <a id="ref-m3"></a>[1] | Jianlv Chen et al.: [M3-Embedding: Multi-Linguality, Multi-Functionality, Multi-Granularity Text Embeddings Through Self-Knowledge Distillation](https://arxiv.org/abs/2402.03216). *arXiv:2402.03216*, 2024 | The model that makes our vectors. One space for more than 100 languages |
| <a id="ref-beir"></a>[2] | Nandan Thakur et al.: [BEIR: A Heterogeneous Benchmark for Zero-shot Evaluation of Information Retrieval Models](https://arxiv.org/abs/2104.08663). *NeurIPS Datasets and Benchmarks Track*, 2021 | Why we search by words first: vectors alone often lose against words on data they were not trained for |
| <a id="ref-fusion"></a>[3] | Sebastian Bruch, Siyu Gai, Amir Ingber: [An Analysis of Fusion Functions for Hybrid Retrieval](https://doi.org/10.1145/3596512). *ACM Transactions on Information Systems 42(1)*, 2023 | How to join word and vector results. A weighted sum of the scores did better than RRF |
| <a id="ref-rrf"></a>[4] | Gordon V. Cormack, Charles L. A. Clarke, Stefan Buettcher: [Reciprocal Rank Fusion Outperforms Condorcet and Individual Rank Learning Methods](https://doi.org/10.1145/1571941.1572114). *SIGIR, pp. 758–759*, 2009 | The common way to join two ranked lists. We don't use it |
| <a id="ref-fvs"></a>[5] | Yannis Chronis et al.: [Filtered Vector Search: State-of-the-art and Research Opportunities](https://www.vldb.org/pvldb/vol18/p5488-caminal.pdf). *PVLDB 18(12), p. 5488*, 2025 | Vector search together with fixed conditions, such as a date |
| <a id="ref-vdbms"></a>[6] | James Jie Pan, Jianguo Wang, Guoliang Li: [Survey of Vector Database Management Systems](https://arxiv.org/abs/2310.14021). *arXiv:2310.14021*, 2023 | Why an ordinary table is enough: with a similarity function, SQL can already do an exact search |
| <a id="ref-cup"></a>[7] | Katerina Papantoniou et al.: [A Comparative Evaluation of Embeddings and LLMs in a Greek Book Publisher Setting - The CUP Dataset](https://arxiv.org/abs/2607.21274). *SETN 2026, arXiv:2607.21274*, 2026 | The closest study for Greek. It tests bge-m3, too |
| <a id="ref-linkage"></a>[8] | Andre Luiz Firmino Alves et al.: [An Approach for Product Record Linkage Using Cross-Lingual Learning and Large Language Models](https://doi.org/10.5220/0013285000003929). *ICEIS 2025, vol. 1, pp. 63–74*, 2025 | Product descriptions of 6.6 million e-invoice records, in Portuguese |
| <a id="ref-lines"></a>[9] | Chandresh Kumar Maurya et al.: [Online Similarity Learning with Feedback for Invoice Line Item Matching](https://arxiv.org/abs/2001.00288). *arXiv:2001.00288*, 2020 | Matching invoice lines with orders, and learning from the clerk's choices |
| <a id="ref-orpheas"></a>[10] | Ioannis E. Livieris et al.: [ORPHEAS: A Cross-Lingual Greek-English Embedding Model for Retrieval-Augmented Generation](https://arxiv.org/abs/2604.20666). *arXiv:2604.20666*, 2026 | What training for Greek and English can add |
| <a id="ref-zerorag"></a>[11] | Petru Neague et al.: [ZeroRAG: Adaptive Semantic Peer Routing for Decentralized Retrieval-Augmented Generation](https://doi.org/10.1145/3801927.3858412). *Middleware 2026*, 2026 | The other way to search many computers: the question travels, not the documents |
| <a id="ref-inversion"></a>[12] | John X. Morris et al.: [Text Embeddings Reveal (Almost) As Much As Text](https://doi.org/10.18653/v1/2023.emnlp-main.765). *EMNLP 2023, pp. 12448–12460*, 2023 | Why vectors need the same protection as the text |
<!-- /references -->

The papers, the sample invoices and the page are kept in [`docs/search/`](search/). After a change there or in `shared/search.ts`:

```bash
node docs/search/make.mjs           # write the page and the references again
node docs/search/make.mjs --check   # fails when one of them is old
```
