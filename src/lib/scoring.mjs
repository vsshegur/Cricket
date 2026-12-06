function assert(ok,message){if(!ok)throw Error(message)}

function number(n,min,max,label){assert(Number.isInteger(n)&&n>=min&&n<=max,`Invalid ${label}`);return n}

function oversText(n,b=6){return `${Math.floor(n/b)}.${n%b}`}

function configure(raw){
  assert(raw&&typeof raw==='object','Match rules required')
  const overs=number(raw.overs,1,30,'overs'), balls=number(raw.balls??6,4,8,'balls per over')
  const maxBowler=number(raw.maxBowler??overs,1,overs,'bowler limit')
  const noBall=number(raw.noBall??1,1,3,'no-ball penalty')
  return {overs,balls,maxBowler,noBall,noBallCounts:!!raw.noBallCounts,freeHit:!!raw.freeHit,lastMan:!!raw.lastMan}
}

function newScore({id,groupId,teams,first,rules,actor,device,common=null}){
  assert(['A','B'].includes(first),'Select batting team')
  assert(typeof actor==='string'&&typeof device==='string'&&device.length>=16,'Missing scorer/device')
  const seen=new Set()
  const roster={}
  for(const k of ['A','B']){
    assert(Array.isArray(teams[k])&&teams[k].length>=2&&teams[k].length<=30,'Each team requires 2–30 players')
    roster[k]=teams[k].map(p=>{
      assert(typeof p.id==='string'&&p.id.length>0&&!seen.has(p.id),'Duplicate or invalid player')
      seen.add(p.id)
      return {id:p.id,name:String(p.name||p.id).slice(0,80)}
    })
  }
  if(common){assert(typeof common.id==='string'&&common.id.length>0&&!seen.has(common.id),'Invalid common player');assert(roster.A.length===roster.B.length&&roster.A.length<30,'Common player requires balanced exclusive teams');const p={id:common.id,name:String(common.name||common.id).slice(0,80)};roster.A.push(p);roster.B.push(p)}
  return {id,groupId,teams:roster,commonId:common?.id??null,first,rules:configure(rules),umpire:actor,device,epoch:1,revision:0,innings:[{team:first,events:[],locked:false}],status:'live',audit:[],award:null}
}

