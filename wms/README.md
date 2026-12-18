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
mobile/               Android and iOS apps (Capacitor): packages app/ into the native projects, see section 14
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

There are two ways to connect the app to your Supabase project:

- **Asked on first open (web, Android and iOS):** leave the placeholders in `app/js/config.js`. The app shows a
  setup screen and asks for the Project URL and the anon key. They are kept on that device only (in the
  browser's or the app's local storage). Afterwards the sign-in screen has a "Server sozlamalari" button.
- **Built in (web only):** set `supabaseUrl` (Project URL) and `supabaseAnonKey` (anon public key) in
  `app/js/config.js`. Keep `realtime: true` (live stock updates; Supabase Realtime is on by default).

The app accepts only the anon (public) key: a legacy `eyJ…` anon key or an `sb_publishable_…` key. It refuses a
secret or `service_role` key when it is typed, and it ignores one found in storage. Never put a server-only key
in the app; it bypasses row level security for everyone who has the app.

Then run `node scripts/check-secrets.mjs`. It must print `OK`. It fails on a server-only key, a database
password, a private key, or a token with a privileged role anywhere in `app/`. A line that names the server-only
role in order to refuse it is marked `check-secrets:allow`; real key values are never allowed.

## 6. Host the static files (HTTPS required)

- **Netlify or Cloudflare Pages:** publish the `app/` folder with no build command. These hosts apply
  `app/_headers` (Content-Security-Policy and other headers) automatically.
- **Any other host:** it must send the same headers as `app/_headers`, at least the
  `Content-Security-Policy`. Check with `curl -I https://<your-address>/`.
- Staff can open the address on phones and tablets and add it to the home screen (manifest included).
- The `connect-src` directive allows `https:` and `wss:`, not only `*.supabase.co`, so a Supabase project on a
  custom domain works. The server a user connects to is the one they type on the setup screen; the anon key
  is sent only there.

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
- [ ] Connection set: either `app/js/config.js` has the project values (web), or each user enters them on first
      open (web, Android and iOS). `node scripts/check-secrets.mjs` prints OK.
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
cd tests/e2e && npm install && node run.mjs            # 46 checks: real app in Chromium, test gateway, API security
cd tests/e2e && APP_DIR=<folder> node run.mjs          # the same checks against another copy, e.g. mobile/www
cd tests/e2e && HEADERS_FILE=<file> node run.mjs       # use other server headers; an empty file = only the CSP in index.html
cd tests/e2e && node import-test.mjs                   # 10 checks: artifact import, chunks, repeat safety
cd tests/e2e && node backup-roundtrip.mjs              # 4 checks: backup.sh and restore.sh round trip
node scripts/check-secrets.mjs                         # no secrets in app/
```

The database tests use `PGHOST`, `PGPORT` and `PGUSER` (defaults in the scripts). `tests/e2e` starts a fresh
database and a **test-only** gateway that imitates the Supabase HTTP API for the parts the app uses. Never
deploy the gateway; it is not part of the app. The first-launch connection checks run against a gateway that
serves the app's own `config.js` (the test gateway otherwise replaces it).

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
- First launch: the setup screen asks for the URL and the anon key; plain http on a public host is refused; a
  secret (`service_role`) key is refused and never stored, even when planted in storage; saved values reopen
  in "Server sozlamalari"; the Realtime choice is kept.
- The same 46 checks pass against the web copy packaged into the apps (`mobile/www`), and with only the CSP inside
  `index.html` (no server headers), which is the case inside the apps.
- Android back button: a stand-in for the Capacitor App plugin closes the menu, returns to the dashboard, then leaves.
- Artifact import and the backup round trip (see section 10).
- Android: the release APK builds with Capacitor 8 (target SDK 36), is signed with the same key as version 1.0.0
  (APK signature v2 verified), and asks only for the Internet permission. Its web files are identical to `mobile/www`,
  which is generated from `app/`.

**Not tested here (check these on your real project):**
- A real Supabase project. The build environment cannot reach one. In particular: Supabase Auth itself
  (sign-up switch, confirmation e-mail, password rules), PostgREST itself (the test gateway implements the
  subset the app uses; error bodies could differ in small ways), Realtime (the tests run with realtime off),
  and the security headers on your hosting.
- Restore into a Supabase project (see section 8).
- Real barcode scanners and the camera. A keyboard-type scanner types into the barcode field; this was not
  tested with a device.
- The apps on a real phone or tablet. The build machine has no hardware virtualisation (no emulator), so the APK
  was built and checked, but never started. Not tested: the hardware back button, the status bar and home
  indicator spacing, the keyboard, and the WebView on different Android versions.
- The iOS app. There is no Mac here, so the iOS project was generated and checked but never compiled, signed or run.
  Expect small Xcode issues on the first build (signing, bundle identifier); section 14 lists the steps.
- The publishable key format (`sb_publishable_…`) with the bundled supabase-js 2.120.1. Use the legacy anon key
  if the sign-in fails with a publishable key, and report it.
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

## 14. Mobile apps: Android and iOS

`mobile/` is a Capacitor project. Capacitor packages the web app (`app/`) into a native Android app and a native
iOS app, so both platforms run the same code. `mobile/www/` is generated from `app/` on every build; never edit it.
Each app contains its own copy of the web app: a change in `app/` reaches the phones only with a new app build.

One build works with any Supabase project: each phone asks once for the project URL and the anon key (section 5).

**Identity, keep these:** the bundle/application ID is `uz.anseluz.ombor` on both platforms and the name is
"ANSEL Ombor". Sign every Android release with the same key: phones can only update an app signed with the same
key. Version 1.0.1 has `versionCode` 2 on Android; raise the version for every new build.

**Upgrading from version 1.0.0 (the first APK):** the app now runs on a different internal address, so the saved
server settings and sign-in are not carried over. Each user enters the URL and anon key once and signs in again.

### Android (APK)

Needs JDK 21 (or 17 and newer), the Android SDK with platform 36 and build-tools 36.0.0, Node 22 or newer, and
internet access.

```
cd wms/mobile
bash scripts/build-android.sh     # npm install, secret scan, copy the web app, cap sync, gradlew assembleRelease
```

Output: `mobile/android/app/build/outputs/apk/release/app-release.apk`. If the SDK is not found, set `ANDROID_HOME`
or put `sdk.dir=...` in `android/local.properties`.

**Signing key.** Without a key the APK is unsigned and cannot be installed. The key that signed version 1.0.0 must be
used for every later version. To create a new key (only if none exists yet), outside git:

```
keytool -genkeypair -keystore ansel-release.jks -storetype PKCS12 -alias ansel-ombor \
        -keyalg RSA -keysize 2048 -validity 10000
