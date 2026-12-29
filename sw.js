// Gör att appen fungerar utan uppkoppling. Appens filer hämtas nya när det går, biblioteken sparas.
const CACHE = 'kvitton-v2';
const SHELL = ['./', 'style.css', 'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png', 'vendor/familjen-grotesk-latin-wght-normal.woff2', 'vendor/exceljs.min.js',
  ...['app', 'db', 'fields', 'image', 'queue', 'ocr', 'parse', 'ai', 'export', 'zip'].map(n => `js/${n}.js`)];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('kvitton-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const fresh = async () => { const r = await fetch(e.request, { cache: 'no-cache' }); if (r.ok) (await caches.open(CACHE)).put(e.request, r.clone()); return r; };
  e.respondWith((async () => {
    const hit = await caches.match(e.request, { ignoreSearch: true });
    if (hit && url.pathname.includes('/vendor/')) return hit;
    try { return await fresh(); } catch (err) { if (hit) return hit; throw err; }
  })());
});
