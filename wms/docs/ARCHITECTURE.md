# WMS Phase 1 — Architecture and foundation

Status: Phase 1 (core inventory). AI features come after the core is proven reliable.

## 1. Existing application (inspected before any change)

The repository contains two existing implementations of the same warehouse idea.

### 1.1 `warehouse/index.html` — the Claude Artifact ("ANSEL UZ")

- One HTML file (~83 KB), vanilla JavaScript, no build step.
- Storage: the artifact `db` capability (document collections `warehouses`, `rows`, `items`, `log`, `snapshots`, `meta`), live updates via `onSnapshot`.
- Identity: the user types a first and last name. There is no authentication, so the "who did it" field is self-declared.
- Permissions: two levels (viewer = read only, contributor = read and write), enforced by the artifact database rules.
- Features: warehouses → rows → items, stock in/out, transfer between warehouses, per-item history, weekly stock snapshot (CSV), backup/restore JSON, history archive, AI analytics (prices, profit, sales speed, reorder advice, anomalies).

### 1.2 `manga-inventory/` — Node.js server ("ANSEL Skladi") — RETIRED

Retired by the owner's decision: the WMS is the only system kept. The code was removed from the repository;
it remains in git history (commit `1a5d694` and earlier). The description below is kept as the record of the
analysis that led to the decision.

- `server.js` (~800 lines, no dependencies beyond Node 22 built-ins), SQLite via `node:sqlite`, PWA.
- Real authentication: hashed passwords (scrypt), server-side sessions, login lockout after repeated failures, admin-managed users.
- Stock changes run inside `BEGIN IMMEDIATE` and use a conditional update (`UPDATE items SET quantity = quantity + ? WHERE id = ? AND quantity + ? >= 0`). This is the correct pattern and is carried over to PostgreSQL.
- It is a second, self-hosted implementation. The owner decided to keep the WMS and retire this one (see §7).

## 2. Defects and risks found in the artifact

Verified by reading the code (line references are to `warehouse/index.html`).

| # | Defect | Impact |
|---|---|---|
| D1 | Stock is read, then written as a computed value (`moveForm`, ~L400–420). No transaction. | Two users taking goods at the same moment: one movement is lost. Violates "never silently overwrite quantities". |
| D2 | Transfer (`transferForm`, ~L436–469) writes target, then source, then two log rows, with no transaction. | A failure in the middle creates stock in the target without removing it from the source. |
| D3 | Stock change and audit row are separate writes; a failed log write only shows a toast (`logAct`). | Quantity can change with no history entry. Violates "every stock modification creates an auditable transaction". |
| D4 | Item edit (`saveItem`, ~L368–385) computes the new quantity from the form snapshot taken when the form opened. | A quantity typed in an old form overwrites a movement made by someone else, silently. |
| D5 | Deleting an item (`item-del`, ~L719–726) deletes its quantity without a transaction. | Stock disappears with no quantity movement; only a log row, written after the delete. |
| D6 | Restore (`restoreRun`, ~L967–983) writes each document with `set()` over existing ids, in batches, not atomically. | Restoring over live data silently replaces newer edits; a failure leaves a half-restored database. |
| D7 | Archive (`archiveRun`) deletes history rows after saving a file. | Conflicts with the owner's requirement that data is never deleted. Audit history must be immutable. |
| D8 | Identity is a typed name. | Anyone can act as any employee. There is no real access control or secure audit trail. |
| D9 | No SKU or barcode. The item `code` is optional and not unique; items are matched by name in transfers. | Duplicate products, wrong matches, no scanning. |
| D10 | Scale: photos are stored as data URLs inside item documents (limit 256 KB per document); the weekly snapshot is one document (about 2,500 item types at most). | Breaks as the catalogue grows; slow reads. |
| D11 | Analytics, backup and archive read whole collections on the client. | Cost and time grow with every movement. |

Things that work and are kept: live updates, per-item history, search, weekly CSV, role separation, the analytics definitions (outflow from `out` events, weighted average cost, profit from priced sales only), Uzbek UI text.

## 3. Target architecture

