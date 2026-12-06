import { useEffect, useState } from 'react'
import { api, msg, poll } from '../lib/api'

export default function Group({ gid, role, onChanged, setGid }: any) {
  const [name, setName] = useState(''), [members, setMembers] = useState<any[]>([]), [invs, setInvs] = useState<any[]>([])
  const [players,setPlayers]=useState<any[]>([]),[email,setEmail]=useState(''),[pid,setPid]=useState('')
  const [r, setR] = useState('player'), [link, setLink] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const owner = role === 'owner'
  async function load() {
    if (!gid) return
    try { setMembers((await api('GET', `/groups/${gid}/members`)).members); if (owner) {setInvs((await api('GET', `/groups/${gid}/invites`)).invites);setPlayers((await api('GET', `/groups/${gid}/players`)).players)} } catch (e) { setErr(msg(e)) }
  }
  useEffect(() => { load(); return poll(load) }, [gid, role])
  const run = async (fn: () => Promise<any>) => { if (busy) return; setBusy(true); setErr(''); try { const d = await fn(); await load(); return d } catch (e) { setErr(msg(e)) } finally { setBusy(false) } }
  const status = (i: any) => i.used_at ? 'Used' : i.revoked_at ? 'Revoked' : i.expires_at < Date.now() ? 'Expired' : 'Pending'
  return (<div className="space-y-4">
    {err && <p className="text-red-400 text-sm">{err}</p>}
    <div className="card space-y-2"><h2 className="font-bold">Create a new group</h2>
      <input className="inp" placeholder="Group name" value={name} onChange={e => setName(e.target.value)} />
      <button className="btn w-full" disabled={!name.trim() || busy} onClick={async () => { const d = await run(() => api('POST', '/groups', { name })); if (d) { setName(''); await onChanged(); setGid(d.id) } }}>Create group</button></div>
    {gid && <div className="card space-y-2"><h2 className="font-bold">Members</h2>
      {members.map(m => <div key={m.user_id} className="flex items-center gap-2 text-sm"><span className="flex-1 truncate">{m.display_name}<br /><span className="text-slate-400">{m.email}</span></span>
        {owner && m.role !== 'owner' ? <><select className="inp !w-auto" value={m.role} onChange={e => run(() => api('PATCH', `/groups/${gid}/member-role/${m.user_id}`, { role: e.target.value }))}><option value="player">Player</option><option value="organizer">Organizer</option><option value="viewer">Viewer</option></select>
          <button className="btn2" onClick={() => confirm('Remove this member? They lose access immediately.') && run(() => api('DELETE', `/groups/${gid}/members/${m.user_id}`))}>Remove</button></> : <span className="text-lime-300">{m.role}</span>}</div>)}</div>}
    {owner && <div className="card space-y-2"><h2 className="font-bold">Invite someone</h2>
      <p className="text-xs text-slate-400">Choose the existing player profile and verified email. The invitation works once, expires in 7 days, and is restricted to that email.</p>
      <select aria-label="Link existing player" className="inp" value={pid} onChange={e=>{setPid(e.target.value);setEmail(players.find(p=>p.id===e.target.value)?.email||'')}}><option value="">No linked profile</option>{players.filter(p=>!p.linked_uid&&!p.is_guest).map(p=><option key={p.id} value={p.id}>{p.full_name}</option>)}</select><input type="email" className="inp" placeholder="Invited email address" value={email} onChange={e=>setEmail(e.target.value)}/><select className="inp" value={r} onChange={e => setR(e.target.value)}><option value="player">Player (can start and score matches)</option><option value="organizer">Organizer (can manage players)</option><option value="viewer">Viewer (read only)</option></select>
      <button className="btn w-full" disabled={busy||!email.trim()} onClick={async () => { const d = await run(() => api('POST', `/groups/${gid}/invites`, { role: r, email, player_id:pid||null })); if (d) setLink(`${location.origin}/?token=${d.token}`) }}>Create invitation link</button>
      {link && <div className="text-sm break-all space-y-2"><p>Send this link to them (shown only now):</p><p className="text-lime-300">{link}</p><button className="btn2" onClick={() => navigator.clipboard.writeText(link)}>Copy link</button></div>}
      {invs.map(i => <div key={i.id} className="flex items-center gap-2 text-sm"><span className="flex-1">{i.email} · {i.role} · {new Date(i.created_at).toLocaleDateString()} · {status(i)}</span>
        {status(i) === 'Pending' && <button className="btn2" onClick={() => run(() => api('DELETE', '/invites/' + i.id))}>Revoke</button>}</div>)}</div>}
  </div>)
}
