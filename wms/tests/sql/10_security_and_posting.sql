-- WMS Phase 1 — SQL test suite: roles, RLS, validation, posting, idempotency, immutability, integrity.
-- Runs as the database owner and switches to the app roles per test. Any failure stops the run.
\set ON_ERROR_STOP on

create schema wms_test;
grant usage on schema wms_test to public;
create table wms_test.ids (k text primary key, v uuid not null);
grant select, insert on wms_test.ids to public;

create function wms_test.id(p_key text) returns uuid
language sql stable security definer set search_path = wms_test, pg_temp
as $$ select v from wms_test.ids where k = p_key $$;

create function wms_test.ok(p_name text, p_cond boolean) returns void
language plpgsql
as $$
begin
  if not coalesce(p_cond, false) then
    raise exception 'FAIL: %', p_name;
  end if;
  raise notice 'PASS: %', p_name;
end;
$$;

create function wms_test.as_user(p_user uuid) returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user::text, 'role', 'authenticated')::text, false);
  execute 'set role authenticated';
end;
$$;

create function wms_test.as_anon() returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claims', '{"role":"anon"}', false);
  execute 'set role anon';
end;
$$;

create function wms_test.reset_user() returns void
language plpgsql
as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', '', false);
end;
$$;

-- Runs any statement and reports "OK" or "ERR:<message>|<detail>" instead of raising.
create function wms_test.try_sql(p_sql text) returns text
language plpgsql
as $$
declare
  v_detail text;
begin
  execute p_sql;
  return 'OK';
exception when others then
  get stacked diagnostics v_detail = pg_exception_detail;
  return 'ERR:' || sqlerrm || '|' || coalesce(v_detail, '');
end;
$$;

create function wms_test.try_post(p_type text, p_key uuid, p_lines jsonb, p_partner uuid default null,
                                  p_ref text default '', p_note text default '') returns text
language plpgsql
as $$
declare
  r jsonb;
  v_detail text;
begin
  r := public.post_stock_document(p_type, p_key, p_lines, p_partner, p_ref, p_note);
  return 'OK:' || (r ->> 'status');
exception when others then
  get stacked diagnostics v_detail = pg_exception_detail;
  return 'ERR:' || sqlerrm || '|' || coalesce(v_detail, '');
end;
$$;

create function wms_test.line(p_product text, p_location text, p_qty numeric) returns jsonb
language sql stable
as $$
  select jsonb_build_object('product_id', wms_test.id(p_product), 'location_id', wms_test.id(p_location), 'qty', p_qty)
$$;

create function wms_test.tline(p_product text, p_from text, p_to text, p_qty numeric) returns jsonb
language sql stable
as $$
  select jsonb_build_object('product_id', wms_test.id(p_product), 'from_location_id', wms_test.id(p_from),
                            'to_location_id', wms_test.id(p_to), 'qty', p_qty)
$$;

create function wms_test.qty_at(p_product text, p_location text) returns numeric
language sql stable
as $$
  select coalesce((select b.qty from public.stock_balances b
                    where b.product_id = wms_test.id(p_product) and b.location_id = wms_test.id(p_location)), 0)
$$;

-- ===================== setup: users (signup trigger creates profiles) =====================
insert into auth.users (id, email, raw_user_meta_data) values
  ('10000000-0000-0000-0000-00000000000a', 'admin@test.uz',    '{"full_name":"Admin Test"}'),
  ('10000000-0000-0000-0000-00000000000b', 'manager@test.uz', '{"full_name":"Manager Test"}'),
  ('10000000-0000-0000-0000-00000000000c', 'operator@test.uz','{"full_name":"Operator Test"}'),
  ('10000000-0000-0000-0000-00000000000d', 'viewer@test.uz',  '{"full_name":"Viewer Test"}'),
  ('10000000-0000-0000-0000-00000000000e', 'stranger@test.uz','{"full_name":"Stranger Test"}');

update public.profiles set role = 'admin',    active = true where id = '10000000-0000-0000-0000-00000000000a';
update public.profiles set role = 'manager',  active = true where id = '10000000-0000-0000-0000-00000000000b';
update public.profiles set role = 'operator', active = true where id = '10000000-0000-0000-0000-00000000000c';
update public.profiles set role = 'viewer',   active = true where id = '10000000-0000-0000-0000-00000000000d';
-- stranger keeps the default: viewer, inactive

