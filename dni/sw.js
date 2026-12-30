// Guarda la app en el celular para que el control de edad funcione sin señal.
// Con señal siempre se usa la última versión; lo guardado es solo respaldo.
const CACHE = 'zebra-dni-3';
const ARCHIVOS = ['./', 'index.html', 'app.js', 'dni.js', 'style.css', 'manifest.json', 'icono-192.png',
  'vendor/zxing_reader.js', 'vendor/zxing_reader.wasm', 'vendor/bebas.woff2', 'vendor/onest.woff2',
  'vendor/firebase-app-compat.js', 'vendor/firebase-auth-compat.js', 'vendor/firebase-firestore-compat.js'];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => c.addAll(ARCHIVOS))); });
self.addEventListener('activate', e => e.waitUntil(caches.keys()
  .then(ks => Promise.all(ks.filter(k => k.startsWith('zebra-dni-') && k !== CACHE).map(k => caches.delete(k))))
  .then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  const guardado = () => caches.match(e.request, { ignoreSearch: true });
  if (u.pathname.includes('/vendor/')) { e.respondWith(guardado().then(r => r || fetch(e.request))); return; }
  e.respondWith((async () => {
    const red = fetch(e.request).then(r => { if (r.ok) { const c = r.clone(); caches.open(CACHE).then(k => k.put(e.request, c)); } return r; });
    // con mala señal no se espera más de 3 segundos
    const lento = new Promise(r => setTimeout(r, 3000)).then(guardado);
    try { return (await Promise.race([red, lento])) || await red; } catch (err) { return (await guardado()) || Response.error(); }
  })());
});
