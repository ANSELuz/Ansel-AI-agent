-- WMS migration 0012: server capacity, corrected.
-- 0011 counted only the bare row of each table when it estimated how many more movements and products fit. A movement
-- also writes a document row and an activity row; a product also writes an activity row and balance rows; every row
-- also has index entries; and a product photo (up to 260 000 characters) was not counted at all. The table row counts
-- came from planner statistics, which are 0 for tables that were never analysed.
-- This version measures the row sizes from the data, adds what each write also writes, counts the rows exactly and
-- reports photos separately. Measured on a test database: about 670 bytes per product, 400 to 920 bytes per movement
-- (depending on how many lines a document has) and about 270 KB per photo. The fields and roles of 0011 stay the same,
-- and nothing existing is changed or deleted.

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
  v_free bigint;
  v_tables jsonb := '[]'::jsonb;
  v_table record;
  v_rows bigint;
  -- exact counts
  n_tx bigint; n_doc bigint; n_bal bigint; n_prod bigint; n_act bigint; n_photo bigint;
  -- index bytes per row of each table
  x_tx numeric; x_doc numeric; x_act numeric; x_prod numeric; x_bal numeric; x_photo numeric;
  -- average data size of one row of each table (pg_column_size includes the row header); measured on up to 5000 rows
  d_tx numeric; d_doc numeric; d_act numeric; d_prod numeric; d_bal numeric; d_photo numeric;
  -- bytes one more row of each table adds: its data, a line pointer and alignment (8), and its index entries (x_*)
  r_tx numeric; r_doc numeric; r_act numeric; r_prod numeric; r_bal numeric; r_photo numeric;
  v_docs_per_move numeric;
  v_bal_per_product numeric;
  v_per_move numeric;
  v_per_product numeric;
  v_per_product_photo numeric;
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

  select count(*) into n_tx from public.stock_transactions;
  select count(*) into n_doc from public.stock_documents;
  select count(*) into n_bal from public.stock_balances;
  select count(*) into n_prod from public.products;
  select count(*) into n_act from public.activity_log;
  select count(*) into n_photo from public.product_photos;
  -- Index bytes per row. From 1000 rows on, the real indexes are measured: that includes the page fill which the order
  -- of the keys causes, and the space left by updates. Below that, 36 bytes per index (a small table's pages are mostly empty).
  x_tx := case when n_tx >= 1000 then pg_indexes_size('public.stock_transactions'::regclass)::numeric / n_tx
               else (select count(*) from pg_index where indrelid = 'public.stock_transactions'::regclass) * 36 end;
  x_doc := case when n_doc >= 1000 then pg_indexes_size('public.stock_documents'::regclass)::numeric / n_doc
                else (select count(*) from pg_index where indrelid = 'public.stock_documents'::regclass) * 36 end;
  x_act := case when n_act >= 1000 then pg_indexes_size('public.activity_log'::regclass)::numeric / n_act
                else (select count(*) from pg_index where indrelid = 'public.activity_log'::regclass) * 36 end;
  x_prod := case when n_prod >= 1000 then pg_indexes_size('public.products'::regclass)::numeric / n_prod
                 else (select count(*) from pg_index where indrelid = 'public.products'::regclass) * 36 end;
  x_bal := case when n_bal >= 1000 then pg_indexes_size('public.stock_balances'::regclass)::numeric / n_bal
                else (select count(*) from pg_index where indrelid = 'public.stock_balances'::regclass) * 36 end;
  x_photo := case when n_photo >= 1000 then pg_indexes_size('public.product_photos'::regclass)::numeric / n_photo
                  else (select count(*) from pg_index where indrelid = 'public.product_photos'::regclass) * 36 end;

  -- Average row sizes. An empty table uses the sizes measured on the app's own rows (a photo: the largest the app stores).
  -- The newest rows are taken for the ledger and the log (ids grow with time), so the sample shows what is written now.
  select coalesce(avg(pg_column_size(x)), 0) into d_tx from (select * from public.stock_transactions order by id desc limit 5000) x;
  select coalesce(avg(pg_column_size(x)), 0) into d_doc from (select * from public.stock_documents limit 5000) x;
  select coalesce(avg(pg_column_size(x)), 0) into d_act from (select * from public.activity_log order by id desc limit 5000) x;
  select coalesce(avg(pg_column_size(x)), 0) into d_prod from (select * from public.products limit 5000) x;
  select coalesce(avg(pg_column_size(x)), 0) into d_bal from (select * from public.stock_balances limit 5000) x;
  -- The photo: the size of its stored text (pg_column_size reads the size only, not the picture), plus about 64 bytes for
  -- its other columns. A sample of 200 is enough, so the picture data is never read in full here.
  select coalesce(avg(pg_column_size(p.photo)), 0) into d_photo from (select photo from public.product_photos limit 200) p;
  d_tx := coalesce(nullif(d_tx, 0), 104);
  d_doc := coalesce(nullif(d_doc, 0), 224);
  d_act := coalesce(nullif(d_act, 0), 240);
  d_prod := coalesce(nullif(d_prod, 0), 152);
  d_bal := coalesce(nullif(d_bal, 0), 72);
  d_photo := coalesce(nullif(d_photo, 0), 259080) + 64;

  r_tx := d_tx + 8 + x_tx;
  r_doc := d_doc + 8 + x_doc;
  r_act := d_act + 8 + x_act;
  r_prod := d_prod + 8 + x_prod;
  r_bal := d_bal + 8 + x_bal;
  r_photo := round(d_photo * 1.05) + 8 + x_photo;   -- the photo's TOAST chunks and their index add about 5 %

  -- One movement writes its line and, for its share of the documents, the document row and one activity row.
  -- One product writes its row, one activity row and its balance rows (about one per product).
  v_docs_per_move := case when n_tx > 0 then n_doc::numeric / n_tx else 1 end;
  v_per_move := round(r_tx + v_docs_per_move * (r_doc + r_act));
  v_bal_per_product := case when n_prod > 0 then n_bal::numeric / n_prod else 1 end;
  v_per_product := round(r_prod + r_act + v_bal_per_product * r_bal);
  v_per_product_photo := round(v_per_product + r_photo);

  -- The largest tables, biggest first, with their exact row counts.
  for v_table in
    select c.relname::text as name, pg_total_relation_size(c.oid) as bytes
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind = 'r'
     order by pg_total_relation_size(c.oid) desc
     limit 8
  loop
    execute format('select count(*) from public.%I', v_table.name) into v_rows;
    v_tables := v_tables || jsonb_build_array(jsonb_build_object('name', v_table.name, 'bytes', v_table.bytes, 'rows', v_rows));
  end loop;

  return jsonb_build_object(
    'database_bytes', v_db,
    'limit_bytes', v_limit,
    'plan', v_plan,
    'auto_changed_at', v_auto_at,
    'percent', v_pct,
    'status', v_status,
    'free_bytes', v_free,
    'per_movement_bytes', v_per_move,
    'movements_left', floor(v_free / v_per_move),
    'per_product_bytes', v_per_product,
    'products_left', floor(v_free / v_per_product),
    'photo_bytes', round(r_photo),
    'per_product_with_photo_bytes', v_per_product_photo,
    'products_with_photo_left', floor(v_free / v_per_product_photo),
    'tables', v_tables,
    'updated_by_name', s.updated_by_name,
    'updated_at', s.updated_at,
    'measured_at', now());
end;
$$;

-- The grants of 0011 are kept by "create or replace"; they are repeated here so the file is complete on its own.
revoke all on function public.server_usage() from public, anon;
grant execute on function public.server_usage() to authenticated;