insert into wms_test.ids values
  ('admin', '10000000-0000-0000-0000-00000000000a'),
  ('manager', '10000000-0000-0000-0000-00000000000b'),
  ('operator', '10000000-0000-0000-0000-00000000000c'),
  ('viewer', '10000000-0000-0000-0000-00000000000d'),
  ('stranger', '10000000-0000-0000-0000-00000000000e');

do $$
begin
  perform wms_test.ok('signup creates an inactive viewer profile',
    (select role = 'viewer' and not active from public.profiles where id = wms_test.id('stranger')));
end;
$$;

-- ===================== master data =====================
do $$
declare r jsonb;
begin
  perform wms_test.as_user(wms_test.id('admin'));
  r := public.save_warehouse(null, null, '{"code":"main","name":"Asosiy sklad"}');
  perform wms_test.reset_user();
  perform wms_test.ok('admin creates a warehouse, code is upper-cased', r ->> 'code' = 'MAIN');
  insert into wms_test.ids values ('wh', (r ->> 'id')::uuid);
end;
$$;

do $$
declare r jsonb;
begin
  perform wms_test.as_user(wms_test.id('manager'));
  r := public.save_location(null, null, jsonb_build_object('warehouse_id', wms_test.id('wh'), 'code', 'a-01', 'name', 'Qator A, 1'));
  insert into wms_test.ids values ('locA', (r ->> 'id')::uuid);
  r := public.save_location(null, null, jsonb_build_object('warehouse_id', wms_test.id('wh'), 'code', 'b-01', 'name', 'Qator B, 1'));
  insert into wms_test.ids values ('locB', (r ->> 'id')::uuid);
  perform wms_test.reset_user();
  perform wms_test.ok('manager creates locations, codes upper-cased',
    (select count(*) = 2 from public.locations where warehouse_id = wms_test.id('wh') and code in ('A-01', 'B-01')));
end;
$$;

do $$
begin
  perform wms_test.as_user(wms_test.id('operator'));
  perform wms_test.ok('operator cannot create a location',
    wms_test.try_sql($q$select public.save_location(null, null, '{"warehouse_id":"x"}')$q$) like 'ERR:forbidden%');
  perform wms_test.ok('operator cannot create a product',
    wms_test.try_sql($q$select public.save_product(null, null, '{"sku":"X1","name":"x","unit_code":"dona"}')$q$) like 'ERR:forbidden%');
  perform wms_test.reset_user();
end;
$$;

do $$
declare r jsonb;
begin
  perform wms_test.as_user(wms_test.id('manager'));
  r := public.save_product(null, null, '{"sku":"chair-01","barcode":"4780001234567","name":"Stul","unit_code":"dona","min_stock":2,"cost_price":100,"sale_price":150}');
  insert into wms_test.ids values ('chair', (r ->> 'id')::uuid);
  perform wms_test.ok('sku is stored upper-cased', r ->> 'sku' = 'CHAIR-01');
  perform wms_test.ok('product starts at version 1', (r ->> 'version')::int = 1);
  perform wms_test.ok('duplicate sku (any case) is refused',
    wms_test.try_sql($q$select public.save_product(null, null, '{"sku":"Chair-01","name":"Boshqa","unit_code":"dona"}')$q$) like 'ERR:duplicate_value|sku%');
  perform wms_test.ok('duplicate barcode is refused',
    wms_test.try_sql($q$select public.save_product(null, null, '{"sku":"DIV-01","barcode":"4780001234567","name":"Divan","unit_code":"dona"}')$q$) like 'ERR:duplicate_value|barcode%');
  perform wms_test.ok('price with 3 decimals is refused',
    wms_test.try_sql($q$select public.save_product(null, null, '{"sku":"DIV-02","name":"Divan","unit_code":"dona","cost_price":1.234}')$q$) like 'ERR:invalid_input|cost_price%');
  perform wms_test.ok('unknown unit is refused',
    wms_test.try_sql($q$select public.save_product(null, null, '{"sku":"DIV-03","name":"Divan","unit_code":"parsek"}')$q$) like 'ERR:invalid_input|unit_code%');
  perform wms_test.ok('bad barcode characters are refused',
    wms_test.try_sql($q$select public.save_product(null, null, '{"sku":"DIV-04","name":"Divan","unit_code":"dona","barcode":"12 34"}')$q$) like 'ERR:invalid_input|barcode%');
  -- optimistic locking: an edit based on version 1 succeeds once, then the stale copy is refused
  r := public.save_product((r ->> 'id')::uuid, 1, '{"sku":"CHAIR-01","barcode":"4780001234567","name":"Stul (yangi)","unit_code":"dona","min_stock":2,"cost_price":100,"sale_price":160}');
  perform wms_test.ok('edit with the current version succeeds and bumps the version', (r ->> 'version')::int = 2);
  perform wms_test.ok('edit with a stale version is refused',
    wms_test.try_sql(format($q$select public.save_product(%L, 1, '{"sku":"CHAIR-01","name":"Eski","unit_code":"dona"}')$q$, wms_test.id('chair'))) like 'ERR:version_conflict%');
  perform wms_test.reset_user();
