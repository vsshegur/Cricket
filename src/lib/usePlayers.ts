import { useEffect, useState } from 'react'
import { api, poll } from './api'
export function usePlayers(gid: string) {
  const [list, setList] = useState<any[]>([]), [urls, setUrls] = useState<Record<string, string>>({})
  async function reload() { try { const { players } = await api('GET', `/groups/${gid}/players`); setList(players); setUrls(Object.fromEntries(players.filter((p: any) => p.photo_url).map((p: any) => [p.photo_url, p.photo_url]))) } catch {} }
  useEffect(() => { reload(); return poll(reload) }, [gid])
  return { list, urls, reload }
}
