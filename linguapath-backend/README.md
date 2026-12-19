# LinguaPath backend

Supabase (PostgreSQL) backend for the Android app: player accounts, energy and VIP,
the worldwide ranking, and the administrator's panel. The app talks to it only through
PostgREST RPC functions. No table is readable or writable directly by a client.

## Accounts

- **Learners** are created automatically on the first launch (`ensure_player`). No login,
  no email, no phone. The app keeps a random 32-byte device secret (the *token*) in
  encrypted storage; the server stores only its SHA-256 hash.
- **The administrator** is one Supabase Auth user (email and password), listed in
  `admin_users`. Every admin function checks that first. The app's anon key and any
  learner's token cannot call admin functions.

## Energy and VIP

| Rule | Value |
|---|---|
| Energy for a new player | 45 |
| Daily refill | back to 45 once per day (Asia/Tashkent); never lowers a higher value |
| Starting a lesson | costs 15 energy (`start_lesson`) |
| One AI tutor message | costs 5 energy (`spend_ai_message`) |
| VIP (`vip_until` in the future) | no energy cost, unlimited AI tutor |
| Results | credited only for lessons that were started (an attempt exists), so XP needs the energy paid |

The server computes everything. The app only asks before a lesson or an AI message and
shows the answer.

XP per lesson, also computed on the server: `10 + 2 × correct + 5 if perfect`, where
`correct = ceil(accuracy × exercise_total / 100)`. Only the best accuracy per lesson counts.

## RPC functions

Learner functions (granted to `anon` and `authenticated`, identified by the device token):

| Function | Arguments | Purpose |
|---|---|---|
| `ensure_player` | `p_token` | Create the player if needed; returns profile, energy, VIP. Called on every launch. |
| `my_profile` | `p_token` | Profile, energy, VIP, rank. |
| `upsert_player` | `p_token`, `p_nickname` | Change the nickname. Errors: `invalid_nickname`, `reserved_nickname`, `nickname_taken`. |
| `start_lesson` | `p_token`, `p_lesson_key` | Charge 15 energy (VIP free) and record the attempt. Errors: `not_enough_energy`, `unknown_lesson`. |
| `spend_ai_message` | `p_token` | Charge 5 energy (VIP free). Error: `not_enough_energy`. |
| `submit_results` | `p_token`, `p_results` (`[{"k","a"}]`, max 500) | Send best accuracy per lesson. |
| `leaderboard` | `p_limit` (1–100) | Top players and world totals. Read-only, no personal data. |
| `report_player` | `p_token`, `p_nickname`, `p_reason` | Report `spam`, `offensive_name` or `impersonation`. |
| `delete_player` | `p_token` | Delete the player, its results and reports against it. |

