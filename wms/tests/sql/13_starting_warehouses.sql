-- WMS Phase 1 — SQL checks for migration 0008: the two starting warehouses.
\set ON_ERROR_STOP on

do $$
begin
  perform wms_test.ok('starting warehouse SKLAD-1 is named Sklad 1',
    exists (select 1 from public.warehouses where code = 'SKLAD-1' and name = 'Sklad 1' and active));
  perform wms_test.ok('starting warehouse SKLAD-2 is named Sklad 2',
    exists (select 1 from public.warehouses where code = 'SKLAD-2' and name = 'Sklad 2' and active));
end $$;

-- Running the migration again on a project that already has warehouses adds nothing.
\ir ../../supabase/migrations/0008_two_warehouses.sql

do $$
begin
  perform wms_test.ok('running migration 0008 again does not duplicate the starting warehouses',
    (select count(*) = 1 from public.warehouses where code = 'SKLAD-1')
    and (select count(*) = 1 from public.warehouses where code = 'SKLAD-2'));
end $$;
