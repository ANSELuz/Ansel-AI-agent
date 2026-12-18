# ANSEL UZ — Warehouse Management System (WMS), Phase 1

Core inventory system: products with unique SKU and barcode, categories and units, goods receiving and
dispatch, transfers, adjustments, suppliers and customers, real-time quantities by warehouse and location,
complete stock history, activity log, role-based access, and backups.

- **Frontend:** static files in `app/` (no build step). Works on desktop, laptop, tablet and phone.
- **Database:** PostgreSQL on Supabase (`supabase/migrations/`). All stock changes go through one posting
  function, in one transaction, into an append-only ledger.
- **Design, decisions and the analysis of the old artifact:** `docs/ARCHITECTURE.md`.

This WMS is the only inventory system in this repository. The old artifact pages are not changed by this work,
and `manga-inventory/` (ANSEL Skladi) has been retired (see section 13).

## Folder layout

```
app/                  static frontend: index.html, js/, css/, vendor/supabase.umd.js, _headers (security headers)
supabase/migrations/  database: 0001 schema, 0002 auth and row level security, 0003 functions,
                      0004 views and grants, 0005 seed data. Run them in this order.
scripts/              backup.sh, restore.sh, import-artifact-backup.mjs, check-secrets.mjs, sql/integrity-check.sql
tests/sql/            database tests (run.sh): rules, security, posting, concurrency
tests/e2e/            end-to-end tests in Chromium, import test, backup round trip (Node 22)
docs/ARCHITECTURE.md  architecture, data model, roles, posting rules, migration plan
```

## 1. Create the Supabase project

1. supabase.com → **New project**. Choose a region close to Uzbekistan (for example Singapore or Frankfurt).
   Store the database password in a password manager.
2. **Project Settings → API**: copy the **Project URL** and the **anon public** key.
   Never copy the `service_role` key anywhere in this project. It bypasses all security rules.

## 2. Create the database objects

Use a new, empty project.

**Option A (SQL Editor, simplest):** open each file in `supabase/migrations/` in this order and run it:
`0001_schema.sql`, `0002_auth_rls.sql`, `0003_functions.sql`, `0004_views_grants.sql`, `0005_seed.sql`.

**Option B (Supabase CLI):** the CLI expects timestamp file names (`20260101000000_schema.sql`). Rename the
files keeping the same order, then run `supabase db push`.

Check: `select count(*) from public.units;` returns **11**.

## 3. Sign-in settings

- **Authentication → Providers → Email:** keep Email enabled. **Turn off "Allow new users to sign up".**
  Staff accounts are created by an administrator only. Keep "Confirm email" on.
- **Authentication → URL Configuration:** set the Site URL to the address where the app is hosted.
- **Authentication → Providers → Email → Password:** minimum length 10 (recommended).

## 4. Create the first administrator

1. **Authentication → Users → Add user → Create new user.** Enter the email and a strong password and
   tick **Auto Confirm User**. Copy the user's UUID from the list.
2. **SQL Editor** (the only manual SQL step):
   ```sql
   update public.profiles set role = 'admin', active = true where id = '<the UUID>';
   ```
3. Sign in to the app as this administrator. Further accounts are created the same way in step 1
   (sign-up is off). They appear in the app as inactive viewers; an administrator sets the role and
   activates them on the **Foydalanuvchilar** page.

## 5. Configure and check the frontend

1. Edit `app/js/config.js`: set `supabaseUrl` (Project URL) and `supabaseAnonKey` (anon public key).
   Keep `realtime: true` (live stock updates; Supabase Realtime is on by default).
2. Run `node scripts/check-secrets.mjs`. It must print `OK`. It fails on a server-only key, a database
   password, a private key, or a token with a privileged role anywhere in `app/`.

## 6. Host the static files (HTTPS required)

- **Netlify or Cloudflare Pages:** publish the `app/` folder with no build command. These hosts apply
  `app/_headers` (Content-Security-Policy and other headers) automatically.
- **Any other host:** it must send the same headers as `app/_headers`, at least the
  `Content-Security-Policy`. Check with `curl -I https://<your-address>/`.
- Staff can open the address on phones and tablets and add it to the home screen (manifest included).

## 7. Import the old artifact data (once)

1. In the old artifact page, export the backup (JSON file). Keep this file: it is the archive of the old
   system, including its history, which is not imported.
2. Dry run (no server needed; prints the plan):
   ```
   node scripts/import-artifact-backup.mjs ANSEL-backup.json --dry-run
   ```
3. Import into the **empty** new system (no products or stock documents yet):
   ```
   export WMS_URL=https://<ref>.supabase.co
   export WMS_ANON_KEY=<anon public key>
   export WMS_EMAIL=<administrator email>
   read -r -s WMS_PASSWORD && export WMS_PASSWORD      # typed, not stored in shell history
   node scripts/import-artifact-backup.mjs ANSEL-backup.json
   ```
   What is imported: warehouses → warehouses; shelves (rows) → locations; items → products (the old code is
   the SKU when it is valid, otherwise `IMP-n`; the old code is kept in the description); current
   quantities → one opening adjustment per 200 lines (reference `ARTIFACT-IMPORT`), so stock is in the ledger.
   Not imported: photos (Phase 1) and the old history log (kept in the JSON file).
4. Check: the stock totals on **Qoldiq** match the old app, and **Sozlamalar → Qoldiq tekshiruvi** shows
   no mismatches.

The script refuses to run into a system that already has data. If a run stops midway, run it again with
`--resume`; it refuses if it finds products that did not come from the import.

**Old artifact sharing:** the old artifact can be opened by outside guests who have the link. Its data is
business data. After the import is verified, change its sharing in the artifact's Share menu (only the owner
can do this).

## 8. Backups and recovery

Two layers:

1. **Supabase backups.** Daily backups and point-in-time recovery (PITR) are available on the Pro plan.
   On the free plan there are no automatic backups: use layer 2 weekly. Check which plan you use.
2. **A copy you hold** (`scripts/backup.sh`, needs `pg_dump` 15 or newer):
   ```
   DATABASE_URL='postgresql://postgres.<ref>:<password>@<host>:5432/postgres' scripts/backup.sh backups/
   ```
   The dump contains password hashes (`auth` schema). Keep it encrypted and off-site.
   Make one after every import and at least weekly.

**Restore** (`scripts/restore.sh`): it checks the checksum, refuses a target that already has tables in
`public`, restores in one transaction (all or nothing), and then checks that the stock equals the ledger.
It is tested on PostgreSQL 16. On a Supabase project the `auth` schema belongs to Supabase, so this script
does not restore into a project. For project recovery use the Supabase backup or PITR in the dashboard. The
dump is the portable copy: restore it into an empty PostgreSQL 15+ server to check it, or to recover the data
if the Supabase project is lost.

Rules that protect the data: stock changes only as ledger lines (documents are never edited or deleted),
ledger rows cannot be changed by anyone, and the stock integrity check (**Sozlamalar → Qoldiq tekshiruvi**,
administrators only) compares balances with the ledger.

## 9. Go-live checklist

- [ ] Migrations 0001–0005 applied; `select count(*) from public.units` returns 11.
- [ ] Sign-up is off; the administrator is created and active.
- [ ] `app/js/config.js` has the project values; `node scripts/check-secrets.mjs` prints OK.
- [ ] The app opens over HTTPS and the security headers are present (`curl -I`).
- [ ] The anon key cannot read data: `curl -s -H "apikey: <anon key>" "https://<ref>.supabase.co/rest/v1/products?select=*"`
      returns a `permission denied` error, not rows.
- [ ] Test on a test product: receipt, dispatch by barcode, a dispatch above the stock (must be refused with the
      available quantity), a transfer, an adjustment with a reason.
- [ ] A viewer account sees no write buttons.
- [ ] Import done; totals match the old app; integrity check shows no mismatches.
- [ ] Backup made and restored once to a test target.
- [ ] A phone and a tablet tested with the real layout; a keyboard-type barcode scanner tested in the barcode field.

## 10. Tests (for developers)

```
tests/sql/run.sh                      # database rules, security, posting, two concurrency races (PostgreSQL 16)
cd tests/e2e && npm install && node run.mjs            # 38 checks: real app in Chromium, test gateway, API security
cd tests/e2e && node import-test.mjs                   # 10 checks: artifact import, chunks, repeat safety
cd tests/e2e && node backup-roundtrip.mjs              # 4 checks: backup.sh and restore.sh round trip
node scripts/check-secrets.mjs                         # no secrets in app/
```

The database tests use `PGHOST`, `PGPORT` and `PGUSER` (defaults in the scripts). `tests/e2e` starts a fresh
database and a **test-only** gateway that imitates the Supabase HTTP API for the parts the app uses. Never
deploy the gateway; it is not part of the app.

## 11. What was tested, and what was not

**Tested here:**
- All database rules and grants on PostgreSQL 16 (roles, default grants, `auth.uid()` as Supabase provides it): 70 checks.
- Concurrency: two dispatches racing for the same stock (one succeeds, the other gets `insufficient_stock`);
  the same idempotency key from two sessions (one document).
- The app in Chromium at 390 px (phone), 820 px (tablet) and 1280/1366 px (desktop): sign-in, blocked inactive
  account, wrong password, master data, duplicate SKU refusal, receipt, dispatch, transfer, adjustment,
  overdraw refusal, double click, stale-edit conflict, role restrictions, user activation, last-administrator
  guard, integrity check, document history, no sideways scrolling, no JavaScript errors.
- API security: anonymous reads and posting denied, forged and expired tokens rejected, viewer and operator
  restrictions, repeated request with the same key posts once, detailed `insufficient_stock` error.
- Artifact import and the backup round trip (see section 10).

**Not tested here (check these on your real project):**
- A real Supabase project. The build environment cannot reach one. In particular: Supabase Auth itself
  (sign-up switch, confirmation e-mail, password rules), PostgREST itself (the test gateway implements the
  subset the app uses; error bodies could differ in small ways), Realtime (the tests run with realtime off),
  and the security headers on your hosting.
- Restore into a Supabase project (see section 8).
- Real barcode scanners and the camera. A keyboard-type scanner types into the barcode field; this was not
  tested with a device.
- Load. The design targets thousands of products and documents; it was not benchmarked. The app reads lists
  in pages of 1000 rows (the Supabase API default limit) and shows a warning when a stock list is cut.

## 12. Not in Phase 1 (planned next)

- Photos of products (kept in the old artifact until Supabase Storage is added).
- Import of the old history log (kept in the JSON file).
- Stock counts (inventory sessions), draft documents, purchase orders, camera barcode scanning.
- Multi-company use and warehouse-level user restrictions.
- AI features: only after the core inventory has been used for a while and proven reliable.

## 13. Retired: `manga-inventory/` (ANSEL Skladi)

Decision: the WMS is the system to keep. `manga-inventory/` (Node 22 with SQLite) was removed from the
repository. Its code is not lost: it is in git history, at commit `1a5d694` and earlier. To look at it or restore
it, run `git checkout 1a5d694 -- manga-inventory`.

Before you switch off a running ANSEL Skladi server, check its data. Its database (`data/inventory.db`, or the
file set in `DB_PATH`) lives on the host where it runs and is not in this repository. The WMS import reads only
the artifact backup JSON, not that database. If that server holds live stock, export or copy the database first
and ask for an importer for it before the server is stopped.