Administrator functions (granted to `authenticated` only; the app sends the admin's session token):

| Function | Arguments | Purpose |
|---|---|---|
| `admin_list_players` | `p_search`, `p_limit`, `p_offset` | Every player: nickname, XP, energy, VIP end, report count. Never the token. |
| `admin_grant_vip` | `p_player_id`, `p_days` (1–3650) | Add days of VIP (extends an active period). |
| `admin_revoke_vip` | `p_player_id` | Remove VIP now. |
| `admin_list_reports` | `p_limit` | Reports with both nicknames, newest first. |

Every function returns `jsonb` with `ok` and, on failure, `error`.

## Files

- `supabase/migrations/20261219100000_global_leaderboard.sql` — players, results, reports, leaderboard RPCs.
- `supabase/migrations/20261219100100_course_lessons_seed.sql` — generated; 288 rows (en/de/ru × 6 levels × (5 units × 3 lessons incl. checkpoint + 1 level exam)).
- `supabase/migrations/20261220100000_accounts_energy_vip.sql` — accounts, energy, VIP, lesson attempts, administrator.
- `scripts/gen-course-lessons.mjs` — regenerates the seed from `../linguapath-android/app/src/main/assets/courses/<lang>/{a1..c2}.json`.
- `supabase/functions/tutor/index.ts` — AI tutor edge function; holds the model key server-side and charges energy before each call.
- `scripts/test-db.sh` — creates a throwaway database, adds a minimal `auth` stand-in, applies the migrations in order, runs both test files, drops the database.
- `tests/leaderboard.test.sql` — validation, XP math, best-result rule, ranking, reports, token storage, deletion, anon denial.
- `tests/economy.test.sql` — registration, 15/5 energy costs, daily refill, results need a started lesson, VIP grant/revoke/expiry, admin-only access, token never shown to the admin.

## Set up a Supabase project

1. Create the project (the app's region should be close to your learners).
2. Apply the migrations in filename order. With the Supabase CLI from a linked project:
   `supabase db push`. Or paste each file into the SQL editor, in order.
3. **Turn off public sign-up.** Authentication → Sign In / Providers → Email → disable
   "Allow new users to sign up". Otherwise anyone could create an account that is an admin candidate.
   (Admin rights still need the row in `admin_users` below, but keep sign-up closed anyway.)
4. **Create the administrator account.** Authentication → Users → Add user → Create new user.
   Enter your email and a strong password, and tick "Auto Confirm User".
5. **Make it an administrator.** In the SQL editor, with your own email:

   ```sql
   insert into public.admin_users (user_id)
   select id from auth.users where email = 'YOUR-EMAIL@example.com';
   ```

   Keep this email out of git and out of any public page.
6. Put the project URL and the **anon (publishable) key** in the app's
   `linguapath-android/local.properties` (not committed):

   ```properties
   supabase.url=https://<project-ref>.supabase.co
   supabase.anonKey=<anon key>
   ```

   Never put the `service_role` key, the database password, or the admin password in the app.

### Using the admin panel

In the app: **Profile → tap the version line 7 times** → sign in with the admin email and
password. You can then search players, give VIP for 7 or 30 days, remove VIP, and read reports.
The app keeps the session encrypted; the password is not stored.

## Run the database tests

Needs a local PostgreSQL 16+ server and `psql`.

```bash
cd linguapath-backend
LP_DATABASE_URL="postgresql:///postgres" bash scripts/test-db.sh
```

The script creates the `anon` and `authenticated` roles if missing, and a stand-in for
`auth.users` and `auth.uid()` in the test database only. Expected last lines:
`ALL LEADERBOARD CHECKS PASSED` and `ALL ECONOMY CHECKS PASSED`.

## AI tutor (edge function)

The app calls `supabase/functions/tutor`. The model key lives only on the server, so the app
never asks the user for a key.

1. Set the secret (never commit it):

   ```bash
   supabase secrets set ANTHROPIC_API_KEY=<key>
   ```

2. Deploy. JWT checking stays on; the app sends the project's anon key, which is a valid JWT.

   ```bash
   supabase functions deploy tutor
   ```

Each request: check the body → `ensure_player` → `spend_ai_message` (5 energy, free for VIP) →
model call. Energy is charged before the model runs. If the model call then fails, that
5 energy is not refunded; there is no refund RPC yet.

| Status | `error` | Meaning |
|---|---|---|
| 400 | `invalid_request` | Body fails the checks (token length, model name, system ≤ 8000 chars, 1–30 turns ≤ 4000 chars, last turn from the user) |
| 402 | `not_enough_energy` | Returns `energy` and `cost` |
| 403 | `invalid_token` / `not_registered` | Token rejected |
| 503 | `unavailable` | Secret missing, or the model call failed |

## Regenerate the course seed

Run this whenever lessons or exercises in the app's course JSON change:

```bash
node scripts/gen-course-lessons.mjs
```

Then add a new migration (never edit an applied one) that upserts the new rows.

## Known limits

- **Energy can be reset by starting over.** A new install, a cleared app, or a deleted
  player creates a new device token and a new 45-energy player. The server can only limit
  what one account does. Stronger identity (Google sign-in with Play Integrity checks) is
  the next step if this is abused.
- **Lessons and the AI tutor need the internet**, because energy is counted on the server.
  Offline learners see a message instead of the lesson. Lesson content itself is still stored
  on the phone.
- **No rate limiting yet.** A determined user can script RPC calls. The server bounds the
  damage: lesson keys must exist, results need a started lesson, accuracy is 0–100, and
  XP has a fixed maximum per lesson.
- **Results need a started lesson, not one start per result.** A single paid start allows
  sending results for that lesson again; XP can still grow only up to the lesson's maximum.
- **Payments are not connected yet.** VIP is granted by the administrator. Google Play
  subscriptions need a Play Console product and server-side purchase verification; that is a
  separate step.
- **Nicknames are public** and unique ignoring case. Reports are stored for review in the
  admin panel; there is no block feature yet.

## Google Play notes

- Data safety: the app sends a random device token, a nickname (default `user_…` until
  changed), per-lesson accuracy, energy and VIP status, and AI-tutor requests to Anthropic
  with the user's own key. Declare these as account and in-app activity data, used for app
  functionality, and say that they can be deleted in the app.
- Account deletion: "Delete my ranking data" in Profile calls `delete_player`. Lesson progress
  on the phone is removed by clearing the app's data or uninstalling it.
- User-generated content: nicknames are public. Keep the report reasons and the review
  process in your store listing.
