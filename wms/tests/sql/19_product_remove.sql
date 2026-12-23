-- WMS — SQL checks for migration 0015: removing a product from the catalogue.
\set ON_ERROR_STOP on

do $$
declare
  r jsonb;
begin
  perform wms_test.as_user(wms_test.id('manager'));
  r := public.save_warehouse(null, null, '{"code":"rmwh","name":"Ochirish skladi"}');
  insert into wms_test.ids values ('rwh', (r ->> 'id')::uuid);
  r := public.save_location(null, null, jsonb_build_object('warehouse_id', wms_test.id('rwh'), 'code', 'rm-01', 'name', 'A'));
  insert into wms_test.ids values ('rloc', (r ->> 'id')::uuid);
  r := public.save_product(null, null, '{"sku":"RM-NEW","name":"Hech ishlatilmagan","unit_code":"dona"}');
  insert into wms_test.ids values ('rnew', (r ->> 'id')::uuid);
  perform public.set_product_photo(wms_test.id('rnew'), 'data:image/jpeg;base64,AAAA');
  r := public.save_product(null, null, '{"sku":"RM-USED","name":"Tarixi bor","unit_code":"dona"}');
  insert into wms_test.ids values ('rused', (r ->> 'id')::uuid);
  perform public.post_stock_document('receipt', gen_random_uuid(),
    jsonb_build_array(jsonb_build_object('product_id', wms_test.id('rused'), 'location_id', wms_test.id('rloc'), 'qty', 3)),
    null, 'RM', '');
  perform wms_test.reset_user();
end $$;

-- Removing, as the app sends it: with the version the screen shows.
create function wms_test.remove(p_name text, p_version integer default null)
returns text language plpgsql as $$
declare
  v public.products;
begin
  select * into v from public.products where id = wms_test.id(p_name);
  return wms_test.try_sql(format('select public.remove_product(%L, %s)', wms_test.id(p_name), coalesce(p_version, v.version, 1)));
end $$;

do $$
declare
  r jsonb;
  v_docs bigint;
  v_tag uuid;
begin
  perform wms_test.ok('anonymous visitors have no right to call the function',
    not has_function_privilege('anon', 'public.remove_product(uuid, integer)', 'execute'));
  perform wms_test.as_user(wms_test.id('operator'));
  perform wms_test.ok('the operator cannot remove a product', wms_test.remove('rnew') like 'ERR:forbidden%');
  perform wms_test.reset_user();
  perform wms_test.as_user(wms_test.id('viewer'));
  perform wms_test.ok('the viewer cannot remove a product', wms_test.remove('rnew') like 'ERR:forbidden%');
  perform wms_test.reset_user();

  perform wms_test.as_user(wms_test.id('manager'));
  perform wms_test.ok('a stale version is refused', wms_test.remove('rnew', 7) like 'ERR:version_conflict%');
  perform wms_test.ok('a product with goods on a shelf is refused', wms_test.remove('rused') like 'ERR:invalid_input%');

  -- A product that was never used is deleted, its photo with it.
  r := public.remove_product(wms_test.id('rnew'), (select version from public.products where id = wms_test.id('rnew')));
  perform wms_test.ok('a product that was never used is deleted for good', (r ->> 'deleted')::boolean
    and not exists (select 1 from public.products where id = wms_test.id('rnew'))
    and not exists (select 1 from public.product_photos where product_id = wms_test.id('rnew')));
  perform wms_test.ok('removing it again says it is not there', wms_test.remove('rnew') like 'ERR:not_found%');
  perform wms_test.ok('its code is free for a new product',
    wms_test.try_sql($q$select public.save_product(null, null, '{"sku":"RM-NEW","name":"Qaytadan","unit_code":"dona"}')$q$) like 'OK%');

  -- A label keeps the product from being removed while it is active; afterwards the product is kept for the history.
  perform public.post_stock_document('dispatch', gen_random_uuid(),
    jsonb_build_array(jsonb_build_object('product_id', wms_test.id('rused'), 'location_id', wms_test.id('rloc'), 'qty', 2)),
    null, 'RM', '');
  r := public.create_qr_tag(gen_random_uuid(), wms_test.id('rused'), wms_test.id('rloc'), '1', false, '', null);
  v_tag := (r ->> 'id')::uuid;
  perform public.post_stock_document('dispatch', gen_random_uuid(),
    jsonb_build_array(jsonb_build_object('product_id', wms_test.id('rused'), 'location_id', wms_test.id('rloc'), 'qty', 1)),
    null, 'RM', '');
  perform wms_test.ok('an active label keeps the product, even with an empty shelf', wms_test.remove('rused') like 'ERR:invalid_input%');
  perform public.delete_qr_tag(v_tag, (select version from public.qr_tags where id = v_tag));

  select count(*) into v_docs from public.stock_documents;
  r := public.remove_product(wms_test.id('rused'), (select version from public.products where id = wms_test.id('rused')));
  perform wms_test.ok('a used product is kept and only switched off', not (r ->> 'deleted')::boolean
    and exists (select 1 from public.products where id = wms_test.id('rused') and not active));
  perform wms_test.ok('its history and the label stay, and no document is posted',
    (select count(*) from public.stock_documents) = v_docs
    and (select count(*) from public.stock_transactions where product_id = wms_test.id('rused')) = 3
    and exists (select 1 from public.qr_tags where id = v_tag));
  perform wms_test.ok('no goods can be posted to a removed product', wms_test.try_sql(format(
    'select public.post_stock_document(''receipt'', gen_random_uuid(), %L::jsonb, null, '''', '''')',
    jsonb_build_array(jsonb_build_object('product_id', wms_test.id('rused'), 'location_id', wms_test.id('rloc'), 'qty', 1))))
    like 'ERR:not_found%');
  perform wms_test.ok('removing it twice changes nothing', wms_test.remove('rused') like 'OK%'
    and (select count(*) from public.activity_log where entity = 'product' and entity_id = wms_test.id('rused')::text
           and details ->> 'active' = 'false') = 1);
  perform wms_test.reset_user();

  perform wms_test.ok('the journal names who removed what',
    exists (select 1 from public.activity_log where action = 'delete' and entity = 'product' and details ->> 'sku' = 'RM-NEW'
              and actor_id = wms_test.id('manager')));

  perform wms_test.as_user(wms_test.id('admin'));
  perform wms_test.ok('stock equals the ledger after all of it', not exists (select 1 from public.check_stock_integrity()
    where mismatch_product_id = wms_test.id('rused')));
  perform wms_test.reset_user();
end $$;

drop function wms_test.remove(text, integer);
