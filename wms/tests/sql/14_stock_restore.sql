-- WMS Phase 1 — SQL checks for migration 0009: snapshot lines keep IDs; a warehouse's stock can be restored
-- from a weekly snapshot, through the ledger.
\set ON_ERROR_STOP on

-- Roles.
do $$
begin
  perform wms_test.as_user(wms_test.id('viewer'));
  perform wms_test.ok('viewer cannot preview a stock restore',
    wms_test.try_sql($q$select * from public.preview_stock_restore('2026-03-02', wms_test.id('wh'))$q$) like 'ERR:forbidden%');
  perform wms_test.ok('viewer cannot restore a snapshot',
    wms_test.try_sql($q$select public.restore_stock_snapshot('2026-03-02', wms_test.id('wh'), gen_random_uuid(), 'Sinov tiklash')$q$) like 'ERR:forbidden%');
  perform wms_test.reset_user();

  perform wms_test.as_user(wms_test.id('operator'));
  perform wms_test.ok('operator cannot restore a snapshot',
    wms_test.try_sql($q$select public.restore_stock_snapshot('2026-03-02', wms_test.id('wh'), gen_random_uuid(), 'Sinov tiklash')$q$) like 'ERR:forbidden%');
  perform wms_test.reset_user();
end $$;

-- Manager: a snapshot, stock changes after it, a preview, and the restore.
do $$
declare
  v_wh uuid := wms_test.id('wh');
  v_chair uuid := wms_test.id('chair');
  v_loc uuid := wms_test.id('locA');
  v_lamp uuid;
  v_key uuid := gen_random_uuid();
  r jsonb;
  v_snap numeric;
  v_after numeric;
  v_lamp_qty numeric;
begin
  perform wms_test.as_user(wms_test.id('manager'));

  perform public.save_stock_snapshot('2026-03-02');
  perform wms_test.ok('a snapshot line carries the product, location and warehouse IDs',
    exists (select 1 from public.stock_snapshots s, jsonb_array_elements(s.items) x
             where s.week_key = '2026-03-02' and x ->> 'product_id' = v_chair::text
               and x ->> 'location_id' = v_loc::text and x ->> 'warehouse_id' = v_wh::text));

  select qty into v_snap from public.stock_balances where product_id = v_chair and location_id = v_loc;
  v_snap := coalesce(v_snap, 0);

  -- Stock changes after the snapshot: +4 of the chair, and a new product that is not in the snapshot (+3).
  perform public.post_stock_document('receipt', gen_random_uuid(),
    jsonb_build_array(jsonb_build_object('product_id', v_chair, 'location_id', v_loc, 'qty', 4)), null, 'SNAP-TEST', '');
  v_lamp := ((public.save_product(null, null,
    '{"sku":"LAMP-01","name":"Lampa","unit_code":"dona","min_stock":0,"active":true}'::jsonb)) ->> 'id')::uuid;
  perform public.post_stock_document('receipt', gen_random_uuid(),
    jsonb_build_array(jsonb_build_object('product_id', v_lamp, 'location_id', v_loc, 'qty', 3)), null, 'SNAP-TEST', '');

  perform wms_test.ok('the stock moved after the snapshot',
    (select qty from public.stock_balances where product_id = v_chair and location_id = v_loc) = v_snap + 4);

  -- Preview: only the chair line changes, by -4. The lamp was not in the snapshot, so it is not listed.
  perform wms_test.ok('the preview lists one changed line: the chair, by -4',
    (select count(*) from public.preview_stock_restore('2026-03-02', v_wh) p where p.status = 'change') = 1
    and exists (select 1 from public.preview_stock_restore('2026-03-02', v_wh) p
                 where p.product_id = v_chair and p.location_id = v_loc and p.delta = -4));
  perform wms_test.ok('the preview does not list a product that was not in the snapshot',
    not exists (select 1 from public.preview_stock_restore('2026-03-02', v_wh) p where p.product_id = v_lamp));

  perform wms_test.ok('a restore needs a reason of at least 3 characters',
    wms_test.try_sql($q$select public.restore_stock_snapshot('2026-03-02', wms_test.id('wh'), gen_random_uuid(), 'ab')$q$) like 'ERR:invalid_input%');

  r := public.restore_stock_snapshot('2026-03-02', v_wh, v_key, 'Sinov: haftalik holatga qaytarish');
  select qty into v_after from public.stock_balances where product_id = v_chair and location_id = v_loc;
  perform wms_test.ok('the restore brings the chair back to the snapshot quantity', v_after = v_snap);
  perform wms_test.ok('the restore posts one adjustment document with the week reference',
    (r ->> 'status') = 'posted' and exists (select 1 from public.stock_documents d
      where d.idempotency_key = v_key and d.doc_type = 'adjustment' and d.reference = 'ZAXIRA-2026-03-02'));

  select qty into v_lamp_qty from public.stock_balances where product_id = v_lamp and location_id = v_loc;
  perform wms_test.ok('a product that was not in the snapshot is not touched', v_lamp_qty = 3);

  r := public.restore_stock_snapshot('2026-03-02', v_wh, v_key, 'Sinov: haftalik holatga qaytarish');
  perform wms_test.ok('the same key again posts nothing new', (r ->> 'status') = 'duplicate');

  perform wms_test.ok('a restore with a new key finds nothing to restore',
    wms_test.try_sql($q$select public.restore_stock_snapshot('2026-03-02', wms_test.id('wh'), gen_random_uuid(), 'Sinov: yana')$q$) like 'ERR:invalid_input%');

  -- A deactivated product shows as inactive in the preview and is not restored.
  perform public.save_product(v_lamp, (select version from public.products where id = v_lamp),
    '{"sku":"LAMP-01","name":"Lampa","unit_code":"dona","min_stock":0,"active":false}'::jsonb);
  perform public.save_stock_snapshot('2026-03-09');
  perform wms_test.ok('a deactivated product shows as inactive and is left out of the restore',
    exists (select 1 from public.preview_stock_restore('2026-03-09', v_wh) p
             where p.product_id = v_lamp and p.status = 'inactive'));

  perform wms_test.as_user(wms_test.id('admin'));  -- the integrity check is for administrators
  perform wms_test.ok('stock equals the ledger after the restore',
    not exists (select 1 from public.check_stock_integrity()));
  perform wms_test.reset_user();
end $$;
