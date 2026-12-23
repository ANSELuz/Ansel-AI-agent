#!/usr/bin/env bash
# Checks supabase/CATCH-UP-ALL.sql on databases at different versions:
#   fresh (nothing yet), old (migrations 0001-0006), partly (0001-0007), before storage (0001-0010),
#   before the capacity fix (0001-0011), before the label correction (0001-0013), before removing products (0001-0014).
# For each: the file runs without error, runs a second time without error, does not change any row, and leaves
# every table, view and function the app uses in place.
# Needs psql and a superuser connection through PGHOST, PGPORT, PGUSER (the same as run.sh).
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WMS_DIR="$(cd "$HERE/../.." && pwd)"
CATCH="$WMS_DIR/supabase/CATCH-UP-ALL.sql"
fails=0

check() { if [ "$2" = "ok" ]; then echo "PASS  $1"; else echo "FAIL  $1: $2"; fails=$((fails+1)); fi; }

checksum() {
  psql -d "$1" -X -tA -q -c "select md5(coalesce(string_agg(x, '|' order by x), '')) from (
    select 'products:'||t::text as x from public.products t union all
    select 'stock:'||t::text from public.stock_balances t union all
    select 'warehouses:'||t::text from public.warehouses t union all
    select 'locations:'||t::text from public.locations t union all
    select 'units:'||t::text from public.units t) q" 2>/dev/null
}

scenario() {   # name, last migration number ("none" for an empty project)
  local name="$1" last="$2" db rc out sums
  db="catch_up_$(date +%s)_$RANDOM"
  psql -d postgres -X -q -v ON_ERROR_STOP=1 -c "create database \"$db\"" >/dev/null || { check "$name" "cannot create database"; return; }
  # Every Supabase project has the auth schema and roles; the shim supplies them for the test database.
  psql -d "$db" -X -q -v ON_ERROR_STOP=1 -f "$WMS_DIR/tests/sql/00_supabase_shim.sql" >/dev/null || { check "$name" "shim failed"; return; }
  if [ "$last" != "none" ]; then
    for f in "$WMS_DIR"/supabase/migrations/*.sql; do
      n=$((10#$(basename "$f" | cut -c1-4)))
      [ "$n" -le $((10#$last)) ] || continue
      psql -d "$db" -X -q -v ON_ERROR_STOP=1 -f "$f" >/dev/null 2>&1 || { check "$name" "migration $(basename "$f") failed"; psql -d postgres -X -q -c "drop database \"$db\" with (force)" >/dev/null 2>&1; return; }
    done
    psql -d "$db" -X -q -v ON_ERROR_STOP=1 -c "
      insert into public.warehouses (code, name, active) values ('SAMPLE-W', 'Namuna', true) on conflict do nothing;
      insert into public.locations (warehouse_id, code, name) select id, 'A-01', 'Javon 1' from public.warehouses where code='SAMPLE-W' on conflict do nothing;
      insert into public.products (sku, name, unit_code, cost_price, sale_price) values ('SMP-1', 'Namuna tovar', 'dona', 1500, 2000) on conflict do nothing;" >/dev/null 2>&1
  fi
  sums=$(checksum "$db")
  out=$(psql -d "$db" -X -q -v ON_ERROR_STOP=1 -f "$CATCH" 2>&1); rc=$?
  check "$name: first run" $([ $rc -eq 0 ] && echo ok || echo "$(echo "$out" | grep -v 'already in place\|NOTICE' | head -n 3)")
  out=$(psql -d "$db" -X -q -v ON_ERROR_STOP=1 -f "$CATCH" 2>&1); rc=$?
  check "$name: second run" $([ $rc -eq 0 ] && echo ok || echo "$out" | head -n 3)
  if [ "$last" != "none" ]; then
    check "$name: rows unchanged" $([ "$sums" = "$(checksum "$db")" ] && echo ok || echo "data changed")
  fi
  local missing=""
  for t in products locations v_stock warehouses v_transactions units qr_tags categories stock_snapshots v_documents profiles product_photos partners exchange_rates activity_log stock_balances stock_transactions stock_documents qr_tag_events server_settings; do
    [ "$(psql -d "$db" -X -tA -q -c "select to_regclass('public.$t') is not null")" = "t" ] || missing="$missing $t"
  done
  for f in remove_product correct_qr_tag set_product_photo save_product save_location post_stock_document write_off_qr_tag update_qr_tag stock_value_by_warehouse stock_analytics set_usd_rate save_warehouse save_unit save_stock_snapshot save_partner save_category restore_stock_snapshot qr_tag_lookup preview_stock_restore move_qr_tag delete_qr_tag create_qr_tag check_stock_integrity admin_set_profile server_usage set_server_plan; do
    [ "$(psql -d "$db" -X -tA -q -c "select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='$f'")" -ge 1 ] || missing="$missing $f()"
  done
  check "$name: app objects present" $([ -z "$missing" ] && echo ok || echo "missing:$missing")
  psql -d postgres -X -q -c "drop database \"$db\" with (force)" >/dev/null 2>&1
}

scenario "fresh project" none
scenario "project with 0001-0006" 6
scenario "project with 0001-0007" 7
scenario "project with 0001-0010" 10
scenario "project with 0001-0011" 11
scenario "project with 0001-0012" 12
scenario "project with 0001-0013" 13
scenario "project with 0001-0014" 14
echo "catch-up checks: $fails failing"
[ $fails -eq 0 ]
