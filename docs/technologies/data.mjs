/**
 * Every framework, library, model and service of OptimusInvoice, described once.
 * `node docs/technologies/make.mjs` writes docs/TECHNOLOGIES.md and docs/technologies/index.html from it.
 *
 * npm:      package names. Version and licence are read from node_modules.
 * status:   used | optional | build (making and testing) | unused
 * business: yes | check | no: may a product for customers contain it?
 */
export const LAYERS = [
    ["ui", "User interface", "What the clerk sees in the browser"],
    ["app", "App server", "Node.js: API, queue, matching, ERP"],
    ["data", "Database and storage", "Where invoices, rules and files are kept"],
    ["read", "Reading service", "Python: PDF text, layout, OCR"],
    ["engine", "OCR and AI engines", "One container for each family of models"],
    ["model", "AI models", "Files that are downloaded, not code"],
    ["desktop", "Desktop app", "Windows and Linux without Docker"],
    ["service", "Outside services", "Other companies' systems on the network"],
    ["build", "Build and test", "Not part of the running product"],
];

const radix = n => `@radix-ui/react-${n}`;
export const ITEMS = [
    // ── User interface ───────────────────────────────────────────────────────
    { layer: "ui", name: "React", npm: ["react", "react-dom"], url: "https://react.dev", what: "Builds every screen", where: "client/src/" },
    { layer: "ui", name: "Tailwind CSS", npm: ["tailwindcss", "@tailwindcss/vite"], url: "https://tailwindcss.com", what: "Colours, spacing and layout, written as class names", where: "client/src/index.css and every component" },
    { layer: "ui", name: "shadcn/ui", version: "copied code", license: "MIT", url: "https://ui.shadcn.com", what: "Ready-made buttons, cards, tabs and dialogs. Copied into the project, so there is no package", where: "client/src/components/ui/, components.json" },
    { layer: "ui", name: "Radix UI, in use", npm: ["avatar", "dialog", "dropdown-menu", "label", "separator", "slot", "switch", "tabs", "tooltip"].map(radix), url: "https://www.radix-ui.com", what: "Keyboard and screen reader behaviour under the shadcn/ui components", where: "client/src/components/ui/" },
    { layer: "ui", name: "TanStack Query", npm: ["@tanstack/react-query"], url: "https://tanstack.com/query", what: "Loads and refreshes data, for example the invoice list every 5 seconds while something is being read", where: "client/src/main.tsx, all trpc hooks" },
    { layer: "ui", name: "tRPC client", npm: ["@trpc/client", "@trpc/react-query"], url: "https://trpc.io", what: "Calls the server with checked types, without writing a REST client", where: "client/src/lib/trpc.ts, main.tsx" },
    { layer: "ui", name: "wouter", npm: ["wouter"], url: "https://github.com/molefrog/wouter", what: "Page addresses such as /invoices/12. Changed by patches/wouter@3.7.1.patch, which only lists the routes for the Manus editor", where: "client/src/App.tsx" },
    { layer: "ui", name: "Framer Motion", npm: ["framer-motion"], url: "https://motion.dev", what: "Drag and drop on the page in Template Studio", where: "client/src/components/studio/Canvas.tsx, Studio.tsx" },
    { layer: "ui", name: "Recharts", npm: ["recharts"], url: "https://recharts.org", what: "Charts on the Dashboard and in Analytics", where: "client/src/pages/Dashboard.tsx, client/src/components/analytics" },
    { layer: "ui", name: "Lucide", npm: ["lucide-react"], url: "https://lucide.dev", what: "All icons", where: "about 40 components" },
    { layer: "ui", name: "Sonner and next-themes", npm: ["sonner", "next-themes"], url: "https://sonner.emilkowal.ski", what: "Short messages in the corner, such as “Remembered”", where: "client/src/components/ui/sonner.tsx" },
    { layer: "ui", name: "cmdk", npm: ["cmdk"], url: "https://cmdk.paco.me", what: "The search window (Ctrl+K)", where: "client/src/components/CommandPalette.tsx" },
    { layer: "ui", name: "Class name helpers", npm: ["class-variance-authority", "clsx", "tailwind-merge", "tw-animate-css"], url: "https://cva.style", what: "Combine Tailwind classes, and small animations", where: "client/src/lib/utils.ts, components/ui/" },
    { layer: "ui", name: "Google Fonts", version: "online", license: "SIL OFL 1.1", url: "https://fonts.google.com", what: "Loads Space Grotesk, Inter and JetBrains Mono. The style sheet asks for DM Sans and Plus Jakarta Sans instead, which are not loaded", where: "client/index.html, client/src/index.css", note: "fonts" },

    // ── App server ───────────────────────────────────────────────────────────
    { layer: "app", name: "Node.js", version: "22", license: "MIT", url: "https://nodejs.org", what: "Runs the app server", where: "Dockerfile.app (node:22-slim)" },
    { layer: "app", name: "TypeScript", npm: ["typescript"], url: "https://www.typescriptlang.org", what: "Language of the app and the user interface", where: "client/, server/, shared/", status: "build" },
    { layer: "app", name: "Express", npm: ["express"], url: "https://expressjs.com", what: "Web server for the pages, the PDFs and the API", where: "server/_core/index.ts" },
    { layer: "app", name: "tRPC server", npm: ["@trpc/server"], url: "https://trpc.io", what: "All API calls, such as invoices.upload", where: "server/routers.ts and the other *Router.ts files" },
    { layer: "app", name: "Zod", npm: ["zod"], url: "https://zod.dev", what: "Checks what comes in: API calls, templates from other locations", where: "server/*Router.ts, sharedKnowledge.ts" },
    { layer: "app", name: "superjson", npm: ["superjson"], url: "https://github.com/blitz-js/superjson", what: "Sends dates through the API as dates", where: "server/_core/trpc.ts, client/src/main.tsx" },
    { layer: "app", name: "axios", npm: ["axios"], url: "https://axios-http.com", what: "Calls the ERP and the login server", where: "server/softoneClient.ts, _core/sdk.ts" },
    { layer: "app", name: "form-data", npm: ["form-data"], url: "https://github.com/form-data/form-data", what: "Sends the PDF to the reading service", where: "server/python-integration.ts" },
    { layer: "app", name: "jose and cookie", npm: ["jose", "cookie"], url: "https://github.com/panva/jose", what: "The signed login cookie", where: "server/_core/sdk.ts" },
    { layer: "app", name: "dotenv", npm: ["dotenv"], url: "https://github.com/motdotla/dotenv", what: "Reads the settings in .env", where: "server/_core/index.ts" },
    { layer: "app", name: "Python in the app container", version: "3 (Debian)", license: "PSF", url: "https://www.python.org", what: "Old scripts that the app can still start by itself", where: "Dockerfile.app, server/python-integration.ts", status: "optional" },

    // ── Database and storage ─────────────────────────────────────────────────
    { layer: "data", name: "OptimusDB", version: "latest", license: "own project", url: "https://github.com/georgeGeorgakakos", what: "Main database, and the exchange between locations: approved invoices, templates, knowledge", where: "server/optimusdb/, sharedInvoices.ts, sharedKnowledge.ts, docker-compose.yml" },
    { layer: "data", name: "sqlite-vec", version: "0.1.6, part of the OptimusDB image", license: "MIT or Apache-2.0", url: "https://github.com/asg017/sqlite-vec", what: "Compares vectors inside OptimusDB, for the search and the product matching by meaning", where: "server/searchIndex.ts, server/productMeaning.ts, table oi_searchVectors" },
    { layer: "data", name: "Drizzle ORM", npm: ["drizzle-orm"], url: "https://orm.drizzle.team", what: "Tables and queries. The same code runs on OptimusDB, MySQL and SQLite", where: "drizzle/schema.ts, server/*Db.ts" },
    { layer: "data", name: "MySQL", version: "8.0", license: "GPL-2.0", url: "https://www.mysql.com", what: "The other database, chosen with DB_BACKEND=mysql", where: "docker-compose.yml, profile mysql", status: "optional", note: "separate" },
    { layer: "data", name: "mysql2", npm: ["mysql2"], url: "https://github.com/sidorares/node-mysql2", what: "Connection to MySQL, and moving old data to OptimusDB", where: "server/db.ts, scripts/migrate-mysql-to-optimusdb.ts", status: "optional" },
    { layer: "data", name: "SQLite", version: "in Node.js 22", license: "Public domain", url: "https://sqlite.org", what: "Database of the desktop app, one file on the PC", where: "server/desktop/localSql.ts" },

    // ── Reading service ──────────────────────────────────────────────────────
    { layer: "read", name: "Python", version: "3.11", license: "PSF", url: "https://www.python.org", what: "Language of the reading service and the engines", where: "server/python/, vlm-service/" },
    { layer: "read", name: "FastAPI and Uvicorn", version: "0.115.6 · 0.34.0", license: "MIT, BSD-3-Clause", url: "https://fastapi.tiangolo.com", what: "Web service that takes a PDF and answers with the invoice", where: "vlm_service.py, layout_routes.py, *_service.py" },
    { layer: "read", name: "Pydantic", version: "2", license: "MIT", url: "https://docs.pydantic.dev", what: "Checks the requests", where: "vlm_service.py, layout_routes.py" },
    { layer: "read", name: "pdfplumber and pdfminer.six", version: "0.11 · 20251230", license: "MIT", url: "https://github.com/jsvine/pdfplumber", what: "Text of digital PDFs with the position of every word. The base of templates, Template Studio and reading without a model", where: "layout_template.py, template_fields.py, geometric_columns.py, page_splitter.py" },
    { layer: "read", name: "pypdfium2 (PDFium)", version: "4.30", license: "Apache-2.0 or BSD-3-Clause", url: "https://github.com/pypdfium2-team/pypdfium2", what: "Page pictures, cutting a PDF into invoices, removing wrong hidden text", where: "page_splitter.py, desktop/python-shims/" },
    { layer: "read", name: "pdf2image", version: "1.17", license: "MIT", url: "https://github.com/Belval/pdf2image", what: "Turns pages into pictures for the vision models. It starts Poppler", where: "qwen35_engine.py, qwen3vl_engine.py, vlm_service.py" },
    { layer: "read", name: "Poppler", version: "Debian package", license: "GPL-2.0", url: "https://poppler.freedesktop.org", what: "The program behind pdf2image. The desktop app uses PDFium instead", where: "every engine container", note: "separate" },
    { layer: "read", name: "Tesseract with Greek", version: "5", license: "Apache-2.0", url: "https://github.com/tesseract-ocr/tesseract", what: "Words and places of a scan, for Template Studio, the page layout and finding where an invoice starts. The desktop app has it as WebAssembly (tesseract.js-core 6.1.2)", where: "page_splitter.py, vlm-service/Dockerfile" },
    { layer: "read", name: "ZXing-C++", version: "2.2 or newer, 3.2.2 on the desktop", license: "Apache-2.0", url: "https://github.com/zxing-cpp/zxing-cpp", what: "QR codes of e-invoicing services", where: "page_splitter.py" },
    { layer: "read", name: "Pillow", version: "10, 11 on the desktop", license: "MIT-CMU", url: "https://python-pillow.github.io", what: "Works with the page pictures", where: "page_splitter.py, vlm_service.py" },
    { layer: "read", name: "httpx", version: "0.28", license: "BSD-3-Clause", url: "https://www.python-httpx.org", what: "Calls the model servers, and stops them", where: "vlm_service.py, qwen35_engine.py, qwen3vl_engine.py, llama_http.py" },

    // ── Engines ──────────────────────────────────────────────────────────────
    { layer: "engine", name: "llama.cpp server", version: "b9828 · b6907", license: "MIT", url: "https://github.com/ggml-org/llama.cpp", what: "Runs Qwen3.5 and Qwen3-VL. Two builds, because Qwen3.5 needs a newer one", where: "docker-compose.yml: qwen35, qwen3vl. Also the desktop app" },
    { layer: "engine", name: "llama-cpp-python", version: "0.3", license: "MIT", url: "https://github.com/abetlen/llama-cpp-python", what: "Runs the text model inside the reading service, and Gemma", where: "semantic_extractor.py, gemma_vl_engine.py" },
    { layer: "engine", name: "Surya OCR", version: "0.6.13", license: "GPL-3.0-or-later", url: "https://github.com/datalab-to/surya", what: "OCR for scans in Greek and English", where: "vlm_service.py (container vlm)", business: "check", note: "surya" },
    { layer: "engine", name: "MinerU", version: "3.4.0", license: "MinerU Open Source License", url: "https://github.com/opendatalab/MinerU", what: "OCR with tables. First choice for scans when its container runs", where: "mineru-service/", business: "check", note: "mineru" },
    { layer: "engine", name: "PaddleOCR, PaddleX, PaddlePaddle", version: "3.7.0 · 3.7.2 · 3.0.0", license: "Apache-2.0", url: "https://github.com/PaddlePaddle/PaddleOCR", what: "OCR with tables (PP-StructureV3) and a Greek model", where: "paddle-ocr-service/", status: "optional" },
    { layer: "engine", name: "PyTorch and torchvision", version: "2.5.1 (CPU)", license: "BSD-3-Clause", url: "https://pytorch.org", what: "Runs Surya and Qwen2.5-VL. MinerU has its own, newer version", where: "vlm-service, qwen-vl, mineru-service" },
    { layer: "engine", name: "Hugging Face Transformers", version: "4.46.3, newer in qwen-vl", license: "Apache-2.0", url: "https://github.com/huggingface/transformers", what: "Loads Surya and Qwen2.5-VL. The versions do not fit together, which is why each engine has its own container", where: "vlm-service, qwen-vl, mineru-service" },
    { layer: "engine", name: "huggingface-hub", version: "0.29.3", license: "Apache-2.0", url: "https://github.com/huggingface/huggingface_hub", what: "Downloads model files", where: "semantic_extractor.py, gemma_vl_engine.py, dl_gguf.py" },
    { layer: "engine", name: "qwen-vl-utils and accelerate", version: "0.0.8 · 0.26 or newer", license: "Apache-2.0", url: "https://github.com/QwenLM/Qwen3-VL", what: "Prepare pictures and memory for Qwen2.5-VL", where: "Dockerfile.qwen_vl, qwen_vl_engine.py", status: "optional" },
    { layer: "engine", name: "Marker, lm-format-enforcer", version: "not installed", license: "check when you install them", url: "https://github.com/datalab-to/marker", what: "The code can use them if they are there. No Dockerfile installs them", where: "vlm_service.py, vlm_constrained.py", status: "unused" },
    { layer: "engine", name: "chandra-ocr and tiktoken", version: "in requirements.txt", license: "Apache-2.0, MIT", url: "https://github.com/datalab-to/chandra", what: "Listed, but no code imports them", where: "vlm-service/requirements.txt", status: "unused" },

    // ── Models ───────────────────────────────────────────────────────────────
    { layer: "model", name: "Qwen3.5-4B", version: "Q4_K_M GGUF", license: "Apache-2.0", url: "https://huggingface.co/Qwen/Qwen3.5-4B", what: "Reads text and pictures. Suggests fields in Template Studio. The recommended model", where: "container qwen35, desktop add-on" },
    { layer: "model", name: "Qwen3-VL-8B-Instruct", version: "Q4_K_M GGUF", license: "Apache-2.0", url: "https://huggingface.co/Qwen/Qwen3-VL-8B-Instruct", what: "Reads pictures of invoices. Larger and slower", where: "container qwen3vl", status: "optional" },
    { layer: "model", name: "Qwen2.5-3B-Instruct", version: "Q4_K_M GGUF", license: "Qwen Research", url: "https://huggingface.co/Qwen/Qwen2.5-3B-Instruct", what: "Turns OCR text into invoice fields. The standard text model of the Docker version", where: "semantic_extractor.py (container vlm), desktop add-on", business: "no", note: "qwen25" },
    { layer: "model", name: "bge-m3", version: "Q4_K_M GGUF", license: "MIT", url: "https://huggingface.co/BAAI/bge-m3", what: "Turns product descriptions into vectors, for the search and the product matching by meaning. More than 100 languages", where: "embeddings.py (container vlm)" },
    { layer: "model", name: "Other text models", version: "Q4_K_M GGUF", license: "Apache-2.0, MIT, Llama 3.2", url: "https://huggingface.co/Qwen/Qwen2.5-7B-Instruct-GGUF", what: "Can replace Qwen2.5-3B: qwen2.5:7b and mistral:7b (Apache-2.0), phi3.5:mini (MIT), llama3.2:3b (terms of Meta)", where: "setting SEMANTIC_MODEL, semantic_extractor.py", status: "optional", business: "check", note: "text" },
    { layer: "model", name: "Qwen2.5-VL-3B-Instruct", version: "full", license: "Qwen Research", url: "https://huggingface.co/Qwen/Qwen2.5-VL-3B-Instruct", what: "Older model that reads pictures", where: "container qwen-vl", status: "optional", business: "no", note: "qwen25" },
    { layer: "model", name: "Gemma 3 4B", version: "Q4_K_M GGUF", license: "Gemma Terms of Use", url: "https://huggingface.co/google/gemma-3-4b-it", what: "Another model that reads pictures, first page only", where: "container gemma-vl", status: "optional", business: "check", note: "gemma" },
    { layer: "model", name: "Surya detection and recognition", version: "det3 · rec2", license: "CC BY-NC-SA 4.0, with an exception", url: "https://huggingface.co/vikp/surya_rec2", what: "Find and read text on scans", where: "container vlm", business: "check", note: "surya" },
    { layer: "model", name: "MinerU pipeline models", version: "with MinerU 3.4.0", license: "each model has its own", url: "https://github.com/opendatalab/MinerU", what: "Layout, tables and text for MinerU", where: "mineru-service/Dockerfile", business: "check", note: "mineru" },
    { layer: "model", name: "PaddleOCR models", version: "PP-OCRv5, PP-DocLayout-S", license: "Apache-2.0", url: "https://huggingface.co/PaddlePaddle", what: "Layout and Greek text (el_PP-OCRv5_mobile_rec)", where: "container paddle-ocr", status: "optional" },
    { layer: "model", name: "TinyLlama 1.1B Chat", version: "Q4_K_M GGUF", license: "Apache-2.0", url: "https://huggingface.co/TinyLlama/TinyLlama-1.1B-Chat-v1.0", what: "Belongs to OptimusDB. OptimusInvoice does not use it", where: "container optimusdb" },

    // ── Desktop ──────────────────────────────────────────────────────────────
    { layer: "desktop", name: "Electron", version: "39.2.7", npm: ["electron"], license: "MIT", url: "https://www.electronjs.org", what: "The window and the start of all parts", where: "desktop/main.cjs, preload.cjs" },
    { layer: "desktop", name: "electron-builder and resedit", version: "26.4.0 · 1.7.2", npm: ["electron-builder"], license: "MIT", url: "https://www.electron.build", what: "Make the Windows and Linux installers", where: "desktop/electron-builder.yml, win-tools.cjs, installer/", status: "build" },
    { layer: "desktop", name: "python-build-standalone", version: "CPython 3.11.14", license: "PSF and others", url: "https://github.com/astral-sh/python-build-standalone", what: "Python inside the installer, so that nothing has to be installed first", where: "desktop/build.mjs" },
    { layer: "desktop", name: "colorama", version: "0.4.6", license: "BSD-3-Clause", url: "https://github.com/tartley/colorama", what: "Needed by Uvicorn on Windows", where: "desktop/requirements.txt" },

    // ── Services ─────────────────────────────────────────────────────────────
    { layer: "service", name: "SoftOne ERP", version: "API", license: "customer's contract", url: "https://www.softone.gr", what: "Products, suppliers and entering the invoice", where: "server/softoneClient.ts", status: "optional", leaves: "Approved invoice, ERP login", when: "Only when you connect it and use it" },
    { layer: "service", name: "ΓΕΜΗ Open Data", version: "API", license: "terms of the registry", url: "https://opendata.businessportal.gr", what: "Fills in a company from its ΑΦΜ", where: "server/businessPortalClient.ts, Corporate Details page", status: "optional", leaves: "The ΑΦΜ or ΓΕΜΗ number you search for", when: "Only with BUSINESS_PORTAL_API_KEY" },
    { layer: "service", name: "Hugging Face", version: "download", license: "each model has its own", url: "https://huggingface.co", what: "Model files", where: "server/desktop/addonCatalog.ts, Download-*.ps1", leaves: "A download request, no invoice data", when: "When you download a model" },
    { layer: "service", name: "Other locations (OptimusDB)", version: "peer to peer", license: "own project", url: "https://github.com/georgeGeorgakakos", what: "Sharing between your own locations", where: "server/sharedInvoices.ts, sharedKnowledge.ts", status: "optional", leaves: "Approved invoices, templates, knowledge", when: "Only with SITE_ID and a connected node" },
    { layer: "service", name: "Google Fonts", version: "online", license: "SIL OFL 1.1", url: "https://fonts.google.com", what: "Fonts of the web page", where: "client/index.html", leaves: "The network address of the browser", when: "Every time the page is opened, with internet", note: "fonts" },
    { layer: "service", name: "Manus login and storage", version: "API", license: "terms of Manus", url: "https://manus.im", what: "Left from the platform where the project began: login (OAuth), file storage and messages to the owner", where: "server/_core/, server/storage.ts", status: "optional", leaves: "Logins, PDFs and messages", when: "Only when OAUTH_SERVER_URL or BUILT_IN_FORGE_API_URL is set" },

    // ── Build and test ───────────────────────────────────────────────────────
    { layer: "build", name: "Vite", npm: ["vite", "@vitejs/plugin-react"], url: "https://vite.dev", what: "Packs the user interface, and serves it during development", where: "vite.config.ts" },
    { layer: "build", name: "esbuild and tsx", npm: ["esbuild", "tsx"], url: "https://esbuild.github.io", what: "Pack the server, and run it during development", where: "package.json scripts, desktop/build.mjs" },
    { layer: "build", name: "pnpm", npm: ["pnpm"], url: "https://pnpm.io", what: "Installs the packages", where: "pnpm-lock.yaml, Dockerfile.app" },
    { layer: "build", name: "Vitest", npm: ["vitest"], url: "https://vitest.dev", what: "Tests of the server", where: "server/*.test.ts" },
    { layer: "build", name: "pytest, ReportLab, pypdf", version: "test only", license: "MIT, BSD", url: "https://pytest.org", what: "Tests of the reading service, with invoices that they draw themselves", where: "server/python/test_*.py" },
    { layer: "build", name: "Drizzle Kit", npm: ["drizzle-kit"], url: "https://orm.drizzle.team/kit-docs/overview", what: "Creates the tables in MySQL", where: "drizzle.config.ts, Dockerfile.app" },
    { layer: "build", name: "Docker and Compose", version: "–", license: "Apache-2.0 (engine)", url: "https://www.docker.com", what: "Runs the containers. Docker Desktop has its own terms for larger companies", where: "docker-compose*.yml, */Dockerfile", business: "check", note: "docker" },
    { layer: "build", name: "GitHub Actions", version: "–", license: "terms of GitHub", url: "https://github.com/features/actions", what: "Builds the installers on Windows and Linux", where: ".github/workflows/desktop.yml", status: "optional" },
    { layer: "build", name: "Small tools", npm: ["cross-env", "prettier", "nanoid", "@types/express", "@types/node", "@types/react", "@types/react-dom", "@types/form-data"], url: "https://prettier.io", what: "Settings on every system, code format, types", where: "package.json, server/_core/vite.ts" },
    { layer: "build", name: "vite-plugin-manus-runtime", npm: ["vite-plugin-manus-runtime"], license: "none given", url: "https://www.npmjs.com/package/vite-plugin-manus-runtime", what: "Editor help for the Manus platform. It also puts a script of about 360 KB into the finished page", where: "vite.config.ts", business: "check", note: "manus" },
    { layer: "build", name: "vite-plugin-jsx-loc", npm: ["@builder.io/vite-plugin-jsx-loc"], license: "none given", url: "https://www.npmjs.com/package/@builder.io/vite-plugin-jsx-loc", what: "Marks each element with its place in the code, for visual editors", where: "vite.config.ts", business: "check", note: "manus" },

    // ── Not used ─────────────────────────────────────────────────────────────
    { layer: "build", name: "MuPDF, tesseract.js, PDF.js", npm: ["mupdf", "tesseract.js", "pdfjs-dist"], url: "https://mupdf.com", what: "Only for server/ocr.ts, which nothing calls", where: "server/ocr.ts", status: "unused", business: "no", note: "mupdf" },
    { layer: "ui", name: "Radix UI, not in use", npm: ["accordion", "alert-dialog", "aspect-ratio", "checkbox", "collapsible", "context-menu", "hover-card", "menubar", "navigation-menu", "popover", "progress", "radio-group", "scroll-area", "select", "slider", "toggle", "toggle-group"].map(radix), url: "https://www.radix-ui.com", what: "Under shadcn/ui components that no page shows", where: "client/src/components/ui/", status: "unused" },
    { layer: "ui", name: "Other interface packages, not in use", npm: ["@hookform/resolvers", "react-hook-form", "date-fns", "embla-carousel-react", "input-otp", "react-day-picker", "react-resizable-panels", "streamdown", "vaul", "tailwindcss-animate"], url: "https://ui.shadcn.com", what: "Came with shadcn/ui or the demo page ComponentShowcase", where: "client/src/components/ui/, pages/ComponentShowcase.tsx", status: "unused" },
    { layer: "data", name: "AWS SDK for S3", npm: ["@aws-sdk/client-s3", "@aws-sdk/s3-request-presigner"], url: "https://github.com/aws/aws-sdk-js-v3", what: "Nothing imports it. PDFs are kept on the app's disk", where: "package.json", status: "unused" },
    { layer: "build", name: "Other build packages, not in use", npm: ["add", "autoprefixer", "postcss", "@tailwindcss/typography", "@types/google.maps", "concurrently", "wait-on"], url: "https://www.npmjs.com", what: "“add” was installed by mistake. concurrently and wait-on belong to the old Electron scripts", where: "package.json", status: "unused" },
];

