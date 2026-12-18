-- WMS migration 0011: server storage. Shows how full the database is, what the plan allows, roughly how many more
-- movements and products fit, and when the database is getting full.
-- The plan follows the server: a database bigger than its free-plan limit can only be on the paid plan, so the plan is
-- raised by itself and the change is kept in the activity log. Nothing existing is changed or deleted.
-- The Supabase plan cannot be read from inside the database, so the plan is chosen once by an administrator (or raised
-- automatically as above); the limits are the Supabase ones: free 500 MB, pro 8 GB. A custom limit can be typed in.

create table if not exists public.server_settings (
  id integer primary key default 1 check (id = 1),
  plan text not null default 'free' check (plan in ('free', 'pro', 'custom')),
  limit_bytes bigint not null default 524288000 check (limit_bytes > 0),
  auto_changed_at timestamptz,
  updated_at timestamptz not null default now(),
  updated_by_name text not null default ''
);

insert into public.server_settings (id) values (1) on conflict (id) do nothing;

-- Read and written only through the functions below.
alter table public.server_settings enable row level security;

-- ---------- how full the server is; managers and administrators ----------
-- A database bigger than its stored limit (on the free plan) moves to the pro plan by itself.
create or replace function public.server_usage()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor public.profiles;
  s public.server_settings;
  v_db bigint;
  v_plan text;
  v_limit bigint;
  v_auto_at timestamptz;
  v_pct numeric;
  v_status text;
  v_tx_avg numeric;
  v_prod_avg numeric;
  v_per_move numeric;
  v_per_product numeric;
  v_free bigint;
  v_tables jsonb;
begin
  v_actor := public.require_role(array['manager', 'admin']);
  select * into s from public.server_settings where id = 1 for update;
  v_db := pg_database_size(current_database());
  v_plan := s.plan;
  v_limit := s.limit_bytes;
  v_auto_at := s.auto_changed_at;

  if v_plan = 'free' and v_db > v_limit then
    v_plan := 'pro';
    v_limit := 8589934592;  -- 8 GB
    v_auto_at := now();
    update public.server_settings
       set plan = v_plan, limit_bytes = v_limit, auto_changed_at = v_auto_at, updated_at = now(), updated_by_name = ''
     where id = 1;
    perform public.log_activity(v_actor, 'update', 'server_plan', '1', jsonb_build_object('plan', v_plan, 'limit_bytes', v_limit, 'auto', true));
  end if;

  v_pct := round(v_db * 100.0 / v_limit, 1);
  v_status := case when v_pct >= 95 then 'full' when v_pct >= 80 then 'warn' else 'ok' end;
  v_free := greatest(v_limit - v_db, 0);

  -- Average size of one row of each kind, measured on up to 5000 rows. Indexes and page space make a row cost about
  -- twice its data; an empty database uses fixed minimums. Product photos live in their own table and are not counted here.
  select coalesce(avg(pg_column_size(x)), 0) into v_tx_avg from (select * from public.stock_transactions limit 5000) x;
  select coalesce(avg(pg_column_size(x)), 0) into v_prod_avg from (select * from public.products limit 5000) x;
  -- Whole bytes, so the number shown and the count computed from it always agree.
  v_per_move := round(greatest(v_tx_avg * 2, 150));
  v_per_product := round(greatest(v_prod_avg * 2 + 200, 400));

  select coalesce(jsonb_agg(jsonb_build_object('name', x.name, 'bytes', x.bytes, 'rows', x.approx_rows) order by x.bytes desc), '[]'::jsonb)
    into v_tables
    from (select c.relname::text as name, pg_total_relation_size(c.oid) as bytes,
                 greatest(c.reltuples, 0)::bigint as approx_rows
            from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind = 'r'
           order by pg_total_relation_size(c.oid) desc
           limit 8) x;

  return jsonb_build_object(
    'database_bytes', v_db,
    'limit_bytes', v_limit,
    'plan', v_plan,
    'auto_changed_at', v_auto_at,
    'percent', v_pct,
    'status', v_status,
    'free_bytes', v_free,
    'per_movement_bytes', round(v_per_move),
    'movements_left', floor(v_free / v_per_move),
    'per_product_bytes', round(v_per_product),
    'products_left', floor(v_free / v_per_product),
    'tables', v_tables,
    'updated_by_name', s.updated_by_name,
    'updated_at', s.updated_at,
    'measured_at', now());
end;
$$;

-- ---------- choose the plan; administrators only ----------
-- The plan cannot be smaller than the database: the change is refused and nothing is changed.
create or replace function public.set_server_plan(p_plan text, p_custom_limit_bytes bigint default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor public.profiles;
  v_db bigint := pg_database_size(current_database());
  v_limit bigint;
begin
  v_actor := public.require_role(array['admin']);
  if p_plan = 'free' then
    v_limit := 524288000;  -- 500 MB
  elsif p_plan = 'pro' then
    v_limit := 8589934592;  -- 8 GB
  elsif p_plan = 'custom' then
    if p_custom_limit_bytes is null or p_custom_limit_bytes < 1048576 or p_custom_limit_bytes > 1099511627776 then
      raise exception 'invalid_input' using errcode = '22023', detail = 'custom_limit: from 1 MB to 1 TB';
    end if;
    v_limit := p_custom_limit_bytes;
  else
    raise exception 'invalid_input' using errcode = '22023', detail = 'plan: free, pro or custom';
  end if;
  if v_db > v_limit then
    raise exception 'invalid_input' using errcode = '22023',
      detail = 'plan: the database is ' || pg_size_pretty(v_db) || ', this plan allows only ' || pg_size_pretty(v_limit);
  end if;
  update public.server_settings
     set plan = p_plan, limit_bytes = v_limit, auto_changed_at = null, updated_at = now(), updated_by_name = v_actor.full_name
   where id = 1;
  perform public.log_activity(v_actor, 'update', 'server_plan', '1', jsonb_build_object('plan', p_plan, 'limit_bytes', v_limit));
  return public.server_usage();
end;
$$;

-- ---------- grants: the app calls these two functions; the table is not read directly ----------
revoke all on public.server_settings from public, anon, authenticated;
revoke all on function public.server_usage() from public, anon;
revoke all on function public.set_server_plan(text, bigint) from public, anon;
grant execute on function public.server_usage() to authenticated;
grant execute on function public.set_server_plan(text, bigint) to authenticated;
