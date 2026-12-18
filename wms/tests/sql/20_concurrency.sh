#!/usr/bin/env bash
# Concurrency checks against a real PostgreSQL. Two database sessions race:
#   1. two dispatches for the last units of a product: exactly one may succeed;
#   2. two requests with the same idempotency key: the document is posted once.
# Usage: 20_concurrency.sh <database name>   (PGHOST / PGPORT / PGUSER as needed for psql)
set -euo pipefail

DB="${1:?database name required}"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

q() { psql -d "$DB" -X -q -t -A -v ON_ERROR_STOP=1 "$@"; }

# ---- setup: an operator, a product with 5 units at one location (superuser, bypasses RLS) ----
OP=$(q -c "select gen_random_uuid()")
q -c "insert into auth.users (id, email) values ('$OP', 'race-$OP@test.uz')"
q -c "update public.profiles set role = 'operator', active = true, full_name = 'Race Operator' where id = '$OP'"
WH=$(q -c "insert into public.warehouses (code, name) values ('RACE-' || upper(substr(md5(random()::text), 1, 6)), 'Poyga') returning id")
LOC=$(q -c "insert into public.locations (warehouse_id, code) values ('$WH', 'R-01') returning id")
PRD=$(q -c "insert into public.products (sku, name, unit_code) values ('RACE-' || upper(substr(md5(random()::text), 1, 6)), 'Poyga tovari', 'dona') returning id")
# opening stock goes through the posting function, so the ledger knows about it
K0=$(q -c "select gen_random_uuid()")
q -c "begin;
select set_config('request.jwt.claims', json_build_object('sub', '$OP', 'role', 'authenticated')::text, true);
set local role authenticated;
select public.post_stock_document('receipt', '$K0', jsonb_build_array(jsonb_build_object('product_id', '$PRD', 'location_id', '$LOC', 'qty', 5)));
commit;" >/dev/null

line="jsonb_build_array(jsonb_build_object('product_id', '$PRD', 'location_id', '$LOC', 'qty', 5))"

session() {  # session <key> <doc type> <lines expression> <pause before commit, seconds>
  cat <<SQL
begin;
select set_config('request.jwt.claims', json_build_object('sub', '$OP', 'role', 'authenticated')::text, true);
set local role authenticated;
select public.post_stock_document('$2', '$1', $3, null, 'RACE', '');
select pg_sleep($4);
commit;
SQL
}

# ---- test 1: two dispatches for the same 5 units ----
K1=$(q -c "select gen_random_uuid()"); K2=$(q -c "select gen_random_uuid()")
session "$K1" dispatch "$line" 2 | psql -d "$DB" -X -q -v ON_ERROR_STOP=1 >"$WORK/a.out" 2>&1 &
PA=$!
sleep 0.5
set +e
session "$K2" dispatch "$line" 0 | psql -d "$DB" -X -q -v ON_ERROR_STOP=1 >"$WORK/b.out" 2>&1
RB=$?
wait $PA; RA=$?
set -e
echo "dispatch A exit=$RA, dispatch B exit=$RB"
[ "$RA" -eq 0 ] || { echo "FAIL: first dispatch should succeed"; cat "$WORK/a.out"; exit 1; }
[ "$RB" -ne 0 ] || { echo "FAIL: second dispatch should fail"; cat "$WORK/b.out"; exit 1; }
grep -q "insufficient_stock" "$WORK/b.out" || { echo "FAIL: second dispatch error should be insufficient_stock"; cat "$WORK/b.out"; exit 1; }
BAL=$(q -c "select qty from public.stock_balances where product_id = '$PRD' and location_id = '$LOC'")
[ "$BAL" = "0.000" ] || { echo "FAIL: balance should be 0, got $BAL"; exit 1; }
DOCS=$(q -c "select count(*) from public.stock_documents where doc_type = 'dispatch' and created_by = '$OP' and reference = 'RACE'")
[ "$DOCS" = "1" ] || { echo "FAIL: exactly one dispatch document expected, got $DOCS"; exit 1; }
echo "PASS: simultaneous dispatches of the last units: one posted, one refused, balance 0"

# ---- test 2: the same idempotency key from two sessions at once ----
K3=$(q -c "select gen_random_uuid()")
line2="jsonb_build_array(jsonb_build_object('product_id', '$PRD', 'location_id', '$LOC', 'qty', 3))"
session "$K3" receipt "$line2" 2 | psql -d "$DB" -X -q -v ON_ERROR_STOP=1 >"$WORK/c.out" 2>&1 &
PC=$!
sleep 0.5
set +e
session "$K3" receipt "$line2" 0 | psql -d "$DB" -X -q -v ON_ERROR_STOP=1 >"$WORK/d.out" 2>&1
RD=$?
wait $PC; RC=$?
set -e
echo "receipt A exit=$RC, receipt B exit=$RD"
[ "$RC" -eq 0 ] && [ "$RD" -eq 0 ] || { echo "FAIL: both requests should return a result"; cat "$WORK/c.out" "$WORK/d.out"; exit 1; }
grep -q "duplicate" "$WORK/d.out" || { echo "FAIL: the second request should be reported as duplicate"; cat "$WORK/d.out"; exit 1; }
BAL=$(q -c "select qty from public.stock_balances where product_id = '$PRD' and location_id = '$LOC'")
[ "$BAL" = "3.000" ] || { echo "FAIL: balance should be 3 (posted once), got $BAL"; exit 1; }
DOCS=$(q -c "select count(*) from public.stock_documents where idempotency_key = '$K3'")
[ "$DOCS" = "1" ] || { echo "FAIL: exactly one document for the key, got $DOCS"; exit 1; }
echo "PASS: same idempotency key from two sessions: posted once, balance 3"

# ---- the ledger still agrees with the balances ----
LEDGER=$(q -c "select coalesce(sum(qty), 0) from public.stock_transactions where product_id = '$PRD' and location_id = '$LOC'")
[ "$LEDGER" = "3.000" ] || { echo "FAIL: ledger sum should be 3, got $LEDGER"; exit 1; }
echo "PASS: ledger sum equals the balance after concurrent use"
