// Build substitutions are derived from the published reader dependency graph.
// Distribute no service worker on the live scan-workspace path.
const version='__ARCHIVE_BUILD__';
const assets=/*__ARCHIVE_ASSETS__*/[];
const originRoot=new URL('../',self.registration.scope);
const prefix='beam-archive-reader:'+new URL(self.registration.scope).pathname+':';
const cacheName=prefix+version;
const index=new URL('archive-reader/index.html',originRoot).href;
const urls=new Map(assets.map(([path,hash])=>[new URL(path,originRoot).href,hash]));
const bytesToHex=buffer=>Array.from(new Uint8Array(buffer),value=>value.toString(16).padStart(2,'0')).join('');

self.addEventListener('install',event=>event.waitUntil((async()=>{
 try{
  const cache=await caches.open(cacheName);
  // Sequential, verified, bounded installation. Failed downloads never claim
  // a page. No live path, input or response is cached here.
  for(const [url,expected] of urls){
   const response=await fetch(url,{cache:'reload',credentials:'same-origin',redirect:'error'});
   if(!response.ok||response.type!=='basic')throw Error('Offline reader asset unavailable');
   const bytes=await response.clone().arrayBuffer();
   if(bytes.byteLength>3*1024*1024||bytesToHex(await crypto.subtle.digest('SHA-256',bytes))!==expected)
    throw Error('Offline reader asset did not match its build');
   await cache.put(url,response);
  }
  await self.skipWaiting();
 }catch(error){await caches.delete(cacheName);throw error;}
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 for(const name of await caches.keys())if(name.startsWith(prefix)&&name!==cacheName)await caches.delete(name);
 await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
 if(event.request.method!=='GET')return;
 const target=event.request.url===self.registration.scope&&event.request.mode==='navigate'?index:event.request.url;
 if(!urls.has(target))return;
 event.respondWith((async()=>await (await caches.open(cacheName)).match(target)||
  new Response('Prepared reader asset unavailable. Reconnect and prepare this page again.',
   {status:503,headers:{'Content-Type':'text/plain; charset=utf-8'}}))());
});
self.addEventListener('message',event=>{
 if(event.data!=='beam-offline-status'||event.source?.url!==self.registration.scope&&event.source?.url!==index||!event.ports[0])return;
 event.waitUntil((async()=>{
  const cache=await caches.open(cacheName);
  const keys=new Set((await cache.keys()).map(request=>request.url));
  event.ports[0].postMessage(keys.size===urls.size&&[...urls.keys()].every(url=>keys.has(url))?version:null);
 })());
});
