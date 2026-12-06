-- Atomic match save: match + players + toss history + activity log in ONE transaction.
create function save_match(p_group uuid, p_match jsonb, p_players jsonb) returns uuid
language plpgsql security definer set search_path=public as $$
declare mid uuid; begin
  if not can_edit(p_group) then raise exception 'forbidden'; end if;
  if exists (select 1 from jsonb_to_recordset(p_players) as x(player_id uuid)
             where not exists (select 1 from players where id = x.player_id and group_id = p_group)) then
    raise exception 'invalid player'; end if;
  insert into matches(group_id, created_by, first_distribution_group_count, generation_mode, history_window, balance_score, toss_winner, toss_result, toss_decision)
  values (p_group, auth.uid(), (p_match->>'fdg')::int, p_match->>'mode', (p_match->>'window')::int, (p_match->>'score')::numeric,
          p_match->>'toss_winner', p_match->>'toss_result', p_match->>'toss_decision') returning id into mid;
  insert into match_players(group_id, match_id, player_id, team, is_substitute, is_captain)
  select p_group, mid, x.player_id, x.team, coalesce(x.is_substitute,false), coalesce(x.is_captain,false)
  from jsonb_to_recordset(p_players) as x(player_id uuid, team text, is_substitute boolean, is_captain boolean);
  if p_match->>'toss_winner' is not null then
    insert into toss_history(group_id, match_id, team_a_side, toss_result, winner, decision, created_by)
    values (p_group, mid, 'heads', p_match->>'toss_result', p_match->>'toss_winner', p_match->>'toss_decision', auth.uid()); end if;
  insert into activity_logs(group_id, user_id, action, entity_type, entity_id) values (p_group, auth.uid(), 'match_confirmed', 'match', mid);
  return mid; end $$;
