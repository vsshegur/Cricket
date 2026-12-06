import { firestore, identity, HttpError, check, id, random, sha, segment } from '../lib/firestore'
import { newScore, applyCommand, inningsView, candidates } from '../../src/lib/scoring.mjs'

const json=(d:any,status=200)=>new Response(JSON.stringify(d),{status,headers:{'content-type':'application/json','cache-control':'no-store','x-content-type-options':'nosniff'}})
const text=(x:any,max=80)=>typeof x==='string'?x.trim().slice(0,max):''
const email=(x:any)=>text(x,254).toLowerCase()
const validEmail=(x:string)=>/^\S+@\S+\.\S+$/.test(x)
const admin=(r:string)=>r==='owner'||r==='organizer'
const player=(r:string)=>admin(r)||r==='player'
const role=(x:any)=>['player','organizer','viewer'].includes(x)?x:null
const memberPath=(g:string,u:string)=>'groups/'+g+'/members/'+u
const linkPath=(u:string,g:string)=>'users/'+u+'/groups/'+g
const playerPath=(g:string,p:string)=>'groups/'+g+'/players/'+p
const scorePath=(g:string,m:string)=>'groups/'+g+'/scores/'+m
const livePath=(g:string,m:string)=>'groups/'+g+'/live/'+m
const publicScore=(s:any)=>({...s,device:null,audit:s.audit.map(({fingerprint,...a}:any)=>a)})
function projection(s:any){
  const v=s.innings.map((_:any,i:number)=>inningsView(s,i))
  return {status:s.status,revision:s.revision,umpire:s.umpire,updated_at:Date.now(),snapshot:JSON.stringify(publicScore(s)),summary:v.map((x:any)=>({team:x.team,runs:x.runs,wickets:x.wickets,overs:x.overs,locked:x.locked})),result:s.result||null}
}
function statsFor(s:any){
  const out:Record<string,any>={}
  const row=(p:any)=>out[p.id]??={id:p.id,name:p.name,runs:0,balls:0,fours:0,sixes:0,innings:0,outs:0,highest:0,wickets:0,bowlRuns:0,bowlBalls:0,maidens:0,catches:0,runOuts:0,stumpings:0}
  for(let i=0;i<s.innings.length;i++){
    const v=inningsView(s,i)
    for(const p of v.bat){const z=row(p);z.runs+=p.runs;z.balls+=p.balls;z.fours+=p.fours;z.sixes+=p.sixes;z.innings+=p.appeared?1:0;z.outs+=p.out?1:0;z.highest=Math.max(z.highest,p.runs)
      if(p.dismissal?.fielder){const f=v.bowl.find((b:any)=>b.id===p.dismissal.fielder);if(f){const r=row(f);if(p.dismissal.type==='caught')r.catches++;if(p.dismissal.type==='runOut')r.runOuts++;if(p.dismissal.type==='stumped')r.stumpings++}}
    }
    for(const p of v.bowl){const z=row(p);z.wickets+=p.wickets;z.bowlRuns+=p.runs;z.bowlBalls+=p.balls;z.maidens+=p.maidens}
  }
  return Object.values(out)
}
export const onRequest=async({request,env}:any)=>{
  try{return await route(request,env)}catch(e:any){if(e instanceof HttpError)return json({error:e.message},e.status);console.error('API failure',e?.name);return json({error:'Server error. Your score was not confirmed; retry safely.'},500)}
}
async function route(req:Request,env:any){
  const url=new URL(req.url),p=url.pathname.replace(/^\/api\/?/,'').split('/').filter(Boolean),m=req.method
  check(['GET','POST','PATCH','PUT','DELETE'].includes(m),405,'Unsupported method')
  for(const s of p)segment(s)
  if(m!=='GET')check(req.headers.get('x-requested-with')==='fetch'&&(!req.headers.get('origin')||req.headers.get('origin')===url.origin),403,'Bad request')
  const me=await identity(req,env)
  if(p[0]==='me'&&m==='GET')return json({user:me})
  const db=await firestore(env)
  const body=async()=>{const s=await req.text();check(s.length<=60000,413,'Request too large');try{return JSON.parse(s||'{}')}catch{throw new HttpError(400,'Invalid request')}}
  const need=async(g:string,lvl:'member'|'player'|'admin'|'owner'='member',tx?:string)=>{
    const d=await db.get(memberPath(g,me.id),tx),r=d?.data.role
    check(r&&(lvl==='member'||lvl==='player'&&player(r)||lvl==='admin'&&admin(r)||lvl==='owner'&&r==='owner'),403,'You do not have permission to do that.')
    return d!.data
  }
  const matchDoc=async(mid:string,tx?:string)=>{const d=await db.get('matches/'+mid,tx);check(d,404,'Match not found');return d!}
  const safeMatch=(d:any)=>{const {fdg,score,mode,hist_window,career,...rest}=d;return rest}
  const readScore=(d:any)=>JSON.parse(d.data.state)
  const scoreResponse=(s:any)=>({state:s.umpire===me.id?s:publicScore(s)})
  const normPlayer=(b:any,old:any={})=>{
    const x={...old};for(const k of ['full_name','nickname','phone','notes'])if(k in b)x[k]=text(b[k],k==='notes'?500:80)||null
    check(x.full_name,400,'Enter a player name')
    if('email'in b){const em=email(b.email);check(!em||validEmail(em),400,'Invalid email');check(!old.linked_uid||em===old.email,409,'Unlink the account before changing its email');x.email=em||null}
    if('is_active'in b)x.is_active=!!b.is_active
    if('is_guest'in b)x.is_guest=!!b.is_guest
    if('photo_key'in b&&b.photo_key)x.photo_key=segment(b.photo_key)
    return x
  }
  if(p[0]==='groups'&&p.length===1){
    if(m==='GET'){
      const links=await db.list('users/'+me.id+'/groups')
      const groups=await Promise.all(links.map(async x=>{const g=await db.get('groups/'+x.id),a=await db.get(memberPath(x.id,me.id));return g&&a?{id:x.id,name:g.data.name,role:a.data.role,player_id:a.data.player_id||null}:null}))
      return json({groups:groups.filter(Boolean)})
    }
    if(m==='POST'){
      const n=text((await body()).name,60);check(n,400,'Enter a group name.')
      const g=id(),now=Date.now()
      await db.commit([db.put('groups/'+g,{id:g,name:n,owner_id:me.id,created_at:now},{exists:false}),db.put(memberPath(g,me.id),{user_id:me.id,display_name:me.name,email:me.email,role:'owner',joined_at:now},{exists:false}),db.put(linkPath(me.id,g),{group_id:g},{exists:false})])
      return json({id:g})
    }
  }
  if(p[0]==='join'&&m==='POST'){
    const b=await body(),token=text(b.token,100);check(/^[a-f0-9]{48}$/.test(token),400,'Invalid invitation')
    const hash=await sha(token)
    const result=await db.atomic(async tx=>{
      const inv=await db.get('invites/'+hash,tx),a=inv?.data
      check(a&&!a.used_at&&!a.revoked_at&&a.expires_at>Date.now(),400,'Invitation is expired, used or revoked')
      check(a.email===me.email,403,'Sign in using the verified email address this invitation was sent to.')
      const g=segment(a.group_id),existing=await db.get(memberPath(g,me.id),tx)
      const linked=a.player_id?await db.get(playerPath(g,a.player_id),tx):null
      if(a.player_id)check(linked&&linked.data.email===me.email&&(!linked.data.linked_uid||linked.data.linked_uid===me.id),409,'Player profile is no longer available for linking')
      check(!existing?.data.player_id||!a.player_id||existing.data.player_id===a.player_id,409,'Your account is already linked to another player')
      const now=Date.now(), membership={...existing?.data,user_id:me.id,display_name:me.name,email:me.email,role:existing?.data.role==='owner'?'owner':a.role,player_id:a.player_id||existing?.data.player_id||null,joined_at:existing?.data.joined_at||now}
      const writes=[db.put('invites/'+hash,{...a,used_at:now}),db.put(memberPath(g,me.id),membership),db.put(linkPath(me.id,g),{group_id:g})]
      if(linked)writes.push(db.put(playerPath(g,a.player_id),{...linked.data,linked_uid:me.id}))
      return {writes,value:{group_id:g}}
    })
    return json(result)
  }
  if(p[0]==='groups'&&p[1]){
    const g=p[1],sub=p[2]
    if(sub==='summary'&&m==='GET'){
      await need(g);const ps=await db.list('groups/'+g+'/players'),ms=await db.query('matches','group_id',g)
      return json({players:ps.filter(x=>x.data.is_active).length,matches:ms.length})
    }
    if(sub==='members'){
      if(m==='GET'){const a=await need(g);const rows=await db.list('groups/'+g+'/members');return json({members:rows.map(x=>{const {email,...rest}=x.data;return admin(a.role)?x.data:rest})})}
      const u=segment(p[3]);await db.atomic(async tx=>{
        await need(g,'owner',tx);const a=await db.get(memberPath(g,u),tx);check(a&&a.data.role!=='owner',403,'Cannot modify the owner')
        if(m==='PATCH'){
          throw new HttpError(405,'Use the member role endpoint')
        }
        check(m==='DELETE',405,'Unsupported method')
        // Revocation races with scoring/transfer transactions are serialized through member reads.
        const activeMatches=await db.query('matches','umpire',u,tx)
        check(!activeMatches.some(x=>x.data.group_id===g&&x.data.status==='live'),409,'Transfer this player’s active umpiring assignments before removal.')
        const pr=a!.data.player_id?await db.get(playerPath(g,a!.data.player_id),tx):null
        return {writes:[db.del(memberPath(g,u)),db.del(linkPath(u,g)),...(pr?[db.put(playerPath(g,pr.id),{...pr.data,linked_uid:null})]:[])],value:null}
      });return json({ok:true})
    }
    if(sub==='member-role'&&m==='PATCH'){
      const u=segment(p[3]),r=role((await body()).role);check(r,400,'Invalid role')
      await db.atomic(async tx=>{await need(g,'owner',tx);const a=await db.get(memberPath(g,u),tx);check(a&&a.data.role!=='owner',403,'Cannot modify the owner');if(r==='viewer'){const activeMatches=await db.query('matches','umpire',u,tx);check(!activeMatches.some(x=>x.data.group_id===g&&x.data.status==='live'),409,'Transfer active umpiring assignments before changing this role.')}return {writes:[db.put(memberPath(g,u),{...a!.data,role:r})],value:null}})
      return json({ok:true})
    }
    if(sub==='invites'){
      if(m==='GET'){await need(g,'admin');const a=await db.query('invites','group_id',g);return json({invites:a.map(x=>({id:x.id,...x.data})).sort((a,b)=>b.created_at-a.created_at).slice(0,50)})}
      if(m==='POST'){
        const b=await body(),r=role(b.role),em=email(b.email),pid=b.player_id?segment(b.player_id):null
        check(r&&validEmail(em),400,'Choose a role and enter a valid email')
        const token=random(),hash=await sha(token),now=Date.now()
        await db.atomic(async tx=>{
          await need(g,'owner',tx)
          const pr=pid?await db.get(playerPath(g,pid),tx):null
          if(pid)check(pr&&!pr.data.linked_uid,409,'Player already linked or missing')
          check(!pr?.data.email||pr.data.email===em,409,'Email does not match player profile')
          return {writes:[db.put('invites/'+hash,{group_id:g,role:r,email:em,player_id:pid,created_by:me.id,created_at:now,expires_at:now+7*864e5,used_at:null,revoked_at:null},{exists:false}),...(pr?[db.put(playerPath(g,pid!),{...pr.data,email:em})]:[])],value:null}
        })
        return json({token})
      }
    }
    if(sub==='players'){
      if(m==='GET'){
        const a=await need(g);const ps=await db.list('groups/'+g+'/players')
        return json({players:ps.map(x=>{const {email,phone,notes,linked_uid,...rest}=x.data;return {...rest,id:x.id,photo_url:rest.photo_key?'/photo/'+g+'/'+rest.photo_key:null,...(admin(a.role)?{email,phone,notes,linked_uid}:{}),is_active:!!rest.is_active,is_guest:!!rest.is_guest}}).sort((a,b)=>a.full_name.localeCompare(b.full_name))})
      }
      if(m==='POST'){
        const b=await body(),a=await need(g,'player');check(admin(a.role)||b.is_guest,403,'Only an administrator can add permanent player profiles')
        const pid=id(),now=Date.now(),row=normPlayer(b,{id:pid,group_id:g,is_active:true,is_guest:false,created_at:now,updated_at:now})
        if(!admin(a.role)){delete row.email;delete row.phone;delete row.notes;delete row.photo_key;row.is_guest=true}
        const all=await db.list('groups/'+g+'/players')
        check(row.is_guest||!all.some(x=>!x.data.is_guest&&x.data.full_name.toLowerCase()===row.full_name.toLowerCase()),409,'That player already exists.')
        if(row.photo_key)check(await db.get('groups/'+g+'/photos/'+row.photo_key),400,'Invalid photo')
        await db.commit([db.put(playerPath(g,pid),row,{exists:false})]);return json({id:pid})
      }
      if(m==='PATCH'&&p[3]){
        const pid=segment(p[3]),b=await body()
        await db.atomic(async tx=>{await need(g,'admin',tx);const pr=await db.get(playerPath(g,pid),tx);check(pr,404,'Player not found');const row=normPlayer(b,pr!.data);if(row.photo_key)check(await db.get('groups/'+g+'/photos/'+row.photo_key,tx),400,'Invalid photo');return {writes:[db.put(playerPath(g,pid),{...row,updated_at:Date.now()})],value:null}})
        return json({ok:true})
      }
    }
    if(sub==='photo'&&m==='POST'){
      await need(g,'admin');const buf=new Uint8Array(await req.arrayBuffer());check(buf.length>2&&buf.length<=300000&&buf[0]===255&&buf[1]===216,400,'Photo must be a JPEG under 300 KB.')
      const key=id();let raw='';for(let i=0;i<buf.length;i+=8192)raw+=String.fromCharCode(...buf.subarray(i,i+8192))
      await db.commit([db.put('groups/'+g+'/photos/'+key,{data:btoa(raw)},{exists:false})]);return json({key})
    }
    if(sub==='matches'){
      if(m==='GET'){
        const a=await need(g),rows=(await db.query('matches','group_id',g)).map(x=>x.data).sort((a,b)=>b.match_date-a.match_date)
        const from=url.searchParams.get('from'),to=url.searchParams.get('to'),pl=url.searchParams.get('player'),limit=Math.max(1,Math.min(1000,Number(url.searchParams.get('limit'))||10)),offset=Math.max(0,Number(url.searchParams.get('offset'))||0)
        return json({matches:rows.filter(x=>(!pl||x.match_players.some((r:any)=>r.player_id===pl))&&(!from||x.match_date>=Number(from))&&(!to||x.match_date<Number(to))).slice(offset,offset+limit).map(x=>admin(a.role)?x:safeMatch(x))})
      }
      if(m==='POST'){
        const b=await body(),mid=segment(b.id||id()),mt=b.match||{},rows=b.players
        check(Array.isArray(rows)&&rows.length>=4&&rows.length<=61,400,'Invalid team selection')
        const result=await db.atomic(async tx=>{
          await need(g,'player',tx);const old=await db.get('matches/'+mid,tx)
          if(old){check(old.data.created_by===me.id&&old.data.group_id===g,409,'Match ID already used');return {writes:[],value:{id:mid}}}
          const seen=new Set(),mp=[]
          for(const x of rows){const pid=segment(x.player_id);check(!seen.has(pid)&&['A','B','C',null].includes(x.team),400,'Invalid player selection');seen.add(pid);const pr=await db.get(playerPath(g,pid),tx);check(pr&&pr.data.is_active,400,'Selected player unavailable');mp.push({player_id:pid,team:x.team,is_substitute:x.team===null,is_captain:!!x.is_captain&&['A','B'].includes(x.team)})}
          check(['A','B'].every(t=>mp.filter(x=>x.team===t).length>=2),400,'Each team requires at least two players');check(mp.filter(x=>x.team==='C').length<=1&&(!mp.some(x=>x.team==='C')||(mp.filter(x=>x.team==='A').length===mp.filter(x=>x.team==='B').length&&!mp.some(x=>x.team===null))),400,'Common player requires equal exclusive teams and no substitute')
          const now=Date.now(),row={id:mid,group_id:g,created_by:me.id,match_date:now,updated_at:now,status:b.purpose==='teams'?'teams_only':'ready',purpose:b.purpose==='teams'?'teams':'scorecard',match_players:mp,fdg:Number.isInteger(mt.fdg)?mt.fdg:null,mode:['random','balanced','rotation'].includes(mt.mode)?mt.mode:null,hist_window:Number.isInteger(mt.window)?mt.window:null,score:Number.isFinite(mt.score)?mt.score:null,toss_winner:['A','B'].includes(mt.toss_winner)?mt.toss_winner:null,toss_result:['heads','tails'].includes(mt.toss_result)?mt.toss_result:null,toss_decision:['bat','bowl'].includes(mt.toss_decision)?mt.toss_decision:null}
          return {writes:[db.put('matches/'+mid,row,{exists:false})],value:{id:mid}}
        });return json(result)
      }
    }
    if(sub==='career'&&m==='GET'){
      await need(g);const all=(await db.query('matches','group_id',g)).map(x=>x.data).filter(x=>x.status==='complete'),stats:Record<string,any>={}
      for(const match of all)for(const p of match.career||[]){const z=stats[p.id]??={id:p.id,name:p.name,matches:0,runs:0,balls:0,fours:0,sixes:0,innings:0,outs:0,highest:0,wickets:0,bowlRuns:0,bowlBalls:0,maidens:0,catches:0,runOuts:0,stumpings:0,awards:0};z.matches++;for(const k of ['runs','balls','fours','sixes','innings','outs','wickets','bowlRuns','bowlBalls','maidens','catches','runOuts','stumpings'])z[k]+=p[k]||0;z.highest=Math.max(z.highest,p.highest||0);if(match.award===p.id)z.awards++}
      return json({players:Object.values(stats)})
    }
    if(sub==='tosses'&&m==='POST'){await need(g,'player');const b=await body(),key=id();await db.commit([db.put('groups/'+g+'/tosses/'+key,{result:b.result,winner:b.winner,decision:b.decision,created_by:me.id,created_at:Date.now()},{exists:false})]);return json({ok:true})}
  }
  if(p[0]==='photo'&&p.length===3&&m==='GET'){
    await need(p[1]);const r=await db.get('groups/'+p[1]+'/photos/'+p[2]);check(r,404,'Photo not found');return new Response(Uint8Array.from(atob(r!.data.data),x=>x.charCodeAt(0)),{headers:{'content-type':'image/jpeg','cache-control':'private, no-store','x-content-type-options':'nosniff'}})
  }
  if(p[0]==='invites'&&p[1]&&m==='DELETE'){
    await db.atomic(async tx=>{const a=await db.get('invites/'+p[1],tx);check(a,404,'Invitation not found');await need(a!.data.group_id,'owner',tx);check(!a!.data.used_at,409,'Invitation already used');return {writes:[db.put('invites/'+p[1],{...a!.data,revoked_at:Date.now()})],value:null}});return json({ok:true})
  }
  if(p[0]==='matches'&&p[1]){
    const mid=p[1],sub=p[2]
    if(m==='GET'&&!sub){const a=await matchDoc(mid),member=await need(a.data.group_id);return json({match:admin(member.role)?a.data:safeMatch(a.data)})}
    if(sub==='score'&&m==='GET'){
      const a=await matchDoc(mid),g=a.data.group_id;await need(g);const d=await db.get(scorePath(g,mid));return json({state:d?scoreResponse(readScore(d)).state:null,match:safeMatch(a.data)})
    }
    if(sub==='start'&&m==='POST'){
      const b=await body();const s=await db.atomic(async tx=>{
        const a=await matchDoc(mid,tx),g=a.data.group_id;await need(g,'player',tx);check(a.data.created_by===me.id,403,'Only the match creator can start scoring')
        const old=await db.get(scorePath(g,mid),tx);if(old)return {writes:[],value:readScore(old)}
        check(a.data.status==='ready',409,'This match cannot be started')
        const teams:any={A:[],B:[]};let common:any=null
        for(const x of a.data.match_players){if(!['A','B','C'].includes(x.team))continue;const pr=await db.get(playerPath(g,x.player_id),tx);check(pr,400,'Player no longer exists');const p={id:x.player_id,name:pr!.data.full_name};if(x.team==='C')common=p;else teams[x.team].push(p)}
        let s:any;try{s=newScore({id:mid,groupId:g,teams,common,first:b.first,rules:b.rules,actor:me.id,device:segment(b.device)})}catch(e:any){throw new HttpError(400,e.message)}
        check(Object.values(teams).every((x:any)=>x.length*s.rules.maxBowler>=s.rules.overs),400,'Not enough bowlers for this over limit')
        return {writes:[db.put(scorePath(g,mid),{state:JSON.stringify(s)},{exists:false}),db.put(livePath(g,mid),projection(s)),db.put('matches/'+mid,{...a.data,status:'live',updated_at:Date.now(),umpire:me.id,summary:projection(s).summary})],value:s}
      });return json(scoreResponse(s))
    }
    if(sub==='command'&&m==='POST'){
      const b=await body(),c=b.command
      check(c&&JSON.stringify(c).length<=4000,400,'Invalid scoring command')
      const s=await db.atomic(async tx=>{
        const a=await matchDoc(mid,tx),g=a.data.group_id;await need(g,'player',tx)
        const d=await db.get(scorePath(g,mid),tx);check(d,404,'Scoring has not started');const before=readScore(d)
        if(c.kind==='transfer'){const next=await db.get(memberPath(g,segment(c.to)),tx);check(next&&player(next.data.role),403,'Select a registered group player')}
        let after:any;try{after=applyCommand(before,c,me.id)}catch(e:any){throw new HttpError(409,e.message)}
        if(after===before)return {writes:[],value:before}
        const pr=projection(after),row={...a.data,status:after.status,umpire:after.umpire,summary:pr.summary,result:after.result||null,updated_at:Date.now(),...(after.status==='complete'?{career:statsFor(after)}:{})}
        return {writes:[db.put(scorePath(g,mid),{state:JSON.stringify(after)}),db.put(livePath(g,mid),pr),db.put('matches/'+mid,row)],value:after}
      });return json(scoreResponse(s))
    }
    if(sub==='award'&&m==='POST'){
      const b=await body(),pid=segment(b.player_id)
      const s=await db.atomic(async tx=>{const a=await matchDoc(mid,tx),g=a.data.group_id;await need(g,'admin',tx);const d=await db.get(scorePath(g,mid),tx);check(d,404,'Scorecard not found');const s=readScore(d);check(s.status==='complete'&&candidates(s).some((p:any)=>p.id===pid),400,'Choose a player from a completed match');s.award=pid;s.awardBy=me.id;s.awardAt=Date.now();s.revision++;return {writes:[db.put(scorePath(g,mid),{state:JSON.stringify(s)}),db.put(livePath(g,mid),projection(s)),db.put('matches/'+mid,{...a.data,award:pid,updated_at:Date.now()})],value:s}})
      return json(scoreResponse(s))
    }
    if(!sub&&(m==='PUT'||m==='DELETE')){
      const b=m==='PUT'?await body():null
      await db.atomic(async tx=>{
        const a=await matchDoc(mid,tx),g=a.data.group_id;await need(g,m==='DELETE'?'owner':'admin',tx)
        const sc=await db.get(scorePath(g,mid),tx);check(!sc,409,'Scoring has started. Teams and innings are protected.')
        if(m==='DELETE')return {writes:[db.del('matches/'+mid)],value:null}
        check(Array.isArray(b.players)&&b.players.length>=4&&b.players.length<=61,400,'Invalid team selection')
        const seen=new Set(),mp=[]
        for(const x of b.players){const pid=segment(x.player_id);check(!seen.has(pid)&&['A','B','C',null].includes(x.team),400,'Invalid player selection');seen.add(pid);check(await db.get(playerPath(g,pid),tx),400,'Unknown player');mp.push({player_id:pid,team:x.team,is_substitute:x.team===null,is_captain:!!x.is_captain&&['A','B'].includes(x.team)})}
        check(['A','B'].every(t=>mp.filter(x=>x.team===t).length>=2),400,'Each team requires at least two players');check(mp.filter(x=>x.team==='C').length<=1&&(!mp.some(x=>x.team==='C')||(mp.filter(x=>x.team==='A').length===mp.filter(x=>x.team==='B').length&&!mp.some(x=>x.team===null))),400,'Common player requires equal exclusive teams and no substitute')
        const t=b.data||{}
        return {writes:[db.put('matches/'+mid,{...a.data,match_players:mp,toss_winner:['A','B'].includes(t.toss_winner)?t.toss_winner:null,toss_result:['heads','tails'].includes(t.toss_result)?t.toss_result:null,toss_decision:['bat','bowl'].includes(t.toss_decision)?t.toss_decision:null,updated_at:Date.now()})],value:null}
      });return json({ok:true})
    }
  }
  throw new HttpError(404,'Not found')
}
