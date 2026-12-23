-- WMS migration 0014: what is written on a QR label can be corrected (product, place, quantity, info, photo).
-- It only adds one function. It changes no table and no existing function, and it posts no stock document.
--
-- A label keeps the quantity it was made with, so it goes out of date when goods are received, issued or moved
-- without it. correct_qr_tag() writes the right values on the label; the stock itself is not touched. The rule
-- of creation still holds: a label cannot cover more than is on the shelf and not under another active label.
-- The code of the label stays, so the printed sticker stays valid. Every correction is kept in qr_tag_events
-- with the old and the new values and the name of the person.

create or replace function public.correct_qr_tag(
  p_tag uuid,
  p_expected_version integer,
  p_product uuid,
  p_location uuid,
  p_qty text,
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
  v_tag public.qr_tags;
  v_qty numeric;
  v_info text := btrim(coalesce(p_info, ''));
  v_free numeric;
  v_changed text[] := '{}';
  v_detail jsonb;
begin
  v_actor := public.require_role(array['operator', 'manager', 'admin']);
  select * into v_tag from public.qr_tags where id = p_tag for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0002', detail = 'QR tag not found';
  end if;
  if v_tag.deleted_at is not null or v_tag.status <> 'active' then
    raise exception 'invalid_input' using errcode = '22023', detail = 'only an active QR tag can be corrected';
  end if;
  if v_tag.version <> p_expected_version then
    raise exception 'version_conflict' using errcode = '40001';
  end if;
  v_qty := public.clean_number(p_qty, 'qty', 0.001, 1000000000, 3);
  if char_length(v_info) > 500 then
    raise exception 'invalid_input' using errcode = '22023', detail = 'info: at most 500 characters';
  end if;
  perform public.qr_check_photo(p_photo);

  if p_product is distinct from v_tag.product_id then
    if not exists (select 1 from public.products where id = p_product and active) then
      raise exception 'not_found' using errcode = 'P0002', detail = 'active product not found';
    end if;
    v_changed := array_append(v_changed, 'product');
  end if;
  if p_location is distinct from v_tag.location_id then
    if not exists (select 1 from public.locations where id = p_location and active) then
      raise exception 'not_found' using errcode = 'P0002', detail = 'active location not found';
    end if;
    v_changed := array_append(v_changed, 'place');
  end if;
  if v_qty <> v_tag.qty then v_changed := array_append(v_changed, 'qty'); end if;

  -- Checked only when the product, the place or the quantity changes, so the info and the photo of a label
  -- that is already out of date can still be edited.
  if cardinality(v_changed) > 0 then
    -- The shelf row is locked, so two labels cannot both take the same goods.
    perform 1 from public.stock_balances where product_id = p_product and location_id = p_location for update;
    v_free := public.qr_free_qty(p_product, p_location)
      + case when p_product = v_tag.product_id and p_location = v_tag.location_id then v_tag.qty else 0 end;
    if v_qty > v_free then
      raise exception 'invalid_input' using errcode = '22023',
        detail = format('qty: only %s free on this shelf (not yet under a QR tag)', greatest(v_free, 0));
    end if;
  end if;

  if v_info is distinct from v_tag.info then v_changed := array_append(v_changed, 'info'); end if;
  if p_photo is distinct from v_tag.photo then v_changed := array_append(v_changed, 'photo'); end if;
  if cardinality(v_changed) = 0 then
    return jsonb_build_object('id', p_tag, 'version', v_tag.version, 'changed', '[]'::jsonb);
  end if;

  -- The history keeps the names as they were at this moment.
  v_detail := jsonb_build_object('changed', to_jsonb(v_changed));
  if 'qty' = any (v_changed) then
    v_detail := v_detail || jsonb_build_object('qty_from', v_tag.qty, 'qty_to', v_qty);
  end if;
  if 'product' = any (v_changed) then
    v_detail := v_detail || jsonb_build_object(
      'product_from', (select name from public.products where id = v_tag.product_id),
      'product_to', (select name from public.products where id = p_product));
  end if;
  if 'place' = any (v_changed) then
    v_detail := v_detail || jsonb_build_object(
      'place_from', (select w.name || ' · ' || l.code from public.locations l
                       join public.warehouses w on w.id = l.warehouse_id where l.id = v_tag.location_id),
      'place_to', (select w.name || ' · ' || l.code from public.locations l
                     join public.warehouses w on w.id = l.warehouse_id where l.id = p_location));
  end if;

  update public.qr_tags
     set product_id = p_product, location_id = p_location, qty = v_qty, info = v_info, photo = p_photo,
         version = version + 1, updated_at = now(), updated_by_name = v_actor.full_name
   where id = p_tag;
  insert into public.qr_tag_events (tag_id, action, detail, actor_id, actor_name)
  values (p_tag, 'edited', v_detail, v_actor.id, v_actor.full_name);
  perform public.log_activity(v_actor, 'update', 'qr_tag', p_tag::text, v_detail);
  return jsonb_build_object('id', p_tag, 'version', v_tag.version + 1, 'changed', to_jsonb(v_changed));
end;
$$;

revoke all on function public.correct_qr_tag(uuid, integer, uuid, uuid, text, text, text) from public, anon;
grant execute on function public.correct_qr_tag(uuid, integer, uuid, uuid, text, text, text) to authenticated;
