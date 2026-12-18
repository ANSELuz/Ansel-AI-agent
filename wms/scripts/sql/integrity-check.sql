-- Stock integrity for a database owner (run in the SQL editor or with psql, after a restore).
-- Returns the number of product/location pairs where the balance differs from the sum of the ledger.
-- Expected result: 0. The app's Settings → "Qoldiq tekshiruvi" (admin) runs the same check with check_stock_integrity().
select count(*) as mismatches
  from (
    select coalesce(b.product_id, l.product_id) as product_id,
           coalesce(b.location_id, l.location_id) as location_id,
           coalesce(b.qty, 0) as balance,
           coalesce(l.total, 0) as ledger
      from public.stock_balances b
      full join (
        select product_id, location_id, sum(qty) as total
          from public.stock_transactions
         group by product_id, location_id
      ) l on l.product_id = b.product_id and l.location_id = b.location_id
  ) x
 where x.balance <> x.ledger;
