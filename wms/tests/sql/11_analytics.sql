-- WMS Phase 1 — SQL tests for analytics (migration 0006): role rules, input checks, and numbers that are
-- checked against the ledger tables directly, not against the function's own logic.
\set ON_ERROR_STOP on

do $$
begin
  perform wms_test.as_user(wms_test.id('viewer'));
  perform wms_test.ok('viewer cannot read analytics',
    wms_test.try_sql($q$select count(*) from public.stock_analytics(30, 30, null)$q$) like 'ERR:forbidden%');
  perform wms_test.reset_user();

  perform wms_test.as_user(wms_test.id('operator'));
  perform wms_test.ok('operator cannot read analytics',
    wms_test.try_sql($q$select count(*) from public.stock_analytics(30, 30, null)$q$) like 'ERR:forbidden%');
  perform wms_test.reset_user();

  perform wms_test.as_user(wms_test.id('manager'));
  perform wms_test.ok('a period of 0 days is refused',
    wms_test.try_sql($q$select count(*) from public.stock_analytics(0, 30, null)$q$) like 'ERR:invalid_input%');
  perform wms_test.ok('a target of 400 days is refused',
    wms_test.try_sql($q$select count(*) from public.stock_analytics(30, 400, null)$q$) like 'ERR:invalid_input%');
  perform wms_test.ok('an unknown warehouse is refused',
    wms_test.try_sql($q$select count(*) from public.stock_analytics(30, 30, '00000000-0000-0000-0000-0000000000ff')$q$) like 'ERR:invalid_input%');
  perform wms_test.reset_user();
end;
$$;

do $$
declare
  r record;
  v_ledger_on   numeric;
  v_ledger_out  numeric;
  v_ledger_docs integer;
begin
  perform wms_test.as_user(wms_test.id('manager'));

  -- Ledger truth, read straight from the tables.
  select coalesce(sum(b.qty), 0) into v_ledger_on
    from public.stock_balances b where b.product_id = wms_test.id('chair');
  select coalesce(sum(-t.qty), 0), count(distinct t.document_id)::integer
    into v_ledger_out, v_ledger_docs
    from public.stock_transactions t
    join public.stock_documents d on d.id = t.document_id and d.doc_type = 'dispatch'
   where t.product_id = wms_test.id('chair') and t.created_at >= now() - interval '30 days';

  select * into r from public.stock_analytics(30, 30, null) where product_id = wms_test.id('chair');
  perform wms_test.ok('the chair with stock appears in the analytics', found);
  perform wms_test.ok('the test has taken-out history to check against', v_ledger_out > 0);
  perform wms_test.ok('on hand equals the ledger balance', r.on_hand = v_ledger_on);
  perform wms_test.ok('taken out equals the dispatch lines of the period', r.out_qty = v_ledger_out);
  perform wms_test.ok('count equals the number of dispatch documents', r.out_count = v_ledger_docs);
  perform wms_test.ok('stock value is on hand times the cost price (100)',
    r.stock_value = round(v_ledger_on * 100, 2) and r.cost_price = 100);
  perform wms_test.ok('the period used is between 1 and 30 days', r.period_days between 1 and 30);
  perform wms_test.ok('daily rate is taken out divided by the period used',
    abs(r.daily_rate - round(r.out_qty / r.period_days, 3)) < 0.001);
  perform wms_test.ok('days left is stock divided by the daily rate',
    abs(r.days_left - r.on_hand / (r.out_qty / r.period_days)) < 0.1);
  perform wms_test.ok('suggested order covers the 30-day target',
    abs(r.suggest_qty - greatest(0, r.out_qty / r.period_days * 30 - r.on_hand)) < 0.01);
  perform wms_test.ok('a warehouse filter with every place in that warehouse gives the same on hand',
    (select a.on_hand from public.stock_analytics(30, 30, wms_test.id('wh')) a where a.product_id = wms_test.id('chair'))
      = v_ledger_on);
  perform wms_test.reset_user();
end;
$$;

do $$
begin
  perform wms_test.ok('analytics is executable by authenticated only',
    has_function_privilege('authenticated', 'public.stock_analytics(integer,integer,uuid)', 'EXECUTE')
    and not has_function_privilege('anon', 'public.stock_analytics(integer,integer,uuid)', 'EXECUTE')
    and not has_function_privilege('public', 'public.stock_analytics(integer,integer,uuid)', 'EXECUTE'));
end;
$$;

select 'SQL ANALYTICS TESTS PASSED' as result;
