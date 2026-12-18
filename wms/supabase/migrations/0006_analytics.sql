-- WMS Phase 1 — 0006: analytics. How much and how often goods are taken out (olish), how long the stock
-- lasts at that pace, the trend against the previous period, the value of the stock at cost price, and a
-- suggested order quantity. Read only: it changes nothing. Managers and administrators only.
--
-- Rules, stated so the numbers can be checked by hand:
--  * "taken out" = dispatch lines only. Transfers move stock between places and adjustments are counts,
--    so neither is counted as consumption.
--  * daily rate = taken out in the period / days of history used. When the ledger is younger than the
--    period, only the days that exist are used (never fewer than 1), so a new system is not underestimated.
--  * days left = stock on hand / daily rate. Null when nothing was taken out in the period.
--  * trend = change against the previous period of the same length; null when there is not a full
--    previous period of history.
--  * stock value = stock on hand x current cost price (not FIFO or average cost).

create or replace function public.stock_analytics(
  p_days        integer default 30,
  p_target_days integer default 30,
  p_warehouse   uuid default null
)
returns table (
  product_id   uuid,
  sku          text,
  name         text,
  unit_code    text,
  cost_price   numeric,
  min_stock    numeric,
  on_hand      numeric,
  stock_value  numeric,
  out_qty      numeric,
  out_count    integer,
  prev_out_qty numeric,
  daily_rate   numeric,
  days_left    numeric,
  trend_pct    numeric,
  last_out_at  timestamptz,
  suggest_qty  numeric,
  period_days  integer
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_now   timestamptz := now();
  v_from  timestamptz;
  v_prev  timestamptz;
  v_days  integer;
begin
  perform public.require_role(array['admin', 'manager']);
  if p_days is null or p_days not between 1 and 365 then
    raise exception 'invalid_input' using errcode = '22023', detail = 'p_days: from 1 to 365';
  end if;
  if p_target_days is null or p_target_days not between 1 and 365 then
    raise exception 'invalid_input' using errcode = '22023', detail = 'p_target_days: from 1 to 365';
  end if;
  if p_warehouse is not null and not exists (select 1 from public.warehouses w where w.id = p_warehouse) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'p_warehouse: not a valid id';
  end if;

  -- Days of history that exist, capped at the period. Never below 1 so the division is safe.
  select greatest(1, least(p_days,
           coalesce(floor(extract(epoch from (v_now - min(d.created_at))) / 86400)::integer, 0)))
    into v_days
    from public.stock_documents d;
  v_days := coalesce(v_days, 1);

  v_from := v_now - make_interval(days => p_days);
  v_prev := v_from - make_interval(days => p_days);

  return query
  with loc as (
    select l.id
      from public.locations l
     where p_warehouse is null or l.warehouse_id = p_warehouse
  ),
  onhand as (
    select b.product_id as pid, sum(b.qty) as qty
      from public.stock_balances b
      join loc on loc.id = b.location_id
     group by b.product_id
  ),
  outs as (
    select t.product_id as pid,
           coalesce(sum(-t.qty) filter (where t.created_at >= v_from), 0) as cur_qty,
           count(distinct t.document_id) filter (where t.created_at >= v_from) as cur_cnt,
           coalesce(sum(-t.qty) filter (where t.created_at < v_from), 0) as prev_qty,
           max(t.created_at) filter (where t.created_at >= v_from) as last_at
      from public.stock_transactions t
      join public.stock_documents d on d.id = t.document_id and d.doc_type = 'dispatch'
      join loc on loc.id = t.location_id
     where t.created_at >= v_prev
     group by t.product_id
  )
  select p.id,
         p.sku,
         p.name,
         p.unit_code,
         p.cost_price,
         p.min_stock,
         coalesce(oh.qty, 0),
         round(coalesce(oh.qty, 0) * p.cost_price, 2),
         coalesce(o.cur_qty, 0),
         coalesce(o.cur_cnt, 0)::integer,
         coalesce(o.prev_qty, 0),
         round(coalesce(o.cur_qty, 0) / v_days, 3),
         case when coalesce(o.cur_qty, 0) > 0
              then round(coalesce(oh.qty, 0) / (o.cur_qty / v_days), 1) end,
         case when v_days >= p_days and coalesce(o.prev_qty, 0) > 0
              then round((coalesce(o.cur_qty, 0) - o.prev_qty) / o.prev_qty * 100, 1) end,
         o.last_at,
         greatest(0, round(coalesce(o.cur_qty, 0) / v_days * p_target_days - coalesce(oh.qty, 0), 3)),
         v_days
    from public.products p
    left join onhand oh on oh.pid = p.id
    left join outs o on o.pid = p.id
   where coalesce(oh.qty, 0) > 0 or coalesce(o.cur_qty, 0) > 0 or coalesce(o.prev_qty, 0) > 0
   order by p.sku;
end;
$$;

-- Only signed-in managers and administrators may call it (the function checks the role as well).
revoke all on function public.stock_analytics(integer, integer, uuid) from public, anon;
grant execute on function public.stock_analytics(integer, integer, uuid) to authenticated;
