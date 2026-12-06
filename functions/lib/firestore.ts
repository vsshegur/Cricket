// Server-only Firestore REST adapter. Credentials are Cloudflare secrets, never VITE variables.
export class HttpError extends Error { constructor(public status:number, message:string){super(message)} }
export const check=(ok:any,status:number,message:string)=>{if(!ok)throw new HttpError(status,message)}
const encoder=new TextEncoder()
const b64=(b:Uint8Array)=>{let s='';for(let i=0;i<b.length;i+=8192)s+=String.fromCharCode(...b.subarray(i,i+8192));return btoa(s)}
const b64url=(b:Uint8Array)=>b64(b).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_')
export const sha=async(s:string)=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(s)))].map(x=>x.toString(16).padStart(2,'0')).join('')
export const random=()=>[...crypto.getRandomValues(new Uint8Array(24))].map(x=>x.toString(16).padStart(2,'0')).join('')
export const id=()=>crypto.randomUUID()
export const segment=(s:any)=>{check(typeof s==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(s),400,'Invalid record ID');return s as string}
const tokens=new Map<string,{token:string,until:number}>()
async function serviceToken(env:any){
  const sa=JSON.parse(env.FIREBASE_SERVICE_ACCOUNT_JSON||'{}')
  check(sa.project_id===env.FIREBASE_PROJECT_ID&&sa.client_email&&sa.private_key,503,'Firebase server configuration is missing or does not match the project.')
  const key=sa.client_email+':'+sa.private_key_id, cached=tokens.get(key)
  if(cached&&cached.until>Date.now()+60000)return cached.token
  const now=Math.floor(Date.now()/1000), h=b64url(encoder.encode(JSON.stringify({alg:'RS256',typ:'JWT',kid:sa.private_key_id}))), p=b64url(encoder.encode(JSON.stringify({iss:sa.client_email,scope:'https://www.googleapis.com/auth/datastore',aud:'https://oauth2.googleapis.com/token',iat:now,exp:now+3600})))
  const pem=sa.private_key.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g,'')
  const privateKey=await crypto.subtle.importKey('pkcs8',Uint8Array.from(atob(pem),x=>x.charCodeAt(0)),{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['sign'])
  const sig=b64url(new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',privateKey,encoder.encode(h+'.'+p))))
  const res=await fetch('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion:h+'.'+p+'.'+sig})})
  const j:any=await res.json();check(res.ok&&j.access_token,503,'Firebase server credential authorization failed')
  tokens.set(key,{token:j.access_token,until:Date.now()+Number(j.expires_in||3600)*1000});return j.access_token as string
}
export async function identity(req:Request,env:any){
  const token=req.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_.-]+)$/)?.[1]
  check(token&&env.FIREBASE_WEB_API_KEY,401,'Please sign in.')
  // accounts:lookup validates the Firebase ID token; explicitly bind it to this project.
  let claims:any
  try{const raw=token!.split('.')[1];claims=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(raw.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-raw.length%4)%4)),x=>x.charCodeAt(0))))}catch{throw new HttpError(401,'Invalid sign-in token')}
  check(claims.aud===env.FIREBASE_PROJECT_ID&&claims.iss==='https://securetoken.google.com/'+env.FIREBASE_PROJECT_ID&&claims.exp>Date.now()/1000,401,'Invalid project or expired login')
  const res=await fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key='+encodeURIComponent(env.FIREBASE_WEB_API_KEY),{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({idToken:token})})
  const data:any=await res.json(),u=data.users?.[0]
  check(res.ok&&u&&!u.disabled&&u.localId===claims.sub,401,'Sign in again.')
  check(u.emailVerified&&u.email,403,'Verify your email address before using the cricket group.')
  if(u.validSince)check(claims.auth_time>=Number(u.validSince),401,'Sign in again.')
  return {id:segment(u.localId),email:String(u.email).toLowerCase(),name:String(u.displayName||u.email.split('@')[0]).slice(0,80)}
}
export function encode(v:any):any{
  if(v===null||v===undefined)return {nullValue:null}
  if(typeof v==='string')return {stringValue:v}
  if(typeof v==='boolean')return {booleanValue:v}
  if(typeof v==='number'){check(Number.isFinite(v),400,'Invalid number');return Number.isSafeInteger(v)?{integerValue:String(v)}:{doubleValue:v}}
  if(Array.isArray(v))return {arrayValue:{values:v.map(encode)}}
  return {mapValue:{fields:fields(v)}}
}
function fields(v:any){return Object.fromEntries(Object.entries(v).filter(([,x])=>x!==undefined).map(([k,x])=>[k,encode(x)]))}
function decode(v:any):any{
  if('nullValue'in v)return null
  if('stringValue'in v)return v.stringValue
  if('booleanValue'in v)return v.booleanValue
  if('integerValue'in v)return Number(v.integerValue)
  if('doubleValue'in v)return Number(v.doubleValue)
  if('arrayValue'in v)return (v.arrayValue.values||[]).map(decode)
  if('mapValue'in v)return Object.fromEntries(Object.entries(v.mapValue.fields||{}).map(([k,x])=>[k,decode(x)]))
  return v.timestampValue??null
}
const unpack=(x:any)=>({data:Object.fromEntries(Object.entries(x.fields||{}).map(([k,v])=>[k,decode(v)])) as any,version:x.updateTime,id:x.name.split('/').pop()})
export async function firestore(env:any){
  const token=await serviceToken(env), root='projects/'+segment(env.FIREBASE_PROJECT_ID)+'/databases/(default)/documents', base='https://firestore.googleapis.com/v1/'+root
  async function request(path:string,method='GET',body?:any,missing=false){
    const res=await fetch(base+path,{method,headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)})
    if(missing&&res.status===404)return null
    const j:any=await res.json().catch(()=>({}))
    if(!res.ok){
      if(['ABORTED','ALREADY_EXISTS','FAILED_PRECONDITION'].includes(j.error?.status)||res.status===409||res.status===412)throw new HttpError(409,'Data changed on another device. Refresh and retry.')
      console.error('Firestore error',res.status,j.error?.status)
      throw new HttpError(res.status===429||res.status>=500?503:500,'Database request failed. Check Firebase configuration and retry.')
    }
    return j
  }
  const get=async(path:string,tx?:string)=>{const j=await request('/'+path+(tx?'?transaction='+encodeURIComponent(tx):''),'GET',undefined,true);return j?unpack(j):null}
  const list=async(path:string)=>{let page='',rows:any[]=[];do{const j=await request('/'+path+'?pageSize=300'+(page?'&pageToken='+encodeURIComponent(page):''));rows.push(...(j.documents||[]).map(unpack));page=j.nextPageToken||'';check(rows.length<=10000,503,'Too many records. Contact administrator.')}while(page);return rows}
  const query=async(collection:string,key:string,value:any,tx?:string)=>{
    const j=await request(':runQuery','POST',{structuredQuery:{from:[{collectionId:collection}],where:{fieldFilter:{field:{fieldPath:key},op:'EQUAL',value:encode(value)}}},...(tx?{transaction:tx}:{})})
    return j.filter((x:any)=>x.document).map((x:any)=>unpack(x.document))
  }
  const put=(path:string,data:any,pre?:any)=>({update:{name:root+'/'+path,fields:fields(data)},...(pre?{currentDocument:pre}:{})})
  const del=(path:string,pre?:any)=>({delete:root+'/'+path,...(pre?{currentDocument:pre}:{})})
  const commit=(writes:any[],tx?:string)=>request(':commit','POST',{writes,...(tx?{transaction:tx}:{})})
  const atomic=async(fn:(tx:string)=>Promise<{writes:any[],value:any}>)=>{
    const {transaction}=await request(':beginTransaction','POST',{options:{readWrite:{}}})
    try{const r=await fn(transaction);await commit(r.writes,transaction);return r.value}catch(e){await request(':rollback','POST',{transaction}).catch(()=>{});throw e}
  }
  return {get,list,query,put,del,commit,atomic}
}
