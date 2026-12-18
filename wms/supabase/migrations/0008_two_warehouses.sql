-- ANSEL UZ migration 0008: the two starting warehouses, "Sklad 1" and "Sklad 2".
--
-- The old ANSEL UZ artifacts were two warehouses, so a new project starts with the same two. The codes are the
-- ones scripts/import-artifact-backup.mjs makes from the old names ("Sklad 1" -> SKLAD-1), so importing an old
-- backup attaches its shelves and items to these warehouses instead of creating copies.
--
-- Runs only while the warehouses table is empty (a new project). A project that already has warehouses keeps
-- exactly what it has. Nothing is changed or deleted.

insert into public.warehouses (code, name, active)
select v.code, v.name, true
from (values ('SKLAD-1', 'Sklad 1'), ('SKLAD-2', 'Sklad 2')) as v(code, name)
where not exists (select 1 from public.warehouses);