function inningsView(state,index){
  const inn=state.innings[index], r=state.rules
  assert(inn,'Innings not found')
  const team=inn.team, other=team==='A'?'B':'A', bats=state.teams[team], bowls=state.teams[other].filter(p=>p.id!==state.commonId)
  const bat=Object.fromEntries(bats.map(p=>[p.id,{...p,runs:0,balls:0,fours:0,sixes:0,out:false,dismissal:null,appeared:false}]))
  const bowl=Object.fromEntries(bowls.map(p=>[p.id,{...p,runs:0,balls:0,wickets:0,wides:0,noBalls:0,maidens:0}]))
  const extras={wide:0,noBall:0,bye:0,legBye:0}, fow=[], history=[], overRuns=[]
  let runs=0,wickets=0,legal=0,striker=null,non=null,bowler=null,free=false,opened=false,previousBowler=null,overCharge=0,overStart=0
  const target=index===1?inningsView(state,0).runs+1:null
  const limit=()=>r.lastMan?bats.length:bats.length-1
  const reason=()=>target!==null&&runs>=target?'target':legal>=r.overs*r.balls?'overs':wickets>=limit()?'all-out':null
  const swap=()=>{if(striker&&non)[striker,non]=[non,striker]}
  const active=(p)=>!!bat[p]&&!bat[p].out
  const chooseBowler=(p)=>{
    assert(!!bowl[p],'Choose a player from the bowling team')
    assert(bowl[p].balls<r.maxBowler*r.balls,'Bowler has reached the over limit')
    assert(p!==previousBowler,'A bowler cannot bowl consecutive overs')
    bowler=p
  }
  for(const e of inn.events){
    assert(!reason(),'Innings is already over')
    if(e.kind==='open'){
      assert(!opened&&active(e.striker)&&active(e.non)&&e.striker!==e.non,'Choose two different opening batters')
      striker=e.striker;non=e.non;bat[striker].appeared=bat[non].appeared=true;chooseBowler(e.bowler);opened=true;continue
    }
    assert(opened,'Select opening batters and bowler first')
    if(e.kind==='next'){
      assert(active(e.player)&&!bat[e.player].appeared&&(!striker||!non),'Choose an unused batter for the vacant position')
      if(!striker)striker=e.player;else non=e.player
      bat[e.player].appeared=true;continue
    }
    if(e.kind==='bowler'){
      assert(!bowler&&legal%r.balls===0,'Select bowler only at the start of an over')
      chooseBowler(e.player);continue
    }
    if(e.kind==='swap'){
      assert(striker&&non,'Two batters are required to swap');swap();continue
    }
    assert(e.kind==='ball','Unknown scoring event')
    assert(striker&&bowler,'Choose batter and bowler before scoring')
    assert(non||(r.lastMan&&wickets===bats.length-1),'Choose the next batter first')
    assert(e.striker===striker&&e.non===non&&e.bowler===bowler,'Correction changes later player assignments; undo later deliveries first')
    const type=e.extra??'none'
    assert(['none','wide','noBall','bye','legBye','noBallBye','noBallLegBye'].includes(type),'Invalid extra')
    const br=number(e.runs??0,0,12,'runs off bat'), ex=number(e.extraRuns??0,0,12,'additional extras')
    const nb=type.startsWith('noBall'), wd=type==='wide', bye=type==='bye'||type==='noBallBye', lb=type==='legBye'||type==='noBallLegBye'
    assert(!(br&&(wd||bye||lb)),'Bat runs cannot be combined with wides/byes')
    assert(!ex||wd||bye||lb,'Additional extras require a wide or bye')
    assert(!e.boundary||((br===4||br===6)&&!wd&&!bye&&!lb),'Invalid batting boundary')
    const penalty=wd?1:nb?r.noBall:0
    const total=br+ex+penalty, charged=br+penalty+(wd?ex:0)
    const completed=number(e.completed??(e.boundary?0:br+ex),0,br+ex,'completed runs')
    if(e.boundary)assert(completed===0,'A recorded boundary does not rotate strike')
    const counts=!wd&&(!nb||r.noBallCounts), startStriker=striker,startNon=non,bb=bowl[bowler]
    assert(bb.balls<r.maxBowler*r.balls,'Bowler has reached the over limit')
    if(e.wicket){
      const w=e.wicket, kinds=['bowled','caught','lbw','runOut','stumped','hitWicket','obstructing','hitTwice','retiredOut']
      assert(kinds.includes(w.type),'Unknown dismissal')
      assert(typeof w.player==='string'&&!!bat[w.player]&&(w.player===startStriker||w.player===startNon),'Dismissed batter must be at the crease')
      if(w.type!=='runOut'&&w.type!=='obstructing'&&w.type!=='retiredOut')assert(w.player===startStriker,'This dismissal applies to the striker')
      if(nb||free)assert(['runOut','obstructing','hitTwice','retiredOut'].includes(w.type),'Dismissal is not allowed on a no-ball/free hit')
      if(wd)assert(['runOut','stumped','hitWicket','obstructing','retiredOut'].includes(w.type),'Dismissal is not allowed on a wide')
      if(!['runOut','obstructing','retiredOut'].includes(w.type))assert(br===0&&ex===0,'This dismissal cannot include completed scoring runs')
      if(w.fielder)assert(!!bowl[w.fielder],'Fielder must belong to the bowling team')
    }
    bat[striker].runs+=br
    if(!wd)bat[striker].balls++
    if(e.boundary&&br===4)bat[striker].fours++
    if(e.boundary&&br===6)bat[striker].sixes++
    runs+=total;bb.runs+=charged;overCharge+=charged
    if(wd){extras.wide+=penalty+ex;bb.wides+=penalty+ex}
    if(nb){extras.noBall+=penalty;bb.noBalls+=penalty}
    if(bye)extras.bye+=ex
    if(lb)extras.legBye+=ex
    if(completed%2)swap()
    if(e.wicket){
      const w=e.wicket;wickets++;bat[w.player].out=true;bat[w.player].dismissal={type:w.type,bowler:bowler,fielder:w.fielder??null}
      if(['bowled','caught','lbw','stumped','hitWicket'].includes(w.type))bb.wickets++
      if(striker===w.player)striker=null
      if(non===w.player)non=null
      fow.push({wickets,runs,player:w.player,balls:legal+(counts?1:0)})
      if(r.lastMan&&wickets===bats.length-1&&!striker){striker=non;non=null}
    }
    if(counts){legal++;bb.balls++}
    if(r.freeHit&&nb)free=true
    else if(!wd&&!nb)free=false
    history.push({id:e.id,over:oversText(legal,r.balls),overIndex:Math.floor((legal-(counts?1:0))/r.balls),runs:total,batRuns:br,extra:type,wicket:e.wicket??null,striker:startStriker,bowler,counts,freeHit:free})
    if(counts&&legal%r.balls===0){
      if(overCharge===0)bb.maidens++
      overRuns.push(runs-overStart);overStart=runs;overCharge=0
      previousBowler=bowler;bowler=null
      if(!(r.lastMan&&wickets===bats.length-1))[striker,non]=[non,striker]
    }
  }
  if(r.lastMan&&wickets===bats.length-1&&!striker&&non){striker=non;non=null}
  const totalBat=Object.values(bat).reduce((a,b)=>a+b.runs,0), totalExtra=Object.values(extras).reduce((a,b)=>a+b,0), totalBowling=Object.values(bowl).reduce((a,b)=>a+b.runs,0)
  assert(totalBat+totalExtra===runs&&totalBowling+extras.bye+extras.legBye===runs,'Score totals do not reconcile')
  assert(Object.values(bowl).reduce((a,b)=>a+b.balls,0)===legal,'Ball totals do not reconcile')
  return {team,other,runs,wickets,legal,overs:oversText(legal,r.balls),striker,non,bowler,freeHit:free,opened,previousBowler,bat:Object.values(bat),bowl:Object.values(bowl),extras,fow,history,overRuns,target,reason:reason(),locked:inn.locked,remainingBalls:Math.max(0,r.overs*r.balls-legal),needed:target===null?null:Math.max(0,target-runs)}
}

