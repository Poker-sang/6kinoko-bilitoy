// Generated inventory for exactly one standalone build. Scope the cache by
// directory so the normal and high-quality editions can share an origin.
const assets=__INVENTORY__;
const root=self.registration.scope;
const prefix='6kinoko-pwa:'+root+':';
const version=prefix+'__VERSION__';
const urls=new Map(Object.entries(assets).map(([name,hash])=>[new URL(name,root).href,hash]));
const entry=new URL('index.html',root).href;
const absolute=new URL(root);

async function download(url){
  const cache=/\.[0-9a-f]{16,32}\./.test(url)?'default':'no-cache';
  const response=await fetch(url,{integrity:'sha256-'+urls.get(url),credentials:'same-origin',redirect:'error',cache});
  if(!response.ok||response.type!=='basic')throw Error('Unavailable application file');
  return response;
}
async function copyOrDownload(url,previous){
  // An interface-only update can reuse the large, already verified engine
  // and resource files. Verify exact content before adopting an older copy.
  if(/\.(wasm|data)$/.test(url))for(const cacheName of previous){
    const file=await caches.match(url,{cacheName});
    if(!file)continue;
    const blob=await file.blob();
    const hash=await crypto.subtle.digest('SHA-256',await blob.arrayBuffer());
    if(btoa(String.fromCharCode(...new Uint8Array(hash)))!==urls.get(url))continue;
    const headers=new Headers(file.headers);
    headers.delete('content-encoding');
    headers.delete('content-length');
    return new Response(blob,{headers});
  }
  return download(url);
}
async function install(){
  const previous=(await caches.keys()).filter(name=>name.startsWith(prefix)&&name!==version);
  const cache=await caches.open(version);
  try{
    // Fetch sequentially, including the lazy d-pad and notices. Avoid holding
    // multiple large responses in memory or forcing a second network transfer.
    for(const url of urls.keys())await cache.put(url,await copyOrDownload(url,previous));
  }catch(error){
    await caches.delete(version);
    throw error;
  }
}
self.addEventListener('install',event=>event.waitUntil(install()));
// Leave an update waiting until all old game windows have closed. A session
// with unsaved progress must never be reloaded by an update.
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const key of await caches.keys()){
    if(key.startsWith(prefix)&&key!==version)await caches.delete(key);
  }
  await self.clients.claim();
})()));
self.addEventListener('message',event=>{
  if(event.data!=='check-offline'||!event.ports[0])return;
  event.waitUntil((async()=>{
    const cache=await caches.open(version);
    const present=new Set((await cache.keys()).map(r=>r.url));
    let complete=true;
    for(const url of urls.keys()){
      if(!present.has(url)){
        try{await cache.put(url,await download(url));}
        catch(_){complete=false;break;}
      }
    }
    event.ports[0].postMessage(complete);
  })());
});
self.addEventListener('fetch',event=>{
  const req=event.request;
  if(req.method!=='GET'||req.headers.has('range'))return;
  const url=new URL(req.url);
  if(url.origin!==absolute.origin)return;
  const start=req.mode==='navigate'&&(url.pathname===absolute.pathname||url.pathname===new URL(entry).pathname);
  const key=start?entry:url.href;
  if(!urls.has(key))return;
  event.respondWith((async()=>{
    const cache=await caches.open(version);
    const cached=await cache.match(key);
    if(cached)return cached;
    const fresh=await download(key);
    event.waitUntil(cache.put(key,fresh.clone()).catch(()=>{}));
    return fresh;
  })());
});
