import { useState } from 'react'
import { createUserWithEmailAndPassword,signInWithEmailAndPassword,GoogleAuthProvider,signInWithPopup,sendEmailVerification,sendPasswordResetEmail,updateProfile,signOut } from 'firebase/auth'
import { auth } from '../lib/firebase'
import { msg } from '../lib/api'
export default function Login({user,onVerified}:{user:any;onVerified:()=>void}){
  const [reg,setReg]=useState(false),[f,setF]=useState({name:'',email:'',password:''}),[busy,setBusy]=useState(false),[note,setNote]=useState('')
  const run=async(fn:()=>Promise<any>)=>{if(busy)return;setBusy(true);setNote('');try{await fn()}catch(e:any){setNote(msg(e))}finally{setBusy(false)}}
  const submit=()=>run(async()=>{
    if(!auth)throw Error('Firebase is not configured.')
    if(reg){if(!f.name.trim()||f.password.length<8)throw Error('Enter your name and a password of at least 8 characters.');const r=await createUserWithEmailAndPassword(auth,f.email.trim(),f.password);await updateProfile(r.user,{displayName:f.name.trim()});await sendEmailVerification(r.user);setNote('Verification email sent.');onVerified()}
    else await signInWithEmailAndPassword(auth,f.email.trim(),f.password)
  })
  return <main className="max-w-sm mx-auto p-5 pt-16 space-y-4">
    <div className="text-center"><img className="w-20 h-20 rounded-2xl mx-auto mb-3" src="/icon-192.png" alt=""/><h1 className="font-bold text-3xl">Weekly Cricket</h1><p className="text-slate-400">Your team. Every ball. Every match.</p></div>
    {user&&!user.emailVerified?<div className="card space-y-3"><h2 className="font-bold">Verify your email</h2><p>Check your inbox for the verification link, then return here.</p><button className="btn w-full" disabled={busy} onClick={()=>run(async()=>{await auth!.currentUser!.reload();await auth!.currentUser!.getIdToken(true);onVerified();if(!auth!.currentUser!.emailVerified)setNote('Email is not verified yet.')})}>I have verified my email</button><button className="btn2 w-full" disabled={busy} onClick={()=>run(async()=>{await sendEmailVerification(auth!.currentUser!);setNote('Verification email sent.')})}>Resend email</button><button className="btn2 w-full" onClick={()=>signOut(auth!)}>Sign out</button></div>:
    <form className="card space-y-3" onSubmit={e=>{e.preventDefault();submit()}}>
      {new URLSearchParams(location.search).has('token')&&<p className="text-lime-300">Use the email address your group invited.</p>}
      {reg&&<input required className="inp" autoComplete="name" placeholder="Full name" value={f.name} onChange={e=>setF({...f,name:e.target.value})}/>}
      <input required className="inp" type="email" autoComplete="email" placeholder="Email" value={f.email} onChange={e=>setF({...f,email:e.target.value})}/>
      <input required className="inp" type="password" autoComplete={reg?'new-password':'current-password'} placeholder="Password" value={f.password} onChange={e=>setF({...f,password:e.target.value})}/>
      <button className="btn w-full" disabled={busy}>{reg?'Create account':'Sign in'}</button>
      <button type="button" className="btn2 w-full" disabled={busy} onClick={()=>run(()=>signInWithPopup(auth!,new GoogleAuthProvider()))}>Continue with Google</button>
      <button type="button" className="btn2 w-full" onClick={()=>setReg(!reg)}>{reg?'Already registered? Sign in':'New here? Create an account'}</button>
      {!reg&&<button type="button" className="btn2 w-full" disabled={busy} onClick={()=>run(async()=>{if(!f.email.trim())throw Error('Enter your email address first.');await sendPasswordResetEmail(auth!,f.email.trim());setNote('If an account exists, a reset link has been requested.')})}>Forgot password?</button>}
    </form>}
    {note&&<p role="status" className="card text-sm">{note}</p>}
  </main>
}