end;
$$;

do $$
declare r jsonb;
begin
  perform wms_test.as_user(wms_test.id('manager'));
  r := public.save_partner(null, null, '{"kind":"supplier","code":"sup-1","name":"Ta''minotchi bir","phone":"+998901234567"}');
  insert into wms_test.ids values ('sup', (r ->> 'id')::uuid);
  r := public.save_partner(null, null, '{"kind":"customer","code":"cus-1","name":"Mijoz bir"}');
  insert into wms_test.ids values ('cus', (r ->> 'id')::uuid);
  perform wms_test.ok('partner with a bad email is refused',
    wms_test.try_sql($q$select public.save_partner(null, null, '{"kind":"customer","code":"cus-2","name":"X","email":"not-an-email"}')$q$) like 'ERR:invalid_input|email%');
  perform wms_test.reset_user();
end;
$$;

-- ===================== stock posting =====================
do $$
begin
  -- a viewer may not receive goods; a receipt needs a supplier, not a customer
  perform wms_test.as_user(wms_test.id('viewer'));
  perform wms_test.ok('viewer cannot post a receipt',
    wms_test.try_post('receipt', gen_random_uuid(), jsonb_build_array(wms_test.line('chair', 'locA', 1))) like 'ERR:forbidden%');
  perform wms_test.reset_user();

  perform wms_test.as_user(wms_test.id('operator'));
  perform wms_test.ok('receipt with a customer is refused',
    wms_test.try_post('receipt', gen_random_uuid(), jsonb_build_array(wms_test.line('chair', 'locA', 1)), wms_test.id('cus')) like 'ERR:invalid_input|partner_id%');
  perform wms_test.ok('receipt of 0 is refused',
    wms_test.try_post('receipt', gen_random_uuid(), jsonb_build_array(wms_test.line('chair', 'locA', 0))) like 'ERR:invalid_input|line 1 qty%');
  perform wms_test.ok('receipt with an unknown product is refused',
    wms_test.try_post('receipt', gen_random_uuid(), jsonb_build_array(jsonb_build_object('product_id', gen_random_uuid(), 'location_id', wms_test.id('locA'), 'qty', 1))) like 'ERR:not_found%');
  perform wms_test.ok('more than 200 lines are refused',
    wms_test.try_post('receipt', gen_random_uuid(), (select jsonb_agg(wms_test.line('chair', 'locA', 1)) from generate_series(1, 201))) like 'ERR:invalid_input|lines%');
  perform wms_test.ok('quantity with 4 decimals is refused',
    wms_test.try_post('receipt', gen_random_uuid(), jsonb_build_array(wms_test.line('chair', 'locA', 0.0001))) like 'ERR:invalid_input|line 1 qty%');

  perform wms_test.ok('receipt of 10 is posted',
    wms_test.try_post('receipt', wms_test.id('operator'), jsonb_build_array(wms_test.line('chair', 'locA', 10)), wms_test.id('sup'), 'INV-77', 'Birinchi yuk') = 'OK:posted');
  perform wms_test.reset_user();
  perform wms_test.ok('stock is 10 after the receipt', wms_test.qty_at('chair', 'locA') = 10);
end;
$$;

