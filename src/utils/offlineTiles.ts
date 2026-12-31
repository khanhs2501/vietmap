export const TILE_CACHE_NAME = 'ban-do-viet-tiles-v1';

export interface TileDescriptor {
  z: number;
  x: number;
  y: number;
  url: string;
}

export function latLngToTile(lat: number, lng: number, zoom: number): { x: number; y: number } {
  const z = Math.max(0, Math.floor(zoom));
  const clampedLat = Math.max(-85.05112878, Math.min(85.05112878, lat));
  const n = 2 ** z;
  const x = Math.floor(((lng + 180) / 360) * n);
  const latRad = (clampedLat * Math.PI) / 180;
  const y = Math.floor(((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n);
  return {
    x: Math.max(0, Math.min(n - 1, x)),
    y: Math.max(0, Math.min(n - 1, y)),
  };
}

export function collectCorridorTiles(
  coords: [number, number][],
  zooms: number[] = [11, 12, 13, 14],
  maxTiles = 120,
): TileDescriptor[] {
  if (coords.length === 0 || maxTiles <= 0) return [];
  const seen = new Set<string>();
  const tiles: TileDescriptor[] = [];

  // Sample evenly across the polyline so long highways stay well within the tile cap
  const sampleStep = Math.max(1, Math.floor(coords.length / 40));
  const sampled: [number, number][] = [];
  for (let i = 0; i < coords.length; i += sampleStep) {
    sampled.push(coords[i]);
  }
  const last = coords[coords.length - 1];
  if (sampled[sampled.length - 1] !== last) sampled.push(last);

  for (const z of zooms) {
    for (const [lat, lng] of sampled) {
      const { x, y } = latLngToTile(lat, lng, z);
      const key = `${z}/${x}/${y}`;
      if (seen.has(key)) continue;
      seen.add(key);
      tiles.push({
        z,
        x,
        y,
        url: `https://tile.openstreetmap.org/${z}/${x}/${y}.png`,
      });
      if (tiles.length >= maxTiles) return tiles;
    }
  }
  return tiles;
}

export async function downloadCorridorTiles(
  coords: [number, number][],
  onProgress?: (done: number, total: number) => void,
  signal?: AbortSignal,
): Promise<number> {
  if (typeof caches === 'undefined') return 0;
  const tiles = collectCorridorTiles(coords, [11, 12, 13, 14], 120);
  if (tiles.length === 0) return 0;

  const cache = await caches.open(TILE_CACHE_NAME);
  let saved = 0;
  for (let i = 0; i < tiles.length; i++) {
    if (signal?.aborted) break;
    const tile = tiles[i];
    try {
      const existing = await cache.match(tile.url);
      if (existing) {
        saved++;
      } else {
        const res = await fetch(tile.url, { mode: 'cors', signal });
        if (res.ok) {
          await cache.put(tile.url, res.clone());
          saved++;
        }
        // Polite 70ms spacing between uncached tile downloads
        await new Promise<void>((resolve) => {
          const t = setTimeout(resolve, 70);
          signal?.addEventListener(
            'abort',
            () => {
              clearTimeout(t);
              resolve();
            },
            { once: true },
          );
        });
      }
    } catch {
      // Skip individual tile errors silently
    }
    onProgress?.(i + 1, tiles.length);
  }
  return saved;
}

export async function getOfflineTileCacheCount(): Promise<number> {
  if (typeof caches === 'undefined') return 0;
  try {
    const cache = await caches.open(TILE_CACHE_NAME);
    const keys = await cache.keys();
    return keys.length;
  } catch {
    return 0;
  }
}

export async function clearOfflineTileCache(): Promise<void> {
  if (typeof caches === 'undefined') return;
  try {
    await caches.delete(TILE_CACHE_NAME);
  } catch {
    // Ignore cache delete errors
  }
}
