-- WMS — SQL checks for migration 0011: server storage (how full the database is, the plan and its limit, the
-- capacity estimate, the warning status) and the automatic move to the paid plan.
\set ON_ERROR_STOP on

-- ===================== who can read and change it =====================
do $$
begin
  perform wms_test.as_user(wms_test.id('viewer'));
  perform wms_test.ok('a viewer cannot read the server usage',
    wms_test.try_sql($q$select public.server_usage()$q$) like 'ERR:forbidden%');
  perform wms_test.reset_user();

  perform wms_test.as_user(wms_test.id('operator'));
  perform wms_test.ok('an operator cannot read the server usage',
    wms_test.try_sql($q$select public.server_usage()$q$) like 'ERR:forbidden%');
  perform wms_test.reset_user();

  perform wms_test.as_user(wms_test.id('manager'));
  perform wms_test.ok('a manager cannot change the plan',
    wms_test.try_sql($q$select public.set_server_plan('pro', null)$q$) like 'ERR:forbidden%');
  perform wms_test.ok('nobody reads the settings table directly (only through the functions)',
    wms_test.try_sql($q$select count(*) from public.server_settings$q$) like 'ERR:permission denied%');
  perform wms_test.ok('nobody changes the settings table directly',
    wms_test.try_sql($q$update public.server_settings set plan = 'pro'$q$) like 'ERR:permission denied%');
  perform wms_test.reset_user();

  perform wms_test.as_anon();
  perform wms_test.ok('an anonymous visitor cannot read the server usage',
    wms_test.try_sql($q$select public.server_usage()$q$) like 'ERR:permission denied%');
  perform wms_test.reset_user();
end $$;

-- ===================== a new server: free plan, 500 MB, nearly empty =====================
do $$
declare
  r jsonb;
begin
  perform wms_test.as_user(wms_test.id('manager'));
  r := public.server_usage();
  perform wms_test.ok('a new server starts on the free plan with a 500 MB limit',
    (r ->> 'plan') = 'free' and (r ->> 'limit_bytes')::bigint = 524288000 and (r ->> 'auto_changed_at') is null);
  perform wms_test.ok('the database size is measured and is well below the limit',
    (r ->> 'database_bytes')::bigint > 0 and (r ->> 'percent')::numeric < 80 and (r ->> 'status') = 'ok');
  perform wms_test.ok('the free space is the limit minus the database size',
    (r ->> 'free_bytes')::bigint = 524288000 - (r ->> 'database_bytes')::bigint);
  perform wms_test.ok('the capacity estimate is positive: movements and products still fit',
    (r ->> 'movements_left')::bigint > 0 and (r ->> 'products_left')::bigint > 0
    and (r ->> 'per_movement_bytes')::numeric >= 150 and (r ->> 'per_product_bytes')::numeric >= 400);
  perform wms_test.ok('the movements estimate is free space divided by the size of one movement (whole bytes)',
    (r ->> 'movements_left')::bigint = floor((r ->> 'free_bytes')::numeric / (r ->> 'per_movement_bytes')::numeric)
    and (r ->> 'products_left')::bigint = floor((r ->> 'free_bytes')::numeric / (r ->> 'per_product_bytes')::numeric));
  perform wms_test.ok('the largest tables are listed, at most 8, the biggest first',
    jsonb_array_length(r -> 'tables') between 1 and 8
    and (r -> 'tables' -> 0 ->> 'bytes')::bigint >= (r -> 'tables' -> 1 ->> 'bytes')::bigint);
  perform wms_test.reset_user();
end $$;

-- ===================== the administrator chooses the plan =====================
do $$
declare
  r jsonb;
begin
  perform wms_test.as_user(wms_test.id('admin'));
  perform wms_test.ok('a plan name that does not exist is refused',
    wms_test.try_sql($q$select public.set_server_plan('gold', null)$q$) like 'ERR:invalid_input%');
  perform wms_test.ok('a custom plan without a limit is refused',
    wms_test.try_sql($q$select public.set_server_plan('custom', null)$q$) like 'ERR:invalid_input%');
  perform wms_test.ok('a custom limit above 1 TB is refused',
    wms_test.try_sql($q$select public.set_server_plan('custom', 1099511627777)$q$) like 'ERR:invalid_input%');
  perform wms_test.ok('a custom limit smaller than the database is refused (nothing changes)',
    wms_test.try_sql($q$select public.set_server_plan('custom', 1048576)$q$) like 'ERR:invalid_input%');
  perform wms_test.ok('the plan is still free after the refused changes',
    (public.server_usage() ->> 'plan') = 'free');

  r := public.set_server_plan('pro', null);
  perform wms_test.ok('the administrator sets the pro plan: 8 GB limit',
    (r ->> 'plan') = 'pro' and (r ->> 'limit_bytes')::bigint = 8589934592);
  perform wms_test.ok('the change shows who made it',
    (r ->> 'updated_by_name') = 'Admin Test');

  r := public.set_server_plan('custom', 2147483648);
  perform wms_test.ok('the administrator types a custom limit: 2 GB',
    (r ->> 'plan') = 'custom' and (r ->> 'limit_bytes')::bigint = 2147483648);

  r := public.set_server_plan('free', null);
  perform wms_test.ok('the administrator goes back to the free plan: 500 MB',
    (r ->> 'plan') = 'free' and (r ->> 'limit_bytes')::bigint = 524288000 and (r ->> 'auto_changed_at') is null);
  perform wms_test.reset_user();

  -- checked as the owner: a plain count of the log
  perform wms_test.ok('each plan change is written to the activity log',
    (select count(*) from public.activity_log where action = 'update' and entity = 'server_plan'
      and actor_name = 'Admin Test') = 3);
