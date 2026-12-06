import { useEffect, useState } from 'react'
import { sb, msg } from '../lib/supabase'
import { usePlayers } from '../lib/usePlayers'
import Share from '../components/Share'

const fmt = (d: string) => new Date(d).toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' })

function Detail({ m, canEdit, name, photo, onClose, onChanged }: any) {
  const rows = m.match_players as any[]
  const [L, setL] = useState({ A: rows.filter(r => r.team === 'A').map(r => r.player_id), B: rows.filter(r => r.team === 'B').map(r => r.player_id), S: rows.filter(r => r.is_substitute).map(r => r.player_id) })
  const [caps, setCaps] = useState<any>({ A: rows.find(r => r.team === 'A' && r.is_captain)?.player_id, B: rows.find(r => r.team === 'B' && r.is_captain)?.player_id })
  const [t, setT] = useState({ toss_winner: m.toss_winner || '', toss_result: m.toss_result || '', toss_decision: m.toss_decision || '' })
  const [tap, setTap] = useState<string | null>(null), [capMode, setCapMode] = useState(false), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const where = (id: string) => (L.A.includes(id) ? 'A' : L.B.includes(id) ? 'B' : 'S') as 'A' | 'B' | 'S'
  function press(id: string) {
    if (!canEdit) return
    if (capMode) { const w = where(id); if (w !== 'S') setCaps({ ...caps, [w]: id }); return }
    if (!tap || tap === id) return setTap(tap === id ? null : id)
    const a = where(tap), b = where(id); if (a === b) return setTap(id)
    const n = { A: [...L.A], B: [...L.B], S: [...L.S] }; n[a][n[a].indexOf(tap)] = id; n[b][n[b].indexOf(id)] = tap
    setL(n); setTap(null); setCaps({ A: n.A.includes(caps.A) ? caps.A : undefined, B: n.B.includes(caps.B) ? caps.B : undefined })
  }
  function move() { if (!tap) return; const a = where(tap); if (a === 'S') return; const to = a === 'A' ? 'B' : 'A'; setL({ ...L, [a]: L[a].filter(x => x !== tap), [to]: [...L[to], tap] }); setTap(null) }
  async function save() {
    if (busy) return; setBusy(true); setErr('')
    const players = [...L.A.map(id => ({ player_id: id, team: 'A', is_captain: caps.A === id })), ...L.B.map(id => ({ player_id: id, team: 'B', is_captain: caps.B === id })), ...L.S.map(id => ({ player_id: id, team: null, is_substitute: true }))]
    const { error } = await sb.rpc('update_match', { p_match: m.id, p_data: t, p_players: players })
    setBusy(false); if (error) return setErr(msg(error)); onChanged(); onClose()
  }
  async function del() {
    if (busy || !confirm('Delete this match permanently? Pairing history will be recalculated.')) return
    setBusy(true); const { error } = await sb.from('matches').delete().eq('id', m.id)
    if (error) { setBusy(false); return setErr(msg(error)) }
    await sb.from('activity_logs').insert({ group_id: m.group_id, user_id: (await sb.auth.getUser()).data.user?.id, action: 'match_deleted', entity_type: 'match', entity_id: m.id })
    onChanged(); onClose()
  }
  const Col = ({ k }: { k: 'A' | 'B' | 'S' }) => <div className="card space-y-1"><h3 className="font-bold">{k === 'S' ? 'Substitute' : 'Team ' + k}</h3>
    {L[k].map(id => <button key={id} onClick={() => press(id)} className={`flex w-full text-left p-1 rounded-lg ${tap === id ? 'ring-1 ring-lime-400' : ''}`}><span className="flex-1">{name(id)}</span>{caps[k] === id && <span className="text-xs bg-lime-400 text-slate-900 rounded px-1">C</span>}</button>)}</div>
  const sel = (key: string, opts: string[][]) => <select disabled={!canEdit} className="inp" value={(t as any)[key]} onChange={e => setT({ ...t, [key]: e.target.value })}>{opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
  return (<div className="space-y-3"><button className="btn2" onClick={onClose}>← Back</button>
    <h2 className="font-bold text-lg">{fmt(m.match_date)}</h2>
    <div className="grid grid-cols-2 gap-2"><Col k="A" /><Col k="B" /></div>{L.S.length > 0 && <Col k="S" />}
    <div className="card space-y-2"><p className="text-sm text-slate-400">Toss (Team A = Heads)</p>
      {sel('toss_winner', [['', 'No toss'], ['A', 'Team A won'], ['B', 'Team B won']])}{sel('toss_result', [['', 'Result'], ['heads', 'Heads'], ['tails', 'Tails']])}{sel('toss_decision', [['', 'Decision'], ['bat', 'Bat'], ['bowl', 'Bowl']])}</div>
    <Share date={new Date(m.match_date)} A={L.A.map(i => ({ name: name(i), photo: photo(i), captain: caps.A === i }))} B={L.B.map(i => ({ name: name(i), photo: photo(i), captain: caps.B === i }))} S={L.S.map(i => ({ name: name(i), photo: photo(i) }))} toss={t.toss_winner ? { winner: t.toss_winner, decision: t.toss_decision } : null} />
    {canEdit && <><p className="text-xs text-slate-400">Tap two players on different teams to swap.</p>
      <div className="grid grid-cols-2 gap-2"><button className="btn2" disabled={!tap} onClick={move}>Move to other team</button><button className={`btn2 ${capMode ? 'ring-2 ring-lime-400' : ''}`} onClick={() => setCapMode(!capMode)}>Pick captains</button></div>
      {err && <p className="text-red-400 text-sm">{err}</p>}
      <div className="flex gap-2"><button className="btn2 flex-1" disabled={busy} onClick={del}>Delete match</button><button className="btn flex-1" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save changes'}</button></div></>}
  </div>)
}

function Stats({ gid, list, name }: any) {
  const [d, setD] = useState<any>(null), [open, setOpen] = useState(''), [err, setErr] = useState('')
  useEffect(() => { (async () => {
    const [a, b, c] = await Promise.all([sb.from('match_players').select('player_id,match_id').eq('group_id', gid), sb.from('matches').select('id,match_date').eq('group_id', gid).eq('status', 'confirmed'), sb.from('pairing_history').select('*').eq('group_id', gid)])
    if (a.error || b.error || c.error) return setErr(msg(a.error || b.error || c.error))
    setD({ mp: a.data, dates: Object.fromEntries((b.data || []).map((x: any) => [x.id, x.match_date])), pairs: c.data }) })() }, [gid])
  if (err) return <p className="text-red-400">{err}</p>; if (!d) return <p className="text-slate-400">Loading…</p>
  const rows = list.map((p: any) => { const mine = d.mp.filter((r: any) => r.player_id === p.id && d.dates[r.match_id]).map((r: any) => d.dates[r.match_id]).sort().reverse()
    return { p, n: mine.length, last: mine[0], recent: mine.slice(0, 5), mates: d.pairs.filter((x: any) => x.player1 === p.id || x.player2 === p.id).map((x: any) => ({ id: x.player1 === p.id ? x.player2 : x.player1, n: x.same_team })).filter((x: any) => x.n > 0).sort((a: any, b: any) => b.n - a.n).slice(0, 5) } })
  return <div className="space-y-2">{rows.map(({ p, n, last, recent, mates }: any) => <div key={p.id} className="card"><button className="w-full flex text-left" onClick={() => setOpen(open === p.id ? '' : p.id)}><span className="flex-1">{p.full_name}{!p.is_active && <span className="text-xs text-slate-500"> (inactive)</span>}</span><span className="text-slate-400 text-sm">{n} matches{last ? ' · ' + fmt(last) : ''}</span></button>
    {open === p.id && <div className="text-sm mt-2 space-y-1"><p className="text-slate-400">Frequent teammates</p>{mates.length ? mates.map((x: any) => <p key={x.id}>{name(x.id)} · {x.n}×</p>) : <p>None yet</p>}<p className="text-slate-400 pt-1">Recent matches</p><p>{recent.length ? recent.map(fmt).join(', ') : 'None yet'}</p></div>}</div>)}</div>
}

export default function History({ gid, role }: { gid: string; role: string }) {
  const canEdit = role === 'owner' || role === 'organizer'
  const { list, urls } = usePlayers(gid); const photo = (id: string) => urls[list.find(p => p.id === id)?.photo_url]; const name = (id: string) => list.find(p => p.id === id)?.full_name || 'Unknown'
  const [view, setView] = useState<'matches' | 'stats'>('matches'), [ms, setMs] = useState<any[]>([]), [more, setMore] = useState(false), [pf, setPf] = useState(''), [df, setDf] = useState('')
  const [open, setOpen] = useState<any>(null), [err, setErr] = useState(''), [loading, setLoading] = useState(true)
  async function load(from = 0) {
    setLoading(true); setErr('')
    let q = sb.from('matches').select('*, match_players(player_id,team,is_substitute,is_captain)').eq('group_id', gid).eq('status', 'confirmed').order('match_date', { ascending: false })
    if (pf) { const { data } = await sb.from('match_players').select('match_id').eq('group_id', gid).eq('player_id', pf); q = q.in('id', (data || []).map((x: any) => x.match_id)) }
    if (df) { const s = new Date(df + 'T00:00:00'), e = new Date(s.getTime() + 864e5); q = q.gte('match_date', s.toISOString()).lt('match_date', e.toISOString()) }
    const { data, error } = await q.range(from, from + 9); setLoading(false)
    if (error) return setErr(msg(error))
    setMs(from ? [...ms, ...(data || [])] : data || []); setMore((data || []).length === 10)
  }
  useEffect(() => { load(); const ch = sb.channel('hist-' + gid).on('postgres_changes', { event: '*', schema: 'public', table: 'matches', filter: `group_id=eq.${gid}` }, () => load()).subscribe(); return () => { sb.removeChannel(ch) } }, [gid, pf, df])
  if (open) return <Detail m={open} canEdit={canEdit} name={name} photo={photo} onClose={() => setOpen(null)} onChanged={() => load()} />
  return (<div className="space-y-3">
    <div className="grid grid-cols-2 gap-2"><button className={view === 'matches' ? 'btn' : 'btn2'} onClick={() => setView('matches')}>Matches</button><button className={view === 'stats' ? 'btn' : 'btn2'} onClick={() => setView('stats')}>Player stats</button></div>
    {view === 'stats' ? <Stats gid={gid} list={list} name={name} /> : <>
      <div className="flex gap-2"><select className="inp" value={pf} onChange={e => setPf(e.target.value)}><option value="">All players</option>{list.map(p => <option key={p.id} value={p.id}>{p.full_name}</option>)}</select><input className="inp" type="date" value={df} onChange={e => setDf(e.target.value)} /></div>
      {err && <p className="text-red-400 text-sm">{err}</p>}
      {ms.map(m => { const T = (k: string) => m.match_players.filter((r: any) => r.team === k).map((r: any) => name(r.player_id) + (r.is_captain ? ' (C)' : '')).join(', ')
        return <button key={m.id} onClick={() => setOpen(m)} className="card w-full text-left space-y-1"><p className="font-semibold">{fmt(m.match_date)} · {m.match_players.length} players</p><p className="text-sm"><b>A:</b> {T('A')}</p><p className="text-sm"><b>B:</b> {T('B')}</p>
          {m.toss_winner && <p className="text-xs text-lime-300">Team {m.toss_winner} won the toss{m.toss_decision ? ` and elected to ${m.toss_decision}` : ''}</p>}</button> })}
      {loading && <p className="text-slate-400 text-center">Loading…</p>}{!loading && !ms.length && <p className="text-slate-400 text-center">No matches found.</p>}
      {more && !loading && <button className="btn2 w-full" onClick={() => load(ms.length)}>Load more</button>}</>}
  </div>)
}
