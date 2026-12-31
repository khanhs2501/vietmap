// Cache the application shell and optional offline map tiles along saved corridors.
const prefix = 'ban-do-viet-shell-';
const TILE_CACHE = 'ban-do-viet-tiles-v1';
const MAX_TILES = 350;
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
    const offlineAssets = html.match(/name="offline-assets" content="([^"]+)"/)?.[1];
    if (offlineAssets) assets.push(...offlineAssets.split(',').map(file => '/' + file));
    await cache.addAll([...new Set(assets), '/manifest.webmanifest', '/map-192.png', '/map-512.png']);
    await cache.put('/', index);
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter(key => key.startsWith(prefix) && key !== cacheName)
        .map(key => caches.delete(key)),
    );
    await self.clients.claim();
  })());
});

async function trimTileCache(cache) {
  const keys = await cache.keys();
  if (keys.length <= MAX_TILES) return;
  const excess = keys.length - MAX_TILES;
  await Promise.all(keys.slice(0, excess).map(req => cache.delete(req)));
}

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  // Network-first tile caching for OSM & OpenFreeMap so offline corridor packs remain usable.
  if (url.hostname === 'tile.openstreetmap.org' || url.hostname === 'tiles.openfreemap.org') {
    event.respondWith((async () => {
      const cache = await caches.open(TILE_CACHE);
      try {
        const response = await fetch(request, { signal: AbortSignal.timeout(4000) });
        if (response.ok && response.status === 200) {
          try {
            await cache.put(request, response.clone());
            void trimTileCache(cache);
          } catch {
            // Storage may be full. Keep serving the network response.
          }
        }
        return response;
      } catch {
        const cached = await cache.match(request);
        if (cached) return cached;
        return Response.error();
      }
    })());
    return;
  }

  if (url.origin !== self.location.origin) return;
  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const response = await fetch(request, { signal: AbortSignal.timeout(4000) });
        if (response.ok) return response;
      } catch {
        // A saved route's query is parsed by the app from the browser URL.
      }
      return (await (await caches.open(cacheName)).match('/')) || Response.error();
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
