import type { SkySpecification, StyleSpecification } from 'maplibre-gl';
import type { CameraPerspective, TileLayerId } from '../types/map';
import { computeBearing, haversineDistance } from './formatters';

export const NAV_ZOOM_HOLD_MS = 30_000;

export interface Camera3DPreset {
  pitch: number;
  zoom: number;
  bearing: number;
  padding: { top: number; bottom: number; left: number; right: number };
}

/**
 * Compute shortest signed angular difference in [-180, 180] degrees
 * so 355° -> 5° turns smoothly by +10° instead of spinning -350°.
 */
export function shortestAngleDelta(fromDeg: number, toDeg: number): number {
  let delta = ((toDeg - fromDeg) % 360 + 540) % 360 - 180;
  if (delta === -180 && toDeg > fromDeg) delta = 180;
  return delta;
}

export interface SmoothNavCameraState {
  lng: number;
  lat: number;
  bearing: number;
  heading: number;
  zoom: number;
  pitch: number;
  paddingTop: number;
  paddingBottom: number;
}

/**
 * Frame-rate-independent exponential camera smoother for 60fps rAF navigation.
 * Uses shortestAngleDelta for bearing & heading wraps and converges cleanly to zero GPU churn.
 */
export function stepSmoothNavCamera(
  current: SmoothNavCameraState,
  target: SmoothNavCameraState,
  dtSeconds: number,
  options?: { lockZoom?: boolean },
): { state: SmoothNavCameraState; changed: boolean } {
  const lockZoom = options?.lockZoom ?? false;
  const dt = Math.max(0, Math.min(0.05, dtSeconds));

  const dLng = target.lng - current.lng;
  const dLat = target.lat - current.lat;
  const dBearing = shortestAngleDelta(current.bearing, target.bearing);
  const dHeading = shortestAngleDelta(current.heading, target.heading);
  const dZoom = lockZoom ? 0 : target.zoom - current.zoom;
  const dPitch = target.pitch - current.pitch;
  const dPadTop = target.paddingTop - current.paddingTop;
  const dPadBot = target.paddingBottom - current.paddingBottom;

  const converged =
    Math.abs(dLng) < 1e-7 &&
    Math.abs(dLat) < 1e-7 &&
    Math.abs(dBearing) < 0.05 &&
    Math.abs(dHeading) < 0.1 &&
    (lockZoom || Math.abs(dZoom) < 0.004) &&
    Math.abs(dPitch) < 0.05 &&
    Math.abs(dPadTop) < 0.5 &&
    Math.abs(dPadBot) < 0.5;

  if (converged) {
    return { state: current, changed: false };
  }

  if (dt === 0) {
    return { state: current, changed: false };
  }

  const fPos = 1 - Math.exp(-7.5 * dt);
  const fRot = 1 - Math.exp(-6.5 * dt);
  const fZoom = 1 - Math.exp(-4.5 * dt);
  const fPitch = 1 - Math.exp(-5.0 * dt);
  const fPad = 1 - Math.exp(-6.0 * dt);

  return {
    changed: true,
    state: {
      lng: Math.abs(dLng) < 1e-7 ? target.lng : current.lng + dLng * fPos,
      lat: Math.abs(dLat) < 1e-7 ? target.lat : current.lat + dLat * fPos,
      bearing: Math.abs(dBearing) < 0.05 ? target.bearing : current.bearing + dBearing * fRot,
      heading: Math.abs(dHeading) < 0.1 ? target.heading : current.heading + dHeading * fRot,
      zoom: lockZoom ? current.zoom : Math.abs(dZoom) < 0.004 ? target.zoom : current.zoom + dZoom * fZoom,
      pitch: Math.abs(dPitch) < 0.05 ? target.pitch : current.pitch + dPitch * fPitch,
      paddingTop:
        Math.abs(dPadTop) < 0.5 ? target.paddingTop : current.paddingTop + dPadTop * fPad,
      paddingBottom:
        Math.abs(dPadBot) < 0.5 ? target.paddingBottom : current.paddingBottom + dPadBot * fPad,
    },
  };
}

/**
 * Hold the user's manually chosen zoom during active navigation for 30s
 * before smoothly returning to default follow zoom.
 */
export function resolveNavigationZoom(
  defaultZoom: number,
  userZoom: number | null,
  holdUntilMs: number,
  nowMs = Date.now(),
): { zoom: number; holding: boolean; remainingSeconds: number } {
  if (userZoom !== null && Number.isFinite(userZoom) && nowMs < holdUntilMs) {
    return {
      zoom: userZoom,
      holding: true,
      remainingSeconds: Math.max(1, Math.ceil((holdUntilMs - nowMs) / 1000)),
    };
  }
  return { zoom: defaultZoom, holding: false, remainingSeconds: 0 };
}

