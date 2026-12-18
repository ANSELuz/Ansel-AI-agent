-- WMS Phase 1 — SQL tests for workspace features (migration 0007): weekly snapshots and product photos.
\set ON_ERROR_STOP on

-- Roles and input checks.
do $$
begin
  perform wms_test.as_user(wms_test.id('viewer'));
  perform wms_test.ok('viewer cannot save a weekly snapshot',
    wms_test.try_sql($q$select public.save_stock_snapshot('2026-12-14')$q$) like 'ERR:forbidden%');
  perform wms_test.ok('viewer cannot set a product photo',
    wms_test.try_sql($q$select public.set_product_photo(wms_test.id('chair'), 'data:image/jpeg;base64,AAAA')$q$) like 'ERR:forbidden%');
  perform wms_test.reset_user();

  perform wms_test.as_user(wms_test.id('operator'));
  perform wms_test.ok('operator cannot save a weekly snapshot',
    wms_test.try_sql($q$select public.save_stock_snapshot('2026-12-14')$q$) like 'ERR:forbidden%');
  perform wms_test.ok('operator cannot set a product photo',
    wms_test.try_sql($q$select public.set_product_photo(wms_test.id('chair'), 'data:image/jpeg;base64,AAAA')$q$) like 'ERR:forbidden%');
  perform wms_test.reset_user();

  perform wms_test.as_user(wms_test.id('manager'));
  perform wms_test.ok('a snapshot needs a YYYY-MM-DD week key',
    wms_test.try_sql($q$select public.save_stock_snapshot('2026-W51')$q$) like 'ERR:invalid_input%');
  perform wms_test.ok('a photo must be a JPEG data URL',
    wms_test.try_sql($q$select public.set_product_photo(wms_test.id('chair'), 'data:image/png;base64,AAAA')$q$) like 'ERR:invalid_input%');
  perform wms_test.ok('a photo with characters outside base64 is refused',
    wms_test.try_sql($q$select public.set_product_photo(wms_test.id('chair'), 'data:image/jpeg;base64,AA AA<script>')$q$) like 'ERR:invalid_input%');
  perform wms_test.ok('a photo over the size limit is refused',
    wms_test.try_sql($q$select public.set_product_photo(wms_test.id('chair'), 'data:image/jpeg;base64,' || repeat('A', 260000))$q$) like 'ERR:invalid_input%');
  perform wms_test.ok('an unknown product has no photo',
    wms_test.try_sql($q$select public.set_product_photo('00000000-0000-0000-0000-0000000000ff', 'data:image/jpeg;base64,AAAA')$q$) like 'ERR:not_found%');
  perform wms_test.reset_user();

  perform wms_test.ok('anonymous users cannot run the snapshot function',
    not has_function_privilege('anon', 'public.save_stock_snapshot(text)', 'execute'));
  perform wms_test.ok('anonymous users cannot set photos',
    not has_function_privilege('anon', 'public.set_product_photo(uuid, text)', 'execute'));
  perform wms_test.ok('signed-in users can run the snapshot function',
    has_function_privilege('authenticated', 'public.save_stock_snapshot(text)', 'execute'));
end;
$$;

-- A snapshot copies every balance line; saving the same week again replaces it and is logged.
do $$
declare
  v_week constant text := '2026-12-14';
  v_saved integer;
  v_stored integer;
  v_items integer;
  v_rows integer;
  v_logged_before integer;
begin
  select count(*) into v_logged_before from public.activity_log where action = 'snapshot';

  perform wms_test.as_user(wms_test.id('manager'));
  perform public.save_stock_snapshot(v_week);
  perform public.save_stock_snapshot(v_week);
  perform wms_test.reset_user();

  select count(*)::integer into v_saved from public.stock_balances;
  select line_count, jsonb_array_length(items) into v_stored, v_items
    from public.stock_snapshots where week_key = v_week;
  select count(*)::integer into v_rows from public.stock_snapshots where week_key = v_week;

  perform wms_test.ok('the snapshot holds every balance line', v_stored = v_saved and v_items = v_saved);
  perform wms_test.ok('saving the same week again keeps one report for it', v_rows = 1);
  perform wms_test.ok('each snapshot is written to the activity log',
    (select count(*) from public.activity_log where action = 'snapshot') = v_logged_before + 2);
end;
$$;

-- A photo is stored once per product, replaced by a newer one, and can be removed without touching the product.
do $$
declare
  v_photo text;
  v_count integer;
  v_active boolean;
begin
  perform wms_test.as_user(wms_test.id('manager'));
  perform public.set_product_photo(wms_test.id('chair'), 'data:image/jpeg;base64,AAAA');
  perform public.set_product_photo(wms_test.id('chair'), 'data:image/jpeg;base64,BBBB');
  perform wms_test.reset_user();

  select count(*)::integer, max(photo) into v_count, v_photo
    from public.product_photos where product_id = wms_test.id('chair');
  perform wms_test.ok('a photo is replaced, not duplicated',
    v_count = 1 and v_photo = 'data:image/jpeg;base64,BBBB');

  perform wms_test.as_user(wms_test.id('manager'));
  perform public.set_product_photo(wms_test.id('chair'), null);
  perform wms_test.reset_user();

  select count(*)::integer into v_count from public.product_photos where product_id = wms_test.id('chair');
  select active into v_active from public.products where id = wms_test.id('chair');
  perform wms_test.ok('removing a photo leaves no photo row', v_count = 0);
  perform wms_test.ok('removing a photo does not change the product', v_active is true);
end;
$$;