```

Then set `ANSEL_KEYSTORE` (path to the .jks), `ANSEL_KEYSTORE_PASSWORD`, `ANSEL_KEY_ALIAS` and `ANSEL_KEY_PASSWORD`,
or put `storeFile`, `storePassword`, `keyAlias` and `keyPassword` in `android/keystore.properties`. Both are ignored by
git. Keep the .jks and its password in a password manager and in one other safe place. If the key is lost, the team
must uninstall the app before a new version can be installed.

**On each phone:** install the APK (allow installs from the app you open it with), open "ANSEL Ombor", enter the
project URL (`https://<project-ref>.supabase.co`) and the anon key, then sign in with the account the administrator
created.

### iOS (iPhone and iPad)

Needs a Mac with the current Xcode and, for installing on other people's phones, an Apple Developer Program
membership. The iOS project is in `mobile/ios/App` and uses Swift Package Manager (no CocoaPods).

```
cd wms/mobile
npm install
npm run sync            # copies the web app and the plugins into the iOS project
npx cap open ios        # opens App.xcodeproj in Xcode
```

In Xcode: select the App target → Signing & Capabilities → choose your Team. If `uz.anseluz.ombor` is already taken
in your Apple account, change the bundle identifier in Xcode and the `appId` in `mobile/capacitor.config.json`, then
run `npm run sync` again. Run on a device with ⌘R first.

Ways to give the app to the team (choose one):
- **TestFlight (recommended):** Product → Archive → Distribute App → TestFlight. Internal testers (up to 100) must be
  members of your App Store Connect team; internal testing does not need App Review.
- **Ad Hoc:** add each iPhone's or iPad's UDID to the developer portal (up to 100 devices) and distribute an
  Ad Hoc build. No App Review.
- **Without an Apple account:** open the HTTPS address of the web app (section 6) in Safari, then Share → Add to Home
  Screen. This uses the same app and data, with an icon on the home screen, but it is not a store app.

Each upload needs a higher build number (`CURRENT_PROJECT_VERSION`); set the version (`MARKETING_VERSION`) to 1.0.1
for this release. If App Store Connect reports a missing privacy manifest, add a `PrivacyInfo.xcprivacy` file in
Xcode (the Capacitor packages provide their own).

### Icons and splash screens

`mobile/scripts/make-icons.py` creates all launcher icons, splash screens and the iOS app icon (1024 px, no
transparency) from `app/logo.png`. Run `python3 mobile/scripts/make-icons.py` after changing the logo, then sync.

### Updating

- **Android:** raise `versionCode` and `versionName` in `mobile/android/app/build.gradle`, run `build-android.sh`,
  and install over the old version.
- **iOS:** raise `CURRENT_PROJECT_VERSION` in Xcode, archive, and upload.
- **Web (for the Add to Home Screen route):** publish `app/` as in section 6.

### Behaviour on the phone

- Android back button: closes an open dialog or the menu, then goes to the dashboard, then leaves the app.
- Status bar, notch and home indicator: the app reads the safe-area insets and keeps the top bar and the content clear
  of them. This was written for both platforms but not yet checked on a device.

### Not in the apps yet

Camera barcode scanning (use a keyboard-type scanner, or type the code), offline work (the apps need the internet to
reach Supabase), push notifications, and publishing to Google Play or the App Store (store listings and screenshots).