do $$
declare r jsonb; v_key uuid := gen_random_uuid();
begin
  perform wms_test.as_user(wms_test.id('operator'));
  r := public.post_stock_document('dispatch', v_key, jsonb_build_array(wms_test.line('chair', 'locA', 4)), wms_test.id('cus'), 'SO-1', '');
  perform wms_test.ok('dispatch of 4 is posted and gets a document number', r ->> 'status' = 'posted' and r ->> 'doc_no' like 'CHQ-%');

  -- the same request again (retry after a dropped connection): no second posting
  r := public.post_stock_document('dispatch', v_key, jsonb_build_array(wms_test.line('chair', 'locA', 4)), wms_test.id('cus'), 'SO-1', '');
  perform wms_test.ok('retry with the same key returns the first result', r ->> 'status' = 'duplicate');
  perform wms_test.ok('retry with the same key posts nothing new',
    wms_test.qty_at('chair', 'locA') = 6);

  -- same key, different content: refused
  perform wms_test.ok('same key with different lines is refused',
    wms_test.try_post('dispatch', v_key, jsonb_build_array(wms_test.line('chair', 'locA', 5)), wms_test.id('cus'), 'SO-1', '') like 'ERR:idempotency_conflict%');

  -- overdraw: the message carries what is available
  perform wms_test.ok('dispatch beyond stock is refused with the available quantity',
    wms_test.try_post('dispatch', gen_random_uuid(), jsonb_build_array(wms_test.line('chair', 'locA', 7)), wms_test.id('cus'))
      like 'ERR:insufficient_stock|%"sku": "CHAIR-01"%"available": 6%"requested": 7%');
  perform wms_test.reset_user();
  perform wms_test.ok('a refused dispatch changes nothing', wms_test.qty_at('chair', 'locA') = 6);
end;
$$;

do $$
declare r jsonb;
begin
  perform wms_test.as_user(wms_test.id('operator'));
  r := public.post_stock_document('transfer', gen_random_uuid(), jsonb_build_array(wms_test.tline('chair', 'locA', 'locB', 2)), null, '', 'Qator A dan B ga');
  perform wms_test.ok('transfer is posted', r ->> 'status' = 'posted');
  perform wms_test.ok('transfer same from and to location is refused',
    wms_test.try_post('transfer', gen_random_uuid(), jsonb_build_array(wms_test.tline('chair', 'locA', 'locA', 1))) like 'ERR:invalid_input|%same%');
  perform wms_test.reset_user();
  perform wms_test.ok('transfer moves 2 from A to B', wms_test.qty_at('chair', 'locA') = 4 and wms_test.qty_at('chair', 'locB') = 2);
  perform wms_test.ok('transfer writes one ledger line per side',
    (select count(*) = 2 from public.stock_transactions where document_id = (r ->> 'document_id')::uuid));
end;
$$;

do $$
begin
  perform wms_test.as_user(wms_test.id('operator'));
  perform wms_test.ok('operator cannot adjust stock',
    wms_test.try_post('adjustment', gen_random_uuid(), jsonb_build_array(wms_test.line('chair', 'locA', -1)), null, '', 'Sabab') like 'ERR:forbidden%');
  perform wms_test.reset_user();

  perform wms_test.as_user(wms_test.id('manager'));
  perform wms_test.ok('adjustment without a reason is refused',
    wms_test.try_post('adjustment', gen_random_uuid(), jsonb_build_array(wms_test.line('chair', 'locA', -1)), null, '', '') like 'ERR:invalid_input|note%');
  perform wms_test.ok('adjustment of 0 is refused',
    wms_test.try_post('adjustment', gen_random_uuid(), jsonb_build_array(wms_test.line('chair', 'locA', 0)), null, '', 'Sanoq') like 'ERR:invalid_input|line 1 qty%');
  perform wms_test.ok('negative adjustment beyond stock is refused',
    wms_test.try_post('adjustment', gen_random_uuid(), jsonb_build_array(wms_test.line('chair', 'locA', -50)), null, '', 'Inventarizatsiya') like 'ERR:insufficient_stock%');
  perform wms_test.ok('manager adjusts -1 with a reason',
    wms_test.try_post('adjustment', gen_random_uuid(), jsonb_build_array(wms_test.line('chair', 'locA', -1)), null, '', 'Inventarizatsiya: singan') = 'OK:posted');
  perform wms_test.reset_user();
  perform wms_test.ok('adjustment changes the balance by exactly -1', wms_test.qty_at('chair', 'locA') = 3);
end;
$$;

