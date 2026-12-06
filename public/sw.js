const V='cricket-shell-v3'
const shell=['/','/manifest.webmanifest','/icon-192.png']
self.addEventListener('install',e=>{e.waitUntil(caches.open(V).then(c=>c.addAll(shell)));self.skipWaiting()})
self.addEventListener('activate',e=>{e.waitUntil(self.clients.claim())})
self.addEventListener('fetch',e=>{
 const r=e.request,u=new URL(r.url)
 if(r.method!=='GET'||u.origin!==self.location.origin||u.pathname.startsWith('/api/'))return
 if(r.mode==='navigate'){
  e.respondWith((async()=>{try{const res=await fetch(r);if(res.ok&&res.headers.get('content-type')?.includes('text/html')){const c=await caches.open(V);await c.put('/',res.clone())}return res}catch{return (await (await caches.open(V)).match('/'))||(await caches.match('/'))||new Response('Offline app shell unavailable',{status:503})}})());return
 }
 if(u.pathname.startsWith('/assets/')||shell.includes(u.pathname)||u.pathname==='/icon-512.png'||u.pathname==='/apple-touch-icon.png'){
  e.respondWith((async()=>{const hit=await caches.match(r);if(hit)return hit;const res=await fetch(r);if(res.ok){const c=await caches.open(V);await c.put(r,res.clone())}return res})())
 }
})
