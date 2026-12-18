-- WMS — 0010: QR tags, the USD rate and the stock value.
-- Run after 0009. Only new objects are created; nothing existing is changed or deleted.
--
-- QR tag: a label on goods that are on a shelf (product, place, quantity, photo, info). A tag does not change stock on
-- its own. Creating a tag labels goods that are already on the shelf (or receives them first, with the same request).
-- Labelled quantity can never be more than the quantity on the shelf. Moving a tag posts a transfer; writing it off
-- posts an adjustment. Tags are never removed from the database: a deletion is only marked (who, when) and every
-- change is kept in qr_tag_events.
--
-- USD rate: typed in by a manager; every change is kept (append-only). The value of the stock is in so'm (cost price);
-- the dollar value is calculated with the rate that is current when the screen is shown.

-- ---------- USD rate ----------
create table public.exchange_rates (
  id              uuid primary key default gen_random_uuid(),
  rate            numeric(14,2) not null check (rate > 0 and rate <= 1000000),   -- so'm for 1 USD
  created_at      timestamptz not null default now(),
  created_by      uuid references auth.users(id) on delete set null,
  created_by_name text not null default ''
);

alter table public.exchange_rates enable row level security;
create policy exchange_rates_read on public.exchange_rates for select to authenticated using (public.is_active_user());
grant select on public.exchange_rates to authenticated;

create or replace function public.set_usd_rate(p_rate numeric)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor public.profiles;
  v_row public.exchange_rates;
begin
  v_actor := public.require_role(array['manager', 'admin']);
  if p_rate is null or p_rate <= 0 or p_rate > 1000000 then
    raise exception 'invalid_input' using errcode = '22023', detail = 'rate: a positive number of so''m for 1 USD';
  end if;
  insert into public.exchange_rates (rate, created_by, created_by_name)
  values (round(p_rate, 2), v_actor.id, v_actor.full_name)
  returning * into v_row;
  perform public.log_activity(v_actor, 'update', 'exchange_rate', v_row.id::text, jsonb_build_object('rate', v_row.rate));
  return jsonb_build_object('id', v_row.id, 'rate', v_row.rate, 'created_at', v_row.created_at, 'created_by_name', v_row.created_by_name);
end;
$$;

