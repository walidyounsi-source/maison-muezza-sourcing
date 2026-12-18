const CACHE = 'muezza-offline-v2';
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.add('/offline.html')).then(()=>self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('muezza-offline-') && key !== CACHE)
    .map(key => caches.delete(key)))));
});
self.addEventListener('fetch', event => {
  if (event.request.mode === 'navigate' && !new URL(event.request.url).pathname.startsWith('/api/')) {
    event.respondWith(fetch(event.request).catch(() => caches.match('/offline.html')));
  }
});
self.addEventListener('push',event=>{
  let data={};
  try {data=event.data?.json()||{};} catch { /* Keep the fallback notification for malformed payloads. */ }
  event.waitUntil(self.registration.showNotification('Maison Muezza',{
    body:data.body||'Nouvelle activité',icon:'/icon-192.png',tag:data.tag,data:{route:data.route}
  }));
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  event.waitUntil((async()=>{
    const url=new URL(event.notification.data?.route||'/',self.location.origin);
    if(url.origin!==self.location.origin)return;
    const tabs=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    const same=tabs.find(client=>client.url===url.href);
    if(same)return same.focus();
    const app=tabs.find(client=>new URL(client.url).origin===url.origin);
    if(app){const updated=await app.navigate(url.href).catch(()=>null);if(updated)return updated.focus();}
    await self.clients.openWindow(url.href);
  })());
});