/** What a reader must know before giving the product to a customer. */
export const NOTES = {
    qwen25: ["Qwen2.5-3B and Qwen2.5-VL-3B", "The Qwen Research licence allows research and evaluation only, no commercial use.", "In Docker, set SEMANTIC_MODEL to qwen2.5:7b (Apache-2.0) or phi3.5:mini (MIT), leave out the container qwen-vl, and test the results. On the desktop, use the add-on Qwen3.5-4B"],
    surya: ["Surya OCR", "The code is GPL-3.0. The model files of this version are for non-commercial use, except for organisations with less than $5M revenue and less than $5M funding that do not compete with its maker.", "Use Qwen3.5-4B or PaddleOCR for scans, or buy a licence from Datalab"],
    mineru: ["MinerU", "Apache-2.0 with extra terms: a separate licence above $20M revenue a month or 100M users, and a visible credit in online services. The models have licences of their own.", "Read LICENSE.md of version 3.4.0, and add the credit"],
    mupdf: ["MuPDF", "AGPL-3.0. The whole product would have to be open source, or you buy a licence from Artifex. Nothing uses it, but Docker installs it.", "Remove mupdf and server/ocr.ts"],
    gemma: ["Gemma 3", "Google's own terms, with a list of forbidden uses that you must pass on to your customers.", "Leave the container out, or include the terms"],
    text: ["Other text models", "Qwen2.5-7B, Mistral 7B and Phi-3.5 mini are free for commercial use. Llama 3.2 has Meta's own terms.", "Choose one of the first three. None of them is tested with OptimusInvoice yet"],
    manus: ["Two Vite plug-ins", "Neither package names a licence. One of them adds a script to the finished page.", "Remove both from vite.config.ts and test the build"],
    docker: ["Docker Desktop", "Docker's subscription terms apply to larger companies. The Docker Engine on Linux is free.", "Check the terms for each customer, or use the desktop app"],
    fonts: ["Google Fonts", "Not a licence problem. Each visitor's network address goes to Google, and the fonts that are loaded are not the ones the style sheet asks for.", "Put DM Sans and Plus Jakarta Sans into client/public"],
    separate: ["MySQL and Poppler", "GPL-2.0, but they run as separate programs, so your own code is not affected. If you hand over the containers, you must also offer their source code.", "Name them in your third-party list"],
};

