import { initializeApp } from 'firebase/app'
import { getAuth } from 'firebase/auth'
import { initializeFirestore, memoryLocalCache } from 'firebase/firestore'
// Only public web configuration belongs in the build environment.
let config:any=null
try { config=JSON.parse(import.meta.env.VITE_FIREBASE_CONFIG||'null') } catch {}
export const ready=!!(config?.apiKey&&config?.authDomain&&config?.projectId&&config?.appId)
const app=ready?initializeApp(config):null
export const auth=app?getAuth(app):null
// Dedicated durable scoring journal handles offline writes. Do not persist all private group data in Firestore cache.
export const db=app?initializeFirestore(app,{localCache:memoryLocalCache()}):null
