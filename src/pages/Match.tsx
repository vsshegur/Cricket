import { useState, useRef } from 'react'
import { api, msg } from '../lib/api'
import { usePlayers } from '../lib/usePlayers'
import { generateTeams, buildHistory, scoreTeams, randInt, Mode } from '../lib/teams'
import Toss from '../components/Toss'
import Share from '../components/Share'
import { exchangePlayers, movePlayer } from '../lib/roster.mjs'

export default function Match({ gid, role, onScore }: { gid: string; role: string; onScore: (id:string)=>void }) {
  const canEdit = role !== 'viewer'
  const saveId = useRef(crypto.randomUUID())
  const [savedId,setSavedId]=useState('')
  const { list, urls, reload } = usePlayers(gid)
  const [step, setStep] = useState<'purpose' | 'pick' | 'setup' | 'teams' | 'done'>('purpose')
  const [purpose,setPurpose]=useState<'teams'|'scorecard'>('scorecard')
  const [sel, setSel] = useState<string[]>([]), [fdg, setFdg] = useState<string[]>([]), [q, setQ] = useState(''), [guest, setGuest] = useState('')
  const [mode, setMode] = useState<Mode>('balanced'), [win, setWin] = useState(10), [odd, setOdd] = useState<'substitute' | 'extra' | 'common'>('substitute')
  const [L, setL] = useState<{ A: string[]; B: string[]; S: string[] }>({ A: [], B: [], S: [] }), [hist, setHist] = useState(new Map<string, number>())
  const [caps, setCaps] = useState<{ A?: string; B?: string }>({}), [tap, setTap] = useState<string | null>(null), [capMode, setCapMode] = useState(false)
  const [toss, setToss] = useState<any>(null), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const [open, setOpen] = useState(false)
  const [exchange,setExchange]=useState(false),[second,setSecond]=useState<string|null>(null),[editNote,setEditNote]=useState(''),[tossKey,setTossKey]=useState(0)
  const [previous,setPrevious]=useState<{roster:typeof L;captains:typeof caps}|null>(null)

  const byId = (id: string) => list.find(p => p.id === id)
  const toggle = (id: string, arr: string[], set: (v: string[]) => void) => set(arr.includes(id) ? arr.filter(x => x !== id) : [...arr, id])
  const where = (id: string) => (L.A.includes(id) ? 'A' : L.B.includes(id) ? 'B' : 'S') as 'A' | 'B' | 'S'
  const Face = ({ id }: { id: string }) => { const p = byId(id); return urls[p?.photo_url] ? <img src={urls[p.photo_url]} loading="lazy" className="w-9 h-9 rounded-full object-cover" /> : <span className="w-9 h-9 rounded-full bg-slate-700 grid place-items-center">{p?.full_name?.[0]}</span> }

  async function addGuest() {
    if (!guest.trim()) return
    try { const d = await api('POST', `/groups/${gid}/players`, { full_name: guest.trim(), is_guest: true }); setGuest(''); await reload(); setSel(s => [...s, d.id]) } catch (e) { setErr(msg(e)) }
  }
  async function generate(keepHist = false) {
    setBusy(true); setErr('')
    try {
      let h = hist
      if (!keepHist) {
        if (mode === 'random') h = new Map()
        else {
          const { matches } = await api('GET', `/groups/${gid}/matches?limit=${win || 1000}`)
          h = buildHistory(matches.map((x: any) => ({ teamA: x.match_players.filter((r: any) => (r.team === 'A'||r.team==='C') && !r.is_substitute).map((r: any) => r.player_id), teamB: x.match_players.filter((r: any) => (r.team === 'B'||r.team==='C') && !r.is_substitute).map((r: any) => r.player_id) })), Infinity)
        }
        setHist(h)
      }
      const r = generateTeams(sel, fdg.filter(x => sel.includes(x)), mode, h, odd)
      setL({ A: r.teamA, B: r.teamB, S: r.substitute ? [r.substitute] : [] }); setCaps({}); setTap(null); setSecond(null); setExchange(false); setCapMode(false); setPrevious(null);setEditNote('');setToss(null);setTossKey(k=>k+1); setStep('teams')
    } catch (e) { setErr(msg(e)) } finally { setBusy(false) }
  }
  function resetSelection(){setTap(null);setSecond(null)}
  function applyRoster(next:any,message:string){
    setPrevious({roster:L,captains:caps});setL(next.roster);setCaps(next.captains)
    resetSelection();setEditNote(message+(toss?' · Toss reset because teams changed.':''))
    setToss(null);setTossKey(k=>k+1)
  }
  function press(id: string) {
    if(busy||open)return
    if(capMode){const w=where(id);if(w!=='S')setCaps(c=>({...c,[w]:id}));return}
    if(!exchange)setExchange(true)
    if(tap===id){resetSelection();return}
    if(!tap||where(tap)===where(id)){setTap(id);setSecond(null);return}
    setSecond(second===id?null:id)
  }
  function confirmExchange(){
    if(!tap||!second||busy)return
    try{const next=exchangePlayers(L,caps,tap,second);applyRoster(next,(byId(tap)?.full_name||tap)+' ↔ '+(byId(second)?.full_name||second)+' exchanged.')}
    catch(e){setErr(msg(e))}
  }
  function moveTapped(){
    if(!tap||busy)return
    try{applyRoster(movePlayer(L,caps,tap,odd==='common'&&L.S.length>0),(byId(tap)?.full_name||tap)+' moved to the other team.')}
    catch(e){setErr(msg(e))}
  }
  function undoEdit(){
    if(!previous||busy)return
    setL(previous.roster);setCaps(previous.captains);setPrevious(null);resetSelection()
    setToss(null);setTossKey(k=>k+1);setEditNote('Last team change undone. Please conduct a fresh toss.')
  }
  async function confirmSave() {
    if (busy) return; setBusy(true); setErr('')
    const players = [...L.A.map(id => ({ player_id: id, team: 'A', is_captain: caps.A === id })), ...L.B.map(id => ({ player_id: id, team: 'B', is_captain: caps.B === id })), ...L.S.map(id => ({ player_id: id, team: odd==='common'?'C':null, is_substitute: odd!=='common' }))]
    try { const d=await api('POST', `/groups/${gid}/matches`, { id:saveId.current, purpose, match: { fdg: fdg.length, mode, window: win || null, score: scoreTeams(odd==='common'?[...L.A,...L.S]:L.A, odd==='common'?[...L.B,...L.S]:L.B, hist, mode).score, toss_winner: toss?.winner, toss_result: toss?.result, toss_decision: toss?.decision }, players }); setSavedId(d.id); setOpen(false); setStep('done') } catch (e) { setErr(msg(e)) } finally { setBusy(false) }
  }
  if (!canEdit) return <p className="card">Only registered players can create matches.</p>
  const sc = scoreTeams(odd==='common'?[...L.A,...L.S]:L.A, odd==='common'?[...L.B,...L.S]:L.B, hist, mode)

  const sp = (id: string, c?: string) => { const p = byId(id); return { name: p?.full_name || '?', photo: urls[p?.photo_url], captain: c === id } }
  if (step === 'done') return <div className="space-y-3"><div className="card text-center"><p className="text-xl">{purpose==='teams'?'Teams and toss saved ✓':'Match saved ✓'}</p>{purpose==='scorecard'&&<button className="btn w-full mt-3" onClick={()=>onScore(savedId)}>Start scoring</button>}</div><Share date={new Date()} A={[...L.A.map(i => sp(i, caps.A)),...(odd==='common'?L.S.map(i=>({...sp(i),name:sp(i).name+' (Common)'})):[])]} B={[...L.B.map(i => sp(i, caps.B)),...(odd==='common'?L.S.map(i=>({...sp(i),name:sp(i).name+' (Common)'})):[])]} S={odd==='common'?[]:L.S.map(i => sp(i))} toss={toss} /><div className="card"><button className="btn w-full" onClick={() => { saveId.current=crypto.randomUUID(); setStep('purpose'); setSel([]); setFdg([]); setToss(null) }}>New match</button></div></div>
  if(step==='purpose')return <div className="space-y-3"><h2 className="text-xl font-bold">What would you like to do?</h2><button className="card w-full text-left space-y-2" onClick={()=>{setPurpose('teams');setStep('pick')}}><b className="text-lg">Shuffle teams & toss only</b><p className="text-sm text-slate-300">Generate balanced teams, choose captains, toss, share and save team history. No scoring required.</p></button><button className="card w-full text-left space-y-2 ring-2 ring-lime-400" onClick={()=>{setPurpose('scorecard');setStep('pick')}}><b className="text-lg">Full match with scorecard</b><p className="text-sm text-slate-300">All team and toss features, plus ball-by-ball scoring, umpire transfer, live results and career statistics.</p></button></div>
  if (step === 'pick') {
    const act = list.filter(p => p.is_active && p.full_name.toLowerCase().includes(q.toLowerCase()))
    return (<div className="space-y-3">
      <button className="btn2 w-full text-left" onClick={()=>setStep('purpose')}>← {purpose==='teams'?'Teams & toss only':'Full match with scorecard'}</button><input className="inp" placeholder="Search players" value={q} onChange={e => setQ(e.target.value)} />
      <div className="flex gap-2"><button className="btn2 flex-1" onClick={() => setSel(act.map(p => p.id))}>Select all</button><button className="btn2 flex-1" onClick={() => setSel([])}>Clear all</button></div>
      <div className="flex gap-2"><input className="inp" placeholder="Add guest for this match" value={guest} onChange={e => setGuest(e.target.value)} /><button className="btn2" onClick={addGuest}>Add</button></div>
      {err && <p className="text-red-400 text-sm">{err}</p>}
      <div className="grid grid-cols-2 gap-2">{act.map(p => <button key={p.id} onClick={() => toggle(p.id, sel, setSel)} className={`card flex items-center gap-2 text-left ${sel.includes(p.id) ? 'ring-2 ring-lime-400' : ''}`}><Face id={p.id} /><span className="truncate">{p.full_name}</span></button>)}</div>
      <div className="fixed bottom-20 inset-x-4 max-w-2xl mx-auto"><button className="btn w-full" disabled={sel.length < 4} onClick={() => setStep('setup')}>Selected players: {sel.length} · Continue</button></div>
    </div>)
  }
  if (step === 'setup') return (<div className="space-y-3">
    <div className="card space-y-2"><h2 className="font-bold">First Distribution Group</h2><p className="text-xs text-slate-400">Visible to the match creator. Tap players to include. These are spread evenly across both teams and never shown in announcements.</p>
      <div className="grid grid-cols-2 gap-2">{sel.map(id => <button key={id} onClick={() => toggle(id, fdg, setFdg)} className={`card flex items-center gap-2 ${fdg.includes(id) ? 'ring-2 ring-sky-400' : ''}`}><Face id={id} /><span className="truncate">{byId(id)?.full_name}</span></button>)}</div>
      <p className="text-sm">Group size: {fdg.length}</p></div>
    <div className="card space-y-2"><select className="inp" value={mode} onChange={e => setMode(e.target.value as Mode)}><option value="random">Pure Random</option><option value="balanced">Balanced Random (default)</option><option value="rotation">Maximum Rotation</option></select>
      {mode !== 'random' && <select className="inp" value={win} onChange={e => setWin(+e.target.value)}><option value={5}>Last 5 matches</option><option value={10}>Last 10 matches</option><option value={20}>Last 20 matches</option><option value={0}>All matches</option></select>}
      {sel.length % 2 === 1 && <select className="inp" value={odd} onChange={e => setOdd(e.target.value as any)}><option value="substitute">Keep one player as substitute</option><option value="extra">One team gets an extra player</option><option value="common">Common player (bats for both teams)</option></select>}</div>
    {err && <p className="text-red-400 text-sm">{err}</p>}
    <div className="flex gap-2"><button className="btn2" onClick={() => setStep('pick')}>Back</button><button className="btn flex-1" disabled={busy} onClick={() => generate()}>{busy ? 'Generating…' : 'Generate teams'}</button></div></div>)

  const Team = ({ t }: { t: 'A' | 'B' }) => <div className="card space-y-2"><h3 className="font-bold">Team {t} <span className="text-slate-400 text-sm">({L[t].length+(odd==='common'?L.S.length:0)})</span></h3>
    {L[t].map(id => <button key={id} onClick={() => press(id)} aria-pressed={tap===id||second===id} className={`flex items-center gap-2 w-full min-h-[48px] p-1 rounded-lg ${tap===id?'bg-lime-400/20 ring-2 ring-lime-400':second===id?'bg-sky-400/20 ring-2 ring-sky-400':exchange&&tap&&where(tap)!==t?'ring-1 ring-slate-500':''}`}><Face id={id} /><span className="flex-1 min-w-0 text-left break-words">{byId(id)?.full_name}</span>{(tap===id||second===id)&&<span className="text-xs font-bold">{tap===id?'1':'2'}</span>}{caps[t] === id && <span className="text-xs bg-lime-400 text-slate-900 rounded px-1">C</span>}</button>)}</div>
  return (<div className="space-y-3">
    <div className="card space-y-2"><div className="flex flex-wrap items-center gap-2"><h2 className="font-bold flex-1">Adjust shuffled teams</h2><button className={exchange?'btn':'btn2'} aria-pressed={exchange} onClick={()=>{setExchange(!exchange);setCapMode(false);resetSelection();setEditNote('')}}>{exchange?'Finish exchange mode':'⇄ Exchange players'}</button></div><p className="text-sm text-slate-300">{capMode?'Tap a player to appoint captain.':exchange?(tap?(second?'Review the selected pair and confirm Exchange.':'Select a player in another team or the common/substitute slot.'):'Select the first player to exchange.'):'Tap any player or use Exchange players to swap two people without shuffling again.'}</p>{editNote&&<p role="status" className="text-sm text-lime-300">{editNote}</p>}{previous&&<button className="btn2 w-full" onClick={undoEdit}>↶ Undo last team change</button>}</div>
    <div className="grid grid-cols-2 gap-2"><Team t="A" /><Team t="B" /></div>
    {L.S.length > 0 && <div className="card"><p className="text-sm text-slate-400">{odd==='common'?'Common player · bats for both teams (no bowling or credited fielding)':'Substitute'}</p>{L.S.map(id => <button key={id} onClick={() => press(id)} aria-pressed={tap===id||second===id} className={`flex items-center gap-2 min-h-[48px] p-1 rounded-lg ${tap===id?'ring-2 ring-lime-400':second===id?'ring-2 ring-sky-400':''}`}><Face id={id} />{byId(id)?.full_name}{(tap===id||second===id)&&<span className="font-bold text-xs">{tap===id?'1':'2'}</span>}</button>)}</div>}
    {exchange&&tap&&<div className="card space-y-2" aria-live="polite"><p className="text-sm">Selected: <b>{byId(tap)?.full_name||tap}</b>{second&&<> ↔ <b>{byId(second)?.full_name||second}</b></>}</p><div className="flex gap-2"><button className="btn flex-1" disabled={!second||busy} onClick={confirmExchange}>⇄ Confirm exchange</button><button className="btn2" onClick={resetSelection}>Clear</button></div><p className="text-xs text-slate-400">Team sizes stay unchanged. Any captain who leaves their team must be reselected.</p></div>}
    <div className="grid grid-cols-2 gap-2"><button className="btn2" onClick={() => generate(true)}>Shuffle again</button><button className="btn2" disabled={!tap || !!second || capMode || busy || where(tap) === 'S'||(odd==='common'&&L.S.length>0)||L[where(tap)].length<=2} onClick={moveTapped}>Move to other team</button>
      <button className="btn2" disabled={!L.A.length||!L.B.length} onClick={() => setCaps({ A: L.A[randInt(L.A.length)], B: L.B[randInt(L.B.length)] })}>Random captains</button><button className={`btn2 ${capMode ? 'ring-2 ring-lime-400' : ''}`} onClick={() => {setCapMode(!capMode);setExchange(false);resetSelection()}}>Pick captains</button></div>
    <div className="card text-sm">Team balance: repeated pairs {sc.repeated} · new pairs {sc.fresh} · score {sc.score.toFixed(2)}</div>
    <Toss key={tossKey} gid={gid} onDone={setToss} />
    {err && <p className="text-red-400 text-sm">{err}</p>}
    <div className="flex gap-2"><button className="btn2" onClick={() => setStep('setup')}>Back</button><button className="btn flex-1" disabled={busy || !!second || L.A.length < 2 || L.B.length < 2} onClick={() => setOpen(true)}>Confirm teams</button></div>
    {open && <div className="fixed inset-0 bg-black/70 grid place-items-center z-10 p-4"><div className="card space-y-3"><p>{purpose==='teams'?'Save teams and toss without scoring?':'Save these teams and prepare a scorecard?'}{!toss?.decision && ' (No toss result recorded.)'}</p><div className="flex gap-2"><button className="btn2 flex-1" onClick={() => setOpen(false)}>Cancel</button><button className="btn flex-1" disabled={busy} onClick={confirmSave}>{busy ? 'Saving…' : 'Save match'}</button></div></div></div>}
  </div>)
}
