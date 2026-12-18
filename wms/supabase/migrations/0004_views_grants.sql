-- WMS Phase 1 — 0004: read views, grants, realtime.
-- Client roles start with nothing; this file grants exactly what the app uses.

-- ---------- read views (security_invoker: the caller's RLS applies) ----------
create view public.v_stock with (security_invoker = true) as
select
  b.product_id,
  p.sku,
  p.barcode,
  p.name          as product_name,
  p.unit_code,
  p.min_stock,
  p.active        as product_active,
  b.location_id,
  l.code          as location_code,
  l.name          as location_name,
  w.id            as warehouse_id,
  w.name          as warehouse_name,
  b.qty,
  b.updated_at,
  sum(b.qty) over (partition by b.product_id) as product_total_qty
from public.stock_balances b
join public.products   p on p.id = b.product_id
join public.locations  l on l.id = b.location_id
join public.warehouses w on w.id = l.warehouse_id;

create view public.v_transactions with (security_invoker = true) as
select
  t.id,
  t.created_at,
  d.id            as document_id,
  d.doc_no,
  d.doc_type,
  d.reference,
  d.note,
  d.created_by_name,
  d.partner_id,
  pa.name         as partner_name,
  t.line_no,
  t.product_id,
  pr.sku,
  pr.name         as product_name,
  pr.unit_code,
  t.location_id,
  lo.code         as location_code,
  wh.name         as warehouse_name,
  t.qty,
  t.balance_after
from public.stock_transactions t
join public.stock_documents d on d.id = t.document_id
join public.products        pr on pr.id = t.product_id
join public.locations       lo on lo.id = t.location_id
join public.warehouses      wh on wh.id = lo.warehouse_id
left join public.partners   pa on pa.id = d.partner_id;

create view public.v_documents with (security_invoker = true) as
select
  d.id,
  d.doc_no,
  d.doc_type,
  d.created_at,
  d.created_by_name,
  d.reference,
  d.note,
  d.line_count,
  d.partner_id,
  pa.name as partner_name,
  pa.code as partner_code
from public.stock_documents d
left join public.partners pa on pa.id = d.partner_id;

-- ---------- lock down defaults ----------
-- Supabase grants new objects in public to anon/authenticated by default. Remove that for the future too.
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;

revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;

grant usage on schema public to authenticated;

-- Reads: RLS decides which rows each user sees.
grant select on
  public.profiles, public.warehouses, public.locations, public.units, public.categories,
  public.products, public.partners, public.stock_balances, public.stock_documents,
  public.stock_transactions, public.activity_log,
  public.v_stock, public.v_transactions, public.v_documents
to authenticated;

-- Writes: only these functions (each checks the caller's role itself).
grant execute on function public.post_stock_document(text, uuid, jsonb, uuid, text, text) to authenticated;
grant execute on function public.save_warehouse(uuid, integer, jsonb) to authenticated;
grant execute on function public.save_location(uuid, integer, jsonb) to authenticated;
grant execute on function public.save_category(uuid, integer, jsonb) to authenticated;
grant execute on function public.save_unit(text, jsonb) to authenticated;
grant execute on function public.save_product(uuid, integer, jsonb) to authenticated;
grant execute on function public.save_partner(uuid, integer, jsonb) to authenticated;
grant execute on function public.admin_set_profile(uuid, text, boolean, text) to authenticated;
grant execute on function public.check_stock_integrity() to authenticated;

-- Supabase Auth runs the signup trigger as its own role; it must be able to call the function.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'supabase_auth_admin') then
    grant execute on function public.handle_new_user() to supabase_auth_admin;
  end if;
end;
$$;

-- Used inside row level security policies, so the caller must be able to run them.
grant execute on function public.is_active_user() to authenticated;
grant execute on function public.has_any_role(text[]) to authenticated;

-- ---------- realtime (the app refreshes when stock changes) ----------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.stock_balances, public.stock_transactions;
  end if;
end;
$$;
