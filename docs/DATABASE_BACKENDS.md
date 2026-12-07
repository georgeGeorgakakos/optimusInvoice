# Database backend: OptimusDB

> **Since 2026-12-07 OptimusInvoice runs on OptimusDB only.** `DB_BACKEND=optimusdb` is the default everywhere. MySQL stays in the code as a migration source (`pnpm db:migrate:optimusdb`). Running the node (volumes, TinyLlama model, upgrade reset) is described in the [README §4.2](../README.md#42-database-optimusdb).

OptimusInvoice can keep all of its data (invoices, line items, the processing queue, mappings, rules, approvals, users, configuration) in either:

| `DB_BACKEND` | Store | How the app talks to it |
|---|---|---|
| `optimusdb` *(default)* | OptimusDB node, inside its SQLite knowledge base | Drizzle → `mysql-proxy` → OptimusDB `sqldml` command over HTTP |
| `mysql` *(legacy)* | MySQL 8 (`optimus-mysql`) | Drizzle → `mysql2` |

You switch with one variable. The application code (`server/invoiceDb.ts` and ~80 data functions) is the same for both backends.

### Where exactly the data lives in OptimusDB

The data goes into **the node's SQLite knowledge base** (`kbrdbms.db` under `/root/.cache/optimusdb/…`), as ordinary relational tables named `oi_*`. It does **not** use the CRUD document stores (`crudput` / `crudget` into OrbitDB stores such as `dsswres`).

| | SQLite KB via `sqldml` *(what OptimusInvoice uses)* | CRUD document stores (`crudput`/`crudget`) |
|---|---|---|
| Model | Relational tables, joins, aggregates, `GROUP BY` | Schemaless JSON documents with `$gt`/`$regex` filters |
| Fits the app's 80 queries | Yes, unchanged | Would need a full rewrite of the data layer |
| Atomic queue claim, counts, uniqueness | Yes | No auto-increment, no joins, no conditional update |
| Replication | Local to the node you call | Replicated across peers (OrbitDB/IPFS) |

The relational model of the app (queue, joins, analytics) is why it uses the SQLite KB. The price is that this data is not replicated.

---

## How it works

```mermaid
flowchart LR
    APP["invoiceDb.ts<br/>(Drizzle, MySQL dialect)"] --> SW{"DB_BACKEND"}
    SW -->|"mysql"| M2["drizzle-orm/mysql2"] --> MY[("MySQL 8")]
    SW -->|"optimusdb"| PX["drizzle-orm/mysql-proxy"]
    PX --> TR["sqlTranslator.ts<br/>MySQL to SQLite"]
    TR --> CL["sqlClient.ts<br/>POST /swarmkb/command<br/>cmd = sqldml"]
    CL --> ODB[("OptimusDB node<br/>SQLite KB, tables oi_*")]
    style ODB fill:#E8472A,color:#fff
    style MY fill:#334155,color:#fff
```

| File | Role |
|---|---|
| `server/optimusdb/config.ts` | Reads `DB_BACKEND` and `OPTIMUSDB_*` |
| `server/optimusdb/sqlTranslator.ts` | Rewrites the MySQL-only constructs used by the codebase and inlines parameters safely |
| `server/optimusdb/sqlClient.ts` | HTTP client for `sqldml`: error detection, retries, serialised writes |
| `server/optimusdb/schemaBootstrap.ts` | Creates or extends the `oi_*` tables **from `drizzle/schema.ts`**, plus indexes, `updatedAt` triggers and id sequences |
| `server/optimusdb/drizzleOptimus.ts` | The Drizzle proxy callback that returns results in the exact shapes mysql2 would |
| `server/db.ts` | Picks the driver |
| `server/invoiceDb.ts` | One change: the queue claim uses an optimistic conditional `UPDATE` on OptimusDB, because the proxy has no transactions |

### What gets translated

| MySQL (as used in this codebase) | SQLite on OptimusDB |
|---|---|
| `NOW()` | `strftime('%Y-%m-%d %H:%M:%f','now')` |
| `DATE_SUB(NOW(), INTERVAL 30 DAY)` | `strftime(…,'now','-30 days')` |
| `DATE_FORMAT(x, '%Y-%m-%d')` | `strftime('%Y-%m-%d', x)` |
| `GREATEST(a, b)` | `MAX(a, b)` |
| `FIELD(x, 'a', 'b')` | `CASE x WHEN 'a' THEN 1 WHEN 'b' THEN 2 … END` |
| `… FOR UPDATE SKIP LOCKED` (queue) | optimistic `UPDATE … WHERE id = ? AND status = 'queued'` |
| `INSERT … VALUES (default, …)` | the `default` column is omitted |
| `INSERT … ON DUPLICATE KEY UPDATE` | `INSERT … ON CONFLICT(<unique key>) DO UPDATE` |
| runtime `CREATE TABLE` / `ALTER TABLE … ADD COLUMN IF NOT EXISTS` | no-op: the schema is bootstrapped at startup |

### OptimusDB specifics the adapter handles

1. **No bound parameters.** `sqldml` takes one SQL string. Values are inlined as literals. Any string with quotes, control characters or OptimusDB "hazard" words is sent as `CAST(X'<utf-8 hex>' AS TEXT)`. This makes SQL injection impossible and leaves user data untouched.
2. **Server-side SELECT rewriting.** OptimusDB's `sanitizeSQLQuery()` quotes words such as ` Name `, ` Status `, ` Order ` anywhere in a SELECT, including inside string values. The adapter hex-encodes such values, so a search for `"Purchase Order Name"` still matches.
3. **No insert id in the response.** Ids are allocated by the app. `MAX(id)` is read per table at startup and incremented in-process. If an outside writer causes a collision, the app re-seeds and retries once.
4. **Errors come back as HTTP 200** with `data: "ERROR! …"`. The client turns these into exceptions.
5. **Empty SELECTs fall back to peers.** `sqldml` runs through `SQLDMLWithPeerFallback()`. When a SELECT returns no local rows, it re-runs the query on every peer's SQLite and merges the results. For an application database that would let other nodes' rows leak in (another node's queued invoice, user or duplicate). Every SELECT is therefore wrapped so it always returns a sentinel row locally: `SELECT r.* FROM (SELECT 1) s LEFT JOIN (SELECT 1 AS __oi_row, ROW_NUMBER() OVER () …, q.* FROM (<query>) q) r ON 1`. The sentinel is stripped client-side, and peer fallback never triggers. A regression test puts poisoned rows on a simulated peer to prove it.
6. **No affected-row count.** Writes return `{"status":"success"}`. For each UPDATE and DELETE, the translator builds the matching `SELECT COUNT(*) … WHERE <same condition>`. This runs immediately before the write, in the same serialised section, which gives exact counts for one app instance (the queue claim depends on this).
7. **Table prefix.** OptimusDB's SQLite already has tables of its own (`datacatalog`, `metadata_catalog`, a sample `products`). OptimusInvoice uses `oi_*` (`OPTIMUSDB_TABLE_PREFIX`).
8. **Timestamps** are stored as `'YYYY-MM-DD HH:MM:SS.sss'` UTC text, Drizzle's MySQL wire format. That way `Date` values round-trip exactly as they do on MySQL.

---

## Switching to OptimusDB

### Fresh installation (Docker)

In `.env`:

```env
DB_BACKEND=optimusdb
# COMPOSE_PROFILES is set by deployDockerFull.ps1; when running compose by hand:
COMPOSE_PROFILES=optimusdb
```

Then:

```powershell
.\deployDockerFull.ps1
```

This starts the `optimusdb` container (`ghcr.io/georgegeorgakakos/optimusdb:latest`, override with `OPTIMUSDB_IMAGE`) instead of `optimus-mysql`. On its first database call the app creates its `oi_*` tables.

### Use an existing OptimusDB node or cluster

```env
DB_BACKEND=optimusdb
OPTIMUSDB_URL=http://10.0.0.5:8089      # any reachable node
OPTIMUSDB_CONTEXT=swarmkb
```

The deploy script sees that the URL isn't the local container, so it starts **no** database container (`COMPOSE_PROFILES=`).

### Move existing MySQL data

Stop the app (or at least the queue worker), keep MySQL running, then from the repo root:

```powershell
$env:MYSQL_URL="mysql://root:optimus123@localhost:3306/invoice_automation"
$env:OPTIMUSDB_URL="http://localhost:8089"
pnpm db:migrate:optimusdb -- --dry-run     # counts only
pnpm db:migrate:optimusdb                  # copy (refuses if the target tables are not empty)
pnpm db:migrate:optimusdb -- --force       # replace existing OptimusDB rows
```

Ids are copied as they are, so all relations survive and new rows continue after the highest id.

### Local development (app on the host)

```env
DB_BACKEND=optimusdb
OPTIMUSDB_URL=http://localhost:8089
```

Keep `OPTIMUSDB_URL=http://localhost…` **out of** `.env` for Docker deployments. Compose reads `.env` too, and inside the app container `localhost` would point at the container itself.

---

## Configuration reference

| Variable | Default | Meaning |
|---|---|---|
| `DB_BACKEND` | `mysql` | `mysql` or `optimusdb` |
| `COMPOSE_PROFILES` | `mysql` | Which database container compose starts (`mysql`, `optimusdb` or empty) |
| `OPTIMUSDB_URL` | `http://optimusdb:8089` | OptimusDB HTTP API |
| `OPTIMUSDB_CONTEXT` | `swarmkb` | Context path (the node's `-swarmkb` flag) |
| `OPTIMUSDB_TOKEN` | – | Optional bearer token |
| `OPTIMUSDB_TABLE_PREFIX` | `oi_` | Table prefix. Use a different prefix per app instance or environment |
| `OPTIMUSDB_TIMEOUT_MS` | `30000` | Per-request timeout |
| `OPTIMUSDB_LOG_SQL` | `0` | `1` logs every translated statement |
| `OPTIMUSDB_IMAGE` | `ghcr.io/georgegeorgakakos/optimusdb:latest` | Image for the compose service |

---

## Testing

```powershell
pnpm test:optimusdb                                           # full server suite on an in-process mock OptimusDB
pnpm vitest run server/optimusdb                              # translator unit tests + end-to-end scenario
$env:DB_BACKEND="optimusdb"; $env:OPTIMUSDB_URL="http://localhost:8089"; $env:OPTIMUSDB_TABLE_PREFIX="oi_test_"; pnpm test   # a real node
```

The mock (`server/optimusdb/mockOptimusDbServer.ts`) runs real SQLite behind OptimusDB's exact HTTP contract, including its response format and its SELECT rewriting. The same end-to-end scenario also passes on MySQL/MariaDB, which confirms both backends behave the same.

---

## Limits and trade-offs

| Topic | Notes |
|---|---|
| **Replication** | `sqldml` writes go to the SQLite of **the node you call**. They are not replicated to peers the way OptimusDB's document stores are. Peer *reads* are deliberately blocked (see point 5 above). Back up that node's volume (`optimusdb-data` → `/root/.cache/optimusdb`), or point the app at a node with persistent storage |
| **One writer per prefix** | Ids are allocated in-process, so run one OptimusInvoice instance per `OPTIMUSDB_TABLE_PREFIX`. Collisions caused by outside writers are re-seeded and retried once |
| **Metadata side-effect** | OptimusDB generates a `metadata_catalog` / OrbitDB entry asynchronously for **every** `INSERT` sent through `sqldml`. A busy invoice workload therefore adds catalog entries. A small OptimusDB-side opt-out (e.g. skip tables matching a prefix list) is recommended |
| **Throughput** | Each statement is one HTTP round-trip (UPDATE and DELETE take two, because of the count query), and OptimusDB runs SQLite on a single connection. That is fine for the queue's CPU-bound pace (minutes per invoice), but slower than MySQL for bulk imports |
| **Schema changes** | `drizzle/schema.ts` stays the single source of truth. New columns are added on the next app start (`ALTER TABLE ADD COLUMN`). Column renames and drops are not migrated automatically |
| **OptimusDB push feature** | The existing *Push to OptimusDB* integration (`server/optimusDbClient.ts`) calls `/catalog/entries` and `/health`, which do not exist in OptimusDB's HTTP API. It does not work against a real node as written, and it is redundant once OptimusDB is the primary store |
