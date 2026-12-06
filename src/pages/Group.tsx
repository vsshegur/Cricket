import { useEffect, useState } from 'react'
import { sb, msg } from '../lib/supabase'

export default function Group({ gid, role, userId, onChanged, setGid }: any) {
  const [name, setName] = useState(''); const [members, setMembers] = useState<any[]>([]); const [invs, setInvs] = useState<any[]>([])
  const [email, setEmail] = useState(''); const [r, setR] = useState('organizer'); const [link, setLink] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false)
  const owner = role === 'owner'

  async function load() {
    if (!gid) return
    const { data: m } = await sb.from('group_members').select('user_id, role').eq('group_id', gid).eq('status', 'active')
    const { data: p } = await sb.from('profiles').select('id, email, display_name').in('id', (m || []).map((x: any) => x.user_id))
    setMembers((m || []).map((x: any) => ({ ...x, ...(p || []).find((y: any) => y.id === x.user_id) })))
    if (owner) { const { data } = await sb.from('group_invitations').select('*').eq('group_id', gid).order('created_at', { ascending: false }); setInvs(data || []) }
  }
  useEffect(() => { load() }, [gid, role])
  const run = async (fn: () => Promise<any>) => { if (busy) return; setBusy(true); setErr(''); try { const { data, error } = await fn(); if (error) throw error; await load(); return data } catch (e) { setErr(msg(e)) } finally { setBusy(false) } }
  const status = (i: any) => i.accepted_at ? 'Accepted' : i.revoked_at ? 'Revoked' : new Date(i.expires_at) < new Date() ? 'Expired' : 'Pending'
  const invite = async (em: string, rl: string, revokeId?: string) => {
    const tok = await run(async () => { if (revokeId) await sb.rpc('revoke_invitation', { p_id: revokeId }); return sb.rpc('create_invitation', { p_group: gid, p_email: em, p_role: rl }) })
    if (tok) { setLink(`${location.origin}/?token=${tok}`); setEmail('') }
  }
  return (<div className="space-y-4">
    {err && <p className="text-red-400 text-sm">{err}</p>}
    <div className="card space-y-2"><h2 className="font-bold">Create a new group</h2>
      <input className="inp" placeholder="Group name" value={name} onChange={e => setName(e.target.value)} />
      <button className="btn w-full" disabled={!name.trim() || busy} onClick={async () => { const id = await run(() => sb.rpc('create_group', { p_name: name })); if (id) { setName(''); await onChanged(); setGid(id) } }}>Create group</button></div>
    {gid && <div className="card space-y-2"><h2 className="font-bold">Members</h2>
      {members.map(m => <div key={m.user_id} className="flex items-center gap-2 text-sm"><span className="flex-1 truncate">{m.display_name || m.email}<br /><span className="text-slate-400">{m.email}</span></span>
        {owner && m.role !== 'owner' ? <><select className="inp !w-auto" value={m.role} onChange={e => run(() => sb.rpc('set_member_role', { p_group: gid, p_user: m.user_id, p_role: e.target.value }))}><option value="organizer">Organizer</option><option value="viewer">Viewer</option></select>
          <button className="btn2" onClick={() => confirm('Remove this member? They lose access immediately.') && run(() => sb.rpc('remove_member', { p_group: gid, p_user: m.user_id }))}>Remove</button></> : <span className="text-lime-300">{m.role}</span>}</div>)}</div>}
    {owner && <div className="card space-y-2"><h2 className="font-bold">Invite someone</h2>
      <input className="inp" type="email" placeholder="Email" value={email} onChange={e => setEmail(e.target.value)} />
      <select className="inp" value={r} onChange={e => setR(e.target.value)}><option value="organizer">Organizer</option><option value="viewer">Viewer</option></select>
      <button className="btn w-full" disabled={!email || busy} onClick={() => invite(email, r)}>Create invitation link</button>
      {link && <div className="text-sm break-all space-y-2"><p>Send this one-time link to them (shown only now):</p><p className="text-lime-300">{link}</p><button className="btn2" onClick={() => navigator.clipboard.writeText(link)}>Copy link</button></div>}
      {invs.map(i => <div key={i.id} className="flex items-center gap-2 text-sm"><span className="flex-1 truncate">{i.invited_email} · {i.role} · {status(i)}</span>
        {status(i) === 'Pending' && <><button className="btn2" onClick={() => invite(i.invited_email, i.role, i.id)}>Resend</button><button className="btn2" onClick={() => run(() => sb.rpc('revoke_invitation', { p_id: i.id }))}>Revoke</button></>}</div>)}</div>}
  </div>)
}
