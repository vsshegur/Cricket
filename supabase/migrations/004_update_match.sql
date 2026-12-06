-- Atomic match correction. Pairing history is a view over match_players, so it is always rebuilt correctly.
create function update_match(p_match uuid, p_data jsonb, p_players jsonb) returns void
language plpgsql security definer set search_path=public as $$
declare g uuid; begin
  select group_id into g from matches where id = p_match;
  if g is null or not can_edit(g) then raise exception 'forbidden'; end if;
  if exists (select 1 from jsonb_to_recordset(p_players) as x(player_id uuid)
             where not exists (select 1 from players where id = x.player_id and group_id = g)) then raise exception 'invalid player'; end if;
  update matches set toss_winner = nullif(p_data->>'toss_winner',''), toss_result = nullif(p_data->>'toss_result',''),
    toss_decision = nullif(p_data->>'toss_decision',''), updated_at = now() where id = p_match;
  delete from match_players where match_id = p_match;
  insert into match_players(group_id, match_id, player_id, team, is_substitute, is_captain)
  select g, p_match, x.player_id, x.team, coalesce(x.is_substitute,false), coalesce(x.is_captain,false)
  from jsonb_to_recordset(p_players) as x(player_id uuid, team text, is_substitute boolean, is_captain boolean);
  delete from toss_history where match_id = p_match;
  if nullif(p_data->>'toss_winner','') is not null then
    insert into toss_history(group_id, match_id, team_a_side, toss_result, winner, decision, created_by)
    values (g, p_match, 'heads', p_data->>'toss_result', p_data->>'toss_winner', nullif(p_data->>'toss_decision',''), auth.uid()); end if;
  insert into activity_logs(group_id, user_id, action, entity_type, entity_id) values (g, auth.uid(), 'match_updated', 'match', p_match);
end $$;
