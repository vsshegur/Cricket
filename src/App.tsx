import { useEffect, useState } from 'react'
import { Home, Users, Settings, LogOut, Shuffle, History as HistIcon } from 'lucide-react'
import { api, msg, poll } from './lib/api'
import Players from './pages/Players'
import Group from './pages/Group'
import Match from './pages/Match'
import History from './pages/History'
import Toss from './components/Toss'

export default function App() {
  const [user, setUser] = useState<any>(undefined), [groups, setGroups] = useState<any[]>([]), [gid, setGid] = useState(''), [tab, setTab] = useState('home'), [note, setNote] = useState('')
  const [f, setF] = useState({ name: '', email: '', password: '' }), [reg, setReg] = useState(false), [busy, setBusy] = useState(false)
  const [stats, setStats] = useState({ players: 0, matches: 0 }), [online, setOnline] = useState(navigator.onLine), [installEv, setInstallEv] = useState<any>(null)

  useEffect(() => {
    api('GET', '/me').then(r => setUser(r.user)).catch(() => setUser(null))
    const on = () => setOnline(true), off = () => setOnline(false), ip = (e: any) => { e.preventDefault(); setInstallEv(e) }
    addEventListener('online', on); addEventListener('offline', off); addEventListener('beforeinstallprompt', ip)
    return () => { removeEventListener('online', on); removeEventListener('offline', off); removeEventListener('beforeinstallprompt', ip) }
  }, [])
  async function loadGroups() {
    try { const { groups: g } = await api('GET', '/groups'); setGroups(g); setGid(prev => g.find((x: any) => x.id === prev) ? prev : g[0]?.id || '') }
    catch (e: any) { if (e.status === 401) setUser(null) }
  }
  useEffect(() => {
    if (!user) return
    const token = new URLSearchParams(location.search).get('token')
    ;(async () => {
      if (token) { try { await api('POST', '/join', { token }); setNote('Invitation accepted. Welcome to the group!') } catch (e) { setNote(msg(e)) } history.replaceState({}, '', location.pathname) }
      loadGroups()
    })()
    return poll(loadGroups)
  }, [user?.id])
  useEffect(() => { if (!gid) return; const q = () => api('GET', `/groups/${gid}/summary`).then(setStats).catch(() => {}); q(); return poll(q) }, [gid, tab])
  async function submit() { if (busy) return; setBusy(true); setNote(''); try { setUser((await api('POST', reg ? '/register' : '/login', f)).user) } catch (e) { setNote(msg(e)) } finally { setBusy(false) } }

  if (user === undefined) return <p className="p-6">Loading…</p>
  if (!user) return (
    <main className="max-w-sm mx-auto p-6 space-y-3 mt-16">
      <h1 className="text-3xl font-bold">🏏 Weekly Cricket</h1>
      {new URLSearchParams(location.search).get('token') && <p className="text-sm text-lime-300">You were invited! Create an account or sign in to join.</p>}
      {reg && <input className="inp" placeholder="Your name" value={f.name} onChange={e => setF({ ...f, name: e.target.value })} />}
      <input className="inp" type="email" placeholder="Email" value={f.email} onChange={e => setF({ ...f, email: e.target.value })} />
      <input className="inp" type="password" placeholder="Password (8+ characters)" value={f.password} onChange={e => setF({ ...f, password: e.target.value })} onKeyDown={e => e.key === 'Enter' && submit()} />
      <button className="btn w-full" disabled={busy} onClick={submit}>{busy ? 'Please wait…' : reg ? 'Create account' : 'Sign in'}</button>
      <button className="btn2 w-full" onClick={() => { setReg(!reg); setNote('') }}>{reg ? 'I already have an account' : 'New here? Create an account'}</button>
      {note && <p className="text-sm text-red-400">{note}</p>}
    </main>)

  const g = groups.find(x => x.id === gid)
  const tabs = [['home', Home, 'Home'], ['players', Users, 'Players'], ['match', Shuffle, 'Match'], ['history', HistIcon, 'History'], ['group', Settings, 'Group']] as const
  const none = <p className="card">Create or join a group in the Group tab first.</p>
  return (
    <div className="max-w-2xl mx-auto pb-24">
      {!online && <div className="bg-amber-600 text-center text-sm p-1">You are offline. Changes will not be saved.</div>}
      <header className="p-4 flex items-center gap-2">
        <h1 className="font-bold text-xl flex-1">🏏 {g?.name || 'Weekly Cricket'}</h1>
        {groups.length > 1 && <select className="inp !w-auto" value={gid} onChange={e => setGid(e.target.value)}>{groups.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select>}
        {installEv && <button className="btn2" onClick={async () => { installEv.prompt(); await installEv.userChoice; setInstallEv(null) }}>Install app</button>}
        <button aria-label="Sign out" className="btn2" onClick={() => api('POST', '/logout').finally(() => { setUser(null); setGroups([]); setGid('') })}><LogOut size={18} /></button>
      </header>
      {note && <p className="mx-4 mb-2 card text-sm" onClick={() => setNote('')}>{note}</p>}
      <main className="px-4">
        {tab === 'home' && (g ? <div className="grid grid-cols-2 gap-3"><button className="btn" onClick={() => setTab('match')}>New Match</button><button className="btn2" onClick={() => setTab('toss')}>Quick Toss</button><div className="card"><p className="text-3xl font-bold">{stats.players}</p><p className="text-sm text-slate-400">Active players</p></div><div className="card"><p className="text-3xl font-bold">{stats.matches}</p><p className="text-sm text-slate-400">Matches played</p></div></div> : none)}
        {tab === 'players' && (g ? <Players gid={gid} role={g.role} /> : none)}
        {tab === 'match' && (g ? <Match gid={gid} role={g.role} /> : none)}
        {tab === 'history' && (g ? <History gid={gid} role={g.role} /> : none)}
        {tab === 'toss' && (g ? <Toss gid={gid} standalone /> : none)}
        {tab === 'group' && <Group gid={gid} role={g?.role} onChanged={loadGroups} setGid={setGid} />}
      </main>
      <nav className="fixed bottom-0 inset-x-0 bg-[#0f172a] border-t border-slate-800 flex justify-around p-2 pb-[max(.5rem,env(safe-area-inset-bottom))]">
        {tabs.map(([k, I, l]) => <button key={k} onClick={() => setTab(k)} className={`flex flex-col items-center px-3 py-1 ${tab === k ? 'text-lime-400' : 'text-slate-400'}`}><I size={22} /><span className="text-xs">{l}</span></button>)}
      </nav>
    </div>)
}
