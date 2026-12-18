#!/usr/bin/env bash
# Restores a dump made by backup.sh into an EMPTY target: refuses if the target already has public tables.
# Nothing is dropped. Restore into a NEW Supabase project (migrations applied, no data) first, check it, then
# point the app at it. The steps are in wms/README.md, section Backups and recovery.
#
#   DATABASE_URL='postgresql://...' scripts/restore.sh backups/wms-<stamp>.dump
set -euo pipefail
: "${DATABASE_URL:?Set DATABASE_URL of the TARGET database (it must be empty)}"
dump="${1:?usage: restore.sh <file.dump>}"
[ -f "$dump" ] || { echo "no such file: $dump" >&2; exit 1; }

# 1. The checksum written by backup.sh must match.
if [ -f "$dump.sha256" ]; then
  if command -v sha256sum > /dev/null; then
    (cd "$(dirname "$dump")" && sha256sum -c "$(basename "$dump").sha256")
  else
    (cd "$(dirname "$dump")" && shasum -a 256 -c "$(basename "$dump").sha256")
  fi
else
  echo "warning: no checksum file next to the dump; continuing" >&2
fi

# 2. Only an empty target.
tables="$(psql "$DATABASE_URL" -X -A -t -c "select count(*) from information_schema.tables where table_schema = 'public'")"
if [ "$tables" != "0" ]; then
  echo "refusing: the target already has $tables table(s) in schema public. Restore only into an empty target." >&2
  exit 1
fi

# 3. Restore in one transaction: either everything is restored or nothing is.
#    The public schema already exists in a new database (PostgreSQL 15+ and Supabase), so its CREATE statements are
#    left out of the restore list. Every other statement still has to succeed.
toc="$(mktemp)"
trap 'rm -f "$toc"' EXIT
pg_restore --list "$dump" | grep -v -E ' SCHEMA - public | COMMENT - SCHEMA public ' > "$toc"
pg_restore --no-owner --no-privileges --single-transaction --exit-on-error --use-list="$toc" --dbname="$DATABASE_URL" "$dump"

# 4. The stock must match the ledger (expected mismatches: 0).
here="$(cd "$(dirname "$0")" && pwd)"
mismatches="$(psql "$DATABASE_URL" -X -A -t -f "$here/sql/integrity-check.sql")"
echo "restored. stock mismatches between balances and ledger: $mismatches (expected 0)"
[ "$mismatches" = "0" ] || { echo "do not use this copy until the mismatches are explained" >&2; exit 2; }
