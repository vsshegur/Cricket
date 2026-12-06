import { useState } from 'react'
import { sb, msg } from '../lib/supabase'
import { usePlayers } from '../lib/usePlayers'
import { generateTeams, buildHistory, scoreTeams, randInt, Mode } from '../lib/teams'
import Toss from '../components/Toss'
import Share from '../components/Share'

export default function Match({ gid, role }: { gid: string; role: string }) {
  const canEdit = role === 'owner' || role === 'organizer'
  const { list, urls, reload } = usePlayers(gid)
  const [step, setStep] = useState<'pick' | 'setup' | 'teams' | 'done'>('pick')
  const [sel, setSel] = useState<string[]>([]), [fdg, setFdg] = useState<string[]>([]), [q, setQ] = useState(''), [guest, setGuest] = useState('')
  const [mode, setMode] = useState<Mode>('balanced'), [win, setWin] = useState(10), [odd, setOdd] = useState<'substitute' | 'extra'>('substitute')
  const [L, setL] = useState<{ A: string[]; B: string[]; S: string[] }>({ A: [], B: [], S: [] }), [hist, setHist] = useState(new Map<string, number>())
  const [caps, setCaps] = useState<{ A?: string; B?: string }>({}), [tap, setTap] = useState<string | null>(null), [capMode, setCapMode] = useState(false)
  const [toss, setToss] = useState<any>(null), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const [open, setOpen] = useState(false)

  const byId = (id: string) => list.find(p => p.id === id)
  const toggle = (id: string, arr: string[], set: (v: string[]) => void) => set(arr.includes(id) ? arr.filter(x => x !== id) : [...arr, id])
  const where = (id: string) => (L.A.includes(id) ? 'A' : L.B.includes(id) ? 'B' : 'S') as 'A' | 'B' | 'S'
  const Face = ({ id }: { id: string }) => { const p = byId(id); return urls[p?.photo_url] ? <img src={urls[p.photo_url]} loading="lazy" className="w-9 h-9 rounded-full object-cover" /> : <span className="w-9 h-9 rounded-full bg-slate-700 grid place-items-center">{p?.full_name?.[0]}</span> }

  async function addGuest() {
    if (!guest.trim()) return
    const { data, error } = await sb.from('players').insert({ group_id: gid, full_name: guest.trim(), is_guest: true }).select().single()
    if (error) return setErr(msg(error))
    setGuest(''); await reload(); setSel(s => [...s, data.id])
  }
  async function generate(keepHist = false) {
    setBusy(true); setErr('')
    try {
      let h = hist
      if (!keepHist) {
        if (mode === 'random') h = new Map()
        else {
          const { data: ms } = await sb.from('matches').select('id').eq('group_id', gid).eq('status', 'confirmed').order('match_date', { ascending: false }).limit(win || 200)
          const ids = (ms || []).map((m: any) => m.id)
          const { data: mp } = ids.length ? await sb.from('match_players').select('match_id,player_id,team,is_substitute').in('match_id', ids) : { data: [] as any[] }
          h = buildHistory(ids.map(id => ({ teamA: (mp || []).filter((r: any) => r.match_id === id && r.team === 'A' && !r.is_substitute).map((r: any) => r.player_id), teamB: (mp || []).filter((r: any) => r.match_id === id && r.team === 'B' && !r.is_substitute).map((r: any) => r.player_id) })), Infinity)
        }
        setHist(h)
      }
      const r = generateTeams(sel, fdg.filter(x => sel.includes(x)), mode, h, odd)
      setL({ A: r.teamA, B: r.teamB, S: r.substitute ? [r.substitute] : [] }); setCaps({}); setTap(null); setStep('teams')
    } catch (e) { setErr(msg(e)) } finally { setBusy(false) }
  }
  function press(id: string) {
    if (capMode) { const w = where(id); if (w !== 'S') setCaps(c => ({ ...c, [w]: id })); return }
    if (!tap || tap === id) return setTap(tap === id ? null : id)
    const a = where(tap), b = where(id)
    if (a === b) return setTap(id)
    const n = { A: [...L.A], B: [...L.B], S: [...L.S] }; n[a][n[a].indexOf(tap)] = id; n[b][n[b].indexOf(id)] = tap
    setL(n); setTap(null); setCaps(c => ({ A: n.A.includes(c.A!) ? c.A : undefined, B: n.B.includes(c.B!) ? c.B : undefined }))
  }
  function moveTapped() {
    if (!tap) return; const a = where(tap); if (a === 'S') return
    const to = a === 'A' ? 'B' : 'A'; setL({ ...L, [a]: L[a].filter(x => x !== tap), [to]: [...L[to], tap] }); setCaps(c => ({ ...c, [a]: c[a] === tap ? undefined : c[a] })); setTap(null)
  }
  async function confirmSave() {
    if (busy) return; setBusy(true); setErr('')
    const players = [...L.A.map(id => ({ player_id: id, team: 'A', is_captain: caps.A === id })), ...L.B.map(id => ({ player_id: id, team: 'B', is_captain: caps.B === id })), ...L.S.map(id => ({ player_id: id, team: null, is_substitute: true }))]
    const { error } = await sb.rpc('save_match', { p_group: gid, p_match: { fdg: fdg.length, mode, window: win || null, score: scoreTeams(L.A, L.B, hist, mode).score, toss_winner: toss?.winner, toss_result: toss?.result, toss_decision: toss?.decision }, p_players: players })
    setBusy(false); if (error) return setErr(msg(error)); setOpen(false); setStep('done')
  }
  if (!canEdit) return <p className="card">Only organizers can create matches.</p>
  const sc = scoreTeams(L.A, L.B, hist, mode)

  const sp = (id: string, c?: string) => { const p = byId(id); return { name: p?.full_name || '?', photo: urls[p?.photo_url], captain: c === id } }
  if (step === 'done') return <div className="space-y-3"><div className="card text-center"><p className="text-xl">Match saved ✓</p></div><Share date={new Date()} A={L.A.map(i => sp(i, caps.A))} B={L.B.map(i => sp(i, caps.B))} S={L.S.map(i => sp(i))} toss={toss} /><div className="card"><button className="btn w-full" onClick={() => { setStep('pick'); setSel([]); setFdg([]); setToss(null) }}>New match</button></div></div>
  if (step === 'pick') {
    const act = list.filter(p => p.is_active && p.full_name.toLowerCase().includes(q.toLowerCase()))
    return (<div className="space-y-3">
      <input className="inp" placeholder="Search players" value={q} onChange={e => setQ(e.target.value)} />
      <div className="flex gap-2"><button className="btn2 flex-1" onClick={() => setSel(act.map(p => p.id))}>Select all</button><button className="btn2 flex-1" onClick={() => setSel([])}>Clear all</button></div>
      <div className="flex gap-2"><input className="inp" placeholder="Add guest for this match" value={guest} onChange={e => setGuest(e.target.value)} /><button className="btn2" onClick={addGuest}>Add</button></div>
      {err && <p className="text-red-400 text-sm">{err}</p>}
      <div className="grid grid-cols-2 gap-2">{act.map(p => <button key={p.id} onClick={() => toggle(p.id, sel, setSel)} className={`card flex items-center gap-2 text-left ${sel.includes(p.id) ? 'ring-2 ring-lime-400' : ''}`}><Face id={p.id} /><span className="truncate">{p.full_name}</span></button>)}</div>
      <div className="fixed bottom-20 inset-x-4 max-w-2xl mx-auto"><button className="btn w-full" disabled={sel.length < 4} onClick={() => setStep('setup')}>Selected players: {sel.length} · Continue</button></div>
    </div>)
  }
  if (step === 'setup') return (<div className="space-y-3">
    <div className="card space-y-2"><h2 className="font-bold">First Distribution Group</h2><p className="text-xs text-slate-400">Private to organizers. Tap players to include. These are spread evenly across both teams and never shown in announcements.</p>
      <div className="grid grid-cols-2 gap-2">{sel.map(id => <button key={id} onClick={() => toggle(id, fdg, setFdg)} className={`card flex items-center gap-2 ${fdg.includes(id) ? 'ring-2 ring-sky-400' : ''}`}><Face id={id} /><span className="truncate">{byId(id)?.full_name}</span></button>)}</div>
      <p className="text-sm">Group size: {fdg.length}</p></div>
    <div className="card space-y-2"><select className="inp" value={mode} onChange={e => setMode(e.target.value as Mode)}><option value="random">Pure Random</option><option value="balanced">Balanced Random (default)</option><option value="rotation">Maximum Rotation</option></select>
      {mode !== 'random' && <select className="inp" value={win} onChange={e => setWin(+e.target.value)}><option value={5}>Last 5 matches</option><option value={10}>Last 10 matches</option><option value={20}>Last 20 matches</option><option value={0}>All matches</option></select>}
      {sel.length % 2 === 1 && <select className="inp" value={odd} onChange={e => setOdd(e.target.value as any)}><option value="substitute">Keep one player as substitute</option><option value="extra">One team gets an extra player</option></select>}</div>
    {err && <p className="text-red-400 text-sm">{err}</p>}
    <div className="flex gap-2"><button className="btn2" onClick={() => setStep('pick')}>Back</button><button className="btn flex-1" disabled={busy} onClick={() => generate()}>{busy ? 'Generating…' : 'Generate teams'}</button></div></div>)

  const Team = ({ t }: { t: 'A' | 'B' }) => <div className="card space-y-2"><h3 className="font-bold">Team {t} <span className="text-slate-400 text-sm">({L[t].length})</span></h3>
    {L[t].map(id => <button key={id} onClick={() => press(id)} className={`flex items-center gap-2 w-full p-1 rounded-lg ${tap === id ? 'bg-lime-400/20 ring-1 ring-lime-400' : ''}`}><Face id={id} /><span className="flex-1 text-left">{byId(id)?.full_name}</span>{caps[t] === id && <span className="text-xs bg-lime-400 text-slate-900 rounded px-1">C</span>}</button>)}</div>
  return (<div className="space-y-3">
    <div className="grid grid-cols-2 gap-2"><Team t="A" /><Team t="B" /></div>
    {L.S.length > 0 && <div className="card"><p className="text-sm text-slate-400">Substitute</p>{L.S.map(id => <button key={id} onClick={() => press(id)} className={`flex items-center gap-2 p-1 rounded-lg ${tap === id ? 'ring-1 ring-lime-400' : ''}`}><Face id={id} />{byId(id)?.full_name}</button>)}</div>}
    <p className="text-xs text-slate-400">Tap one player, then another on the other team to swap. {capMode && 'Captain mode: tap a player to make captain.'}</p>
    <div className="grid grid-cols-2 gap-2"><button className="btn2" onClick={() => generate(true)}>Shuffle again</button><button className="btn2" disabled={!tap || where(tap) === 'S'} onClick={moveTapped}>Move to other team</button>
      <button className="btn2" onClick={() => setCaps({ A: L.A[randInt(L.A.length)], B: L.B[randInt(L.B.length)] })}>Random captains</button><button className={`btn2 ${capMode ? 'ring-2 ring-lime-400' : ''}`} onClick={() => setCapMode(!capMode)}>Pick captains</button></div>
    <div className="card text-sm">Organizer only: repeated pairs {sc.repeated} · new pairs {sc.fresh} · score {sc.score.toFixed(2)}</div>
    <Toss gid={gid} onDone={setToss} />
    {err && <p className="text-red-400 text-sm">{err}</p>}
    <div className="flex gap-2"><button className="btn2" onClick={() => setStep('setup')}>Back</button><button className="btn flex-1" disabled={busy || !L.A.length || !L.B.length} onClick={() => setOpen(true)}>Confirm teams</button></div>
    {open && <div className="fixed inset-0 bg-black/70 grid place-items-center z-10 p-4"><div className="card space-y-3"><p>Save these teams to match history?{!toss?.decision && ' (No toss result recorded.)'}</p><div className="flex gap-2"><button className="btn2 flex-1" onClick={() => setOpen(false)}>Cancel</button><button className="btn flex-1" disabled={busy} onClick={confirmSave}>{busy ? 'Saving…' : 'Save match'}</button></div></div></div>}
  </div>)
}