```
 Browser (desktop / tablet / phone)
   wms/app/  — static site: HTML, CSS, vanilla JS modules, vendored supabase-js
        │  HTTPS (anon key only, protected by RLS)
        ▼
 Supabase
   Auth      — email + password; users are created by an admin; new accounts start disabled
   PostgREST — exposes tables/views for reads and public.* functions (RPC) for writes
   PostgreSQL
     tables  — master data, stock_balances, stock_documents, stock_transactions, activity_log
     RLS     — every table; anon has no access; writes are revoked from client roles
     RPC     — post_stock_document(), save_product(), … (SECURITY DEFINER, role checks inside)
```

### 3.1 Principles

1. **Writes only through functions.** Client roles have no INSERT/UPDATE/DELETE on any table. Every change goes through a `public` function that checks the caller's role and runs in one transaction.
2. **Stock is a ledger.** `stock_balances` is the current state. It may change only inside `post_stock_document()`, which also inserts an immutable `stock_transactions` row per line (with `balance_after`) and an `activity_log` row. The three writes commit together or not at all.
3. **Immutable history.** `stock_documents`, `stock_transactions` and `activity_log` reject UPDATE and DELETE by trigger. A correction is a new reversing document, never an edit.
4. **Idempotent posting.** Each document carries a client-generated `idempotency_key` (UUID) with a unique index. A retried request (network drop, double click) returns the original document instead of posting twice. Two simultaneous requests with the same key are serialised by the unique index.
5. **No overdraw.** Lines are locked in a fixed order (`product_id`, `location_id`) with `SELECT … FOR UPDATE`, which avoids deadlocks. The new balance is checked (`>= 0`) and there is also a `CHECK (qty >= 0)` constraint as a last line of defence.
6. **Optimistic locking for master data.** Products, locations and partners have a `version` column. An update must send the version it started from; otherwise it fails with `version_conflict` and nothing is overwritten.
7. **Least privilege by role.** `admin`, `manager`, `operator`, `viewer`. The role comes from `profiles`, not from the client. Inactive users get no data at all (every policy checks `profiles.active`).
8. **Secrets stay out of the frontend.** The frontend holds only the project URL and the anon key (public by design; RLS protects the data). The `service_role` key is never used by the app and a check script fails the build if it appears in `wms/app/`.

### 3.2 Data model (Phase 1)

| Table | Purpose | Notes |
|---|---|---|
| `profiles` | App user: role, active flag, full name | 1:1 with `auth.users`, created by trigger (inactive, role `viewer`) |
| `warehouses` | Warehouses (sklad) | code unique |
| `locations` | Storage places inside a warehouse (row/rack/bin) | `(warehouse_id, code)` unique, versioned |
| `categories` | Product categories | optional parent |
| `units` | Units of measure (dona, kg, metr, …) | seeded with the artifact's list |
| `products` | Catalogue | `sku` unique (case-insensitive), `barcode` unique when set, unit, category, min stock, prices, versioned |
| `partners` | Suppliers and customers in one table, `kind` = `supplier` or `customer` (fixed after creation); the app uses suppliers only, as nothing is sold | code unique, versioned |
| `stock_balances` | Quantity per product per location | `qty >= 0`; written only by the posting function |
| `stock_documents` | A posted document: receipt, dispatch, transfer, adjustment (the opening balance of imported stock is an adjustment with reference `ARTIFACT-IMPORT`) | `doc_no` unique, `idempotency_key` unique, partner, reference, note; immutable |
| `stock_transactions` | Each stock line: signed qty and `balance_after` | immutable; unique `(document_id, line_no)` |
| `activity_log` | Who did what, when (master data changes, postings, user changes, imports) | immutable |

Views (security invoker, so RLS applies): `v_stock` (balances with product, location and warehouse names), `v_transactions` (ledger with document and partner), `v_documents`.

### 3.3 Posting rules

