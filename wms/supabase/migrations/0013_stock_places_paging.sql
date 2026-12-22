-- WMS migration 0013: two read-only functions for the Qatorlar and Ostatka screens (steps M1 and M2 of the plan).
-- They only add functions. They write nothing and change no table, view or existing function.
--
-- stock_places(p_warehouse): one row per active place, with the counts the place cards show.
--   Today the phone loads every stock line of a warehouse just to count them. This returns the counts only.
-- stock_lines_page(...): one page (100 lines by default, at most 500) of stock lines, with the search and the
--   "low only" filter done on the server. The CSV export still reads every line.
--
-- Both run as the caller (security invoker), so the row level security of the tables decides what each user sees,
-- exactly as for v_stock today: an inactive user gets no rows, and anonymous callers get no access at all.
-- The rules are the app's own: only active products are counted. A line is "zero" when qty <= 0, "low" when
-- 0 < qty <= min_stock (and min_stock > 0), and "enough" otherwise. Stock lines in a deactivated place are still
-- listed by stock_lines_page, as the app's Ostatka lists them today; stock_places lists only active places.

-- M1: one row per active place (of one warehouse, or of all warehouses).
create or replace function public.stock_places(p_warehouse uuid default null)
returns table (
  warehouse_id   uuid,
  warehouse_name text,
  location_id    uuid,
  location_code  text,
  location_name  text,
  line_count     integer,
  zero_count     integer,
  low_count      integer,
  enough_count   integer
)
language sql
stable
security invoker
set search_path = public, pg_temp
as $$
  with lines as (
    select b.location_id, b.qty, p.min_stock
    from public.stock_balances b
    join public.products p on p.id = b.product_id
    where p.active
  )
  select
    w.id,
    w.name,
    l.id,
    l.code,
    l.name,
    count(x.qty)::integer,
    (count(x.qty) filter (where x.qty <= 0))::integer,
    (count(x.qty) filter (where x.qty > 0 and x.min_stock > 0 and x.qty <= x.min_stock))::integer,
    (count(x.qty) filter (where x.qty > 0 and (x.min_stock <= 0 or x.qty > x.min_stock)))::integer
  from public.locations l
  join public.warehouses w on w.id = l.warehouse_id
  left join lines x on x.location_id = l.id
  where l.active
    and (p_warehouse is null or l.warehouse_id = p_warehouse)
  group by w.id, w.name, l.id, l.code, l.name
  order by w.name, l.code, l.id
$$;

-- M2: one page of stock lines, with the search and the low-stock filter on the server.
-- The search looks in the product name, the SKU and the barcode, ignoring case, as the app's search does.
-- total_count is the number of lines that match all the filters (not only the lines on this page).
create or replace function public.stock_lines_page(
  p_warehouse uuid default null,
  p_location  uuid default null,
  p_search    text default null,
  p_low_only  boolean default false,
  p_limit     integer default 100,
  p_offset    integer default 0
)
returns table (
  product_id     uuid,
  sku            text,
  product_name   text,
  unit_code      text,
  min_stock      numeric,
  location_id    uuid,
  location_code  text,
  location_name  text,
  warehouse_id   uuid,
  warehouse_name text,
  qty            numeric,
  updated_at     timestamptz,
  total_count    bigint
)
language sql
stable
security invoker
set search_path = public, pg_temp
as $$
  with term as (
    select nullif(lower(left(btrim(coalesce(p_search, '')), 100)), '') as s
  )
  select
    p.id,
    p.sku,
    p.name,
    p.unit_code,
    p.min_stock,
    l.id,
    l.code,
    l.name,
    w.id,
    w.name,
    b.qty,
    b.updated_at,
    count(*) over ()
  from public.stock_balances b
  join public.products p   on p.id = b.product_id and p.active
  join public.locations l  on l.id = b.location_id
  join public.warehouses w on w.id = l.warehouse_id
  cross join term
  where (p_warehouse is null or l.warehouse_id = p_warehouse)
    and (p_location is null or l.id = p_location)
    and (not coalesce(p_low_only, false)
         or (b.qty > 0 and p.min_stock > 0 and b.qty <= p.min_stock))
    and (term.s is null
         or strpos(lower(p.name), term.s) > 0
         or strpos(lower(p.sku), term.s) > 0
         or strpos(lower(coalesce(p.barcode, '')), term.s) > 0)
  order by w.name, l.code, p.name, p.sku, b.product_id, b.location_id
  limit least(greatest(coalesce(p_limit, 100), 1), 500)
  offset greatest(coalesce(p_offset, 0), 0)
$$;

-- Who may call them: signed-in users only. Anonymous callers and the public role get nothing.
revoke all on function public.stock_places(uuid) from public, anon;
grant execute on function public.stock_places(uuid) to authenticated;

revoke all on function public.stock_lines_page(uuid, uuid, text, boolean, integer, integer) from public, anon;
grant execute on function public.stock_lines_page(uuid, uuid, text, boolean, integer, integer) to authenticated;

comment on function public.stock_places(uuid) is
  'Read only. One row per active place with its line counts (zero, low, enough). For the Qatorlar cards.';
comment on function public.stock_lines_page(uuid, uuid, text, boolean, integer, integer) is
  'Read only. One page of stock lines (at most 500). total_count is the number of lines matching the filters.';
