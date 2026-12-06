import { useEffect,useRef,useState } from 'react'
import { api,apiPhoto,poll } from './api'
export function usePlayers(gid:string){
  const [list,setList]=useState<any[]>([]),[urls,setUrls]=useState<Record<string,string>>({})
  const images=useRef<Record<string,string>>({}),generation=useRef(0)
  async function reload(){
    const n=generation.current
    try{
      const {players}=await api('GET','/groups/'+gid+'/players')
      if(n!==generation.current)return
      setList(players)
      await Promise.all(players.filter((p:any)=>p.photo_url&&!images.current[p.photo_url]).map(async(p:any)=>{
        try{const blob=await apiPhoto(p.photo_url);if(n!==generation.current||images.current[p.photo_url])return;images.current[p.photo_url]=URL.createObjectURL(blob)}catch{}
      }))
      if(n===generation.current)setUrls({...images.current})
    }catch{}
  }
  useEffect(()=>{generation.current++;setList([]);setUrls({});reload();const stop=poll(reload);return()=>{stop();generation.current++;Object.values(images.current).forEach(u=>URL.revokeObjectURL(u));images.current={}}},[gid])
  return {list,urls,reload}
}
