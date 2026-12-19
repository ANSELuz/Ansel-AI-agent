-- LinguaPath accounts, energy and VIP (second migration).
--
-- Every device becomes a player automatically on its first launch (ensure_player), with
-- a default nickname the player can change. Players start with 45 energy. Energy refills
-- to 45 once per day (Asia/Tashkent) and never lowers a higher value. Starting a lesson
-- costs 15 energy; one AI tutor message costs 5. VIP players (vip_until in the future) pay
-- nothing and are never blocked.
--
-- XP is credited only for lessons the player has started (a row in lesson_attempts), so a
-- client cannot earn XP for lessons it did not pay for.
--
-- The administrator is a Supabase Auth user listed in admin_users. Admin functions check
-- that first and are granted to the authenticated role only: they are not reachable with
-- the public anon key or with a device token.

alter table public.players
  add column if not exists energy integer not null default 45 check (energy >= 0),
  add column if not exists energy_day date not null default ((now() at time zone 'Asia/Tashkent')::date),
  add column if not exists vip_until timestamptz;

create table if not exists public.lesson_attempts (
  id bigint generated always as identity primary key,
  player_id uuid not null references public.players (id) on delete cascade,
  lesson_key text not null references public.course_lessons (lesson_key),
  created_at timestamptz not null default now()
);

create index if not exists lesson_attempts_player_lesson_idx
  on public.lesson_attempts (player_id, lesson_key);

create table if not exists public.admin_users (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.lesson_attempts enable row level security;
alter table public.admin_users enable row level security;

-- ---------------------------------------------------------------- economy helpers (not callable by clients)

create or replace function public.lp_energy_max()
returns integer
language sql
immutable
as $$ select 45 $$;

create or replace function public.lp_lesson_cost()
returns integer
language sql
immutable
as $$ select 15 $$;

create or replace function public.lp_ai_cost()
returns integer
language sql
immutable
as $$ select 5 $$;

create or replace function public.lp_today()
returns date
language sql
stable
as $$ select (now() at time zone 'Asia/Tashkent')::date $$;

create or replace function public.lp_is_vip(p_player public.players)
returns boolean
language sql
stable
as $$
  select p_player.vip_until is not null and p_player.vip_until > now()
$$;

-- Tops energy up to the daily minimum once per day. Never lowers a higher value
-- (an admin may have given more).
create or replace function public.lp_refresh_energy(p_player_id uuid)
returns public.players
language plpgsql
security definer
set search_path = public
as $$
declare
  v_player public.players;
begin
  update public.players p
     set energy = greatest(p.energy, public.lp_energy_max()),
         energy_day = public.lp_today()
   where p.id = p_player_id
     and p.energy_day < public.lp_today();

  select * into v_player from public.players where id = p_player_id;
  return v_player;
end;
$$;

create or replace function public.lp_profile_json(p_player public.players)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'ok', true,
    'nickname', p_player.nickname,
    'xp', p_player.xp,
    'lessons_done', p_player.lessons_done,
    'rank', public.lp_rank_for(p_player.xp),
    'energy', p_player.energy,
    'energy_max', public.lp_energy_max(),
    'vip', public.lp_is_vip(p_player),
    'vip_until', p_player.vip_until,
    'lesson_cost', public.lp_lesson_cost(),
    'ai_cost', public.lp_ai_cost()
  )
$$;

create or replace function public.lp_is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.admin_users a where a.user_id = auth.uid())
$$;

-- ---------------------------------------------------------------- client API (RPC): accounts

