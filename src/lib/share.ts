// Public announcement builders. Deliberately take NO distribution-group or balance-score data.
export interface SP { name: string; photo?: string; captain?: boolean }
export interface Toss { winner?: string; decision?: string }
const dstr = (d: Date) => d.toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' })
const tossLine = (t?: Toss | null) => t?.winner ? `Team ${t.winner} won the toss${t.decision ? ` and elected to ${t.decision}` : ''}.` : ''

export function buildText(date: Date, A: SP[], B: SP[], S: SP[], toss?: Toss | null) {
  const list = (t: SP[]) => t.map((p, i) => `${i + 1}. ${p.name}${p.captain ? ' (C)' : ''}`).join('\n')
  let s = `🏏 WEEKLY CRICKET MATCH\n\n📅 Date: ${dstr(date)}\n\n🟢 TEAM A\n\n${list(A)}\n\n🔵 TEAM B\n\n${list(B)}`
  if (S.length) s += `\n\n🔁 SUBSTITUTE\n${S.map(p => p.name).join(', ')}`
  if (tossLine(toss)) s += `\n\n🪙 TOSS\n${tossLine(toss)}`
  return s
}

const load = (u?: string) => new Promise<HTMLImageElement | null>(r => { if (!u) return r(null); const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => r(i); i.onerror = () => r(null); i.src = u })

export async function buildImage(date: Date, A: SP[], B: SP[], S: SP[], toss?: Toss | null): Promise<Blob> {
  const W = 1080, rows = Math.max(A.length, B.length), H = 330 + rows * 88 + (S.length ? 80 : 0) + (tossLine(toss) ? 110 : 40)
  const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d')!
  const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#0b1220'); g.addColorStop(1, '#13233a'); x.fillStyle = g; x.fillRect(0, 0, W, H)
  x.fillStyle = '#a3e635'; x.fillRect(0, 0, W, 10)
  x.textAlign = 'center'; x.fillStyle = '#fff'; x.font = 'bold 56px system-ui,sans-serif'; x.fillText('🏏 WEEKLY CRICKET', W / 2, 100)
  x.fillStyle = '#94a3b8'; x.font = '34px system-ui,sans-serif'; x.fillText(dstr(date), W / 2, 154)
  const all = await Promise.all([...A, ...B, ...S].map(p => load(p.photo))); const imgs = new Map([...A, ...B, ...S].map((p, i) => [p, all[i]]))
  const col = async (t: SP[], left: number, title: string, color: string) => {
    x.textAlign = 'left'; x.fillStyle = color; x.font = 'bold 40px system-ui,sans-serif'; x.fillText(title, left, 230)
    t.forEach((p, i) => {
      const y = 262 + i * 88, im = imgs.get(p)
      x.save(); x.beginPath(); x.arc(left + 30, y + 30, 30, 0, 7); x.clip()
      if (im) { const s = Math.min(im.width, im.height); x.drawImage(im, (im.width - s) / 2, (im.height - s) / 2, s, s, left, y, 60, 60) } else { x.fillStyle = '#334155'; x.fillRect(left, y, 60, 60); x.fillStyle = '#fff'; x.font = 'bold 30px system-ui'; x.textAlign = 'center'; x.fillText(p.name[0]?.toUpperCase() || '?', left + 30, y + 42); x.textAlign = 'left' }
      x.restore(); x.fillStyle = '#fff'; x.font = '32px system-ui,sans-serif'; x.fillText(p.name.slice(0, 18), left + 78, y + 42)
      if (p.captain) { x.fillStyle = '#a3e635'; x.font = 'bold 22px system-ui'; x.fillText('CAPTAIN', left + 78, y + 66) }
    })
  }
  await col(A, 50, 'TEAM A', '#a3e635'); await col(B, 570, 'TEAM B', '#38bdf8')
  let y = 262 + rows * 88 + 30; x.textAlign = 'center'
  if (S.length) { x.fillStyle = '#94a3b8'; x.font = '28px system-ui'; x.fillText('Substitute: ' + S.map(p => p.name).join(', '), W / 2, y); y += 70 }
  if (tossLine(toss)) { x.fillStyle = '#fbbf24'; x.font = 'bold 34px system-ui'; x.fillText('🪙 ' + tossLine(toss), W / 2, y + 20) }
  return new Promise((res, rej) => c.toBlob(b => b ? res(b) : rej(new Error('Image failed')), 'image/png'))
}
