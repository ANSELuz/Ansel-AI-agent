-- WMS — SQL checks for migration 0014: what is written on a QR label can be corrected.
-- A label keeps its own quantity and place; these checks follow one that went out of date and is put right.
\set ON_ERROR_STOP on

-- Setup: one warehouse with two places, two products, 10 of the first product on place A and a label for 8 of them.
do $$
declare
  r jsonb;
begin
  perform wms_test.as_user(wms_test.id('manager'));
  r := public.save_warehouse(null, null, '{"code":"qrfix","name":"Tuzatish skladi"}');
  insert into wms_test.ids values ('fwh', (r ->> 'id')::uuid);
  r := public.save_location(null, null, jsonb_build_object('warehouse_id', wms_test.id('fwh'), 'code', 'fa-01', 'name', 'A'));
  insert into wms_test.ids values ('flocA', (r ->> 'id')::uuid);
  r := public.save_location(null, null, jsonb_build_object('warehouse_id', wms_test.id('fwh'), 'code', 'fb-01', 'name', 'B'));
  insert into wms_test.ids values ('flocB', (r ->> 'id')::uuid);
  r := public.save_product(null, null, '{"sku":"QRF-01","name":"Tuzatish stuli","unit_code":"dona"}');
  insert into wms_test.ids values ('fprod', (r ->> 'id')::uuid);
  r := public.save_product(null, null, '{"sku":"QRF-02","name":"Boshqa stul","unit_code":"dona"}');
  insert into wms_test.ids values ('fprod2', (r ->> 'id')::uuid);
  perform public.post_stock_document('receipt', gen_random_uuid(),
    jsonb_build_array(jsonb_build_object('product_id', wms_test.id('fprod'), 'location_id', wms_test.id('flocA'), 'qty', 10)),
    null, 'FIX', '');
  perform wms_test.reset_user();

  perform wms_test.as_user(wms_test.id('operator'));
  r := public.create_qr_tag(gen_random_uuid(), wms_test.id('fprod'), wms_test.id('flocA'), '8', false, 'Sakkizta', null);
  insert into wms_test.ids values ('ftag', (r ->> 'id')::uuid);
  -- Six are issued without the label: 4 are on the shelf, the label still says 8.
  perform public.post_stock_document('dispatch', gen_random_uuid(),
    jsonb_build_array(jsonb_build_object('product_id', wms_test.id('fprod'), 'location_id', wms_test.id('flocA'), 'qty', 6)),
    null, 'FIX', '');
  perform wms_test.reset_user();
end $$;

-- A correction, as the caller of the app sends it. Values left out keep what the label already says.
create function wms_test.correct(p_qty text default null, p_product text default null, p_place text default null,
                                 p_info text default null, p_version integer default null, p_tag text default 'ftag')
returns text language plpgsql as $$
declare
  v public.qr_tags;
begin
  select * into v from public.qr_tags where id = wms_test.id(p_tag);
  return wms_test.try_sql(format('select public.correct_qr_tag(%L, %s, %L, %L, %L, %L, %L)',
    v.id, coalesce(p_version, v.version), coalesce(wms_test.id(p_product), v.product_id),
    coalesce(wms_test.id(p_place), v.location_id), coalesce(p_qty, v.qty::text), coalesce(p_info, v.info), v.photo));
end $$;

do $$
declare
  v_docs bigint;
  v_tag public.qr_tags;
  v_event jsonb;
