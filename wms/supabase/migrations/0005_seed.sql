-- WMS Phase 1 — 0005: reference data. Units match the list used in the ANSEL UZ artifact.
insert into public.units (code, name) values
  ('dona', 'dona'),
  ('kg', 'kg'),
  ('litr', 'litr'),
  ('metr', 'metr'),
  ('m2', 'm²'),
  ('quti', 'quti'),
  ('qop', 'qop'),
  ('rulon', 'rulon'),
  ('juft', 'juft'),
  ('komplekt', 'komplekt'),
  ('boshqa', 'boshqa')
on conflict (code) do nothing;