-- ===================== direct writes are closed =====================
do $$
begin
  perform wms_test.as_user(wms_test.id('admin'));
  perform wms_test.ok('nobody can set a balance directly (admin)',
    wms_test.try_sql(format($q$update public.stock_balances set qty = 999 where product_id = %L$q$, wms_test.id('chair'))) like 'ERR:permission denied%');
  perform wms_test.ok('nobody can insert a ledger line directly (admin)',
    wms_test.try_sql(format($q$insert into public.stock_transactions (document_id, line_no, product_id, location_id, qty, balance_after) values (gen_random_uuid(), 1, %L, %L, 1, 1)$q$, wms_test.id('chair'), wms_test.id('locA'))) like 'ERR:permission denied%');
  perform wms_test.reset_user();

  perform wms_test.as_user(wms_test.id('manager'));
  perform wms_test.ok('manager cannot insert a product directly',
    wms_test.try_sql($q$insert into public.products (sku, name, unit_code) values ('RAW-1', 'Raw', 'dona')$q$) like 'ERR:permission denied%');
  perform wms_test.ok('manager cannot delete a product',
    wms_test.try_sql($q$delete from public.products$q$) like 'ERR:permission denied%');
  perform wms_test.ok('manager cannot touch the audit log',
    wms_test.try_sql($q$delete from public.activity_log$q$) like 'ERR:permission denied%');
  perform wms_test.reset_user();

  perform wms_test.as_anon();
  perform wms_test.ok('anonymous cannot read products',
    wms_test.try_sql($q$select 1 from public.products$q$) like 'ERR:permission denied%');
  perform wms_test.ok('anonymous cannot call posting',
    wms_test.try_post('receipt', gen_random_uuid(), jsonb_build_array(wms_test.line('chair', 'locA', 1))) like 'ERR:permission denied%');
  perform wms_test.reset_user();
end;
$$;

-- ===================== immutability (even the owner cannot rewrite history) =====================
do $$
begin
  perform wms_test.ok('ledger lines cannot be updated',
    wms_test.try_sql($q$update public.stock_transactions set qty = qty$q$) like 'ERR:immutable_record%');
  perform wms_test.ok('ledger lines cannot be deleted',
    wms_test.try_sql($q$delete from public.stock_transactions$q$) like 'ERR:immutable_record%');
  perform wms_test.ok('documents cannot be deleted',
    wms_test.try_sql($q$delete from public.stock_documents$q$) like 'ERR:immutable_record%');
  perform wms_test.ok('audit rows cannot be changed',
    wms_test.try_sql($q$update public.activity_log set action = 'x'$q$) like 'ERR:immutable_record%');
  perform wms_test.ok('the ledger cannot be truncated',
    wms_test.try_sql($q$truncate public.stock_transactions$q$) like 'ERR:immutable_record%');
end;
$$;

-- ===================== integrity check =====================
do $$
begin
  perform wms_test.as_user(wms_test.id('admin'));
  perform wms_test.ok('integrity check is clean after normal use',
    (select count(*) = 0 from public.check_stock_integrity()));
  perform wms_test.reset_user();

  perform wms_test.as_user(wms_test.id('manager'));
  perform wms_test.ok('integrity check is admin only',
    wms_test.try_sql($q$select * from public.check_stock_integrity()$q$) like 'ERR:forbidden%');
  perform wms_test.reset_user();

  -- simulate a corrupted balance (only possible for the database owner) and make sure it is found
  update public.stock_balances set qty = qty + 1 where product_id = wms_test.id('chair') and location_id = wms_test.id('locA');
  perform wms_test.as_user(wms_test.id('admin'));
  perform wms_test.ok('integrity check finds a balance that differs from the ledger',
    (select count(*) = 1 from public.check_stock_integrity()));
  perform wms_test.reset_user();
  update public.stock_balances set qty = qty - 1 where product_id = wms_test.id('chair') and location_id = wms_test.id('locA');
end;
$$;

-- ===================== audit visibility =====================
do $$
begin
  perform wms_test.as_user(wms_test.id('manager'));
  perform wms_test.ok('manager can read the audit log', (select count(*) > 5 from public.activity_log));
  perform wms_test.reset_user();

  perform wms_test.as_user(wms_test.id('operator'));
  perform wms_test.ok('operator cannot read the audit log', (select count(*) = 0 from public.activity_log));
  perform wms_test.reset_user();
