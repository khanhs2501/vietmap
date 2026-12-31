import type { Place, TileLayerId, TravelMode } from '../types/map';

export interface UrlDirectionPoint {
  lat: number;
  lng: number;
  name: string;
}

export interface UrlMapState {
  lat?: number;
  lng?: number;
  zoom?: number;
  layer?: TileLayerId;
  selectedPlace?: Place;
  directions?: {
    mode: TravelMode;
    waypoints: UrlDirectionPoint[];
    avoidHighways?: boolean;
    avoidTolls?: boolean;
  };
}

const VALID_LAYERS = new Set<TileLayerId>(['standard', 'satellite', 'dark']);
const VALID_MODES = new Set<TravelMode>(['driving', 'motorcycle', 'cycling', 'walking']);

function parseNum(value: string | null): number | undefined {
  if (!value?.trim()) return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

function isValidLatLng(lat: number | undefined, lng: number | undefined): lat is number {
  return (
    lat !== undefined &&
    lng !== undefined &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

export function parseUrlState(search: string): UrlMapState {
  const params = new URLSearchParams(search);
  const state: UrlMapState = {};

  const lat = parseNum(params.get('lat'));
  const lng = parseNum(params.get('lng'));
  const zoom = parseNum(params.get('z'));
  if (isValidLatLng(lat, lng) && lng !== undefined) {
    state.lat = lat;
    state.lng = lng;
  }
  if (zoom !== undefined && zoom >= 0.8 && zoom <= 20) {
    state.zoom = zoom;
  }

  const layer = params.get('layer') as TileLayerId | null;
  if (layer && VALID_LAYERS.has(layer)) {
    state.layer = layer;
  }

  const rawWaypoints = params.get('wp');
  const wpParts = rawWaypoints ? rawWaypoints.split(';') : [];
  if (rawWaypoints && wpParts.length <= 8) {
    const modeParam = params.get('mode') as TravelMode | null;
    const mode: TravelMode = modeParam && VALID_MODES.has(modeParam) ? modeParam : 'driving';
    const rawNames = (params.get('wpn') || '').split('|');
    const waypoints: UrlDirectionPoint[] = [];

    wpParts.forEach((pair, idx) => {
      const [latStr, lngStr] = pair.split(',');
      const wpLat = parseNum(latStr ?? null);
      const wpLng = parseNum(lngStr ?? null);
      if (isValidLatLng(wpLat, wpLng) && wpLng !== undefined) {
        let decodedName = rawNames[idx] ?? '';
        try {
          decodedName = decodeURIComponent(decodedName);
        } catch {
          // Keep raw fallback string if malformed percent-encoding.
        }
        waypoints.push({
          lat: wpLat,
          lng: wpLng,
          name: decodedName || `${wpLat.toFixed(5)}, ${wpLng.toFixed(5)}`,
        });
      }
    });

    if (waypoints.length >= 2 && waypoints.length === wpParts.length) {
      const avoidHighways = mode === 'driving' && params.get('nohw') === '1' ? true : undefined;
      state.directions = {
        mode,
        waypoints,
        ...(avoidHighways ? { avoidHighways } : {}),
        ...(mode === 'driving' && params.get('notoll') === '1' ? { avoidTolls: true } : {}),
      };
      return state;
    }
  }

  const pLat = parseNum(params.get('plat'));
  const pLng = parseNum(params.get('plng'));
  if (isValidLatLng(pLat, pLng) && pLng !== undefined) {
    const pName = params.get('pname') || `${pLat.toFixed(5)}, ${pLng.toFixed(5)}`;
    const pAddr = params.get('paddr') || `${pLat.toFixed(6)}, ${pLng.toFixed(6)}`;
    state.selectedPlace = {
      id: `shared_${pLat.toFixed(5)}_${pLng.toFixed(5)}`,
      name: pName,
      address: pAddr,
      lat: pLat,
      lng: pLng,
      category: 'Địa điểm chia sẻ',
    };
  }

  return state;
}

export function buildUrlQuery(state: UrlMapState): string {
  const params = new URLSearchParams();

  if (state.lat !== undefined && state.lng !== undefined) {
    params.set('lat', state.lat.toFixed(5));
    params.set('lng', state.lng.toFixed(5));
  }
  if (state.zoom !== undefined) {
    const scale = state.zoom < 2 ? 10 : 2;
    params.set('z', String(Math.round(state.zoom * scale) / scale));
  }
  if (state.layer && state.layer !== 'standard') {
    params.set('layer', state.layer);
  }

  if (state.directions && state.directions.waypoints.length >= 2) {
    params.set('mode', state.directions.mode);
    if (state.directions.mode === 'driving' && state.directions.avoidHighways) {
      params.set('nohw', '1');
    }
    if (state.directions.mode === 'driving' && state.directions.avoidTolls) {
      params.set('notoll', '1');
    }
    params.set(
      'wp',
      state.directions.waypoints.map((w) => `${w.lat.toFixed(6)},${w.lng.toFixed(6)}`).join(';'),
    );
    params.set(
      'wpn',
      state.directions.waypoints
        .map((w) => encodeURIComponent(Array.from(w.name).slice(0, 60).join('')))
        .join('|'),
    );
  } else if (state.selectedPlace) {
    params.set('plat', state.selectedPlace.lat.toFixed(6));
    params.set('plng', state.selectedPlace.lng.toFixed(6));
    params.set('pname', state.selectedPlace.name.slice(0, 80));
    if (state.selectedPlace.address) {
      params.set('paddr', state.selectedPlace.address.slice(0, 140));
    }
  }

  const query = params.toString();
  return query ? `?${query}` : '';
}

export function syncUrlState(state: UrlMapState): void {
  if (typeof window === 'undefined') return;
  const nextSearch = buildUrlQuery(state);
  const nextUrl = `${window.location.pathname}${nextSearch}${window.location.hash}`;
  window.history.replaceState(null, '', nextUrl);
}
