-- LinguaPath global leaderboard.
--
-- Players are anonymous. The app creates a random device secret (token) and sends it
-- with every request; the database stores only its SHA-256 hash. Nothing identifies a
-- person: no e-mail, no phone, no account.
--
-- Tables are closed to the anon and authenticated roles (RLS on, no policies). All
-- access goes through the security-definer functions below, which check their input.
-- XP is computed here from the lesson accuracy the app reports, so a client cannot
-- send an XP number of its own.

create table if not exists public.course_lessons (
  lesson_key text primary key,                       -- "<language>/<lessonId>", as in the app
  language text not null,
  exercise_total integer not null check (exercise_total > 0)
);

create table if not exists public.players (
  id uuid primary key default gen_random_uuid(),
  nickname text not null check (nickname ~ '^[[:alnum:]_ ]{3,20}$'),
  nickname_key text not null unique,                 -- lower(nickname): names are unique ignoring case
  token_hash text not null unique,                   -- sha256 hex of the device secret
  xp integer not null default 0 check (xp >= 0),
  lessons_done integer not null default 0 check (lessons_done >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists players_ranking_idx on public.players (xp desc, created_at asc);

create table if not exists public.player_lessons (
  player_id uuid not null references public.players (id) on delete cascade,
  lesson_key text not null references public.course_lessons (lesson_key),
  accuracy integer not null check (accuracy between 0 and 100),   -- best result for this lesson
  xp integer not null check (xp >= 0),
  updated_at timestamptz not null default now(),
  primary key (player_id, lesson_key)
);

create table if not exists public.player_reports (
  id bigint generated always as identity primary key,
  reported_player_id uuid not null references public.players (id) on delete cascade,
  reporter_player_id uuid not null references public.players (id) on delete cascade,
  reason text not null check (char_length(reason) between 1 and 300),
  created_at timestamptz not null default now(),
  constraint player_reports_once unique (reported_player_id, reporter_player_id)
);

alter table public.course_lessons enable row level security;
alter table public.players enable row level security;
alter table public.player_lessons enable row level security;
alter table public.player_reports enable row level security;

-- ---------------------------------------------------------------- helpers (not callable by clients)

create or replace function public.lp_token_hash(p_token text)
returns text
language sql
immutable
as $$
  select encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
$$;

-- Same rule as the app: 2 points per correct answer, +5 for a perfect run.
create or replace function public.lp_lesson_xp(p_accuracy integer, p_total integer)
returns integer
language sql
immutable
as $$
  select 10
       + 2 * ceil(p_accuracy * p_total / 100.0)::integer
       + case when p_accuracy = 100 then 5 else 0 end
$$;

create or replace function public.lp_rank_for(p_xp integer)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select (count(*) + 1)::integer from public.players where xp > p_xp
$$;

-- ---------------------------------------------------------------- client API (RPC)

-- Creates the player for this device, or renames the existing one.
create or replace function public.upsert_player(p_token text, p_nickname text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_nick text := btrim(coalesce(p_nickname, ''));
  v_key text := lower(btrim(coalesce(p_nickname, '')));
  v_player public.players;
begin
  if p_token is null or char_length(p_token) < 32 then
    return jsonb_build_object('ok', false, 'error', 'invalid_token');
  end if;
  if v_nick !~ '^[[:alnum:]_ ]{3,20}$' then
    return jsonb_build_object('ok', false, 'error', 'invalid_nickname');
  end if;
  if v_key in ('admin', 'administrator', 'moderator', 'support', 'system', 'linguapath',
               'anthropic', 'claude', 'null', 'undefined') then
    return jsonb_build_object('ok', false, 'error', 'reserved_nickname');
  end if;
  if exists (select 1 from public.players
             where nickname_key = v_key and token_hash <> public.lp_token_hash(p_token)) then
    return jsonb_build_object('ok', false, 'error', 'nickname_taken');
  end if;

  begin
    insert into public.players as p (nickname, nickname_key, token_hash)
    values (v_nick, v_key, public.lp_token_hash(p_token))
    on conflict (token_hash) do update
      set nickname = excluded.nickname,
          nickname_key = excluded.nickname_key,
          updated_at = now()
    returning p.* into v_player;
  exception when unique_violation then
    -- Two devices chose the same name at the same moment.
    return jsonb_build_object('ok', false, 'error', 'nickname_taken');
  end;

  return jsonb_build_object(
    'ok', true,
    'nickname', v_player.nickname,
    'xp', v_player.xp,
    'lessons_done', v_player.lessons_done,
    'rank', public.lp_rank_for(v_player.xp)
  );
end;
$$;

-- Sends the best accuracy per lesson. Input: [{"k": "en/en-a1-u1-l1", "a": 80}, ...]
-- Unknown lessons and out-of-range values are skipped, never trusted.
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

create or replace function public.my_profile(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_player public.players;
begin
  if p_token is null or char_length(p_token) < 32 then
    return jsonb_build_object('ok', false, 'error', 'invalid_token');
  end if;
  select * into v_player from public.players where token_hash = public.lp_token_hash(p_token);
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_registered');
  end if;
  return jsonb_build_object(
    'ok', true,
    'nickname', v_player.nickname,
    'xp', v_player.xp,
    'lessons_done', v_player.lessons_done,
    'rank', public.lp_rank_for(v_player.xp)
  );
end;
$$;

-- Public ranking (top players with XP) and worldwide totals. Read-only, no personal data.
create or replace function public.leaderboard(p_limit integer default 100)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_rows jsonb;
  v_stats jsonb;
begin
  select coalesce(jsonb_agg(to_jsonb(t) order by t.rank), '[]'::jsonb) into v_rows
  from (
    select rank() over (order by p.xp desc, p.created_at asc)::integer as rank,
           p.nickname,
           p.xp,
           p.lessons_done
    from public.players p
    where p.xp > 0
    order by p.xp desc, p.created_at asc
    limit least(greatest(coalesce(p_limit, 100), 1), 100)
  ) t;

  select jsonb_build_object(
           'players', count(*),
           'total_xp', coalesce(sum(xp), 0),
           'lessons_completed', coalesce(sum(lessons_done), 0)
         )
  into v_stats
  from public.players;

  return jsonb_build_object('ok', true, 'players', v_rows, 'stats', v_stats);
end;
$$;

-- Removes this device's player and all of its lesson results (account deletion in the app).
create or replace function public.delete_player(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_token is null or char_length(p_token) < 32 then
    return jsonb_build_object('ok', false, 'error', 'invalid_token');
  end if;
  delete from public.players where token_hash = public.lp_token_hash(p_token);
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_registered');
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

-- Reports a nickname for review in the Supabase dashboard (table player_reports).
create or replace function public.report_player(p_token text, p_nickname text, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_reporter uuid;
  v_target uuid;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  if p_token is null or char_length(p_token) < 32 then
    return jsonb_build_object('ok', false, 'error', 'invalid_token');
  end if;
  select id into v_reporter from public.players where token_hash = public.lp_token_hash(p_token);
  if v_reporter is null then
    return jsonb_build_object('ok', false, 'error', 'not_registered');
  end if;
  if char_length(v_reason) not between 1 and 300 then
    return jsonb_build_object('ok', false, 'error', 'invalid_reason');
  end if;
  select id into v_target from public.players where nickname_key = lower(btrim(coalesce(p_nickname, '')));
  if v_target is null then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if v_target = v_reporter then
    return jsonb_build_object('ok', false, 'error', 'invalid_target');
  end if;
  insert into public.player_reports (reported_player_id, reporter_player_id, reason)
  values (v_target, v_reporter, v_reason)
  on conflict on constraint player_reports_once do nothing;
  return jsonb_build_object('ok', true);
end;
$$;

-- ---------------------------------------------------------------- permissions

revoke all on function public.lp_token_hash(text) from public, anon, authenticated;
revoke all on function public.lp_lesson_xp(integer, integer) from public, anon, authenticated;
revoke all on function public.lp_rank_for(integer) from public, anon, authenticated;

revoke all on function public.upsert_player(text, text) from public;
revoke all on function public.submit_results(text, jsonb) from public;
revoke all on function public.my_profile(text) from public;
revoke all on function public.leaderboard(integer) from public;
revoke all on function public.delete_player(text) from public;
revoke all on function public.report_player(text, text, text) from public;

grant execute on function public.upsert_player(text, text) to anon, authenticated;
grant execute on function public.submit_results(text, jsonb) to anon, authenticated;
grant execute on function public.my_profile(text) to anon, authenticated;
grant execute on function public.leaderboard(integer) to anon, authenticated;
grant execute on function public.delete_player(text) to anon, authenticated;
grant execute on function public.report_player(text, text, text) to anon, authenticated;
