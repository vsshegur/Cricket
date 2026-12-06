import { useEffect,useState } from 'react'
import { Home,Users,Settings,LogOut,Shuffle,History as HistIcon,Trophy } from 'lucide-react'
import { onAuthStateChanged,signOut } from 'firebase/auth'
import { auth,ready } from './lib/firebase'
import { api,msg,poll } from './lib/api'
import Login from './pages/Login'
import Players from './pages/Players'
import Group from './pages/Group'
import Match from './pages/Match'
import History from './pages/History'
import Toss from './components/Toss'
import Scoring from './pages/Scoring'
import Dashboard from './pages/Dashboard'
import Career from './pages/Career'
import { hasPending } from './lib/offline'
const authUser=()=>{const u=auth?.currentUser;return u?{id:u.uid,name:u.displayName||u.email?.split('@')[0],email:u.email,emailVerified:u.emailVerified}:null}
const openFromURL=()=>{const p=new URLSearchParams(location.search),id=p.get('score'),g=p.get('group');return id&&g&&/^[A-Za-z0-9_-]+$/.test(id)&&/^[A-Za-z0-9_-]+$/.test(g)?{id,g}:null}
export default function App(){
  const [user,setUser]=useState<any>(undefined),[groups,setGroups]=useState<any[]>([]),[gid,setGid]=useState(''),[tab,setTab]=useState('home'),[note,setNote]=useState(''),[selected,setSelected]=useState(openFromURL)
  const [online,setOnline]=useState(navigator.onLine),[installEv,setInstallEv]=useState<any>(null)
  useEffect(()=>{if(!auth){setUser(null);return}return onAuthStateChanged(auth,()=>setUser(authUser()))},[])
  useEffect(()=>{const on=()=>setOnline(true),off=()=>setOnline(false),ip=(e:any)=>{e.preventDefault();setInstallEv(e)};addEventListener('online',on);addEventListener('offline',off);addEventListener('beforeinstallprompt',ip);return()=>{removeEventListener('online',on);removeEventListener('offline',off);removeEventListener('beforeinstallprompt',ip)}},[])
  async function loadGroups(){
    try{const {groups:g}=await api('GET','/groups');setGroups(g);setGid(prev=>g.some((x:any)=>x.id===prev)?prev:g[0]?.id||'')}
    catch(e:any){if(navigator.onLine)setNote(msg(e))}
  }
  useEffect(()=>{if(!user?.emailVerified)return;let active=true
    ;(async()=>{const token=new URLSearchParams(location.search).get('token');if(token){try{await api('POST','/join',{token});const u=new URL(location.href);u.searchParams.delete('token');history.replaceState({},'',u);if(active)setNote('Welcome to the cricket group!')}catch(e){if(active)setNote(msg(e))}}if(active)loadGroups()})()
    const stop=poll(loadGroups);return()=>{active=false;stop()}
  },[user?.id,user?.emailVerified])
  function openScore(id:string,g=gid){const u=new URL(location.href);u.searchParams.set('score',id);u.searchParams.set('group',g);history.replaceState({},'',u);setSelected({id,g})}
  function closeScore(){const u=new URL(location.href);u.searchParams.delete('score');u.searchParams.delete('group');history.replaceState({},'',u);setSelected(null);setTab('home');loadGroups()}
  async function logout(){if(user&&hasPending(user.id)){setNote('Synchronize pending scoring deliveries before signing out. Open your active match.');return}await signOut(auth!);setGroups([]);setGid('');setNote('');const u=new URL(location.href);u.searchParams.delete('score');u.searchParams.delete('group');history.replaceState({},'',u);setSelected(null);setTab('home')}
  if(!ready)return <main className="p-6 max-w-lg mx-auto card mt-6"><h1 className="text-xl font-bold">Weekly Cricket — setup required</h1><p>Configure Firebase using FIREBASE_SETUP.md. Your existing D1 production deployment should remain active until migration is verified.</p></main>
  if(user===undefined)return <p className="p-6">Loading…</p>
  if(!user||!user.emailVerified)return <Login user={user} onVerified={()=>setUser(authUser())}/>
  // Dedicated scoring route hides administration while a match is being scored.
  if(selected)return <Scoring key={user.id+':'+selected.id} mid={selected.id} gid={selected.g} user={user} role={groups.find(x=>x.id===selected.g)?.role} onClose={closeScore}/>
  const g=groups.find(x=>x.id===gid),canPlay=g&&g.role!=='viewer'
  const tabs=[['home',Home,'Home'],['players',Users,'Players'],['match',Shuffle,'Match'],['history',HistIcon,'History'],['rankings',Trophy,'Rankings'],['group',Settings,'Group']] as const
  const none=<p className="card">Create a group or ask its owner for an email invitation.</p>
  return <div className="max-w-3xl mx-auto pb-24">
    {!online&&<p className="bg-amber-700 text-center p-2 text-sm">Offline — open your saved scoring match to continue.</p>}
    <header className="p-4 flex flex-wrap items-center gap-2"><div className="flex-1 min-w-0"><h1 className="font-bold text-xl truncate">🏏 {g?.name||'Weekly Cricket'}</h1><p className="text-sm text-slate-400">{user.name}</p></div>
      {groups.length>1&&<select aria-label="Group" className="inp !w-auto max-w-[50%]" value={gid} onChange={e=>{setGid(e.target.value);setTab('home')}}>{groups.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select>}
      {installEv&&<button className="btn2" onClick={async()=>{await installEv.prompt();setInstallEv(null)}}>Install</button>}
      <button aria-label="Sign out" className="btn2" onClick={logout}><LogOut size={18}/></button></header>
    {note&&<p role="status" className="mx-4 mb-2 card text-sm" onClick={()=>setNote('')}>{note}</p>}
    <main className="px-4">
      {tab==='home'&&(g?<Dashboard key={gid} gid={gid} user={user} membership={g} onNew={()=>setTab('match')} onToss={()=>setTab('toss')} onRankings={()=>setTab('rankings')} onScore={openScore}/>:none)}
      {tab==='players'&&(g?<Players key={gid} gid={gid} role={g.role}/>:none)}
      {tab==='match'&&(g&&canPlay?<Match key={gid} gid={gid} role={g.role} onScore={openScore}/>:g?<p className="card">Viewers can follow matches but cannot start them.</p>:none)}
      {tab==='rankings'&&(g?<Career key={gid} gid={gid}/>:none)}
      {tab==='history'&&(g?<History key={gid} gid={gid} role={g.role} onScore={openScore}/>:none)}
      {tab==='toss'&&(canPlay?<Toss gid={gid} standalone/>:none)}
      {tab==='group'&&<Group key={gid} gid={gid} role={g?.role} onChanged={loadGroups} setGid={setGid}/>}
    </main>
    <nav className="fixed bottom-0 inset-x-0 z-10 bg-[#0f172a] border-t border-slate-800 grid grid-cols-6 p-1 pb-[max(.5rem,env(safe-area-inset-bottom))]">{tabs.map(([k,I,l])=><button key={k} onClick={()=>setTab(k)} className={'flex flex-col items-center min-w-0 px-0.5 py-1 '+(tab===k?'text-lime-400':'text-slate-400')}><I size={22}/><span className="text-[10px] sm:text-xs">{l}</span></button>)}</nav>
  </div>
}