/** What happens to an invoice, and with which technology. */
export const STEPS = [
    ["Upload", "React, tRPC, Express", "client/src/pages/InvoiceUpload.tsx → server/routers.ts"],
    ["Store the PDF and the row", "Drizzle ORM, OptimusDB", "server/storage.ts, server/invoiceDb.ts"],
    ["Divide a file with several invoices", "pypdfium2, Tesseract, ZXing-C++", "server/python/page_splitter.py"],
    ["Read a digital invoice without a model", "pdfplumber", "layout_template.py, template_fields.py"],
    ["Read a scan", "MinerU, Surya or PaddleOCR, then Qwen2.5-3B", "vlm_service.py, semantic_extractor.py"],
    ["Or read the picture directly", "Qwen3.5-4B or Qwen3-VL on llama.cpp", "qwen35_engine.py, qwen3vl_engine.py"],
    ["Teach a layout", "React, Framer Motion, pdfplumber", "client/src/components/studio/, layout_routes.py"],
    ["Find the ERP product", "Own code, no library", "server/productMatching.ts, matchingDb.ts"],
    ["Search by meaning", "bge-m3 on llama.cpp, sqlite-vec in OptimusDB", "embeddings.py, server/searchIndex.ts"],
    ["Product matching by meaning", "bge-m3 and sqlite-vec, then fixed rules for sizes", "server/productMeaning.ts, shared/measures.ts"],
    ["Ledger, payments and tax", "Plain arithmetic, no model", "shared/books.ts, server/booksDb.ts"],
    ["Due dates and supplier statements", "pdfplumber and fixed rules", "payment_terms.py"],
    ["Carbon estimate", "Factors of the US EPA v1.3, by words or bge-m3", "shared/carbon.ts"],
    ["Send to the ERP", "axios, SoftOne", "server/softoneClient.ts"],
    ["Share with other locations", "OptimusDB", "server/sharedInvoices.ts, sharedKnowledge.ts"],
];
