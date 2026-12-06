import { useEffect, useState } from 'react'
import { Home, Users, Settings, LogOut, Shuffle, History as HistIcon } from 'lucide-react'
import { sb, msg } from './lib/supabase'
import Players from './pages/Players'
import Group from './pages/Group'
import Match from './pages/Match'
import History from './pages/History'
import Toss from './components/Toss'

export default function App() {
  const [session, setSession] = useState<any>(undefined)
  const [groups, setGroups] = useState<any[]>([])
  const [gid, setGid] = useState<string>('')
  const [tab, setTab] = useState('home')
  const [note, setNote] = useState('')
  const [email, setEmail] = useState('')
  const [stats, setStats] = useState({ players: 0, matches: 0 })
  const [online, setOnline] = useState(navigator.onLine)
  const [installEv, setInstallEv] = useState<any>(null)

  useEffect(() => {
    sb.auth.getSession().then(({ data }) => setSession(data.session))
    const { data: sub } = sb.auth.onAuthStateChange((_e, s) => setSession(s))
    const on = () => setOnline(true), off = () => setOnline(false)
    const ip = (e: any) => { e.preventDefault(); setInstallEv(e) }; addEventListener('beforeinstallprompt', ip)
    addEventListener('online', on); addEventListener('offline', off)
    return () => { sub.subscription.unsubscribe(); removeEventListener('beforeinstallprompt', ip); removeEventListener('online', on); removeEventListener('offline', off) }
  }, [])

  async function loadGroups() {
    const { data, error } = await sb.from('group_members').select('role, cricket_groups(id,name)').eq('user_id', session.user.id).eq('status', 'active')
    if (error) return setNote(msg(error))
    const g = (data || []).map((m: any) => ({ id: m.cricket_groups.id, name: m.cricket_groups.name, role: m.role }))
    setGroups(g); setGid(prev => g.find(x => x.id === prev) ? prev : g[0]?.id || '')
  }
  useEffect(() => {
    if (!session) return
    const token = new URLSearchParams(location.search).get('token')
    ;(async () => {
      if (token) {
        const { error } = await sb.rpc('accept_invitation', { p_token: token })
        history.replaceState({}, '', location.pathname)
        setNote(error ? msg(error) : 'Invitation accepted. Welcome to the group!')
      }
      loadGroups()
    })()
    const ch = sb.channel('my-membership').on('postgres_changes', { event: '*', schema: 'public', table: 'group_members' }, loadGroups).subscribe()
    return () => { sb.removeChannel(ch) }
  }, [session?.user?.id])

  useEffect(() => {
    if (!gid) return
    const q = async () => {
      const [p, m] = await Promise.all([
        sb.from('players').select('id', { count: 'exact', head: true }).eq('group_id', gid).eq('is_active', true),
        sb.from('matches').select('id', { count: 'exact', head: true }).eq('group_id', gid).eq('status', 'confirmed')])
      setStats({ players: p.count || 0, matches: m.count || 0 })
    }
    q(); const ch = sb.channel('stats-' + gid).on('postgres_changes', { event: '*', schema: 'public', table: 'players', filter: `group_id=eq.${gid}` }, q).subscribe()
    return () => { sb.removeChannel(ch) }
  }, [gid, tab])

  if (session === undefined) return <p className="p-6">Loading…</p>
  if (!session) return (
    <main className="max-w-sm mx-auto p-6 space-y-4 mt-16">
      <h1 className="text-3xl font-bold">🏏 Weekly Cricket</h1>
      <button className="btn w-full" onClick={() => sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.href } })}>Continue with Google</button>
      <input className="inp" type="email" placeholder="Email" value={email} onChange={e => setEmail(e.target.value)} />
      <button className="btn2 w-full" disabled={!email} onClick={async () => { const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: location.href } }); setNote(error ? msg(error) : 'Check your email for the sign-in link.') }}>Email me a sign-in link</button>
      {note && <p className="text-sm text-lime-300">{note}</p>}
    </main>)

  const g = groups.find(x => x.id === gid)
  const tabs = [['home', Home, 'Home'], ['players', Users, 'Players'], ['match', Shuffle, 'Match'], ['history', HistIcon, 'History'], ['group', Settings, 'Group']] as const
  return (
    <div className="max-w-2xl mx-auto pb-24">
      {!online && <div className="bg-amber-600 text-center text-sm p-1">You are offline. Changes will not be saved.</div>}
      <header className="p-4 flex items-center gap-2">
        <h1 className="font-bold text-xl flex-1">🏏 {g?.name || 'Weekly Cricket'}</h1>
        {groups.length > 1 && <select className="inp !w-auto" value={gid} onChange={e => setGid(e.target.value)}>{groups.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select>}
        {installEv && <button className="btn2" onClick={async () => { installEv.prompt(); await installEv.userChoice; setInstallEv(null) }}>Install app</button>}
        <button aria-label="Sign out" className="btn2" onClick={() => sb.auth.signOut()}><LogOut size={18} /></button>
      </header>
      {note && <p className="mx-4 mb-2 card text-sm" onClick={() => setNote('')}>{note}</p>}
      <main className="px-4">
        {tab === 'home' && (g ? <div className="grid grid-cols-2 gap-3"><button className="btn" onClick={() => setTab('match')}>New Match</button><button className="btn2" onClick={() => setTab('toss')}>Quick Toss</button><div className="card"><p className="text-3xl font-bold">{stats.players}</p><p className="text-sm text-slate-400">Active players</p></div><div className="card"><p className="text-3xl font-bold">{stats.matches}</p><p className="text-sm text-slate-400">Matches played</p></div></div> : <p className="card">Create or join a group in the Group tab.</p>)}
        {tab === 'players' && (g ? <Players gid={gid} role={g.role} /> : <p className="card">Create or join a group first.</p>)}
        {tab === 'match' && (g ? <Match gid={gid} role={g.role} /> : <p className="card">Create or join a group first.</p>)}
        {tab === 'history' && (g ? <History gid={gid} role={g.role} /> : <p className="card">Create or join a group first.</p>)}
        {tab === 'toss' && (g ? <Toss gid={gid} standalone /> : <p className="card">Create or join a group first.</p>)}
        {tab === 'group' && <Group gid={gid} role={g?.role} userId={session.user.id} onChanged={loadGroups} setGid={setGid} />}
      </main>
      <nav className="fixed bottom-0 inset-x-0 bg-[#0f172a] border-t border-slate-800 flex justify-around p-2 pb-[max(.5rem,env(safe-area-inset-bottom))]">
        {tabs.map(([k, I, l]) => <button key={k} onClick={() => setTab(k)} className={`flex flex-col items-center px-3 py-1 ${tab === k ? 'text-lime-400' : 'text-slate-400'}`}><I size={22} /><span className="text-xs">{l}</span></button>)}
      </nav>
    </div>)
}