end $$;

-- ===================== warning status: warn from 80 %, full from 95 % (set directly, as the owner) =====================
do $$
declare
  r jsonb;
  v_db bigint := pg_database_size(current_database());
begin
  -- 85 % of the limit used: warn
  update public.server_settings set plan = 'custom', limit_bytes = ceil(pg_database_size(current_database()) / 0.85) where id = 1;
  perform wms_test.as_user(wms_test.id('manager'));
  r := public.server_usage();
  perform wms_test.ok('at 85 % of the limit the status is warn (80 % or more)',
    (r ->> 'status') = 'warn' and (r ->> 'percent')::numeric >= 80 and (r ->> 'percent')::numeric < 95);
  perform wms_test.reset_user();

  -- the limit is the database size: full
  update public.server_settings set limit_bytes = pg_database_size(current_database()) where id = 1;
  perform wms_test.as_user(wms_test.id('manager'));
  r := public.server_usage();
  perform wms_test.ok('at the limit the status is full and no space is left for movements',
    (r ->> 'status') = 'full' and (r ->> 'movements_left')::bigint = 0 and (r ->> 'products_left')::bigint = 0);
  perform wms_test.reset_user();

  -- 4 times the limit: ok again
  update public.server_settings set limit_bytes = pg_database_size(current_database()) * 4 where id = 1;
  perform wms_test.as_user(wms_test.id('manager'));
  r := public.server_usage();
  perform wms_test.ok('with room to spare the status is ok',
    (r ->> 'status') = 'ok' and (r ->> 'movements_left')::bigint > 0);
  perform wms_test.reset_user();

  update public.server_settings set plan = 'free', limit_bytes = 524288000, auto_changed_at = null where id = 1;
end $$;

-- ===================== automatic move to the paid plan =====================
-- A database bigger than the free limit cannot stay on the free plan: the plan goes to pro by itself.
do $$
declare
  r jsonb;
begin
  update public.server_settings set plan = 'free', limit_bytes = 1048576, auto_changed_at = null where id = 1;
  perform wms_test.as_user(wms_test.id('manager'));
  r := public.server_usage();
  perform wms_test.ok('a database bigger than the free limit moves to the pro plan by itself (8 GB)',
    (r ->> 'plan') = 'pro' and (r ->> 'limit_bytes')::bigint = 8589934592 and (r ->> 'auto_changed_at') is not null);
  perform wms_test.reset_user();

  perform wms_test.ok('the automatic change is kept in the settings row',
    (select plan || ' ' || limit_bytes || ' ' || (auto_changed_at is not null)::text from public.server_settings where id = 1)
      = 'pro 8589934592 true');
  perform wms_test.ok('the automatic change is written to the activity log',
    exists (select 1 from public.activity_log where action = 'update' and entity = 'server_plan'
             and (details ->> 'auto') = 'true'));

  -- the next look does not change it again
  perform wms_test.as_user(wms_test.id('manager'));
  r := public.server_usage();
  perform wms_test.ok('a second look keeps the pro plan and logs nothing new',
    (r ->> 'plan') = 'pro' and (select count(*) from public.activity_log where action = 'update' and entity = 'server_plan'
                                 and (details ->> 'auto') = 'true') = 1);
  perform wms_test.reset_user();

  -- the administrator can bring the plan back down to free, as long as the database fits
  perform wms_test.as_user(wms_test.id('admin'));
  r := public.set_server_plan('free', null);
  perform wms_test.ok('the administrator brings the plan back to free after the automatic change',
    (r ->> 'plan') = 'free' and (r ->> 'auto_changed_at') is null);
  perform wms_test.reset_user();
end $$;

-- ===================== capacity: what a movement, a product and a photo take (migration 0012) =====================
-- The estimate counts what a write adds: a movement its document and activity row, a product its activity row and
-- balance rows, every row its index entries, and a product photo its stored picture. The row counts are exact.
do $$
declare
  r jsonb;
  e jsonb;
  n bigint;
  bad int := 0;
begin
  perform wms_test.as_user(wms_test.id('manager'));
  r := public.server_usage();
  perform wms_test.reset_user();

  perform wms_test.ok('a movement costs more than its bare row (the document and activity rows count too)',
    (r ->> 'per_movement_bytes')::numeric > coalesce((select avg(pg_column_size(x)) from public.stock_transactions x), 0));
  perform wms_test.ok('a product costs more than its bare row (the activity and balance rows count too)',
    (r ->> 'per_product_bytes')::numeric > coalesce((select avg(pg_column_size(x)) from public.products x), 0));
  perform wms_test.ok('a product with a photo costs the photo on top of the product',
    abs((r ->> 'per_product_with_photo_bytes')::numeric - (r ->> 'per_product_bytes')::numeric - (r ->> 'photo_bytes')::numeric) <= 1
    and (r ->> 'photo_bytes')::numeric > 0);
  perform wms_test.ok('the products-with-photo estimate is free space divided by a product with its photo',
    (r ->> 'products_with_photo_left')::bigint = floor((r ->> 'free_bytes')::numeric / (r ->> 'per_product_with_photo_bytes')::numeric));
  for e in select value from jsonb_array_elements(r -> 'tables') loop
    execute format('select count(*) from public.%I', e ->> 'name') into n;
    if n <> (e ->> 'rows')::bigint then bad := bad + 1; end if;
  end loop;
  perform wms_test.ok('the row count of each of the largest tables is exact (counted, not estimated)',
    bad = 0 and jsonb_array_length(r -> 'tables') > 0);
end $$;
