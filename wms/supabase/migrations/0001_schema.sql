-- WMS Phase 1 — 0001: tables, constraints, indexes.
-- Run as the database owner (postgres / Supabase SQL editor). Writes are not granted to
-- client roles here; see 0002 (RLS) and 0004 (grants).

-- ---------- users ----------
create table public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  full_name   text not null check (char_length(btrim(full_name)) between 1 and 120),
  role        text not null default 'viewer' check (role in ('admin', 'manager', 'operator', 'viewer')),
  active      boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- ---------- master data ----------
create table public.warehouses (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique check (code ~ '^[A-Z0-9][A-Z0-9-]{0,19}$'),
  name        text not null check (char_length(btrim(name)) between 1 and 120),
  active      boolean not null default true,
  version     integer not null default 1,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table public.locations (
  id           uuid primary key default gen_random_uuid(),
  warehouse_id uuid not null references public.warehouses(id) on delete restrict,
  code         text not null check (code ~ '^[A-Z0-9][A-Z0-9-]{0,29}$'),
  name         text not null default '' check (char_length(name) <= 120),
  active       boolean not null default true,
  version      integer not null default 1,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (warehouse_id, code)
);

create table public.units (
  code       text primary key check (code ~ '^[a-z0-9]{1,12}$'),
  name       text not null check (char_length(btrim(name)) between 1 and 40),
  active     boolean not null default true
);

create table public.categories (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(btrim(name)) between 1 and 120),
  parent_id  uuid references public.categories(id) on delete restrict,
  active     boolean not null default true,
  version    integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (parent_id is null or parent_id <> id)
);
create unique index categories_name_key on public.categories (lower(btrim(name)));

create table public.products (
  id           uuid primary key default gen_random_uuid(),
  sku          text not null unique check (sku ~ '^[A-Z0-9][A-Z0-9._-]{1,39}$'),
  barcode      text check (barcode ~ '^[0-9A-Za-z-]{4,64}$'),
  name         text not null check (char_length(btrim(name)) between 1 and 200),
  category_id  uuid references public.categories(id) on delete restrict,
  unit_code    text not null references public.units(code),
  min_stock    numeric(14,3) not null default 0 check (min_stock >= 0),
  cost_price   numeric(14,2) not null default 0 check (cost_price >= 0),
  sale_price   numeric(14,2) not null default 0 check (sale_price >= 0),
  description  text not null default '' check (char_length(description) <= 2000),
  active       boolean not null default true,
  version      integer not null default 1,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  created_by   uuid references auth.users(id) on delete set null,
  updated_by   uuid references auth.users(id) on delete set null
);
create unique index products_barcode_key on public.products (barcode) where barcode is not null;

create table public.partners (
  id         uuid primary key default gen_random_uuid(),
  kind       text not null check (kind in ('supplier', 'customer')),
  code       text not null unique check (code ~ '^[A-Z0-9][A-Z0-9-]{0,19}$'),
  name       text not null check (char_length(btrim(name)) between 1 and 160),
  phone      text not null default '' check (char_length(phone) <= 40),
  email      text not null default '' check (char_length(email) <= 120),
  address    text not null default '' check (char_length(address) <= 300),
  tax_id     text not null default '' check (char_length(tax_id) <= 30),
  note       text not null default '' check (char_length(note) <= 500),
  active     boolean not null default true,
  version    integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------- stock ----------
-- Current quantity per product and location. Changed only by post_stock_document().
create table public.stock_balances (
  product_id  uuid not null references public.products(id) on delete restrict,
  location_id uuid not null references public.locations(id) on delete restrict,
  qty         numeric(14,3) not null default 0 check (qty >= 0),
  updated_at  timestamptz not null default now(),
  primary key (product_id, location_id)
);
create index stock_balances_location_idx on public.stock_balances (location_id);

-- A posted document (kirim, chiqim, ko'chirish, tuzatish, boshlang'ich qoldiq). Immutable.
create table public.stock_documents (
  id               uuid primary key default gen_random_uuid(),
  doc_no           text not null unique,
  doc_type         text not null check (doc_type in ('receipt', 'dispatch', 'transfer', 'adjustment', 'opening')),
  partner_id       uuid references public.partners(id) on delete restrict,
  reference        text not null default '' check (char_length(reference) <= 80),
  note             text not null default '' check (char_length(note) <= 500),
  idempotency_key  uuid not null unique,
  request_hash     text not null,
  line_count       integer not null check (line_count between 1 and 200),
  created_by       uuid references auth.users(id) on delete set null,
  created_by_name  text not null default '',
  created_at       timestamptz not null default now()
);
create index stock_documents_created_idx on public.stock_documents (created_at desc);

-- Every stock change, one row per line, with the balance after that line. Immutable.
create table public.stock_transactions (
  id            bigint generated always as identity primary key,
  document_id   uuid not null references public.stock_documents(id) on delete restrict,
  line_no       integer not null check (line_no > 0),
  product_id    uuid not null references public.products(id) on delete restrict,
  location_id   uuid not null references public.locations(id) on delete restrict,
  qty           numeric(14,3) not null check (qty <> 0),
  balance_after numeric(14,3) not null check (balance_after >= 0),
  created_at    timestamptz not null default now(),
  unique (document_id, line_no)
);
create index stock_transactions_item_idx on public.stock_transactions (product_id, location_id, id);
create index stock_transactions_created_idx on public.stock_transactions (created_at desc);

-- ---------- audit ----------
-- Who did what and when. Immutable.
create table public.activity_log (
  id          bigint generated always as identity primary key,
  occurred_at timestamptz not null default now(),
  actor_id    uuid references auth.users(id) on delete set null,
  actor_name  text not null default '',
  action      text not null check (char_length(action) between 1 and 60),
  entity      text not null check (char_length(entity) between 1 and 40),
  entity_id   text not null default '',
  details     jsonb not null default '{}'::jsonb
);
create index activity_log_time_idx on public.activity_log (occurred_at desc);
