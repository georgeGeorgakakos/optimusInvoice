# Create the installation file

[← All guides](../README.md#guides)

One script makes the installation file for the computer it runs on:

| You run it on | You get |
|---|---|
| **Windows** | `OptimusInvoice-<version>-win-x64.exe` |
| **Linux** | `OptimusInvoice-<version>-linux-amd64.deb` and `-linux-x86_64.AppImage` |

The files are written to `installer/output/`. The people who install them do not need Docker, Node.js or Python.

## Before the first time

1. Install [Node.js 22](https://nodejs.org) (22.12 or newer).
2. On Linux also: `sudo apt install curl tar unzip`
3. Have 4 GB of free disk space and an internet connection.

You do not need administrator rights. The script installs the project's packages itself when `node_modules` is missing.

## In WebStorm

1. Open the project. At the top right, open the list of run configurations.
2. Choose **Create installer (check only)** and press ▶. It says whether everything is ready and shows the texts that will be used.
3. Choose **Create installer** and press ▶. Expect several minutes, longer the first time because parts are downloaded.
4. The program is started for a moment and reads a test invoice. Then the folder with the finished file opens.

If the two entries are not in the list, close and open the project. They are in the folder `.run`.

## Without WebStorm

- **Windows:** double click `installer\create-installer.cmd`
- **Linux:** `./installer/create-installer.sh`

## Your details

Everything is in **`installer.config.json`**:

| Setting | Where people see it |
|---|---|
| `version` | File name, Windows "Apps" list, *Help → About* |
| `author`, `organisation` | Licence page, About, publisher of the program |
| `license`, `copyright` | Licence page, file properties |
| `research` | Licence page, About, description of the Linux package. Add one block for each project |
| `description`, `homepage` | Licence page, About, package details |

The licence text itself is the file `LICENSE` in the main folder. If you change the licence, change that file **and** `license.name`.

**For every new release, raise `version`.** People install the new file over the old one and keep their invoices.

## What it does

1. Checks Node, free space and your settings.
2. Builds the program with `desktop/build.mjs`: pages, server, Python and llama.cpp.
3. Writes the texts: `LICENSE.txt`, `ABOUT.txt`, and `THIRD-PARTY-NOTICES.txt` with the licences of the open-source parts that are really in the program. It stops when one of them has a GPL licence.
4. Makes the installation file with electron-builder.
5. Starts the finished program with its own temporary data and reads an invoice.
6. Copies the files to `installer/output/` with their checksums.

## Options

In WebStorm: *Edit Configurations → Application parameters*.

| Option | Meaning |
|---|---|
| `--version 1.2.0` | Another version, without changing the settings file |
| `--check` | Only look whether everything is ready |
| `--no-test` | Do not start the finished program |
| `--no-open` | Do not open the folder at the end |
| `--win --linux` | On Linux: make the files for both systems |

A Windows computer cannot make the Linux files. Use Linux, WSL, or GitHub: *Actions → Desktop packages → Run workflow* makes both.

## If it stops

| Message | What to do |
|---|---|
| `Node … is too old` | Install Node 22 and restart WebStorm |
| `… has the wrong checksum`, or a download fails | Check the internet connection or proxy, delete `dist/desktop/cache`, run it again |
| `EBUSY` or `EPERM` on Windows | OptimusInvoice is still open, or OneDrive is syncing the folder. Close the program or pause OneDrive, run it again |
| `ENAMETOOLONG` or "path too long" | Copy the project to a short folder such as `C:\optimusInvoice` |
| Something about `esbuild` or `rollup` and another platform | `node_modules` came from another system. Delete it and run again |
| The installer was made, but the test failed | Read the line that starts with `FAIL`. Do not give the file to anyone yet |

## Before you give it to others

- **Windows shows a warning** ("Windows protected your PC") because the file is not digitally signed: *More info → Run anyway*. Without the warning you need a code-signing certificate.
- **Try it once on a clean computer.**
- **AI models are not inside.** The program downloads them from its Add-ons page.
