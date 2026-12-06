import { useState } from 'react'
import { buildText, buildImage, SP, Toss } from '../lib/share'

export default function Share({ date, A, B, S = [], toss }: { date: Date; A: SP[]; B: SP[]; S?: SP[]; toss?: Toss | null }) {
  const [note, setNote] = useState(''), [busy, setBusy] = useState(false)
  const text = buildText(date, A, B, S, toss)
  const wrap = async (fn: () => Promise<any>) => { if (busy) return; setBusy(true); setNote(''); try { await fn() } catch (e: any) { if (e?.name !== 'AbortError') setNote('Could not complete that action.') } finally { setBusy(false) } }
  const share = () => wrap(async () => {
    const file = new File([await buildImage(date, A, B, S, toss)], 'teams.png', { type: 'image/png' })
    if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], text })
    else if (navigator.share) await navigator.share({ text })
    else window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank')
  })
  const download = () => wrap(async () => { const u = URL.createObjectURL(await buildImage(date, A, B, S, toss)); const a = document.createElement('a'); a.href = u; a.download = 'cricket-teams.png'; a.click(); URL.revokeObjectURL(u) })
  const copy = () => wrap(async () => { await navigator.clipboard.writeText(text); setNote('Copied to clipboard.') })
  return (<div className="card space-y-2"><h3 className="font-bold">Share teams</h3>
    <pre className="text-xs whitespace-pre-wrap text-slate-300">{text}</pre>
    <div className="grid grid-cols-2 gap-2"><button className="btn" disabled={busy} onClick={share}>Share</button>
      <a className="btn2 grid place-items-center" target="_blank" rel="noreferrer" href={'https://wa.me/?text=' + encodeURIComponent(text)}>WhatsApp text</a>
      <button className="btn2" onClick={copy}>Copy text</button><button className="btn2" disabled={busy} onClick={download}>Download image</button></div>
    {note && <p className="text-sm text-lime-300">{note}</p>}</div>)
}
