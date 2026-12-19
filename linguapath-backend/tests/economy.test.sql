-- Behaviour tests for energy, VIP and the administrator API. Each check raises an exception
-- on failure, so scripts/test-db.sh stops with the failing check's message.
do $$
declare
  admin_uid  constant uuid := '00000000-0000-4000-8000-00000000a001';
  member_uid constant uuid := '00000000-0000-4000-8000-00000000a002';
  u1   constant text := 'econ-player-one-secret-0123456789abcdef';
  u2   constant text := 'econ-player-two-secret-0123456789abcdef';
  vip1 constant text := 'econ-vip-player-secret-0123456789abcdefg';
  keys text[];
  r jsonb;
  vip_pid uuid;
  n_all integer;
  t_total integer;
  denied boolean;
begin
  select array_agg(lesson_key order by lesson_key) into keys
  from (select lesson_key from public.course_lessons where language = 'en' order by lesson_key limit 6) s;
  if array_length(keys, 1) <> 6 then raise exception 'FAIL setup: need 6 English lessons'; end if;

  -- automatic registration on first launch
  r := public.ensure_player(u1);
  if not (r->>'ok')::boolean or (r->>'energy')::integer <> 45 or (r->>'energy_max')::integer <> 45
     or (r->>'vip')::boolean then
    raise exception 'FAIL: new player should start with 45 energy, not VIP: %', r;
  end if;
  if r->>'nickname' !~ '^user_[0-9a-f]{12}$' then raise exception 'FAIL: default nickname: %', r; end if;
  r := public.ensure_player(u1);
  if (r->>'energy')::integer <> 45 then raise exception 'FAIL: ensure_player changed energy: %', r; end if;
  if (select count(*) from public.players where token_hash = public.lp_token_hash(u1)) <> 1 then
    raise exception 'FAIL: ensure_player created a second player';
  end if;
  r := public.ensure_player('too-short');
  if r->>'error' <> 'invalid_token' then raise exception 'FAIL: short token accepted: %', r; end if;
  r := public.my_profile(u2);
  if r->>'error' <> 'not_registered' then raise exception 'FAIL: unknown device has a profile: %', r; end if;
  r := public.start_lesson(u2, keys[1]);
  if r->>'error' <> 'not_registered' then raise exception 'FAIL: unregistered device started a lesson: %', r; end if;

  -- a lesson costs 15 energy when started
  r := public.start_lesson(u1, keys[1]);
  if not (r->>'ok')::boolean or (r->>'energy')::integer <> 30 or (r->>'charged')::integer <> 15 then
    raise exception 'FAIL: first lesson should cost 15: %', r;
  end if;
  r := public.start_lesson(u1, keys[2]);
  if (r->>'energy')::integer <> 15 then raise exception 'FAIL: second lesson: %', r; end if;
  r := public.start_lesson(u1, keys[3]);
  if (r->>'energy')::integer <> 0 then raise exception 'FAIL: third lesson: %', r; end if;
  r := public.start_lesson(u1, keys[4]);
  if r->>'error' <> 'not_enough_energy' or (r->>'energy')::integer <> 0 or (r->>'cost')::integer <> 15 then
    raise exception 'FAIL: lesson with 0 energy should be refused: %', r;
  end if;
  r := public.start_lesson(u1, 'xx/unknown-lesson');
  if r->>'error' <> 'unknown_lesson' then raise exception 'FAIL: unknown lesson accepted: %', r; end if;

  -- an AI tutor message costs 5 energy; at 0 it is refused
  r := public.spend_ai_message(u1);
  if r->>'error' <> 'not_enough_energy' then raise exception 'FAIL: AI message at 0 energy: %', r; end if;

  -- daily refill: a new day tops energy up to 45, once per day, never lowering it
  update public.players set energy_day = public.lp_today() - 1 where token_hash = public.lp_token_hash(u1);
  r := public.my_profile(u1);
  if (r->>'energy')::integer <> 45 then raise exception 'FAIL: daily refill should give 45: %', r; end if;
  r := public.spend_ai_message(u1);
  if (r->>'energy')::integer <> 40 or (r->>'charged')::integer <> 5 then
    raise exception 'FAIL: AI message should cost 5: %', r;
  end if;
  r := public.my_profile(u1);
  if (r->>'energy')::integer <> 40 then raise exception 'FAIL: refilled twice in one day: %', r; end if;
  update public.players set energy = 60, energy_day = public.lp_today() - 1
   where token_hash = public.lp_token_hash(u1);
  r := public.my_profile(u1);
  if (r->>'energy')::integer <> 60 then raise exception 'FAIL: refill lowered a higher energy value: %', r; end if;

  -- results count only for lessons that were started (paid for) on this device
  r := public.ensure_player(u2);
  r := public.submit_results(u2, jsonb_build_array(jsonb_build_object('k', keys[1], 'a', 100)));
  if (r->>'accepted')::integer <> 0 or (r->>'rejected')::integer <> 1 or (r->>'xp')::integer <> 0 then
    raise exception 'FAIL: results without a started lesson were accepted: %', r;
  end if;
  r := public.start_lesson(u2, keys[1]);
  if (r->>'energy')::integer <> 30 then raise exception 'FAIL: start for u2: %', r; end if;
  r := public.submit_results(u2, jsonb_build_array(jsonb_build_object('k', keys[1], 'a', 100)));
  select exercise_total into t_total from public.course_lessons where lesson_key = keys[1];
  if (r->>'accepted')::integer <> 1 or (r->>'xp')::integer <> 10 + 2 * t_total + 5 then
    raise exception 'FAIL: started and finished lesson not credited: %', r;
  end if;

  -- VIP: create the administrator and one ordinary player to be upgraded
  insert into auth.users (id, email) values
    (admin_uid, 'admin@test.invalid'),
    (member_uid, 'member@test.invalid');
  insert into public.admin_users (user_id) values (admin_uid);
  r := public.ensure_player(vip1);
  select id into vip_pid from public.players where token_hash = public.lp_token_hash(vip1);

  -- an authenticated user who is not an administrator is refused
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', member_uid)::text, true);
  r := public.admin_grant_vip(vip_pid, 30);
  if r->>'error' <> 'forbidden' then raise exception 'FAIL: non-admin granted VIP: %', r; end if;
  r := public.admin_list_players(null, 10, 0);
  if r->>'error' <> 'forbidden' then raise exception 'FAIL: non-admin listed players: %', r; end if;
  reset role;

  -- the public anon key cannot reach any administrator function
  denied := false;
  set local role anon;
  begin
    perform public.admin_list_players(null, 10, 0);
  exception when insufficient_privilege then
    denied := true;
  end;
  reset role;
  if not denied then raise exception 'FAIL: anon can call the administrator API'; end if;

  -- the administrator grants VIP for 30 days and sees all players without tokens
  select count(*) into n_all from public.players;
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', admin_uid)::text, true);
  r := public.admin_grant_vip(vip_pid, 30);
  if not (r->>'ok')::boolean or (r->>'vip_until')::timestamptz < now() + interval '29 days' then
    raise exception 'FAIL: admin could not grant VIP: %', r;
  end if;
  r := public.admin_grant_vip(vip_pid, 0);
  if r->>'error' <> 'invalid_days' then raise exception 'FAIL: zero days accepted: %', r; end if;
  r := public.admin_list_players(null, 10, 0);
  if (r->>'total')::integer <> n_all then
    raise exception 'FAIL: admin list does not show every player: %', r;
  end if;
  if (r->'players'->0) ? 'token_hash' then raise exception 'FAIL: token hash leaked to admin list'; end if;
  r := public.admin_list_players('zzz-no-such-name', 10, 0);
  if (r->>'total')::integer <> 0 then raise exception 'FAIL: search ignored: %', r; end if;
  reset role;

  -- VIP: unlimited energy and AI, lessons cost nothing
  r := public.spend_ai_message(vip1);
  if not (r->>'vip')::boolean or (r->>'charged')::integer <> 0 or (r->>'energy')::integer <> 45 then
    raise exception 'FAIL: VIP AI message should be free: %', r;
  end if;
  for i in 1..5 loop
    r := public.spend_ai_message(vip1);
  end loop;
  r := public.start_lesson(vip1, keys[2]);
  if not (r->>'ok')::boolean or (r->>'charged')::integer <> 0 or (r->>'energy')::integer <> 45 then
    raise exception 'FAIL: VIP lesson should be free: %', r;
  end if;

  -- the administrator revokes VIP: normal rules apply again
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', admin_uid)::text, true);
  r := public.admin_revoke_vip(vip_pid);
  if not (r->>'ok')::boolean then raise exception 'FAIL: revoke: %', r; end if;
  reset role;
  r := public.spend_ai_message(vip1);
  if (r->>'vip')::boolean or (r->>'charged')::integer <> 5 or (r->>'energy')::integer <> 40 then
    raise exception 'FAIL: after revoke an AI message should cost 5: %', r;
  end if;

  -- an expired VIP period is not VIP
  update public.players set vip_until = now() - interval '1 day' where id = vip_pid;
  r := public.my_profile(vip1);
  if (r->>'vip')::boolean then raise exception 'FAIL: expired VIP still active: %', r; end if;

  -- reports are visible to the administrator
  r := public.report_player(u2, (select nickname from public.players where token_hash = public.lp_token_hash(u1)), 'spam');
  if not (r->>'ok')::boolean then raise exception 'FAIL: report: %', r; end if;
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', admin_uid)::text, true);
  r := public.admin_list_reports(10);
  if jsonb_array_length(r->'reports') <> 1 or r->'reports'->0->>'reason' <> 'spam' then
    raise exception 'FAIL: admin report list: %', r;
  end if;
  reset role;

  raise notice 'ALL ECONOMY CHECKS PASSED';
end;
$$;
