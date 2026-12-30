import type { CurrentSpeedLimit, LatLng, MapBounds, SpeedSign, TravelMode } from '../types/map';
import { haversineDistance } from '../utils/formatters';

interface OverpassElement {
  type: 'node' | 'way';
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

interface OverpassResponse {
  elements?: OverpassElement[];
}

interface ValhallaLocateEdge {
  speed?: number;
  classification?: {
    classification?: string;
  };
  edge_info?: {
    names?: string[];
    speed_limit?: number;
  };
}

interface ValhallaLocateItem {
  edges?: ValhallaLocateEdge[];
}

const OVERPASS_ENDPOINTS = [
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass-api.de/api/interpreter',
];

const signCache = new Map<string, SpeedSign[]>();
const MAX_CACHE_CELLS = 40;

export function parseOsmMaxspeed(raw?: string): number | null {
  if (!raw) return null;
  const normalized = raw.trim().toLowerCase();

  if (normalized === 'vn:urban') return 50;
  if (normalized === 'vn:rural') return 80;
  if (normalized === 'vn:motorway') return 100;
  if (normalized === 'none' || normalized === 'signals' || normalized === 'variable') {
    return null;
  }

  const mphMatch = normalized.match(/^(\d{1,3})\s*mph$/);
  if (mphMatch) {
    const val = Math.round(Number(mphMatch[1]) * 1.60934);
    return val >= 5 && val <= 160 ? val : null;
  }

  const kmhMatch = normalized.match(/^(\d{1,3})(?:\s*km\/?h)?$/);
  if (kmhMatch) {
    const val = Number(kmhMatch[1]);
    return val >= 5 && val <= 160 ? val : null;
  }

  return null;
}

function clampBox(bounds: MapBounds, maxHalfLat: number, maxHalfLng: number): string {
  const cLat = (bounds.north + bounds.south) / 2;
  const cLng = (bounds.east + bounds.west) / 2;
  const hLat = Math.min(maxHalfLat, Math.max(0.008, (bounds.north - bounds.south) / 2));
  const hLng = Math.min(maxHalfLng, Math.max(0.008, (bounds.east - bounds.west) / 2));
  return `${(cLat - hLat).toFixed(4)},${(cLng - hLng).toFixed(4)},${(cLat + hLat).toFixed(4)},${(cLng + hLng).toFixed(4)}`;
}

function dedupeSigns(rawSigns: SpeedSign[]): SpeedSign[] {
  const result: SpeedSign[] = [];
  for (const sign of rawSigns) {
    const tooClose = result.some((existing) => {
      if (existing.kind !== sign.kind) return false;
      if (sign.kind === 'maxspeed' && existing.speedLimit !== sign.speedLimit) return false;
      const dist = haversineDistance(existing, sign);
      if (sign.kind === 'camera') return dist < 120;
      if (sign.kind === 'traffic_light') return dist < 85;
      return dist < 180;
    });
    if (!tooClose) {
      result.push(sign);
    }
  }
  return result.slice(0, 100);
}

function linkTimeout(timeoutMs: number, externalSignal?: AbortSignal) {
  const controller = new AbortController();
  const timer = window.setTimeout(() => {
    controller.abort(new DOMException('Timeout', 'TimeoutError'));
  }, timeoutMs);
  const onAbort = () => controller.abort(externalSignal?.reason);
  if (externalSignal) {
    if (externalSignal.aborted) controller.abort(externalSignal.reason);
    else externalSignal.addEventListener('abort', onAbort, { once: true });
  }
  return {
    signal: controller.signal,
    cleanup: () => {
      window.clearTimeout(timer);
      if (externalSignal) externalSignal.removeEventListener('abort', onAbort);
    },
  };
}

export async function fetchSpeedSignsInBounds(
  bounds: MapBounds,
  externalSignal?: AbortSignal,
): Promise<SpeedSign[]> {
  const spanLat = bounds.north - bounds.south;
  const includeLights = spanLat < 0.1;
  const camBbox = clampBox(bounds, 0.06, 0.08);
  const signBbox = clampBox(bounds, 0.045, 0.06);
  const lightBbox = clampBox(bounds, 0.02, 0.025);

  const cacheKey = `${signBbox}|${includeLights ? lightBbox : 'nolight'}`;
  const cached = signCache.get(cacheKey);
  if (cached) return cached;

  // Partitioned Overpass query prevents dense traffic lights from crowding out cameras/maxspeed
  const queryParts = [
    '[out:json][timeout:9];',
    `node["highway"="speed_camera"](${camBbox});out tags 25;`,
    `node["enforcement"~"maxspeed|traffic_signals"](${camBbox});out tags 20;`,
    `node["traffic_sign"~"maxspeed"](${signBbox});out tags 25;`,
    `way["highway"]["maxspeed"](${signBbox});out center tags 45;`,
  ];
  if (includeLights) {
    queryParts.push(`node["highway"="traffic_signals"](${lightBbox});out tags 50;`);
  }
  const query = queryParts.join('');

  for (const endpoint of OVERPASS_ENDPOINTS) {
    const { signal, cleanup } = linkTimeout(10000, externalSignal);
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        body: `data=${encodeURIComponent(query)}`,
        signal,
      });
      if (!res.ok) continue;

