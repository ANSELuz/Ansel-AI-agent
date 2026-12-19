#!/usr/bin/env bash
# Applies every migration to a fresh database and runs the behaviour tests.
# Needs a PostgreSQL server (Supabase CLI: `supabase db start`, or any local Postgres 15+).
#   LP_DATABASE_URL=postgresql://postgres@localhost:5432/postgres scripts/test-db.sh
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
admin_url="${LP_DATABASE_URL:-postgresql://postgres@localhost:5432/postgres}"
db="lp_test_$$"
base="${admin_url%/*}"
trap 'psql "$admin_url" -qc "drop database if exists $db" >/dev/null 2>&1 || true' EXIT

psql "$admin_url" -v ON_ERROR_STOP=1 -qc "create database $db"
url="$base/$db"

# Roles that Supabase provides out of the box.
psql "$url" -v ON_ERROR_STOP=1 -q <<'SQL'
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
end $$;
grant usage on schema public to anon, authenticated;

-- Stand-in for Supabase Auth: auth.users and auth.uid() read the request's JWT claims.
-- Only this throwaway test database gets it; on Supabase the real auth schema exists.
create schema if not exists auth;
create table if not exists auth.users (id uuid primary key, email text);
create or replace function auth.uid() returns uuid
language sql stable
as $$ select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid $$;
grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to public;
SQL

for file in "$here"/supabase/migrations/*.sql; do
  echo "migrate: $(basename "$file")"
  psql "$url" -v ON_ERROR_STOP=1 -q -f "$file"
done

echo "test: leaderboard"
psql "$url" -v ON_ERROR_STOP=1 -f "$here/tests/leaderboard.test.sql"

echo "test: economy"
psql "$url" -v ON_ERROR_STOP=1 -f "$here/tests/economy.test.sql"
