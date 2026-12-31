/* Meu Treino: guarda o app no aparelho para abrir sem internet. Os dados na nuvem não passam por aqui. */
const CACHE='meutreino-v2';
const BASE=['./','manifest.json','icone-pb-192.png','icone-pb-512.png','logo-branca.png','logo-preta.png','fundo.jpg'];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(BASE)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(l=>Promise.all(l.filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
const guardar=(req,r)=>{if(r.ok&&r.status===200){const c=r.clone();caches.open(CACHE).then(x=>x.put(req,c))}return r};
self.addEventListener('fetch',e=>{
  const req=e.request,u=new URL(req.url);
  if(req.method!=='GET'||u.origin!==location.origin||u.pathname.endsWith('.mp4'))return;
  if(req.mode==='navigate'){  /* a página: internet primeiro, para pegar as novidades */
    /* no-cache: confere com o site se mudou, em vez de usar a cópia de até 10 minutos */
    e.respondWith(fetch(req.url,{cache:'no-cache'}).then(r=>guardar('./',r)).catch(()=>caches.match('./')));return;
  }
  e.respondWith(caches.match(req).then(achado=>{const rede=fetch(req).then(r=>guardar(req,r)).catch(()=>achado);return achado||rede}));
});
self.addEventListener('notificationclick',e=>{
  e.notification.close();
  e.waitUntil(clients.matchAll({type:'window'}).then(l=>l.length?l[0].focus():clients.openWindow('./')));
});
