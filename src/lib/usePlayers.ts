import { useEffect, useState } from 'react'
import { sb } from './supabase'
export function usePlayers(gid: string) {
  const [list, setList] = useState<any[]>([]); const [urls, setUrls] = useState<Record<string, string>>({})
  async function reload() {
    const { data } = await sb.from('players').select('*').eq('group_id', gid).order('full_name'); setList(data || [])
    const paths = (data || []).map((p: any) => p.photo_url).filter(Boolean)
    if (paths.length) { const { data: s } = await sb.storage.from('player-photos').createSignedUrls(paths, 3600); const m: any = {}; s?.forEach((x: any) => { if (x.signedUrl) m[x.path] = x.signedUrl }); setUrls(m) }
  }
  useEffect(() => { reload(); const ch = sb.channel('up-' + gid).on('postgres_changes', { event: '*', schema: 'public', table: 'players', filter: `group_id=eq.${gid}` }, reload).subscribe(); return () => { sb.removeChannel(ch) } }, [gid])
  return { list, urls, reload }
}