end;
$$;

do $$
declare v_row record;
begin
  perform wms_test.as_user(wms_test.id('manager'));
  select * into v_row from public.v_stock where product_id = wms_test.id('chair') and location_code = 'A-01';
  perform wms_test.ok('stock view shows names and the product total',
    v_row.sku = 'CHAIR-01' and v_row.product_total_qty = 5 and v_row.warehouse_name = 'Asosiy sklad');
  perform wms_test.reset_user();
end;
$$;

-- ===================== users and roles =====================
do $$
begin
  perform wms_test.as_user(wms_test.id('stranger'));
  perform wms_test.ok('inactive user reads no products', (select count(*) = 0 from public.products));
  perform wms_test.ok('inactive user reads no stock', (select count(*) = 0 from public.stock_balances));
  perform wms_test.ok('inactive user can read their own profile (to see why)',
    (select count(*) = 1 from public.profiles where id = wms_test.id('stranger')));
  perform wms_test.ok('inactive user cannot post',
    wms_test.try_post('receipt', gen_random_uuid(), jsonb_build_array(wms_test.line('chair', 'locA', 1)), wms_test.id('sup')) like 'ERR:account_inactive%');
  perform wms_test.reset_user();

  perform wms_test.as_user(wms_test.id('manager'));
  perform wms_test.ok('manager cannot change users',
    wms_test.try_sql(format($q$select public.admin_set_profile(%L, 'admin', true, 'X Y')$q$, wms_test.id('stranger'))) like 'ERR:forbidden%');
  perform wms_test.reset_user();

  perform wms_test.as_user(wms_test.id('admin'));
  perform wms_test.ok('the only admin cannot demote themselves',
    wms_test.try_sql(format($q$select public.admin_set_profile(%L, 'manager', true, 'Admin Test')$q$, wms_test.id('admin'))) like 'ERR:last_admin%');
  perform wms_test.ok('admin activates the stranger as operator',
    wms_test.try_sql(format($q$select public.admin_set_profile(%L, 'operator', true, 'Stranger Test')$q$, wms_test.id('stranger'))) = 'OK');
  perform wms_test.reset_user();

  perform wms_test.as_user(wms_test.id('stranger'));
  perform wms_test.ok('activated user reads products now', (select count(*) > 0 from public.products));
  perform wms_test.reset_user();

  -- put the stranger back, so later tests have the same users
  update public.profiles set role = 'viewer', active = false where id = wms_test.id('stranger');
end;
$$;

-- ===================== categories cannot form a loop =====================
do $$
declare a jsonb; b jsonb;
begin
  perform wms_test.as_user(wms_test.id('manager'));
  a := public.save_category(null, null, '{"name":"Mebel"}');
  b := public.save_category(null, null, jsonb_build_object('name', 'Stullar', 'parent_id', a ->> 'id'));
  perform wms_test.ok('a category can have a parent', b ->> 'parent_id' = a ->> 'id');
  perform wms_test.ok('a category cannot become a child of its own descendant',
    wms_test.try_sql(format($q$select public.save_category(%L, 1, jsonb_build_object('name', 'Mebel', 'parent_id', %L))$q$, a ->> 'id', b ->> 'id')) like 'ERR:invalid_input|parent_id%');
  perform wms_test.reset_user();
end;
$$;

-- ===================== the database itself: no client grants beyond the design =====================
do $$
begin
  perform wms_test.ok('authenticated has no insert on stock_balances',
    not has_table_privilege('authenticated', 'public.stock_balances', 'INSERT')
    and not has_table_privilege('authenticated', 'public.stock_balances', 'UPDATE'));
  perform wms_test.ok('anon has no privileges on any table',
    not exists (select 1 from information_schema.role_table_grants where grantee = 'anon' and table_schema = 'public'));
  perform wms_test.ok('posting is executable by authenticated only',
    has_function_privilege('authenticated', 'public.post_stock_document(text,uuid,jsonb,uuid,text,text)', 'EXECUTE')
    and not has_function_privilege('anon', 'public.post_stock_document(text,uuid,jsonb,uuid,text,text)', 'EXECUTE')
    and not has_function_privilege('public', 'public.post_stock_document(text,uuid,jsonb,uuid,text,text)', 'EXECUTE'));
end;
$$;

select 'SQL SUITE PASSED' as result;
