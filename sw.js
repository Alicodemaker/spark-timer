/* newest version first, the saved copy when offline or slow; GitHub API calls are never stored.
   The voice files (spark-voice-…) are saved by dictation.js after the user says yes. They are only read here, and app updates leave them alone */
const C = 'spark-1', FILES = ['./', 'shell.js', 'dictation.js', 'manifest.webmanifest', 'icon-192.png'];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(C).then(c => c.addAll(FILES))) });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n !== C && !n.startsWith('spark-voice-')).map(n => caches.delete(n)))).then(() => caches.open(C)).then(c => c.keys().then(k => Promise.all(k.filter(q => q.url.includes('/voice/')).map(q => c.delete(q))))).then(() => clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.pathname.endsWith('version.txt')) return;
  const own = u.origin === location.origin, font = /^fonts\.(googleapis|gstatic)\.com$/.test(u.hostname);
  if (!own && !font) return;
  if (own && u.pathname.includes('/voice/')) { e.respondWith(caches.match(e.request).then(r => r || fetch(e.request))); return }
  e.respondWith((async () => {
    const c = await caches.open(C), old = await c.match(e.request, { ignoreSearch: own });
    if (font && old) return old;
    const net = fetch(e.request, own ? { cache: 'no-cache' } : {}).then(r => { if (r.ok) c.put(e.request, r.clone()); return r });
    if (!old) return net;
    net.catch(() => {});
    return Promise.race([net.catch(() => old), new Promise(r => setTimeout(() => r(old), 4000))]);
  })());
});
