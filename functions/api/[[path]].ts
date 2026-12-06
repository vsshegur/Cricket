// Cloudflare Pages Function: the whole backend. Binding required: DB (D1). Photos are stored in D1 too (no R2, no card needed).
class Err extends Error { s: number; constructor(s: number, m: string) { super(m); this.s = s } }
const J = (d: any, s = 200, h: any = {}) => new Response(JSON.stringify(d), { status: s, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...h } })
const hex = (b: any) => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('')
const sha = async (s: string) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))
const rnd = (n = 24) => hex(crypto.getRandomValues(new Uint8Array(n)))
const uid = () => crypto.randomUUID()
async function pbk(pw: string, salt: string) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits'])
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: 100000 }, k, 256))
}
const same = (a: string, b: string) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0 }
const pick = (v: any, o: string[]) => (o.includes(v) ? v : null)

export const onRequest = async ({ request, env }: any) => {
  try { return await route(request, env) }
  catch (e: any) { if (e instanceof Err) return J({ error: e.message }, e.s); console.error(e); return J({ error: 'Server error' }, 500) }
}

async function route(req: Request, env: any) {
  const u = new URL(req.url), p = u.pathname.replace(/^\/api\/?/, '').split('/').filter(Boolean), m = req.method, DB = env.DB
  if (!DB) throw new Err(500, 'Server not set up yet: add the DB binding in Cloudflare (see SETUP.md).')
  if (m !== 'GET' && req.headers.get('x-requested-with') !== 'fetch') throw new Err(403, 'Bad request')
  const st = (sql: string, ...a: any[]) => DB.prepare(sql).bind(...a)
  const one = (sql: string, ...a: any[]): Promise<any> => st(sql, ...a).first()
  const all = async (sql: string, ...a: any[]): Promise<any[]> => (await st(sql, ...a).all()).results
  const body = async (): Promise<any> => (await req.json().catch(() => ({})))
  const cookie = (req.headers.get('cookie') || '').match(/(?:^|; )sid=([a-f0-9]+)/)?.[1]
  const session = async (id: string) => { const t = rnd(); await st('INSERT INTO sessions VALUES (?,?,?)', await sha(t), id, Date.now() + 30 * 864e5).run(); return `sid=${t}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000` }

  if (p[0] === 'register' && m === 'POST') {
    const b = await body(), email = String(b.email || '').trim().toLowerCase(), name = String(b.name || '').trim().slice(0, 60), pw = String(b.password || '')
    if (!/^\S+@\S+\.\S+$/.test(email) || !name || pw.length < 8) throw new Err(400, 'Enter your name, a valid email and a password of at least 8 characters.')
    if (await one('SELECT 1 x FROM users WHERE email=?', email)) throw new Err(409, 'That email is already registered. Try signing in.')
    const id = uid(), salt = rnd(16)
    await st('INSERT INTO users VALUES (?,?,?,?,?,?)', id, email, name, await pbk(pw, salt), salt, Date.now()).run()
    return J({ user: { id, name, email } }, 200, { 'set-cookie': await session(id) })
  }
  if (p[0] === 'login' && m === 'POST') {
    const b = await body(), r = await one('SELECT * FROM users WHERE email=?', String(b.email || '').trim().toLowerCase())
    if (!r || !same(await pbk(String(b.password || ''), r.salt), r.pw_hash)) throw new Err(401, 'Wrong email or password.')
    await st('DELETE FROM sessions WHERE expires_at<?', Date.now()).run()
    return J({ user: { id: r.id, name: r.name, email: r.email } }, 200, { 'set-cookie': await session(r.id) })
  }
  if (p[0] === 'logout' && m === 'POST') {
    if (cookie) await st('DELETE FROM sessions WHERE token_hash=?', await sha(cookie)).run()
    return J({ ok: true }, 200, { 'set-cookie': 'sid=; Path=/; HttpOnly; Secure; Max-Age=0' })
  }
  const me = cookie ? await one('SELECT u.id,u.name,u.email FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>?', await sha(cookie), Date.now()) : null
  if (p[0] === 'me') return J({ user: me })
  if (!me) throw new Err(401, 'Please sign in.')

  // Permissions are checked live on every request, so removing a member cuts access immediately.
  const need = async (g: string, lvl: 'm' | 'e' | 'o') => {
    const r = (await one('SELECT role FROM members WHERE group_id=? AND user_id=?', g, me.id))?.role
    if (!r || (lvl === 'e' && r === 'viewer') || (lvl === 'o' && r !== 'owner')) throw new Err(403, 'You do not have permission to do that.')
  }
  const clean = async (g: string, pl: any[]) => {
    const ok = new Set((await all('SELECT id FROM players WHERE group_id=?', g)).map(x => x.id)), seen = new Set()
    return (pl || []).map((x: any) => { if (!ok.has(x.player_id) || seen.has(x.player_id) || ![null, undefined, 'A', 'B'].includes(x.team)) throw new Err(400, 'Invalid players.'); seen.add(x.player_id); return x })
  }
  const insMp = (mid: string, x: any) => st('INSERT INTO match_players VALUES (?,?,?,?,?)', mid, x.player_id, x.team ?? null, x.is_substitute ? 1 : 0, x.is_captain ? 1 : 0)
  const tossIns = (g: string, mid: string | null, r: any, w: any, d: any) => st('INSERT INTO tosses VALUES (?,?,?,?,?,?,?,?)', uid(), g, mid, r, w, d, me.id, Date.now())
  const tossOf = (d: any) => ({ w: pick(d.toss_winner, ['A', 'B']), r: pick(d.toss_result, ['heads', 'tails']), d: pick(d.toss_decision, ['bat', 'bowl']) })
  const uniq = (e: any) => { if (/UNIQUE/i.test(e?.message)) throw new Err(409, 'That player already exists.'); throw e }

  if (p[0] === 'groups' && p.length === 1) {
    if (m === 'GET') return J({ groups: await all('SELECT g.id,g.name,m.role FROM members m JOIN groups g ON g.id=m.group_id WHERE m.user_id=?', me.id) })
    if (m === 'POST') {
      const n = String((await body()).name || '').trim().slice(0, 60); if (!n) throw new Err(400, 'Enter a group name.')
      const g = uid(); await DB.batch([st('INSERT INTO groups VALUES (?,?,?,?)', g, n, me.id, Date.now()), st('INSERT INTO members VALUES (?,?,?,?)', g, me.id, 'owner', Date.now())])
      return J({ id: g })
    }
  }
  if (p[0] === 'groups' && p[1]) {
    const g = p[1], sub = p[2]
    if (sub === 'summary') { await need(g, 'm'); const a = await one('SELECT COUNT(*) c FROM players WHERE group_id=? AND is_active=1', g), b = await one('SELECT COUNT(*) c FROM matches WHERE group_id=?', g); return J({ players: a.c, matches: b.c }) }
    if (sub === 'members') {
      if (m === 'GET') { await need(g, 'm'); return J({ members: await all('SELECT m.user_id,m.role,u.name AS display_name,u.email FROM members m JOIN users u ON u.id=m.user_id WHERE m.group_id=?', g) }) }
      await need(g, 'o')
      if (m === 'PATCH') { const r = pick((await body()).role, ['organizer', 'viewer']); if (!r) throw new Err(400, 'Bad role'); await st("UPDATE members SET role=? WHERE group_id=? AND user_id=? AND role!='owner'", r, g, p[3]).run(); return J({ ok: true }) }
      if (m === 'DELETE') { await st("DELETE FROM members WHERE group_id=? AND user_id=? AND role!='owner'", g, p[3]).run(); return J({ ok: true }) }
    }
    if (sub === 'invites') {
      await need(g, 'o')
      if (m === 'GET') return J({ invites: await all('SELECT id,role,expires_at,used_at,revoked_at,created_at FROM invites WHERE group_id=? ORDER BY created_at DESC LIMIT 30', g) })
      if (m === 'POST') {
        const r = pick((await body()).role, ['organizer', 'viewer']); if (!r) throw new Err(400, 'Bad role'); const t = rnd()
        await st('INSERT INTO invites (id,group_id,role,token_hash,created_by,expires_at,created_at) VALUES (?,?,?,?,?,?,?)', uid(), g, r, await sha(t), me.id, Date.now() + 7 * 864e5, Date.now()).run()
        return J({ token: t })  // shown once; only the hash is stored
      }
    }
    if (sub === 'photo' && m === 'POST') {
      await need(g, 'e'); const buf = await req.arrayBuffer(), h = new Uint8Array(buf.slice(0, 2))
      if (!buf.byteLength || buf.byteLength > 3e5 || h[0] !== 0xff || h[1] !== 0xd8) throw new Err(400, 'Photo must be a JPEG under 300 KB.')
      const key = `${g}/${rnd(12)}.jpg`, bytes = new Uint8Array(buf); let s = ''
      for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192))
      await st('INSERT INTO photos VALUES (?,?,?)', key, g, btoa(s)).run(); return J({ key })
    }
    if (sub === 'players') {
      if (m === 'GET') { await need(g, 'm'); return J({ players: (await all('SELECT * FROM players WHERE group_id=? ORDER BY full_name COLLATE NOCASE', g)).map(r => ({ ...r, is_active: !!r.is_active, is_guest: !!r.is_guest, photo_url: r.photo_key ? '/api/photo/' + r.photo_key : null })) }) }
      if (m === 'POST') {
        await need(g, 'e'); const b = await body(), n = String(b.full_name || '').trim().slice(0, 80), id = uid(), now = Date.now()
        if (!n) throw new Err(400, 'Enter a name.'); if (b.photo_key && !String(b.photo_key).startsWith(g + '/')) throw new Err(400, 'Bad photo')
        try { await st('INSERT INTO players (id,group_id,full_name,nickname,photo_key,phone,notes,is_active,is_guest,created_at,updated_at) VALUES (?,?,?,?,?,?,?,1,?,?,?)', id, g, n, b.nickname || null, b.photo_key || null, b.phone || null, b.notes || null, b.is_guest ? 1 : 0, now, now).run() } catch (e) { uniq(e) }
        return J({ id })
      }
    }
    if (sub === 'matches') {
      if (m === 'GET') {
        await need(g, 'm'); const lim = Math.min(+(u.searchParams.get('limit') || 10), 1000), off = +(u.searchParams.get('offset') || 0)
        let sql = 'SELECT * FROM matches WHERE group_id=?'; const a: any[] = [g], pl = u.searchParams.get('player'), f = u.searchParams.get('from'), t = u.searchParams.get('to')
        if (pl) { sql += ' AND id IN (SELECT match_id FROM match_players WHERE player_id=?)'; a.push(pl) }
        if (f && t) { sql += ' AND match_date>=? AND match_date<?'; a.push(+f, +t) }
        const ms = await all(sql + ' ORDER BY match_date DESC LIMIT ? OFFSET ?', ...a, lim, off)
        const mp = await all('SELECT mp.* FROM match_players mp JOIN matches m ON m.id=mp.match_id WHERE m.group_id=?', g)
        return J({ matches: ms.map(x => ({ ...x, match_players: mp.filter(r => r.match_id === x.id).map(r => ({ ...r, is_substitute: !!r.is_substitute, is_captain: !!r.is_captain })) })) })
      }
      if (m === 'POST') {
        await need(g, 'e'); const b = await body(), pl = await clean(g, b.players), mt = b.match || {}, mid = uid(), now = Date.now(), t = tossOf(mt)
        const s = [st('INSERT INTO matches (id,group_id,match_date,created_by,fdg,mode,hist_window,score,toss_winner,toss_result,toss_decision,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)', mid, g, now, me.id, Number.isInteger(mt.fdg) ? mt.fdg : null, pick(mt.mode, ['random', 'balanced', 'rotation']), Number.isInteger(mt.window) ? mt.window : null, typeof mt.score === 'number' ? mt.score : null, t.w, t.r, t.d, now), ...pl.map((x: any) => insMp(mid, x))]
        if (t.w) s.push(tossIns(g, mid, t.r, t.w, t.d))
        await DB.batch(s); return J({ id: mid })  // one atomic transaction
      }
    }
    if (sub === 'tosses' && m === 'POST') { await need(g, 'e'); const b = await body(); await tossIns(g, null, pick(b.result, ['heads', 'tails']), pick(b.winner, ['A', 'B']), pick(b.decision, ['bat', 'bowl'])).run(); return J({ ok: true }) }
  }
  if (p[0] === 'players' && p[1] && m === 'PATCH') {
    const pr = await one('SELECT group_id FROM players WHERE id=?', p[1]); if (!pr) throw new Err(404, 'Not found'); await need(pr.group_id, 'e')
    const b = await body(), f: [string, any][] = []
    for (const k of ['full_name', 'nickname', 'phone', 'notes']) if (k in b) f.push([k, b[k] ? String(b[k]).trim().slice(0, 80) : null])
    if ('is_active' in b) f.push(['is_active', b.is_active ? 1 : 0]); if ('is_guest' in b) f.push(['is_guest', b.is_guest ? 1 : 0])
    if (b.photo_key) { if (!String(b.photo_key).startsWith(pr.group_id + '/')) throw new Err(400, 'Bad photo'); f.push(['photo_key', b.photo_key]) }
    if (f.some(([k, v]) => k === 'full_name' && !v)) throw new Err(400, 'Enter a name.')
    if (f.length) try { await st(`UPDATE players SET ${f.map(([k]) => k + '=?').join(',')},updated_at=? WHERE id=?`, ...f.map(x => x[1]), Date.now(), p[1]).run() } catch (e) { uniq(e) }
    return J({ ok: true })
  }
  if (p[0] === 'matches' && p[1] && (m === 'PUT' || m === 'DELETE')) {
    const mm = await one('SELECT group_id FROM matches WHERE id=?', p[1]); if (!mm) throw new Err(404, 'Not found'); await need(mm.group_id, 'e')
    if (m === 'DELETE') { await DB.batch([st('UPDATE tosses SET match_id=NULL WHERE match_id=?', p[1]), st('DELETE FROM match_players WHERE match_id=?', p[1]), st('DELETE FROM matches WHERE id=?', p[1])]); return J({ ok: true }) }
    const b = await body(), pl = await clean(mm.group_id, b.players), t = tossOf(b.data || {})
    await DB.batch([st('UPDATE matches SET toss_winner=?,toss_result=?,toss_decision=?,updated_at=? WHERE id=?', t.w, t.r, t.d, Date.now(), p[1]), st('DELETE FROM match_players WHERE match_id=?', p[1]), ...pl.map((x: any) => insMp(p[1], x)), st('DELETE FROM tosses WHERE match_id=?', p[1]), ...(t.w ? [tossIns(mm.group_id, p[1], t.r, t.w, t.d)] : [])])
    return J({ ok: true })
  }
  if (p[0] === 'invites' && p[1] && m === 'DELETE') {
    const iv = await one('SELECT group_id FROM invites WHERE id=?', p[1]); if (!iv) throw new Err(404, 'Not found'); await need(iv.group_id, 'o')
    await st('UPDATE invites SET revoked_at=? WHERE id=? AND used_at IS NULL', Date.now(), p[1]).run(); return J({ ok: true })
  }
  if (p[0] === 'join' && m === 'POST') {
    const t = String((await body()).token || ''), inv = await one('SELECT * FROM invites WHERE token_hash=? AND used_at IS NULL AND revoked_at IS NULL AND expires_at>?', await sha(t), Date.now())
    const bad = new Err(400, 'This invitation is invalid, already used, or expired.'); if (!inv) throw bad
    const r = await st('UPDATE invites SET used_at=? WHERE id=? AND used_at IS NULL', Date.now(), inv.id).run(); if (!r.meta.changes) throw bad
    await st('INSERT INTO members VALUES (?,?,?,?) ON CONFLICT(group_id,user_id) DO NOTHING', inv.group_id, me.id, inv.role, Date.now()).run()
    return J({ group_id: inv.group_id })
  }
  if (p[0] === 'photo' && p.length === 3 && m === 'GET') {
    await need(p[1], 'm'); const o = await one('SELECT data FROM photos WHERE key=?', p.join('/').slice(6)); if (!o) throw new Err(404, 'Not found')
    const bin = atob(o.data), bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    return new Response(bytes, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=86400', 'x-content-type-options': 'nosniff' } })
  }
  throw new Err(404, 'Not found')
}
