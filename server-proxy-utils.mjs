const OSRM_PREFIXES = {
  '/api/osrm/driving-de/': 'https://routing.openstreetmap.de/routed-car/route/v1/driving/',
  '/api/osrm/driving-main/': 'https://router.project-osrm.org/route/v1/driving/',
  '/api/osrm/cycling/': 'https://routing.openstreetmap.de/routed-bike/route/v1/bike/',
  '/api/osrm/walking/': 'https://routing.openstreetmap.de/routed-foot/route/v1/foot/',
};

export const OVERPASS_UPSTREAMS = [
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

function isSafePathSuffix(suffix) {
  if (!suffix) return false;
  if (
    suffix.includes('..') ||
    suffix.includes('@') ||
    suffix.includes('\\') ||
    suffix.includes('://') ||
    suffix.includes('//')
  ) {
    return false;
  }
  return /^[A-Za-z0-9.,;:+_-]+$/.test(suffix);
}

/**
 * Resolves an incoming `/api/*` request to a strictly allowlisted upstream target.
 * Returns null for unknown routes, disallowed methods, or unsafe path payloads (SSRF-safe).
 */
export function resolveProxyTarget(method, pathname, search = '') {
  const upperMethod = String(method || '').toUpperCase();
  const cleanPath = String(pathname || '');
  const cleanSearch = search && search.startsWith('?') ? search : search ? `?${search}` : '';

  if (
    cleanPath.includes('..') ||
    cleanPath.includes('@') ||
    cleanPath.includes('\\') ||
    cleanPath.includes('://')
  ) {
    return null;
  }

  if (upperMethod === 'POST' && cleanPath === '/api/valhalla/route') {
    return {
      urls: ['https://valhalla1.openstreetmap.de/route'],
      ttlMs: 90_000,
      kind: 'valhalla',
    };
  }

  if (upperMethod === 'POST' && cleanPath === '/api/valhalla/locate') {
    return {
      urls: ['https://valhalla1.openstreetmap.de/locate'],
      ttlMs: 60_000,
      kind: 'valhalla',
    };
  }

  if (upperMethod === 'POST' && cleanPath === '/api/overpass') {
    return {
      urls: [...OVERPASS_UPSTREAMS],
      ttlMs: 180_000,
      kind: 'overpass',
    };
  }

  if (upperMethod === 'GET') {
    for (const [prefix, upstreamBase] of Object.entries(OSRM_PREFIXES)) {
      if (cleanPath.startsWith(prefix)) {
        const rest = cleanPath.slice(prefix.length);
        if (!isSafePathSuffix(rest)) return null;
        return {
          urls: [`${upstreamBase}${rest}${cleanSearch}`],
          ttlMs: 90_000,
          kind: 'osrm',
        };
      }
    }

    if (cleanPath === '/api/geocode/nominatim/search') {
      return {
        urls: [`https://nominatim.openstreetmap.org/search${cleanSearch}`],
        ttlMs: 300_000,
        kind: 'geocode',
      };
    }
    if (cleanPath === '/api/geocode/nominatim/reverse') {
      return {
        urls: [`https://nominatim.openstreetmap.org/reverse${cleanSearch}`],
        ttlMs: 300_000,
        kind: 'geocode',
      };
    }
    if (cleanPath === '/api/geocode/photon/search') {
      return {
        urls: [`https://photon.komoot.io/api/${cleanSearch}`],
        ttlMs: 300_000,
        kind: 'geocode',
      };
    }
    if (cleanPath === '/api/geocode/photon/reverse') {
      return {
        urls: [`https://photon.komoot.io/reverse${cleanSearch}`],
        ttlMs: 300_000,
        kind: 'geocode',
      };
    }
  }

  return null;
}

/**
 * Simple bounded TTL + LRU cache implemented on top of JS Map insertion order.
 */
export class TtlLruCache {
  constructor(maxEntries = 200) {
    this.maxEntries = maxEntries;
    this.store = new Map();
  }

  get(key, now = Date.now()) {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (now >= entry.expiresAt) {
      this.store.delete(key);
      return undefined;
    }
    // Refresh recency
    this.store.delete(key);
    this.store.set(key, entry);
    return entry.value;
  }

  set(key, value, ttlMs, now = Date.now()) {
    if (ttlMs <= 0) return;
    if (this.store.has(key)) {
      this.store.delete(key);
    }
    this.store.set(key, {
      value,
      expiresAt: now + ttlMs,
    });
    while (this.store.size > this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey === undefined) break;
      this.store.delete(oldestKey);
    }
  }

  get size() {
    return this.store.size;
  }
}
