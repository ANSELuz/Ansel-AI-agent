-- WMS Phase 1 — 0003: write functions (the only way the app changes data).
-- Every function checks the caller's role, runs in one transaction and writes activity_log.
-- Errors use stable message codes (invalid_input, not_found, forbidden, insufficient_stock,
-- version_conflict, duplicate_value, idempotency_conflict, last_admin, account_inactive,
-- not_signed_in); the frontend maps them to Uzbek text.

create sequence if not exists public.doc_no_seq;

-- ---------- input helpers ----------
create or replace function public.clean_text(p_value text, p_field text, p_min int, p_max int)
returns text
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare
  v text := btrim(coalesce(p_value, ''));
begin
  if char_length(v) < p_min or char_length(v) > p_max then
    raise exception 'invalid_input' using errcode = '22023',
      detail = format('%s: must be %s to %s characters', p_field, p_min, p_max);
  end if;
  return v;
end;
$$;

-- Parses a number, rejects values outside [p_min, p_max] and more decimals than p_scale.
create or replace function public.clean_number(p_raw text, p_field text, p_min numeric, p_max numeric, p_scale int)
returns numeric
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare
  v numeric;
begin
  begin
    v := nullif(btrim(coalesce(p_raw, '')), '')::numeric;
  exception when others then
    v := null;
  end;
  if v is null or v < p_min or v > p_max then
    raise exception 'invalid_input' using errcode = '22023',
      detail = format('%s: must be a number from %s to %s', p_field, p_min, p_max);
  end if;
  if v <> round(v, p_scale) then
    raise exception 'invalid_input' using errcode = '22023',
      detail = format('%s: at most %s decimal places', p_field, p_scale);
  end if;
  return v;
end;
$$;

create or replace function public.clean_uuid(p_raw text, p_field text)
returns uuid
language plpgsql
immutable
set search_path = public, pg_temp
as $$
begin
  if nullif(btrim(coalesce(p_raw, '')), '') is null then
    raise exception 'invalid_input' using errcode = '22023', detail = format('%s: required', p_field);
  end if;
  begin
    return btrim(p_raw)::uuid;
  exception when invalid_text_representation then
    raise exception 'invalid_input' using errcode = '22023', detail = format('%s: not a valid id', p_field);
  end;
end;
$$;

create or replace function public.clean_uuid_opt(p_raw text, p_field text)
returns uuid
language plpgsql
immutable
set search_path = public, pg_temp
as $$
begin
  if nullif(btrim(coalesce(p_raw, '')), '') is null then
    return null;
  end if;
  return public.clean_uuid(p_raw, p_field);
end;
$$;

-- Adds one audit row. The actor is the caller's active profile.
create or replace function public.log_activity(p_actor public.profiles, p_action text, p_entity text, p_entity_id text, p_details jsonb)
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  insert into public.activity_log (actor_id, actor_name, action, entity, entity_id, details)
  values (p_actor.id, p_actor.full_name, p_action, p_entity, p_entity_id, coalesce(p_details, '{}'::jsonb));
$$;

-- ---------- master data (version checked: a stale edit fails instead of overwriting) ----------

