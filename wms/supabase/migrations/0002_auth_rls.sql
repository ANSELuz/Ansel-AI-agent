-- WMS Phase 1 — 0002: user profiles, immutability, helper functions, row level security.

-- ---------- immutability ----------
create or replace function public.forbid_change()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  raise exception 'immutable_record'
    using detail = format('%I.%I rows cannot be changed or deleted; post a correcting document instead', tg_table_schema, tg_table_name);
end;
$$;

create trigger stock_documents_immutable
  before update or delete on public.stock_documents
  for each row execute function public.forbid_change();
create trigger stock_transactions_immutable
  before update or delete on public.stock_transactions
  for each row execute function public.forbid_change();
create trigger activity_log_immutable
  before update or delete on public.activity_log
  for each row execute function public.forbid_change();

create trigger stock_documents_no_truncate
  before truncate on public.stock_documents
  for each statement execute function public.forbid_change();
create trigger stock_transactions_no_truncate
  before truncate on public.stock_transactions
  for each statement execute function public.forbid_change();
create trigger activity_log_no_truncate
  before truncate on public.activity_log
  for each statement execute function public.forbid_change();

-- ---------- profiles ----------
-- A new sign-up gets an inactive viewer profile. An admin activates it and sets the role.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.profiles (id, full_name, role, active)
  values (
    new.id,
    coalesce(nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''), split_part(coalesce(new.email, 'user'), '@', 1)),
    'viewer',
    false
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- helpers used by policies and functions ----------
-- True when the caller has an active profile.
create or replace function public.is_active_user()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (select 1 from public.profiles p where p.id = auth.uid() and p.active);
$$;

-- True when the caller is active and has one of the given roles.
create or replace function public.has_any_role(p_roles text[])
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.active and p.role = any (p_roles)
  );
$$;

-- Returns the caller's active profile or raises. Used at the start of every write function.
create or replace function public.require_role(p_roles text[])
returns public.profiles
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v public.profiles;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  select * into v from public.profiles p where p.id = auth.uid() and p.active;
  if not found then
    raise exception 'account_inactive' using errcode = '42501';
  end if;
  if not (v.role = any (p_roles)) then
    raise exception 'forbidden' using errcode = '42501', detail = format('role %s may not do this', v.role);
  end if;
  return v;
end;
$$;

-- ---------- row level security ----------
alter table public.profiles            enable row level security;
alter table public.warehouses          enable row level security;
alter table public.locations           enable row level security;
alter table public.units               enable row level security;
alter table public.categories          enable row level security;
alter table public.products            enable row level security;
alter table public.partners            enable row level security;
alter table public.stock_balances      enable row level security;
alter table public.stock_documents     enable row level security;
alter table public.stock_transactions  enable row level security;
alter table public.activity_log        enable row level security;

-- Own profile is always readable (so an inactive user can see why they are blocked); admins see all.
create policy profiles_read on public.profiles for select to authenticated
  using (id = auth.uid() or public.has_any_role(array['admin']));

-- Business data: any active user reads. Nothing writes directly; writes go through functions.
create policy warehouses_read   on public.warehouses   for select to authenticated using (public.is_active_user());
create policy locations_read    on public.locations    for select to authenticated using (public.is_active_user());
create policy units_read        on public.units        for select to authenticated using (public.is_active_user());
create policy categories_read   on public.categories   for select to authenticated using (public.is_active_user());
create policy products_read     on public.products     for select to authenticated using (public.is_active_user());
create policy partners_read     on public.partners     for select to authenticated using (public.is_active_user());
create policy balances_read     on public.stock_balances     for select to authenticated using (public.is_active_user());
create policy documents_read    on public.stock_documents    for select to authenticated using (public.is_active_user());
create policy transactions_read on public.stock_transactions for select to authenticated using (public.is_active_user());

-- The audit trail is for managers and admins only.
create policy activity_read on public.activity_log for select to authenticated
  using (public.has_any_role(array['manager', 'admin']));
