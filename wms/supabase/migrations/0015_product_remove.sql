-- WMS migration 0015: a product that is not needed can be removed from the catalogue.
-- It only adds one function. It changes no table and no existing function, and it posts no stock document.
--
-- remove_product() looks at what the product has been used for:
--   * never used (no stock movement and no QR label, ever): the product and its photo are deleted;
--   * used: the history names it, so it is kept and switched off (active = false). The app then lists it only
--     under "O'chirilgan", where it can be brought back, and no goods can be posted to it.
-- It is refused while the goods are still on a shelf or an active QR label names the product.

create or replace function public.remove_product(p_id uuid, p_expected_version integer)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor public.profiles;
  v_row public.products;
  v_stock numeric;
  v_detail jsonb;
begin
  v_actor := public.require_role(array['manager', 'admin']);
  -- The row lock makes a receipt or a label that is being made for this product wait until this is done.
  select * into v_row from public.products where id = p_id for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0002', detail = 'product not found';
  end if;
  if v_row.version <> p_expected_version then
    raise exception 'version_conflict' using errcode = '40001';
  end if;
  select coalesce(sum(qty), 0) into v_stock from public.stock_balances where product_id = p_id;
  if v_stock <> 0 then
    raise exception 'invalid_input' using errcode = '22023', detail = format('product: %s still in stock', v_stock);
  end if;
  if exists (select 1 from public.qr_tags where product_id = p_id and status = 'active' and deleted_at is null) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'product: an active QR label names it';
  end if;
  v_detail := jsonb_build_object('sku', v_row.sku, 'name', v_row.name);

  if exists (select 1 from public.stock_transactions where product_id = p_id)
     or exists (select 1 from public.qr_tags where product_id = p_id) then
    if v_row.active then
      update public.products set active = false, version = version + 1, updated_at = now(), updated_by = auth.uid()
       where id = p_id;
      perform public.log_activity(v_actor, 'update', 'product', p_id::text, v_detail || '{"active": false}');
    end if;
    return jsonb_build_object('id', p_id, 'deleted', false);
  end if;

  delete from public.stock_balances where product_id = p_id;
  delete from public.product_photos where product_id = p_id;
  delete from public.products where id = p_id;
  perform public.log_activity(v_actor, 'delete', 'product', p_id::text, v_detail);
  return jsonb_build_object('id', p_id, 'deleted', true);
end;
$$;

revoke all on function public.remove_product(uuid, integer) from public, anon;
grant execute on function public.remove_product(uuid, integer) to authenticated;