-- Called on every launch. Creates the player for this device on first use.
create or replace function public.ensure_player(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_hash text;
  v_default text;
  v_player public.players;
begin
  if p_token is null or char_length(p_token) < 32 then
    return jsonb_build_object('ok', false, 'error', 'invalid_token');
  end if;
  v_hash := public.lp_token_hash(p_token);
  v_default := 'user_' || left(v_hash, 12);

  insert into public.players (nickname, nickname_key, token_hash)
  values (v_default, v_default, v_hash)
  on conflict (token_hash) do nothing;

  select * into v_player from public.players where token_hash = v_hash for update;
  v_player := public.lp_refresh_energy(v_player.id);
  return public.lp_profile_json(v_player);
end;
$$;

create or replace function public.my_profile(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_player public.players;
begin
  if p_token is null or char_length(p_token) < 32 then
    return jsonb_build_object('ok', false, 'error', 'invalid_token');
  end if;
  select * into v_player from public.players where token_hash = public.lp_token_hash(p_token) for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_registered');
  end if;
  v_player := public.lp_refresh_energy(v_player.id);
  return public.lp_profile_json(v_player);
end;
$$;

-- ---------------------------------------------------------------- client API (RPC): energy

-- Charges 15 energy (VIP: free) and records an attempt. Results for the lesson are
-- accepted only after this.
create or replace function public.start_lesson(p_token text, p_lesson_key text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_player public.players;
  v_cost integer := public.lp_lesson_cost();
  v_charged integer := 0;
begin
  if p_token is null or char_length(p_token) < 32 then
    return jsonb_build_object('ok', false, 'error', 'invalid_token');
  end if;
  select * into v_player from public.players where token_hash = public.lp_token_hash(p_token) for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_registered');
  end if;
  if not exists (select 1 from public.course_lessons where lesson_key = p_lesson_key) then
    return jsonb_build_object('ok', false, 'error', 'unknown_lesson');
  end if;

  v_player := public.lp_refresh_energy(v_player.id);
  if not public.lp_is_vip(v_player) then
    if v_player.energy < v_cost then
      return jsonb_build_object('ok', false, 'error', 'not_enough_energy',
                                'energy', v_player.energy, 'cost', v_cost);
    end if;
    update public.players
       set energy = energy - v_cost, updated_at = now()
     where id = v_player.id
     returning * into v_player;
    v_charged := v_cost;
  end if;

  insert into public.lesson_attempts (player_id, lesson_key) values (v_player.id, p_lesson_key);
  return public.lp_profile_json(v_player) || jsonb_build_object('charged', v_charged);
end;
$$;

-- Charges 5 energy for one AI tutor message (VIP: free).
create or replace function public.spend_ai_message(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_player public.players;
  v_cost integer := public.lp_ai_cost();
  v_charged integer := 0;
begin
  if p_token is null or char_length(p_token) < 32 then
    return jsonb_build_object('ok', false, 'error', 'invalid_token');
  end if;
  select * into v_player from public.players where token_hash = public.lp_token_hash(p_token) for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_registered');
  end if;

  v_player := public.lp_refresh_energy(v_player.id);
  if not public.lp_is_vip(v_player) then
    if v_player.energy < v_cost then
      return jsonb_build_object('ok', false, 'error', 'not_enough_energy',
                                'energy', v_player.energy, 'cost', v_cost);
    end if;
    update public.players
       set energy = energy - v_cost, updated_at = now()
     where id = v_player.id
     returning * into v_player;
    v_charged := v_cost;
  end if;

  return public.lp_profile_json(v_player) || jsonb_build_object('charged', v_charged);
end;
$$;

-- ---------------------------------------------------------------- client API (RPC): results

-- Sends the best accuracy per lesson. Input: [{"k": "en/en-a1-u1-l1", "a": 80}, ...]
-- Unknown lessons, out-of-range values and lessons the player never started are skipped.
create or replace function public.submit_results(p_token text, p_results jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_player public.players;
  item jsonb;
  v_key text;
  v_acc integer;
  v_total integer;
  v_accepted integer := 0;
  v_rejected integer := 0;
begin
  if p_token is null or char_length(p_token) < 32 then
    return jsonb_build_object('ok', false, 'error', 'invalid_token');
  end if;
  select * into v_player from public.players where token_hash = public.lp_token_hash(p_token);
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_registered');
  end if;
  if jsonb_typeof(p_results) <> 'array' or jsonb_array_length(p_results) > 500 then
    return jsonb_build_object('ok', false, 'error', 'invalid_results');
  end if;

  for item in select value from jsonb_array_elements(p_results) loop
    v_key := item->>'k';
    v_acc := case when jsonb_typeof(item->'a') = 'number' then (item->>'a')::numeric::integer end;
    select exercise_total into v_total from public.course_lessons where lesson_key = v_key;
    if v_total is null or v_acc is null or v_acc < 0 or v_acc > 100 then
      v_rejected := v_rejected + 1;
      continue;
    end if;
    if not exists (select 1 from public.lesson_attempts a
                   where a.player_id = v_player.id and a.lesson_key = v_key) then
      v_rejected := v_rejected + 1;   -- never started (and paid for) on this device
      continue;
    end if;

    insert into public.player_lessons (player_id, lesson_key, accuracy, xp)
    values (v_player.id, v_key, v_acc, public.lp_lesson_xp(v_acc, v_total))
    on conflict (player_id, lesson_key) do update
      set accuracy = greatest(public.player_lessons.accuracy, excluded.accuracy),
          xp = greatest(public.player_lessons.xp, excluded.xp),
          updated_at = now();
    v_accepted := v_accepted + 1;
  end loop;

  -- Totals are always recomputed from the lesson rows, so they cannot drift.
  update public.players p set
    xp = coalesce((select sum(l.xp) from public.player_lessons l where l.player_id = p.id), 0)::integer,
    lessons_done = coalesce((select count(*) from public.player_lessons l where l.player_id = p.id), 0)::integer,
    updated_at = now()
  where p.id = v_player.id
  returning p.* into v_player;

  return jsonb_build_object(
    'ok', true,
    'accepted', v_accepted,
    'rejected', v_rejected,
    'xp', v_player.xp,
    'lessons_done', v_player.lessons_done,
    'rank', public.lp_rank_for(v_player.xp)
  );
end;
$$;

-- ---------------------------------------------------------------- administrator API (RPC)

create or replace function public.admin_list_players(
  p_search text default null,
  p_limit integer default 50,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_search text := lower(nullif(btrim(coalesce(p_search, '')), ''));
  v_total integer;
  v_rows jsonb;
begin
  if not public.lp_is_admin() then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;

  select count(*)::integer into v_total
  from public.players p
  where v_search is null or position(v_search in lower(p.nickname)) > 0;

  select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc), '[]'::jsonb) into v_rows
  from (
    select p.id,
           p.nickname,
           p.xp,
           p.lessons_done,
           p.energy,
           p.vip_until,
           (p.vip_until is not null and p.vip_until > now()) as vip,
           p.created_at,
           (select count(*)::integer from public.player_reports r where r.reported_player_id = p.id) as reports
    from public.players p
    where v_search is null or position(v_search in lower(p.nickname)) > 0
    order by p.created_at desc
    limit least(greatest(coalesce(p_limit, 50), 1), 200)
    offset greatest(coalesce(p_offset, 0), 0)
  ) t;

  return jsonb_build_object('ok', true, 'total', v_total, 'players', v_rows);
end;
$$;

create or replace function public.admin_grant_vip(p_player_id uuid, p_days integer)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_until timestamptz;
begin
  if not public.lp_is_admin() then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  if p_days is null or p_days not between 1 and 3650 then
    return jsonb_build_object('ok', false, 'error', 'invalid_days');
  end if;

  -- Extends an active VIP period; starts a new one from now otherwise.
  update public.players
     set vip_until = greatest(coalesce(vip_until, now()), now()) + make_interval(days => p_days),
         updated_at = now()
   where id = p_player_id
   returning vip_until into v_until;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  return jsonb_build_object('ok', true, 'vip_until', v_until);
end;
$$;

create or replace function public.admin_revoke_vip(p_player_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.lp_is_admin() then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  update public.players set vip_until = null, updated_at = now() where id = p_player_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.admin_list_reports(p_limit integer default 50)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_rows jsonb;
begin
  if not public.lp_is_admin() then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;

  select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc), '[]'::jsonb) into v_rows
  from (
    select r.id,
           r.created_at,
           r.reason,
           r.reported_player_id,
           reported.nickname as reported_nickname,
           reporter.nickname as reporter_nickname
    from public.player_reports r
    join public.players reported on reported.id = r.reported_player_id
    join public.players reporter on reporter.id = r.reporter_player_id
    order by r.created_at desc
    limit least(greatest(coalesce(p_limit, 50), 1), 200)
  ) t;

  return jsonb_build_object('ok', true, 'reports', v_rows);
end;
$$;

-- ---------------------------------------------------------------- permissions

revoke all on function public.lp_energy_max() from public, anon, authenticated;
revoke all on function public.lp_lesson_cost() from public, anon, authenticated;
revoke all on function public.lp_ai_cost() from public, anon, authenticated;
revoke all on function public.lp_today() from public, anon, authenticated;
revoke all on function public.lp_is_vip(public.players) from public, anon, authenticated;
revoke all on function public.lp_refresh_energy(uuid) from public, anon, authenticated;
revoke all on function public.lp_profile_json(public.players) from public, anon, authenticated;
revoke all on function public.lp_is_admin() from public, anon, authenticated;

revoke all on function public.ensure_player(text) from public;
revoke all on function public.start_lesson(text, text) from public;
revoke all on function public.spend_ai_message(text) from public;
revoke all on function public.admin_list_players(text, integer, integer) from public;
revoke all on function public.admin_grant_vip(uuid, integer) from public;
revoke all on function public.admin_revoke_vip(uuid) from public;
revoke all on function public.admin_list_reports(integer) from public;

grant execute on function public.ensure_player(text) to anon, authenticated;
grant execute on function public.start_lesson(text, text) to anon, authenticated;
grant execute on function public.spend_ai_message(text) to anon, authenticated;

grant execute on function public.admin_list_players(text, integer, integer) to authenticated;
grant execute on function public.admin_grant_vip(uuid, integer) to authenticated;
grant execute on function public.admin_revoke_vip(uuid) to authenticated;
grant execute on function public.admin_list_reports(integer) to authenticated;
