// Run locally as project owner, never in a web browser or GitHub Actions.
// Node 22.13+. Dry run by default; apply requires explicit project confirmation.
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { randomBytes } from 'node:crypto'
import { migrationPlan } from './migration-plan.mjs'
const args=process.argv.slice(2)
const filename=args[0]
if(!filename||filename.startsWith('--')){console.error('Usage: node scripts/migrate-d1.mjs <trusted D1 SQL export> [--apply <project-id>]');process.exit(1)}
const apply=args[1]==='--apply',project=args[2]
if((args.length!==1&&!apply)||(apply&&(!project||args.length!==3)))throw Error('Invalid arguments')
const sql=readFileSync(filename,'utf8'),local=new DatabaseSync(':memory:')
local.exec(sql)
const tables=['users','groups','members','players','matches','match_players','tosses','photos']
const data=Object.fromEntries(tables.map(t=>[t,local.prepare(t==='users'?'SELECT id,email,name FROM users':'SELECT * FROM '+t).all()]))
local.close()
const plan=migrationPlan(data)
console.log('Validated source counts:',plan.counts)
console.log('Planned Firebase accounts:',plan.accounts.length,'Firestore documents:',plan.documents.length)
console.log('No password hashes, sessions or old invite tokens will be migrated. No existing scorecards are fabricated.')
if(!apply){console.log('DRY RUN: no external connection or writes.');process.exit(0)}
if(!process.env.GOOGLE_APPLICATION_CREDENTIALS)throw Error('Set GOOGLE_APPLICATION_CREDENTIALS locally to a private service-account JSON file.')
const credential=JSON.parse(readFileSync(process.env.GOOGLE_APPLICATION_CREDENTIALS,'utf8'))
if(credential.project_id!==project)throw Error('Credential project does not match explicitly selected project.')
const {initializeApp,cert,deleteApp}=await import('firebase-admin/app')
const {getAuth}=await import('firebase-admin/auth')
const {getFirestore}=await import('firebase-admin/firestore')
const app=initializeApp({credential:cert(credential),projectId:project}),auth=getAuth(app),db=getFirestore(app)
const canonical=x=>x===null||typeof x!=='object'?x:Array.isArray(x)?x.map(canonical):Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])]))
const equal=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b))
const absent=async f=>{try{return await f()}catch(e){if(e.code==='auth/user-not-found')return null;throw e}}
try{
  // Preflight all accounts and documents before writing. A partial interrupted run may be resumed; conflicting existing records stop migration.
  const missingAccounts=[],missingDocs=[]
  for(const u of plan.accounts){
    const a=await absent(()=>auth.getUser(u.uid)),b=await absent(()=>auth.getUserByEmail(u.email))
    if(a||b){if(!a||!b||a.uid!==b.uid||a.uid!==u.uid||a.email?.toLowerCase()!==u.email)throw Error('Conflicting Firebase user: migration stopped before writes.')}
    else missingAccounts.push(u)
  }
  for(let i=0;i<plan.documents.length;i+=100){
    const part=plan.documents.slice(i,i+100),snaps=await db.getAll(...part.map(d=>db.doc(d.path)))
    for(let j=0;j<part.length;j++){
      const d=part[j],snap=snaps[j]
      if(snap.exists&&!equal(snap.data(),d.data))throw Error('Conflicting Firestore document: migration stopped before writes.')
      if(!snap.exists)missingDocs.push(d)
    }
  }
  for(const u of missingAccounts)await auth.createUser({...u,emailVerified:false,password:randomBytes(32).toString('base64url')})
  for(let i=0;i<missingDocs.length;i+=100){const b=db.batch();for(const d of missingDocs.slice(i,i+100))b.create(db.doc(d.path),d.data);await b.commit()}
  for(const u of plan.accounts){const v=await auth.getUser(u.uid);if(v.email?.toLowerCase()!==u.email)throw Error('Auth verification failed')}
  for(let i=0;i<plan.documents.length;i+=100){const part=plan.documents.slice(i,i+100),snaps=await db.getAll(...part.map(d=>db.doc(d.path)));if(snaps.some((x,j)=>!x.exists||!equal(x.data(),part[j].data)))throw Error('Firestore verification failed')}
  console.log('Migration verified:',plan.accounts.length,'accounts;',plan.documents.length,'documents. Existing users must reset passwords and verify their email.')
}finally{await deleteApp(app)}
