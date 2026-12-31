// Cache the application shell only. Map imagery and location queries stay out of Cache Storage.
const prefix = 'ban-do-viet-shell-';
const version = new URL(self.location.href).searchParams.get('v');
const cacheName = prefix + version;

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    const index = await fetch('/', { cache: 'no-store' });
    if (!index.ok) throw new Error('Cannot cache app shell');
    const html = await index.clone().text();
    const assets = Array.from(html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g), match => match[1]);
    if (!assets.some(path => path.endsWith('.js'))) throw new Error('Missing app entry');
    await cache.addAll([...assets, '/manifest.webmanifest', '/map-192.png', '/map-512.png']);
    await cache.put('/', index);
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(prefix) && key !== cacheName)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || request.method !== 'GET') return;
  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const response = await fetch(request, { signal: AbortSignal.timeout(4000) });
        if (response.ok) return response;
      } catch {
        // A saved route's query is parsed by the app from the browser URL.
      }
      return (await caches.match('/')) || Response.error();
    })());
    return;
  }

  if (!url.pathname.startsWith('/assets/') && !['/manifest.webmanifest', '/map-192.png', '/map-512.png'].includes(url.pathname)) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    const cached = await cache.match(request);
    if (cached) return cached;
    const response = await fetch(request);
    if (response.ok && response.status === 200) {
      try {
        await cache.put(request, response.clone());
      } catch {
        // Storage may be full. Keep serving the network response.
      }
    }
    return response;
  })());
});
