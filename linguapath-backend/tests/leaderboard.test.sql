-- Behaviour tests for the leaderboard. Each check raises an exception on failure, so the
-- runner (scripts/test-db.sh) stops with the failing check's message.
do $$
declare
  alice constant text := 'alice-secret-token-0123456789abcdef';
  bob   constant text := 'bob-secret-token-0123456789abcdefgh';
  carol constant text := 'carol-secret-token-0123456789abcdef';
  r jsonb;
  t_l1 integer; t_l2 integer;
  xp_alice integer;
  n integer;
  denied boolean := false;
begin
  -- seed
  select count(*) into n from public.course_lessons;
  if n <> 72 then raise exception 'FAIL seed: expected 72 lessons, got %', n; end if;
  select exercise_total into t_l1 from public.course_lessons where lesson_key = 'en/en-a1-u1-l1';
  select exercise_total into t_l2 from public.course_lessons where lesson_key = 'en/en-a1-u1-l2';
  if t_l1 <> 5 then raise exception 'FAIL seed: en-a1-u1-l1 should have 5 exercises, got %', t_l1; end if;

  -- input validation
  r := public.upsert_player('short', 'Alice');
  if r->>'error' <> 'invalid_token' then raise exception 'FAIL: short token accepted: %', r; end if;
  r := public.upsert_player(alice, 'ab');
  if r->>'error' <> 'invalid_nickname' then raise exception 'FAIL: 2-char nickname accepted: %', r; end if;
  r := public.upsert_player(alice, 'a_very_long_nickname_over_20');
  if r->>'error' <> 'invalid_nickname' then raise exception 'FAIL: long nickname accepted: %', r; end if;
  r := public.upsert_player(alice, 'bad<script>');
  if r->>'error' <> 'invalid_nickname' then raise exception 'FAIL: markup in nickname accepted: %', r; end if;
  r := public.upsert_player(alice, 'Admin');
  if r->>'error' <> 'reserved_nickname' then raise exception 'FAIL: reserved nickname accepted: %', r; end if;

  -- registration, trimming, uniqueness ignoring case
  r := public.upsert_player(alice, '  Alice  ');
  if not (r->>'ok')::boolean or r->>'nickname' <> 'Alice' then raise exception 'FAIL: register alice: %', r; end if;
  if (r->>'rank')::integer <> 1 then raise exception 'FAIL: first player rank should be 1: %', r; end if;
  r := public.upsert_player(bob, 'ALICE');
  if r->>'error' <> 'nickname_taken' then raise exception 'FAIL: duplicate name (other case) accepted: %', r; end if;
  r := public.upsert_player(alice, 'Alice_99');
  if not (r->>'ok')::boolean or r->>'nickname' <> 'Alice_99' then raise exception 'FAIL: rename alice: %', r; end if;
  r := public.upsert_player(bob, 'alice_99');
  if r->>'error' <> 'nickname_taken' then raise exception 'FAIL: freed name not released correctly: %', r; end if;
  r := public.upsert_player(bob, 'Bob Stone');
  if not (r->>'ok')::boolean then raise exception 'FAIL: register bob with a space: %', r; end if;
  r := public.upsert_player(carol, 'Carol');
  if not (r->>'ok')::boolean then raise exception 'FAIL: register carol: %', r; end if;

  -- results count only for lessons the player started (paid for)
  r := public.start_lesson(alice, 'en/en-a1-u1-l1');
  if not (r->>'ok')::boolean then raise exception 'FAIL: alice cannot start l1: %', r; end if;
  r := public.start_lesson(alice, 'en/en-a1-u1-l2');
  if not (r->>'ok')::boolean then raise exception 'FAIL: alice cannot start l2: %', r; end if;

  -- results: accepted, rejected and best-result rules
  r := public.submit_results(alice, jsonb_build_array(
         jsonb_build_object('k', 'en/en-a1-u1-l1', 'a', 100),
         jsonb_build_object('k', 'en/en-a1-u1-l2', 'a', 80),
         jsonb_build_object('k', 'nope/unknown', 'a', 50),
         jsonb_build_object('k', 'en/en-a1-u1-l1', 'a', 'bad'),
         jsonb_build_object('k', 'en/en-a1-u1-l1', 'a', 101)));
  if (r->>'accepted')::integer <> 2 or (r->>'rejected')::integer <> 3 then
    raise exception 'FAIL: accepted/rejected counts: %', r;
  end if;
  -- perfect 5/5 lesson: 10 + 2*5 + 5 = 25 (same as the app)
  -- 80% of t_l2 exercises: correct = ceil(0.8 * t_l2), xp = 10 + 2*correct
  xp_alice := 25 + 10 + 2 * ceil(0.8 * t_l2)::integer;
  if (r->>'xp')::integer <> xp_alice then raise exception 'FAIL: alice xp expected %, got %', xp_alice, r; end if;

  r := public.submit_results(alice, jsonb_build_array(jsonb_build_object('k', 'en/en-a1-u1-l1', 'a', 60)));
  if (r->>'xp')::integer <> xp_alice then raise exception 'FAIL: a worse retry lowered or raised xp: %', r; end if;
  r := public.submit_results(alice, jsonb_build_array(jsonb_build_object('k', 'en/en-a1-u1-l2', 'a', 100)));
  if (r->>'xp')::integer <> 25 + (10 + 2 * t_l2 + 5) then raise exception 'FAIL: perfect retry not counted: %', r; end if;
  if (r->>'lessons_done')::integer <> 2 then raise exception 'FAIL: lessons_done should be 2: %', r; end if;

  -- bob: registered, no results yet -> lower rank than alice, not on the public list
  r := public.start_lesson(bob, 'en/en-a1-u1-l1');
  r := public.submit_results(bob, jsonb_build_array(jsonb_build_object('k', 'en/en-a1-u1-l1', 'a', 80)));
  if (r->>'rank')::integer <> 2 then raise exception 'FAIL: bob rank should be 2: %', r; end if;

  -- errors
  r := public.submit_results(carol, '[]'::jsonb);
  if not (r->>'ok')::boolean or (r->>'accepted')::integer <> 0 then
    raise exception 'FAIL: empty result list should be accepted as a no-op: %', r;
  end if;
  r := public.submit_results('unknown-token-0123456789abcdefghijklmn', '[]'::jsonb);
  if r->>'error' <> 'not_registered' then raise exception 'FAIL: unknown token accepted: %', r; end if;
  r := public.submit_results(alice, '{"not":"array"}'::jsonb);
  if r->>'error' <> 'invalid_results' then raise exception 'FAIL: object instead of array accepted: %', r; end if;
  r := public.submit_results(alice, (select jsonb_agg(jsonb_build_object('k', 'en/en-a1-u1-l1', 'a', 1)) from generate_series(1, 501)));
  if r->>'error' <> 'invalid_results' then raise exception 'FAIL: 501 items accepted: %', r; end if;

  -- profile and public leaderboard
  r := public.my_profile(alice);
  if (r->>'rank')::integer <> 1 or r->>'nickname' <> 'Alice_99' then raise exception 'FAIL: my_profile: %', r; end if;
  r := public.leaderboard(100);
  if jsonb_array_length(r->'players') <> 2 then raise exception 'FAIL: leaderboard should list 2 scoring players: %', r; end if;
  if r->'players'->0->>'nickname' <> 'Alice_99' or (r->'players'->0->>'rank')::integer <> 1 then
    raise exception 'FAIL: leaderboard order: %', r;
  end if;
  if (r->'stats'->>'players')::integer <> 3 then raise exception 'FAIL: stats.players should count all 3 players: %', r; end if;
  if (r->'stats'->>'lessons_completed')::integer <> 3 then raise exception 'FAIL: stats.lessons_completed: %', r; end if;
  r := public.leaderboard(1);
  if jsonb_array_length(r->'players') <> 1 then raise exception 'FAIL: limit ignored: %', r; end if;

  -- reports
  r := public.report_player(bob, 'Alice_99', 'spam names');
  if not (r->>'ok')::boolean then raise exception 'FAIL: report: %', r; end if;
  r := public.report_player(bob, 'Alice_99', 'spam names');
  if not (r->>'ok')::boolean then raise exception 'FAIL: repeat report should be harmless: %', r; end if;
  select count(*) into n from public.player_reports;
  if n <> 1 then raise exception 'FAIL: duplicate report stored, count=%', n; end if;
  r := public.report_player(alice, 'Alice_99', 'self');
  if r->>'error' <> 'invalid_target' then raise exception 'FAIL: self report accepted: %', r; end if;
  r := public.report_player(alice, 'nobody', 'x');
  if r->>'error' <> 'not_found' then raise exception 'FAIL: report of unknown name: %', r; end if;
  r := public.report_player(alice, 'Carol', '   ');
  if r->>'error' <> 'invalid_reason' then raise exception 'FAIL: empty reason accepted: %', r; end if;

  -- privacy: only a hash of the device secret is stored
  select count(*) into n from public.players where token_hash = alice or nickname like '%secret%';
  if n <> 0 then raise exception 'FAIL: raw token stored'; end if;

  -- account deletion removes the player, the lesson results and the ranking entry
  r := public.delete_player(bob);
  if not (r->>'ok')::boolean then raise exception 'FAIL: delete bob: %', r; end if;
  r := public.delete_player(bob);
  if r->>'error' <> 'not_registered' then raise exception 'FAIL: second delete: %', r; end if;
  select count(*) into n from public.player_lessons l join public.players p on p.id = l.player_id
    where p.nickname_key = 'bob stone';
  if n <> 0 then raise exception 'FAIL: deleted player still has lesson rows'; end if;

  -- the public tables are closed to clients: direct reads must be refused
  set local role anon;
  begin
    perform 1 from public.players;
  exception when insufficient_privilege then
    denied := true;
  end;
  reset role;
  if not denied then raise exception 'FAIL: anon can read players directly'; end if;

  raise notice 'ALL LEADERBOARD CHECKS PASSED';
end;
$$;
