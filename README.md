<div align="center">

# 🧾 OptimusInvoice

**AI invoice automation for Greek and international supplier documents, with a decentralized data layer.**
PDF in → OCR / vision models → validated invoice JSON → product matching with rule learning → approval → ERP.

![Version](https://img.shields.io/badge/snapshot-2026--12--24-0f1629)
![Database](https://img.shields.io/badge/database-OptimusDB-E8472A)
![Node](https://img.shields.io/badge/node-22-339933)
![Python](https://img.shields.io/badge/python-3.11-3776AB)
![Containers](https://img.shields.io/badge/containers-9-E8472A)
![Engines](https://img.shields.io/badge/extraction%20engines-8%20active-1e3a5f)
![CPU-first](https://img.shields.io/badge/runs%20on-CPU%20%7C%20GPU-475569)
![License](https://img.shields.io/badge/license-MIT-7c3aed)

*Optimus Research · George Georgakakos*
*Information Management Unit (IMU) · Institute of Communication and Computer Systems (ICCS), NTUA*

**[▶ Interactive demo: decentralized invoice management for a retail chain](docs/demo/decentralized-retail.html)**

</div>

> **Database: OptimusDB.** This deployment keeps all of its data in an **OptimusDB** node (`DB_BACKEND=optimusdb`, the default since 2026-12-07). The architecture figure still shows the MySQL option; MySQL remains in the code only to migrate old data ([§6.2](#62-database-optimusdb)).

<p align="center">
  <img src="docs/figures/optimusinvoice_architecture.drawio.svg" alt="OptimusInvoice runtime architecture: app, OptimusDB data layer, vlm-service dispatcher and six model sidecars" width="100%"/>
</p>

---

## Guides

| I want to… | Open |
|---|---|
| **Start here:** see how it works and what each button calls | **[How it works](docs/HOW_IT_WORKS.md)** |
| Teach the app a supplier's invoice, or fix one that waits for me | [Template Studio](docs/TEMPLATE_STUDIO.md) |
| Teach it a foreign date, a number format or what a line means, and share that with other locations | [Reading knowledge](docs/READING_KNOWLEDGE.md) |
| Upload one PDF with several invoices | [Several invoices in one PDF](docs/SEVERAL_INVOICES.md) |
| Understand accuracy, chance and model confidence, and what the app adds on top of the models | [Accuracy](docs/ACCURACY.md) |
| Check an invoice beside its PDF, with the keyboard | [Check side by side](docs/CHECK_SIDE_BY_SIDE.md) |
| Make it quicker, and measure every combination on my computer | [Speed](docs/SPEED.md) |
| Find out which model is best for my invoices | [Test bench](docs/TEST_BENCH.md) |
| Ask a question about my invoices | [Ask your invoices](docs/ASK_YOUR_INVOICES.md) |
| Find an invoice by product, number, amount or meaning, at any location | [Search](docs/SEARCH.md) |
| Know where the embeddings are stored, and how they lead to an invoice | [Embeddings](docs/SEARCH.md#where-the-embeddings-are-stored) · [From a vector to the invoice](docs/SEARCH.md#from-a-vector-back-to-the-invoice) |
| Know which model answers the questions | [Which model is used](docs/ASK_YOUR_INVOICES.md#which-model-is-used) |
| Try the search step by step, and see the papers behind it | [The research](docs/SEARCH.md#the-research-behind-each-step) · interactive page: [`docs/search/index.html`](docs/search/index.html) |
| Know where the answers come from, and whether RAG or embeddings are used | [Data](docs/ASK_YOUR_INVOICES.md#where-the-data-comes-from) · [RAG and embeddings](docs/ASK_YOUR_INVOICES.md#is-rag-used-are-embeddings-used) |
| Find a product although the words are different, and compare suppliers' prices | [Product matching by meaning](docs/PRODUCT_MATCHING.md) |
| Measure how well products are matched, with and without other locations | [How well does it work?](docs/PRODUCT_MATCHING.md#how-well-does-it-work) |
| See the ledger, a supplier's account, VAT and withheld tax | [Ledger, payments and tax](docs/LEDGER_AND_PAYMENTS.md) |
| Know what to pay and when, and which invoice never came | [Payments](docs/LEDGER_AND_PAYMENTS.md#payments-and-due-dates) · [Missing invoices](docs/LEDGER_AND_PAYMENTS.md#invoices-that-didnt-arrive) |
| Prepare the myDATA categories and E3 codes | [myDATA categories](docs/LEDGER_AND_PAYMENTS.md#mydata-categories) |
| Estimate the emissions behind the purchases | [Carbon estimate](docs/CARBON.md) |
| Compare locations, explain changes, and see your own inflation, a forecast and unusual invoices | [Analytics](docs/ANALYTICS.md) |
| Read the research behind the analytics, with references and an experiment | [Method of each analysis](docs/ANALYTICS.md#the-nine-questions) · [Totals without a central server](docs/ANALYTICS.md#totals-without-a-central-server) · [References](docs/ANALYTICS.md#references) |
| Install it on Windows or Linux without Docker | [Desktop app](docs/DESKTOP.md) |
| Create the installation file for Windows or Linux | [Installer](installer/README.md) |
| Run it with Docker | [Deployment](#15-deployment) |
| Understand the savings on the Dashboard, or calculate the ROI | [Savings and ROI](docs/SAVINGS_AND_ROI.md) |
| See every framework, library, model and service, with licences | [Technologies](docs/TECHNOLOGIES.md) |
| Find out why something does not work | [Operations & health](#17-operations--health) |

<details>
<summary><b>All other guides</b></summary>

| Topic | Guides |
|---|---|
| **Database** | [OptimusDB backend](docs/DATABASE_BACKENDS.md) |
| **Reading invoices** | [Document handling](docs/OptimusInvoice_docHandling.md) · [Backend pipeline](docs/BACKEND_PIPELINE.md) · [Line-item geometry](docs/OptimusInvoice_LineItemExtractionGeometry.md) |
| **Engines and models** | [Engine routing](architecture.md) · [AI extraction stack](docs/OptimusInvoiceVLMAIExtractionStack.md) · [Model versions](docs/MODEL_VERSIONS.md) · [Gemma backends](docs/GEMMA_BACKENDS.md) · [Why llama.cpp](docs/WHY_LLAMA_CPP.md) |
| **Development** | [Technical documentation](docs/OptimusInvoice_TechnicalDoc.md) · [Build output](docs/BUILD_OUTPUT.md) · [Planned features](BACKEND_FEATURE_SPECS.md) · [Model benchmark](vLMBenchmark/README.md) |
| **History** | [First VLM architecture](docs/VLM_ARCHITECTURE.md) |

Some of these describe earlier versions. The [documentation map](#5-documentation-map) says how current each one is.

</details>

---

## Contents

| | | |
|---|---|---|
| [1. What it does](#1-what-it-does) | [8. How a PDF becomes JSON](#8-how-a-pdf-becomes-json) | [15. Deployment](#15-deployment) |
| [2. OptimusDB integration](#2-optimusdb-integration) | [9. Processing lifecycle](#9-processing-lifecycle) | [16. Configuration](#16-configuration) |
| [3. Decentralized retail scenario](#3-decentralized-retail-scenario) | [10. Product matching & rule learning](#10-product-matching--rule-learning) | [17. Operations & health](#17-operations--health) |
| [4. What's changed](#4-whats-changed) | [11. Multi-client profiles & ΓΕΜΗ](#11-multi-client-profiles--γεμη-lookup) | [18. Known issues & tech debt](#18-known-issues--tech-debt) |
| [5. Documentation map](#5-documentation-map) | [12. User interface](#12-user-interface) | [19. Roadmap](#19-roadmap) |
| [6. Architecture](#6-architecture) | [13. API reference](#13-api-reference-trpc) | [20. Keeping this README current](#20-keeping-this-readme-current) |
| [7. Extraction engines](#7-extraction-engines) | [14. Repository layout](#14-repository-layout) | |

---

## 1. What it does

OptimusInvoice removes manual data entry for supplier invoices going into an ERP (SoftOne today).

* **Skips the model when it can.** A clear digital invoice is read from its text and layout in about a second, with no AI model, when its own numbers prove the result. For other suppliers you can teach the layout once in **[Template Studio](docs/TEMPLATE_STUDIO.md)** by drag and drop.
* **Reads anything.** Every digital PDF is read from its text layer, and a text model maps the unclear ones. Clear scans are read the same way after a light OCR. Other scanned documents go through **MinerU**, **Surya OCR** or **PaddleOCR PP-StructureV3**. Hard layouts can be sent to one of four local **vision-language models** (Qwen2.5-VL, Gemma 3, Qwen3-VL, Qwen3.5).
* **Understands Greek invoices.** myDATA / ΑΑΔΕ headers (MARK, UID, authentication code, provider), ΑΦΜ / ΔΟΥ / ΓΕΜΗ, Greek number formats (`1.234,56`), the combined *Τιμολόγιο Πώλησης – Δελτίο Αποστολής*, credit notes, CMRs and dispatch notes.
* **Checks its own work.** The invoice's arithmetic (qty × price, Σ lines, VAT, totals) is used to repair, validate and score every extraction. Vision results are flagged for review and never silently "fixed".
* **Runs as a desktop app.** One installer for Windows and one for Linux, without Docker. Models are downloaded inside the app when someone needs them ([docs/DESKTOP.md](docs/DESKTOP.md)).
* **Learns supplier codes.** You keep your ERP product list in the app (edit, import and export Excel or CSV). Choose a product for an invoice line once, and the next invoice of that supplier uses it. After three choices with the same pattern the app learns a rule ([§10](#10-product-matching--rule-learning)).
* **Shares approved invoices between locations.** Each location runs its own app and OptimusDB node, and sees what the others approved, with a warning before the same invoice is approved twice ([§2.6](#26-sharing-approved-invoices-between-locations)).
* **Stores everything in OptimusDB.** Invoices, the processing queue, mappings, rules and settings live in the SQLite knowledge base of an **OptimusDB** node, our decentralised data store from the Swarmchestrate project ([details](docs/DATABASE_BACKENDS.md)).
* **Runs offline on a CPU box.** All models are pre-downloaded into `./model_cache`, and every model stack lives in its own container. A GPU compose file is available for OCI A10 VMs.
* **Survives real life.** A persistent queue in OptimusDB means uploads return instantly, work continues after the browser closes, and invoices are deferred (not failed) while models warm up after a restart.

---

## 2. OptimusDB integration

### 2.1 What OptimusDB is

[OptimusDB](https://github.com/georgeGeorgakakos/optimusdb) is a decentralized knowledge base developed within the EU Horizon Europe **Swarmchestrate** project (Grant #101135012). One node is one Go process with:

| Layer | What it gives OptimusInvoice |
|---|---|
| **libp2p transport** (`:4001`) | Peer discovery and direct node-to-node links, with no central broker |
| **Replicated document stores** (CRUD) — `crudput`, `crudget`, `crudupdate`, `cruddelete` | Invoice documents that **replicate to every peer**, so head office sees a store's invoices without polling |
| **Embedded RDBMS knowledge base** (`kbrdbms.db`) — `sqldml`, `sqlselect` | Full relational tables for one node: queue, line items, joins, `GROUP BY` analytics |
| **sqlite-vec** | Search by meaning: the app stores the vectors of product descriptions here and OptimusDB compares them ([guide](docs/SEARCH.md)) |
| **Election / coordinator layer** (reputation-based) | A coordinator role for jobs that must run once in the swarm, such as ERP posting |
| **HTTP API** (`:8089`, prefix `/swarmkb`) | One endpoint, `POST /swarmkb/command`, carries every command as JSON |

### 2.2 Integration levels and status

| Level | What it does | Where | Status |
|---|---|---|---|
| **L1 · Catalogue push** | Pushed each finished invoice to a catalogue address | – | ❌ **Removed** (24 Dec 2026). OptimusDB has no such address. L3 replaces it |
| **L2 · OptimusDB as the main database** | `DB_BACKEND=mysql\|optimusdb`. Every Drizzle query is translated to the node's RDBMS SQL and run through `sqldml` on one node | `server/optimusdb/` adapter, `scripts/migrate-mysql-to-optimusdb.ts`, `docs/DATABASE_BACKENDS.md` | ✅ **In `main` and the default since 2026-12-07** (`DB_BACKEND=optimusdb`). Runs against the real `ghcr.io/georgegeorgakakos/optimusdb` node; 35/35 adapter tests on MariaDB and a mock node |
| **L3 · Decentralized multi-site** | One node per site; working data stays local, approved invoices replicate as documents. Templates and [reading knowledge](docs/READING_KNOWLEDGE.md) are offered to the others. Later: shared product rules, and one coordinator that posts to the ERP | `server/sharedInvoices.ts`, `server/locationsRouter.ts`, **Locations** page, [§2.6](#26-sharing-approved-invoices-between-locations). Full design in [§3](#3-decentralized-retail-scenario) | 🧪 **First step in the code** (24 Dec 2026): sharing approved invoices. Tested with two apps on mock nodes; run `Test-TwoLocations.ps1` to check two real nodes |

> **`main` runs on OptimusDB (L2).** MySQL is kept only as a migration source. L3 builds on L2.

### 2.3 How L2 works

<p align="center">
  <img src="docs/figures/optimusdb_data_layer.drawio.svg" alt="OptimusDB data layer: DB_BACKEND switch, L2 adapter, OptimusDB node internals, peers and the three integration levels" width="100%"/>
</p>

* **One schema, two databases.** The `oi_*` tables are generated from `drizzle/schema.ts`, so a column added there appears in both.
* **Safe SQL without parameters.** `sqldml` takes one SQL string. Any risky value is written as a hex literal, which rules out injection and stops OptimusDB's keyword rewriting (` Name `, ` Order `) from touching search text.
* **No cross-node leakage.** `sqldml` is served by `SQLDMLWithPeerFallback()`: a SELECT with zero local rows is re-run on every peer. The adapter adds a hidden sentinel row to every SELECT, so a node never picks up another node's queue or users.
* **Exact row counts.** Writes return only `{"status":"success"}`. Each UPDATE/DELETE first runs a `SELECT COUNT(*)` with the same `WHERE`, inside the serialised write section, which the queue claim relies on.
* **Ids.** Responses carry no insert id, so the app assigns ids in-process (one app instance per table prefix).
* **Migration.** `pnpm db:migrate:optimusdb` copies MySQL → OptimusDB (ids, relations, Greek text, dates). It refuses a non-empty target unless you pass `--force`.

### 2.4 What is stored where

| Data | MySQL (migration source only) | OptimusDB backend (L2, default) | Replicates to peers? |
|---|---|---|---|
| Users, configuration, queue, invoices, line items, mappings, rules, approvals | MySQL tables | `oi_*` tables in the node's RDBMS (`kbrdbms.db`) | ❌ `sqldml` writes stay on the node you call |
| Approved invoices with their lines (L3) | – | Document store `oi_shared_invoices` via `crudput`, when `SITE_ID` is set | ✅ yes |
| Names of the locations | – | Document store `oi_locations` | ✅ yes |
| Daily totals of the work, without names or invoices | – | Document store `oi_work_totals` | ✅ yes |
| Supplier templates | `supplierTemplates` | `oi_supplierTemplates` | ❌ not yet |
| PDFs | `data/uploads/` on the app's disk | same (see [§18 #18](#18-known-issues--tech-debt)) | ❌ (L3 option: IPFS file ingest) |
| Extraction archive | `extractions/<date>/<client>/…json` on disk | same | ❌ |

### 2.5 Turning it on

```env
# .env in the repo root
DB_BACKEND=optimusdb
COMPOSE_PROFILES=optimusdb
# OPTIMUSDB_URL=http://optimusdb:8089   # default: the bundled container
# OPTIMUSDB_URL=http://10.0.0.5:8089    # or an existing node / cluster
```

```powershell
$env:OPTIMUSDB_URL="http://localhost:8089"; pnpm db:migrate:optimusdb   # optional: copy MySQL data first
.\deployDockerFull.ps1                                                  # starts optimusdb instead of optimus-mysql
```

Both are already the defaults in `.env.example` and `deployDockerFull.ps1`. Node volumes, the TinyLlama model and the upgrade steps are in [§6.2](#62-database-optimusdb).

### 2.6 Sharing approved invoices between locations

<p align="center">
  <img src="docs/figures/locations.png" alt="Locations page with two connected locations and the invoices each one approved" width="90%"/>
</p>

Each location has its own app and OptimusDB node. When a clerk approves an invoice, or posts it to the ERP, one document goes to a replicated store and OptimusDB copies it to the connected nodes. Other locations can see it, but not change it.

* **Nothing else is shared.** Drafts, the queue, users and PDFs stay where they are.
* **Duplicates.** The same supplier ΑΦΜ, number and date gives the same key at every location. Approving or posting such an invoice again needs a confirmation. If one of the three was not read, the clerk is told that it was not checked.
* **No overwriting.** Each location writes only its own documents. Two nodes that write the same `_id` would replace each other's version.
* **Lost connection.** An invoice that could not be written is retried every 30 seconds. OptimusDB brings the nodes up to date when they are connected again.

| Variable (app) | Example | Purpose |
|---|---|---|
| `SITE_ID` | `athens` | Turns sharing on. Different at every location; `a-z 0-9 - _` |
| `SITE_NAME` | `Αθήνα` | Name shown to the others |
| `SHARE_SYNC_MS` | `30000` | Time between retries |

**Try it on one computer:** two apps and two nodes that share the extraction service.

```powershell
.\Start-TwoLocations.ps1      # http://localhost:3000 and http://localhost:3001
.\Test-TwoLocations.ps1       # checks that two real nodes copy documents both ways
.\Start-TwoLocations.ps1 -StopSecond
```

> **Not for real sites yet.** A connected OptimusDB node can run SQL on its peers, and the node has no private network key. Different sites need a VPN, and that gap has to be closed first ([§18 #19](#18-known-issues--tech-debt)).

### 2.7 Trade-offs

| Topic | Note |
|---|---|
| Replication | SQL tables are node-local. Back up the node's `optimusdb-data` volume, or use L3 document replication for what must be shared |
| Throughput | One HTTP round-trip per statement (two for UPDATE/DELETE); OptimusDB runs its RDBMS on a single connection |
| Transactions | None over the proxy; the queue claim uses an optimistic, count-checked update instead of `FOR UPDATE SKIP LOCKED` |
| Catalogue noise | OptimusDB creates a catalogue entry for every SQL `INSERT`. A per-table opt-out in OptimusDB is recommended |
| Extra model | The OptimusDB container starts its own TinyLlama 1.1B server for metadata features; OptimusInvoice does not use it |

---

## 3. Decentralized retail scenario

> **[▶ Open the interactive demo](docs/demo/decentralized-retail.html)** (a single offline HTML file: download it and open it in a browser, or serve `docs/` with GitHub Pages). It simulates a retail chain with three stores, a delivery tablet, head office and the ERP. You can scan invoices, cut a store's network, change each site's operating mode and watch the documents sync, deduplicate and post.

This is a **reference design (L3)**. It shows how the pieces in §2 fit a real multi-site retailer. Only the sharing of approved invoices is in the code ([§2.6](#26-sharing-approved-invoices-between-locations)); the rest is not.

### 3.1 The problem

A retailer with many stores receives supplier invoices and delivery notes **at the store**, often on paper, from drivers, at 6 a.m., with a weak or no network. Today these are scanned or carried to head office, keyed into the ERP days later, and mismatches with the goods received surface at month-end.

### 3.2 Topology

<p align="center">
  <img src="docs/figures/decentralized_retail_topology.drawio.svg" alt="Retail chain topology: head office coordinator and ERP, three store nodes with different modes, dock tablet edge node" width="100%"/>
</p>

### 3.3 Three operating modes, one data model

Each site picks the mode that suits it. All of them produce the same invoice document, so head office sees one consistent ledger.

| Mode | Who uses it | Flow | Where extraction runs | When HQ sees it |
|---|---|---|---|---|
| **Direct to HQ / ERP** | Well-connected stores, central AP team | Scan → send PDF to HQ → HQ extracts, matches, approves → ERP | Head office | Seconds |
| **Daily accounting process** | Stores with a back-office clerk | Scan through the day → local queue → at **day close** the clerk reviews, approves the batch → replicate | Store node (CPU) | At day close |
| **Tablet offline-first** | Receiving dock, drivers, kiosks, sites with no network | Camera scan → stored on the tablet's own node → matched against the delivery note → syncs when the link returns | Tablet (light) or store / HQ (deferred) | When back online |

### 3.4 Offline-first tablet flow

```mermaid
sequenceDiagram
    autonumber
    actor C as Store clerk
    participant T as Tablet node
    participant S as Store node
    participant H as HQ coordinator
    participant E as ERP
    C->>T: photograph invoice + delivery note
    T->>T: save PDF + draft doc (status=captured)<br/>id = supplier ΑΦΜ + number + date
    Note over T: no network: keep working
    T--)S: link back: the CRUD store replicates the doc
    S->>S: extract (pdfplumber or Qwen3.5-4B), match lines
    S->>S: compare with goods received
    S--)H: doc status=approved_local replicates
    H->>H: elected coordinator dedupes by content id
    H->>E: post invoice (once)
    E-->>H: ERP document number
    H--)T: status=posted replicates back to every node
```

### 3.5 Design rules

| Rule | Why |
|---|---|
| **Content-addressed invoice id** = hash of supplier ΑΦΜ + invoice number + issue date (+ myDATA MARK when present) | The same invoice scanned twice, at two stores or on two tablets, collapses into one document instead of a duplicate payment |
| **Working tables stay local** (L2 `oi_*` RDBMS), **finished documents replicate** (CRUD `crudput`) | Queue and matching need SQL and stay fast locally; head office only needs the outcome |
| **Single writer to the ERP** | Only the elected coordinator posts. Another node takes over if it disappears, and the ERP number written back stops a second post |
| **Monotonic status** `captured → extracted → approved_local → posted` | A merge keeps the furthest status, so concurrent edits from offline nodes never move an invoice backwards |
| **Model per tier** | Tablet: capture only, or pdfplumber for digital PDFs. Store: CPU models (Qwen3.5-4B, MinerU). HQ: GPU and the heavy vision models for whatever the edge flagged `needs_review` |
| **Rules travel** | Learned transformation rules and supplier mappings replicate, so a correction made in one store improves matching in all of them |

### 3.6 From here to there

| Needed for L3 | Status |
|---|---|
| OptimusDB as database (L2) | ✅ done (default) |
| Replace the L1 client with `crudput` / `crudget` document sync on `/swarmkb/command` | ✅ in the code, for approved invoices |
| Same key for the same invoice at every location | ✅ in the code, as a duplicate warning |
| Status merge rule between sites | ⬜ to do |
| ERP posting only on the coordinator (OptimusDB `election`) | ⬜ to do |
| Tablet capture app (PWA or Electron build) with an embedded edge node | ⬜ to do |
| Replication of templates, mappings and rules | ⬜ to do (works per location now, §10) |

---

## 4. What's changed

> The lean source snapshot has no git history. This changelog is rebuilt from the dated snapshots kept in the repo (`vlm-service/Dockerfile_28032026`, `vlm-service/Dockerfile_22062026`, `docker-compose_23062026.yml`, `docker-compose_18072026.yml`), from the dates inside the docs, and from code compared against the previous README (which still described the pdfplumber-only v2.0 of early 2026).

```mermaid
timeline
    title OptimusInvoice evolution (2026)
    Early 2026   : pdfplumber + Tesseract.js extraction
                 : ML matcher + rule learning
                 : SoftOne client, Electron shell
    Mar 2026     : vlm-service container (Surya OCR + Qwen2.5-3B GGUF semantic LLM)
                 : Regex parser fallback (8 layouts)
    Jun 2026     : Full compose stack (app, mysql, vlm, qwen-vl, gemma-vl, mineru)
                 : Gemma moved to llama.cpp GGUF (≈15× faster)
                 : Persistent queue + warm-up deferral, extraction archive
                 : Client profiles, myDATA + dispatch fields, vision validator
    Jul 2026     : Qwen3-VL-8B and Qwen3.5-4B llama-server sidecars
                 : OCI prod + GPU compose variants
    Oct 2026     : PaddleOCR PP-StructureV3 sidecar (+ optional KIE via qwen35)
                 : MinerU only as a sidecar, scans auto-routed to it
                 : Bulk actions, ΓΕΜΗ profile lookup, this README
    Dec 2026     : OptimusDB as the only database (volumes + TinyLlama fixed)
                 : Semantic LLM actually runs again (context budget fix), compact JSON output
                 : Gemma truncation repair, guided engine picker, new starting screen
                 : Template Studio, clear invoices read without a model
                 : Approved invoices shared between locations
```

### 4.1 Extraction stack: from one script to nine containers

| Area | Before (previous README) | Now |
|---|---|---|
| Text PDFs | `invoice_extractor_advanced.py` via pdfplumber, spawned per request | **pdfplumber pre-flight inside `vlm-service`** (≈0.1 s). NUL/control chars are stripped at the source because they used to crash `spawn()` in matching |
| Scanned PDFs | Tesseract.js (WASM) in Node | **MinerU sidecar** is picked automatically when healthy. **Surya 0.6.13** is the fallback. **PaddleOCR PP-StructureV3** can be selected explicitly |
| Understanding | Regex per layout | **Qwen2.5-3B Q4_K_M semantic LLM** (llama-cpp, temp 0, `n_ctx` **8192**). It waits up to **180 s** for the model on first boot instead of 30 s, because the regex fallback produced wrong line items |
| Vision engines | none (roadmap item) | **qwen_vl_local** (Qwen2.5-VL-3B), **gemma_vl_local** (Gemma 3 4B GGUF), **qwen3vl_local** (Qwen3-VL-8B, llama-server b6907), **qwen35_local** (Qwen3.5-4B, llama-server b9828, reasoning off) |
| Isolation | single Python env | One container per conflicting stack: Surya needs `transformers==4.46.3`, Qwen-VL 5.4.0, MinerU torch 2.7 + transformers 4.57, Paddle 3.x, Qwen3.5 a newer llama.cpp |
| Vision safety | n/a | `vision_postprocess.py` (number, VAT and currency repair against pdfplumber reference text) and `vision_validator.py` (**flag, never fix**, `needs_review`) |
| Escalation | n/a | Low-confidence → Qwen-VL escalation exists but is **off by default** (`VLM_ESCALATION=0`): on CPU it can cost 30+ min per invoice |

### 4.2 Accuracy & domain logic

| Module | What it adds |
|---|---|
| `client_profile.py` + `data/client_profiles/*.json` | Replaces the hard-coded Ferryscanner identity with a per-tenant profile (e.g. `metro.json`), so the parser knows **who the recipient is** and never mistakes it for the issuer. The file is hot-reloaded on mtime change |
| `mydata_fields.py` | MARK, UID, authentication code and e-invoicing provider across Epsilon Net, IMPACT, SoftOne, Entersoft and Galaxy label variants (METRO PoC §6) |
| `dispatch_fields.py` | Dispatch date, vehicle number and purpose for combined ΤΔΑ documents that classify as `invoice` |
| `document_classifier.py` | Adds `cheque` / `unknown`, so bank cheques are no longer forced into invoice fields (e.g. an IBAN read as a total) |
| `arithmetic_validator.py` · `geometric_columns.py` · `ensemble_extractor.py` · `vlm_constrained.py` | The **ensemble** replaces the old waterfall. Geometric (right-aligned, centre-x) column reconstruction, constrained-schema VLM and the legacy parser compete, and the invoice's own arithmetic picks the winner. Wired into the legacy `invoice_extractor_advanced.py` path. See [Line-item geometry](docs/OptimusInvoice_LineItemExtractionGeometry.md) |
| `supplier_layout_profiles.py` | Per-supplier column x-positions, unit normalisation to myDATA units (ΤΕΜΑΧΙΟ, ΚΙΛΟ, ΛΙΤΡΟ…), success stats |
| `semantic_extractor._normalize_number` | Multi-unit quantity fix (`1.437` vs `1,437`), VAT hallucination guard, totals reconciliation |

### 4.3 Processing, data & UI

| Area | What's new |
|---|---|
| **Persistent queue** | `invoices.process` now only *enqueues*. `queueWorker.ts` claims jobs with `FOR UPDATE SKIP LOCKED`, retries up to 3×, recovers orphaned `processing` rows on boot, and **defers without penalty** while the VLM is warming up (`VLM_NOT_READY`) |
| **`invoiceProcessor.ts`** | Extraction logic moved out of the 1,500-line router into a reusable pipeline. It writes live progress strings and records which engine ran |
| **Extraction archive** | `extractionExporter.ts` writes every finalised extraction atomically to `extractions/<date>/<client>/<invoice>_<HHmmss>.json` (path-traversal safe). It has its own page and API |
| **Client profile page** | `/settings/client-profile`: edit the active tenant profile, or draft one from **ΓΕΜΗ Open Data** by ΑΦΜ |
| **Queue page** | `/queue`: live status, retry, cancel, batch enqueue |
| **Invoice list** | Filter bar, bulk selection, bulk process / approve / delete |
| **Approvals** | Submit / decide / history, **many at once**, **duplicate auto-reject**, export of approved invoices |
| **Configuration** | 8 selectable engines plus 4 shown as disabled, a live VLM status grid with preload buttons, a native-text toggle, ML thresholds, and ERP connector forms (SoftOne live; SAP B1, Dynamics and Custom are forms only) |
| **UX** | Command palette (⌘/Ctrl-K), keyboard shortcuts + help, branded empty states, CSV / XLSX export, processing timeline, a marketing-style landing page (`/`) |

### 4.4 Operations & deployment

| Script / file | Purpose |
|---|---|
| `deployDockerFull.ps1` | **Main deploy path.** Stages every service's Python from `server/python/` with SHA-verified copies, builds, runs smoke tests and probes health (now includes paddle-ocr) |
| `deploySolutionLocal.ps1` | Legacy local dev deploy (starts MySQL). For OptimusDB, run the app on the host as in §15 *Development*, or use `deployDockerFull.ps1` |
| `docker-compose.prod.yml` | OCI VM: pre-loaded images (`docker load`), only `:3000` exposed, DB and models internal |
| `docker-compose.GPU.yml` | OCI GPU VM (e.g. VM.GPU.A10.1): CUDA llama.cpp images, `--n-gpu-layers`, NVIDIA device reservations |
| `Download-Qwen3VL.ps1` · `Download-Qwen35.ps1` · `Download-PaddleModels.ps1` · `Download-MineruWheels.ps1` · `Download-VlmWheels.ps1` | One-shot, offline-first pre-downloads of weights, wheels and pinned images |
| **`DB_BACKEND=optimusdb`** | The whole data layer runs on OptimusDB (SQLite KB via `sqldml`). It is the default in compose, `.env.example` and `deployDockerFull.ps1`, which also downloads the TinyLlama model the OptimusDB image needs. `pnpm db:migrate:optimusdb` copies data from an old MySQL install. See [DATABASE_BACKENDS.md](docs/DATABASE_BACKENDS.md) |
| `Show-OptimusConfig.ps1` | Dumps `.env` (secrets masked), DB `settingsJson` and container health |
| `compress-optimusInvoice-lean.ps1` · `git_OptimusInvoice.ps1` | Source-only ZIP (no `.git`, wheels or weights) and the GitHub upload helper |
| `vLMBenchmark/` | Ollama-based kit to score candidate VLMs against your own invoices before integrating them |

### 4.5 December 2026: OptimusDB-only, faster extraction, new screens

| Area | Problem found | Fix |
|---|---|---|
| **OptimusDB container** | The node froze after opening the `kbdata` store and never started its HTTP API on 8089. Cause: the IPFS block store (`/root/swarmkbIpfs`) was not in a volume, so every container recreate deleted the blocks while the OrbitDB stores in `optimusdb-data` survived and waited forever for them | Second volume **`optimusdb-ipfs:/root/swarmkbIpfs`** in both compose files. Reset `optimusdb-data` once after upgrading (§6.2) |
| **TinyLlama in OptimusDB** | The published image ships a **0-byte** `/models/tinyllama-1.1b-chat-v1.0.Q4_K_M.gguf`, so llama-server crash-looped (`invalid magic characters`) | Compose mounts `./optimusdb-models/…gguf` over it; `deployDockerFull.ps1` downloads it (≈640 MB) on first run |
| **Sign-in / 404** | With no OAuth, the app signs everyone in as the built-in admin. When the database was unreachable that failed, and the app redirected to `/login`, a route that doesn't exist | `getLoginUrl()` no longer returns `/login`; `main.tsx` doesn't redirect without OAuth; the new starting screen offers a retry and says to check OptimusDB |
| **Semantic LLM never ran** | Prompt ≈2.9k tokens + fixed `max_tokens=1500` > `n_ctx` 4096 → *every* invoice fell back to the regex parser (`Requested tokens (4356) exceed context window`) | `semantic_extractor.py` measures the prompt, trims long texts head+tail, gives the answer the remaining room; `LLAMA_N_CTX=8192`, `SEMANTIC_MAX_TOKENS=2048` |
| **Speed (paper §8)** | Pretty-printed JSON with ~30 mostly-null party keys; `LLAMA_N_BATCH` / `LLAMA_N_THREADS_BATCH` set but never passed to llama.cpp | Compact single-line JSON with null keys omitted (restored after parsing, so downstream is unchanged); batch settings passed through; per-call token stats logged and stored as `_semantic_tokens` |
| **Gemma empty result** | `GEMMA_MAX_NEW_TOKENS=512` cut the JSON before the totals, and the repair step turned a half-written key into invalid JSON, discarding everything | Trim-to-last-complete-field repair; compact prompt with totals before line items; `GEMMA_MAX_NEW_TOKENS=1536` |
| **Gemma accuracy & speed** | On a digital PDF Gemma read digits from pixels (wrong ΑΦΜ, year, street) and ignored the compact-output instruction (indented JSON full of nulls) | **Text grounding:** the PDF's text layer goes into the prompt with the image, and Gemma is told to copy values from it (`GEMMA_TEXT_GROUNDING=1`). **JSON grammar:** optional schema grammar (`GEMMA_JSON_GRAMMAR=1`). **Off by default**: on Gemma's ~262k-token vocabulary it made generation ~6× slower (1.1 tok/s); nulls are dropped after parsing instead. Context 8192; answer budget sized to the remaining room; token stats in the log |
| **Processing time per invoice** | A Gemma run took ~9 minutes and the GUI showed no duration | Every invoice now records its timing in `extractedData._timing`. The **Invoices** list shows a coloured chip per row (green < 1 min, amber < 4 min, red above) with a tooltip, and the invoice page shows **Processing Time** with the extraction · engine · queue breakdown. CSV export has a `Processing Time (s)` column. The Gemma log now splits `image+prompt` time from `generation` time and tok/s. Only invoices processed after this update show the breakdown |
| **Gemma never saw the PDF text** | `pdfplumber` was not installed in the Gemma image, so the native-text read failed silently: no text grounding, no ΑΦΜ/VAT cross-check, and the debug panel showed the model's JSON as "Raw OCR text" | `pdfplumber` added to `gemma-vl-service/Dockerfile` (wheels were already downloaded). The log line `[GemmaVL] Inference start … grounded=yes` confirms it. Prompt reworded to *leave keys out* (the grammar can't forbid the string `"null"`); `"null"`-like strings are cleaned after parsing |
| **Configuration → engine** | One long dropdown with unmeasured timings | **Guided picker** (3 questions → recommendation + why + processing path) with an **Advanced** comparison table; every speed figure says where it comes from (`client/src/components/EngineSelector.tsx`) |
| **Starting screen** | Generic sign-in card | Split layout with the read → match → post story and the **IMU / ICCS** affiliation (logos in `client/public/logos/`) |
| **vlm memory cap** | `mem_limit` sat inside `environment:` | Moved to service level for `vlm` (other services: §18 #2) |
| **Extractions page empties** | `/app/extractions` (the JSON exports listed on the Extractions page) was not a volume, so every app rebuild/recreate deleted them | Named volume **`extractions:/app/extractions`** in all three compose files. Files lost before this change cannot be recovered; reprocess the invoices to regenerate them |
| **Greek myDATA invoices** | Vision models took the 15-digit ΜΑΡΚ as the invoice number; line `totalPrice` was ambiguous between "Αξία" and "Τελ. Αξία" | Both prompts now map Σειρά + Α.Α. → invoiceNumber ("Α 62"), ΜΑΡΚ → mark, line total = net "Αξία", Παρακρατούμενοι → withholding, Πληρωτέο → payable |

### 4.6 24 December 2026: reading without a model, Template Studio, locations

| Area | Before | Now |
|---|---|---|
| **Speed on digital PDFs** | One simple invoice took **5 min 22 s** on the author's PC. 320 s of that was Qwen2.5-3B reading 4,835 tokens, 3,798 of them our own fixed instructions | A clear invoice is read by `read_auto()` with no model. The same PDF took 0.5 s in a test on another machine |
| **Unclear header** | The full extraction | When lines and totals are proven, the model gets one short question (about 1,200 tokens). An answer that isn't printed on the invoice is refused |
| **Full extraction** | The instructions were read during the first invoice | They are read after startup and kept in llama.cpp's cache, in steps that give way to an invoice. The log times reading and writing separately |
| **Surya** | Loaded at every startup, next to the text model | Loads only when a scan needs it (`SURYA_PRELOAD=1` for the old behaviour) |
| **Template Studio** | – | Drag and drop, automatic placement, changes by prompt, try-out on earlier invoices. See the [guide](docs/TEMPLATE_STUDIO.md) |
| **Scans** | Always needed an engine that reads pictures | Tesseract gives the words their places, so Template Studio and the page layout read scans too. See the [guide](docs/TEMPLATE_STUDIO.md#scanned-invoices) |
| **Two lanes** | One invoice after the other, so all waited behind a slow one | Invoices that need no model go past those that do. Every step is timed. See the [guide](docs/SPEED.md) |
| **Approving many invoices** | One by one | Select all or some, see the sum and the open points, approve once. Duplicates are left out |
| **Reading knowledge** | – | Teach dates, numbers, suppliers and line meanings. Suggestions of a model. Shared between locations. See the [guide](docs/READING_KNOWLEDGE.md) |
| **Several invoices in one PDF** | – | Finds where each invoice starts, with one or more pages. Proves the header with the myDATA UID. See the [guide](docs/SEVERAL_INVOICES.md) |
| **Accuracy** | "90%" was 80 + 10 points because lines were found | Calculated per value from the evidence, corrected by checked invoices, measured on the **Accuracy** page. See the [guide](docs/ACCURACY.md) |
| **Withholding tax** | Payable + withheld tax could be taken for net + 25% VAT, and the invoice went to the slow model | Read by its label. Invoices from AADE's timologio with 20% withholding need no model |
| **Test bench** | – | Every engine reads the same checked invoices: real time, accuracy and a table for a paper. See the [guide](docs/TEST_BENCH.md) |
| **Check side by side** | Values in a list, the PDF in another window | Each value is marked on the page. Lines can be corrected. See the [guide](docs/CHECK_SIDE_BY_SIDE.md) |
| **Ask your invoices** | – | Questions in Greek and English, calculated by the app. See the [guide](docs/ASK_YOUR_INVOICES.md) |
| **Search** | File name and supplier only | Product, number, ΑΦΜ, ΜΑΡΚ, amount and date, by words and by meaning (embeddings in OptimusDB), also at other locations. See the [guide](docs/SEARCH.md) |
| **Product matching by meaning** | Codes and words only | "Copy paper A4" finds "Χαρτί Α4". Sizes are checked, choices of other locations are shown, prices are compared, and the result can be measured. See the [guide](docs/PRODUCT_MATCHING.md) |
| **Ledger and payments** | – | Entries, supplier statements, due dates, missing invoices, VAT, withheld tax and myDATA categories. See the [guide](docs/LEDGER_AND_PAYMENTS.md) |
| **Carbon estimate** | – | From the lines and the factors of the US EPA. See the [guide](docs/CARBON.md) |
| **Analytics** | – | Nine analyses of the approved invoices of all locations, calculated at each location. See the [guide](docs/ANALYTICS.md) |
| **E-invoices** | The picture was read | The data inside ZUGFeRD, Factur-X and UBL PDFs is used, with no model |
| **Qwen3.5 and Qwen3-VL answers** | Free text | A fixed form (`VISION_SCHEMA=0` turns it off) |
| **Centred descriptions, discounts in €, empty columns** | Table not recognised | Read correctly, including the timologio form |
| **Locations** | The catalogue push called addresses that OptimusDB doesn't have | Removed. Approved invoices are shared through `crudput` (§2.6) |
| **Payable and withholding** | Dropped between the extraction service and the app | Stored with the invoice |

### 4.7 What this README fixes

The previous README described pdfplumber + scikit-learn only, two containers at most, `pnpm` on the host, a "batch queue" that was still on the roadmap, and an OAuth redirect loop as the top issue. It had no engine table, no queue, no sidecars, no client profiles and no links to the 13 other documents in the repo. Everything below reflects the code in this snapshot.

---

## 5. Documentation map

Start here, then go deeper in the specialised docs. *Status* says how far each one matches the current code.

```mermaid
flowchart LR
    R["README.md - you are here"]
    R --> A["Architecture and models"]
    R --> P["Pipeline internals"]
    R --> O["Build and ops"]
    R --> F["Roadmap and research"]
    A --> A1["architecture.md"]
    A --> A2["VLM AI Extraction Stack"]
    A --> A3["MODEL_VERSIONS"]
    A --> A4["GEMMA_BACKENDS"]
    A --> A5["WHY_LLAMA_CPP"]
    A --> A6["VLM_ARCHITECTURE"]
    P --> P1["Document handling"]
    P --> P2["BACKEND_PIPELINE"]
    P --> P3["Line-item geometry"]
    P --> P4["Technical doc"]
    P --> P5["Template Studio"]
    P --> P6["HOW_IT_WORKS"]
    P --> P7["SAVINGS_AND_ROI"]
    O --> O1["BUILD_OUTPUT"]
    O --> O2["CommandHowTo.txt"]
    O --> O3["DATABASE_BACKENDS"]
    O --> O4["DESKTOP"]
    O --> O5["Installer"]
    F --> F1["BACKEND_FEATURE_SPECS"]
    F --> F2["vLMBenchmark README"]
    style R fill:#E8472A,color:#fff,stroke:#E8472A
```

| Document | What it covers | Status |
|---|---|---|
| [`docs/demo/decentralized-retail.html`](docs/demo/decentralized-retail.html) | Interactive simulation of the L3 retail design (§3) | 🟢 New |
| [`docs/HOW_IT_WORKS.md`](docs/HOW_IT_WORKS.md) | **Start here.** How an invoice moves through the system, and which code each button calls | 🟢 New |
| [`docs/TEMPLATE_STUDIO.md`](docs/TEMPLATE_STUDIO.md) | Template Studio: how to teach a supplier, what is checked, limits, API | 🟢 New |
| [`docs/READING_KNOWLEDGE.md`](docs/READING_KNOWLEDGE.md) | What people teach the app: formats, suppliers, line meanings, model suggestions, sharing, API | 🟢 New |
| [`docs/SEVERAL_INVOICES.md`](docs/SEVERAL_INVOICES.md) | One PDF with several invoices: signs, rules, UID proof, joining and splitting | 🟢 New |
| [`docs/ACCURACY.md`](docs/ACCURACY.md) | How likely each value is right: method, checks, papers, measuring, e-invoices, API | 🟢 New |
| [`docs/CHECK_SIDE_BY_SIDE.md`](docs/CHECK_SIDE_BY_SIDE.md) | Checking values beside the PDF: keys, places, what a check is used for | 🟢 New |
| [`docs/TEST_BENCH.md`](docs/TEST_BENCH.md) | Comparing the engines: how to run, how it is measured, export, limits | 🟢 New |
| [`docs/SEARCH.md`](docs/SEARCH.md) | Finding invoices: words, embeddings in OptimusDB, other locations, and the research behind it with papers. Interactive page: `docs/search/index.html` | 🟢 New |
| [`docs/PRODUCT_MATCHING.md`](docs/PRODUCT_MATCHING.md) | Products by meaning: order, sizes, other locations, prices, measuring, papers | 🟢 New |
| [`docs/LEDGER_AND_PAYMENTS.md`](docs/LEDGER_AND_PAYMENTS.md) | Ledger, supplier statements, due dates, missing invoices, tax, myDATA categories | 🟢 New |
| [`docs/CARBON.md`](docs/CARBON.md) | The carbon estimate: formula, factors, limits | 🟢 New |
| [`docs/ANALYTICS.md`](docs/ANALYTICS.md) | Nine analyses: methods, papers, limits, shared totals, experiment. BibTeX: `docs/analytics/references.bib` | 🟢 New |
| [`docs/ASK_YOUR_INVOICES.md`](docs/ASK_YOUR_INVOICES.md) | Questions about invoices: what works, how it is calculated | 🟢 New |
| [`docs/TECHNOLOGIES.md`](docs/TECHNOLOGIES.md) | Every framework, library, AI model and outside service: version, licence, where it is used, what leaves the computer. Interactive page: `docs/technologies/index.html` | 🟢 New |
| [`installer/README.md`](installer/README.md) | One script that makes the Windows or Linux installation file, with licence, author and research | 🟢 New |
| [`docs/SAVINGS_AND_ROI.md`](docs/SAVINGS_AND_ROI.md) | How the Dashboard estimates time and cost saved, what it leaves out, and how to calculate a real ROI | 🟢 New |
| [`docs/DESKTOP.md`](docs/DESKTOP.md) | The desktop app for Windows and Linux: installing, Add-ons, building the installers | 🟢 New |
| [`architecture.md`](architecture.md) | Engine → container routing, proxy URLs per deploy path, why Qwen / Gemma are separate, CPU timings | 🟡 Covers surya, got_ocr2, semantic, qwen_vl_local, gemma. Missing qwen3vl, qwen35, mineru, paddle |
| [`docs/OptimusInvoiceVLMAIExtractionStack.md`](docs/OptimusInvoiceVLMAIExtractionStack.md) | Container topology, routing, models & versions, engine selection, native-text switch, tuning, deploy (Mermaid) | 🟡 Jun 2026, 5-container era. Lists Gemma as broken |
| [`docs/MODEL_VERSIONS.md`](docs/MODEL_VERSIONS.md) | Exact library versions read from running containers, and **why** each model was chosen | 🟡 Verified 2026-06-20. Needs Qwen3-VL, Qwen3.5, MinerU, Paddle rows |
| [`docs/GEMMA_BACKENDS.md`](docs/GEMMA_BACKENDS.md) | transformers bf16 vs llama.cpp Q4_K_M for Gemma 3: ≈15× faster, 2.4× less RAM | 🟢 Current |
| [`docs/WHY_LLAMA_CPP.md`](docs/WHY_LLAMA_CPP.md) | Why GGUF/llama.cpp is the production backend on CPU (memory bandwidth, K-quants, SIMD) | 🟢 Current. The same rationale drives Qwen3-VL and Qwen3.5 |
| [`docs/VLM_ARCHITECTURE.md`](docs/VLM_ARCHITECTURE.md) | The original 2-container split (Surya vs Qwen2.5-VL) | 🔴 Historical. Still carries old branding |
| [`docs/OptimusInvoice_docHandling.md`](docs/OptimusInvoice_docHandling.md) | Code-level trace of the text path: pdfplumber / Surya → semantic LLM → regex fallback → Node assembly | 🟡 Accurate for Path A. Predates MinerU, Paddle and the 180 s wait |
| [`docs/BACKEND_PIPELINE.md`](docs/BACKEND_PIPELINE.md) | Upload vs process phases, Python script reference, doc-type branches, auto-accept | 🟡 Mar 2026. Describes inline processing (now queued) |
| [`docs/OptimusInvoice_LineItemExtractionGeometry.md`](docs/OptimusInvoice_LineItemExtractionGeometry.md) | Geometric columns, constrained VLM, arithmetic validator, ensemble | 🟢 Current |
| [`docs/OptimusInvoice_TechnicalDoc.md`](docs/OptimusInvoice_TechnicalDoc.md) | File-by-file reference, DB schema, tRPC routers, SoftOne & OptimusDB integration | 🟡 v2.0 Mar 2026. Good for schema and ERP. Pre-queue and pre-sidecar |
| [`docs/DATABASE_BACKENDS.md`](docs/DATABASE_BACKENDS.md) | The OptimusDB backend: how the adapter works, running the node, migrating from MySQL, limits | 🟢 Current |
| [`docs/BUILD_OUTPUT.md`](docs/BUILD_OUTPUT.md) | Web vs Electron builds, `dist/`, `dist-client/`, `dist-server/`, `dist-electron/` | 🟢 Current |
| [`BACKEND_FEATURE_SPECS.md`](BACKEND_FEATURE_SPECS.md) | Specs for RBAC roles, immutable audit log, duplicate/fraud detection, FX | 🟢 Roadmap |
| [`vLMBenchmark/README.md`](vLMBenchmark/README.md) | Benchmark VLMs on your invoices via Ollama, with ground-truth scoring | 🟢 Standalone tool |
| [`vlm-service/CommandHowTo.txt`](vlm-service/CommandHowTo.txt) | Raw build / run / test commands for the VLM image | 🔴 Pre-compose |
| [`docs/README_optimusInvoice.docx`](docs/README_optimusInvoice.docx) | Word export of the v2.0 technical documentation | 🔴 Mar 2026 |

**Figures** live in [`docs/figures/`](docs/figures). The three architecture figures (`optimusinvoice_architecture`, `optimusdb_data_layer`, `decentralized_retail_topology`) are **`.drawio.svg`** files: GitHub shows them as images, and diagrams.net or the VS Code *Draw.io Integration* extension opens them as editable diagrams. `readme_extraction_paths.svg` is hand-written SVG; `readme_architecture.svg` is superseded by `optimusinvoice_architecture.drawio.svg`. The older figures (`architecture.png`, `pipeline_flow.svg`, `python_scripts.svg`, `optimus_deployment_map.svg`, `optimusinvoice_document_handling_map.svg`, `ERFlow_InvoiceAutomation*.mmd/png`) show the Mar–Jun 2026 design and are still referenced by the docs above.

---

## 6. Architecture

### 6.1 Containers

All services join the external Docker network **`optimus_ai_net`**. Model weights are bind-mounted from **`./model_cache`** and run offline (`HF_HUB_OFFLINE=1`).

| Service | Container | Port (host → internal) | Role | Model / runtime | In compose |
|---|---|---|---|---|---|
| `app` | `optimus-app` | 3000 → 3000 | React UI, tRPC API, queue worker, product matching | Node 22 · Express 4 · tRPC 11 | local · prod · GPU |
| `optimusdb` | `optimusdb` | 8089 → 8089 (prod: internal) | **Data store and job queue** (profile `optimusdb`). Volumes `optimusdb-data` + `optimusdb-ipfs`; TinyLlama GGUF mounted from `./optimusdb-models/` | OptimusDB (Go, libp2p, OrbitDB) · SQLite KB via `sqldml` · TinyLlama via llama-server | local · prod · GPU |
| `mysql` | `optimus-mysql` | 3306 → 3306 | *Legacy*, only to migrate old data (profile `mysql`) | MySQL 8.0 | local · prod · GPU |
| `vlm` | `vlm-service` | **8300 → 8100** | Dispatcher, pdfplumber, Surya, semantic LLM, regex, validators | Surya 0.6.13 · transformers 4.46.3 · llama-cpp-python 0.3.16 · Qwen2.5-3B-Instruct Q4_K_M | local · prod · GPU |
| `qwen-vl` | `optimus_qwen_vl` | 8400 | Vision → JSON | Qwen2.5-VL-3B-Instruct · transformers 5.4 · fp32 CPU | local only |
| `gemma-vl` | `optimus_gemma_vl` | 8500 | Vision → JSON | gemma-3-4b-it Q4_K_M + mmproj f16 · llama-cpp-python | local · prod · GPU |
| `qwen3vl` | `optimus_qwen3vl` | 8600 | Vision → JSON | Qwen3-VL-8B-Instruct Q4_K_M + mmproj F16 · `llama.cpp:server-b6907` | local · prod · GPU |
| `qwen35` | `optimus_qwen35` | 8800 | Vision → JSON, **and** the KIE LLM for Paddle | Qwen3.5-4B Q4_K_M + mmproj F16 · `llama.cpp:server-b9828` · reasoning off | local · prod · GPU |
| `mineru-service` | `optimus_mineru` | 8700 | Reader: PDF → Markdown (tables as HTML) | MinerU `pipeline` backend, CPU · torch 2.7 · transformers 4.57 | local · prod · GPU |
| `paddle-ocr` | `optimus_paddle_ocr` | 8900 | Reader (Path A), or reader + KIE (Path B) | PP-StructureV3 · `el_PP-OCRv5_mobile_rec` · PP-DocLayout-S | **local only** |

> **Why so many containers?** These stacks pin mutually incompatible versions of `transformers` (4.46.3 vs 4.57 vs 5.4), torch and llama.cpp. Qwen3.5 needs a newer llama.cpp than Qwen3-VL's pinned build. Every new model therefore gets **a new sidecar with the same HTTP contract** (`GET /health`, `POST /extract-pdf`), never a change to `vlm-service`'s environment.

### 6.2 Database: OptimusDB

OptimusInvoice runs on **OptimusDB** (`DB_BACKEND=optimusdb`, `COMPOSE_PROFILES=optimusdb`). Drizzle stays the only data-access layer: the `mysql-proxy` driver hands every statement to `server/optimusdb/`, which translates the few MySQL-only constructs to SQLite, inlines parameters safely and sends them to OptimusDB's `sqldml` command. The `oi_*` tables are created from `drizzle/schema.ts` on startup, and the queue claim uses an optimistic conditional `UPDATE` instead of `FOR UPDATE SKIP LOCKED`.

**Running the node** (`optimusdb` service, image `ghcr.io/georgegeorgakakos/optimusdb:latest`):

| Item | Value | Why |
|---|---|---|
| HTTP API | `:8089/swarmkb/command` | App endpoint (`OPTIMUSDB_URL`, `OPTIMUSDB_CONTEXT=swarmkb`); healthcheck runs `SELECT 1` |
| Volume `optimusdb-data` | `/root/.cache/optimusdb` | SQLite KB (`oi_*` tables), OrbitDB stores and cache |
| Volume `optimusdb-ipfs` | `/root/swarmkbIpfs` | IPFS block store. **Must persist together with `optimusdb-data`**, or the node hangs after `kbdata` on the next recreate |
| Bind mount | `./optimusdb-models/tinyllama-1.1b-chat-v1.0.Q4_K_M.gguf` → `/models/…` | The image's own file is an empty placeholder |
| Expected warnings | `[MESH] Coverage insufficient`, `EMS connect failed` | Single node, no peers or EMS broker; harmless |

**Upgrading an install created before 2026-12-07:** the old `optimusdb-data` volume no longer matches its (deleted) IPFS blocks. Back it up and recreate it once:

```powershell
docker rm -f optimusdb
docker run --rm -v optimusinvoice_optimusdb-data:/v -v ${PWD}:/b alpine tar czf /b/optimusdb-data-backup.tgz -C /v .
docker volume rm optimusinvoice_optimusdb-data
docker compose up -d optimusdb      # wait for 8080 (TinyLlama) and 8089 (API), then: docker restart optimus-app
```

**MySQL** remains in the code only as a migration source: `pnpm db:migrate:optimusdb` copies an old MySQL database into OptimusDB. Details and trade-offs (node-local storage, one writer per table prefix) are in **[docs/DATABASE_BACKENDS.md](docs/DATABASE_BACKENDS.md)**.

### 6.3 Hardware baseline

CPU-only reference box: **12 cores / 64 GB RAM**, no GPU. Each heavy model runs single-stream (`--parallel 1`, `WORKER_CONCURRENCY=1`), because one invoice already saturates the cores. A GPU raises throughput; see `docker-compose.GPU.yml` (Qwen3.5-4B ≈ 4–6 GB VRAM, Qwen3-VL-8B ≈ 8–10 GB).

---

## 7. Extraction engines

Selected under **Configuration → VLM / AI Extraction Engines**: a **guided picker** asks what the invoices look like (digital / scanned / photo), whether speed or accuracy matters more and whether layouts are hard, then recommends an engine and shows its processing path. **Advanced: compare all engines** opens the full comparison table. The choice is stored per user in `settingsJson.vlmEngine`, and `VLM_ENGINE` (default `auto`) is only the default.

| Engine key | Path | What runs | Best for | Status |
|---|---|---|---|---|
| `auto` | – / A | Clear digital PDF: read from its layout, **no model**. Otherwise pdfplumber → *(scanned)* MinerU if healthy, else Surya → semantic LLM | **Default.** About a second when clear, minutes on a CPU when the model is needed | ✅ |
| `surya` | A | The same, but always with the semantic LLM | Checking the direct reading | ✅ |
| `mineru` | A | MinerU Markdown → semantic LLM (Surya fallback) | Scanned docs, complex tables, no hallucination | ✅ |
| `paddle_ocr` | A or B | PP-StructureV3 Markdown → semantic LLM (KIE off, the compose default). With `PADDLE_KIE_BACKEND=llama_server` it emits JSON via qwen35 | Table-heavy Greek invoices | ✅ new |
| `qwen35_local` | B | Qwen3.5-4B vision via llama-server | Hard layouts. ≈ half the latency of the 8B | ✅ new |
| `qwen3vl_local` | B | Qwen3-VL-8B vision via llama-server | Hardest layouts, stamps, overlaps | ✅ |
| `gemma_vl_local` | B | Gemma 3 4B-it GGUF via llama-cpp-python | Second, independent vision opinion | ✅ output cap 1536 + truncation repair (Dec 2026); ≤2.5 min/page measured |
| `qwen_vl_local` | B | Qwen2.5-VL-3B transformers fp32 | Reference vision model. Slow (≈0.7 tok/s) | ✅ (local compose only) |
| `got_ocr2` · `marker` · `olmocr` · `qwen_vl` | – | – | – | ❌ disabled in UI: dependency conflicts or need vLLM + GPU |

**Templates come first.** With every engine, an active template from [Template Studio](docs/TEMPLATE_STUDIO.md) is tried before anything else runs.

**Path A = read, then understand.** A reader produces text or Markdown, and the in-container semantic LLM maps it to the invoice schema with the full text-path validation.
**Path B = see and answer.** A vision model returns invoice JSON directly. It is then post-processed and validated, with problems flagged rather than overwritten.

---

## 8. How a PDF becomes JSON

<p align="center">
  <img src="docs/figures/readme_extraction_paths.svg" alt="Path A (reader then semantic LLM) and Path B (vision model to JSON) inside vlm-service, then Node post-processing" width="100%"/>
</p>

```mermaid
flowchart TD
    IN(["PDF + engine + use_native_text"]) --> TP{"Supplier template<br/>reads and proves it?"}
    TP -->|"yes"| OUT
    TP -->|"no"| AR{"engine auto: clear<br/>labels, totals agree?"}
    AR -->|"yes"| OUT
    AR -->|"header unclear"| HQ["One short question<br/>to Qwen2.5-3B"]
    HQ --> OUT
    HQ -.->|"not enough"| E
    AR -->|"no"| E{"engine"}
    E -->|"auto / surya"| PP{"pdfplumber finds<br/>more than 50 chars?"}
    PP -->|"yes"| NT["native text"]
    PP -->|"no"| MH{"MinerU<br/>healthy?"}
    MH -->|"yes"| MU["MinerU Markdown"]
    MH -->|"no"| SU["Surya OCR at 200 DPI"]
    MU -.->|"empty"| SU
    E -->|"mineru"| MU
    E -->|"paddle_ocr"| PD{"KIE on?"}
    PD -->|"no"| PM["PP-StructureV3 Markdown"]
    PD -->|"yes"| VJ
    NT --> SEM["Semantic LLM<br/>Qwen2.5-3B"]
    MU --> SEM
    SU --> SEM
    PM --> SEM
    SEM -.->|"load timeout or error"| RX["Regex parser"]
    SEM --> TXT["number repair, VAT guard, totals<br/>client_profile, myDATA, dispatch"]
    RX --> TXT
    E -->|"qwen_vl / gemma / qwen3vl / qwen35"| VJ["Vision model to JSON"]
    VJ --> VP["vision_postprocess"]
    VP --> VV["vision_validator<br/>flag, never fix"]
    TXT --> OUT(["response to Node"])
    VV --> OUT
    style SEM fill:#7c3aed,color:#fff
    style VJ fill:#1e3a5f,color:#fff
    style OUT fill:#E8472A,color:#fff
```

**No model.** `template_fields.py` reads the words and their positions. The result is used only when quantity × price, the sum of the lines and net + VAT = total all agree. Without a template, the number, date and supplier must also stand next to their usual printed label. The invoice page then says *Read from the PDF in … s, no model*.

On the Node side, `python-integration.ts → classifyAndExtract()` checks the VLM health endpoint (and throws a `VlmNotReadyError` during warm-up). It sends the multipart PDF to `/extract-pdf` with `extract_invoice=1`, classifies the document type, and assembles the extraction object along with its audit trail (`_vlm_engine`, `_vlm_extraction_method`, `_vlm_raw_text`, `_vlm_structured`).

**Confidence.** The regex path starts at 40 and adds up to 100 from found fields. The semantic path starts at 80 and adds items, total and parties. Vision validation lowers confidence when the numbers don't reconcile.

---

## 9. Processing lifecycle

```mermaid
sequenceDiagram
    autonumber
    actor U as User
    participant UI as React UI
    participant API as tRPC (app)
    participant DB as OptimusDB
    participant W as Queue worker
    participant V as vlm-service
    participant S as Sidecar
    U->>UI: drop PDFs
    UI->>API: invoices.upload (base64)
    API->>DB: store file · status=pending
    UI->>API: invoices.process / batchEnqueue
    API->>DB: status=queued (returns instantly)
    loop every WORKER_IDLE_MS
        W->>DB: claim next (conditional UPDATE)
    end
    W->>V: GET /health
    alt models still loading
        W->>DB: re-queue at back (no retry counted)
    else ready
        W->>V: POST /extract-pdf
        opt Path B or reader engine
            V->>S: proxy PDF
            S-->>V: JSON or Markdown
        end
        V-->>W: invoice JSON + method + text
        W->>DB: line items · progress strings · engine
        W->>W: match lines: known codes, rules, product list
        W->>DB: auto-accept ≥ threshold · status=review_needed
        W->>W: write extractions/…json · notify
    end
    U->>UI: review, correct, approve
    UI->>API: products.confirmMatch → remember the code, learn rules
    UI->>API: approvals.decide → softone.createInvoice
```

```mermaid
stateDiagram-v2
    [*] --> pending: upload
    pending --> queued: process / batchEnqueue
    queued --> processing: worker claims
    processing --> queued: VLM warming up (no penalty)
    processing --> queued: error, retries left
    processing --> failed: retries exhausted
    processing --> review_needed: invoice / credit note extracted
    processing --> review_needed: cheque / unknown document
    processing --> completed: CMR / dispatch note
    queued --> pending: cancelQueued
    failed --> queued: retry
    review_needed --> completed: confirmed / approved
    completed --> [*]
```

**Document-type branches** (in `invoiceProcessor.ts`):

| Type | Line items | Product matching | Stored as | Final status |
|---|---|---|---|---|
| `invoice`, `credit_note` | ✅ | ✅ per line, auto-accept ≥ `autoAcceptThreshold` (default **90**) | `invoiceLineItems` + `extractedDataJson` | `review_needed` |
| `dispatch_note` | goods list | – | JSON fields | `completed` |
| `cmr` | – | – | sender / carrier / consignee / goods JSON | `completed` |
| `cheque`, `unknown` | – | – | reason in `extractedDataJson` | `review_needed` |

---

## 10. Product matching & rule learning

Every line is matched against **your product list**. A line can never be matched to a product that is not in it. The work is done in the app itself (`server/productMatching.ts`, about 10 ms per line with 20,000 products), without Python or a model.

| Order | How | Certainty |
|---|---|---|
| 1 | **Known:** this supplier's code was chosen before. Lines without a code use the description | 100 (80 when the description has changed completely) |
| 2 | **Rule:** a learned rule turns the supplier's code into one of ours | up to 98 |
| 3 | **Same code:** the supplier prints our own code and the descriptions agree | 95 (50–80 when they do not) |
| 4 | **Similar code:** one code contains the other, or one character differs | up to 85 |
| 5 | **Similar description:** the words are alike. Another size (50W, 100W) counts against it | up to 85 |

From **90** up (`autoAcceptThreshold`) a match is accepted without asking, so 4 and 5 are only suggestions. Two equally good answers are never accepted. Every suggestion says why it was made.

### What happens when you choose a product

1. The pair *supplier code → our code* is saved for this supplier (**Knowledge Base**). A new choice replaces an old one.
2. The rules of this supplier are worked out again from all its pairs. A rule needs 3 different products (setting). A pair counts against a rule only when the rule gives another product that really is in the list.
3. The waiting lines of this supplier, on all invoices under review, are matched again. Lines that a person chose, and approved invoices, are never changed.

| Line | Supplier code | You choose | What the app does |
|---|---|---|---|
| 1 | `74245` | `317-74245` | remembers it |
| 2 | `74333` | `317-74333` | remembers it |
| 3 | `74677` | `317-74677` | learns: put `317-` in front |
| 4 | `74810` | – | matches `317-74810` by the rule |

The supplier is found by ΑΦΜ, or by name when no ΑΦΜ was read, and saved on the invoice. If neither was read, nothing is remembered and the clerk is told.

### The product list (ERP Products)

![Lines that wait for a product, each with a suggestion](docs/figures/erp_waiting.png)

* **Default list:** 55 sample products to start with (`server/defaultProducts.ts`, codes and prices are examples). They are marked *sample* and removed with one click. Your own products stay. Change this file to give new installations your own list.
* **Edit:** click a cell. Several products at once can be switched on or off, moved to a category, exported or deleted. Changing a code also changes it in the Knowledge Base.
* **Import:** `.xlsx` or `.csv` (also Windows-1253, as Excel saves it in Greece). Greek and English headings are recognised and can be corrected. You see what is new, changed or wrong before anything is written. Empty cells keep the present value. *Delete them, the file is the whole list* also removes products that are not in the file.
* **Export:** Excel keeps codes as text (`00123`). CSV uses semicolons and decimal commas. Both can be imported again.
* **Switched off:** the product stays in the list but is not used for matching.
* **Waiting lines:** all lines without a product, one row per supplier and code.

The list, the pairs and the rules belong to one location. They are not shared between locations yet.

---

## 11. Multi-client profiles & ΓΕΜΗ lookup

Each deployment serves **one receiving client** (the operator, e.g. METRO or Ferryscanner). The profile tells the parsers what *that* client looks like, so its name and address are never extracted as the supplier.

```json
{
  "clientName": "METRO AEBE",
  "clientVats": ["EL094325446"],
  "clientNamePatterns": ["METRO\\s*AEBE", "ΜΕΤΡΟ\\s*ΑΕΒΕ"],
  "clientAddressPatterns": ["Σώρου\\s+\\d+"],
  "skipIssuerPatterns": ["METRO", "ΜΕΤΡΟ"],
  "managerPatterns": []
}
```

* **Location:** `OPTIMUS_CLIENT_PROFILE_PATH`, then `OPTIMUS_CLIENT_PROFILE` (compose: `/app/data/client_profiles/metro.json`), then `data/client_profiles/active.json`. The folder is bind-mounted into both `app` and `vlm`.
* **Hot reload:** `client_profile.py` watches the file's mtime, so a save from the UI applies to the next invoice without a restart.
* **ΓΕΜΗ:** `clientProfile.lookupByVat` calls the Business Portal Open Data API (`BUSINESS_PORTAL_API_KEY`) to draft a profile from an ΑΦΜ in about a minute.
* **No profile loaded** = fully generic extraction. This is deliberately safer than a wrong tenant's hard-coded defaults.

---

## 12. User interface

| Route | Page | Highlights |
|---|---|---|
| `/` | Home | Landing page |
| *(no session)* | Starting screen | Split layout with the IMU / ICCS affiliation. Without OAuth it signs in automatically; if the database isn't reachable it offers a retry instead of a 404 |
| `/dashboard` | Dashboard | Time and cost saved ([how it is calculated](docs/SAVINGS_AND_ROI.md)), automation rate, analytics, pending approvals, KB stats |
| `/invoices/upload` | Upload | Drag-and-drop multi-file, live queue status per file |
| `/queue` | Processing Queue | Live progress, engine used, retry / cancel |
| `/invoices` | Invoice List | Filters, bulk select → process / approve / delete, export |
| `/invoices/:id` | Invoice Detail | Side-by-side PDF, extraction-method badge, line items, match / search / confirm, create in ERP, **Teach layout**, duplicate warning, shared status, debug panel |
| `/approvals` | Approvals | Pending queue with number, supplier, total and open points, approve one or many at once, history, duplicate auto-reject, warning when another location approved the invoice |
| `/locations` | Locations | Connected locations and the invoices each one approved, search, details (read only) |
| `/templates` | Template Studio | Teach a supplier's layout by drag and drop or by prompt ([guide](docs/TEMPLATE_STUDIO.md)) |
| `/extractions` | Extractions | Browse / view / delete archived JSON by date and client |
| `/knowledge-base` | Knowledge Base | What each supplier calls your products, rules, suppliers, Excel export and import |
| `/accuracy` | Accuracy | Measured accuracy with its margin, where the mistakes are, random checks ([guide](docs/ACCURACY.md)) |
| `/invoices/:id/check` | Check side by side | The PDF and the values, with the keyboard ([guide](docs/CHECK_SIDE_BY_SIDE.md)) |
| `/test-bench` | Test bench | Compare the engines on checked invoices ([guide](docs/TEST_BENCH.md)) |
| `/ask` | Ask your invoices | Questions in Greek and English ([guide](docs/ASK_YOUR_INVOICES.md)) |
| `/rules` | Learned Rules | Learned rules with their examples, on / off, delete, add and try a rule |
| `/addons` | Add-ons | Models for the desktop app: download, pause, delete, add from a file |
| `/ledger` | Ledger | Entries, supplier accounts, VAT and withheld tax, myDATA categories |
| `/payments` | Payments | What to pay and when; invoices that didn't arrive |
| `/carbon` | Carbon estimate | Emissions behind the purchases |
| `/analytics` | Analytics | Locations, changes, suppliers, prices, own inflation, orders together, forecast, unusual invoices, work |
| `/about` | About | The research behind the app: questions, publications with BibTeX, projects and software. The text is in `client/src/lib/research.ts` |
| `/erp-model` | ERP Products | Product list with edit, import and export; waiting lines; prices by supplier; how well matching works; settings |
| `/configuration` | Configuration | ERP connector, **guided engine picker + advanced comparison table**, VLM status grid + preload, native text, ML thresholds |
| `/settings/client-profile` | Client Profile | Tenant profile editor + ΓΕΜΗ lookup |

Global features: ⌘/Ctrl-K command palette, keyboard shortcuts (`?` for help), light/dark theme, and the Electron desktop wrapper.

---

## 13. API reference (tRPC)

All endpoints are tRPC procedures under `/api/trpc`. Types flow end-to-end, so TypeScript autocomplete is the source of truth. Apart from `system` and `auth`, every procedure is `protectedProcedure`.

<details>
<summary><b>16 routers · ~100 procedures</b> (click to expand)</summary>

| Router | Procedures |
|---|---|
| `system` | `health`, `notifyOwner` (admin) |
| `auth` | `me`, `logout` |
| `invoices` | `list`, `getById`, `delete`, `getPdf`, `upload`, `process` (enqueue), `batchEnqueue`, `queueStatus`, `retry`, `cancelQueued`, `statistics`, `analytics`, `exportHistory`, `exportById` |
| `extractions` | `list`, `get`, `delete`, `reexport` |
| `products` | `search`, `match`, `confirmMatch` |
| `rules` | `list`, `tryOut`, `add`, `setStatus` |
| `knowledgeBase` | `mappings`, `addMapping`, `updateMapping`, `deleteMapping`, `importMappings`, `suppliers`, `stats` |
| `accuracy` | `invoice`, `pages`, `check`, `draw`, `overview` |
| `bench` | `overview`, `run`, `invoice`, `create`, `pause`, `resume`, `stop`, `remove`, `useEngine` |
| `ask` | `question` |
| `search` | `find` |
| `addons` | `info`, `list`, `download`, `pause`, `remove`, `importFile` (desktop app) |
| `erpModel` | `list`, `all`, `categories`, `stats`, `add`, `update`, `bulkUpdate`, `remove`, `planImport`, `import`, `addDefault`, `removeDefault`, `waiting`, `matchWaiting`, `settings` |
| `softone` | `testConnection`, `getProducts`, `findProduct`, `getSuppliers`, `findSupplier`, `createInvoice` |
| `approvals` | `pending`, `byInvoice`, `submit`, `decide`, `approveMany`, `history`, `exportApproved`, `pendingCount`, `autoRejectDuplicate` |
| `notifications` | `list`, `unreadCount`, `markRead`, `markAllRead` |
| `configuration` | `get`, `getSettings`, `saveSettings`, `save`, `testConnection` |
| `locations` | `settings`, `overview`, `invoices`, `invoice`, `duplicates`, `syncNow` |
| `layoutTemplates` | `list`, `inspect`, `preview`, `tryOut`, `assist`, `confirm`, `setPaused`, `remove` |
| `clientProfile` | `get`, `upsert`, `lookupByVat` |
| `vlm` | `status`, `preload` |

</details>

**VLM service HTTP (`vlm-service :8100`)**: `GET /health`, `POST /extract-pdf` (multipart: `file`, `engine`, `extract_invoice`, `use_native_text`, `layout_templates`), `POST /layout/inspect`, `/layout/read`, `/layout/try`, `/layout/assist`, `/layout/locate`, `/layout/question`, `/layout/embed`, `POST /ocr`, `POST /ocr/pipeline`, `POST /chat/vision`, `POST /convert/pdf[/upload]`, `GET /models`, `POST /preload/{engine}`.
**Sidecars** expose `GET /health` and `POST /extract-pdf`. The llama-server sidecars expose the OpenAI-compatible `/v1/chat/completions`.

### Data model

Tables (Drizzle, `drizzle/schema.ts`; created in OptimusDB as `oi_<table>`): `users`, `invoices` (now also the queue: `status`, `engine`, `progress`, `retryCount`, `queuedAt`…, and `approvedAt`, `approvedBy`, `sharedAt`, `shareError`), `invoiceLineItems`, `suppliers`, `products`, `productMappings`, `transformationRules`, `configuration` (`settingsJson`), `notifications`, `approvals`, `supplierTemplates`, `readingKnowledge`, `accuracyChecks`, `benchRuns`, `benchReadings`, `searchVectors`. The full column reference is in [Technical doc §8](docs/OptimusInvoice_TechnicalDoc.md#6-database-schema). On OptimusDB the app creates and extends the tables itself on startup (`server/optimusdb/schemaBootstrap.ts`); `Dockerfile.app` runs `pnpm db:push` only for the legacy MySQL backend.

---

## 14. Repository layout

```text
optimusInvoice/
├── client/src/
│   ├── pages/                 15 routed pages (see §12) + ComponentShowcase
│   ├── components/            DashboardLayout (+ starting screen), EngineSelector, CommandPalette, ProcessingTimeline, studio/ (Template Studio), products/ (ERP Products), ui/ (shadcn)
│   └── lib/                   trpc, csvExport, exportInvoices, tableFile (Excel and CSV)
├── server/
│   ├── _core/                 Express bootstrap, tRPC, OAuth, env, LLM / voice / map helpers
│   ├── routers.ts             appRouter (7 inline routers) + clientProfile, vlm, layoutTemplates, locations and the 4 of productRouters.ts
│   ├── invoiceProcessor.ts    ★ shared extraction pipeline (called by the worker)
│   ├── queueWorker.ts         ★ persistent background queue
│   ├── python-integration.ts  Node ↔ vlm-service bridge, doc-type detection
│   ├── extractionExporter.ts  ★ atomic JSON archive
│   ├── clientProfileRouter.ts ★ profile get/upsert/ΓΕΜΗ lookup
│   ├── businessPortalClient.ts★ ΓΕΜΗ Open Data client
│   ├── vlmRouter.ts           engine status grid + preload
│   ├── invoiceDb.ts · db.ts   Drizzle queries (db.ts connects to OptimusDB)
│   ├── optimusdb/             ★ OptimusDB backend: translator, sqldml client, schema bootstrap, tests
│   ├── softoneClient.ts       SoftOne ERP client
│   ├── layoutTemplateRouter.ts · layoutTemplateDb.ts   ★ Template Studio API and storage
│   ├── productMatching.ts · matchingDb.ts · productListDb.ts · productRouters.ts · defaultProducts.ts   ★ product list, matching, learning
│   ├── desktop/               ★ built-in database, model downloads, model gateway
│   ├── sharedInvoices.ts · locationsRouter.ts          ★ approved invoices shared between locations
│   └── python/                ★ SOURCE OF TRUTH for every service's Python
│       ├── vlm_service.py              → copied to vlm-service/app.py
│       ├── semantic_extractor.py · vlm_invoice_parser.py · vision_validator.py · vision_postprocess.py
│       ├── template_fields.py · layout_template.py · layout_routes.py   ★ reading without a model
│       ├── client_profile.py · mydata_fields.py · dispatch_fields.py
│       ├── qwen_vl_* · gemma_vl_* · qwen3vl_engine.py · qwen35_engine.py
│       ├── mineru_* · paddle_ocr_* · paddle_kie.py · paddle_ppchatocr.py
│       ├── ensemble_extractor.py · geometric_columns.py · arithmetic_validator.py · supplier_layout_profiles.py
│       ├── invoice_extractor_advanced.py · document_classifier.py · credit_note/cmr/dispatch_extractor.py
│       └── softone_api_client.py · ml_product_matcher_v2.py, rule_learning_engine.py (old demos, not used)
├── desktop/                   ★ Windows and Linux app: window, build script, package check
├── vlm-service/  gemma-vl-service/  mineru-service/  paddle-ocr-service/   build contexts (Dockerfile + staged .py)
├── Dockerfile.app · Dockerfile.qwen_vl · Dockerfile.gemma_vl · Dockerfile.mineru · Dockerfile.vlm (CUDA)
├── docker-compose.yml · docker-compose.prod.yml · docker-compose.GPU.yml · docker-compose.locations.yml   (+ dated snapshots)
├── client/public/logos/       imu / iccs (+ white) / optimus-icon PNGs for the starting screen
├── data/client_profiles/      metro.json (bind-mounted)
├── optimusdb-models/          TinyLlama GGUF for the OptimusDB container (downloaded, git-ignored)
├── docs/                      specialised docs + figures/
├── scripts/                   migrate-mysql-to-optimusdb.ts
├── electron/                  main.js, preload.js
├── vLMBenchmark/              VLM benchmark kit
└── *.ps1                      deploy, download, config-dump, packaging scripts
```

> **Sync rule.** Edit Python only in `server/python/`. The deploy scripts copy it (SHA-verified) into each service folder before `docker build`. `qwen-vl-service/` is generated at deploy time and git-ignored.

---

## 15. Deployment

```mermaid
flowchart LR
    subgraph prep["One-time, needs internet"]
        D1[Download-VlmWheels.ps1<br/>wheels + Qwen2.5-VL + Gemma]
        D2[Download-Qwen3VL.ps1]
        D3[Download-Qwen35.ps1]
        D4[Download-MineruWheels.ps1]
        D5[Download-PaddleModels.ps1]
    end
    prep --> MC[(./model_cache<br/>+ service wheels/)]
    MC --> L[deployDockerFull.ps1<br/>Windows · Docker Desktop · CPU]
    MC --> DEV[deploySolutionLocal.ps1<br/>app on host · pnpm dev · legacy MySQL]
    L -->|docker save| OCI[OCI VM<br/>docker-compose.prod.yml]
    L -->|docker save| GPU[OCI GPU VM<br/>docker-compose.GPU.yml]
    style L fill:#E8472A,color:#fff
```

### Prerequisites

| | Version | Notes |
|---|---|---|
| Docker Desktop / Engine | recent | Create the network once: `docker network create optimus_ai_net` |
| Node.js + pnpm | 22 · 10.x | Only for host-side development |
| Python | 3.11 | For the download scripts (`huggingface_hub`) |
| Disk | ~41 GB | Weights for all vision models + wheels + images + the 640 MB TinyLlama for OptimusDB |
| RAM | 64 GB recommended | Container caps total well above 32 GB if all sidecars run |
| `HF_TOKEN` | – | Gemma 3 is gated, so accept its license on Hugging Face first |

### Full stack (recommended)

```powershell
# 1. one-time downloads (internet)
.\Download-VlmWheels.ps1
.\Download-Qwen3VL.ps1
.\Download-Qwen35.ps1
.\Download-MineruWheels.ps1
docker compose build paddle-ocr ; .\Download-PaddleModels.ps1

# 2. configure
copy .env.example .env      # DB_BACKEND=optimusdb already set; add JWT_SECRET, HF_TOKEN, BUSINESS_PORTAL_API_KEY

# 3. deploy (downloads TinyLlama for OptimusDB, stages server/python → service folders, builds, smoke-tests)
.\deployDockerFull.ps1

# 4. open http://localhost:3000 → Configuration → guided engine picker → upload
```

First cold start: `optimusdb` ≈ 1–2 min (TinyLlama on 8080, then the API on 8089), `vlm` about 1 min for the semantic model, which then reads its instructions in the background for some minutes (healthcheck `start_period` is 900 s), vision sidecars 4–11 min. The worker defers invoices until `vlm` reports healthy.

### Development (app on host)

```powershell
docker compose up -d optimusdb vlm                 # OptimusDB + extraction service in Docker
$env:DB_BACKEND="optimusdb"; $env:OPTIMUSDB_URL="http://localhost:8089"
pnpm dev                    # http://localhost:3000  (VLM_SERVICE_URL=http://localhost:8300)
pnpm check                  # TypeScript
pnpm test                   # vitest
pnpm test:optimusdb         # server tests on a mock OptimusDB backend
```

### OCI / GPU

Build locally, then `docker save` the images (`optimus-app`, `vlm-service`, `gemma-vl-service`, `mineru-service`, and `ghcr.io/georgegeorgakakos/optimusdb`) and `docker load` them on the VM. Copy `.env`, `model_cache/`, `optimusdb-models/` and `data/client_profiles/` across, then run `docker compose -f docker-compose.prod.yml up -d` (or `docker-compose.GPU.yml` on an NVIDIA host with nvidia-container-toolkit). Only port **3000** is published.

### Desktop app

Run **Create installer** in WebStorm, or `node installer/create-installer.mjs`, to make the Windows installer or the Linux packages. See [installer/README.md](installer/README.md). The old `electron:*` scripts do not work: the start file fails, and Python, the database and the models were never included.

---

## 16. Configuration

<details>
<summary><b>App &amp; worker</b> (<code>optimus-app</code>)</summary>

| Variable | Default | Purpose |
|---|---|---|
| `DB_BACKEND` | `optimusdb` | `optimusdb` (`mysql` is legacy, for migration only) |
| `COMPOSE_PROFILES` | `optimusdb` | DB container compose starts (`optimusdb`, or empty for an external node). Managed by `deployDockerFull.ps1` |
| `OPTIMUSDB_URL` / `_CONTEXT` | `http://optimusdb:8089` / `swarmkb` | OptimusDB endpoint. Leave `OPTIMUSDB_URL` unset for the compose container; never `localhost` inside Docker |
| `OPTIMUSDB_TOKEN` · `_TIMEOUT_MS` · `_LOG_SQL` | – · `30000` · `0` | Bearer token, per-request timeout, log every translated statement |
| `OPTIMUSDB_TABLE_PREFIX` | `oi_` | Table prefix inside OptimusDB (one app instance per prefix) |
| `JWT_SECRET` | – | 64-byte hex session secret |
| `VLM_SERVICE_URL` | `http://localhost:8100` (compose: `http://vlm:8100`) | Extraction dispatcher |
| `VLM_ENGINE` | `auto` | Default engine (the user's saved Configuration wins) |
| `VLM_TIMEOUT` | `600000` | ms per `/extract-pdf` call |
| `VLM_READY_TIMEOUT_MS` / `VLM_READY_POLL_MS` | `8000` / `4000` | Readiness pre-check budget |
| `BENCH_IDLE_MS` | `5000` | How often the Test bench looks for work |
| `SEARCH_MIN_SIMILARITY` · `SEARCH_INDEX_MS` · `EMBED_ENABLED` | `0.5` · `20000` · `1` | Search by meaning. See [SEARCH.md](docs/SEARCH.md#settings-files-and-api) |
| `WORKER_CONCURRENCY` | `1` | Parallel claim loops (raise only with a GPU) |
| `WORKER_IDLE_MS` | `2000` | Poll interval when the queue is empty |
| `WORKER_MAX_RETRIES` | `3` | Then → `failed` |
| `WORKER_RETRY_BACKOFF_MS` | `5000` | Between retries |
| `WORKER_VLM_WARMUP_BACKOFF_MS` | `30000` | Deferral while models load |
| `SITE_ID` · `SITE_NAME` · `SHARE_SYNC_MS` | – · – · `30000` | Sharing between locations (§2.6). Empty = off |
| `TEMPLATE_MIN_CONFIRMATIONS` | `3` | Confirmed invoices before a template goes live |
| `EXTRACTIONS_DIR` | `./extractions` | JSON archive root |
| `OPTIMUS_CLIENT_PROFILE[_PATH]` | `data/client_profiles/active.json` | Active tenant profile |
| `BUSINESS_PORTAL_API_KEY` / `_URL` | – | ΓΕΜΗ Open Data |
| `OAUTH_SERVER_URL`, `VITE_OAUTH_PORTAL_URL`, `VITE_APP_ID`, `OWNER_OPEN_ID` | – | Auth. All empty = single-user mode: everyone is signed in as the built-in admin. `VITE_*` are fixed at build time |

</details>

<details>
<summary><b>vlm-service</b></summary>

| Variable | Compose value | Purpose |
|---|---|---|
| `AUTO_READ` | *(not set = `1`)* | Read clear digital invoices without a model. `0` = always use it |
| `SURYA_PRELOAD` | *(not set = `0`)* | Load Surya at startup instead of at the first scan |
| `SEMANTIC_ENABLED` / `SEMANTIC_MODEL` | `1` / `qwen2.5:3b` | Also: `qwen2.5:7b`, `phi3.5:mini`, `llama3.2:3b`, `mistral:7b` |
| `SEMANTIC_TIMEOUT` · `SEMANTIC_MAX_TOKENS` · `SEMANTIC_LOAD_WAIT` | `120` · `2048` · `180` | Inference limits / first-boot wait. The output cap is further limited to the room left in the context |
| `SEMANTIC_TEXT_CAP` · `SEMANTIC_MIN_OUTPUT` | `8000` · `768` | Max invoice chars sent; room always kept for the answer (text is trimmed head+tail to keep it) |
| `LLAMA_N_CTX` · `LLAMA_N_THREADS` · `LLAMA_N_THREADS_BATCH` · `LLAMA_N_BATCH` | `8192` · `10` · `10` · `512` | The fixed instructions are 3,798 tokens and a one-page invoice about 1,000, so 4096 is too small |
| `SURYA_LANGS` · `MAX_PAGES` | `el,en` · `10` | OCR languages, page cap |
| `VLM_ESCALATION` | `0` | Qwen-VL rescue of low-confidence text extractions |
| `QWEN_VL_` · `GEMMA_VL_` · `QWEN3VL_` · `QWEN35_` · `MINERU_` · `PADDLE_OCR_SERVICE_URL` | compose hostnames | Sidecar targets |
| `QWEN3VL_DPI` / `QWEN35_DPI` | `85` / `110` | Page raster resolution for vision |

</details>

<details>
<summary><b>Sidecars</b></summary>

| Service | Key settings |
|---|---|
| qwen-vl | `QWEN_VL_MAX_PIXELS=470400`, `QWEN_VL_DPI=96`, `QWEN_VL_DTYPE=fp32`, `QWEN_VL_LOCAL_MAX_TOKENS=448` |
| gemma-vl | explicit `GEMMA_VL_MODEL_PATH` / `GEMMA_VL_MMPROJ_PATH` snapshot paths, `LLAMA_N_CTX=8192`, `LLAMA_N_BATCH=1024`, `GEMMA_MAX_NEW_TOKENS=1536`, `GEMMA_JSON_GRAMMAR=0`, `GEMMA_TEXT_GROUNDING=1` (`GEMMA_GROUNDING_MAX_CHARS=6000`), `GEMMA_VL_DPI=100`, `HF_TOKEN` |
| qwen3vl | `--ctx-size 4096 --threads 10 --parallel 1 --no-mmap --temp 0.2 -n 2048` (b6907 has the multimodal KV-cache fix) |
| qwen35 | `--threads 12 --temp 0.1 --reasoning off --no-mmap` on b9828 |
| app | Volumes `uploads-data:/app/data/uploads` (invoice PDFs, after `Keep-Pdfs.ps1`, §18 #18) and `extractions:/app/extractions` (JSON exports) |
| optimusdb | `OPTIMUSDB_IMAGE` (default `ghcr.io/georgegeorgakakos/optimusdb:latest`); volumes `optimusdb-data`, `optimusdb-ipfs`; TinyLlama bind mount (§6.2) |
| mineru | `MINERU_BACKEND=pipeline`, `MINERU_DEVICE_MODE=cpu`, `MINERU_LANG=el` |
| paddle-ocr | `PADDLE_LANG=el`, `PADDLE_USE_TABLE=1`, `PADDLE_DPI=150`, `PADDLE_KIE_BACKEND=none\|llama_server\|ppchatocr`, `KIE_LLM_URL=http://qwen35:8800` |

</details>

ERP credentials, the engine choice, native-text and matching thresholds are stored in the database through the **Configuration** page, not in `.env`.

---

## 17. Operations & health

| Service | Health |
|---|---|
| app | `http://localhost:3000` |
| optimusdb | `docker inspect --format "{{.State.Health.Status}}" optimusdb` · `docker exec optimusdb sh -c "ss -tlnp"` (expect 4001, 8080, 8089) |
| vlm-service | `http://localhost:8300/health` (advertised engines, state of the semantic model) |
| qwen-vl · gemma-vl | `:8400/health` · `:8500/health` |
| qwen3vl · qwen35 | `:8600/health` · `:8800/health` |
| mineru · paddle-ocr | `:8700/health` · `:8900/health` |

```powershell
.\Show-OptimusConfig.ps1                  # .env (masked) + DB settings + health
docker compose logs -f vlm               # dispatcher, engine choice, timings ([Semantic] … prompt=… output=… tok)
docker exec optimusdb sh -c "tail -n 40 /root/logs/optimusdb.log"   # OptimusDB start-up progress
docker compose exec vlm pip show surya-ocr transformers llama-cpp-python
```

**Troubleshooting**

| Symptom | Likely cause → fix |
|---|---|
| A digital invoice takes minutes | The model was needed. `docker compose logs vlm` says why (`[Auto] the model reads this invoice: …`, or `[Template] … needs the model: …`). Teach the supplier in [Template Studio](docs/TEMPLATE_STUDIO.md) |
| New screens or behaviour missing after copying files | The containers still run the old images. Run `deployDockerFull.ps1`, then press Ctrl+F5 |
| Starting screen with "could not load your account" | The app can't reach OptimusDB. `docker logs optimus-app` shows `OptimusDB unreachable … ECONNREFUSED`. Check the node (next rows) |
| `optimusdb` unhealthy, nothing on 8089, log stops after `Knowledge Management store for Data (KBdata)` | IPFS blocks and OrbitDB stores are out of sync (old install without `optimusdb-ipfs`). Reset `optimusdb-data` once (§6.2) |
| `tinyllama` keeps restarting / `invalid magic characters` | The TinyLlama GGUF isn't mounted. Re-run `deployDockerFull.ps1` or download it into `optimusdb-models/` |
| `semantic extraction method=regex_fallback` with `Requested tokens … exceed context window` | `LLAMA_N_CTX` below 8192, or an old `semantic_extractor.py`. Redeploy |
| Invoices sit in `queued` after a reboot | Models are reloading. The worker defers without counting retries |
| Wrong line items / €-amounts from the P.O. box | The regex fallback ran because the semantic model wasn't loaded. Check `[Semantic]` logs and raise `SEMANTIC_LOAD_WAIT` |
| Old behaviour after editing Python | Edit `server/python/`, redeploy (the scripts re-stage with SHA checks), and clear the `vlm-cache` volume if needed |
| Truncated JSON | Raise the engine's `*_MAX_TOKENS` (the semantic model logs `Output hit max_tokens`) |
| Engine choice "does nothing" | The DB setting overrides `VLM_ENGINE`. Check Configuration, or `Show-OptimusConfig.ps1` |

---

## 18. Known issues & tech debt

Found while reviewing the 2026-10-24 snapshot; updated 2026-12-24. 🔴 = wrong behaviour, 🟡 = gap, ⚪ = housekeeping.

| # | Issue | Impact | Fix |
|---|---|---|---|
| 🔴 1 | `vlm-service/Dockerfile` does **not** `COPY vision_postprocess.py`, but `qwen3vl_engine.py` and `qwen35_engine.py` import it inside a `try` | Qwen3-VL and Qwen3.5 results **skip** number/VAT/currency post-processing silently (log: `postprocess skipped: No module named 'vision_postprocess'`) | Add `COPY vision_postprocess.py .` and stage it into `vlm-service/` in both deploy scripts |
| 🔴 2 | In `docker-compose.yml`, `mem_limit` sits **inside `environment:`** for vlm, qwen-vl, gemma-vl, mineru and paddle-ocr | Becomes an env var, so **no memory cap** is applied | **Fixed for `vlm`** (Dec 2026). Still to move: qwen-vl, gemma-vl, mineru, paddle-ocr (check RAM first: the caps have never been enforced) |
| 🔴 3 | The lean ZIP includes `.env` with a live `HF_TOKEN` and `JWT_SECRET` | Secret leak if the ZIP is shared | Rotate the HF token, and exclude `.env` in `compress-optimusInvoice-lean.ps1` |
| 🟡 4 | `paddle_ocr` is missing from `ALL_ENGINES` in `vlmRouter.ts` | No status tile or preload button for Paddle | Add `paddle_ocr: { type: "local" }` |
| 🟡 5 | Paddle Path A ends with `extraction_method = "unknown"` | Wrong UI badge | Add `"markdown" if used_engine in ("mineru","paddle_ocr")` |
| 🟡 6 | `paddle-ocr` is not in `docker-compose.prod.yml` / `.GPU.yml` | Selecting it on OCI silently falls back to Surya | Add the service + image to the `docker save` list |
| 🟡 7 | `vision_validator`'s `_validation.issues` / `needs_review` are never read by Node or the UI | Vision warnings are invisible to reviewers | Surface them in `invoiceProcessor` (force `review_needed`) and in the InvoiceDetail debug panel |
| ✅ 8 | `gemma_vl_local` returned nothing | Output cap 512 cut the JSON and the repair produced invalid JSON | **Fixed** (Dec 2026): cap 1536, field-level truncation repair. Update MODEL_VERSIONS |
| ⚪ 9 | Dead code: `server/vlmOrchestrator.ts`, `server/ocr.ts`, `server/pythonBridge.ts`, `server/python/vlm_extractor.py`. Stale `vlm-service/qwen_vl_engine.py` (544 vs 623 lines in `server/python/`) | Confusion during maintenance | Delete or archive |
| ⚪ 10 | `ComponentShowcase.tsx` calls `trpc.ai.chat`, which doesn't exist | `pnpm check` noise (the page isn't routed) | Remove the page or the call |
| ⚪ 11 | Stray `--json` file (an `.xlsx`) at the repo root, from a mistyped CLI flag | Clutter | Delete |
| ⚪ 12 | Doc drift: the compose header lists 7 services (there are 9). The UI comments say Qwen3-VL **Q5**_K_M but compose loads **Q4**_K_M. Several docs predate the queue and sidecars (see §5) | Misleading docs | Update when touching each file |
| ✅ 14 | The *Push to OptimusDB* feature called `/catalog/entries` and `/health`, which OptimusDB's HTTP API does not have | The push never succeeded | **Replaced** (24 Dec 2026) by sharing approved invoices through `crudput` (§2.6). `server/optimusDbClient.ts` is no longer used and can be deleted |
| ✅ 17 | Product matching and rule learning ran a demo instead of the app's data | No line was matched, corrections taught nothing | **Fixed** (Dec 2026), see §10 |
| ✅ 18 | The compose files mounted the PDF volume at `/app/uploads`, but the app writes to `/app/data/uploads` | Every rebuild of the app container deleted the uploaded PDFs | **Fixed in version 24.** Before the first rebuild with it, run `Keep-Pdfs.ps1`, and `Keep-Pdfs.ps1 -Restore` afterwards |
| 🔴 19 | An OptimusDB node runs any SQL that a connected peer sends (`/sqldml/1.0.0`), with no check in that handler, and there is no private network key | A peer could read or change users and invoices | Fix in the OptimusDB repo before connecting real sites. Until then, only trusted nodes on one machine or a VPN |
| 🟡 20 | Without OAuth, the clerk's name on an approval is typed in | It is not verified | Set up OAuth, or add accounts for clerks |
| 🔴 21 | **Qwen2.5-3B has a research licence** (Qwen Research, non-commercial). It is the default text model of the Docker version | Not allowed in a product for customers | Use an Apache 2.0 model, such as Qwen3.5-4B, or ask Alibaba Cloud for a licence. The desktop app already offers Qwen3.5-4B first |
| 🟡 15 | The OptimusDB image ships an empty TinyLlama GGUF and keeps its IPFS repo outside `/root/.cache/optimusdb` | Fresh installs crash-loop TinyLlama; recreating the container hangs the node | Worked around in compose (§6.2). Fix in the OptimusDB repo: put the repo under the data volume (or declare `VOLUME /root/swarmkbIpfs`) and bake in or drop the model |
| ⚪ 16 | `deploySolutionLocal.ps1` still starts MySQL | Host-side dev doesn't use OptimusDB | Point it at the `optimusdb` service |
| ⚪ 13 | `drizzle/` (schema + migrations) is excluded from the lean ZIP | Schema can't be reviewed from the snapshot | Include `drizzle/*.ts` in the lean package |

---

## 19. Roadmap

From [`BACKEND_FEATURE_SPECS.md`](BACKEND_FEATURE_SPECS.md) and the open items above:

- [ ] **RBAC roles**: `admin`, `approver`, `clerk`, `viewer` (the admin primitive already exists)
- [ ] **Immutable audit log** table for every approval, edit and ERP post
- [ ] **Duplicate / fraud detection** beyond approval auto-reject (supplier + number + amount fingerprint)
- [ ] **Multi-currency / FX** fields on invoices and lines
- [ ] **Confidence-driven review queue** using arithmetic and vision-validator scores
- [ ] Surface vision `needs_review` and issues in the UI (#7)
- [x] **Product matching and rule learning** on the app's data (#17)
- [x] **Multi-site, first step:** share approved invoices between OptimusDB nodes (§2.6)
- [ ] **Multi-site, next:** share templates and rules; only the elected coordinator posts to the ERP
- [x] Skip the LLM on digital PDFs when the layout and the arithmetic prove the result (§8)
- [ ] Measure the full extraction again now that the instructions are read in advance
- [ ] Status-aware starting screen: poll a health endpoint and enable Sign in when OptimusDB answers
- [ ] Benchmark Qwen3.5-4B vs Qwen3-VL-8B vs Paddle-KIE on the ground-truth set (`vLMBenchmark/`) and refresh MODEL_VERSIONS
- [ ] Real connectors for SAP B1 / Dynamics (the config UI already exists)
- [ ] Email-inbox ingestion feeding the queue

---

## 20. Keeping this README current

When something changes, update the matching section:

| You changed… | Update |
|---|---|
| a service in `docker-compose*.yml` | §6.1 container table, the architecture SVG, the compose header comment |
| an engine (added / fixed / disabled) | §7 engine table, `vlmRouter.ts` `ALL_ENGINES`, Configuration options, [MODEL_VERSIONS](docs/MODEL_VERSIONS.md) |
| a tRPC procedure | §13 API table |
| a page / route | §12 UI table |
| env vars | §16, `.env.example`, the `.env` template in `deployDockerFull.ps1` |
| the OptimusDB service | §6.1, §6.2, §17 |
| Template Studio | [TEMPLATE_STUDIO.md](docs/TEMPLATE_STUDIO.md) |
| teaching, line meanings, suggestions or shared knowledge | [READING_KNOWLEDGE.md](docs/READING_KNOWLEDGE.md) |
| how a PDF is divided into invoices | [SEVERAL_INVOICES.md](docs/SEVERAL_INVOICES.md) |
| a check, its strength or how accuracy is measured | [ACCURACY.md](docs/ACCURACY.md) |
| an engine, or how engines are compared | [TEST_BENCH.md](docs/TEST_BENCH.md), `BENCH_ENGINES` in `shared/bench.ts` |
| the questions that are understood | [ASK_YOUR_INVOICES.md](docs/ASK_YOUR_INVOICES.md) |
| the search, or its papers | `shared/search.ts` or `docs/search/data.mjs`, then `node docs/search/make.mjs` |
| a package, model or container | `docs/technologies/data.mjs`, then `node docs/technologies/make.mjs` |
| a doc in `docs/` | the **Guides** menu at the top, and the §5 status column |

The figures in `docs/figures/readme_*.svg` are hand-written SVG (no build step) and open in any editor. Mermaid blocks render natively on GitHub.

---

<div align="center">
<sub>OptimusInvoice · Optimus Research by George Georgakakos · IMU / ICCS, NTUA · MIT License · snapshot 2026-12-24</sub>
</div>
