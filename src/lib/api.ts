export async function api(method: string, path: string, body?: any, raw?: Blob) {
  const r = await fetch('/api' + path, { method, credentials: 'same-origin', headers: { 'x-requested-with': 'fetch', ...(raw ? {} : { 'content-type': 'application/json' }) }, body: raw ?? (body ? JSON.stringify(body) : undefined) })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw Object.assign(new Error(j.error || 'Something went wrong'), { status: r.status })
  return j
}
export const msg = (e: any) => (e?.message?.includes('Failed to fetch') ? 'You are offline. Changes were not saved.' : e?.message || 'Something went wrong')
// Simple auto-refresh (replaces realtime): every 15s while the tab is visible, and when you return to it.
export function poll(fn: () => void, ms = 15000) {
  const t = setInterval(() => { if (!document.hidden) fn() }, ms), v = () => { if (!document.hidden) fn() }
  document.addEventListener('visibilitychange', v); return () => { clearInterval(t); document.removeEventListener('visibilitychange', v) }
}