-- ---------- stock value (so'm, at cost price) per warehouse; managers and administrators only ----------
create or replace function public.stock_value_by_warehouse()
returns table (warehouse_id uuid, warehouse_name text, lines integer, value_uzs numeric)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.require_role(array['manager', 'admin']);
  return query
    select w.id, w.name::text,
           (count(b.product_id) filter (where p.active and b.qty > 0))::integer,
           coalesce(sum(b.qty * p.cost_price) filter (where p.active and b.qty > 0), 0)::numeric
      from public.warehouses w
      left join public.locations l on l.warehouse_id = w.id and l.active
      left join public.stock_balances b on b.location_id = l.id
      left join public.products p on p.id = b.product_id
     where w.active
     group by w.id, w.name
     order by w.name;
end;
$$;

-- ---------- QR tags ----------
create table public.qr_tags (
  id               uuid primary key default gen_random_uuid(),
  code             text not null unique check (code ~ '^ANS-[0-9A-F]{10}$'),
  create_key       uuid unique,                                   -- the request key: the same request never makes two tags
  product_id       uuid not null references public.products(id) on delete restrict,
  location_id      uuid not null references public.locations(id) on delete restrict,
  qty              numeric(14,3) not null check (qty > 0),
  status           text not null default 'active' check (status in ('active', 'written_off')),
  info             text not null default '' check (char_length(info) <= 500),
  photo            text check (photo is null or (photo ~ '^data:image/jpeg;base64,[A-Za-z0-9+/=]+$' and char_length(photo) <= 260000)),
  version          integer not null default 1,
  write_off_reason text not null default '' check (char_length(write_off_reason) <= 200),
  written_off_at   timestamptz,
  written_off_by_name text not null default '',
  created_at       timestamptz not null default now(),
  created_by       uuid references auth.users(id) on delete set null,
  created_by_name  text not null default '',
  updated_at       timestamptz not null default now(),
  updated_by_name  text not null default '',
  deleted_at       timestamptz,
  deleted_by       uuid references auth.users(id) on delete set null,
  deleted_by_name  text not null default ''
);
create index qr_tags_product_location on public.qr_tags (product_id, location_id);

create table public.qr_tag_events (
  id          bigint generated always as identity primary key,
  tag_id      uuid not null references public.qr_tags(id) on delete restrict,
  action      text not null check (action in ('created', 'moved', 'edited', 'written_off', 'deleted')),
  detail      jsonb not null default '{}'::jsonb,
  actor_id    uuid references auth.users(id) on delete set null,
  actor_name  text not null default '',
  created_at  timestamptz not null default now()
);
create index qr_tag_events_tag on public.qr_tag_events (tag_id, id);

alter table public.qr_tags enable row level security;
alter table public.qr_tag_events enable row level security;
create policy qr_tags_read on public.qr_tags for select to authenticated using (public.is_active_user());
create policy qr_tag_events_read on public.qr_tag_events for select to authenticated using (public.is_active_user());
grant select on public.qr_tags, public.qr_tag_events to authenticated;

-- A new code: "ANS-" and 10 upper-case hexadecimal characters, not used before.
create or replace function public.qr_new_code()
returns text
language plpgsql
volatile
set search_path = public, pg_temp
as $$
declare
  v_code text;
begin
  loop
    v_code := 'ANS-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
    exit when not exists (select 1 from public.qr_tags where code = v_code);
  end loop;
  return v_code;
end;
$$;

-- Goods on this shelf that no active tag covers yet.
create or replace function public.qr_free_qty(p_product uuid, p_location uuid)
returns numeric
language sql
stable
set search_path = public, pg_temp
as $$
  select coalesce((select b.qty from public.stock_balances b where b.product_id = p_product and b.location_id = p_location), 0)
       - coalesce((select sum(t.qty) from public.qr_tags t
                    where t.product_id = p_product and t.location_id = p_location
                      and t.status = 'active' and t.deleted_at is null), 0);
$$;

create or replace function public.qr_check_photo(p_photo text)
returns void
language plpgsql
immutable
set search_path = public, pg_temp
as $$
begin
  if p_photo is not null and (p_photo !~ '^data:image/jpeg;base64,[A-Za-z0-9+/=]+$' or char_length(p_photo) > 260000) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'photo: a JPEG picture, at most about 190 KB';
  end if;
end;
$$;

-- Label goods. p_receive = true first receives them (a receipt with the same key); otherwise the goods must be on the shelf.
create or replace function public.create_qr_tag(
  p_idempotency_key uuid,
  p_product uuid,
  p_location uuid,
  p_qty text,
  p_receive boolean,
  p_info text default '',
  p_photo text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor public.profiles;
  v_qty numeric;
  v_info text := btrim(coalesce(p_info, ''));
  v_tag public.qr_tags;
  v_doc jsonb := null;
  v_free numeric;
begin
  v_actor := public.require_role(array['operator', 'manager', 'admin']);
  if p_idempotency_key is null then
    raise exception 'invalid_input' using errcode = '22023', detail = 'idempotency_key: required';
  end if;
  select * into v_tag from public.qr_tags where create_key = p_idempotency_key;
  if found then
    return jsonb_build_object('status', 'duplicate', 'id', v_tag.id, 'code', v_tag.code);
  end if;
  v_qty := public.clean_number(p_qty, 'qty', 0.001, 1000000000, 3);
  if char_length(v_info) > 500 then
    raise exception 'invalid_input' using errcode = '22023', detail = 'info: at most 500 characters';
  end if;
  perform public.qr_check_photo(p_photo);
  if not exists (select 1 from public.products where id = p_product and active) then
    raise exception 'not_found' using errcode = 'P0002', detail = 'active product not found';
  end if;
  if not exists (select 1 from public.locations where id = p_location and active) then
    raise exception 'not_found' using errcode = 'P0002', detail = 'active location not found';
  end if;

  -- The shelf row is locked, so two tags for the same goods cannot both take the same free quantity.
  perform 1 from public.stock_balances where product_id = p_product and location_id = p_location for update;
  if coalesce(p_receive, false) then
    v_doc := public.post_stock_document('receipt', p_idempotency_key,
      jsonb_build_array(jsonb_build_object('product_id', p_product, 'location_id', p_location, 'qty', v_qty)),
      null, 'QR', 'QR yorlig''i uchun kirim');
    perform 1 from public.stock_balances where product_id = p_product and location_id = p_location for update;
  end if;
  v_free := public.qr_free_qty(p_product, p_location);
  if v_free < v_qty then
    raise exception 'invalid_input' using errcode = '22023',
      detail = format('qty: only %s free on this shelf (not yet under a QR tag)', v_free);
  end if;

  insert into public.qr_tags (code, create_key, product_id, location_id, qty, info, photo, created_by, created_by_name, updated_by_name)
  values (public.qr_new_code(), p_idempotency_key, p_product, p_location, v_qty, v_info, p_photo, v_actor.id, v_actor.full_name, '')
  returning * into v_tag;
  insert into public.qr_tag_events (tag_id, action, detail, actor_id, actor_name)
  values (v_tag.id, 'created', jsonb_build_object('qty', v_qty, 'received', coalesce(p_receive, false),
            'doc_no', coalesce(v_doc ->> 'doc_no', '')), v_actor.id, v_actor.full_name);
  perform public.log_activity(v_actor, 'create', 'qr_tag', v_tag.id::text, jsonb_build_object('code', v_tag.code, 'qty', v_qty));
  return jsonb_build_object('status', 'posted', 'id', v_tag.id, 'code', v_tag.code, 'doc_no', coalesce(v_doc ->> 'doc_no', ''));
end;
$$;

-- Edit the info and the photo of a tag (any operator, manager or administrator). A stale edit is refused.
create or replace function public.update_qr_tag(p_tag uuid, p_expected_version integer, p_info text, p_photo text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor public.profiles;
  v_tag public.qr_tags;
  v_info text := btrim(coalesce(p_info, ''));
  v_changed text[] := '{}';
begin
  v_actor := public.require_role(array['operator', 'manager', 'admin']);
  select * into v_tag from public.qr_tags where id = p_tag for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0002', detail = 'QR tag not found';
  end if;
  if v_tag.deleted_at is not null then
    raise exception 'invalid_input' using errcode = '22023', detail = 'this QR tag was deleted';
  end if;
  if v_tag.version <> p_expected_version then
    raise exception 'version_conflict' using errcode = '40001';
  end if;
  if char_length(v_info) > 500 then
    raise exception 'invalid_input' using errcode = '22023', detail = 'info: at most 500 characters';
  end if;
  perform public.qr_check_photo(p_photo);
  if v_info is distinct from v_tag.info then v_changed := array_append(v_changed, 'info'); end if;
  if p_photo is distinct from v_tag.photo then v_changed := array_append(v_changed, 'photo'); end if;
  update public.qr_tags
     set info = v_info, photo = p_photo, version = version + 1, updated_at = now(),
         updated_by_name = v_actor.full_name
   where id = p_tag;
  if array_length(v_changed, 1) > 0 then
    insert into public.qr_tag_events (tag_id, action, detail, actor_id, actor_name)
    values (p_tag, 'edited', jsonb_build_object('changed', to_jsonb(v_changed)), v_actor.id, v_actor.full_name);
    perform public.log_activity(v_actor, 'update', 'qr_tag', p_tag::text, jsonb_build_object('changed', to_jsonb(v_changed)));
  end if;
  return jsonb_build_object('id', p_tag, 'version', v_tag.version + 1);
end;
$$;

-- Move the whole tag to another place (any warehouse). Posts a transfer, so the stock history shows it.
create or replace function public.move_qr_tag(p_tag uuid, p_to_location uuid, p_expected_version integer, p_idempotency_key uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor public.profiles;
  v_tag public.qr_tags;
  v_doc jsonb;
  v_from uuid;
begin
  v_actor := public.require_role(array['operator', 'manager', 'admin']);
  if p_idempotency_key is null then
    raise exception 'invalid_input' using errcode = '22023', detail = 'idempotency_key: required';
  end if;
  select * into v_tag from public.qr_tags where id = p_tag for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0002', detail = 'QR tag not found';
  end if;
  -- A repeated request (same key, already posted) is answered without moving the tag twice.
  if exists (select 1 from public.stock_documents where idempotency_key = p_idempotency_key) then
    return jsonb_build_object('status', 'duplicate');
  end if;
  if v_tag.deleted_at is not null or v_tag.status <> 'active' then
    raise exception 'invalid_input' using errcode = '22023', detail = 'only an active QR tag can be moved';
  end if;
  if v_tag.version <> p_expected_version then
    raise exception 'version_conflict' using errcode = '40001';
  end if;
  if p_to_location = v_tag.location_id then
    raise exception 'invalid_input' using errcode = '22023', detail = 'the tag is already in this place';
  end if;
  if not exists (select 1 from public.locations where id = p_to_location and active) then
    raise exception 'not_found' using errcode = 'P0002', detail = 'active location not found';
  end if;
  v_from := v_tag.location_id;
  v_doc := public.post_stock_document('transfer', p_idempotency_key,
    jsonb_build_array(jsonb_build_object('product_id', v_tag.product_id, 'from_location_id', v_from,
                                         'to_location_id', p_to_location, 'qty', v_tag.qty)),
    null, 'QR ' || v_tag.code, 'QR yorlig''i ko''chirildi');
  update public.qr_tags
     set location_id = p_to_location, version = version + 1, updated_at = now(), updated_by_name = v_actor.full_name
   where id = p_tag;
  insert into public.qr_tag_events (tag_id, action, detail, actor_id, actor_name)
  values (p_tag, 'moved', jsonb_build_object('from_location_id', v_from, 'to_location_id', p_to_location,
            'qty', v_tag.qty, 'doc_no', v_doc ->> 'doc_no'), v_actor.id, v_actor.full_name);
  perform public.log_activity(v_actor, 'move', 'qr_tag', p_tag::text, jsonb_build_object('doc_no', v_doc ->> 'doc_no'));
  return jsonb_build_object('status', 'posted', 'doc_no', v_doc ->> 'doc_no');
end;
$$;

-- Write off the goods of a tag (manager or administrator). Posts an adjustment with the reason; the tag stays in history.
create or replace function public.write_off_qr_tag(p_tag uuid, p_reason text, p_expected_version integer, p_idempotency_key uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor public.profiles;
  v_tag public.qr_tags;
  v_reason text;
  v_doc jsonb;
begin
  v_actor := public.require_role(array['manager', 'admin']);
  if p_idempotency_key is null then
    raise exception 'invalid_input' using errcode = '22023', detail = 'idempotency_key: required';
  end if;
  if exists (select 1 from public.stock_documents where idempotency_key = p_idempotency_key) then
    return jsonb_build_object('status', 'duplicate');
  end if;
  v_reason := public.clean_text(p_reason, 'reason', 3, 200);
  select * into v_tag from public.qr_tags where id = p_tag for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0002', detail = 'QR tag not found';
  end if;
  if v_tag.deleted_at is not null or v_tag.status <> 'active' then
    raise exception 'invalid_input' using errcode = '22023', detail = 'only an active QR tag can be written off';
  end if;
  if v_tag.version <> p_expected_version then
    raise exception 'version_conflict' using errcode = '40001';
  end if;
  v_doc := public.post_stock_document('adjustment', p_idempotency_key,
    jsonb_build_array(jsonb_build_object('product_id', v_tag.product_id, 'location_id', v_tag.location_id, 'qty', -v_tag.qty)),
    null, 'SPISANIE QR ' || v_tag.code, 'Spisanie: ' || v_reason);
  update public.qr_tags
     set status = 'written_off', write_off_reason = v_reason, written_off_at = now(), written_off_by_name = v_actor.full_name,
         version = version + 1, updated_at = now(), updated_by_name = v_actor.full_name
   where id = p_tag;
  insert into public.qr_tag_events (tag_id, action, detail, actor_id, actor_name)
  values (p_tag, 'written_off', jsonb_build_object('qty', v_tag.qty, 'reason', v_reason, 'doc_no', v_doc ->> 'doc_no'),
          v_actor.id, v_actor.full_name);
  perform public.log_activity(v_actor, 'write_off', 'qr_tag', p_tag::text, jsonb_build_object('reason', v_reason, 'doc_no', v_doc ->> 'doc_no'));
  return jsonb_build_object('status', 'posted', 'doc_no', v_doc ->> 'doc_no', 'qty', v_tag.qty);
end;
$$;

-- Mark a tag as deleted (manager or administrator). Nothing is removed: the row, its events and who deleted it stay.
-- The goods of an active tag stay on the shelf; only the label is marked as deleted.
create or replace function public.delete_qr_tag(p_tag uuid, p_expected_version integer)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor public.profiles;
  v_tag public.qr_tags;
begin
  v_actor := public.require_role(array['manager', 'admin']);
  select * into v_tag from public.qr_tags where id = p_tag for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0002', detail = 'QR tag not found';
  end if;
  if v_tag.deleted_at is not null then
    raise exception 'invalid_input' using errcode = '22023', detail = 'this QR tag was already deleted';
  end if;
  if v_tag.version <> p_expected_version then
    raise exception 'version_conflict' using errcode = '40001';
  end if;
  update public.qr_tags
     set deleted_at = now(), deleted_by = v_actor.id, deleted_by_name = v_actor.full_name,
         version = version + 1, updated_at = now(), updated_by_name = v_actor.full_name
   where id = p_tag;
  insert into public.qr_tag_events (tag_id, action, detail, actor_id, actor_name)
  values (p_tag, 'deleted', jsonb_build_object('status', v_tag.status, 'qty', v_tag.qty), v_actor.id, v_actor.full_name);
  perform public.log_activity(v_actor, 'delete', 'qr_tag', p_tag::text, jsonb_build_object('code', v_tag.code));
  return jsonb_build_object('id', p_tag, 'status', 'deleted');
end;
$$;

-- Look up a QR code: the tag, its product, where it is (warehouse, place), how much is on the shelf, and its history.
create or replace function public.qr_tag_lookup(p_code text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_tag public.qr_tags;
  v_product public.products;
  v_location public.locations;
  v_warehouse public.warehouses;
  v_events jsonb;
begin
  perform public.require_role(array['viewer', 'operator', 'manager', 'admin']);
  select * into v_tag from public.qr_tags where code = v_code;
  if not found then
    raise exception 'not_found' using errcode = 'P0002', detail = 'QR code not found';
  end if;
  select * into v_product from public.products where id = v_tag.product_id;
  select * into v_location from public.locations where id = v_tag.location_id;
  select * into v_warehouse from public.warehouses where id = v_location.warehouse_id;
  select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'action', e.action, 'detail', e.detail,
                    'actor_name', e.actor_name, 'created_at', e.created_at) order by e.id desc), '[]'::jsonb)
    into v_events
    from public.qr_tag_events e where e.tag_id = v_tag.id;
  return jsonb_build_object(
    'tag', jsonb_build_object('id', v_tag.id, 'code', v_tag.code, 'qty', v_tag.qty, 'status', v_tag.status,
      'info', v_tag.info, 'photo', v_tag.photo, 'version', v_tag.version, 'write_off_reason', v_tag.write_off_reason,
      'written_off_at', v_tag.written_off_at, 'written_off_by_name', v_tag.written_off_by_name,
      'created_at', v_tag.created_at, 'created_by_name', v_tag.created_by_name,
      'updated_at', v_tag.updated_at, 'updated_by_name', v_tag.updated_by_name,
      'deleted_at', v_tag.deleted_at, 'deleted_by_name', v_tag.deleted_by_name),
    'product', jsonb_build_object('id', v_product.id, 'sku', v_product.sku, 'name', v_product.name,
      'unit_code', v_product.unit_code, 'cost_price', v_product.cost_price, 'sale_price', v_product.sale_price,
      'active', v_product.active),
    'location', jsonb_build_object('id', v_location.id, 'code', v_location.code, 'name', v_location.name, 'active', v_location.active),
    'warehouse', jsonb_build_object('id', v_warehouse.id, 'code', v_warehouse.code, 'name', v_warehouse.name),
    'on_shelf', coalesce((select b.qty from public.stock_balances b
                           where b.product_id = v_tag.product_id and b.location_id = v_tag.location_id), 0),
    'free_qty', public.qr_free_qty(v_tag.product_id, v_tag.location_id),
    'events', v_events);
end;
$$;

-- ---------- grants: the app calls these functions; nothing else changes ----------
revoke all on function public.set_usd_rate(numeric) from public, anon;
revoke all on function public.stock_value_by_warehouse() from public, anon;
revoke all on function public.qr_new_code() from public, anon, authenticated;
revoke all on function public.qr_free_qty(uuid, uuid) from public, anon, authenticated;
revoke all on function public.qr_check_photo(text) from public, anon, authenticated;
revoke all on function public.create_qr_tag(uuid, uuid, uuid, text, boolean, text, text) from public, anon;
revoke all on function public.update_qr_tag(uuid, integer, text, text) from public, anon;
revoke all on function public.move_qr_tag(uuid, uuid, integer, uuid) from public, anon;
revoke all on function public.write_off_qr_tag(uuid, text, integer, uuid) from public, anon;
revoke all on function public.delete_qr_tag(uuid, integer) from public, anon;
revoke all on function public.qr_tag_lookup(text) from public, anon;

grant execute on function public.set_usd_rate(numeric) to authenticated;
grant execute on function public.stock_value_by_warehouse() to authenticated;
grant execute on function public.create_qr_tag(uuid, uuid, uuid, text, boolean, text, text) to authenticated;
grant execute on function public.update_qr_tag(uuid, integer, text, text) to authenticated;
grant execute on function public.move_qr_tag(uuid, uuid, integer, uuid) to authenticated;
grant execute on function public.write_off_qr_tag(uuid, text, integer, uuid) to authenticated;
grant execute on function public.delete_qr_tag(uuid, integer) to authenticated;
grant execute on function public.qr_tag_lookup(text) to authenticated;
