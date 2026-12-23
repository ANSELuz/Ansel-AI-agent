#!/usr/bin/env bash
# Builds a fresh database from the migrations, then runs the SQL and concurrency tests.
# Needs psql and a superuser connection through the usual PG* variables (PGHOST, PGPORT, PGUSER).
# Set WMS_KEEP_DB=1 to keep the test database for inspection.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WMS_DIR="$(cd "$HERE/../.." && pwd)"
DB="wms_test_$(date +%s)_$RANDOM"

cleanup() {
  if [ "${WMS_KEEP_DB:-0}" != "1" ]; then
    psql -d postgres -X -q -c "drop database if exists \"$DB\" with (force)" >/dev/null 2>&1 || true
  fi
}
trap cleanup EXIT

run() { psql -d "$DB" -X -q -v ON_ERROR_STOP=1 -f "$1"; }

psql -d postgres -X -q -v ON_ERROR_STOP=1 -c "create database \"$DB\""

echo "== supabase shim"
run "$HERE/00_supabase_shim.sql"

echo "== migrations"
for f in "$WMS_DIR"/supabase/migrations/*.sql; do
  echo "   $(basename "$f")"
  run "$f"
done

echo "== sql tests"
run "$HERE/10_security_and_posting.sql"
run "$HERE/11_analytics.sql"
run "$HERE/12_workspace.sql"
run "$HERE/13_starting_warehouses.sql"
run "$HERE/14_stock_restore.sql"
run "$HERE/15_qr_value.sql"
run "$HERE/16_server_usage.sql"
run "$HERE/17_stock_places_paging.sql"
run "$HERE/18_qr_correct.sql"
run "$HERE/19_product_remove.sql"

echo "== concurrency"
"$HERE/20_concurrency.sh" "$DB"

echo "ALL SQL TESTS PASSED ($DB)"
