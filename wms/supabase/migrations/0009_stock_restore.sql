-- ANSEL UZ migration 0009: weekly snapshots keep their IDs, and a warehouse's stock can be restored from a snapshot.
--
-- 1. save_stock_snapshot stores warehouse_id, location_id and product_id with every line (the names stay for the
--    reports). Snapshots saved before this migration have no IDs and cannot be restored.
-- 2. preview_stock_restore shows, for one warehouse, what would change to bring its stock back to a snapshot.
-- 3. restore_stock_snapshot posts that difference as ONE adjustment document in the ledger. Nothing is overwritten.
--    Only the lines of the snapshot are restored: a product that is not in the snapshot is not touched, so goods
--    received after the snapshot stay. Lines whose product or location is inactive are skipped and shown as such.
--    Managers and administrators only. A reason is required. Posting the same key twice posts once.

create or replace function public.save_stock_snapshot(p_week_key text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor public.profiles;
  v_items jsonb;
  v_count integer;
  v_now timestamptz := now();
begin
  v_actor := public.require_role(array['manager', 'admin']);
  if p_week_key is null or p_week_key !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
    raise exception 'invalid_input' using errcode = '22023', detail = 'week_key: YYYY-MM-DD';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'warehouse', w.name, 'warehouse_id', w.id, 'location', l.code, 'location_name', l.name, 'location_id', l.id,
           'product', p.name, 'product_id', p.id, 'sku', p.sku, 'unit', p.unit_code, 'qty', b.qty, 'min', p.min_stock)
         order by w.name, l.code, p.name), '[]'::jsonb),
         count(*)::integer
    into v_items, v_count
    from public.stock_balances b
    join public.products   p on p.id = b.product_id
    join public.locations  l on l.id = b.location_id
    join public.warehouses w on w.id = l.warehouse_id;

  insert into public.stock_snapshots (week_key, taken_at, taken_by, taken_by_name, line_count, items)
  values (p_week_key, v_now, v_actor.id, v_actor.full_name, v_count, v_items)
  on conflict (week_key) do update set
    taken_at = excluded.taken_at,
    taken_by = excluded.taken_by,
    taken_by_name = excluded.taken_by_name,
    line_count = excluded.line_count,
    items = excluded.items;

  perform public.log_activity(v_actor, 'snapshot', 'stock_snapshot', p_week_key, jsonb_build_object('lines', v_count));

  return jsonb_build_object('week_key', p_week_key, 'taken_at', v_now, 'taken_by_name', v_actor.full_name,
                            'line_count', v_count, 'items', v_items);
end;
$$;

-- The lines of one warehouse in one snapshot, with the stock as it is now. Internal: used by the two functions below.
create or replace function public.stock_restore_plan(p_week_key text, p_warehouse uuid)
returns table (
  product_id uuid, location_id uuid, sku text, product_name text, location_code text, unit_code text,
  snapshot_qty numeric, current_qty numeric, delta numeric, status text)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select sn.product_id, sn.location_id, p.sku, p.name, l.code, p.unit_code,
         sn.snapshot_qty,
         coalesce(b.qty, 0),
         sn.snapshot_qty - coalesce(b.qty, 0),
         case when not p.active or not l.active then 'inactive'
              when sn.snapshot_qty = coalesce(b.qty, 0) then 'same'
              else 'change' end
    from (
      select x.product_id, x.location_id, x.qty as snapshot_qty
        from public.stock_snapshots s
        cross join lateral jsonb_to_recordset(s.items)
          as x(product_id uuid, location_id uuid, warehouse_id uuid, qty numeric)
       where s.week_key = p_week_key and x.warehouse_id = p_warehouse
    ) sn
    join public.products  p on p.id = sn.product_id
    join public.locations l on l.id = sn.location_id
    left join public.stock_balances b on b.product_id = sn.product_id and b.location_id = sn.location_id
   order by l.code, p.name;
$$;

