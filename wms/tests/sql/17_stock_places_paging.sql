-- WMS SQL tests for migration 0013: the place summary (stock_places) and the paged stock lines (stock_lines_page).
-- The fixtures use their own names (M1-...), so the result does not depend on the other test files.
\set ON_ERROR_STOP on

-- ===================== setup =====================
insert into auth.users (id, email, raw_user_meta_data) values
  ('a1000000-0000-0000-0000-000000000001', 'm1-viewer@test.uz',   '{"full_name":"M1 Viewer"}'),
  ('a1000000-0000-0000-0000-000000000002', 'm1-stranger@test.uz', '{"full_name":"M1 Stranger"}');
-- The sign-up trigger made both profiles as viewer, not active. Activate the first one.
update public.profiles set role = 'viewer', active = true where id = 'a1000000-0000-0000-0000-000000000001';

insert into public.warehouses (code, name) values ('M1-A', 'M1 Sklad A'), ('M1-B', 'M1 Sklad B');

insert into public.locations (warehouse_id, code, name, active)
select w.id, v.code, v.name, v.active
from (values
  ('M1-A', 'M1-A1', 'A1', true),
  ('M1-A', 'M1-A2', 'A2', true),
  ('M1-A', 'M1-A3', 'A3 (inactive)', false),
  ('M1-A', 'M1-A5', 'A5 (empty)', true),
  ('M1-B', 'M1-B1', 'B1', true)
) as v(wh, code, name, active)
join public.warehouses w on w.code = v.wh;

insert into public.products (sku, name, unit_code, min_stock, barcode, active) values
  ('M1-P1', 'M1 Stul qora', 'dona', 5, 'M1BAR0001', true),
  ('M1-P2', 'M1 Stol oq',   'dona', 0, null,        true),
  ('M1-P3', 'M1 Lampa',     'dona', 4, null,        true),
  ('M1-PX', 'M1 Arxiv',     'dona', 1, null,        false);

insert into public.stock_balances (product_id, location_id, qty)
select p.id, l.id, v.qty
from (values
  ('M1-P1', 'M1-A1', 10), ('M1-P1', 'M1-A2', 5), ('M1-P1', 'M1-A3', 7), ('M1-P1', 'M1-B1', 0),
  ('M1-P2', 'M1-A1', 3),  ('M1-P2', 'M1-A2', 0),
  ('M1-P3', 'M1-A1', 4),  ('M1-P3', 'M1-A2', 0),
  ('M1-PX', 'M1-A1', 1)
) as v(sku, code, qty)
join public.products p on p.sku = v.sku
join public.locations l on l.code = v.code;

insert into wms_test.ids (k, v) values
  ('m1_wh_a',     (select id from public.warehouses where code = 'M1-A')),
  ('m1_wh_b',     (select id from public.warehouses where code = 'M1-B')),
  ('m1_loc_a2',   (select id from public.locations where code = 'M1-A2')),
  ('m1_viewer',   'a1000000-0000-0000-0000-000000000001'),
  ('m1_stranger', 'a1000000-0000-0000-0000-000000000002');

-- A fingerprint of the data, to prove that the functions change nothing.
create function wms_test.m1_fingerprint() returns text
language sql stable
as $$
  select md5(coalesce((select string_agg(b.product_id::text || ':' || b.location_id::text || ':' || b.qty::text,
                                         ',' order by b.product_id, b.location_id)
                       from public.stock_balances b), ''))
    || ':' || (select count(*) from public.stock_transactions)::text
    || ':' || (select count(*) from public.stock_documents)::text
    || ':' || (select count(*) from public.activity_log)::text
    || ':' || (select count(*) from public.products)::text
    || ':' || (select count(*) from public.locations)::text
    || ':' || (select count(*) from public.warehouses)::text
$$;

-- ===================== tests =====================
do $$
declare
  a        uuid := wms_test.id('m1_wh_a');
  b        uuid := wms_test.id('m1_wh_b');
  l2       uuid := wms_test.id('m1_loc_a2');
  fp_before text := wms_test.m1_fingerprint();
  fp_after  text;
  r        record;
  n        integer;
  seen     integer;
  off      integer;
