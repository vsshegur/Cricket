-- Weekly Cricket: schema, RLS, RPCs. Run once in Supabase SQL editor.
create extension if not exists pgcrypto;

create table profiles(id uuid primary key references auth.users on delete cascade, display_name text, email text, avatar_url text, created_at timestamptz default now());
create table cricket_groups(id uuid primary key default gen_random_uuid(), name text not null, logo_url text,
  owner_user_id uuid not null references auth.users, is_active boolean default true, created_at timestamptz default now());
create table group_members(id uuid primary key default gen_random_uuid(), group_id uuid not null references cricket_groups on delete cascade,
  user_id uuid not null references auth.users on delete cascade, role text not null check (role in ('owner','organizer','viewer')),
  status text not null default 'active' check (status in ('active','removed')), joined_at timestamptz default now(), unique(group_id,user_id));
create table group_invitations(id uuid primary key default gen_random_uuid(), group_id uuid not null references cricket_groups on delete cascade,
  invited_email text not null, role text not null check (role in ('organizer','viewer')), token_hash text not null unique,
  invited_by uuid not null references auth.users, expires_at timestamptz not null, accepted_at timestamptz, revoked_at timestamptz, created_at timestamptz default now());
create unique index one_active_invite on group_invitations(group_id, lower(invited_email)) where accepted_at is null and revoked_at is null;
create table players(id uuid primary key default gen_random_uuid(), group_id uuid not null references cricket_groups on delete cascade,
  full_name text not null, nickname text, photo_url text, phone text, notes text, is_active boolean default true,
  is_guest boolean default false, -- converting guest -> permanent = set is_guest=false (same id keeps history)
  created_at timestamptz default now(), updated_at timestamptz default now());
create unique index players_unique_name on players(group_id, lower(full_name)) where is_guest = false;
create table matches(id uuid primary key default gen_random_uuid(), group_id uuid not null references cricket_groups on delete cascade,
  match_date timestamptz not null default now(), created_by uuid references auth.users, status text not null default 'confirmed' check (status in ('draft','confirmed')),
  first_distribution_group_count int, generation_mode text check (generation_mode in ('random','balanced','rotation')), history_window int,
  balance_score numeric, toss_winner text check (toss_winner in ('A','B')), toss_result text check (toss_result in ('heads','tails')),
  toss_decision text check (toss_decision in ('bat','bowl')), created_at timestamptz default now(), updated_at timestamptz default now());
create table match_players(id uuid primary key default gen_random_uuid(), group_id uuid not null references cricket_groups on delete cascade,
  match_id uuid not null references matches on delete cascade, player_id uuid not null references players on delete restrict,
  team text check (team in ('A','B')), is_substitute boolean default false, is_captain boolean default false, unique(match_id, player_id));
create table toss_history(id uuid primary key default gen_random_uuid(), group_id uuid not null references cricket_groups on delete cascade,
  match_id uuid references matches on delete set null, team_a_side text, toss_result text, winner text, decision text, created_by uuid references auth.users, created_at timestamptz default now());
create table activity_logs(id uuid primary key default gen_random_uuid(), group_id uuid not null references cricket_groups on delete cascade,
  user_id uuid references auth.users, action text not null, entity_type text, entity_id uuid, details jsonb, created_at timestamptz default now());
create index on group_members(user_id); create index on players(group_id); create index on matches(group_id, match_date desc);
create index on match_players(match_id); create index on match_players(group_id, player_id); create index on activity_logs(group_id, created_at desc);

-- Pairing history is DERIVED from confirmed matches, so edits/deletes can never leave stale or double-counted rows.
create view pairing_history with (security_invoker = true) as
select m.group_id, a.player_id as player1, b.player_id as player2,
  count(*) filter (where a.team = b.team) as same_team,
  count(*) filter (where a.team <> b.team) as opposing,
  max(m.match_date) filter (where a.team = b.team) as last_together
from match_players a join match_players b on a.match_id = b.match_id and a.player_id < b.player_id
join matches m on m.id = a.match_id and m.status = 'confirmed'
where not a.is_substitute and not b.is_substitute
group by m.group_id, a.player_id, b.player_id;

-- Permission helpers (checked live on every query => removal revokes access immediately)
create function is_member(g uuid) returns boolean language sql stable security definer set search_path=public as
$$ select exists(select 1 from group_members where group_id=g and user_id=auth.uid() and status='active') $$;
create function can_edit(g uuid) returns boolean language sql stable security definer set search_path=public as
$$ select exists(select 1 from group_members where group_id=g and user_id=auth.uid() and status='active' and role in ('owner','organizer')) $$;
create function is_owner(g uuid) returns boolean language sql stable security definer set search_path=public as
$$ select exists(select 1 from group_members where group_id=g and user_id=auth.uid() and status='active' and role='owner') $$;

alter table profiles enable row level security; alter table cricket_groups enable row level security; alter table group_members enable row level security;
alter table group_invitations enable row level security; alter table players enable row level security; alter table matches enable row level security;
alter table match_players enable row level security; alter table toss_history enable row level security; alter table activity_logs enable row level security;

