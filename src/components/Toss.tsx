import { useState } from 'react'
import { sb, msg } from '../lib/supabase'
import { randInt } from '../lib/teams'

// Team A = Heads, Team B = Tails. Result is secure-random and independent of any past toss.
export default function Toss({ gid, standalone, onDone }: { gid: string; standalone?: boolean; onDone?: (t: any) => void }) {
  const [angle, setAngle] = useState(0), [res, setRes] = useState<string | null>(null), [flip, setFlip] = useState(false)
  const [decision, setDecision] = useState<string | null>(null), [saved, setSaved] = useState(false), [err, setErr] = useState('')
  const winner = res === 'heads' ? 'A' : 'B'
  function toss() {
    if (flip) return
    const r = randInt(2) === 0 ? 'heads' : 'tails'
    setFlip(true); setRes(null); setDecision(null); setSaved(false); onDone?.(null)
    setAngle(a => Math.ceil(a / 360) * 360 + 1080 + (r === 'tails' ? 180 : 0))
    setTimeout(() => { setRes(r); setFlip(false) }, 1100)
  }
  const face = 'absolute inset-0 rounded-full grid place-items-center text-xl font-bold [backface-visibility:hidden]'
  return (<div className="card space-y-3 text-center">
    <p className="text-sm text-slate-400">Team A = Heads · Team B = Tails</p>
    <div style={{ perspective: 600 }} className="mx-auto w-32 h-32">
      <div className="relative w-full h-full" style={{ transformStyle: 'preserve-3d', transform: `rotateY(${angle}deg)`, transition: 'transform 1.1s ease-out' }}>
        <div className={`${face} bg-lime-400 text-slate-900`}>HEADS</div>
        <div className={`${face} bg-sky-400 text-slate-900`} style={{ transform: 'rotateY(180deg)' }}>TAILS</div>
      </div></div>
    <button className="btn w-full" disabled={flip} onClick={toss}>{flip ? 'Tossing…' : res ? 'Toss again' : 'Toss'}</button>
    {res && <><p className="font-semibold">Team {winner} won the toss ({res}).</p>
      {!decision ? <div className="flex gap-2"><button className="btn2 flex-1" onClick={() => { setDecision('bat'); onDone?.({ winner, result: res, decision: 'bat' }) }}>Bat</button><button className="btn2 flex-1" onClick={() => { setDecision('bowl'); onDone?.({ winner, result: res, decision: 'bowl' }) }}>Bowl</button></div>
        : <p className="text-lime-300">Team {winner} elected to {decision}.</p>}</>}
    {standalone && res && decision && <button className="btn2 w-full" disabled={saved} onClick={async () => {
      const { data: u } = await sb.auth.getUser()
      const { error } = await sb.from('toss_history').insert({ group_id: gid, team_a_side: 'heads', toss_result: res, winner, decision, created_by: u.user?.id })
      error ? setErr(msg(error)) : setSaved(true) }}>{saved ? 'Saved ✓' : 'Save to toss history'}</button>}
    {err && <p className="text-red-400 text-sm">{err}</p>}
  </div>)
}