create or replace function public.save_warehouse(p_id uuid, p_expected_version integer, p_data jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor public.profiles;
  v_row public.warehouses;
  v_code text;
  v_name text;
  v_active boolean := coalesce((p_data ->> 'active')::boolean, true);
  v_constraint text;
begin
  v_actor := public.require_role(array['manager', 'admin']);
  v_code := upper(public.clean_text(p_data ->> 'code', 'code', 1, 20));
  if v_code !~ '^[A-Z0-9][A-Z0-9-]{0,19}$' then
    raise exception 'invalid_input' using errcode = '22023', detail = 'code: letters, digits and dash';
  end if;
  v_name := public.clean_text(p_data ->> 'name', 'name', 1, 120);
  begin
    if p_id is null then
      insert into public.warehouses (code, name, active) values (v_code, v_name, v_active) returning * into v_row;
    else
      update public.warehouses
         set code = v_code, name = v_name, active = v_active, version = version + 1, updated_at = now()
       where id = p_id and version = p_expected_version
      returning * into v_row;
      if not found then
        if not exists (select 1 from public.warehouses where id = p_id) then
          raise exception 'not_found' using errcode = 'P0002';
        end if;
        raise exception 'version_conflict' using errcode = '40001';
      end if;
    end if;
  exception
    when unique_violation then
      get stacked diagnostics v_constraint = constraint_name;
      raise exception 'duplicate_value' using errcode = '23505', detail = v_constraint;
  end;
  perform public.log_activity(v_actor, case when p_id is null then 'warehouse_create' else 'warehouse_update' end,
    'warehouse', v_row.id::text, jsonb_build_object('code', v_row.code, 'name', v_row.name));
  return to_jsonb(v_row);
end;
$$;

create or replace function public.save_location(p_id uuid, p_expected_version integer, p_data jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor public.profiles;
  v_row public.locations;
  v_warehouse uuid;
  v_code text;
  v_name text;
  v_active boolean := coalesce((p_data ->> 'active')::boolean, true);
  v_constraint text;
begin
  v_actor := public.require_role(array['manager', 'admin']);
  v_warehouse := public.clean_uuid(p_data ->> 'warehouse_id', 'warehouse_id');
  if not exists (select 1 from public.warehouses where id = v_warehouse and active) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'warehouse_id: active warehouse not found';
  end if;
  v_code := upper(public.clean_text(p_data ->> 'code', 'code', 1, 30));
  if v_code !~ '^[A-Z0-9][A-Z0-9-]{0,29}$' then
    raise exception 'invalid_input' using errcode = '22023', detail = 'code: letters, digits and dash';
  end if;
  v_name := public.clean_text(coalesce(p_data ->> 'name', ''), 'name', 0, 120);
  begin
    if p_id is null then
      insert into public.locations (warehouse_id, code, name, active) values (v_warehouse, v_code, v_name, v_active)
      returning * into v_row;
    else
      update public.locations
         set warehouse_id = v_warehouse, code = v_code, name = v_name, active = v_active,
             version = version + 1, updated_at = now()
       where id = p_id and version = p_expected_version
      returning * into v_row;
      if not found then
        if not exists (select 1 from public.locations where id = p_id) then
          raise exception 'not_found' using errcode = 'P0002';
        end if;
        raise exception 'version_conflict' using errcode = '40001';
      end if;
    end if;
  exception
    when unique_violation then
      get stacked diagnostics v_constraint = constraint_name;
      raise exception 'duplicate_value' using errcode = '23505', detail = 'code: this location code already exists in the warehouse';
  end;
  perform public.log_activity(v_actor, case when p_id is null then 'location_create' else 'location_update' end,
    'location', v_row.id::text, jsonb_build_object('code', v_row.code, 'warehouse_id', v_row.warehouse_id));
  return to_jsonb(v_row);
end;
$$;

create or replace function public.save_category(p_id uuid, p_expected_version integer, p_data jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor public.profiles;
  v_row public.categories;
  v_name text;
  v_parent uuid;
  v_active boolean := coalesce((p_data ->> 'active')::boolean, true);
begin
  v_actor := public.require_role(array['manager', 'admin']);
  v_name := public.clean_text(p_data ->> 'name', 'name', 1, 120);
  v_parent := public.clean_uuid_opt(p_data ->> 'parent_id', 'parent_id');
  if v_parent is not null then
    if not exists (select 1 from public.categories where id = v_parent) then
      raise exception 'invalid_input' using errcode = '22023', detail = 'parent_id: category not found';
    end if;
    if p_id is not null and exists (
      with recursive chain as (
        select c.id, c.parent_id from public.categories c where c.id = v_parent
        union all
        select c.id, c.parent_id from public.categories c join chain on c.id = chain.parent_id
      )
      select 1 from chain where chain.id = p_id
    ) then
      raise exception 'invalid_input' using errcode = '22023', detail = 'parent_id: would create a loop';
    end if;
  end if;
  begin
    if p_id is null then
      insert into public.categories (name, parent_id, active) values (v_name, v_parent, v_active) returning * into v_row;
    else
      update public.categories
         set name = v_name, parent_id = v_parent, active = v_active, version = version + 1, updated_at = now()
       where id = p_id and version = p_expected_version
      returning * into v_row;
      if not found then
        if not exists (select 1 from public.categories where id = p_id) then
          raise exception 'not_found' using errcode = 'P0002';
        end if;
        raise exception 'version_conflict' using errcode = '40001';
      end if;
    end if;
  exception
    when unique_violation then
      raise exception 'duplicate_value' using errcode = '23505', detail = 'name: this category already exists';
  end;
  perform public.log_activity(v_actor, case when p_id is null then 'category_create' else 'category_update' end,
    'category', v_row.id::text, jsonb_build_object('name', v_row.name));
  return to_jsonb(v_row);
end;
$$;

create or replace function public.save_unit(p_code text, p_data jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor public.profiles;
  v_code text := lower(public.clean_text(p_code, 'code', 1, 12));
  v_name text := public.clean_text(p_data ->> 'name', 'name', 1, 40);
  v_active boolean := coalesce((p_data ->> 'active')::boolean, true);
  v_row public.units;
begin
  v_actor := public.require_role(array['manager', 'admin']);
  if v_code !~ '^[a-z0-9]{1,12}$' then
    raise exception 'invalid_input' using errcode = '22023', detail = 'code: lowercase letters and digits';
  end if;
  insert into public.units (code, name, active) values (v_code, v_name, v_active)
  on conflict (code) do update set name = excluded.name, active = excluded.active
  returning * into v_row;
  perform public.log_activity(v_actor, 'unit_save', 'unit', v_row.code, jsonb_build_object('name', v_row.name, 'active', v_row.active));
  return to_jsonb(v_row);
end;
$$;

create or replace function public.save_product(p_id uuid, p_expected_version integer, p_data jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor public.profiles;
  v_row public.products;
  v_sku text;
  v_barcode text;
  v_name text;
  v_unit text;
  v_category uuid;
  v_min numeric;
  v_cost numeric;
  v_sale numeric;
  v_desc text;
  v_active boolean := coalesce((p_data ->> 'active')::boolean, true);
  v_constraint text;
begin
  v_actor := public.require_role(array['manager', 'admin']);

  v_sku := upper(public.clean_text(p_data ->> 'sku', 'sku', 2, 40));
  if v_sku !~ '^[A-Z0-9][A-Z0-9._-]{1,39}$' then
    raise exception 'invalid_input' using errcode = '22023', detail = 'sku: letters, digits, dot, dash or underscore';
  end if;
  v_barcode := nullif(btrim(coalesce(p_data ->> 'barcode', '')), '');
  if v_barcode is not null and v_barcode !~ '^[0-9A-Za-z-]{4,64}$' then
    raise exception 'invalid_input' using errcode = '22023', detail = 'barcode: 4 to 64 letters, digits or dash';
  end if;
  v_name := public.clean_text(p_data ->> 'name', 'name', 1, 200);
  v_unit := lower(public.clean_text(p_data ->> 'unit_code', 'unit_code', 1, 12));
  if not exists (select 1 from public.units where code = v_unit and active) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'unit_code: unknown unit';
  end if;
  v_category := public.clean_uuid_opt(p_data ->> 'category_id', 'category_id');
  if v_category is not null and not exists (select 1 from public.categories where id = v_category and active) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'category_id: active category not found';
  end if;
  v_min := public.clean_number(coalesce(p_data ->> 'min_stock', '0'), 'min_stock', 0, 1000000000, 3);
  v_cost := public.clean_number(coalesce(p_data ->> 'cost_price', '0'), 'cost_price', 0, 1000000000000, 2);
  v_sale := public.clean_number(coalesce(p_data ->> 'sale_price', '0'), 'sale_price', 0, 1000000000000, 2);
  v_desc := public.clean_text(coalesce(p_data ->> 'description', ''), 'description', 0, 2000);

  begin
    if p_id is null then
      insert into public.products (sku, barcode, name, category_id, unit_code, min_stock, cost_price, sale_price,
                                   description, active, created_by, updated_by)
      values (v_sku, v_barcode, v_name, v_category, v_unit, v_min, v_cost, v_sale, v_desc, v_active, auth.uid(), auth.uid())
      returning * into v_row;
    else
      update public.products
         set sku = v_sku, barcode = v_barcode, name = v_name, category_id = v_category, unit_code = v_unit,
             min_stock = v_min, cost_price = v_cost, sale_price = v_sale, description = v_desc, active = v_active,
             version = version + 1, updated_at = now(), updated_by = auth.uid()
       where id = p_id and version = p_expected_version
      returning * into v_row;
      if not found then
        if not exists (select 1 from public.products where id = p_id) then
          raise exception 'not_found' using errcode = 'P0002';
        end if;
        raise exception 'version_conflict' using errcode = '40001';
      end if;
    end if;
  exception
    when unique_violation then
      get stacked diagnostics v_constraint = constraint_name;
      raise exception 'duplicate_value' using errcode = '23505',
        detail = case when v_constraint = 'products_barcode_key' then 'barcode' else 'sku' end;
  end;

  perform public.log_activity(v_actor, case when p_id is null then 'product_create' else 'product_update' end,
    'product', v_row.id::text, jsonb_build_object('sku', v_row.sku, 'name', v_row.name, 'version', v_row.version));
  return to_jsonb(v_row);
end;
$$;

create or replace function public.save_partner(p_id uuid, p_expected_version integer, p_data jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor public.profiles;
  v_row public.partners;
  v_kind text := coalesce(p_data ->> 'kind', '');
  v_code text;
  v_name text;
  v_email text;
  v_active boolean := coalesce((p_data ->> 'active')::boolean, true);
begin
  v_actor := public.require_role(array['manager', 'admin']);
  v_code := upper(public.clean_text(p_data ->> 'code', 'code', 1, 20));
  if v_code !~ '^[A-Z0-9][A-Z0-9-]{0,19}$' then
    raise exception 'invalid_input' using errcode = '22023', detail = 'code: letters, digits and dash';
  end if;
  v_name := public.clean_text(p_data ->> 'name', 'name', 1, 160);
  v_email := public.clean_text(coalesce(p_data ->> 'email', ''), 'email', 0, 120);
  if v_email <> '' and v_email !~ '^[^@\s]+@[^@\s]+$' then
    raise exception 'invalid_input' using errcode = '22023', detail = 'email: not a valid address';
  end if;
  begin
    if p_id is null then
      if v_kind not in ('supplier', 'customer') then
        raise exception 'invalid_input' using errcode = '22023', detail = 'kind: supplier or customer';
      end if;
      insert into public.partners (kind, code, name, phone, email, address, tax_id, note, active)
      values (v_kind, v_code, v_name,
              public.clean_text(coalesce(p_data ->> 'phone', ''), 'phone', 0, 40), v_email,
              public.clean_text(coalesce(p_data ->> 'address', ''), 'address', 0, 300),
              public.clean_text(coalesce(p_data ->> 'tax_id', ''), 'tax_id', 0, 30),
              public.clean_text(coalesce(p_data ->> 'note', ''), 'note', 0, 500), v_active)
      returning * into v_row;
    else
      -- The kind of a partner never changes: documents rely on it.
      update public.partners
         set code = v_code, name = v_name,
             phone = public.clean_text(coalesce(p_data ->> 'phone', ''), 'phone', 0, 40), email = v_email,
             address = public.clean_text(coalesce(p_data ->> 'address', ''), 'address', 0, 300),
             tax_id = public.clean_text(coalesce(p_data ->> 'tax_id', ''), 'tax_id', 0, 30),
             note = public.clean_text(coalesce(p_data ->> 'note', ''), 'note', 0, 500),
             active = v_active, version = version + 1, updated_at = now()
       where id = p_id and version = p_expected_version
      returning * into v_row;
      if not found then
        if not exists (select 1 from public.partners where id = p_id) then
          raise exception 'not_found' using errcode = 'P0002';
        end if;
        raise exception 'version_conflict' using errcode = '40001';
      end if;
    end if;
  exception
    when unique_violation then
      raise exception 'duplicate_value' using errcode = '23505', detail = 'code: this code already exists';
  end;
  perform public.log_activity(v_actor, case when p_id is null then 'partner_create' else 'partner_update' end,
    'partner', v_row.id::text, jsonb_build_object('code', v_row.code, 'name', v_row.name, 'kind', v_row.kind));
  return to_jsonb(v_row);
end;
$$;

-- ---------- users (admin only) ----------
create or replace function public.admin_set_profile(p_user uuid, p_role text, p_active boolean, p_full_name text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor public.profiles;
  v_row public.profiles;
  v_name text;
  v_remaining integer;
begin
  v_actor := public.require_role(array['admin']);
  if p_role not in ('admin', 'manager', 'operator', 'viewer') then
    raise exception 'invalid_input' using errcode = '22023', detail = 'role: admin, manager, operator or viewer';
  end if;
  v_name := public.clean_text(p_full_name, 'full_name', 1, 120);
  if not exists (select 1 from public.profiles where id = p_user) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  -- Never leave the system without an active admin.
  select count(*) into v_remaining from public.profiles
   where role = 'admin' and active and id <> p_user;
  if v_remaining = 0 and (p_role <> 'admin' or not p_active) then
    raise exception 'last_admin' using errcode = 'P0001';
  end if;
  update public.profiles
     set role = p_role, active = p_active, full_name = v_name, updated_at = now()
   where id = p_user
  returning * into v_row;
  perform public.log_activity(v_actor, 'user_update', 'profile', p_user::text,
    jsonb_build_object('role', p_role, 'active', p_active, 'full_name', v_name));
  return jsonb_build_object('id', v_row.id, 'role', v_row.role, 'active', v_row.active, 'full_name', v_row.full_name);
end;
$$;

-- ---------- stock: the only way quantities change ----------
-- p_lines (jsonb array):
--   receipt, dispatch, adjustment : {"product_id", "location_id", "qty"}   (adjustment qty may be negative)
--   transfer                      : {"product_id", "from_location_id", "to_location_id", "qty"}
-- Returns {"status": "posted" | "duplicate", "document_id", "doc_no", "line_count"}.
-- Same idempotency_key with the same content returns the original document (status "duplicate").
-- Same key with different content raises idempotency_conflict.
create or replace function public.post_stock_document(
  p_doc_type text,
  p_idempotency_key uuid,
  p_lines jsonb,
  p_partner_id uuid default null,
  p_reference text default '',
  p_note text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor public.profiles;
  v_ref text := btrim(coalesce(p_reference, ''));
  v_note text := btrim(coalesce(p_note, ''));
  v_hash text;
  v_existing public.stock_documents;
  v_doc_id uuid := gen_random_uuid();
  v_doc_no text;
  v_prefix text;
  v_count integer;
  v_moves jsonb := '[]'::jsonb;
  v_bal jsonb := '{}'::jsonb;
  v_rec record;
  v_m record;
  v_k record;
  v_pid uuid;
  v_lid uuid;
  v_from uuid;
  v_to uuid;
  v_qty numeric;
  v_line integer := 0;
  v_key text;
  v_prev numeric;
  v_run numeric;
  v_sku text;
  v_loc text;
  v_inserted uuid;
  v_partner_kind text;
begin
  -- 1. who may do this
  if p_doc_type = 'adjustment' then
    v_actor := public.require_role(array['manager', 'admin']);
  elsif p_doc_type in ('receipt', 'dispatch', 'transfer') then
    v_actor := public.require_role(array['operator', 'manager', 'admin']);
  else
    raise exception 'invalid_input' using errcode = '22023', detail = 'doc_type: receipt, dispatch, transfer or adjustment';
  end if;

  if p_idempotency_key is null then
    raise exception 'invalid_input' using errcode = '22023', detail = 'idempotency_key: required';
  end if;

  -- 2. header rules
  v_partner_kind := case p_doc_type when 'receipt' then 'supplier' when 'dispatch' then 'customer' end;
  if p_partner_id is not null then
    if v_partner_kind is null then
      raise exception 'invalid_input' using errcode = '22023', detail = 'partner_id: not used for this document type';
    end if;
    if not exists (select 1 from public.partners where id = p_partner_id and kind = v_partner_kind and active) then
      raise exception 'invalid_input' using errcode = '22023', detail = format('partner_id: active %s not found', v_partner_kind);
    end if;
  end if;
  if char_length(v_ref) > 80 then
    raise exception 'invalid_input' using errcode = '22023', detail = 'reference: at most 80 characters';
  end if;
  if char_length(v_note) > 500 then
    raise exception 'invalid_input' using errcode = '22023', detail = 'note: at most 500 characters';
  end if;
  if p_doc_type = 'adjustment' and char_length(v_note) < 3 then
    raise exception 'invalid_input' using errcode = '22023', detail = 'note: an adjustment needs a reason (at least 3 characters)';
  end if;

  -- 3. the same request twice: return the first result, never post twice
  v_hash := md5(p_doc_type || '|' || coalesce(p_partner_id::text, '') || '|' || v_ref || '|' || v_note || '|' || coalesce(p_lines::text, ''));
  select * into v_existing from public.stock_documents where idempotency_key = p_idempotency_key;
  if found then
    if v_existing.request_hash <> v_hash then
      raise exception 'idempotency_conflict' using errcode = '23505', detail = 'this key was already used for a different document';
    end if;
    return jsonb_build_object('status', 'duplicate', 'document_id', v_existing.id, 'doc_no', v_existing.doc_no, 'line_count', v_existing.line_count);
  end if;

  -- 4. lines -> movements (validated one by one)
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'invalid_input' using errcode = '22023', detail = 'lines: at least one line is required';
  end if;
  if jsonb_array_length(p_lines) > 200 then
    raise exception 'invalid_input' using errcode = '22023', detail = 'lines: at most 200 lines per document';
  end if;

  for v_rec in
    select e, ord from jsonb_array_elements(p_lines) with ordinality as t(e, ord) order by ord
  loop
    if p_doc_type = 'transfer' then
      v_pid := public.clean_uuid(v_rec.e ->> 'product_id', format('line %s product_id', v_rec.ord));
      v_qty := public.clean_number(v_rec.e ->> 'qty', format('line %s qty', v_rec.ord), 0.001, 1000000000, 3);
      v_from := public.clean_uuid(v_rec.e ->> 'from_location_id', format('line %s from_location_id', v_rec.ord));
      v_to := public.clean_uuid(v_rec.e ->> 'to_location_id', format('line %s to_location_id', v_rec.ord));
      if v_from = v_to then
        raise exception 'invalid_input' using errcode = '22023', detail = format('line %s: from and to location are the same', v_rec.ord);
      end if;
      if not exists (select 1 from public.products where id = v_pid and active) then
        raise exception 'not_found' using errcode = 'P0002', detail = format('line %s: active product not found', v_rec.ord);
      end if;
      if not exists (select 1 from public.locations where id = v_from and active)
         or not exists (select 1 from public.locations where id = v_to and active) then
        raise exception 'not_found' using errcode = 'P0002', detail = format('line %s: active location not found', v_rec.ord);
      end if;
      v_line := v_line + 1;
      v_moves := v_moves || jsonb_build_array(jsonb_build_object('line_no', v_line, 'product_id', v_pid, 'location_id', v_from, 'delta', -v_qty));
      v_line := v_line + 1;
      v_moves := v_moves || jsonb_build_array(jsonb_build_object('line_no', v_line, 'product_id', v_pid, 'location_id', v_to, 'delta', v_qty));
    else
      v_pid := public.clean_uuid(v_rec.e ->> 'product_id', format('line %s product_id', v_rec.ord));
      v_lid := public.clean_uuid(v_rec.e ->> 'location_id', format('line %s location_id', v_rec.ord));
      v_qty := public.clean_number(v_rec.e ->> 'qty', format('line %s qty', v_rec.ord),
                                   case when p_doc_type = 'adjustment' then -1000000000 else 0.001 end, 1000000000, 3);
      if v_qty = 0 then
        raise exception 'invalid_input' using errcode = '22023', detail = format('line %s qty: must not be 0', v_rec.ord);
      end if;
      if not exists (select 1 from public.products where id = v_pid and active) then
        raise exception 'not_found' using errcode = 'P0002', detail = format('line %s: active product not found', v_rec.ord);
      end if;
      if not exists (select 1 from public.locations where id = v_lid and active) then
        raise exception 'not_found' using errcode = 'P0002', detail = format('line %s: active location not found', v_rec.ord);
      end if;
      v_line := v_line + 1;
      v_moves := v_moves || jsonb_build_array(jsonb_build_object(
        'line_no', v_line, 'product_id', v_pid, 'location_id', v_lid,
        'delta', case when p_doc_type = 'dispatch' then -v_qty else v_qty end));
    end if;
  end loop;
  v_count := jsonb_array_length(p_lines);

  -- 5. document number and header (a concurrent request with the same key waits here)
  v_prefix := case p_doc_type when 'receipt' then 'KIR' when 'dispatch' then 'CHQ' when 'transfer' then 'KCH' else 'TZT' end;
  v_doc_no := format('%s-%s-%s', v_prefix, to_char(now(), 'YYYY'), lpad(nextval('public.doc_no_seq')::text, 6, '0'));
  insert into public.stock_documents
    (id, doc_no, doc_type, partner_id, reference, note, idempotency_key, request_hash, line_count, created_by, created_by_name)
  values
    (v_doc_id, v_doc_no, p_doc_type, p_partner_id, v_ref, v_note, p_idempotency_key, v_hash, v_count, v_actor.id, v_actor.full_name)
  on conflict (idempotency_key) do nothing
  returning id into v_inserted;
  if v_inserted is null then
    select * into v_existing from public.stock_documents where idempotency_key = p_idempotency_key;
    if v_existing.request_hash <> v_hash then
      raise exception 'idempotency_conflict' using errcode = '23505', detail = 'this key was already used for a different document';
    end if;
    return jsonb_build_object('status', 'duplicate', 'document_id', v_existing.id, 'doc_no', v_existing.doc_no, 'line_count', v_existing.line_count);
  end if;

  -- 6. lock every affected balance, in a fixed order (product, location) to avoid deadlocks
  for v_k in
    select m.product_id, m.location_id
      from jsonb_to_recordset(v_moves) as m(line_no integer, product_id uuid, location_id uuid, delta numeric)
     group by m.product_id, m.location_id
     order by m.product_id, m.location_id
  loop
    insert into public.stock_balances (product_id, location_id, qty) values (v_k.product_id, v_k.location_id, 0)
    on conflict (product_id, location_id) do nothing;
    select b.qty into v_run from public.stock_balances b
     where b.product_id = v_k.product_id and b.location_id = v_k.location_id
     for update;
    v_bal := jsonb_set(v_bal, array[v_k.product_id::text || '|' || v_k.location_id::text], to_jsonb(v_run));
  end loop;

  -- 7. apply moves in order: no balance may go below zero; each line records the balance after it
  for v_m in
    select m.line_no, m.product_id, m.location_id, m.delta
      from jsonb_to_recordset(v_moves) as m(line_no integer, product_id uuid, location_id uuid, delta numeric)
     order by m.line_no
  loop
    v_key := v_m.product_id::text || '|' || v_m.location_id::text;
    v_prev := (v_bal ->> v_key)::numeric;
    v_run := v_prev + v_m.delta;
    if v_run < 0 then
      select p.sku, l.code into v_sku, v_loc
        from public.products p, public.locations l
       where p.id = v_m.product_id and l.id = v_m.location_id;
      raise exception 'insufficient_stock' using errcode = 'P0001',
        detail = jsonb_build_object('sku', v_sku, 'location', v_loc, 'available', v_prev, 'requested', -v_m.delta)::text;
    end if;
    v_bal := jsonb_set(v_bal, array[v_key], to_jsonb(v_run));
    insert into public.stock_transactions (document_id, line_no, product_id, location_id, qty, balance_after)
    values (v_doc_id, v_m.line_no, v_m.product_id, v_m.location_id, v_m.delta, v_run);
  end loop;

  -- 8. write the final balances (rows are locked since step 6)
  update public.stock_balances b
     set qty = (v_bal ->> (b.product_id::text || '|' || b.location_id::text))::numeric, updated_at = now()
   where (b.product_id, b.location_id) in (
     select m.product_id, m.location_id
       from jsonb_to_recordset(v_moves) as m(line_no integer, product_id uuid, location_id uuid, delta numeric)
   );

  perform public.log_activity(v_actor, 'post_' || p_doc_type, 'stock_document', v_doc_id::text,
    jsonb_build_object('doc_no', v_doc_no, 'lines', v_count, 'moves', jsonb_array_length(v_moves),
                       'partner_id', p_partner_id, 'reference', v_ref));

  return jsonb_build_object('status', 'posted', 'document_id', v_doc_id, 'doc_no', v_doc_no, 'line_count', v_count);
end;
$$;

-- ---------- reliability ----------
-- Balances must equal the sum of their ledger lines. Returns the rows where they differ.
create or replace function public.check_stock_integrity()
returns table (mismatch_product_id uuid, mismatch_location_id uuid, balance_qty numeric, ledger_qty numeric)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.require_role(array['admin']);
  return query
    with ledger as (
      select t.product_id, t.location_id, sum(t.qty) as qty
        from public.stock_transactions t
       group by t.product_id, t.location_id
    ),
    keys as (
      select b.product_id, b.location_id from public.stock_balances b
      union
      select l.product_id, l.location_id from ledger l
    )
    select k.product_id, k.location_id, coalesce(b.qty, 0), coalesce(l.qty, 0)
      from keys k
      left join public.stock_balances b on b.product_id = k.product_id and b.location_id = k.location_id
      left join ledger l on l.product_id = k.product_id and l.location_id = k.location_id
     where coalesce(b.qty, 0) <> coalesce(l.qty, 0);
end;
$$;
