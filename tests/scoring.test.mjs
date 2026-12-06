import {newScore,inningsView,applyCommand} from '../src/lib/scoring.mjs'
function assert(ok,message){if(!ok)throw Error(message)}
function scoringTests(){
  let checks=0
  const ok=(v,m)=>{assert(v,m);checks++}
  const fail=(fn,m)=>{let rejected=false;try{fn()}catch{rejected=true}ok(rejected,m)}
  const teams={A:['a','b','c'].map(id=>({id,name:id})),B:['x','y','z'].map(id=>({id,name:id}))}
  const device='device_abcdefghijkl',device2='device_abcdefghijk2'
  let s=newScore({id:'match',groupId:'g',teams,first:'A',rules:{overs:1,freeHit:true},actor:'u1',device}), serial=0
  const cmd=(kind,fields={})=>({id:'operation_'+String(++serial).padStart(8,'0'),kind,revision:s.revision,epoch:s.epoch,device:s.device||device2,...fields})
  const act=(kind,fields={},actor=s.umpire)=>{s=applyCommand(s,cmd(kind,fields),actor,123);return s}
  const ev=(event)=>act('event',{event})
  const view=()=>inningsView(s,s.innings.length-1)
  ev({kind:'open',striker:'a',non:'b',bowler:'x'})
  ev({kind:'ball',runs:1});ok(view().striker==='b','odd run rotates')
  ev({kind:'ball',extra:'wide'});ok(view().runs===2&&view().legal===1&&view().striker==='b','wide')
  ev({kind:'ball',extra:'noBall',runs:4,boundary:true});ok(view().runs===7&&view().legal===1&&view().freeHit,'no ball')
  fail(()=>ev({kind:'ball',wicket:{type:'bowled',player:'b'}}),'free hit restriction')
  ev({kind:'ball',extra:'bye',extraRuns:1});ok(view().runs===8&&view().legal===2&&view().striker==='a'&&!view().freeHit,'bye')
  const retry=cmd('event',{event:{kind:'ball',runs:0}});s=applyCommand(s,retry,'u1');ok(applyCommand(s,retry,'u1')===s,'idempotent')
  const stale=cmd('event',{event:{kind:'ball',runs:6,boundary:true}})
  act('transfer',{to:'u2'});ok(s.umpire==='u2'&&!s.device,'transfer')
  fail(()=>applyCommand(s,stale,'u1'),'old umpire rejected')
  act('claim',{device:device2});ok(s.device===device2,'new device')
  ev({kind:'ball',wicket:{type:'bowled',player:'a'}});ok(view().wickets===1&&!view().striker,'wicket')
  ev({kind:'next',player:'c'});ev({kind:'ball',runs:2})
  ev({kind:'ball',runs:0});ok(view().legal===6&&view().reason==='overs'&&view().runs===10,'end of over')
  act('lock');ok(s.innings[0].locked&&s.innings.length===2&&view().target===11,'target lock')
  const first=JSON.stringify(s.innings[0]);ev({kind:'open',striker:'x',non:'y',bowler:'a'})
  ev({kind:'ball',runs:6,boundary:true});ev({kind:'ball',runs:6,boundary:true})
  ok(view().reason==='target','chase ends')
  act('lock');ok(s.status==='complete'&&s.umpire===null&&s.result.winner==='B'&&s.result.margin===2,'final result')
  ok(JSON.stringify(s.innings[0])===first,'locked innings unchanged')
  fail(()=>act('undo',{},'u2'),'completed immutable')
  let seed=7
  const next=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed}
  for(let i=0;i<80;i++){
    const t={A:['a','b','c','d','e'].map(id=>({id,name:id})),B:['x','y','z','w','v'].map(id=>({id,name:id}))}
    s=newScore({id:'m',groupId:'g',teams:t,first:'A',rules:{overs:2,noBallCounts:i%2===0,lastMan:i%3===0,freeHit:true},actor:'u1',device})
    ev({kind:'open',striker:'a',non:'b',bowler:'x'})
    let steps=0
    while(!view().reason&&steps++<100){
      const z=view()
      if(!z.bowler){ev({kind:'bowler',player:z.previousBowler==='x'?'y':'x'});continue}
      const n=next()%9
      if(n===7)ev({kind:'ball',extra:'wide',extraRuns:next()%3})
      else if(n===8)ev({kind:'ball',extra:'noBall',runs:next()%4})
      else ev({kind:'ball',runs:n%7,boundary:n===4||n===6})
      const q=view()
      ok(q.legal<=12&&q.runs===q.bat.reduce((a,b)=>a+b.runs,0)+Object.values(q.extras).reduce((a,b)=>a+b,0),'random totals')
    }
    ok(!!view().reason,'innings finishes')
  }
  return checks
}
console.log('Scoring assertions passed:',scoringTests())

// Common player appears in both batting orders, never in bowling orders; unique statistics identity.
{
 const teams={A:['a','b','c','d'].map(id=>({id,name:id})),B:['w','x','y','z'].map(id=>({id,name:id}))}
 const device='device_abcdefghijkl',common={id:'shared',name:'Common'}
 let s=newScore({id:'common-match',groupId:'g',teams,common,first:'A',rules:{overs:1},actor:'u1',device})
 const check=(x)=>assert(x,'Common player regression')
 check(s.teams.A.length===5&&s.teams.B.length===5&&s.commonId==='shared')
 check(inningsView(s,0).bat.some(p=>p.id==='shared')&&!inningsView(s,0).bowl.some(p=>p.id==='shared'))
 let seq=0; const act=(kind,event)=>s=applyCommand(s,{id:'common_test_'+String(++seq).padStart(8,'0'),kind,event,device,epoch:s.epoch,revision:s.revision},'u1')
 act('event',{kind:'open',striker:'shared',non:'a',bowler:'w'})
 for(let i=0;i<6;i++)act('event',{kind:'ball',runs:0})
 act('lock');check(inningsView(s,1).bat.some(p=>p.id==='shared')&&!inningsView(s,1).bowl.some(p=>p.id==='shared'))
 act('event',{kind:'open',striker:'shared',non:'x',bowler:'a'});act('event',{kind:'ball',runs:1});act('lock');check(s.result.winner==='B'&&s.result.margin===4)
 console.log('Common player: 4 assertions passed')
}
