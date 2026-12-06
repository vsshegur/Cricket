import { useEffect, useState } from 'react'
import { Camera, Search } from 'lucide-react'
import { sb, msg } from '../lib/supabase'

async function resize(file: File): Promise<Blob> {
  const img = await createImageBitmap(file), s = Math.min(1, 512 / Math.max(img.width, img.height))
  const c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s)
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
  return new Promise((res, rej) => c.toBlob(b => b ? res(b) : rej(new Error('Image failed')), 'image/jpeg', 0.8))
}

export default function Players({ gid, role }: { gid: string; role: string }) {
  const canEdit = role === 'owner' || role === 'organizer'
  const [list, setList] = useState<any[]>([]); const [urls, setUrls] = useState<Record<string, string>>({})
  const [q, setQ] = useState(''); const [show, setShow] = useState<'active' | 'inactive'>('active')
  const [edit, setEdit] = useState<any>(null); const [busy, setBusy] = useState(false); const [err, setErr] = useState('')

  async function load() {
    const { data, error } = await sb.from('players').select('*').eq('group_id', gid).order('full_name')
    if (error) return setErr(msg(error))
    setList(data || [])
    const paths = (data || []).map((p: any) => p.photo_url).filter(Boolean)
    if (paths.length) { const { data: s } = await sb.storage.from('player-photos').createSignedUrls(paths, 3600); const m: any = {}; s?.forEach((x: any) => { if (x.signedUrl) m[x.path] = x.signedUrl }); setUrls(m) }
  }
  useEffect(() => { load(); const ch = sb.channel('players-' + gid).on('postgres_changes', { event: '*', schema: 'public', table: 'players', filter: `group_id=eq.${gid}` }, load).subscribe(); return () => { sb.removeChannel(ch) } }, [gid])

  async function save(file?: File | null) {
    if (busy || !edit.full_name?.trim()) return
    setBusy(true); setErr('')
    try {
      let photo_url = edit.photo_url || null
      if (file) { const path = `${gid}/${crypto.randomUUID()}.jpg`; const { error } = await sb.storage.from('player-photos').upload(path, await resize(file), { contentType: 'image/jpeg' }); if (error) throw error; photo_url = path }
      const row = { full_name: edit.full_name.trim(), nickname: edit.nickname || null, phone: edit.phone || null, notes: edit.notes || null, is_guest: !!edit.is_guest, photo_url, updated_at: new Date().toISOString() }
      const { error } = edit.id ? await sb.from('players').update(row).eq('id', edit.id) : await sb.from('players').insert({ ...row, group_id: gid })
      if (error) throw error
      setEdit(null); load()
    } catch (e) { setErr(msg(e)) } finally { setBusy(false) }
  }
  async function toggle(p: any) { const { error } = await sb.from('players').update({ is_active: !p.is_active }).eq('id', p.id); if (error) setErr(msg(error)) }

  const shown = list.filter(p => (show === 'active') === p.is_active && (p.full_name + (p.nickname || '')).toLowerCase().includes(q.toLowerCase()))
  return (<div className="space-y-3">
    <div className="flex gap-2"><div className="relative flex-1"><Search size={16} className="absolute left-3 top-4 text-slate-500" /><input className="inp !pl-9" placeholder="Search players" value={q} onChange={e => setQ(e.target.value)} /></div>
      <select className="inp !w-auto" value={show} onChange={e => setShow(e.target.value as any)}><option value="active">Active</option><option value="inactive">Inactive</option></select></div>
    {canEdit && <button className="btn w-full" onClick={() => setEdit({ full_name: '' })}>Add player</button>}
    {err && <p className="text-red-400 text-sm">{err}</p>}
    {shown.map(p => <div key={p.id} className="card flex items-center gap-3">
      {urls[p.photo_url] ? <img src={urls[p.photo_url]} loading="lazy" className="w-12 h-12 rounded-full object-cover" /> : <div className="w-12 h-12 rounded-full bg-slate-700 grid place-items-center">{p.full_name[0]}</div>}
      <div className="flex-1"><p className="font-semibold">{p.full_name}{p.is_guest && <span className="ml-2 text-xs text-amber-300">Guest</span>}</p>{p.nickname && <p className="text-sm text-slate-400">{p.nickname}</p>}</div>
      {canEdit && <><button className="btn2" onClick={() => setEdit(p)}>Edit</button><button className="btn2" onClick={() => toggle(p)}>{p.is_active ? 'Deactivate' : 'Reactivate'}</button></>}
    </div>)}
    {!shown.length && <p className="text-slate-400 text-center">No players here yet.</p>}
    {edit && <div className="fixed inset-0 bg-black/70 grid place-items-end sm:place-items-center z-10"><div className="card w-full max-w-md space-y-2">
      <h2 className="font-bold">{edit.id ? 'Edit player' : 'New player'}</h2>
      <input className="inp" placeholder="Full name" value={edit.full_name} onChange={e => setEdit({ ...edit, full_name: e.target.value })} />
      <input className="inp" placeholder="Nickname" value={edit.nickname || ''} onChange={e => setEdit({ ...edit, nickname: e.target.value })} />
      <input className="inp" placeholder="Phone (optional)" value={edit.phone || ''} onChange={e => setEdit({ ...edit, phone: e.target.value })} />
      <label className="btn2 flex items-center gap-2 justify-center"><Camera size={18} /> Photo<input type="file" accept="image/*" className="hidden" onChange={e => { const f = e.target.files?.[0] || null; setEdit({ ...edit, _file: f?.name, _obj: f }) }} /></label>
      {edit._file && <p className="text-xs text-lime-300">{edit._file} selected</p>}
      <label className="flex gap-2 items-center text-sm"><input type="checkbox" checked={!!edit.is_guest} onChange={e => setEdit({ ...edit, is_guest: e.target.checked })} /> Temporary guest (untick to make permanent)</label>
      {err && <p className="text-red-400 text-sm">{err}</p>}
      <div className="flex gap-2"><button className="btn2 flex-1" onClick={() => { setEdit(null); setErr('') }}>Cancel</button><button className="btn flex-1" disabled={busy} onClick={() => save(edit._obj)}>{busy ? 'Saving…' : 'Save'}</button></div>
    </div></div>}
  </div>)
}