function resultOf(s){
  if(s.innings.length!==2||!s.innings.every(i=>i.locked))return null
  const a=inningsView(s,0),b=inningsView(s,1)
  if(b.runs>a.runs)return {winner:b.team,margin:(s.rules.lastMan?s.teams[b.team].length:s.teams[b.team].length-1)-b.wickets,by:'wickets'}
  if(a.runs>b.runs)return {winner:a.team,margin:a.runs-b.runs,by:'runs'}
  return {winner:null,margin:0,by:'tie'}
}

function applyCommand(original,c,actor,now=Date.now()){
  assert(c&&typeof c.id==='string'&&/^[A-Za-z0-9_-]{16,80}$/.test(c.id),'Invalid operation ID')
  const old=original.audit.find(a=>a.id===c.id)
  if(old){assert(old.actor===actor&&old.fingerprint===JSON.stringify(c),'Operation ID already used');return original}
  assert(original.status==='live','Match has been finalized')
  assert(original.umpire===actor,'You are not the active umpire')
  assert(c.revision===original.revision&&c.epoch===original.epoch,'Score changed; refresh and reconcile pending deliveries')
  assert(typeof c.device==='string'&&c.device.length>=16&&c.device.length<=100,'Invalid scoring device')
  if(c.kind==='claim')assert(!original.device||original.device===c.device,'Another device holds scoring access')
  else assert(original.device===c.device,'This device does not have scoring access')
  assert(original.audit.length<1400,'Scoring event limit reached; contact administrator before continuing')
  const s=JSON.parse(JSON.stringify(original)), inn=s.innings[s.innings.length-1], v=inningsView(s,s.innings.length-1)
  if(c.kind==='claim'){s.device=c.device}
  else if(c.kind==='transfer'){
    assert(typeof c.to==='string'&&c.to&&c.to!==actor,'Choose another registered player')
    s.umpire=c.to;s.device=null;s.epoch++
  }else if(c.kind==='lock'){
    assert(!inn.locked&&v.reason,'Innings must reach its limit, target or all-out before locking')
    inn.locked=true;inn.lockedAt=now;inn.lockedBy=actor
    if(s.innings.length===1)s.innings.push({team:v.other,events:[],locked:false})
    else{s.status='complete';s.result=resultOf(s);s.umpire=null;s.device=null;s.epoch++}
  }else if(c.kind==='undo'){
    assert(!inn.locked&&inn.events.length,'No event to undo in this innings')
    inn.events.pop();inningsView(s,s.innings.length-1)
  }else if(c.kind==='correct'){
    assert(!inn.locked&&typeof c.reason==='string'&&c.reason.trim().length>=3,'A reason is required')
    const ix=inn.events.findIndex(e=>e.id===c.eventId&&e.kind==='ball')
    assert(ix>=0&&c.event?.kind==='ball','Choose a delivery from this innings')
    const oldEvent=inn.events[ix]
    inn.events[ix]={...oldEvent,...c.event,kind:'ball',id:oldEvent.id,striker:oldEvent.striker,non:oldEvent.non,bowler:oldEvent.bowler}
    inningsView(s,s.innings.length-1)
  }else if(c.kind==='event'){
    assert(!inn.locked&&inn.events.length<650,'Innings event limit reached')
    const e=c.event||{}
    let item
    if(e.kind==='open')item={kind:'open',striker:e.striker,non:e.non,bowler:e.bowler}
    else if(e.kind==='next'||e.kind==='bowler')item={kind:e.kind,player:e.player}
    else if(e.kind==='swap')item={kind:'swap'}
    else if(e.kind==='ball')item={kind:'ball',striker:v.striker,non:v.non,bowler:v.bowler,runs:e.runs??0,extra:e.extra??'none',extraRuns:e.extraRuns??0,boundary:!!e.boundary,completed:e.completed??(e.boundary?0:(e.runs??0)+(e.extraRuns??0)),wicket:e.wicket?{type:e.wicket.type,player:e.wicket.player,fielder:e.wicket.fielder??null}:null}
    else throw Error('Unknown event')
    inn.events.push({...item,id:c.id});inningsView(s,s.innings.length-1)
  }else throw Error('Unknown command')
  s.revision++;s.audit.push({id:c.id,actor,kind:c.kind,time:now,revision:s.revision,fingerprint:JSON.stringify(c)})
  assert(JSON.stringify(s).length<700000,'Match storage limit reached; scoring paused safely')
  return s
}

function candidates(s){
  const rows={}
  for(let i=0;i<s.innings.length;i++){
    const v=inningsView(s,i)
    for(const p of v.bat){const a=rows[p.id]??={id:p.id,name:p.name,runs:0,wickets:0,fielding:0};a.runs+=p.runs;if(p.dismissal?.fielder&&['caught','runOut','stumped'].includes(p.dismissal.type)){const f=p.dismissal.fielder;const b=rows[f]??={id:f,name:v.bowl.find(x=>x.id===f)?.name||f,runs:0,wickets:0,fielding:0};b.fielding++}}
    for(const p of v.bowl){const a=rows[p.id]??={id:p.id,name:p.name,runs:0,wickets:0,fielding:0};a.wickets+=p.wickets}
  }
  return Object.values(rows).map(p=>({...p,points:p.runs+20*p.wickets+8*p.fielding})).sort((a,b)=>b.points-a.points)
}
export {oversText,configure,newScore,inningsView,resultOf,applyCommand,candidates}
