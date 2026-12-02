<div align="center">

# 🧾 OptimusInvoice

**AI invoice automation for Greek and international supplier documents, with a decentralized data layer.**
PDF in → OCR / vision models → validated invoice JSON → product matching with rule learning → approval → ERP, stored in MySQL or in **OptimusDB** peer nodes.

![Version](https://img.shields.io/badge/snapshot-2026--12--02-0f1629)
![Node](https://img.shields.io/badge/node-22-339933)
![Python](https://img.shields.io/badge/python-3.11-3776AB)
![Containers](https://img.shields.io/badge/containers-9%20(+optimusdb)-E8472A)
![Engines](https://img.shields.io/badge/extraction%20engines-8%20active-1e3a5f)
![Database](https://img.shields.io/badge/database-MySQL%20%7C%20OptimusDB-0b7a75)
![CPU-first](https://img.shields.io/badge/runs%20on-CPU%20%7C%20GPU-475569)
![License](https://img.shields.io/badge/license-MIT-7c3aed)

*Optimus Research · George Georgakakos*

**[▶ Interactive demo: decentralized invoice management for a retail chain](docs/demo/decentralized-retail.html)**

</div>

<p align="center">
  <img src="docs/figures/optimusinvoice_architecture.drawio.svg" alt="OptimusInvoice runtime architecture: app, data layer with MySQL or OptimusDB, vlm-service dispatcher and six model sidecars" width="100%"/>
</p>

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

OptimusInvoice removes manual data entry for supplier invoices going into an ERP.

* **Reads anything.** Digital PDFs are read from their text layer in under a second. Scanned documents go through **MinerU**, **Surya OCR** or **PaddleOCR PP-StructureV3**. Hard layouts can be sent to one of four local **vision-language models** (Qwen2.5-VL, Gemma 3, Qwen3-VL, Qwen3.5).
* **Understands Greek invoices.** myDATA / ΑΑΔΕ headers (MARK, UID, authentication code, provider), ΑΦΜ / ΔΟΥ / ΓΕΜΗ, Greek number formats (`1.234,56`), the combined *Τιμολόγιο Πώλησης – Δελτίο Αποστολής*, credit notes, CMRs and dispatch notes.
* **Checks its own work.** The invoice's arithmetic (qty × price, Σ lines, VAT, totals) is used to repair, validate and score every extraction. Vision results are flagged for review and never silently "fixed".
* **Learns supplier codes.** A four-algorithm matcher maps supplier product codes to ERP codes. After about 3 corrections per pattern it learns a transformation rule, so matching becomes mostly automatic.
* **Runs offline on a CPU box.** All models are pre-downloaded into `./model_cache`, and every model stack lives in its own container. A GPU compose file is available for OCI A10 VMs.
* **Survives real life.** A database-backed queue means uploads return instantly, work continues after the browser closes, and invoices are deferred (not failed) while models warm up after a restart.
* **Goes decentralized with OptimusDB.** The data layer can run on [OptimusDB](https://github.com/georgeGeorgakakos/optimusdb), a peer-to-peer knowledge base (Go · libp2p · CRUD document stores · RDBMS + sqlite-vec). Each store, warehouse or tablet can hold its own node, keep working offline and sync with head office when the link is back ([§2](#2-optimusdb-integration), [§3](#3-decentralized-retail-scenario)).

---

## 2. OptimusDB integration

### 2.1 What OptimusDB is

[OptimusDB](https://github.com/georgeGeorgakakos/optimusdb) is a decentralized knowledge base developed within the EU Horizon Europe **Swarmchestrate** project (Grant #101135012). One node is one Go process with:

| Layer | What it gives OptimusInvoice |
|---|---|
| **libp2p transport** (`:4001`) | Peer discovery and direct node-to-node links, with no central broker |
| **Replicated document stores** (CRUD) — `crudput`, `crudget`, `crudupdate`, `cruddelete` | Invoice documents that **replicate to every peer**, so head office sees a store's invoices without polling |
| **Embedded RDBMS knowledge base** (`kbrdbms.db`) — `sqldml`, `sqlselect` | Full relational tables for one node: queue, line items, joins, `GROUP BY` analytics |
| **sqlite-vec + semantic index** | Vector search over metadata (supplier and product similarity, future work) |
| **Election / coordinator layer** (reputation-based) | A coordinator role for jobs that must run once in the swarm, such as ERP posting |
| **HTTP API** (`:8089`, prefix `/swarmkb`) | One endpoint, `POST /swarmkb/command`, carries every command as JSON |

### 2.2 Integration levels and status

| Level | What it does | Where | Status |
|---|---|---|---|
| **L1 · Catalogue push** | After an invoice completes, push its header and lines to OptimusDB as a catalogue entry (auto, per invoice, or bulk) | `server/optimusDbClient.ts`, `tryPushToOptimusDb()` in `invoiceProcessor.ts`, `optimusDb` router, Configuration → OptimusDB | ⚠️ **In `main` but not working.** It calls `/catalog/entries` and `/health`, which OptimusDB does not expose. It fails quietly (logged, non-blocking). See [§18 #14](#18-known-issues--tech-debt) |
| **L2 · OptimusDB as the main database** | `DB_BACKEND=mysql\|optimusdb`. Every Drizzle query is translated to the node's RDBMS SQL and run through `sqldml` on one node | `server/optimusdb/` adapter, `scripts/migrate-mysql-to-optimusdb.ts`, `docs/DATABASE_BACKENDS.md` | 🧪 **Built and tested (35/35 on MariaDB and on a mock OptimusDB), not yet merged.** Delivered as `optimusdb-backend.patch` for branch `feature/optimusdb-backend`. Not yet run against a real node |
| **L3 · Decentralized multi-site** | One node per site; working data stays local, finished invoices replicate as documents; one coordinator posts to the ERP | Reference design in [§3](#3-decentralized-retail-scenario) and the [interactive demo](docs/demo/decentralized-retail.html) | 📐 **Design only** |

> **Today, `main` runs on MySQL only** (`server/db.ts` uses `drizzle-orm/mysql2`). L2 lands when the patch is applied; L3 builds on L2.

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

| Data | MySQL backend | OptimusDB backend (L2) | Replicates to peers? |
|---|---|---|---|
| Users, configuration, queue, invoices, line items, mappings, rules, approvals | MySQL tables | `oi_*` tables in the node's RDBMS (`kbrdbms.db`) | ❌ `sqldml` writes stay on the node you call |
| Completed invoice documents (L3) | – | CRUD document store via `crudput` | ✅ yes |
| PDFs | `invoices.fileData` | same column in RDBMS | ❌ (L3 option: IPFS file ingest) |
| Extraction archive | `extractions/<date>/<client>/…json` on disk | same | ❌ |

### 2.5 Turning it on (after applying the patch)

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

Set `DB_BACKEND=mysql` and redeploy to go back.

### 2.6 Trade-offs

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

This is a **reference design (L3)**. It shows how the pieces in §2 fit a real multi-site retailer. It is not shipped code.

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
| OptimusDB as database (L2) | 🧪 patch ready |
| Replace the L1 client with `crudput` / `crudget` document sync on `/swarmkb/command` | ⬜ to do |
| Content-addressed invoice ids + status merge rule | ⬜ to do |
| ERP posting only on the coordinator (OptimusDB `election`) | ⬜ to do |
| Tablet capture app (PWA or Electron build) with an embedded edge node | ⬜ to do |
| Replication of mappings and rules | ⬜ to do |

---

## 4. What's changed

> The lean source snapshot has no git history. This changelog is rebuilt from the dated snapshots kept in the repo (`vlm-service/Dockerfile_28032026`, `vlm-service/Dockerfile_22062026`, `docker-compose_23062026.yml`, `docker-compose_18072026.yml`), the dates inside the docs, and the code.

```mermaid
timeline
    title OptimusInvoice evolution (2026)
    Early 2026   : pdfplumber + Tesseract.js extraction
                 : ML matcher + rule learning
                 : ERP client, Electron shell
    Feb 2026     : OptimusDB catalogue push (L1)
    Mar 2026     : vlm-service container (Surya OCR + Qwen2.5-3B GGUF semantic LLM)
                 : Regex parser fallback (8 layouts)
    Jun 2026     : Full compose stack (app, mysql, vlm, qwen-vl, gemma-vl, mineru)
                 : Gemma moved to llama.cpp GGUF (about 15x faster)
                 : Persistent queue + warm-up deferral, extraction archive
                 : Client profiles, myDATA + dispatch fields, vision validator
    Jul 2026     : Qwen3-VL-8B and Qwen3.5-4B llama-server sidecars
                 : OCI prod + GPU compose variants
    Oct 2026     : PaddleOCR PP-StructureV3 sidecar (+ optional KIE via qwen35)
                 : MinerU only as a sidecar, scans auto-routed to it
                 : Bulk actions, ΓΕΜΗ profile lookup
                 : OptimusDB backend adapter (L2, patch)
    Dec 2026     : README with OptimusDB + decentralized retail design (L3)
                 : Interactive retail demo
```

### 4.1 Extraction stack: from one script to nine containers

| Area | Before | Now |
|---|---|---|
| Text PDFs | `invoice_extractor_advanced.py` via pdfplumber, spawned per request | **pdfplumber pre-flight inside `vlm-service`** (≈0.1 s). NUL/control chars are stripped at the source because they used to crash `spawn()` in matching |
| Scanned PDFs | Tesseract.js (WASM) in Node | **MinerU sidecar** is picked automatically when healthy. **Surya 0.6.13** is the fallback. **PaddleOCR PP-StructureV3** can be selected explicitly |
| Understanding | Regex per layout | **Qwen2.5-3B Q4_K_M semantic LLM** (llama-cpp, temp 0, `n_ctx` 4096). It waits up to **180 s** for the model on first boot, because the regex fallback produced wrong line items |
| Vision engines | none | **qwen_vl_local** (Qwen2.5-VL-3B), **gemma_vl_local** (Gemma 3 4B GGUF), **qwen3vl_local** (Qwen3-VL-8B, llama-server b6907), **qwen35_local** (Qwen3.5-4B, llama-server b9828, reasoning off) |
| Isolation | single Python env | One container per conflicting stack: Surya needs `transformers==4.46.3`, Qwen-VL 5.4.0, MinerU torch 2.7 + transformers 4.57, Paddle 3.x, Qwen3.5 a newer llama.cpp |
| Vision safety | n/a | `vision_postprocess.py` (number, VAT and currency repair against pdfplumber reference text) and `vision_validator.py` (**flag, never fix**, `needs_review`) |
| Escalation | n/a | Low-confidence → Qwen-VL escalation exists but is **off by default** (`VLM_ESCALATION=0`): on CPU it can cost 30+ min per invoice |

### 4.2 Accuracy & domain logic

| Module | What it adds |
|---|---|
| `client_profile.py` + `data/client_profiles/*.json` | Per-tenant profile (e.g. `metro.json`), so the parser knows **who the recipient is** and never mistakes it for the issuer. Hot-reloaded on mtime change |
| `mydata_fields.py` | MARK, UID, authentication code and e-invoicing provider across the main Greek providers' label variants |
| `dispatch_fields.py` | Dispatch date, vehicle number and purpose for combined ΤΔΑ documents that classify as `invoice` |
| `document_classifier.py` | Adds `cheque` / `unknown`, so bank cheques are no longer forced into invoice fields |
| `arithmetic_validator.py` · `geometric_columns.py` · `ensemble_extractor.py` · `vlm_constrained.py` | The **ensemble**: geometric column reconstruction, constrained-schema VLM and the legacy parser compete, and the invoice's own arithmetic picks the winner. See [Line-item geometry](docs/OptimusInvoice_LineItemExtractionGeometry.md) |
| `supplier_layout_profiles.py` | Per-supplier column x-positions, unit normalisation to myDATA units (ΤΕΜΑΧΙΟ, ΚΙΛΟ, ΛΙΤΡΟ…), success stats |
| `semantic_extractor._normalize_number` | Multi-unit quantity fix (`1.437` vs `1,437`), VAT hallucination guard, totals reconciliation |

### 4.3 Processing, data & UI

| Area | What's new |
|---|---|
| **Persistent queue** | `invoices.process` only *enqueues*. `queueWorker.ts` claims jobs with `FOR UPDATE SKIP LOCKED` (MySQL), retries up to 3×, recovers orphaned `processing` rows on boot, and **defers without penalty** while the VLM is warming up |
| **`invoiceProcessor.ts`** | Extraction logic moved out of the router into a reusable pipeline with live progress strings and the engine used |
| **Extraction archive** | `extractionExporter.ts` writes every finalised extraction atomically to `extractions/<date>/<client>/<invoice>_<HHmmss>.json` |
| **Client profile page** | `/settings/client-profile`: edit the tenant profile, or draft one from **ΓΕΜΗ Open Data** by ΑΦΜ |
| **Queue page** | `/queue`: live status, retry, cancel, batch enqueue |
| **Invoice list · Approvals** | Filter bar, bulk process / approve / delete; submit / decide / history, **duplicate auto-reject**, export |
| **Configuration** | 8 selectable engines, a live VLM status grid with preload buttons, native-text toggle, ML thresholds, ERP connector forms, OptimusDB section |
| **UX** | Command palette (⌘/Ctrl-K), keyboard shortcuts, CSV / XLSX export, processing timeline, landing page |

### 4.4 Operations & deployment

| Script / file | Purpose |
|---|---|
| `deployDockerFull.ps1` | **Main deploy path.** Stages every service's Python from `server/python/` with SHA-verified copies, builds, smoke-tests and probes health. With the L2 patch it also picks MySQL or OptimusDB |
| `deploySolutionLocal.ps1` | Local dev deploy: pnpm, MySQL, `.env`, migrations, VLM containers, then the app on the host |
| `docker-compose.prod.yml` · `docker-compose.GPU.yml` | OCI VM (pre-loaded images, only `:3000` exposed) and OCI GPU VM (CUDA llama.cpp images) |
| `Download-*.ps1` | One-shot, offline-first pre-downloads of weights, wheels and pinned images |
| `Show-OptimusConfig.ps1` | Dumps `.env` (secrets masked), DB `settingsJson` and container health |
| `compress-optimusInvoice-lean.ps1` · `git_OptimusInvoice.ps1` | Source-only ZIP and the GitHub upload helper |
| `vLMBenchmark/` | Ollama-based kit to score candidate VLMs against your own invoices |

---

## 5. Documentation map

```mermaid
flowchart LR
    R["README.md - you are here"]
    R --> A["Architecture and models"]
    R --> P["Pipeline internals"]
    R --> D["Data layer"]
    R --> O["Build and ops"]
    R --> F["Roadmap and research"]
    A --> A1["architecture.md"]
    A --> A2["VLM AI Extraction Stack"]
    A --> A3["MODEL_VERSIONS"]
    A --> A4["GEMMA_BACKENDS / WHY_LLAMA_CPP"]
    P --> P1["Document handling"]
    P --> P2["BACKEND_PIPELINE"]
    P --> P3["Line-item geometry"]
    D --> D1["DATABASE_BACKENDS (L2 patch)"]
    D --> D2["demo/decentralized-retail.html"]
    D --> D3["Technical doc"]
    O --> O1["BUILD_OUTPUT"]
    F --> F1["BACKEND_FEATURE_SPECS"]
    F --> F2["vLMBenchmark README"]
    style R fill:#E8472A,color:#fff,stroke:#E8472A
    style D fill:#0b7a75,color:#fff
```

| Document | What it covers | Status |
|---|---|---|
| [`docs/demo/decentralized-retail.html`](docs/demo/decentralized-retail.html) | Interactive simulation of the L3 retail design (§3) | 🟢 New |
| `docs/DATABASE_BACKENDS.md` | MySQL vs OptimusDB backend: adapter, storage, migration, trade-offs | 🧪 Arrives with the L2 patch |
| [`architecture.md`](architecture.md) | Engine → container routing, proxy URLs per deploy path, CPU timings | 🟡 Missing qwen3vl, qwen35, mineru, paddle |
| [`docs/OptimusInvoiceVLMAIExtractionStack.md`](docs/OptimusInvoiceVLMAIExtractionStack.md) | Container topology, routing, models & versions, tuning | 🟡 Jun 2026, 5-container era |
| [`docs/MODEL_VERSIONS.md`](docs/MODEL_VERSIONS.md) | Library versions read from running containers, and why each model was chosen | 🟡 Needs Qwen3-VL, Qwen3.5, MinerU, Paddle rows |
| [`docs/GEMMA_BACKENDS.md`](docs/GEMMA_BACKENDS.md) | transformers bf16 vs llama.cpp Q4_K_M for Gemma 3 | 🟢 Current |
| [`docs/WHY_LLAMA_CPP.md`](docs/WHY_LLAMA_CPP.md) | Why GGUF/llama.cpp is the production backend on CPU | 🟢 Current |
| [`docs/VLM_ARCHITECTURE.md`](docs/VLM_ARCHITECTURE.md) | The original 2-container split | 🔴 Historical |
| [`docs/OptimusInvoice_docHandling.md`](docs/OptimusInvoice_docHandling.md) | Code-level trace of the text path | 🟡 Predates MinerU, Paddle |
| [`docs/BACKEND_PIPELINE.md`](docs/BACKEND_PIPELINE.md) | Upload vs process phases, Python script reference | 🟡 Describes inline processing (now queued) |
| [`docs/OptimusInvoice_LineItemExtractionGeometry.md`](docs/OptimusInvoice_LineItemExtractionGeometry.md) | Geometric columns, constrained VLM, arithmetic validator, ensemble | 🟢 Current |
| [`docs/OptimusInvoice_TechnicalDoc.md`](docs/OptimusInvoice_TechnicalDoc.md) | File-by-file reference, DB schema, tRPC routers, ERP & OptimusDB (L1) | 🟡 v2.0 Mar 2026 |
| [`docs/BUILD_OUTPUT.md`](docs/BUILD_OUTPUT.md) | Web vs Electron builds | 🟢 Current |
| [`BACKEND_FEATURE_SPECS.md`](BACKEND_FEATURE_SPECS.md) | RBAC, audit log, duplicate/fraud detection, FX | 🟢 Roadmap |
| [`vLMBenchmark/README.md`](vLMBenchmark/README.md) | Benchmark VLMs on your invoices via Ollama | 🟢 Standalone tool |

**Figures** live in [`docs/figures/`](docs/figures). The three architecture figures (`optimusinvoice_architecture`, `optimusdb_data_layer`, `decentralized_retail_topology`) are **`.drawio.svg`** files: GitHub shows them as images, and diagrams.net or the VS Code *Draw.io Integration* extension opens them as editable diagrams. `readme_extraction_paths.svg` is hand-written SVG. `readme_architecture.svg` is superseded by `optimusinvoice_architecture.drawio.svg`; the other figures show the Mar–Jun 2026 design.

---

## 6. Architecture

### 6.1 Containers

All services join the external Docker network **`optimus_ai_net`**. Model weights are bind-mounted from **`./model_cache`** and run offline (`HF_HUB_OFFLINE=1`).

| Service | Container | Port (host → internal) | Role | Model / runtime |
|---|---|---|---|---|
| `app` | `optimus-app` | 3000 → 3000 | React UI, tRPC API, queue worker, Python ML matcher | Node 22 · Express 4 · tRPC 11 |
| `mysql` | `optimus-mysql` | 3306 → 3306 | Data store **and** job queue (default backend) | MySQL 8.0 · Drizzle |
| `optimusdb` *(L2 patch, profile `optimusdb`)* | `optimusdb` | 8089 · 4001 | Data store + queue in the node's RDBMS; P2P link to other sites | OptimusDB (Go · libp2p · CRUD stores · RDBMS) |
| `vlm` | `vlm-service` | **8300 → 8100** | Dispatcher, pdfplumber, Surya, semantic LLM, regex, validators | Surya 0.6.13 · llama-cpp-python 0.3.16 · Qwen2.5-3B Q4_K_M |
| `qwen-vl` | `optimus_qwen_vl` | 8400 | Vision → JSON | Qwen2.5-VL-3B · transformers 5.4 · fp32 CPU |
| `gemma-vl` | `optimus_gemma_vl` | 8500 | Vision → JSON | gemma-3-4b-it Q4_K_M + mmproj · llama-cpp-python |
| `qwen3vl` | `optimus_qwen3vl` | 8600 | Vision → JSON | Qwen3-VL-8B Q4_K_M · `llama.cpp:server-b6907` |
| `qwen35` | `optimus_qwen35` | 8800 | Vision → JSON, **and** the KIE LLM for Paddle | Qwen3.5-4B Q4_K_M · `llama.cpp:server-b9828` |
| `mineru-service` | `optimus_mineru` | 8700 | Reader: PDF → Markdown | MinerU `pipeline`, CPU |
| `paddle-ocr` | `optimus_paddle_ocr` | 8900 | Reader (Path A), or reader + KIE (Path B) | PP-StructureV3 · `el_PP-OCRv5_mobile_rec` |

> **Why so many containers?** These stacks pin mutually incompatible versions of `transformers`, torch and llama.cpp. Every new model gets **a new sidecar with the same HTTP contract** (`GET /health`, `POST /extract-pdf`), never a change to `vlm-service`'s environment.

### 6.2 Hardware baseline

CPU-only reference box: **12 cores / 64 GB RAM**, no GPU. Each heavy model runs single-stream (`--parallel 1`, `WORKER_CONCURRENCY=1`). A GPU raises throughput; see `docker-compose.GPU.yml` (Qwen3.5-4B ≈ 4–6 GB VRAM, Qwen3-VL-8B ≈ 8–10 GB).

---

## 7. Extraction engines

Selected under **Configuration → VLM / AI Extraction Engines** (stored per user in `settingsJson.vlmEngine`; `VLM_ENGINE` is only the default).

| Engine key | Path | What runs | Best for | Status |
|---|---|---|---|---|
| `auto` / `surya` | A | pdfplumber → *(scanned)* MinerU if healthy, else Surya → semantic LLM | **Default.** Digital PDFs are instant and exact | ✅ |
| `mineru` | A | MinerU Markdown → semantic LLM (Surya fallback) | Scanned docs, complex tables | ✅ |
| `paddle_ocr` | A or B | PP-StructureV3 Markdown → semantic LLM, or JSON via qwen35 with KIE on | Table-heavy Greek invoices | ✅ |
| `qwen35_local` | B | Qwen3.5-4B vision via llama-server | Hard layouts, ≈ half the latency of the 8B | ✅ |
| `qwen3vl_local` | B | Qwen3-VL-8B vision via llama-server | Hardest layouts, stamps, overlaps | ✅ |
| `gemma_vl_local` | B | Gemma 3 4B-it GGUF | Second, independent vision opinion | ⚠️ Re-verify (last seen returning 0 chars) |
| `qwen_vl_local` | B | Qwen2.5-VL-3B transformers fp32 | Reference vision model. Slow | ✅ (local compose only) |
| `got_ocr2` · `marker` · `olmocr` · `qwen_vl` | – | – | – | ❌ disabled in UI |

**Path A = read, then understand.** A reader produces text or Markdown, and the semantic LLM maps it to the invoice schema.
**Path B = see and answer.** A vision model returns invoice JSON directly, which is post-processed and validated, with problems flagged rather than overwritten.

---

## 8. How a PDF becomes JSON

<p align="center">
  <img src="docs/figures/readme_extraction_paths.svg" alt="Path A (reader then semantic LLM) and Path B (vision model to JSON) inside vlm-service, then Node post-processing" width="100%"/>
</p>

```mermaid
flowchart TD
    IN(["PDF + engine + use_native_text"]) --> E{"engine"}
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

On the Node side, `python-integration.ts → classifyAndExtract()` checks the VLM health endpoint (throwing `VlmNotReadyError` during warm-up), sends the PDF to `/extract-pdf`, classifies the document type and assembles the extraction with its audit trail (`_vlm_engine`, `_vlm_extraction_method`, `_vlm_raw_text`, `_vlm_structured`).

**Confidence.** The regex path starts at 40, the semantic path at 80; both add points for found fields. Vision validation lowers confidence when the numbers don't reconcile.

---

## 9. Processing lifecycle

```mermaid
sequenceDiagram
    autonumber
    actor U as User
    participant UI as React UI
    participant API as tRPC (app)
    participant DB as MySQL or OptimusDB
    participant W as Queue worker
    participant V as vlm-service
    participant PY as Python ML
    U->>UI: drop PDFs
    UI->>API: invoices.upload (base64)
    API->>DB: store file · status=pending
    UI->>API: invoices.process / batchEnqueue
    API->>DB: status=queued (returns instantly)
    loop every WORKER_IDLE_MS
        W->>DB: claim next job
    end
    W->>V: GET /health
    alt models still loading
        W->>DB: re-queue at back (no retry counted)
    else ready
        W->>V: POST /extract-pdf
        V-->>W: invoice JSON + method + text
        W->>DB: line items · progress · engine
        W->>PY: ml_product_matcher_v2 (per line)
        PY-->>W: candidates + confidence
        W->>DB: auto-accept at or above threshold · status=review_needed
        W->>W: write extractions/…json · OptimusDB push (L1) · notify
    end
    U->>UI: review, correct, approve
    UI->>API: products.confirmMatch → rule learning
    UI->>API: approvals.decide → post to ERP
```

```mermaid
stateDiagram-v2
    [*] --> pending: upload
    pending --> queued: process / batchEnqueue
    queued --> processing: worker claims
    processing --> queued: VLM warming up (no penalty)
    processing --> queued: error, retries left
    processing --> failed: retries exhausted
    processing --> review_needed: invoice / credit note / cheque / unknown
    processing --> completed: CMR / dispatch note
    queued --> pending: cancelQueued
    failed --> queued: retry
    review_needed --> completed: confirmed / approved
    completed --> [*]
```

| Type | Line items | ML matching | Final status |
|---|---|---|---|
| `invoice`, `credit_note` | ✅ | ✅ per line, auto-accept ≥ `autoAcceptThreshold` (default **90**) | `review_needed` |
| `dispatch_note` | goods list | – | `completed` |
| `cmr` | – | – | `completed` |
| `cheque`, `unknown` | – | – | `review_needed` |

---

## 10. Product matching & rule learning

`ml_product_matcher_v2.py` runs once per line item:

| Priority | Algorithm | Confidence |
|---|---|---|
| 1 | Exact code in the knowledge base | 100 |
| 2 | Learned transformation rule for this supplier | 75–95 |
| 3 | Fuzzy code similarity (`difflib`) | 40–74 |
| 4 | Description similarity | 20–60 |

`rule_learning_engine.py` creates a rule after **3 confirmations** of the same pattern (`prefix_addition`, `prefix_removal`, `suffix_addition`, `suffix_removal`, `separator_removal`, `character_replacement`, `regex_pattern`).

| Invoice | Supplier code | User picks | System |
|---|---|---|---|
| #1 | `74245` | `317-74245` | records |
| #2 | `74810` | `317-74810` | records |
| #3 | `75001` | `317-75001` | ✅ rule: add prefix `317-` |
| #4+ | any | – | applied automatically |

In the decentralized design (§3.5) these rules replicate, so a rule learned in one store applies in all of them.

---

## 11. Multi-client profiles & ΓΕΜΗ lookup

Each deployment serves **one receiving client** (e.g. METRO or Ferryscanner). The profile tells the parsers what *that* client looks like, so its name and address are never extracted as the supplier.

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

* **Location:** `OPTIMUS_CLIENT_PROFILE_PATH`, then `OPTIMUS_CLIENT_PROFILE`, then `data/client_profiles/active.json`.
* **Hot reload:** a save from the UI applies to the next invoice without a restart.
* **ΓΕΜΗ:** `clientProfile.lookupByVat` drafts a profile from an ΑΦΜ via the Business Portal Open Data API (`BUSINESS_PORTAL_API_KEY`).
* **No profile loaded** = fully generic extraction.

---

## 12. User interface

| Route | Page | Highlights |
|---|---|---|
| `/` | Home | Landing page |
| `/dashboard` | Dashboard | Automation rate, analytics, pending approvals, KB stats |
| `/invoices/upload` | Upload | Drag-and-drop multi-file, live queue status per file |
| `/queue` | Processing Queue | Live progress, engine used, retry / cancel |
| `/invoices` | Invoice List | Filters, bulk process / approve / delete, export |
| `/invoices/:id` | Invoice Detail | Side-by-side PDF, extraction-method badge, line items, push to ERP / OptimusDB, debug panel |
| `/approvals` | Approvals | Pending queue, decide, history, duplicate auto-reject |
| `/extractions` | Extractions | Archived JSON by date and client |
| `/knowledge-base` · `/rules` | Knowledge Base · Rule Learning | Mappings, rules, suppliers, CSV import, stats |
| `/erp-model` | ERP Data Model | Product catalogue, import, auto-map, unmapped |
| `/configuration` | Configuration | ERP connector, engine + VLM status grid, ML thresholds, **OptimusDB** |
| `/settings/client-profile` | Client Profile | Tenant profile editor + ΓΕΜΗ lookup |

Global: ⌘/Ctrl-K command palette, keyboard shortcuts (`?`), light/dark theme, Electron desktop wrapper.

---

## 13. API reference (tRPC)

All endpoints are tRPC procedures under `/api/trpc`. Apart from `system` and `auth`, every procedure is `protectedProcedure`.

<details>
<summary><b>15 routers · ~100 procedures</b> (click to expand)</summary>

| Router | Procedures |
|---|---|
| `system` | `health`, `notifyOwner` (admin) |
| `auth` | `me`, `logout` |
| `invoices` | `list`, `getById`, `delete`, `getPdf`, `upload`, `process` (enqueue), `batchEnqueue`, `queueStatus`, `retry`, `cancelQueued`, `statistics`, `analytics`, `exportHistory`, `exportById` |
| `extractions` | `list`, `get`, `delete`, `reexport` |
| `products` | `search`, `match`, `confirmMatch` |
| `rules` | `list`, `bySupplier`, `statistics` |
| `knowledgeBase` | `mappings`, `updateMapping`, `deleteMapping`, `rules`, `deleteRule`, `updateRule`, `suppliers`, `stats`, `importMappings` |
| `erpModel` | `products`, `categories`, `stats`, `mappingCounts`, `unmapped`, `upsertProduct`, `deleteProduct`, `importProducts`, `autoMap`, `allMappings`, `addMapping`, `updateMapping`, `deleteMapping`, `exportProducts`, `suppliers` |
| `softone` (ERP connector) | `testConnection`, `getProducts`, `findProduct`, `getSuppliers`, `findSupplier`, `createInvoice` |
| `approvals` | `pending`, `byInvoice`, `submit`, `decide`, `history`, `exportApproved`, `pendingCount`, `autoRejectDuplicate` |
| `notifications` | `list`, `unreadCount`, `markRead`, `markAllRead` |
| `configuration` | `get`, `getSettings`, `saveSettings`, `save`, `testConnection` |
| `optimusDb` | `testConnection`, `pushInvoice`, `pushAll` (L1, see §18 #14) |
| `clientProfile` | `get`, `upsert`, `lookupByVat` |
| `vlm` | `status`, `preload` |

</details>

**VLM service HTTP (`vlm-service :8100`)**: `GET /health`, `POST /extract-pdf`, `POST /ocr`, `POST /ocr/pipeline`, `POST /chat/vision`, `POST /convert/pdf[/upload]`, `GET /models`, `POST /preload/{engine}`.

**OptimusDB HTTP (`:8089`)**: `POST /swarmkb/command` with `{"method":{"cmd":"sqldml"},"criteria":[…]}` (SQL, used by L2) or `crudput` / `crudget` / `crudupdate` / `cruddelete` with `"dstype"` (replicated documents, for L3); `GET /swarmkb/peers`. Full surface: [OptimusDB INTERFACE.md](https://github.com/georgeGeorgakakos/optimusdb/blob/main/docs/INTERFACE.md).

### Data model

Tables (Drizzle, `drizzle/schema.ts`): `users`, `invoices` (also the queue), `invoiceLineItems`, `suppliers`, `products`, `productMappings`, `transformationRules`, `configuration` (`settingsJson`), `notifications`, `approvals`. On OptimusDB they become `oi_*` tables. Full column reference: [Technical doc §6](docs/OptimusInvoice_TechnicalDoc.md#6-database-schema).

---

## 14. Repository layout

```text
optimusInvoice/
├── client/src/
│   ├── pages/                 13 routed pages (see §12)
│   ├── components/            DashboardLayout, CommandPalette, ProcessingTimeline, ui/ (shadcn)
│   └── lib/                   trpc, csvExport, exportInvoices
├── server/
│   ├── _core/                 Express bootstrap, tRPC, OAuth, env
│   ├── routers.ts             appRouter + clientProfileRouter + vlmRouter
│   ├── invoiceProcessor.ts    shared extraction pipeline (called by the worker)
│   ├── queueWorker.ts         persistent background queue
│   ├── python-integration.ts  Node ↔ vlm-service bridge
│   ├── invoiceDb.ts · db.ts   Drizzle queries · connection (MySQL today)
│   ├── optimusDbClient.ts     OptimusDB L1 catalogue push
│   ├── optimusdb/             L2 adapter: translator, sqldml client, schema bootstrap, mock  (patch)
│   ├── softoneClient.ts       ERP client
│   └── python/                SOURCE OF TRUTH for every service's Python
├── scripts/                   migrate-mysql-to-optimusdb.ts  (patch)
├── vlm-service/  gemma-vl-service/  mineru-service/  paddle-ocr-service/
├── docker-compose.yml · docker-compose.prod.yml · docker-compose.GPU.yml
├── data/client_profiles/      metro.json
├── docs/                      specialised docs, figures/, demo/decentralized-retail.html
├── electron/                  desktop wrapper
├── vLMBenchmark/              VLM benchmark kit
└── *.ps1                      deploy, download, config-dump, packaging scripts
```

> **Sync rule.** Edit Python only in `server/python/`. The deploy scripts copy it (SHA-verified) into each service folder before `docker build`.

---

## 15. Deployment

```mermaid
flowchart LR
    subgraph prep["One-time, needs internet"]
        D1["Download-VlmWheels.ps1"]
        D2["Download-Qwen3VL.ps1 · Qwen35"]
        D4["Download-MineruWheels.ps1"]
        D5["Download-PaddleModels.ps1"]
    end
    prep --> MC[("./model_cache<br/>+ service wheels")]
    MC --> L["deployDockerFull.ps1<br/>Windows · Docker Desktop · CPU"]
    MC --> DEV["deploySolutionLocal.ps1<br/>app on host · pnpm dev"]
    L -->|"docker save"| OCI["OCI VM<br/>docker-compose.prod.yml"]
    L -->|"docker save"| GPU["OCI GPU VM<br/>docker-compose.GPU.yml"]
    L -.->|"DB_BACKEND=optimusdb"| ODB[("OptimusDB node or K3s cluster")]
    style L fill:#E8472A,color:#fff
    style ODB fill:#0b7a75,color:#fff
```

### Prerequisites

| | Version | Notes |
|---|---|---|
| Docker Desktop / Engine | recent | `docker network create optimus_ai_net` once |
| Node.js + pnpm | 22 · 10.x | Only for host-side development |
| Python | 3.11 | For the download scripts |
| Disk | ~40 GB | Weights, wheels, images |
| RAM | 64 GB recommended | If all sidecars run |
| `HF_TOKEN` | – | Gemma 3 is gated |
| OptimusDB | `ghcr.io/georgegeorgakakos/optimusdb:latest` | Only with `DB_BACKEND=optimusdb` |

### Full stack (recommended)

```powershell
# 1. one-time downloads (internet)
.\Download-VlmWheels.ps1
.\Download-Qwen3VL.ps1
.\Download-Qwen35.ps1
.\Download-MineruWheels.ps1
docker compose build paddle-ocr ; .\Download-PaddleModels.ps1

# 2. configure
copy .env.example .env      # JWT_SECRET, HF_TOKEN, BUSINESS_PORTAL_API_KEY, DB_BACKEND

# 3. deploy (stages server/python, builds, smoke-tests)
.\deployDockerFull.ps1

# 4. open http://localhost:3000 → Configuration → pick engine → upload
```

First cold start: `vlm` ≈ 8 min, vision sidecars 4–11 min. The worker defers invoices until `vlm` is healthy.

### Development (app on host)

```powershell
.\deploySolutionLocal.ps1   # MySQL + VLM in Docker, migrations, then:
pnpm dev                    # http://localhost:3000
pnpm check                  # TypeScript
pnpm test                   # vitest
pnpm test:optimusdb         # same suite on the mock OptimusDB (L2 patch)
```

### OCI / GPU · Desktop

`docker save` the images, `docker load` them on the VM, copy `.env`, `model_cache/` and `data/client_profiles/`, then `docker compose -f docker-compose.prod.yml up -d` (or `docker-compose.GPU.yml`). Only port **3000** is published. Desktop: `pnpm electron:build:win` (or `:mac`, `:linux`).

---

## 16. Configuration

<details>
<summary><b>App &amp; worker</b> (<code>optimus-app</code>)</summary>

| Variable | Default | Purpose |
|---|---|---|
| `DATABASE_URL` | – | `mysql://…@mysql:3306/invoice_automation` (MySQL backend) |
| `DB_BACKEND` | `mysql` | `mysql` or `optimusdb` (L2 patch) |
| `OPTIMUSDB_URL` | `http://optimusdb:8089` | OptimusDB node for the L2 backend |
| `JWT_SECRET` | – | 64-byte hex session secret |
| `VLM_SERVICE_URL` | `http://localhost:8100` (compose: `http://vlm:8100`) | Extraction dispatcher |
| `VLM_ENGINE` | `auto` | Default engine (the user's DB setting wins) |
| `VLM_TIMEOUT` | `600000` | ms per `/extract-pdf` call |
| `WORKER_CONCURRENCY` · `WORKER_IDLE_MS` · `WORKER_MAX_RETRIES` | `1` · `2000` · `3` | Queue worker |
| `WORKER_RETRY_BACKOFF_MS` · `WORKER_VLM_WARMUP_BACKOFF_MS` | `5000` · `30000` | Backoffs |
| `EXTRACTIONS_DIR` | `./extractions` | JSON archive root |
| `OPTIMUS_CLIENT_PROFILE[_PATH]` | `data/client_profiles/active.json` | Active tenant profile |
| `BUSINESS_PORTAL_API_KEY` / `_URL` | – | ΓΕΜΗ Open Data |

</details>

<details>
<summary><b>vlm-service</b></summary>

| Variable | Compose value | Purpose |
|---|---|---|
| `SEMANTIC_ENABLED` / `SEMANTIC_MODEL` | `1` / `qwen2.5:3b` | Semantic LLM |
| `SEMANTIC_TIMEOUT` · `SEMANTIC_MAX_TOKENS` · `SEMANTIC_LOAD_WAIT` | `120` · `1024` · `180` | Inference limits / first-boot wait |
| `LLAMA_N_CTX` · `LLAMA_N_THREADS` · `LLAMA_N_BATCH` | `4096` · `10` · `512` | ≥ 4096 avoids truncated JSON |
| `SURYA_LANGS` · `MAX_PAGES` | `el,en` · `10` | OCR languages, page cap |
| `VLM_ESCALATION` | `0` | Qwen-VL rescue of low-confidence extractions |
| `QWEN3VL_DPI` / `QWEN35_DPI` | `85` / `110` | Page raster resolution for vision |

</details>

<details>
<summary><b>Sidecars</b></summary>

| Service | Key settings |
|---|---|
| qwen-vl | `QWEN_VL_MAX_PIXELS=470400`, `QWEN_VL_DPI=96`, `QWEN_VL_DTYPE=fp32` |
| gemma-vl | `GEMMA_VL_MODEL_PATH` / `GEMMA_VL_MMPROJ_PATH`, `LLAMA_N_BATCH=1024`, `GEMMA_VL_DPI=100` |
| qwen3vl | `--ctx-size 4096 --threads 10 --parallel 1 --no-mmap --temp 0.2 -n 2048` |
| qwen35 | `--threads 12 --temp 0.1 --reasoning off --no-mmap` |
| mineru | `MINERU_BACKEND=pipeline`, `MINERU_DEVICE_MODE=cpu`, `MINERU_LANG=el` |
| paddle-ocr | `PADDLE_LANG=el`, `PADDLE_USE_TABLE=1`, `PADDLE_DPI=150`, `PADDLE_KIE_BACKEND=none\|llama_server\|ppchatocr` |

</details>

ERP credentials, the engine choice, matching thresholds and the L1 OptimusDB push settings (`optimusDbEnabled`, `optimusDbApiUrl`, `optimusDbAuthToken`, `optimusDbCatalog`, `optimusDbNodeId`) are stored in the database through **Configuration**, not in `.env`.

---

## 17. Operations & health

| Service | Health |
|---|---|
| app | `http://localhost:3000` |
| vlm-service | `http://localhost:8300/health` |
| qwen-vl · gemma-vl · qwen3vl · qwen35 | `:8400` · `:8500` · `:8600` · `:8800` `/health` |
| mineru · paddle-ocr | `:8700` · `:8900` `/health` |
| optimusdb | `curl http://localhost:8089/swarmkb/peers` |

```powershell
.\Show-OptimusConfig.ps1                  # .env (masked) + DB settings + health
docker compose logs -f vlm               # dispatcher, engine choice, timings
docker compose logs -f optimusdb         # sqldml statements, peer activity
```

| Symptom | Likely cause → fix |
|---|---|
| Invoices sit in `queued` after a reboot | Models are reloading (~8 min); the worker defers without counting retries |
| Wrong line items | The regex fallback ran because the semantic model wasn't loaded. Raise `SEMANTIC_LOAD_WAIT` |
| Old behaviour after editing Python | Edit `server/python/`, redeploy, and clear the `vlm-cache` volume if needed |
| Truncated JSON | Raise `LLAMA_N_CTX` (≥ 4096) or the engine's `*_MAX_TOKENS` |
| "Push to OptimusDB" fails | Expected on `main`: L1 calls endpoints OptimusDB doesn't have (§18 #14) |
| `DB_BACKEND` does nothing | The L2 patch isn't applied yet (§2.2) |

---

## 18. Known issues & tech debt

🔴 = wrong behaviour, 🟡 = gap, ⚪ = housekeeping.

| # | Issue | Impact | Fix |
|---|---|---|---|
| 🔴 1 | `vlm-service/Dockerfile` does not `COPY vision_postprocess.py` | Qwen3-VL and Qwen3.5 results skip number/VAT/currency post-processing | Add `COPY vision_postprocess.py .` and stage it in both deploy scripts |
| 🔴 2 | In `docker-compose.yml`, `mem_limit` sits inside `environment:` for several services | No memory cap is applied | Move to service level |
| 🔴 3 | The lean ZIP includes `.env` with live `HF_TOKEN` / `JWT_SECRET` | Secret leak if shared | Rotate, and exclude `.env` from the lean ZIP |
| 🟡 4 | `paddle_ocr` missing from `ALL_ENGINES` in `vlmRouter.ts` | No status tile / preload for Paddle | Add it |
| 🟡 5 | Paddle Path A ends with `extraction_method = "unknown"` | Wrong UI badge | Map to `markdown` |
| 🟡 6 | `paddle-ocr` not in prod / GPU compose | Falls back to Surya on OCI | Add the service |
| 🟡 7 | `vision_validator` issues / `needs_review` never reach the UI | Vision warnings invisible | Surface in `invoiceProcessor` and InvoiceDetail |
| 🟡 8 | `gemma_vl_local` last documented as returning 0 chars | Unclear if usable | Re-test |
| ⚪ 9 | Dead code: `vlmOrchestrator.ts`, `ocr.ts`, `pythonBridge.ts`, `vlm_extractor.py` | Confusion | Delete or archive |
| ⚪ 10 | `ComponentShowcase.tsx` calls a missing `trpc.ai.chat` | `pnpm check` noise | Remove |
| ⚪ 11 | Stray `--json` file at the repo root | Clutter | Delete |
| ⚪ 12 | Doc drift (compose header, Q4 vs Q5 comments, pre-queue docs) | Misleading docs | Update when touching each file |
| ⚪ 13 | `drizzle/` excluded from the lean ZIP | Schema not reviewable | Include it |
| 🔴 14 | **L1 OptimusDB push** calls `/catalog/entries` and `/health`; OptimusDB has neither route (its data interface is `POST /swarmkb/command`, plus `/swarmkb/peers` and the `/api/v1/…` endpoints) | Every push fails quietly; "Test Connection" always fails | Rewrite on `crudput` (documents) as part of L3, or remove once L2 is the main database |
| 🟡 15 | L2 backend not merged; never run against a real OptimusDB node | `DB_BACKEND` has no effect on `main` | Apply `optimusdb-backend.patch`, run `pnpm test:optimusdb`, then test on a live node |

---

## 19. Roadmap

**Data layer (OptimusDB)**
- [ ] Merge the L2 backend (`feature/optimusdb-backend`) and validate on a real node and on the Swarmchestrate K3s cluster
- [ ] Replace L1 with replicated invoice documents (`crudput` / `crudget`)
- [ ] Content-addressed invoice ids + monotonic status merge (§3.5)
- [ ] ERP posting only from the elected coordinator
- [ ] Offline-first tablet capture app with an embedded edge node
- [ ] Replicate mappings and learned rules across sites
- [ ] Per-table opt-out of OptimusDB's automatic catalogue entries

**Extraction & product**
- [ ] RBAC roles, immutable audit log, duplicate / fraud detection, multi-currency (see [`BACKEND_FEATURE_SPECS.md`](BACKEND_FEATURE_SPECS.md))
- [ ] Confidence-driven review queue; surface vision `needs_review` in the UI (#7)
- [ ] Benchmark Qwen3.5-4B vs Qwen3-VL-8B vs Paddle-KIE on the ground-truth set and refresh MODEL_VERSIONS
- [ ] Real connectors for SAP B1 / Dynamics
- [ ] Email-inbox ingestion feeding the queue

---

## 20. Keeping this README current

| You changed… | Update |
|---|---|
| a service in `docker-compose*.yml` | §6.1, `optimusinvoice_architecture.drawio.svg`, the compose header |
| an engine | §7, `vlmRouter.ts` `ALL_ENGINES`, [MODEL_VERSIONS](docs/MODEL_VERSIONS.md) |
| the database layer / OptimusDB integration | §2 status table, §3.6, §18, `optimusdb_data_layer.drawio.svg`, `decentralized_retail_topology.drawio.svg`, `docs/DATABASE_BACKENDS.md` |
| a tRPC procedure · a page · env vars | §13 · §12 · §16 |
| a doc in `docs/` | §5 status column |

**Editing the architecture figures:** open a `docs/figures/*.drawio.svg` file in diagrams.net (File → Open from → Device) or in VS Code with the *Draw.io Integration* extension, edit, and save it under the same name; the file stays a valid SVG for GitHub. Each was first generated by a script in `docs/figures/src/` (`python fig_architecture.py ..` etc.); once you edit a file in draw.io, that file is the source and the script is only a starting point. Mermaid blocks render natively on GitHub. The demo in `docs/demo/` is one self-contained HTML file with no build step.

---

<div align="center">
<sub>OptimusInvoice · Optimus Research by George Georgakakos · MIT License · snapshot 2026-12-02</sub>
</div>