begin
  select count(*) into v_docs from public.stock_documents;

  perform wms_test.as_user(wms_test.id('viewer'));
  perform wms_test.ok('viewer cannot correct a label', wms_test.correct('4') like 'ERR:forbidden%');
  perform wms_test.reset_user();

  perform wms_test.ok('anonymous visitors have no right to call the function',
    not has_function_privilege('anon', 'public.correct_qr_tag(uuid, integer, uuid, uuid, text, text, text)', 'execute'));

  perform wms_test.as_user(wms_test.id('operator'));
  perform wms_test.ok('the info of an out-of-date label can be edited without touching its quantity',
    wms_test.correct(p_info => 'Izoh') like 'OK%');
  perform wms_test.ok('6 cannot be written on the label while 4 are on the shelf', wms_test.correct('6') like 'ERR:invalid_input%');
  perform wms_test.ok('zero and text are not quantities', wms_test.correct('0') like 'ERR:invalid_input%'
    and wms_test.correct('ko''p') like 'ERR:invalid_input%');
  perform wms_test.ok('a stale version is refused', wms_test.correct('4', p_version => 1) like 'ERR:version_conflict%');
  perform wms_test.ok('the operator writes the 4 that are on the shelf', wms_test.correct('4') like 'OK%');
  perform wms_test.reset_user();

  select * into v_tag from public.qr_tags where id = wms_test.id('ftag');
  select detail into v_event from public.qr_tag_events where tag_id = v_tag.id order by id desc limit 1;
  perform wms_test.ok('the label says 4 now, its code is the same and the version went up',
    v_tag.qty = 4 and v_tag.version = 3 and v_tag.code like 'ANS-%');
  perform wms_test.ok('the history keeps the old and the new quantity and the name',
    v_event -> 'changed' = '["qty"]'::jsonb and (v_event ->> 'qty_from')::numeric = 8 and (v_event ->> 'qty_to')::numeric = 4
    and exists (select 1 from public.qr_tag_events where tag_id = v_tag.id and action = 'edited' and actor_name = 'Operator Test'));
  perform wms_test.ok('a correction posts no stock document and does not change the shelf',
    (select count(*) from public.stock_documents) = v_docs
    and (select qty from public.stock_balances where product_id = wms_test.id('fprod') and location_id = wms_test.id('flocA')) = 4);

  -- More goods arrive (the case the user met), and a second label takes 3 of them.
  perform wms_test.as_user(wms_test.id('operator'));
  perform public.post_stock_document('receipt', gen_random_uuid(),
    jsonb_build_array(jsonb_build_object('product_id', wms_test.id('fprod'), 'location_id', wms_test.id('flocA'), 'qty', 10)),
    null, 'FIX', '');
  perform public.create_qr_tag(gen_random_uuid(), wms_test.id('fprod'), wms_test.id('flocA'), '3', false, '', null);
  perform wms_test.ok('12 is too many: 14 on the shelf and 3 of them are under the other label', wms_test.correct('12') like 'ERR:invalid_input%');
  perform wms_test.ok('11 is what is left for this label', wms_test.correct('11') like 'OK%');
  -- The goods are moved by the stock screen, not with the label.
  perform public.post_stock_document('transfer', gen_random_uuid(),
    jsonb_build_array(jsonb_build_object('product_id', wms_test.id('fprod'), 'from_location_id', wms_test.id('flocA'),
                                         'to_location_id', wms_test.id('flocB'), 'qty', 11)),
    null, 'FIX', '');
  select count(*) into v_docs from public.stock_documents;
  perform wms_test.ok('the label is put on the place where the goods are now', wms_test.correct(p_place => 'flocB') like 'OK%');
  perform wms_test.ok('a product that is not on that shelf cannot be written on the label',
    wms_test.correct(p_product => 'fprod2') like 'ERR:invalid_input%');
  perform public.post_stock_document('receipt', gen_random_uuid(),
    jsonb_build_array(jsonb_build_object('product_id', wms_test.id('fprod2'), 'location_id', wms_test.id('flocB'), 'qty', 2)),
    null, 'FIX', '');
  select count(*) into v_docs from public.stock_documents;
  perform wms_test.ok('the label gets the other product and its quantity', wms_test.correct('2', p_product => 'fprod2') like 'OK%');
  perform wms_test.reset_user();

  select * into v_tag from public.qr_tags where id = wms_test.id('ftag');
  perform wms_test.ok('product, place and quantity are the new ones; no document was posted by the corrections',
    v_tag.product_id = wms_test.id('fprod2') and v_tag.location_id = wms_test.id('flocB') and v_tag.qty = 2
    and (select count(*) from public.stock_documents) = v_docs);
  perform wms_test.ok('the history names the old and the new place and product',
    exists (select 1 from public.qr_tag_events where tag_id = v_tag.id
              and detail ->> 'place_from' = 'Tuzatish skladi · FA-01' and detail ->> 'place_to' = 'Tuzatish skladi · FB-01')
    and exists (select 1 from public.qr_tag_events where tag_id = v_tag.id
              and detail ->> 'product_from' = 'Tuzatish stuli' and detail ->> 'product_to' = 'Boshqa stul'));

  -- A label that is written off or deleted is history and stays as it is.
  perform wms_test.as_user(wms_test.id('manager'));
  perform public.write_off_qr_tag(v_tag.id, 'Sinov uchun', v_tag.version, gen_random_uuid());
  perform wms_test.ok('a written-off label cannot be corrected', wms_test.correct('1') like 'ERR:invalid_input%');
  perform public.delete_qr_tag(v_tag.id, v_tag.version + 1);
  perform wms_test.ok('a deleted label cannot be corrected', wms_test.correct('1') like 'ERR:invalid_input%');
  perform wms_test.reset_user();

  perform wms_test.as_user(wms_test.id('admin'));
  -- Only the two products of this file: an earlier file puts test stock on shelves without documents on purpose.
  perform wms_test.ok('stock equals the ledger after all of it', not exists (select 1 from public.check_stock_integrity()
    where mismatch_product_id in (wms_test.id('fprod'), wms_test.id('fprod2'))));
  perform wms_test.reset_user();
end $$;

drop function wms_test.correct(text, text, text, text, integer, text);
