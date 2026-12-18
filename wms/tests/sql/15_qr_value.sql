-- WMS — SQL checks for migration 0010: QR tags (label, move between warehouses, write-off, delete, history),
-- the USD rate and the stock value per warehouse.
\set ON_ERROR_STOP on

-- Setup: two warehouses, places in each, a product with a cost price (so'm), and stock.
do $$
declare
  r jsonb;
  v_prod jsonb;
begin
  perform wms_test.as_user(wms_test.id('admin'));
  r := public.save_warehouse(null, null, '{"code":"qrw1","name":"QR sklad 1"}');
  insert into wms_test.ids values ('qwh1', (r ->> 'id')::uuid);
  r := public.save_warehouse(null, null, '{"code":"qrw2","name":"QR sklad 2"}');
  insert into wms_test.ids values ('qwh2', (r ->> 'id')::uuid);
  perform wms_test.reset_user();
end $$;

do $$
declare
  r jsonb;
begin
  perform wms_test.as_user(wms_test.id('manager'));
  r := public.save_location(null, null, jsonb_build_object('warehouse_id', wms_test.id('qwh1'), 'code', 'qa-01', 'name', 'QR qator A'));
  insert into wms_test.ids values ('qlocA', (r ->> 'id')::uuid);
  r := public.save_location(null, null, jsonb_build_object('warehouse_id', wms_test.id('qwh1'), 'code', 'qb-01', 'name', 'QR qator B'));
  insert into wms_test.ids values ('qlocB', (r ->> 'id')::uuid);
  r := public.save_location(null, null, jsonb_build_object('warehouse_id', wms_test.id('qwh2'), 'code', 'qc-01', 'name', 'QR qator C'));
  insert into wms_test.ids values ('qlocC', (r ->> 'id')::uuid);
  r := public.save_product(null, null,
    '{"sku":"QRP-01","name":"QR stul","unit_code":"dona","min_stock":0,"cost_price":1500,"sale_price":2000,"active":true}');
  insert into wms_test.ids values ('qprod', (r ->> 'id')::uuid);
  perform public.post_stock_document('receipt', gen_random_uuid(),
    jsonb_build_array(jsonb_build_object('product_id', wms_test.id('qprod'), 'location_id', wms_test.id('qlocA'), 'qty', 10)),
    null, 'QR-TEST', '');
  perform wms_test.reset_user();
end $$;

-- ===================== roles and direct access =====================
do $$
declare
  v_photo constant text := 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
begin
  perform wms_test.as_user(wms_test.id('viewer'));
  perform wms_test.ok('viewer cannot set the USD rate',
    wms_test.try_sql($q$select public.set_usd_rate(12000)$q$) like 'ERR:forbidden%');
  perform wms_test.ok('viewer cannot see the stock value',
    wms_test.try_sql($q$select * from public.stock_value_by_warehouse()$q$) like 'ERR:forbidden%');
  perform wms_test.ok('viewer cannot create a QR tag',
    wms_test.try_sql($q$select public.create_qr_tag(gen_random_uuid(), wms_test.id('qprod'), wms_test.id('qlocA'), '1', false, '', null)$q$) like 'ERR:forbidden%');
  perform wms_test.ok('viewer cannot write off a QR tag',
    wms_test.try_sql($q$select public.write_off_qr_tag(gen_random_uuid(), 'Sinov sabab', 1, gen_random_uuid())$q$) like 'ERR:forbidden%');
  perform wms_test.ok('viewer cannot insert a QR tag directly',
    wms_test.try_sql($q$insert into public.qr_tags (code, product_id, location_id, qty) values ('ANS-0000000001', wms_test.id('qprod'), wms_test.id('qlocA'), 1)$q$) like 'ERR:permission denied%');
  perform wms_test.ok('viewer cannot insert an exchange rate directly',
    wms_test.try_sql($q$insert into public.exchange_rates (rate) values (1)$q$) like 'ERR:permission denied%');
  perform wms_test.ok('viewer can look up a QR code (an unknown code is simply not found)',
    wms_test.try_sql($q$select public.qr_tag_lookup('ANS-0000000000')$q$) like 'ERR:not_found%');
  perform wms_test.reset_user();

  perform wms_test.as_user(wms_test.id('operator'));
  perform wms_test.ok('operator cannot set the USD rate',
    wms_test.try_sql($q$select public.set_usd_rate(12000)$q$) like 'ERR:forbidden%');
  perform wms_test.ok('operator cannot see the stock value',
    wms_test.try_sql($q$select * from public.stock_value_by_warehouse()$q$) like 'ERR:forbidden%');
  perform wms_test.ok('operator cannot write off a QR tag',
    wms_test.try_sql($q$select public.write_off_qr_tag(gen_random_uuid(), 'Sinov sabab', 1, gen_random_uuid())$q$) like 'ERR:forbidden%');
  perform wms_test.ok('operator cannot delete a QR tag',
    wms_test.try_sql($q$select public.delete_qr_tag(gen_random_uuid(), 1)$q$) like 'ERR:forbidden%');
  perform wms_test.ok('operator cannot update a QR tag directly',
    wms_test.try_sql($q$update public.qr_tags set info = 'x'$q$) like 'ERR:permission denied%');
  perform wms_test.reset_user();

  perform wms_test.as_user(wms_test.id('stranger'));
  perform wms_test.ok('an inactive user cannot create a QR tag',
    wms_test.try_sql($q$select public.create_qr_tag(gen_random_uuid(), wms_test.id('qprod'), wms_test.id('qlocA'), '1', false, '', null)$q$) like 'ERR:account_inactive%');
  perform wms_test.ok('an inactive user sees no QR tags',
    (select count(*) from public.qr_tags) = 0);
  perform wms_test.reset_user();

  perform wms_test.as_anon();
  perform wms_test.ok('an anonymous visitor cannot read QR tags',
    wms_test.try_sql($q$select count(*) from public.qr_tags$q$) like 'ERR:permission denied%');
  perform wms_test.ok('an anonymous visitor cannot look up a QR code',
    wms_test.try_sql($q$select public.qr_tag_lookup('ANS-0000000000')$q$) like 'ERR:permission denied%');
  perform wms_test.reset_user();
end $$;

-- ===================== USD rate and stock value (manager; so'm and dollars) =====================
do $$
declare
  r jsonb;
  v_value numeric;
begin
  perform wms_test.as_user(wms_test.id('manager'));
  r := public.set_usd_rate(12850.5);
  perform wms_test.ok('the manager sets the USD rate (so''m for 1 USD), kept with two decimals',
    (r ->> 'rate')::numeric = 12850.50);
  perform wms_test.ok('a zero or negative USD rate is refused',
    wms_test.try_sql($q$select public.set_usd_rate(0)$q$) like 'ERR:invalid_input%'
    and wms_test.try_sql($q$select public.set_usd_rate(-5)$q$) like 'ERR:invalid_input%');

  select value_uzs into v_value from public.stock_value_by_warehouse() where warehouse_id = wms_test.id('qwh1');
  perform wms_test.ok('the stock value is quantity times cost price in so''m (10 x 1500 = 15000)',
    v_value = 15000);
  perform wms_test.ok('a warehouse with no stock is listed with value 0',
    (select value_uzs from public.stock_value_by_warehouse() where warehouse_id = wms_test.id('qwh2')) = 0);
  perform wms_test.reset_user();
end $$;

-- ===================== labels: create (operator) =====================
do $$
declare
  r jsonb;
  k1 uuid := gen_random_uuid();
  v_tag_a uuid;
  v_tag_b uuid;
  v_photo constant text := 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
begin
  perform wms_test.as_user(wms_test.id('operator'));

  r := public.create_qr_tag(k1, wms_test.id('qprod'), wms_test.id('qlocA'), '4', false, 'Qora rang', null);
  v_tag_a := (r ->> 'id')::uuid;
  insert into wms_test.ids values ('tagA', v_tag_a);
  perform wms_test.ok('the operator labels 4 units that are on the shelf; the answer has a code like ANS-XXXXXXXXXX',
    (r ->> 'status') = 'posted' and (r ->> 'code') ~ '^ANS-[0-9A-F]{10}$');
  perform wms_test.ok('labelling does not change the stock (still 10 on the shelf)',
    wms_test.qty_at('qprod', 'qlocA') = 10);

  perform wms_test.ok('the same request key again returns the same tag and creates nothing',
    (public.create_qr_tag(k1, wms_test.id('qprod'), wms_test.id('qlocA'), '4', false, 'Qora rang', null) ->> 'status') = 'duplicate'
    and (select count(*) from public.qr_tags where create_key = k1) = 1);

  perform wms_test.ok('a label cannot take more than the free quantity (6 free, asked 7)',
    wms_test.try_sql($q$select public.create_qr_tag(gen_random_uuid(), wms_test.id('qprod'), wms_test.id('qlocA'), '7', false, '', null)$q$) like 'ERR:invalid_input|qty:%');

  r := public.create_qr_tag(gen_random_uuid(), wms_test.id('qprod'), wms_test.id('qlocA'), '6', false, '', null);
  v_tag_b := (r ->> 'id')::uuid;
  insert into wms_test.ids values ('tagB', v_tag_b);
  perform wms_test.ok('the free quantity can be labelled in full (6 more)', (r ->> 'status') = 'posted');

  perform wms_test.ok('a quantity of zero or a word is refused',
    wms_test.try_sql($q$select public.create_qr_tag(gen_random_uuid(), wms_test.id('qprod'), wms_test.id('qlocB'), '0', false, '', null)$q$) like 'ERR:invalid_input%'
    and wms_test.try_sql($q$select public.create_qr_tag(gen_random_uuid(), wms_test.id('qprod'), wms_test.id('qlocB'), 'abc', false, '', null)$q$) like 'ERR:invalid_input%');
  perform wms_test.ok('info longer than 500 characters is refused',
    wms_test.try_sql($q$select public.create_qr_tag(gen_random_uuid(), wms_test.id('qprod'), wms_test.id('qlocB'), '1', false, repeat('a', 501), null)$q$) like 'ERR:invalid_input%');
  perform wms_test.ok('a photo that is not a JPEG data picture is refused',
    wms_test.try_sql($q$select public.create_qr_tag(gen_random_uuid(), wms_test.id('qprod'), wms_test.id('qlocB'), '1', false, '', 'data:image/png;base64,AAAA')$q$) like 'ERR:invalid_input%');

  -- Receive with the label: a receipt and a label in one request, with a photo.
  r := public.create_qr_tag(gen_random_uuid(), wms_test.id('qprod'), wms_test.id('qlocB'), '5', true, 'Yangi kirim', v_photo);
  insert into wms_test.ids values ('tagC', (r ->> 'id')::uuid);
  perform wms_test.ok('receiving with a label adds the goods to the shelf and posts a receipt',
    wms_test.qty_at('qprod', 'qlocB') = 5 and (r ->> 'doc_no') like 'KIR-%');
  perform wms_test.reset_user();
end $$;

-- ===================== edit (operator): version check, info and photo =====================
do $$
declare
  v_photo constant text := 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
  r jsonb;
begin
  perform wms_test.as_user(wms_test.id('viewer'));
  perform wms_test.ok('viewer cannot edit a QR tag',
    wms_test.try_sql($q$select public.update_qr_tag(wms_test.id('tagA'), 1, 'x', null)$q$) like 'ERR:forbidden%');
  perform wms_test.reset_user();

  perform wms_test.as_user(wms_test.id('operator'));
  perform wms_test.ok('an edit with an old version is refused (nothing overwritten)',
    wms_test.try_sql($q$select public.update_qr_tag(wms_test.id('tagA'), 2, 'Eski', null)$q$) like 'ERR:version_conflict%');
  r := public.update_qr_tag(wms_test.id('tagA'), 1, 'Qora rang, 2-qator', v_photo);
  perform wms_test.ok('the operator edits the info and the photo; the version goes up',
    (r ->> 'version')::int = 2 and (select info from public.qr_tags where id = wms_test.id('tagA')) = 'Qora rang, 2-qator'
    and (select photo from public.qr_tags where id = wms_test.id('tagA')) = v_photo);
  perform wms_test.ok('an edit that changes nothing adds no history line',
    (public.update_qr_tag(wms_test.id('tagA'), 2, 'Qora rang, 2-qator', v_photo) ->> 'version')::int = 3
    and (select count(*) from public.qr_tag_events where tag_id = wms_test.id('tagA') and action = 'edited') = 1);
  perform wms_test.reset_user();
end $$;

-- ===================== move between warehouses (operator) =====================
do $$
declare
  k_move uuid := gen_random_uuid();
  r jsonb;
begin
  perform wms_test.as_user(wms_test.id('operator'));
  perform wms_test.ok('a stale move is refused (version changed)',
    wms_test.try_sql($q$select public.move_qr_tag(wms_test.id('tagA'), wms_test.id('qlocC'), 1, gen_random_uuid())$q$) like 'ERR:version_conflict%');

  r := public.move_qr_tag(wms_test.id('tagA'), wms_test.id('qlocC'), 3, k_move);
  perform wms_test.ok('the tag moves to warehouse 2: 4 leave place A and arrive at place C',
    (r ->> 'status') = 'posted' and (r ->> 'doc_no') like 'KCH-%'
    and wms_test.qty_at('qprod', 'qlocA') = 6 and wms_test.qty_at('qprod', 'qlocC') = 4);
  perform wms_test.ok('the tag now shows the new place',
    (select location_id from public.qr_tags where id = wms_test.id('tagA')) = wms_test.id('qlocC'));
  perform wms_test.ok('the same move request again moves nothing',
    (public.move_qr_tag(wms_test.id('tagA'), wms_test.id('qlocC'), 4, k_move) ->> 'status') = 'duplicate'
    and wms_test.qty_at('qprod', 'qlocC') = 4 and wms_test.qty_at('qprod', 'qlocA') = 6);
  perform wms_test.ok('a move to the place the tag is already in is refused',
    wms_test.try_sql($q$select public.move_qr_tag(wms_test.id('tagA'), wms_test.id('qlocC'), 4, gen_random_uuid())$q$) like 'ERR:invalid_input%');
  perform wms_test.reset_user();
end $$;

-- ===================== lookup: where the goods are and their history =====================
do $$
declare
  r jsonb;
  v_code text;
begin
  select code into v_code from public.qr_tags where id = wms_test.id('tagA');
  perform wms_test.as_user(wms_test.id('viewer'));
  r := public.qr_tag_lookup(lower(v_code));
  perform wms_test.ok('a lookup in lower case finds the tag and shows its product, warehouse and place',
    (r -> 'product' ->> 'name') = 'QR stul' and (r -> 'warehouse' ->> 'name') = 'QR sklad 2'
    and (r -> 'location' ->> 'code') = 'QC-01');
  perform wms_test.ok('the lookup shows the goods on the shelf and the free quantity',
    (r ->> 'on_shelf')::numeric = 4 and (r ->> 'free_qty')::numeric = 0);
  perform wms_test.ok('the history lists the most recent action first (moved, then edited, then created)',
    (r -> 'events' -> 0 ->> 'action') = 'moved' and (r -> 'events' -> 2 ->> 'action') = 'created'
    and jsonb_array_length(r -> 'events') = 3);
  perform wms_test.ok('the history shows who created the tag',
    (r -> 'events' -> 2 ->> 'actor_name') = 'Operator Test');
  perform wms_test.reset_user();
end $$;

-- ===================== write-off (manager): stays in the history =====================
do $$
declare
  r jsonb;
  k_wo uuid := gen_random_uuid();
begin
  perform wms_test.as_user(wms_test.id('operator'));
  perform wms_test.ok('an operator cannot write off a tag',
    wms_test.try_sql($q$select public.write_off_qr_tag(wms_test.id('tagA'), 'Singan', 3, gen_random_uuid())$q$) like 'ERR:forbidden%');
  perform wms_test.reset_user();

  perform wms_test.as_user(wms_test.id('manager'));
  perform wms_test.ok('a write-off reason shorter than 3 characters is refused',
    wms_test.try_sql($q$select public.write_off_qr_tag(wms_test.id('tagA'), 'ab', 3, gen_random_uuid())$q$) like 'ERR:invalid_input%');
  perform wms_test.ok('a write-off with an old version is refused',
    wms_test.try_sql($q$select public.write_off_qr_tag(wms_test.id('tagA'), 'Singan, yaroqsiz', 2, gen_random_uuid())$q$) like 'ERR:version_conflict%');

  r := public.write_off_qr_tag(wms_test.id('tagA'), 'Singan, yaroqsiz', 4, k_wo);
  perform wms_test.ok('the write-off posts an adjustment: the 4 units leave place C',
    (r ->> 'status') = 'posted' and (r ->> 'qty')::numeric = 4 and wms_test.qty_at('qprod', 'qlocC') = 0);
  perform wms_test.ok('the write-off document names the tag and carries the reason',
    exists (select 1 from public.stock_documents d
             where d.idempotency_key = k_wo and d.doc_type = 'adjustment'
               and d.reference = 'SPISANIE QR ' || (select code from public.qr_tags where id = wms_test.id('tagA'))
               and d.note = 'Spisanie: Singan, yaroqsiz'));
  perform wms_test.ok('the tag keeps its row and shows status written_off, reason and who wrote it off',
    exists (select 1 from public.qr_tags t where t.id = wms_test.id('tagA') and t.status = 'written_off'
             and t.write_off_reason = 'Singan, yaroqsiz' and t.written_off_by_name = 'Manager Test'));
  perform wms_test.ok('the same write-off request again posts nothing',
    (public.write_off_qr_tag(wms_test.id('tagA'), 'Singan, yaroqsiz', 4, k_wo) ->> 'status') = 'duplicate'
    and wms_test.qty_at('qprod', 'qlocC') = 0);
  perform wms_test.ok('a tag that is already written off cannot be written off again',
    wms_test.try_sql($q$select public.write_off_qr_tag(wms_test.id('tagA'), 'Yana', 4, gen_random_uuid())$q$) like 'ERR:invalid_input%');
  perform wms_test.reset_user();
end $$;

-- ===================== delete (manager): marked only, nothing removed =====================
do $$
declare
  r jsonb;
begin
  perform wms_test.as_user(wms_test.id('manager'));
  r := public.delete_qr_tag(wms_test.id('tagB'), 1);
  perform wms_test.ok('the manager deletes an active label; the goods stay on the shelf',
    (r ->> 'status') = 'deleted' and wms_test.qty_at('qprod', 'qlocA') = 6);
  perform wms_test.ok('a deleted label is kept: the row stays and shows who deleted it',
    exists (select 1 from public.qr_tags t where t.id = wms_test.id('tagB') and t.deleted_at is not null
             and t.deleted_by_name = 'Manager Test'));
  perform wms_test.ok('deleting the same label again is refused',
    wms_test.try_sql($q$select public.delete_qr_tag(wms_test.id('tagB'), 2)$q$) like 'ERR:invalid_input%');
  perform wms_test.ok('a deleted label cannot be moved',
    wms_test.try_sql($q$select public.move_qr_tag(wms_test.id('tagB'), wms_test.id('qlocC'), 2, gen_random_uuid())$q$) like 'ERR:invalid_input%');
  perform wms_test.reset_user();

  perform wms_test.as_user(wms_test.id('operator'));
  perform wms_test.ok('the freed quantity of place A can be labelled again by the operator (6 free after the delete)',
    (public.create_qr_tag(gen_random_uuid(), wms_test.id('qprod'), wms_test.id('qlocA'), '6', false, 'Qayta', null) ->> 'status') = 'posted');
  perform wms_test.reset_user();
end $$;

-- ===================== value after the moves and the write-off (manager) =====================
do $$
begin
  perform wms_test.as_user(wms_test.id('manager'));
  perform wms_test.ok('warehouse 1 value: place A 6 + place B 5 = 11 x 1500 = 16500 so''m',
    (select value_uzs from public.stock_value_by_warehouse() where warehouse_id = wms_test.id('qwh1')) = 16500);
  perform wms_test.ok('warehouse 2 value is 0 after the write-off',
    (select value_uzs from public.stock_value_by_warehouse() where warehouse_id = wms_test.id('qwh2')) = 0);
  perform wms_test.reset_user();
end $$;

-- ===================== history kept in the database (owner view) =====================
do $$
begin
  perform wms_test.ok('the tags are not removed: A (written off), B (deleted) and C (active) are all still in the table',
    (select count(*) from public.qr_tags where id in (wms_test.id('tagA'), wms_test.id('tagB'), wms_test.id('tagC'))) = 3);
  perform wms_test.ok('place A: 6 on the shelf, the re-label covers all 6, so 0 is free (a deleted label is not counted)',
    public.qr_free_qty(wms_test.id('qprod'), wms_test.id('qlocA')) = 0);
  perform wms_test.ok('the activity log keeps who wrote off the tag',
    exists (select 1 from public.activity_log where action = 'write_off' and entity = 'qr_tag'
             and entity_id = wms_test.id('tagA')::text and actor_name = 'Manager Test'));
  perform wms_test.ok('the activity log keeps who deleted the tag',
    exists (select 1 from public.activity_log where action = 'delete' and entity = 'qr_tag'
             and entity_id = wms_test.id('tagB')::text and actor_name = 'Manager Test'));
  perform wms_test.ok('the USD rate change is kept in the log with the rate',
    exists (select 1 from public.activity_log where action = 'update' and entity = 'exchange_rate'
             and actor_name = 'Manager Test'));
  perform wms_test.reset_user();
end $$;

-- ===================== the exchange-rate history is append-only =====================
do $$
begin
  perform wms_test.as_user(wms_test.id('manager'));
  perform public.set_usd_rate(12900);
  perform wms_test.ok('a new rate keeps the earlier one (two rows)',
    (select count(*) from public.exchange_rates) = 2);
  perform wms_test.reset_user();

  perform wms_test.as_user(wms_test.id('viewer'));
  perform wms_test.ok('a viewer reads the rate history',
    (select count(*) from public.exchange_rates) = 2);
  perform wms_test.reset_user();

  perform wms_test.as_user(wms_test.id('admin'));  -- the integrity check is for administrators
  perform wms_test.ok('stock equals the ledger after the QR moves and the write-off',
    not exists (select 1 from public.check_stock_integrity()));
  perform wms_test.reset_user();
end $$;
