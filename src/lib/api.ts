import { auth } from './firebase'
async function request(method:string,path:string,body?:any,raw?:Blob){
  const user=auth?.currentUser
  if(!user)throw Object.assign(new Error('Please sign in.'),{status:401})
  const token=await user.getIdToken()
  return fetch('/api'+path,{method,cache:'no-store',credentials:'same-origin',headers:{authorization:'Bearer '+token,'x-requested-with':'fetch',...(raw?{}:{'content-type':'application/json'})},body:raw??(body===undefined?undefined:JSON.stringify(body))})
}
export async function api(method:string,path:string,body?:any,raw?:Blob){
  const r=await request(method,path,body,raw), j=await r.json().catch(()=>({}))
  if(!r.ok)throw Object.assign(new Error(j.error||'Server request failed'),{status:r.status})
  return j
}
export async function apiPhoto(path:string){
  if(!/^\/photo\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+$/.test(path))throw Error('Invalid photo')
  const r=await request('GET',path)
  if(!r.ok)throw Error('Photo unavailable')
  return r.blob()
}
export const msg=(e:any)=>e?.message?.includes('Failed to fetch')?'Connection unavailable. Try again when online.':e?.message||'Something went wrong'
export function poll(fn:()=>void,ms=15000){
  const t=setInterval(()=>{if(!document.hidden)fn()},ms),v=()=>{if(!document.hidden)fn()}
  document.addEventListener('visibilitychange',v);return()=>{clearInterval(t);document.removeEventListener('visibilitychange',v)}
}