create or replace function public.preview_stock_restore(p_week_key text, p_warehouse uuid)
returns table (
  product_id uuid, location_id uuid, sku text, product_name text, location_code text, unit_code text,
  snapshot_qty numeric, current_qty numeric, delta numeric, status text)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.require_role(array['manager', 'admin']);
  if p_week_key is null or p_week_key !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
    raise exception 'invalid_input' using errcode = '22023', detail = 'week_key: YYYY-MM-DD';
  end if;
  return query select * from public.stock_restore_plan(p_week_key, p_warehouse);
end;
$$;

create or replace function public.restore_stock_snapshot(
  p_week_key text, p_warehouse uuid, p_idempotency_key uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor public.profiles;
  v_reason text;
  v_lines jsonb;
  v_count integer;
  v_result jsonb;
begin
  v_actor := public.require_role(array['manager', 'admin']);
  if p_week_key is null or p_week_key !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
    raise exception 'invalid_input' using errcode = '22023', detail = 'week_key: YYYY-MM-DD';
  end if;
  if p_warehouse is null or p_idempotency_key is null then
    raise exception 'invalid_input' using errcode = '22023', detail = 'warehouse and idempotency key are required';
  end if;
  v_reason := public.clean_text(p_reason, 'reason', 3, 200);
  if not exists (select 1 from public.stock_snapshots where week_key = p_week_key) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if not exists (select 1 from public.warehouses where id = p_warehouse) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  -- The same key again (for example after a lost connection): return the earlier posting, post nothing.
  if exists (select 1 from public.stock_documents where idempotency_key = p_idempotency_key) then
    select jsonb_build_object('status', 'duplicate', 'document_id', d.id, 'doc_no', d.doc_no, 'line_count', d.line_count)
      into v_result
      from public.stock_documents d
     where d.idempotency_key = p_idempotency_key;
    return v_result;
  end if;

  -- Lock the balances of this warehouse's snapshot lines first, in a fixed order (the same order the posting function
  -- uses), so the difference below is computed from stock that cannot change until this transaction ends.
  perform 1
    from public.stock_balances b
    join (
      select x.product_id, x.location_id
        from public.stock_snapshots s
        cross join lateral jsonb_to_recordset(s.items)
          as x(product_id uuid, location_id uuid, warehouse_id uuid)
       where s.week_key = p_week_key and x.warehouse_id = p_warehouse
    ) sn on sn.product_id = b.product_id and sn.location_id = b.location_id
   order by b.product_id, b.location_id
     for update of b;

  select coalesce(jsonb_agg(jsonb_build_object('product_id', pl.product_id, 'location_id', pl.location_id,
                                               'qty', pl.delta) order by pl.location_code, pl.product_name), '[]'::jsonb),
         count(*)::integer
    into v_lines, v_count
    from public.stock_restore_plan(p_week_key, p_warehouse) pl
   where pl.status = 'change';

  if v_count = 0 then
    raise exception 'invalid_input' using errcode = '22023',
      detail = 'nothing to restore: the stock of this warehouse already equals the snapshot (or the lines are inactive)';
  end if;

  v_result := public.post_stock_document('adjustment', p_idempotency_key, v_lines, null,
                                         'ZAXIRA-' || p_week_key,
                                         'Ostatkani ' || p_week_key || ' holatiga tiklash: ' || v_reason);

  perform public.log_activity(v_actor, 'restore', 'stock_snapshot', p_week_key,
                              jsonb_build_object('warehouse_id', p_warehouse, 'lines', v_count,
                                                 'doc_no', v_result ->> 'doc_no'));

  return v_result || jsonb_build_object('week_key', p_week_key, 'lines', v_count);
end;
$$;

revoke all on function public.save_stock_snapshot(text) from public, anon;
revoke all on function public.stock_restore_plan(text, uuid) from public, anon, authenticated;
revoke all on function public.preview_stock_restore(text, uuid) from public, anon;
revoke all on function public.restore_stock_snapshot(text, uuid, uuid, text) from public, anon;
grant execute on function public.save_stock_snapshot(text) to authenticated;
grant execute on function public.preview_stock_restore(text, uuid) to authenticated;
grant execute on function public.restore_stock_snapshot(text, uuid, uuid, text) to authenticated;
