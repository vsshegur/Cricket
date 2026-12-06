import { useEffect,useRef,useState } from 'react'
import { doc,onSnapshot } from 'firebase/firestore'
import { db,auth } from '../lib/firebase'
import { api,msg } from '../lib/api'
import { applyCommand,inningsView,oversText } from '../lib/scoring.mjs'
import { deviceId,readJournal,writeJournal,clearJournal,replay,exportJournal,Journal } from '../lib/offline'
import Scorecard from './Scorecard'

type Props={mid:string;gid:string;user:any;role?:string;onClose:()=>void}
const terminal=(c:any)=>['transfer','lock','claim'].includes(c.kind)
const playerRole=(r:string)=>['player','owner','organizer'].includes(r)
const uid=()=>crypto.randomUUID()
const nameOf=(s:any,id:string)=>[...s.teams.A,...s.teams.B].find((x:any)=>x.id===id)?.name||'—'
function Select({value,onChange,options,label}:any){return <label className="block text-sm space-y-1"><span>{label}</span><select className="inp" value={value} onChange={e=>onChange(e.target.value)}><option value="">Select…</option>{options.map((p:any)=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}
export default function Scoring({mid,gid,user,role,onClose}:Props){
  const [journal,setJournal]=useState<Journal|null>(null),[remote,setRemote]=useState<any>(null),[match,setMatch]=useState<any>(null),[err,setErr]=useState(''),[online,setOnline]=useState(navigator.onLine),[busy,setBusy]=useState(false),[blocked,setBlocked]=useState(false)
  const [panel,setPanel]=useState(''),[light,setLight]=useState(false),[members,setMembers]=useState<any[]>([]),[selected,setSelected]=useState(''),[striker,setStriker]=useState(''),[non,setNon]=useState(''),[bowler,setBowler]=useState(''),[extra,setExtra]=useState('none'),[runs,setRuns]=useState(0),[extraRuns,setExtraRuns]=useState(0),[completed,setCompleted]=useState(0),[boundary,setBoundary]=useState(false),[dismissal,setDismissal]=useState(''),[out,setOut]=useState(''),[fielder,setFielder]=useState(''),[correction,setCorrection]=useState(''),[reason,setReason]=useState('')
  const [rules,setRules]=useState({overs:10,balls:6,maxBowler:4,noBall:1,noBallCounts:false,freeHit:true,lastMan:false}),[first,setFirst]=useState('A')
  const [device,setDevice]=useState(''),[loading,setLoading]=useState(true),[configured,setConfigured]=useState(false)
  const mounted=useRef(true),inFlight=useRef(false),scoringRef=useRef(false),remoteRev=useRef(-1),stateRef=useRef<any>(null),wake=useRef<any>(null),revision=useRef(0)
  const locks=(navigator as any).locks
  const storageKey='wc-score-v1:'+user.id+':'+mid
  const lockName='weekly-cricket:'+user.id+':'+mid
  const safe=(f:()=>void)=>{if(mounted.current)f()}
  function local(j:Journal|null){if(j)writeJournal(user.id,mid,j);else clearJournal(user.id,mid);safe(()=>setJournal(j))}
  function read(){return readJournal(user.id,mid)}
  async function exclusive(fn:()=>Promise<void>){
    if(!locks)throw Error('This browser does not support safe exclusive scoring. Use a current Chrome, Edge or Safari browser.')
    return locks.request(lockName,{mode:'exclusive'},fn)
  }
  async function refresh(){
    if(inFlight.current)return
    try{
      const r=await api('GET','/matches/'+mid+'/score')
      if(r.match?.group_id!==gid)throw Error('Match does not belong to this group')
      safe(()=>{setMatch(r.match);setRemote((prev:any)=>!r.state||!prev||r.state.revision>=prev.revision?r.state:prev);setLoading(false)})
      if(!r.state)return
      remoteRev.current=Math.max(remoteRev.current,r.state.revision)
      if(locks)await exclusive(async()=>{
        const j=read()
        // A refresh begun before another tab committed must never roll back the local base.
        if(j&&r.state.revision<j.base.revision)return
        if(j?.queue.length){
          if(r.state.umpire!==user.id||r.state.epoch!==j.base.epoch)safe(()=>{setBlocked(true);setErr('Scoring authorization changed. Pending local events retained for review.')})
          return
        }
        if(r.state.umpire===user.id&&r.state.device===deviceId()&&r.state.status==='live'){
          local({base:r.state,queue:[]});safe(()=>setBlocked(false))
        }else{local(null);safe(()=>setBlocked(false))}
      })
    }catch(e:any){safe(()=>{setLoading(false);if(navigator.onLine)setErr(msg(e))})}
  }
  async function flush(){
    if(inFlight.current||!navigator.onLine||!locks)return
    inFlight.current=true
    try{
      await exclusive(async()=>{
        let j=read();if(!j?.queue.length)return
        while(j.queue.length&&navigator.onLine){
          const command=j.queue[0]
          try{
            const r=await api('POST','/matches/'+mid+'/command',{command})
            if(!r.state)throw Error('Missing server acknowledgement')
            const next={base:r.state,queue:j.queue.slice(1)}
            // A lost response is retried with the same operation ID. Only a server acknowledgement removes it.
            if(!next.queue.length&&(r.state.status!=='live'||r.state.umpire!==user.id)){local(null)}
            else local(next)
            j=next;safe(()=>{setRemote(r.state);setBlocked(false);setErr('')});remoteRev.current=Math.max(remoteRev.current,r.state.revision)
          }catch(e:any){
            if(e.status===409||e.status===403||e.status===401)safe(()=>{setBlocked(true);setErr('Sync paused: '+msg(e)+' — unsent events are preserved. Export the recovery journal before resolving.')})
            else safe(()=>setErr('Pending deliveries retained on this phone. '+msg(e)))
            break
          }
        }
      })
    }catch(e:any){safe(()=>setErr(msg(e)))}finally{inFlight.current=false;safe(()=>setBusy(false))}
  }
  async function command(kind:string,fields:any={}){
    if(busy||blocked)return
    setBusy(true);setErr('')
    try{
      await exclusive(async()=>{
        const j=read(), base=j?replay(j,user.id):remote
        // Ignore a second tap from a stale screen or another tab.
        if(j&&state&&base.revision!==state.revision)throw Error('Score changed on this device. Review the updated score before recording another ball.')
        if(!base)throw Error('No current match state')
        if(!navigator.onLine&&['transfer','lock','claim'].includes(kind))throw Error('Reconnect and synchronize before transferring or locking an innings.')
        if(j?.queue.some(terminal))throw Error('A pending transfer or innings lock must be confirmed first.')
        if(['transfer','lock','claim'].includes(kind)&&j?.queue.length)throw Error('Synchronize all pending deliveries first.')
        if(kind!=='claim'&&!j)throw Error('This device does not hold scoring access.')
        const c={id:uid(),kind,revision:base.revision,epoch:base.epoch,device:deviceId(),...fields}
        applyCommand(base,c,user.id) // Reject invalid local deliveries before storing.
        local({base:j?.base||base,queue:[...(j?.queue||[]),c]})
      })
      setPanel('');setCorrection('')
      if(navigator.onLine)await flush()
    }catch(e:any){setErr(msg(e))}finally{setBusy(false)}
  }
  const event=(event:any)=>command('event',{event})
  useEffect(()=>{
    mounted.current=true
    try{setDevice(deviceId());setJournal(read());if(read())setLoading(false)}catch(e:any){setErr('Local storage unavailable: '+msg(e));setBlocked(true);setLoading(false)}
    const on=()=>{setOnline(true);flush().then(refresh)},off=()=>setOnline(false),storage=(e:StorageEvent)=>{if(e.key===storageKey){try{setJournal(read())}catch(e:any){setErr(msg(e));setBlocked(true)}}}
    addEventListener('online',on);addEventListener('offline',off);addEventListener('storage',storage)
    flush().then(refresh)
    const timer=setInterval(()=>{if(navigator.onLine&&!document.hidden){flush().then(refresh)}},10000)
    const unsub=db?onSnapshot(doc(db,'groups',gid,'live',mid),snap=>{if(snap.exists()){
      const data=snap.data();if(typeof data.snapshot==='string'){try{const s=JSON.parse(data.snapshot);safe(()=>setRemote((prev:any)=>!prev||s.revision>=prev.revision?s:prev))}catch{}}
      if(data.revision>remoteRev.current&&!inFlight.current)refresh()
    }},e=>{if(navigator.onLine)safe(()=>setErr('Live connection: '+msg(e)))}):()=>{}
    return()=>{mounted.current=false;clearInterval(timer);unsub();removeEventListener('online',on);removeEventListener('offline',off);removeEventListener('storage',storage)}
  },[mid,gid,user.id])
  let state:any=remote,replayError=''
  if(journal){try{state=replay(journal,user.id)}catch(e:any){state=journal.base;replayError=msg(e)}}
  const pending=journal?.queue.length||0,terminalPending=!!journal?.queue.some(terminal)
  useEffect(()=>{if(match&&!configured){if(match.toss_winner&&match.toss_decision)setFirst(match.toss_decision==='bat'?match.toss_winner:match.toss_winner==='A'?'B':'A');setConfigured(true)}},[match,configured])
  const remoteRevoked=!!(remote&&journal&&remote.revision>=journal.base.revision&&(remote.umpire!==user.id||remote.epoch!==journal.base.epoch))
  const active=!!state&&state.status==='live'&&state.umpire===user.id&&state.device===device&&!!journal&&!blocked&&!replayError&&!remoteRevoked
  const canScore=active&&!terminalPending&&!busy
  const canClaim=state?.status==='live'&&state.umpire===user.id&&state.device===null&&!journal&&online&&!busy&&!blocked
  useEffect(()=>{
    scoringRef.current=active
    const acquire=async()=>{if(active&&!document.hidden&&(navigator as any).wakeLock&&!wake.current){try{wake.current=await (navigator as any).wakeLock.request('screen');wake.current.addEventListener('release',()=>{wake.current=null})}catch{}}}
    acquire();document.addEventListener('visibilitychange',acquire)
    return()=>{document.removeEventListener('visibilitychange',acquire);wake.current?.release().catch(()=>{});wake.current=null}
  },[active])
  useEffect(()=>{
    const before=(e:BeforeUnloadEvent)=>{if(read()?.queue.length){e.preventDefault();e.returnValue=''}}
    addEventListener('beforeunload',before);return()=>removeEventListener('beforeunload',before)
  },[mid,user.id])
  async function start(){
    if(busy||!online)return;setBusy(true);setErr('')
    try{await exclusive(async()=>{const r=await api('POST','/matches/'+mid+'/start',{first,rules,device:deviceId()});if(r.state.umpire!==user.id||r.state.device!==deviceId())throw Error('Scoring is assigned to another device.');local({base:r.state,queue:[]});setRemote(r.state)})}catch(e:any){setErr(msg(e))}finally{setBusy(false)}
  }
  function openBall(type='none',wicket=false){
    setExtra(type);setRuns(0);setExtraRuns(0);setCompleted(0);setBoundary(false);setDismissal(wicket?'bowled':'');setOut(state?inningsView(state,state.innings.length-1).striker:'');setFielder('');setCorrection('');setReason('');setPanel('delivery')
  }
  function editBall(e:any){setCorrection(e.id);setExtra(e.extra||'none');setRuns(e.runs||0);setExtraRuns(e.extraRuns||0);setCompleted(e.completed||0);setBoundary(!!e.boundary);setDismissal(e.wicket?.type||'');setOut(e.wicket?.player||e.striker);setFielder(e.wicket?.fielder||'');setReason('');setPanel('delivery')}
  function submitBall(){
    const e={kind:'ball',runs,extra,extraRuns,completed,boundary,wicket:dismissal?{type:dismissal,player:out,fielder:fielder||null}:null}
    if(correction)command('correct',{eventId:correction,event:e,reason});else event(e)
  }
  async function transferPanel(){setPanel('transfer');setSelected('');try{setMembers((await api('GET','/groups/'+gid+'/members')).members.filter((m:any)=>m.user_id!==user.id&&playerRole(m.role)))}catch(e:any){setErr(msg(e))}}
  function close(){if(pending){setErr('Synchronize pending deliveries before leaving, or keep this page open offline.');return}onClose()}
  const header=<header className="sticky top-0 z-20 p-3 bg-[var(--score-bg)] border-b border-slate-500/30 flex items-center gap-2"><button className="score-soft" onClick={close} aria-label="Back">←</button><div className="flex-1"><h1 className="font-bold">{active?'Umpire mode':'Match scorecard'}</h1><p className="text-xs opacity-80">{online?'Online':'Offline'} · {pending?pending+' pending':blocked?'Sync paused':'No pending events'}</p></div><button className="score-soft" onClick={()=>setLight(!light)}>{light?'Dark':'Sunlight'}</button></header>
  const notices=<>{err&&<p className="score-warning" role="alert">{err}</p>}{replayError&&<p className="score-warning">Local replay failed: {replayError}. Your data is retained.</p>}{pending>0&&<div className="score-card space-y-2"><p className="font-bold">{pending} event(s) awaiting confirmation</p><p className="text-sm">Do not clear browser storage. Transfer and innings locking require synchronization.</p><div className="grid grid-cols-2 gap-2"><button className="score-soft" disabled={!online||busy} onClick={()=>{setBlocked(false);flush().then(refresh)}}>Retry sync</button><button className="score-soft" onClick={()=>exportJournal(user.id,mid)}>Export recovery</button></div></div>}</>
  if(loading&&!state)return <div className="p-5">Loading match…</div>
  if(!state)return <div className={'score-shell '+(light?'score-light':'')}>{header}<main className="p-4 space-y-3">{notices}{match?.created_by===user.id&&match.status==='ready'?<section className="score-card space-y-3"><h2 className="text-xl font-bold">Match rules</h2><label>Batting first<select className="inp" value={first} onChange={e=>setFirst(e.target.value)}><option value="A">Team A</option><option value="B">Team B</option></select></label>{[['overs','Overs per innings',1,30],['balls','Balls per over',4,8],['maxBowler','Maximum overs per bowler',1,rules.overs],['noBall','No-ball penalty',1,3]].map(([k,l,min,max])=><label className="block" key={k}>{l}<input className="inp" type="number" min={min} max={max} value={rules[k as keyof typeof rules] as number} onChange={e=>setRules({...rules,[k]:Number(e.target.value)})}/></label>)}<p className="text-sm">Wide: 1 run + extra delivery. No compulsory retirement.</p>{[['noBallCounts','No-ball counts as legal delivery'],['freeHit','Free hit after no-ball'],['lastMan','Last remaining batter can continue']].map(([k,l])=><label className="flex gap-2 items-center" key={k}><input type="checkbox" checked={!!rules[k as keyof typeof rules]} onChange={e=>setRules({...rules,[k]:e.target.checked})}/>{l}</label>)}<button className="score-primary w-full" disabled={busy||!online||!locks} onClick={start}>Start match · You are the umpire</button></section>:<p className="score-card">This match has no score yet. The creator can start scoring.</p>}</main></div>
  const i=state.innings.length-1,v=inningsView(state,i),bats=v.bat.filter((p:any)=>!p.out&&!p.appeared),bowlers=v.bowl.filter((p:any)=>p.id!==v.previousBowler&&p.balls<state.rules.maxBowler*state.rules.balls)
  const currentOver=v.history.filter((b:any)=>b.overIndex===Math.floor(v.legal/state.rules.balls)),current=state.innings[i],editing=current.events.find((e:any)=>e.id===correction)
  const allowBall=canScore&&!v.reason&&v.opened&&!!v.striker&&!!v.bowler&&(!!v.non||state.rules.lastMan&&v.wickets===state.teams[v.team].length-1)
  const batterOptions=(id1:string)=>state.teams[v.team].filter((p:any)=>p.id!==id1)
  const wicketOptions=editing?[editing.striker,editing.non]:[v.striker,v.non]
  const extraIsBat=['none','noBall'].includes(extra)
  const rrr=v.target!==null&&v.remainingBalls?v.needed*state.rules.balls/v.remainingBalls:null
  return <div className={'score-shell '+(light?'score-light':'')}>{header}<main className="p-3 space-y-3 pb-12">{notices}
    <div className="score-card"><div className="flex justify-between items-center"><b>TEAM {v.team} · BATTING</b><span>{i+1}{i===0?'st':'nd'} innings</span></div><div className="text-5xl font-black tabular-nums mt-2">{v.runs}/{v.wickets}</div><div className="flex justify-between mt-2"><span>{v.overs} / {state.rules.overs} overs</span><span>CRR {v.legal?(v.runs*state.rules.balls/v.legal).toFixed(2):'0.00'}</span></div><div className="h-1.5 rounded bg-slate-500/30 mt-3"><div className="h-full rounded bg-lime-500" style={{width:(100*v.legal/(state.rules.overs*state.rules.balls))+'%'}}/></div>{v.target!==null&&<div className="mt-3 grid grid-cols-3 gap-2 text-center"><div>Target<b className="block text-xl">{v.target}</b></div><div>Need<b className="block text-xl">{v.needed}</b></div><div>Balls left<b className="block text-xl">{v.remainingBalls}</b></div><p className="col-span-3 text-sm font-semibold">{v.needed} needed from {v.remainingBalls} balls{rrr!==null?' · RRR '+rrr.toFixed(2):''}</p></div>}</div>
    {canClaim&&<button className="score-primary w-full" onClick={()=>command('claim')}>Accept umpiring · claim this device</button>}
    {!active&&state.status==='live'&&!canClaim&&<p className="score-card">Read-only live scorecard. {state.umpire===user.id?'Your scoring access is on another device or awaiting synchronization.':'Only the currently assigned umpire can score.'}</p>}
    {active&&<><div className="score-card space-y-2">{[[v.striker,'On strike ★'],[v.non,'Non-striker']].map(([id,label])=>{const p=v.bat.find((x:any)=>x.id===id);return <div key={label} className="flex justify-between border-b border-slate-500/20 pb-2"><div><b>{p?.name||'Not selected'}</b><p className="text-xs opacity-70">{label}</p></div><b>{p?p.runs+' ('+p.balls+')':'—'}</b></div>})}<div className="flex justify-between"><div><b>{nameOf(state,v.bowler)}</b><p className="text-xs opacity-70">Bowler</p></div><b>{v.bowl.find((x:any)=>x.id===v.bowler)?.wickets??0}–{v.bowl.find((x:any)=>x.id===v.bowler)?.runs??0}</b></div>{v.freeHit&&<p className="font-bold text-amber-600">FREE HIT</p>}</div>
    {v.reason?<div className="score-card space-y-3"><h2 className="font-bold text-lg">{i===0?'First innings finished':'Match finished'}</h2><p>Review the complete scorecard before locking. {i===0?'Target: '+(v.runs+1):'The result will be calculated and all temporary umpire access will expire.'}</p><button className="score-primary w-full" disabled={!canScore||!online||!!pending} onClick={()=>{if(confirm('Confirm this innings? All deliveries are synchronized and the innings will be locked.'))command('lock')}}>Confirm & lock {i===0?'innings':'match'}</button></div>:!v.opened?<div className="score-card space-y-3"><h2 className="font-bold">Choose opening players</h2><Select label="Striker" value={striker} onChange={setStriker} options={batterOptions(non)}/><Select label="Non-striker" value={non} onChange={setNon} options={batterOptions(striker)}/><Select label="Opening bowler" value={bowler} onChange={setBowler} options={bowlers}/><button className="score-primary w-full" disabled={!canScore||!striker||!non||!bowler} onClick={()=>event({kind:'open',striker,non,bowler})}>Begin innings</button></div>:<>
      {(!v.striker||(!v.non&&!(state.rules.lastMan&&v.wickets===state.teams[v.team].length-1)))&&<div className="score-card space-y-2"><Select label="Choose next batter" value={selected} onChange={setSelected} options={bats}/><button className="score-primary w-full" disabled={!canScore||!bats.some((p:any)=>p.id===selected)} onClick={()=>{event({kind:'next',player:selected});setSelected('')}}>Confirm batter</button></div>}
      {!v.bowler&&<div className="score-card space-y-2"><Select label="Choose next bowler" value={bowler} onChange={setBowler} options={bowlers}/><button className="score-primary w-full" disabled={!canScore||!bowlers.some((p:any)=>p.id===bowler)} onClick={()=>event({kind:'bowler',player:bowler})}>Confirm bowler</button></div>}
      <div className="score-card"><p className="text-sm font-bold mb-2">THIS OVER</p><div className="flex flex-wrap gap-2">{currentOver.map((b:any)=><span key={b.id} className="score-ball">{b.wicket?'W':b.extra==='wide'?'Wd'+b.runs:b.extra.startsWith('noBall')?'Nb'+b.runs:b.runs}</span>)}{Array.from({length:state.rules.balls-currentOver.filter((b:any)=>b.counts).length},(_,j)=><span className="score-ball opacity-40" key={j}>·</span>)}</div></div>
      <div className="grid grid-cols-4 gap-2">{[0,1,2,3,4,5,6].map(r=><button className={'score-run '+([4,6].includes(r)?'score-accent':'')} key={r} disabled={!allowBall} onClick={()=>event({kind:'ball',runs:r,boundary:r===4||r===6})}>{r}</button>)}<button className="score-run !text-base" disabled={!allowBall} onClick={()=>openBall()}>More</button></div>
      <div className="grid grid-cols-2 gap-2">{[['wide','Wide'],['noBall','No ball'],['bye','Bye'],['legBye','Leg bye']].map(([k,l])=><button className="score-soft" disabled={!allowBall} key={k} onClick={()=>openBall(k)}>{l}</button>)}<button className="score-danger col-span-2" disabled={!allowBall} onClick={()=>openBall('none',true)}>WICKET</button></div>
    </>}
    <div className="grid grid-cols-2 gap-2"><button className="score-soft" disabled={!canScore||!current.events.length} onClick={()=>{if(confirm('Undo the last scoring event?'))command('undo')}}>↶ Undo</button><button className="score-soft" disabled={!allowBall||!v.non} onClick={()=>event({kind:'swap'})}>Swap strike</button><button className="score-soft" disabled={!canScore||!current.events.some((e:any)=>e.kind==='ball')} onClick={()=>setPanel('correct')}>Correct ball</button><button className="score-soft" disabled={!canScore||!online||!!pending} onClick={transferPanel}>Transfer umpire</button></div>
    </>}
    <details className="score-card" open={!active||!!v.reason}><summary className="font-bold cursor-pointer">Full scorecard & result</summary><div className="mt-3"><Scorecard state={state} canAward={state.status==='complete'&&['owner','organizer'].includes(role||'')} onAward={async pid=>{try{const r=await api('POST','/matches/'+mid+'/award',{player_id:pid});setRemote(r.state)}catch(e:any){setErr(msg(e))}}}/></div></details>
    <details className="score-card"><summary>Umpire activity log</summary>{state.audit.filter((a:any)=>['transfer','claim','lock'].includes(a.kind)).map((a:any)=><p key={a.id} className="text-xs py-1">{new Date(a.time).toLocaleString()} · {a.kind} · {a.actor}</p>)}</details>
    {panel&&<div role="dialog" aria-modal="true" className="fixed inset-0 z-40 bg-black/70 flex items-end sm:items-center justify-center p-2"><div className="score-card max-w-lg w-full max-h-[88dvh] overflow-auto space-y-3"><div className="flex items-center justify-between"><h2 className="text-lg font-bold">{panel==='transfer'?'Transfer umpire':panel==='correct'?'Correct a delivery':correction?'Correct delivery':'Record delivery'}</h2><button className="score-soft" onClick={()=>{setPanel('');setCorrection('')}}>Close</button></div>
      {panel==='transfer'?<><p>Every synchronized delivery is retained. Your access is revoked when the transfer commits. The new umpire claims scoring on their phone.</p><Select label="New umpire" value={selected} onChange={setSelected} options={members.map(m=>({id:m.user_id,name:m.display_name||m.user_id}))}/><button className="score-primary w-full" disabled={!selected||!online||!!pending||busy} onClick={()=>{if(confirm('Transfer scoring access? You will become read-only.'))command('transfer',{to:selected})}}>Confirm transfer</button></>:panel==='correct'?<><p className="text-sm">Only this unlocked innings can be edited. If later player assignments would change, undo those events first.</p>{current.events.filter((e:any)=>e.kind==='ball').slice().reverse().map((e:any)=><button className="score-soft w-full text-left" key={e.id} onClick={()=>editBall(e)}>{v.history.find((b:any)=>b.id===e.id)?.over} · {nameOf(state,e.striker)} · {e.runs} runs · {e.extra}{e.wicket?' · Wicket':''}</button>)}</>:<>
      <label>Delivery type<select className="inp" value={extra} onChange={e=>{setExtra(e.target.value);setRuns(0);setExtraRuns(0);setCompleted(0);setBoundary(false)}}>{[['none','Legal delivery'],['wide','Wide'],['noBall','No-ball'],['bye','Bye'],['legBye','Leg bye'],['noBallBye','No-ball + byes'],['noBallLegBye','No-ball + leg byes']].map(([k,l])=><option value={k} key={k}>{l}</option>)}</select></label>
      <label className="block">{extraIsBat?'Runs off bat':'Additional extras'}<input type="number" className="inp" min="0" max="12" value={extraIsBat?runs:extraRuns} onChange={e=>{const n=Number(e.target.value);if(extraIsBat)setRuns(n);else setExtraRuns(n);setCompleted(n);setBoundary(false)}}/></label>
      {extraIsBat&&[4,6].includes(runs)&&<label className="flex gap-2"><input type="checkbox" checked={boundary} onChange={e=>{setBoundary(e.target.checked);setCompleted(e.target.checked?0:runs)}}/>Boundary</label>}
      <label className="block">Completed running runs (for strike rotation)<input type="number" className="inp" min="0" max={runs+extraRuns} disabled={boundary} value={completed} onChange={e=>setCompleted(Number(e.target.value))}/></label>
      <label>Dismissal<select className="inp" value={dismissal} onChange={e=>setDismissal(e.target.value)}>{[['','No wicket'],['bowled','Bowled'],['caught','Caught'],['lbw','LBW'],['runOut','Run out'],['stumped','Stumped'],['hitWicket','Hit wicket'],['obstructing','Obstructing field'],['hitTwice','Hit ball twice']].map(([k,l])=><option value={k} key={k}>{l}</option>)}</select></label>
      {dismissal&&<><Select label="Dismissed batter" value={out} onChange={setOut} options={wicketOptions.filter(Boolean).map((id:string)=>({id,name:nameOf(state,id)}))}/>{['caught','runOut','stumped'].includes(dismissal)&&<Select label="Fielder (optional)" value={fielder} onChange={setFielder} options={state.teams[v.other]}/>}</>}
      {correction&&<label>Correction reason<input className="inp" value={reason} onChange={e=>setReason(e.target.value)} placeholder="Reason for correction"/></label>}
      <button className="score-primary w-full" disabled={!canScore||(!!dismissal&&!out)||(!!correction&&reason.trim().length<3)} onClick={submitBall}>{correction?'Apply correction':'Record ball'}</button>
      </>}
    </div></div>}
  </main></div>
}
