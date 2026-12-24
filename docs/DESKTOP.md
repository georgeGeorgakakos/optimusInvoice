# OptimusInvoice for Windows and Linux

[← All guides](../README.md#guides)

One installer per system. No Docker, Node.js, Python or database server on the PC.

| System | File | Install |
|---|---|---|
| Windows 10/11, 64-bit | `OptimusInvoice-1.0.2-win-x64.exe` | Double-click. No administrator rights needed. |
| Ubuntu, Debian | `OptimusInvoice-1.0.2-linux-amd64.deb` | `sudo apt install ./OptimusInvoice-1.0.2-linux-amd64.deb` |
| Other Linux | `OptimusInvoice-1.0.2-linux-x86_64.AppImage` | `chmod +x` the file and start it |

The Windows installer is not signed yet, so Windows shows "unknown publisher". A code-signing certificate removes that.

## What works without a model

| | Without | With a model |
|---|---|---|
| Digital invoices with clear labels and totals | ✅ under a second | ✅ |
| Suppliers taught in Template Studio | ✅ | ✅ |
| Lines and totals are clear, but the number, date or names are not labelled | ⚠️ read, marked "check" | ✅ |
| Digital invoices with an unclear layout | ❌ the app says why | ✅ |
| Scanned PDFs | ❌ the app says why | ✅ first page |
| Template Studio: change a template with a sentence | ❌ | ✅ |
| ERP products, supplier codes, rules, approvals | ✅ | ✅ |

The app never guesses. If the numbers do not prove the result and there is no model, the invoice is marked failed with an explanation.

## Add-ons

**Add-ons** in the menu downloads a model. It can be paused, and continues after a lost connection or a restart. Every file has a fixed version and checksum. After the installation, invoices that needed the model are read again by themselves.

| Add-on | Download | Memory | Reads | Licence |
|---|---|---|---|---|
| **Invoice reader model** (Qwen3.5-4B) | 3.4 GB | 8 GB, better 16 | text and scans | Apache 2.0, also for business use |
| **Text model for research** (Qwen2.5-3B) | 2.1 GB | 6 GB | text only | Qwen Research: **not for business use** |

* **No internet on the PC:** open the link of the add-on on another PC, download the `.gguf` files and use **Add from a file**.
* **Company proxy:** the system's proxy is used. Otherwise set `HTTPS_PROXY` in `settings.env`.
* **Memory:** a model starts when an invoice needs it and stops after 15 minutes without work.
* **First invoice:** the fixed instructions (about 3,800 tokens) are read once after the installation and saved. Later starts load them from the disk.

## Where the data is

Windows: `%LOCALAPPDATA%\OptimusInvoice` · Linux: `~/.config/OptimusInvoice` · in the app: **File → Open data folder**

| | |
|---|---|
| `optimus.db` | all data, one SQLite file |
| `data/uploads` | the PDFs |
| `extractions` | JSON exports |
| `models` | downloaded models |
| `backups` | a copy of the database before each new version, the last five |
| `logs/app.log` | for questions: **Help → Show the log** |
| `settings.env` | optional settings |

Updates and uninstalling keep this folder. For a full backup, close the app and copy the folder.

The app listens only on this PC and only answers its own window. Invoices are not sent anywhere.

### settings.env

| Setting | |
|---|---|
| `OPTIMUSDB_URL=http://localhost:8089` | use an OptimusDB node instead of the built-in database, for example to share approved invoices between locations (with `SITE_ID` and `SITE_NAME`). The data of `optimus.db` is not copied to it |
| `HTTPS_PROXY=http://proxy:8080` | for the downloads |
| `MODEL_IDLE_MINUTES=15` | when an unused model stops |
| `ADDONS_CATALOG=C:\models.json` | offer other models: a JSON list like the one in `server/desktop/addonCatalog.ts` |

## Build the packages

Needs Node 22, pnpm and internet.

```powershell
node desktop/build.mjs            # on Windows: the .exe
```
```bash
node desktop/build.mjs            # on Linux: .AppImage and .deb
node desktop/build.mjs --win      # on Linux: the Windows .exe
```

The result is in `dist/desktop/packages`. Python and llama.cpp are downloaded in fixed versions and checked.

**On GitHub:** Actions → *Desktop packages* → *Run workflow*. It builds on real Windows and Linux machines, starts the program, reads an invoice with it and keeps the packages for download.

**Check a package yourself:** this uses its own temporary data folder.

```powershell
node desktop/smoke.mjs "$env:LOCALAPPDATA\Programs\OptimusInvoice\OptimusInvoice.exe"
```

**New version:** change `version` in `desktop/package.json` and build again. Users install the new file over the old one.

## How it is made

```
OptimusInvoice (Electron window)
└─ server            the same server as in Docker, run by Electron's own Node
   ├─ SQLite         server/desktop/localSql.ts, the same SQL that an OptimusDB node gets
   ├─ reader         the same vlm_service.py with bundled Python, without PyTorch
   └─ model gateway  starts llama.cpp for text or scans when needed
```

`desktop/main.cjs` starts the server, and everything ends with the window. The old `electron/` folder, `build-server.js`, `vite.electron.config.ts` and the `electron:*` scripts in `package.json` are not used any more. Only `electron/assets/icon.png` is.