| Document | Who | Effect |
|---|---|---|
| receipt (kirim) | operator, manager, admin | +qty at location; optional supplier |
| dispatch (chiqim) | operator, manager, admin | −qty at location; optional customer (the app sends none); fails if not enough stock |
| transfer (ko'chirish) | operator, manager, admin | −qty at source, +qty at destination, one document |
| adjustment (tuzatish) | manager, admin | signed qty; a reason is required |
| opening (boshlang'ich qoldiq) | admin, import only | used by the artifact data migration |

Every line must have a positive quantity (adjustments: non-zero), an active product and an active location. A document may hold at most 200 lines.

### 3.4 Roles

| Action | viewer | operator | manager | admin |
|---|:-:|:-:|:-:|:-:|
| Read stock, history, catalogue | ✓ | ✓ | ✓ | ✓ |
| Receipt, dispatch, transfer | | ✓ | ✓ | ✓ |
| Adjustment | | | ✓ | ✓ |
| Create/edit products, locations, partners | | | ✓ | ✓ |
| Read activity log | | | ✓ | ✓ |
| Manage users and roles, run integrity check | | | | ✓ |

The UI hides controls the role cannot use, but the database is the authority.

## 4. Reliability, backup and recovery

- **Integrity check:** `check_stock_integrity()` compares `stock_balances` with the sum of `stock_transactions` per product and location. It is run after imports, after restores and on demand from Settings.
- **Backups:** `wms/scripts/backup.sh` writes a `pg_dump` custom-format file. `wms/scripts/restore.sh` restores into a target database and refuses a non-empty target unless forced. On Supabase, enable point-in-time recovery on a plan that offers it.
- **Recovery drill:** Phase 1 tests include a dump → restore → integrity check round trip.

## 5. Migration from the artifact

`wms/scripts/import-artifact-backup.mjs` reads an ANSEL UZ backup JSON and produces SQL:

- warehouses → `warehouses`; rows → `locations` (codes normalised, e.g. "A 1" → "A-1");
- items → `products`: `code` becomes `sku` when valid and unique, otherwise a generated SKU (`IMP-000123`) is used and the original code is kept in the description; prices and minimum stock carry over;
- item quantities → one `opening` document per warehouse, so the ledger starts from the real balance;
- artifact history → `activity_log` (historical rows, original timestamps). Old movements are not replayed into the ledger, because their balance chain is not recoverable; the opening document holds the true balances;
- photos are **not** migrated in Phase 1 (they stay in the backup file). They move to Supabase Storage in a later phase.

## 6. Testing strategy

- **SQL tests** (`wms/tests/sql`) run against a real PostgreSQL 16 with a small shim of Supabase's `auth` schema and roles. They cover schema constraints, role permissions, RLS, immutability, idempotency, overdraw prevention, optimistic locking, integrity check and a concurrency test (two sessions race for the last units).
- **Browser end-to-end tests** (`wms/tests/e2e`) run the real frontend in Chromium against a local gateway. The gateway speaks the same HTTP shape as Supabase (`/rest/v1`, `/auth/v1`), signs JWTs, and runs each request as the `authenticated` role with the JWT claims set, exactly as PostgREST does. This exercises the real functions and policies.
- **Not tested here:** a live Supabase project. The sandbox has no Supabase account or network path to one. The deployment guide ends with a checklist for the owner to run against the real project.

## 7. Decisions and open points

1. **The artifact cannot be the Supabase frontend.** Artifact pages may not call other hosts (`fetch` is blocked by the sandbox policy). The WMS frontend is therefore a static site in `wms/app/`, hosted anywhere static (Netlify, Cloudflare Pages, Vercel, GitHub Pages). The artifact is left unchanged and stays available as a fallback until cut-over.
2. **Two existing implementations: decided.** The owner chose to keep the WMS and retire `manga-inventory/` (removed from the repository; see the README, section 13). The artifact remains only as the data source for the one-time import and as a fallback until cut-over.
3. **No public sign-up.** Users are created in Supabase Auth by an admin (or invited). The first admin is promoted with SQL (see the deployment guide).
4. **Phase 1 excludes:** photos, barcode camera scanning (a keyboard-wedge scanner works in the search field), draft documents, stock counts, multi-currency, AI features.