create policy p_profile_self on profiles for select using (id = auth.uid() or exists(select 1 from group_members a join group_members b on a.group_id=b.group_id where a.user_id=auth.uid() and b.user_id=profiles.id and a.status='active'));
create policy p_profile_upd on profiles for update using (id = auth.uid()) with check (id = auth.uid());
create policy g_sel on cricket_groups for select using (is_member(id));
create policy g_upd on cricket_groups for update using (is_owner(id)) with check (is_owner(id));
create policy g_del on cricket_groups for delete using (is_owner(id));
create policy gm_sel on group_members for select using (is_member(group_id));   -- writes only via RPCs below
create policy gi_sel on group_invitations for select using (is_owner(group_id)); -- writes only via RPCs below
do $$ declare t text; begin foreach t in array array['players','matches','match_players','toss_history'] loop
  execute format('create policy %I_sel on %I for select using (is_member(group_id))', t, t);
  execute format('create policy %I_ins on %I for insert with check (can_edit(group_id))', t, t);
  execute format('create policy %I_upd on %I for update using (can_edit(group_id)) with check (can_edit(group_id))', t, t);
  execute format('create policy %I_del on %I for delete using (can_edit(group_id))', t, t);
end loop; end $$;
create policy al_sel on activity_logs for select using (is_member(group_id));
create policy al_ins on activity_logs for insert with check (can_edit(group_id) and user_id = auth.uid());

create function handle_new_user() returns trigger language plpgsql security definer set search_path=public as $$
begin insert into profiles(id,email,display_name,avatar_url) values (new.id,new.email,coalesce(new.raw_user_meta_data->>'full_name',new.email),new.raw_user_meta_data->>'avatar_url') on conflict do nothing; return new; end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function handle_new_user();

-- Trusted operations
create function create_group(p_name text) returns uuid language plpgsql security definer set search_path=public as $$
declare g uuid; begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  insert into cricket_groups(name, owner_user_id) values (trim(p_name), auth.uid()) returning id into g;
  insert into group_members(group_id,user_id,role) values (g, auth.uid(), 'owner'); return g; end $$;

create function create_invitation(p_group uuid, p_email text, p_role text) returns text language plpgsql security definer set search_path=public, extensions as $$
declare tok text; begin
  if not is_owner(p_group) then raise exception 'forbidden'; end if;
  if p_role not in ('organizer','viewer') then raise exception 'bad role'; end if;
  update group_invitations set revoked_at = now() where group_id=p_group and lower(invited_email)=lower(p_email) and accepted_at is null and revoked_at is null and expires_at < now();
  tok := encode(gen_random_bytes(24),'hex');
  insert into group_invitations(group_id,invited_email,role,token_hash,invited_by,expires_at)
    values (p_group, lower(trim(p_email)), p_role, encode(digest(tok,'sha256'),'hex'), auth.uid(), now() + interval '7 days');
  return tok; end $$;  -- raw token returned ONCE; only its hash is stored. Resend = revoke + create again.

create function revoke_invitation(p_id uuid) returns void language plpgsql security definer set search_path=public as $$
begin update group_invitations set revoked_at=now() where id=p_id and accepted_at is null and is_owner(group_id); end $$;

create function accept_invitation(p_token text) returns uuid language plpgsql security definer set search_path=public, extensions as $$
declare inv group_invitations; begin
  select * into inv from group_invitations where token_hash = encode(digest(p_token,'sha256'),'hex')
    and accepted_at is null and revoked_at is null and expires_at > now();
  if not found then raise exception 'invalid or expired invitation'; end if;
  if lower(inv.invited_email) <> lower(coalesce(auth.jwt()->>'email','')) then raise exception 'invitation is for a different email'; end if;
  insert into group_members(group_id,user_id,role) values (inv.group_id, auth.uid(), inv.role)
    on conflict (group_id,user_id) do update set status='active', role = case when group_members.role='owner' then 'owner' else excluded.role end;
  update group_invitations set accepted_at = now() where id = inv.id; return inv.group_id; end $$;

create function set_member_role(p_group uuid, p_user uuid, p_role text) returns void language plpgsql security definer set search_path=public as $$
begin if not is_owner(p_group) then raise exception 'forbidden'; end if;
  if p_role not in ('organizer','viewer') then raise exception 'bad role'; end if;
  update group_members set role=p_role where group_id=p_group and user_id=p_user and role<>'owner'; end $$;

create function remove_member(p_group uuid, p_user uuid) returns void language plpgsql security definer set search_path=public as $$
begin if not is_owner(p_group) then raise exception 'forbidden'; end if;
  delete from group_members where group_id=p_group and user_id=p_user and role<>'owner'; end $$;

-- Storage: private bucket, files stored as <group_id>/<file>
insert into storage.buckets(id,name,public) values ('player-photos','player-photos',false) on conflict do nothing;
create policy ph_sel on storage.objects for select using (bucket_id='player-photos' and is_member(((storage.foldername(name))[1])::uuid));
create policy ph_ins on storage.objects for insert with check (bucket_id='player-photos' and can_edit(((storage.foldername(name))[1])::uuid));
create policy ph_upd on storage.objects for update using (bucket_id='player-photos' and can_edit(((storage.foldername(name))[1])::uuid));
create policy ph_del on storage.objects for delete using (bucket_id='player-photos' and can_edit(((storage.foldername(name))[1])::uuid));