      const data = (await res.json()) as OverpassResponse;
      const elements = data.elements ?? [];
      const parsed: SpeedSign[] = [];

      for (const el of elements) {
        const lat = el.type === 'node' ? el.lat : el.center?.lat;
        const lng = el.type === 'node' ? el.lon : el.center?.lon;
        if (lat === undefined || lng === undefined) continue;
        const tags = el.tags ?? {};

        if (tags.highway === 'speed_camera' || tags.enforcement) {
          const camLimit = parseOsmMaxspeed(tags.maxspeed);
          const isRedLight =
            tags.enforcement === 'traffic_signals' || tags.enforcement === 'red_light';
          parsed.push({
            id: `cam_${el.id}`,
            lat,
            lng,
            kind: 'camera',
            speedLimit: camLimit ?? undefined,
            roadName: tags.name || undefined,
            cameraNote: isRedLight
              ? 'Camera phạt nguội đèn đỏ'
              : 'Camera phạt nguội / bắn tốc độ',
          });
          continue;
        }

        if (tags.highway === 'traffic_signals') {
          parsed.push({
            id: `tl_${el.id}`,
            lat,
            lng,
            kind: 'traffic_light',
            roadName: tags.name || undefined,
          });
          continue;
        }

        const speed = parseOsmMaxspeed(tags.maxspeed);
        if (speed !== null) {
          parsed.push({
            id: `spd_${el.type}_${el.id}`,
            lat,
            lng,
            kind: 'maxspeed',
            speedLimit: speed,
            roadName: tags.name || tags.ref || undefined,
          });
        }
      }

      const deduped = dedupeSigns(parsed);
      if (signCache.size >= MAX_CACHE_CELLS) {
        const oldest = signCache.keys().next().value;
        if (oldest !== undefined) signCache.delete(oldest);
      }
      signCache.set(cacheKey, deduped);
      return deduped;
    } catch {
      if (externalSignal?.aborted) return [];
    } finally {
      cleanup();
    }
  }

  return [];
}

function estimateLimitFromRoadClass(
  roadClass: string | undefined,
  travelMode: TravelMode,
  fallbackSpeed?: number,
): number {
  const isMoto = travelMode === 'motorcycle';
  switch (roadClass) {
    case 'motorway':
      return isMoto ? 60 : 100;
    case 'trunk':
      return isMoto ? 60 : 80;
    case 'primary':
      return 60;
    case 'secondary':
    case 'tertiary':
      return 50;
    case 'unclassified':
    case 'residential':
      return 40;
    case 'living_street':
    case 'service_other':
      return 30;
    default:
      if (fallbackSpeed && fallbackSpeed > 0) {
        const rounded = Math.round(fallbackSpeed / 10) * 10;
        return Math.max(30, Math.min(isMoto ? 60 : 100, rounded));
      }
      return 50;
  }
}

export async function lookupRoadSpeedLimit(
  pos: LatLng,
  nearbySigns: SpeedSign[],
  travelMode: TravelMode,
  externalSignal?: AbortSignal,
): Promise<CurrentSpeedLimit | null> {
  let closestSign: SpeedSign | null = null;
  let closestDist = 130;
  for (const sign of nearbySigns) {
    if (sign.kind !== 'maxspeed' || !sign.speedLimit) continue;
    const d = haversineDistance(pos, sign);
    if (d < closestDist) {
      closestDist = d;
      closestSign = sign;
    }
  }
  if (closestSign && closestSign.speedLimit) {
    return {
      limitKmh: closestSign.speedLimit,
      roadName: closestSign.roadName,
      source: 'osm',
    };
  }

  const { signal, cleanup } = linkTimeout(4000, externalSignal);
  try {
    const res = await fetch('https://valhalla1.openstreetmap.de/locate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        locations: [{ lat: pos.lat, lon: pos.lng }],
        costing: travelMode === 'motorcycle' ? 'motorcycle' : 'auto',
        verbose: true,
      }),
      signal,
    });
    if (!res.ok) return null;

    const data = (await res.json()) as ValhallaLocateItem[];
    const edge = data[0]?.edges?.[0];
    if (!edge) return null;

    const roadName = edge.edge_info?.names?.[0]?.trim() || undefined;
    const tagged = edge.edge_info?.speed_limit;
    if (tagged && tagged >= 10 && tagged <= 150) {
      return {
        limitKmh: tagged,
        roadName,
        source: 'osm',
      };
    }

    const estimated = estimateLimitFromRoadClass(
      edge.classification?.classification,
      travelMode,
      edge.speed,
    );
    return {
      limitKmh: estimated,
      roadName,
      source: 'estimated',
    };
  } catch {
    return null;
  } finally {
    cleanup();
  }
}