begin
  -- M1: the place summary.
  select * into r from public.stock_places(a) where location_code = 'M1-A1';
  perform wms_test.ok('A1: 3 lines, 1 low, 2 enough, 0 zero (the inactive product is left out)',
    r.line_count = 3 and r.low_count = 1 and r.enough_count = 2 and r.zero_count = 0);

  select * into r from public.stock_places(a) where location_code = 'M1-A2';
  perform wms_test.ok('A2: 3 lines, 1 low (qty equals its minimum), 2 zero, 0 enough',
    r.line_count = 3 and r.low_count = 1 and r.zero_count = 2 and r.enough_count = 0);

  select * into r from public.stock_places(a) where location_code = 'M1-A5';
  perform wms_test.ok('an empty active place is listed with 0 lines', r.location_id is not null and r.line_count = 0);

  select * into r from public.stock_places(b) where location_code = 'M1-B1';
  perform wms_test.ok('B1: one zero line', r.line_count = 1 and r.zero_count = 1);

  select count(*) into n from public.stock_places(a);
  perform wms_test.ok('warehouse A lists its three active places', n = 3);

  select count(*) into n from public.stock_places() where location_code = 'M1-A3';
  perform wms_test.ok('an inactive place is never listed', n = 0);

  -- M2: the stock lines.
  select count(*) into n from public.v_stock where warehouse_id = a and product_active;
  select total_count into seen from public.stock_lines_page(a) limit 1;
  perform wms_test.ok('the lines of warehouse A match the app''s own stock query (7 lines, including the one in inactive A3)',
    n = 7 and seen = 7);

  select count(*) into n from public.stock_lines_page(a, null, null, true);
  perform wms_test.ok('low only: the two lines at or below their minimum', n = 2);

  select count(*) into n from public.stock_lines_page(null, l2);
  perform wms_test.ok('a place filter returns only that place (3 lines)', n = 3);

  select count(*) into n from public.stock_lines_page(a, null, 'stul');
  perform wms_test.ok('search matches the product name, ignoring case (3 lines)', n = 3);

  select count(*) into n from public.stock_lines_page(a, null, 'm1-p2');
  perform wms_test.ok('search matches the SKU (2 lines)', n = 2);

  select count(*) into n from public.stock_lines_page(a, null, 'M1BAR0001');
  perform wms_test.ok('search matches the barcode, ignoring case (3 lines)', n = 3);

  select count(*) into n from public.stock_lines_page(a, null, 'arxiv');
  perform wms_test.ok('an inactive product is never listed', n = 0);

  select count(*) into n from public.stock_lines_page(a, null, '%');
  perform wms_test.ok('a % in the search is a plain character, not a wildcard', n = 0);

  select count(*) into n from public.stock_lines_page(a, null, repeat('x', 150));
  perform wms_test.ok('a search longer than 100 characters is cut, not refused', n = 0);

  -- Paging: pages of two lines must add up to the full list, each line once.
  create temp table m1_seen (product_id uuid, location_id uuid, page_total bigint) on commit drop;
  for off in 0..6 by 2 loop
    insert into m1_seen
      select product_id, location_id, total_count from public.stock_lines_page(a, null, null, false, 2, off);
  end loop;

  select count(*) into n from m1_seen;
  select count(distinct (product_id, location_id)) into seen from m1_seen;
  perform wms_test.ok('pages of 2 return all 7 lines, each once', n = 7 and seen = 7);

  select count(*) into n from m1_seen where page_total <> 7;
  perform wms_test.ok('every page reports the same total of 7', n = 0);

  select count(*) into n from (
    select product_id, location_id from public.stock_lines_page(a, null, null, false, 500, 0)
    except
    select product_id, location_id from m1_seen) x;
  perform wms_test.ok('the pages together are exactly the full list', n = 0);

  select count(*) into n from public.stock_lines_page(a, null, null, false, 0, 0);
  perform wms_test.ok('a page size of 0 is raised to 1', n = 1);

  select count(*) into n from public.stock_lines_page(a, null, null, false, 100000, 0);
  perform wms_test.ok('a huge page size still returns every line (7 here; the 500 cap is checked on the 18,000-line run)', n = 7);

  select count(*) into n from public.stock_lines_page(a, null, null, false, 2, -5);
  perform wms_test.ok('a negative offset starts at the first line', n = 2);

  -- Access: an active viewer reads, an inactive user gets nothing, anonymous callers are refused.
  perform wms_test.as_user(wms_test.id('m1_viewer'));
  select count(*) into n from public.stock_places(a);
  perform wms_test.ok('an active viewer reads the place summary', n = 3);
  select count(*) into n from public.stock_lines_page(a);
  perform wms_test.ok('an active viewer reads the stock lines', n = 7);
  perform wms_test.reset_user();

  perform wms_test.as_user(wms_test.id('m1_stranger'));
  select count(*) into n from public.stock_places(a);
  perform wms_test.ok('an inactive user gets no places', n = 0);
  select count(*) into n from public.stock_lines_page(a);
  perform wms_test.ok('an inactive user gets no stock lines', n = 0);
  perform wms_test.reset_user();

  perform wms_test.as_anon();
  perform wms_test.ok('anonymous callers cannot run the place summary',
    wms_test.try_sql($q$select * from public.stock_places()$q$) like 'ERR:permission denied%');
  perform wms_test.ok('anonymous callers cannot run the stock lines',
    wms_test.try_sql($q$select * from public.stock_lines_page()$q$) like 'ERR:permission denied%');
  perform wms_test.reset_user();

  perform wms_test.ok('signed-in users may run both functions',
    has_function_privilege('authenticated', 'public.stock_places(uuid)', 'execute')
    and has_function_privilege('authenticated', 'public.stock_lines_page(uuid, uuid, text, boolean, integer, integer)', 'execute'));
  perform wms_test.ok('anonymous users may not run either function',
    not has_function_privilege('anon', 'public.stock_places(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.stock_lines_page(uuid, uuid, text, boolean, integer, integer)', 'execute'));

  select count(*) into n from pg_proc
  where pronamespace = 'public'::regnamespace and proname in ('stock_places', 'stock_lines_page')
    and not prosecdef and provolatile = 's';
  perform wms_test.ok('both functions are stable and run as the caller (security invoker)', n = 2);

  -- Nothing was written by any of the calls above.
  fp_after := wms_test.m1_fingerprint();
  perform wms_test.ok('the functions change no data (balances, ledger, documents, log and master data are unchanged)',
    fp_before = fp_after);
end;
$$;
