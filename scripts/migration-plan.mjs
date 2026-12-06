// Pure conversion of the legacy D1 schema. No network or credentials.
const fail=(ok,message)=>{if(!ok)throw new Error(message)}
const segment=(v)=>{fail(typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v),'Invalid legacy ID');return v}
const index=(rows,key)=>{const out=new Map();for(const r of rows){const id=key(r);fail(!out.has(id),'Duplicate source key');out.set(id,r)}return out}
const normEmail=(s)=>String(s||'').trim().toLowerCase()
export function migrationPlan(input){
  const names=['users','groups','members','players','matches','match_players','tosses','photos']
  for(const k of names)fail(Array.isArray(input[k]),'Missing legacy table: '+k)
  const users=index(input.users,x=>segment(x.id)),groups=index(input.groups,x=>segment(x.id)),players=index(input.players,x=>segment(x.id)),matches=index(input.matches,x=>segment(x.id))
  const members=index(input.members,x=>segment(x.group_id)+'/'+segment(x.user_id))
  const emails=new Set(),accounts=[],documents=[],paths=new Set(),photoIds=new Map()
  const add=(path,data)=>{fail(!paths.has(path),'Duplicate destination document');paths.add(path);documents.push({path,data})}
  for(const u of users.values()){
    const email=normEmail(u.email)
    fail(/^\S+@\S+\.\S+$/.test(email)&&!emails.has(email),'Invalid or duplicate legacy email')
    emails.add(email);accounts.push({uid:u.id,email,displayName:String(u.name||email.split('@')[0]).slice(0,80)})
  }
  for(const g of groups.values()){
    fail(users.has(g.owner_id)&&members.get(g.id+'/'+g.owner_id)?.role==='owner','Missing legacy owner')
    add('groups/'+g.id,{id:g.id,name:g.name,owner_id:g.owner_id,created_at:g.created_at??0})
  }
  for(const m of members.values()){
    fail(groups.has(m.group_id)&&users.has(m.user_id)&&['owner','organizer','viewer'].includes(m.role),'Invalid membership')
    const u=users.get(m.user_id)
    // Preserve intentional viewer restrictions; owner may promote to Player later.
    add('groups/'+m.group_id+'/members/'+m.user_id,{user_id:m.user_id,display_name:String(u.name||u.email.split('@')[0]).slice(0,80),email:normEmail(u.email),role:m.role,player_id:null,joined_at:m.joined_at??0})
    add('users/'+m.user_id+'/groups/'+m.group_id,{group_id:m.group_id})
  }
  for(const p of input.photos){
    fail(groups.has(p.group_id)&&typeof p.key==='string'&&p.key.startsWith(p.group_id+'/'),'Invalid photo ownership')
    const old=p.key.slice(p.group_id.length+1),key=segment(old.replace(/\.jpg$/i,''))
    fail(typeof p.data==='string'&&p.data.length<=400000&&/^[A-Za-z0-9+/]+={0,2}$/.test(p.data),'Invalid or oversized legacy photo')
    fail(!photoIds.has(p.key),'Duplicate photo key');photoIds.set(p.key,{key,group:p.group_id})
    add('groups/'+p.group_id+'/photos/'+key,{data:p.data})
  }
  for(const p of players.values()){
    fail(groups.has(p.group_id),'Unknown player group')
    const photo=p.photo_key?photoIds.get(p.photo_key):null
    fail(!p.photo_key||(photo&&photo.group===p.group_id),'Missing or cross-group photo')
    add('groups/'+p.group_id+'/players/'+p.id,{id:p.id,group_id:p.group_id,full_name:p.full_name,nickname:p.nickname??null,phone:p.phone??null,notes:p.notes??null,photo_key:photo?.key??null,email:null,linked_uid:null,is_active:!!p.is_active,is_guest:!!p.is_guest,created_at:p.created_at??0,updated_at:p.updated_at??0})
  }
  const matchRows=new Map()
  const seen=new Set()
  for(const p of input.match_players){
    const m=matches.get(p.match_id),pr=players.get(p.player_id),key=p.match_id+'/'+p.player_id
    fail(m&&pr&&m.group_id===pr.group_id&&!seen.has(key)&&['A','B',null].includes(p.team),'Invalid legacy match roster')
    seen.add(key)
    const a=matchRows.get(p.match_id)||[];a.push({player_id:p.player_id,team:p.team,is_substitute:!!p.is_substitute,is_captain:!!p.is_captain});matchRows.set(p.match_id,a)
  }
  for(const m of matches.values()){
    fail(groups.has(m.group_id),'Unknown match group')
    fail(!m.created_by||users.has(m.created_by),'Unknown match creator')
    add('matches/'+m.id,{id:m.id,group_id:m.group_id,match_date:m.match_date,created_by:m.created_by??null,fdg:m.fdg??null,mode:m.mode??null,hist_window:m.hist_window??null,score:m.score??null,toss_winner:m.toss_winner??null,toss_result:m.toss_result??null,toss_decision:m.toss_decision??null,updated_at:m.updated_at??0,status:'legacy',match_players:matchRows.get(m.id)||[]})
  }
  for(const t of input.tosses){
    fail(groups.has(t.group_id)&&(!t.match_id||matches.get(t.match_id)?.group_id===t.group_id),'Invalid toss group')
    add('groups/'+t.group_id+'/tosses/'+segment(t.id),{id:t.id,group_id:t.group_id,match_id:t.match_id??null,result:t.result??null,winner:t.winner??null,decision:t.decision??null,created_by:t.created_by??null,created_at:t.created_at??0})
  }
  return {accounts,documents,counts:Object.fromEntries(names.map(k=>[k,input[k].length]))}
}
