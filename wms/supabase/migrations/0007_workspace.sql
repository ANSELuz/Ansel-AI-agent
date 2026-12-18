-- WMS Phase 1 — 0007: workspace features.
-- 1) Weekly stock snapshots ("Haftalik hisobot"): a report copy of every balance, one per week.
--    It does not change stock; saving the same week again replaces that week's report.
-- 2) Product photos ("tovar suratlari"): one JPEG per product, kept in its own table so product lists stay small.
-- Both tables are read by every active user; both are written only by functions that check the caller's role.

-- ---------- tables ----------
create table public.stock_snapshots (
  week_key      text primary key check (week_key ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  taken_at      timestamptz not null default now(),
  taken_by      uuid references auth.users(id) on delete set null,
  taken_by_name text not null default '' check (char_length(taken_by_name) <= 120),
  line_count    integer not null default 0 check (line_count >= 0),
  items         jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array')
);

create table public.product_photos (
  product_id uuid primary key references public.products(id) on delete restrict,
  photo      text not null check (photo ~ '^data:image/jpeg;base64,[A-Za-z0-9+/=]+$' and char_length(photo) <= 260000),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);

alter table public.stock_snapshots enable row level security;
alter table public.product_photos  enable row level security;

create policy stock_snapshots_read on public.stock_snapshots for select to authenticated
  using (public.is_active_user());
create policy product_photos_read on public.product_photos for select to authenticated
  using (public.is_active_user());

grant select on public.stock_snapshots, public.product_photos to authenticated;

-- ---------- functions ----------
-- Copies every balance (warehouse, place, product, quantity, minimum) into the week's report.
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
           'warehouse', w.name, 'location', l.code, 'location_name', l.name, 'product', p.name,
           'sku', p.sku, 'unit', p.unit_code, 'qty', b.qty, 'min', p.min_stock)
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

-- Sets or replaces the photo of a product. A null photo removes it (the product itself is not changed).
create or replace function public.set_product_photo(p_product uuid, p_photo text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor public.profiles;
begin
  v_actor := public.require_role(array['manager', 'admin']);
  if p_product is null or not exists (select 1 from public.products where id = p_product) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  if p_photo is null then
    delete from public.product_photos where product_id = p_product;
    perform public.log_activity(v_actor, 'update', 'product_photo', p_product::text, jsonb_build_object('removed', true));
    return jsonb_build_object('product_id', p_product, 'photo', false);
  end if;

  if p_photo !~ '^data:image/jpeg;base64,[A-Za-z0-9+/=]+$' or char_length(p_photo) > 260000 then
    raise exception 'invalid_input' using errcode = '22023', detail = 'photo: JPEG image, at most about 190 KB';
  end if;

  insert into public.product_photos (product_id, photo, updated_at, updated_by)
  values (p_product, p_photo, now(), v_actor.id)
  on conflict (product_id) do update set
    photo = excluded.photo,
    updated_at = excluded.updated_at,
    updated_by = excluded.updated_by;

  perform public.log_activity(v_actor, 'update', 'product_photo', p_product::text, jsonb_build_object('bytes', char_length(p_photo)));
  return jsonb_build_object('product_id', p_product, 'photo', true);
end;
$$;

revoke all on function public.save_stock_snapshot(text) from public, anon;
revoke all on function public.set_product_photo(uuid, text) from public, anon;
grant execute on function public.save_stock_snapshot(text) to authenticated;
grant execute on function public.set_product_photo(uuid, text) to authenticated;