/**
 * Look ~35m ahead along the route polyline to compute natural road tangent
 * bearing even when stationary at a light or moving at low GPS speed.
 */
export function computeRouteLookaheadBearing(
  coords: [number, number][],
  fromIndex: number,
  lookaheadMeters = 35,
): number | null {
  if (coords.length < 2) return null;
  const startIdx = Math.max(0, Math.min(coords.length - 2, fromIndex));
  const origin = { lat: coords[startIdx][0], lng: coords[startIdx][1] };

  let accumulated = 0;
  let target = { lat: coords[coords.length - 1][0], lng: coords[coords.length - 1][1] };
  for (let i = startIdx; i < coords.length - 1; i++) {
    const a = { lat: coords[i][0], lng: coords[i][1] };
    const b = { lat: coords[i + 1][0], lng: coords[i + 1][1] };
    accumulated += haversineDistance(a, b);
    if (accumulated >= lookaheadMeters) {
      target = b;
      break;
    }
  }

  if (haversineDistance(origin, target) < 0.5) return null;
  return computeBearing(origin, target);
}

/**
 * Resolve best direction of travel in degrees (0-360°):
 * - Simulation: prefers simulated GPS heading, falls back to route bearing.
 * - Real GPS: when moving >= 4 km/h prefer GPS heading; when stationary/slow
 *   prefer device compass heading, then GPS heading, then route lookahead bearing.
 */
export function resolveTravelHeading(options: {
  gpsHeading: number | null;
  speedKmh: number;
  deviceHeading: number | null;
  routeBearing: number | null;
  isSimulated: boolean;
}): number {
  const valid = (v: number | null): v is number => v !== null && Number.isFinite(v);
  if (options.isSimulated) {
    if (valid(options.gpsHeading)) return options.gpsHeading;
    if (valid(options.routeBearing)) return options.routeBearing;
    return 0;
  }
  if (valid(options.gpsHeading) && options.speedKmh >= 4) {
    return options.gpsHeading;
  }
  if (valid(options.deviceHeading)) {
    return options.deviceHeading;
  }
  if (valid(options.gpsHeading)) {
    return options.gpsHeading;
  }
  if (valid(options.routeBearing)) {
    return options.routeBearing;
  }
  return 0;
}

export function buildGlobeSky(isDark: boolean): SkySpecification {
  return {
    'sky-color': ['interpolate', ['linear'], ['zoom'], 4, '#020617', 7, isDark ? '#020617' : '#7dd3fc'],
    'horizon-color': ['interpolate', ['linear'], ['zoom'], 4, '#38bdf8', 7, isDark ? '#1e293b' : '#e0f2fe'],
    'sky-horizon-blend': 0.55,
    'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 1, 5, 0.85, 7, 0],
  };
}

export function getCamera3DPreset(
  perspective: CameraPerspective,
  options: {
    isNavigating: boolean;
    heading: number | null;
    fallbackBearing?: number;
    followHeading?: boolean;
    currentZoom?: number;
    viewportHeight?: number;
  },
): Camera3DPreset {
  const h = options.viewportHeight ?? 760;
  const followHeading = options.followHeading ?? true;
  const resolvedBearing = followHeading
    ? options.heading !== null && Number.isFinite(options.heading)
      ? options.heading
      : (options.fallbackBearing ?? 0)
    : 0;

  if (perspective === '2d') {
    return {
      pitch: 0,
      zoom: options.isNavigating
        ? Math.max(16.5, options.currentZoom ?? 16.5)
        : (options.currentZoom ?? 13),
      bearing: options.isNavigating || options.followHeading ? resolvedBearing : 0,
      padding: options.isNavigating
        ? { top: Math.round(h * 0.24), bottom: 80, left: 0, right: 0 }
        : { top: 0, bottom: 0, left: 0, right: 0 },
    };
  }

  if (perspective === '3d-first') {
    return {
      pitch: options.isNavigating ? 78 : 74,
      zoom: options.isNavigating ? 19.0 : Math.max(18.0, options.currentZoom ?? 18.2),
      bearing: resolvedBearing,
      padding: {
        top: options.isNavigating ? Math.round(h * 0.52) : Math.round(h * 0.38),
        bottom: options.isNavigating ? 56 : 0,
        left: 0,
        right: 0,
      },
    };
  }

  // '3d-third': elevated follow-camera similar to Google Maps / CarPlay
  return {
    pitch: options.isNavigating ? 62 : 58,
    zoom: options.isNavigating ? 17.4 : Math.max(15.8, options.currentZoom ?? 16.2),
    bearing: resolvedBearing,
    padding: {
      top: options.isNavigating ? Math.round(h * 0.36) : 60,
      bottom: options.isNavigating ? 96 : 40,
      left: 0,
      right: 0,
    },
  };
}

