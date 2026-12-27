<!-- Written by docs/technologies/make.mjs from docs/technologies/data.mjs. Change data.mjs, not this file. -->
# Technologies: what OptimusInvoice is built with

[← All guides](../README.md#guides)

Every framework, library, AI model and outside service, with its version, licence and the place where it is used.

> **Interactive version:** open [`docs/technologies/index.html`](technologies/index.html) in a browser to search, filter by licence, and click through the architecture. GitHub shows that file as code, so download it or open it from your copy of the project.

| | |
|---|---|
| Entries in this guide | **90**, in 9 groups |
| npm packages in `package.json` | **97**, of which **39 are not used** |
| AI models | **11** |
| Must not be in a product for customers | **3** ([why](#before-you-give-it-to-a-customer)) |
| To check first | **9** |

* [The whole picture](#the-whole-picture)
* [From upload to ERP: which technology does what](#from-upload-to-erp-which-technology-does-what)
* [Before you give it to a customer](#before-you-give-it-to-a-customer)
* [What leaves your computer](#what-leaves-your-computer)
* All technologies: [User interface](#user-interface) · [App server](#app-server) · [Database and storage](#database-and-storage) · [Reading service](#reading-service) · [OCR and AI engines](#ocr-and-ai-engines) · [AI models](#ai-models) · [Desktop app](#desktop-app) · [Build and test](#build-and-test)
* [Not used: can be removed](#not-used-can-be-removed)
* [Keep this guide current](#keep-this-guide-current)

## The whole picture

```mermaid
flowchart TB
    subgraph B["Browser"]
        UI["React 19 · Tailwind CSS · shadcn/ui<br/>tRPC client · Framer Motion · Recharts"]
    end
    subgraph A["Container: app"]
        API["Node.js 22 · Express · tRPC · Zod"]
        ORM["Drizzle ORM"]
    end
    subgraph V["Container: vlm"]
        PY["Python 3.11 · FastAPI<br/>pdfplumber · PDFium · Tesseract · ZXing-C++"]
        SU["Surya OCR · llama-cpp-python · Qwen2.5-3B"]
    end
    subgraph E["Optional containers"]
        Q["llama.cpp: Qwen3.5-4B, Qwen3-VL-8B"]
        M["MinerU"]
        P["PaddleOCR"]
        G["Gemma 3 · Qwen2.5-VL"]
    end
    DB[("OptimusDB<br/>or MySQL 8")]
    ERP["SoftOne ERP"]
    LOC[("Other locations")]
    UI -->|tRPC| API
    API --> ORM --> DB
    API -->|"HTTP, PDF"| PY
    PY --- SU
    PY --> Q & M & P & G
    API -->|axios| ERP
    DB <-->|peer to peer| LOC
```

The **desktop app** has the same app and reading service in one Electron program: SQLite in place of OptimusDB, and one llama.cpp server in place of the engine containers.

## From upload to ERP: which technology does what

| # | Step | Technology | Code |
|---|---|---|---|
| 1 | Upload | React, tRPC, Express | `client/src/pages/InvoiceUpload.tsx` → `server/routers.ts` |
| 2 | Store the PDF and the row | Drizzle ORM, OptimusDB | `server/storage.ts`, `server/invoiceDb.ts` |
| 3 | Divide a file with several invoices | pypdfium2, Tesseract, ZXing-C++ | `server/python/page_splitter.py` |
| 4 | Read a digital invoice without a model | pdfplumber | `layout_template.py`, `template_fields.py` |
| 5 | Read a scan | MinerU, Surya or PaddleOCR, then Qwen2.5-3B | `vlm_service.py`, `semantic_extractor.py` |
| 6 | Or read the picture directly | Qwen3.5-4B or Qwen3-VL on llama.cpp | `qwen35_engine.py`, `qwen3vl_engine.py` |
| 7 | Teach a layout | React, Framer Motion, pdfplumber | `client/src/components/studio/`, `layout_routes.py` |
| 8 | Find the ERP product | Own code, no library | `server/productMatching.ts`, `matchingDb.ts` |
| 9 | Search by meaning | bge-m3 on llama.cpp, sqlite-vec in OptimusDB | `embeddings.py`, `server/searchIndex.ts` |
| 10 | Product matching by meaning | bge-m3 and sqlite-vec, then fixed rules for sizes | `server/productMeaning.ts`, `shared/measures.ts` |
| 11 | Ledger, payments and tax | Plain arithmetic, no model | `shared/books.ts`, `server/booksDb.ts` |
| 12 | Due dates and supplier statements | pdfplumber and fixed rules | `payment_terms.py` |
| 13 | Carbon estimate | Factors of the US EPA v1.3, by words or bge-m3 | `shared/carbon.ts` |
| 14 | Send to the ERP | axios, SoftOne | `server/softoneClient.ts` |
| 15 | Share with other locations | OptimusDB | `server/sharedInvoices.ts`, `sharedKnowledge.ts` |

## Before you give it to a customer

OptimusInvoice itself has the MIT licence. These parts bring their own rules. This is a technical overview, not legal advice.

| Part | The rule | What to do |
|---|---|---|
| **Qwen2.5-3B and Qwen2.5-VL-3B** | The Qwen Research licence allows research and evaluation only, no commercial use. | In Docker, set SEMANTIC_MODEL to qwen2.5:7b (Apache-2.0) or phi3.5:mini (MIT), leave out the container qwen-vl, and test the results. On the desktop, use the add-on Qwen3.5-4B |
| **Surya OCR** | The code is GPL-3.0. The model files of this version are for non-commercial use, except for organisations with less than $5M revenue and less than $5M funding that do not compete with its maker. | Use Qwen3.5-4B or PaddleOCR for scans, or buy a licence from Datalab |
| **MinerU** | Apache-2.0 with extra terms: a separate licence above $20M revenue a month or 100M users, and a visible credit in online services. The models have licences of their own. | Read LICENSE.md of version 3.4.0, and add the credit |
| **MuPDF** | AGPL-3.0. The whole product would have to be open source, or you buy a licence from Artifex. Nothing uses it, but Docker installs it. | Remove mupdf and server/ocr.ts |
| **Gemma 3** | Google's own terms, with a list of forbidden uses that you must pass on to your customers. | Leave the container out, or include the terms |
| **Other text models** | Qwen2.5-7B, Mistral 7B and Phi-3.5 mini are free for commercial use. Llama 3.2 has Meta's own terms. | Choose one of the first three. None of them is tested with OptimusInvoice yet |
| **Two Vite plug-ins** | Neither package names a licence. One of them adds a script to the finished page. | Remove both from vite.config.ts and test the build |
| **Docker Desktop** | Docker's subscription terms apply to larger companies. The Docker Engine on Linux is free. | Check the terms for each customer, or use the desktop app |
| **Google Fonts** | Not a licence problem. Each visitor's network address goes to Google, and the fonts that are loaded are not the ones the style sheet asks for. | Put DM Sans and Plus Jakarta Sans into client/public |
| **MySQL and Poppler** | GPL-2.0, but they run as separate programs, so your own code is not affected. If you hand over the containers, you must also offer their source code. | Name them in your third-party list |

All other parts have licences that allow use in a commercial product (MIT, Apache-2.0, BSD, ISC and similar). You must keep their licence texts.

<details>
<summary><b>A combination without the open questions</b></summary>

| Task | Use | Leave out |
|---|---|---|
| Digital invoices | pdfplumber, templates | |
| Unclear layouts and scans | Qwen3.5-4B on llama.cpp | Qwen2.5-3B, Qwen2.5-VL, Gemma |
| OCR with tables | PaddleOCR | Surya, MinerU |
| OCR text to invoice fields (Docker) | `SEMANTIC_MODEL=qwen2.5:7b` or `phi3.5:mini` | Qwen2.5-3B |
| Dividing a file | PDFium, Tesseract, ZXing-C++ | MuPDF |

In Docker, Surya is part of the container `vlm`: leaving it out means changing `vlm-service/Dockerfile`. The text models in this table are not tested with OptimusInvoice yet.

The desktop app is already close to this: without the add-on "Text model for research" it contains none of the parts on the right.

</details>

## What leaves your computer

Invoices are read on your own computer. No AI service on the internet is called.

| Service | What is sent | When | Where in the code |
|---|---|---|---|
| [**SoftOne ERP**](https://www.softone.gr) | Approved invoice, ERP login | Only when you connect it and use it | server/softoneClient.ts |
| [**ΓΕΜΗ Open Data**](https://opendata.businessportal.gr) | The ΑΦΜ or ΓΕΜΗ number you search for | Only with BUSINESS_PORTAL_API_KEY | server/businessPortalClient.ts, Corporate Details page |
| [**Hugging Face**](https://huggingface.co) | A download request, no invoice data | When you download a model | server/desktop/addonCatalog.ts, Download-*.ps1 |
| [**Other locations (OptimusDB)**](https://github.com/georgeGeorgakakos) | Approved invoices, templates, knowledge | Only with SITE_ID and a connected node | server/sharedInvoices.ts, sharedKnowledge.ts |
| [**Google Fonts**](https://fonts.google.com) | The network address of the browser | Every time the page is opened, with internet | client/index.html |
| [**Manus login and storage**](https://manus.im) | Logins, PDFs and messages | Only when OAUTH_SERVER_URL or BUILT_IN_FORGE_API_URL is set | server/_core/, server/storage.ts |

**ΑΑΔΕ myDATA is not called.** The app reads ΜΑΡΚ, UID and QR codes from the page, and checks the UID by calculation.

---

# All technologies

Open a group to see its table. *(optional)* means that the app also runs without it.

## User interface

What the clerk sees in the browser. **14 entries.**

<details>
<summary><b>Show the table</b></summary>

| Name | Version | Licence | What it does here | Where | For customers |
|---|---|---|---|---|---|
| [**React**](https://react.dev) | 19.2.1 | MIT | Builds every screen | client/src/ | ✅ Yes |
| [**Tailwind CSS**](https://tailwindcss.com) | 4.1.14 | MIT | Colours, spacing and layout, written as class names | client/src/index.css and every component | ✅ Yes |
| [**shadcn/ui**](https://ui.shadcn.com) | copied code | MIT | Ready-made buttons, cards, tabs and dialogs. Copied into the project, so there is no package | client/src/components/ui/, components.json | ✅ Yes |
| [**Radix UI, in use**](https://www.radix-ui.com) | 1.1.10 · 1.1.15 … | MIT | Keyboard and screen reader behaviour under the shadcn/ui components | client/src/components/ui/ | ✅ Yes |
| [**TanStack Query**](https://tanstack.com/query) | 5.90.2 | MIT | Loads and refreshes data, for example the invoice list every 5 seconds while something is being read | client/src/main.tsx, all trpc hooks | ✅ Yes |
| [**tRPC client**](https://trpc.io) | 11.6.0 | MIT | Calls the server with checked types, without writing a REST client | client/src/lib/trpc.ts, main.tsx | ✅ Yes |
| [**wouter**](https://github.com/molefrog/wouter) | 3.7.1 | Unlicense | Page addresses such as /invoices/12. Changed by patches/wouter@3.7.1.patch, which only lists the routes for the Manus editor | client/src/App.tsx | ✅ Yes |
| [**Framer Motion**](https://motion.dev) | 12.23.22 | MIT | Drag and drop on the page in Template Studio | client/src/components/studio/Canvas.tsx, Studio.tsx | ✅ Yes |
| [**Recharts**](https://recharts.org) | 2.15.4 | MIT | Charts on the Dashboard and in Analytics | client/src/pages/Dashboard.tsx, client/src/components/analytics | ✅ Yes |
| [**Lucide**](https://lucide.dev) | 0.453.0 | ISC | All icons | about 40 components | ✅ Yes |
| [**Sonner and next-themes**](https://sonner.emilkowal.ski) | 2.0.7 · 0.4.6 | MIT | Short messages in the corner, such as “Remembered” | client/src/components/ui/sonner.tsx | ✅ Yes |
| [**cmdk**](https://cmdk.paco.me) | 1.1.1 | MIT | The search window (Ctrl+K) | client/src/components/CommandPalette.tsx | ✅ Yes |
| [**Class name helpers**](https://cva.style) | 0.7.1 · 2.1.1 … | Apache-2.0, MIT | Combine Tailwind classes, and small animations | client/src/lib/utils.ts, components/ui/ | ✅ Yes |
| [**Google Fonts**](https://fonts.google.com) | online | SIL OFL 1.1 | Loads Space Grotesk, Inter and JetBrains Mono. The style sheet asks for DM Sans and Plus Jakarta Sans instead, which are not loaded | client/index.html, client/src/index.css | ✅ Yes [ⓘ](#before-you-give-it-to-a-customer) |

</details>

## App server

Node.js: API, queue, matching, ERP. **11 entries.**

<details>
<summary><b>Show the table</b></summary>

| Name | Version | Licence | What it does here | Where | For customers |
|---|---|---|---|---|---|
| [**Node.js**](https://nodejs.org) | 22 | MIT | Runs the app server | Dockerfile.app (node:22-slim) | ✅ Yes |
| [**TypeScript**](https://www.typescriptlang.org) | 5.9.3 | Apache-2.0 | Language of the app and the user interface | client/, server/, shared/ | ✅ Yes |
| [**Express**](https://expressjs.com) | 4.21.2 | MIT | Web server for the pages, the PDFs and the API | server/_core/index.ts | ✅ Yes |
| [**tRPC server**](https://trpc.io) | 11.6.0 | MIT | All API calls, such as invoices.upload | server/routers.ts and the other *Router.ts files | ✅ Yes |
| [**Zod**](https://zod.dev) | 4.1.12 | MIT | Checks what comes in: API calls, templates from other locations | server/*Router.ts, sharedKnowledge.ts | ✅ Yes |
| [**superjson**](https://github.com/blitz-js/superjson) | 1.13.3 | MIT | Sends dates through the API as dates | server/_core/trpc.ts, client/src/main.tsx | ✅ Yes |
| [**axios**](https://axios-http.com) | 1.12.2 | MIT | Calls the ERP and the login server | server/softoneClient.ts, _core/sdk.ts | ✅ Yes |
| [**form-data**](https://github.com/form-data/form-data) | 4.0.4 | MIT | Sends the PDF to the reading service | server/python-integration.ts | ✅ Yes |
| [**jose and cookie**](https://github.com/panva/jose) | 6.1.0 · 1.0.2 | MIT | The signed login cookie | server/_core/sdk.ts | ✅ Yes |
| [**dotenv**](https://github.com/motdotla/dotenv) | 17.2.3 | BSD-2-Clause | Reads the settings in .env | server/_core/index.ts | ✅ Yes |
| [**Python in the app container**](https://www.python.org) *(optional)* | 3 (Debian) | PSF | Old scripts that the app can still start by itself | Dockerfile.app, server/python-integration.ts | ✅ Yes |

</details>

## Database and storage

Where invoices, rules and files are kept. **6 entries.**

<details>
<summary><b>Show the table</b></summary>

| Name | Version | Licence | What it does here | Where | For customers |
|---|---|---|---|---|---|
| [**OptimusDB**](https://github.com/georgeGeorgakakos) | latest | own project | Main database, and the exchange between locations: approved invoices, templates, knowledge | server/optimusdb/, sharedInvoices.ts, sharedKnowledge.ts, docker-compose.yml | ✅ Yes |
| [**sqlite-vec**](https://github.com/asg017/sqlite-vec) | 0.1.6, part of the OptimusDB image | MIT or Apache-2.0 | Compares vectors inside OptimusDB, for the search and the product matching by meaning | server/searchIndex.ts, server/productMeaning.ts, table oi_searchVectors | ✅ Yes |
| [**Drizzle ORM**](https://orm.drizzle.team) | 0.44.6 | Apache-2.0 | Tables and queries. The same code runs on OptimusDB, MySQL and SQLite | drizzle/schema.ts, server/*Db.ts | ✅ Yes |
| [**MySQL**](https://www.mysql.com) *(optional)* | 8.0 | GPL-2.0 | The other database, chosen with DB_BACKEND=mysql | docker-compose.yml, profile mysql | ✅ Yes [ⓘ](#before-you-give-it-to-a-customer) |
| [**mysql2**](https://github.com/sidorares/node-mysql2) *(optional)* | 3.15.1 | MIT | Connection to MySQL, and moving old data to OptimusDB | server/db.ts, scripts/migrate-mysql-to-optimusdb.ts | ✅ Yes |
| [**SQLite**](https://sqlite.org) | in Node.js 22 | Public domain | Database of the desktop app, one file on the PC | server/desktop/localSql.ts | ✅ Yes |

</details>

## Reading service

Python: PDF text, layout, OCR. **11 entries.**

<details>
<summary><b>Show the table</b></summary>

| Name | Version | Licence | What it does here | Where | For customers |
|---|---|---|---|---|---|
| [**Python**](https://www.python.org) | 3.11 | PSF | Language of the reading service and the engines | server/python/, vlm-service/ | ✅ Yes |
| [**FastAPI and Uvicorn**](https://fastapi.tiangolo.com) | 0.115.6 · 0.34.0 | MIT, BSD-3-Clause | Web service that takes a PDF and answers with the invoice | vlm_service.py, layout_routes.py, *_service.py | ✅ Yes |
| [**Pydantic**](https://docs.pydantic.dev) | 2 | MIT | Checks the requests | vlm_service.py, layout_routes.py | ✅ Yes |
| [**pdfplumber and pdfminer.six**](https://github.com/jsvine/pdfplumber) | 0.11 · 20251230 | MIT | Text of digital PDFs with the position of every word. The base of templates, Template Studio and reading without a model | layout_template.py, template_fields.py, geometric_columns.py, page_splitter.py | ✅ Yes |
| [**pypdfium2 (PDFium)**](https://github.com/pypdfium2-team/pypdfium2) | 4.30 | Apache-2.0 or BSD-3-Clause | Page pictures, cutting a PDF into invoices, removing wrong hidden text | page_splitter.py, desktop/python-shims/ | ✅ Yes |
| [**pdf2image**](https://github.com/Belval/pdf2image) | 1.17 | MIT | Turns pages into pictures for the vision models. It starts Poppler | qwen35_engine.py, qwen3vl_engine.py, vlm_service.py | ✅ Yes |
| [**Poppler**](https://poppler.freedesktop.org) | Debian package | GPL-2.0 | The program behind pdf2image. The desktop app uses PDFium instead | every engine container | ✅ Yes [ⓘ](#before-you-give-it-to-a-customer) |
| [**Tesseract with Greek**](https://github.com/tesseract-ocr/tesseract) | 5 | Apache-2.0 | Words and places of a scan, for Template Studio, the page layout and finding where an invoice starts. The desktop app has it as WebAssembly (tesseract.js-core 6.1.2) | page_splitter.py, vlm-service/Dockerfile | ✅ Yes |
| [**ZXing-C++**](https://github.com/zxing-cpp/zxing-cpp) | 2.2 or newer, 3.2.2 on the desktop | Apache-2.0 | QR codes of e-invoicing services | page_splitter.py | ✅ Yes |
| [**Pillow**](https://python-pillow.github.io) | 10, 11 on the desktop | MIT-CMU | Works with the page pictures | page_splitter.py, vlm_service.py | ✅ Yes |
| [**httpx**](https://www.python-httpx.org) | 0.28 | BSD-3-Clause | Calls the model servers, and stops them | vlm_service.py, qwen35_engine.py, qwen3vl_engine.py, llama_http.py | ✅ Yes |

</details>

## OCR and AI engines

One container for each family of models. **9 entries.**

<details>
<summary><b>Show the table</b></summary>

| Name | Version | Licence | What it does here | Where | For customers |
|---|---|---|---|---|---|
| [**llama.cpp server**](https://github.com/ggml-org/llama.cpp) | b9828 · b6907 | MIT | Runs Qwen3.5 and Qwen3-VL. Two builds, because Qwen3.5 needs a newer one | docker-compose.yml: qwen35, qwen3vl. Also the desktop app | ✅ Yes |
| [**llama-cpp-python**](https://github.com/abetlen/llama-cpp-python) | 0.3 | MIT | Runs the text model inside the reading service, and Gemma | semantic_extractor.py, gemma_vl_engine.py | ✅ Yes |
| [**Surya OCR**](https://github.com/datalab-to/surya) | 0.6.13 | GPL-3.0-or-later | OCR for scans in Greek and English | vlm_service.py (container vlm) | ⚠️ Check [ⓘ](#before-you-give-it-to-a-customer) |
| [**MinerU**](https://github.com/opendatalab/MinerU) | 3.4.0 | MinerU Open Source License | OCR with tables. First choice for scans when its container runs | mineru-service/ | ⚠️ Check [ⓘ](#before-you-give-it-to-a-customer) |
| [**PaddleOCR, PaddleX, PaddlePaddle**](https://github.com/PaddlePaddle/PaddleOCR) *(optional)* | 3.7.0 · 3.7.2 · 3.0.0 | Apache-2.0 | OCR with tables (PP-StructureV3) and a Greek model | paddle-ocr-service/ | ✅ Yes |
| [**PyTorch and torchvision**](https://pytorch.org) | 2.5.1 (CPU) | BSD-3-Clause | Runs Surya and Qwen2.5-VL. MinerU has its own, newer version | vlm-service, qwen-vl, mineru-service | ✅ Yes |
| [**Hugging Face Transformers**](https://github.com/huggingface/transformers) | 4.46.3, newer in qwen-vl | Apache-2.0 | Loads Surya and Qwen2.5-VL. The versions do not fit together, which is why each engine has its own container | vlm-service, qwen-vl, mineru-service | ✅ Yes |
| [**huggingface-hub**](https://github.com/huggingface/huggingface_hub) | 0.29.3 | Apache-2.0 | Downloads model files | semantic_extractor.py, gemma_vl_engine.py, dl_gguf.py | ✅ Yes |
| [**qwen-vl-utils and accelerate**](https://github.com/QwenLM/Qwen3-VL) *(optional)* | 0.0.8 · 0.26 or newer | Apache-2.0 | Prepare pictures and memory for Qwen2.5-VL | Dockerfile.qwen_vl, qwen_vl_engine.py | ✅ Yes |

</details>

## AI models

Files that are downloaded, not code. **11 entries.**

<details>
<summary><b>Show the table</b></summary>

| Name | Version | Licence | What it does here | Where | For customers |
|---|---|---|---|---|---|
| [**Qwen3.5-4B**](https://huggingface.co/Qwen/Qwen3.5-4B) | Q4_K_M GGUF | Apache-2.0 | Reads text and pictures. Suggests fields in Template Studio. The recommended model | container qwen35, desktop add-on | ✅ Yes |
| [**Qwen3-VL-8B-Instruct**](https://huggingface.co/Qwen/Qwen3-VL-8B-Instruct) *(optional)* | Q4_K_M GGUF | Apache-2.0 | Reads pictures of invoices. Larger and slower | container qwen3vl | ✅ Yes |
| [**Qwen2.5-3B-Instruct**](https://huggingface.co/Qwen/Qwen2.5-3B-Instruct) | Q4_K_M GGUF | Qwen Research | Turns OCR text into invoice fields. The standard text model of the Docker version | semantic_extractor.py (container vlm), desktop add-on | ❌ No [ⓘ](#before-you-give-it-to-a-customer) |
| [**bge-m3**](https://huggingface.co/BAAI/bge-m3) | Q4_K_M GGUF | MIT | Turns product descriptions into vectors, for the search and the product matching by meaning. More than 100 languages | embeddings.py (container vlm) | ✅ Yes |
| [**Other text models**](https://huggingface.co/Qwen/Qwen2.5-7B-Instruct-GGUF) *(optional)* | Q4_K_M GGUF | Apache-2.0, MIT, Llama 3.2 | Can replace Qwen2.5-3B: qwen2.5:7b and mistral:7b (Apache-2.0), phi3.5:mini (MIT), llama3.2:3b (terms of Meta) | setting SEMANTIC_MODEL, semantic_extractor.py | ⚠️ Check [ⓘ](#before-you-give-it-to-a-customer) |
| [**Qwen2.5-VL-3B-Instruct**](https://huggingface.co/Qwen/Qwen2.5-VL-3B-Instruct) *(optional)* | full | Qwen Research | Older model that reads pictures | container qwen-vl | ❌ No [ⓘ](#before-you-give-it-to-a-customer) |
| [**Gemma 3 4B**](https://huggingface.co/google/gemma-3-4b-it) *(optional)* | Q4_K_M GGUF | Gemma Terms of Use | Another model that reads pictures, first page only | container gemma-vl | ⚠️ Check [ⓘ](#before-you-give-it-to-a-customer) |
| [**Surya detection and recognition**](https://huggingface.co/vikp/surya_rec2) | det3 · rec2 | CC BY-NC-SA 4.0, with an exception | Find and read text on scans | container vlm | ⚠️ Check [ⓘ](#before-you-give-it-to-a-customer) |
| [**MinerU pipeline models**](https://github.com/opendatalab/MinerU) | with MinerU 3.4.0 | each model has its own | Layout, tables and text for MinerU | mineru-service/Dockerfile | ⚠️ Check [ⓘ](#before-you-give-it-to-a-customer) |
| [**PaddleOCR models**](https://huggingface.co/PaddlePaddle) *(optional)* | PP-OCRv5, PP-DocLayout-S | Apache-2.0 | Layout and Greek text (el_PP-OCRv5_mobile_rec) | container paddle-ocr | ✅ Yes |
| [**TinyLlama 1.1B Chat**](https://huggingface.co/TinyLlama/TinyLlama-1.1B-Chat-v1.0) | Q4_K_M GGUF | Apache-2.0 | Belongs to OptimusDB. OptimusInvoice does not use it | container optimusdb | ✅ Yes |

</details>

## Desktop app

Windows and Linux without Docker. **4 entries.**

<details>
<summary><b>Show the table</b></summary>

| Name | Version | Licence | What it does here | Where | For customers |
|---|---|---|---|---|---|
| [**Electron**](https://www.electronjs.org) | 39.2.7 | MIT | The window and the start of all parts | desktop/main.cjs, preload.cjs | ✅ Yes |
| [**electron-builder and resedit**](https://www.electron.build) | 26.4.0 · 1.7.2 | MIT | Make the Windows and Linux installers | desktop/electron-builder.yml, win-tools.cjs, installer/ | ✅ Yes |
| [**python-build-standalone**](https://github.com/astral-sh/python-build-standalone) | CPython 3.11.14 | PSF and others | Python inside the installer, so that nothing has to be installed first | desktop/build.mjs | ✅ Yes |
| [**colorama**](https://github.com/tartley/colorama) | 0.4.6 | BSD-3-Clause | Needed by Uvicorn on Windows | desktop/requirements.txt | ✅ Yes |

</details>

## Build and test

Not part of the running product. **11 entries.**

<details>
<summary><b>Show the table</b></summary>

| Name | Version | Licence | What it does here | Where | For customers |
|---|---|---|---|---|---|
| [**Vite**](https://vite.dev) | 7.1.9 · 5.0.4 | MIT | Packs the user interface, and serves it during development | vite.config.ts | ✅ Yes |
| [**esbuild and tsx**](https://esbuild.github.io) | 0.25.10 · 4.20.6 | MIT | Pack the server, and run it during development | package.json scripts, desktop/build.mjs | ✅ Yes |
| [**pnpm**](https://pnpm.io) | 10.18.0 | MIT | Installs the packages | pnpm-lock.yaml, Dockerfile.app | ✅ Yes |
| [**Vitest**](https://vitest.dev) | 2.1.9 | MIT | Tests of the server | server/*.test.ts | ✅ Yes |
| [**pytest, ReportLab, pypdf**](https://pytest.org) | test only | MIT, BSD | Tests of the reading service, with invoices that they draw themselves | server/python/test_*.py | ✅ Yes |
| [**Drizzle Kit**](https://orm.drizzle.team/kit-docs/overview) | 0.31.5 | MIT | Creates the tables in MySQL | drizzle.config.ts, Dockerfile.app | ✅ Yes |
| [**Docker and Compose**](https://www.docker.com) | – | Apache-2.0 (engine) | Runs the containers. Docker Desktop has its own terms for larger companies | docker-compose*.yml, */Dockerfile | ⚠️ Check [ⓘ](#before-you-give-it-to-a-customer) |
| [**GitHub Actions**](https://github.com/features/actions) *(optional)* | – | terms of GitHub | Builds the installers on Windows and Linux | .github/workflows/desktop.yml | ✅ Yes |
| [**Small tools**](https://prettier.io) | 10.1.0 · 3.6.2 … | MIT | Settings on every system, code format, types | package.json, server/_core/vite.ts | ✅ Yes |
| [**vite-plugin-manus-runtime**](https://www.npmjs.com/package/vite-plugin-manus-runtime) | 0.0.57 | none given | Editor help for the Manus platform. It also puts a script of about 360 KB into the finished page | vite.config.ts | ⚠️ Check [ⓘ](#before-you-give-it-to-a-customer) |
| [**vite-plugin-jsx-loc**](https://www.npmjs.com/package/@builder.io/vite-plugin-jsx-loc) | 0.1.1 | none given | Marks each element with its place in the code, for visual editors | vite.config.ts | ⚠️ Check [ⓘ](#before-you-give-it-to-a-customer) |

</details>

## Not used: can be removed

39 of 97 npm packages are installed but no running code needs them. The build leaves unused interface packages out of the page, but Docker still installs those under `dependencies`.

<details>
<summary><b>Show the table</b></summary>

| Name | Version | Licence | What it does here | Where |
|---|---|---|---|---|
| [**Marker, lm-format-enforcer**](https://github.com/datalab-to/marker) | not installed | check when you install them | The code can use them if they are there. No Dockerfile installs them | vlm_service.py, vlm_constrained.py |
| [**chandra-ocr and tiktoken**](https://github.com/datalab-to/chandra) | in requirements.txt | Apache-2.0, MIT | Listed, but no code imports them | vlm-service/requirements.txt |
| [**MuPDF, tesseract.js, PDF.js**](https://mupdf.com) | 1.27.0 · 5.1.1 … | AGPL-3.0-or-later, Apache-2.0 | Only for server/ocr.ts, which nothing calls | server/ocr.ts |
| [**Radix UI, not in use**](https://www.radix-ui.com) | 1.2.12 · 1.1.15 … | MIT | Under shadcn/ui components that no page shows | client/src/components/ui/ |
| [**Other interface packages, not in use**](https://ui.shadcn.com) | 5.2.2 · 7.64.0 … | MIT, Apache-2.0 | Came with shadcn/ui or the demo page ComponentShowcase | client/src/components/ui/, pages/ComponentShowcase.tsx |
| [**AWS SDK for S3**](https://github.com/aws/aws-sdk-js-v3) | 3.907.0 | Apache-2.0 | Nothing imports it. PDFs are kept on the app's disk | package.json |
| [**Other build packages, not in use**](https://www.npmjs.com) | 2.0.6 · 10.4.21 … | MIT | “add” was installed by mistake. concurrently and wait-on belong to the old Electron scripts | package.json |

<br/>

The packages, one by one:

* **MuPDF, tesseract.js, PDF.js:** `mupdf`, `tesseract.js`, `pdfjs-dist`
* **Radix UI, not in use:** `@radix-ui/react-accordion`, `@radix-ui/react-alert-dialog`, `@radix-ui/react-aspect-ratio`, `@radix-ui/react-checkbox`, `@radix-ui/react-collapsible`, `@radix-ui/react-context-menu`, `@radix-ui/react-hover-card`, `@radix-ui/react-menubar`, `@radix-ui/react-navigation-menu`, `@radix-ui/react-popover`, `@radix-ui/react-progress`, `@radix-ui/react-radio-group`, `@radix-ui/react-scroll-area`, `@radix-ui/react-select`, `@radix-ui/react-slider`, `@radix-ui/react-toggle`, `@radix-ui/react-toggle-group`
* **Other interface packages, not in use:** `@hookform/resolvers`, `react-hook-form`, `date-fns`, `embla-carousel-react`, `input-otp`, `react-day-picker`, `react-resizable-panels`, `streamdown`, `vaul`, `tailwindcss-animate`
* **AWS SDK for S3:** `@aws-sdk/client-s3`, `@aws-sdk/s3-request-presigner`
* **Other build packages, not in use:** `add`, `autoprefixer`, `postcss`, `@tailwindcss/typography`, `@types/google.maps`, `concurrently`, `wait-on`

</details>

Remove them step by step, together with the files that import them, and run `pnpm check`, `pnpm build` and the tests after each step.

## Keep this guide current

This guide and the interactive page are written from one file, [`docs/technologies/data.mjs`](technologies/data.mjs). Versions and licences of npm packages come from `node_modules`.

```bash
node docs/technologies/make.mjs           # write both files again
node docs/technologies/make.mjs --check   # fails when a package is not described, or a file is old
```

After `pnpm add something`, the check names the package that has to be described. Python packages, models and containers are not checked by themselves: add them by hand.

**How it was checked (25 December 2026):** npm packages by following the imports from `client/src/main.tsx` and `server/_core/index.ts`. Python licences on PyPI. Model licences on Hugging Face and the pages of their makers.
