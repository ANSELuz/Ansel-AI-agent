# LinguaPath backend (global leaderboard)

Supabase (PostgreSQL) backend for the worldwide ranking in the Android app.
The app talks to it only through PostgREST RPC functions. No table is readable
or writable directly by the client.

## What it stores

| Table | Purpose |
|---|---|
| `course_lessons` | Valid lesson keys (`<lang>/<lessonId>`) and their exercise count. Seeded from the app's course assets. |
| `players` | Nickname, server-computed XP and lessons count. Only a SHA-256 hash of the device token is stored. |
| `player_lessons` | Best accuracy (0–100) per player and lesson. |
| `player_reports` | Reports against a nickname (spam, offensive name, impersonation). |

No email, phone number, or real name is collected.

XP is calculated on the server, never on the device:

- per lesson: `10 + 2 × correct + 5 if accuracy = 100`
- `correct = ceil(accuracy × exercise_total / 100)`, where `exercise_total` comes from `course_lessons`
- only the best accuracy per lesson counts; a worse retry does not reduce XP

## RPC functions

All are `security definer`, granted to `anon` and `authenticated`, and return
`jsonb` with `ok` and, on failure, `error`.

| Function | Arguments | Notes |
|---|---|---|
| `upsert_player` | `p_token`, `p_nickname` | Register or rename. Errors: `invalid_token`, `invalid_nickname`, `reserved_nickname`, `nickname_taken`. |
| `submit_results` | `p_token`, `p_results` (`[{"k","a"}]`, max 500) | Returns `accepted`, `rejected`, new totals and rank. |
| `my_profile` | `p_token` | Nickname, XP, lessons, rank. |
| `leaderboard` | `p_limit` (1–100, default 100) | Top players plus world stats (`players`, `total_xp`, `lessons_completed`). Only players with XP > 0 are listed. |
| `report_player` | `p_token`, `p_nickname`, `p_reason` (`spam`, `offensive_name`, `impersonation`) | Duplicate reports from the same reporter are accepted silently. |
| `delete_player` | `p_token` | Deletes the ranking profile and all its rows (in-app "leave the ranking"). |

The device token is 32 random bytes, generated on the device and kept in
EncryptedSharedPreferences. The server stores only its hash, so a leaked
database cannot be used to act as a player.

## Files

- `supabase/migrations/20261219100000_global_leaderboard.sql` — schema, RLS (enabled, no policies), helper functions, RPCs, grants.
- `supabase/migrations/20261219100100_course_lessons_seed.sql` — generated; 72 lessons (en/de/ru × 24).
- `scripts/gen-course-lessons.mjs` — regenerates the seed from `../linguapath-android/app/src/main/assets/courses/<lang>/{a1..c2}.json`.
- `scripts/test-db.sh` — creates a throwaway database, applies the migrations in order, runs `tests/leaderboard.test.sql`, drops the database.
- `tests/leaderboard.test.sql` — checks for validation, XP math, best-result rule, ranking order, reports, token storage, deletion, and that direct table reads are denied to `anon`.

## Apply to a Supabase project

Apply the migrations in filename order. With the Supabase CLI, from a linked project:

```bash
supabase db push
```

Or paste each file into the SQL editor, in order: first `20261219100000_…`, then `20261219100100_…`.

Then give the Android app the project URL and the **anon (publishable) key**:

```properties
# linguapath-android/local.properties  (not committed)
supabase.url=https://<project-ref>.supabase.co
supabase.anonKey=<anon key>
```

The app shows the ranking only when both values are set; otherwise the ranking
section says it is not configured yet and nothing else changes. Never put the
`service_role` key in the app.

## Run the database tests

Needs a local PostgreSQL 16+ server and `psql`.

```bash
cd linguapath-backend
LP_DATABASE_URL="postgresql:///postgres" bash scripts/test-db.sh
```

The script creates the `anon` and `authenticated` roles if missing. Expected
last line: `ALL LEADERBOARD CHECKS PASSED`.

## Regenerate the course seed

Run this whenever lessons or exercises in the app's course JSON change:

```bash
node scripts/gen-course-lessons.mjs
```

Then add a new migration (do not edit an applied one) containing the new
upsert, or re-run the seed file on a fresh database.

## Known limits

- **No rate limiting yet.** A determined user can script RPC calls. The server
  bounds the damage: lesson keys must exist, accuracy must be 0–100, a lesson
  can give only its fixed maximum XP, and up to 500 results are accepted per
  call. Add rate limiting in Supabase (Edge Function or a gateway) before a
  large launch if abuse appears.
- **Token loss = lost ranking profile.** Reinstalling the app or clearing its
  data removes the token. Lessons stay local, but the server profile cannot be
  reclaimed. There is no account login in this version.
- **Nicknames are unique case-insensitively**, and are public user content.
  Reporting and in-app deletion are provided for moderation.
- **Reports are stored but not reviewed by any tool.** Review them in the
  Supabase table editor (`player_reports`) or add a dashboard query.

## Google Play notes

- Data safety: the app sends a random device token, a chosen nickname, and
  per-lesson accuracy/XP to Supabase. Nothing else leaves the device for the
  ranking. Declare these as user-generated content and "display name" data,
  and state that they are optional and can be deleted in-app.
- User-generated content policy: nicknames are public. The app has a report
  button on each player and a "Leave the ranking" option in Profile. There is
  no block feature yet. Describe the report path and how reports are reviewed
  in your store listing.
- Account deletion: the ranking profile is deleted in-app via `delete_player`.
  Lesson progress is local and is removed by uninstalling the app or clearing
  its data.