export function buildMapLibreStyle(
  layer: TileLayerId,
  showSatelliteLabels: boolean,
): string | StyleSpecification {
  if (layer === 'standard') {
    // Free vector tiles with native 3D extruded buildings and Vietnamese labels (zero API key)
    return 'https://tiles.openfreemap.org/styles/liberty';
  }

  if (layer === 'satellite') {
    const sources: StyleSpecification['sources'] = {
      'esri-imagery': {
        type: 'raster',
        tiles: [
          'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        ],
        tileSize: 256,
        maxzoom: 18,
        attribution: 'Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics',
      },
      openmaptiles: {
        type: 'vector',
        url: 'https://tiles.openfreemap.org/planet',
      },
    };

    const layers: StyleSpecification['layers'] = [
      {
        id: 'satellite-base',
        type: 'raster',
        source: 'esri-imagery',
        minzoom: 0,
        maxzoom: 22,
      },
      {
        id: 'satellite-buildings-3d',
        type: 'fill-extrusion',
        source: 'openmaptiles',
        'source-layer': 'building',
        minzoom: 15,
        filter: ['!', ['has', 'hide_3d']],
        paint: {
          'fill-extrusion-color': '#e2e8f0',
          'fill-extrusion-opacity': 0.28,
          'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 8],
          'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
        },
      },
    ];

    if (showSatelliteLabels) {
      sources['esri-places'] = {
        type: 'raster',
        tiles: [
          'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
        ],
        tileSize: 256,
        maxzoom: 18,
      };
      sources['esri-transport'] = {
        type: 'raster',
        tiles: [
          'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}',
        ],
        tileSize: 256,
        maxzoom: 18,
      };
      layers.push(
        {
          id: 'satellite-places',
          type: 'raster',
          source: 'esri-places',
          minzoom: 0,
          maxzoom: 22,
        },
        {
          id: 'satellite-street-labels',
          type: 'raster',
          source: 'esri-transport',
          minzoom: 16,
          maxzoom: 22,
        },
      );
    }

    return {
      version: 8,
      glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
      projection: { type: 'globe' },
      sky: buildGlobeSky(false),
      sources,
      layers,
    };
  }

  // Dark mode with sleek slate 3D buildings
  return {
    version: 8,
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    projection: { type: 'globe' },
    sky: buildGlobeSky(true),
    sources: {
      'esri-dark-base': {
        type: 'raster',
        tiles: [
          'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
        ],
        tileSize: 256,
        maxzoom: 16,
        attribution: 'Tiles &copy; Esri &mdash; Esri, HERE, Garmin, OpenStreetMap contributors',
      },
      'esri-dark-ref': {
        type: 'raster',
        tiles: [
          'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}',
        ],
        tileSize: 256,
        maxzoom: 16,
      },
      openmaptiles: {
        type: 'vector',
        url: 'https://tiles.openfreemap.org/planet',
      },
    },
    layers: [
      {
        id: 'dark-base',
        type: 'raster',
        source: 'esri-dark-base',
        minzoom: 0,
        maxzoom: 22,
      },
      {
        id: 'dark-buildings-3d',
        type: 'fill-extrusion',
        source: 'openmaptiles',
        'source-layer': 'building',
        minzoom: 15,
        filter: ['!', ['has', 'hide_3d']],
        paint: {
          'fill-extrusion-color': '#1e293b',
          'fill-extrusion-opacity': 0.86,
          'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 10],
          'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
        },
      },
      {
        id: 'dark-ref-labels',
        type: 'raster',
        source: 'esri-dark-ref',
        minzoom: 0,
        maxzoom: 22,
      },
    ],
  };
}

export function mobileSheetPadding(viewportHeight: number): number {
  const sheet = Math.min(0.65 * viewportHeight, Math.max(390, viewportHeight / 2));
  return Math.round(Math.min(sheet + 36, viewportHeight - 155));
}

export function isWebGLSupported(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    return Boolean(
      window.WebGLRenderingContext &&
        (canvas.getContext('webgl2') || canvas.getContext('webgl')),
    );
  } catch {
    return false;
  }
}
