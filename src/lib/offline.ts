// One durable journal per authenticated account and match. Never drop rejected events.
import { applyCommand } from './scoring.mjs'
const prefix='wc-score-v1:'
export const keyFor=(uid:string,mid:string)=>prefix+uid+':'+mid
export const deviceId=()=>{const k='wc-device-v1';let s=localStorage.getItem(k);if(!s){s=crypto.randomUUID();localStorage.setItem(k,s)}return s}
export type Journal={base:any;queue:any[]}
export function readJournal(uid:string,mid:string):Journal|null {const raw=localStorage.getItem(keyFor(uid,mid));if(!raw)return null;const j=JSON.parse(raw);if(!j.base||!Array.isArray(j.queue))throw Error('Invalid local scoring journal');return j}
export function writeJournal(uid:string,mid:string,j:Journal){localStorage.setItem(keyFor(uid,mid),JSON.stringify(j))}
export function clearJournal(uid:string,mid:string){localStorage.removeItem(keyFor(uid,mid))}
export function hasPending(uid:string){try{for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(k?.startsWith(prefix+uid+':')&&JSON.parse(localStorage.getItem(k)||'{}').queue?.length)return true}return false}catch{return true}}
export function savedMatches(uid:string){const out:string[]=[];try{for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(k?.startsWith(prefix+uid+':'))out.push(k.slice((prefix+uid+':').length))}}catch{}return out}
export function replay(j:Journal,uid:string){return j.queue.reduce((s,c)=>applyCommand(s,c,uid),j.base)}
export function exportJournal(uid:string,mid:string){const j=readJournal(uid,mid);if(!j)return;const a=document.createElement('a'),u=URL.createObjectURL(new Blob([JSON.stringify(j,null,2)],{type:'application/json'}));a.href=u;a.download='cricket-recovery-'+mid+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000)}
