import { useEffect,useState } from 'react'
import { collection,onSnapshot } from 'firebase/firestore'
import { db } from '../lib/firebase'
import { api,msg,poll } from '../lib/api'
import Career from './Career'
import { readJournal,savedMatches } from '../lib/offline'
export default function Dashboard({gid,user,membership,onNew,onToss,onRankings,onScore}:any){
  const [live,setLive]=useState<any[]>([]),[ready,setReady]=useState<any[]>([]),[stats,setStats]=useState({players:0,matches:0}),[err,setErr]=useState('')
  useEffect(()=>{const load=async()=>{try{const [s,m]=await Promise.all([api('GET','/groups/'+gid+'/summary'),api('GET','/groups/'+gid+'/matches?limit=30')]);setStats(s);setReady(m.matches.filter((x:any)=>x.status==='ready'&&x.created_by===user.id))}catch(e){if(navigator.onLine)setErr(msg(e))}};load();return poll(load,30000)},[gid,user.id])
  useEffect(()=>{if(!db)return;return onSnapshot(collection(db,'groups',gid,'live'),snapshot=>setLive(snapshot.docs.map(d=>({id:d.id,...d.data()})).filter(x=>x.status==='live').sort((a,b)=>b.updated_at-a.updated_at)),e=>setErr(msg(e)))},[gid])
  let local:any[]=[];try{local=savedMatches(user.id).map(id=>({id,j:readJournal(user.id,id)})).filter(x=>x.j?.base.groupId===gid&&x.j.base.status==='live'&&(x.j.queue.length||x.j.base.umpire===user.id))}catch(e){/* scoring route exposes journal errors */}
  return <div className="space-y-4"><div className="grid grid-cols-2 gap-2">{membership.role!=='viewer'&&<><button className="btn" onClick={onNew}>New match</button><button className="btn2" onClick={onToss}>Quick toss</button></>}<div className="card"><p className="text-3xl font-bold">{stats.players}</p><p>Players</p></div><div className="card"><p className="text-3xl font-bold">{stats.matches}</p><p>Matches</p></div></div>
    {err&&<p className="text-amber-300 text-sm">{err}</p>}
    <button className="btn2 w-full text-left flex items-center justify-between" onClick={onRankings}><span><b>🏆 Group leaderboards</b><span className="block text-xs text-slate-400">Batting, bowling & fielding rankings</span></span><span aria-hidden="true">→</span></button>
    <h2 className="font-bold text-xl">Live matches</h2>
    {live.map(m=><button key={m.id} onClick={()=>onScore(m.id,gid)} className="card w-full text-left space-y-2"><div className="flex justify-between"><b className="text-lime-300">{m.umpire===user.id?'YOUR UMPIRING ASSIGNMENT':'● LIVE'}</b><span className="text-xs">Updated {new Date(m.updated_at).toLocaleTimeString()}</span></div>{m.summary?.map((s:any)=><div key={s.team} className="flex justify-between"><b>Team {s.team}</b><b>{s.runs}/{s.wickets} ({s.overs})</b></div>)}<p className="text-sm">{m.umpire===user.id?'Open scoring':'View live scorecard'}</p></button>)}
    {local.filter(x=>!live.some(m=>m.id===x.id)).map(x=><button className="btn2 w-full" key={x.id} onClick={()=>onScore(x.id,gid)}>Resume saved match · {x.j.queue.length} pending events</button>)}
    {!live.length&&!local.length&&<p className="card">No live match right now.</p>}
    {ready.map(m=><button className="btn w-full" key={m.id} onClick={()=>onScore(m.id,gid)}>Start confirmed match · {new Date(m.match_date).toLocaleDateString()}</button>)}
    {membership.player_id&&<Career gid={gid} own={membership.player_id}/>}
  </div>
}
