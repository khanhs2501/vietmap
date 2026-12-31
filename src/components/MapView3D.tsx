import { memo, useEffect, useMemo, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import {
  AlertTriangle,
  Compass,
  Crosshair,
  Gauge,
  Loader2,
  LocateFixed,
  Minus,
  Navigation,
  Plus,
  X,
} from 'lucide-react';
import type {
  CameraPerspective,
  CommunityReport,
  ContextMenuState,
  CorridorPoi,
  FitBoundsTarget,
  FlyTarget,
  LatLng,
  LiveGpsFix,
  MapBounds,
  MapPickTarget,
  NavigationMode,
  NavigationProgress,
  Place,
  RouteOption,
  RouteStep,
  RouteTollBooth,
  SpeedSign,
  TileLayerId,
  TravelMode,
  Waypoint,
} from '../types/map';
import {
  buildGlobeSky,
  buildMapLibreStyle,
  computeRouteLookaheadBearing,
  getCamera3DPreset,
  mobileSheetPadding,
  resolveNavigationZoom,
  resolveTravelHeading,
  shortestAngleDelta,
  stepSmoothNavCamera,
  type SmoothNavCameraState,
} from '../utils/camera3d';
import { attachMapLongPress } from '../utils/mapLongPress';
import { useMapLoad } from '../hooks/useMapLoad';
import MapLoadOverlay from './MapLoadOverlay';
import {
  computePolylineLength,
  formatCoords,
  formatDistance,
  formatDuration,
  getWaypointLabel,
} from '../utils/formatters';
import { COMMUNITY_REPORT_LABELS } from '../services/communityService';
import { formatVnd } from '../services/tollService';
import { ManeuverGlyph } from './ManeuverGlyph';

interface MapView3DProps {
  onUseBasicMap?: () => void;
  perspective: CameraPerspective;
  initialCenter: LatLng;
  initialZoom: number;
  activeLayer: TileLayerId;
  showSatelliteLabels: boolean;
  showSpeedSigns: boolean;
  showSpeedHud: boolean;
  travelMode: TravelMode;
  selectedPlace: Place | null;
  quickInspectPlace: Place | null;
  categoryPlaces: Place[];
  categoryColor: string;
  waypoints: Waypoint[];
  routes: RouteOption[];
  selectedRouteIndex: number;
  activeStep: RouteStep | null;
  userLocation: LatLng | null;
  userAccuracy?: number | null;
  liveFix: LiveGpsFix | null;
  deviceHeading?: number | null;
  followHeading?: boolean;
  navigationMode: NavigationMode;
  navProgress: NavigationProgress | null;
  autoFollow: boolean;
  speedSigns: SpeedSign[];
  tollBooths?: RouteTollBooth[];
  communityReports?: CommunityReport[];
  showCommunityReports?: boolean;
  corridorPois?: CorridorPoi[];
  tomtomApiKey?: string;
  showTrafficOverlay?: boolean;
  currentUserUid?: string | null;
  measurePoints: LatLng[];
  locatingGps: boolean;
  flyTarget: FlyTarget | null;
  fitBoundsTarget: FitBoundsTarget | null;
  sidebarOpen: boolean;
  mapPickTarget: MapPickTarget;
  onMapMoveEnd: (center: LatLng, zoom: number, bounds: MapBounds) => void;
  onContextMenu: (menu: ContextMenuState) => void;
  onMapClick: (latlng: LatLng, source?: 'click' | 'hold') => void;
  onSelectRoute: (index: number) => void;
  onSelectCategoryPlace: (place: Place) => void;
  onDragWaypoint: (waypointId: string, latlng: LatLng) => void;
  onLocateMe: () => void;
  onToggleSpeedHud: () => void;
  onToggleFollowHeading?: () => void;
  onUserManualPan: () => void;
  onRecenter: () => void;
  onCancelMapPick: () => void;
  onConfirmReport?: (report: CommunityReport) => void;
  onResolveReport?: (report: CommunityReport) => void;
  onDeleteReport?: (reportId: string) => void;
  onAddCorridorStop?: (place: Place) => void;
  onOpenReportModal?: () => void;
}

const EMPTY_FC: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

function escapeHtml(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function toLineFeature(lngLatCoords: [number, number][]): GeoJSON.FeatureCollection {
  if (lngLatCoords.length < 2) return EMPTY_FC;
  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: {},
        geometry: {
          type: 'LineString',
          coordinates: lngLatCoords,
        },
      },
    ],
  };
}

function ensureRouteLayers(map: maplibregl.Map, isDark: boolean): void {
  if (!map.getSource('alt-routes-src')) {
    map.addSource('alt-routes-src', { type: 'geojson', data: EMPTY_FC });
  }
  if (!map.getLayer('alt-routes-layer')) {
    map.addLayer({
      id: 'alt-routes-layer',
      type: 'line',
      source: 'alt-routes-src',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': isDark ? '#94a3b8' : '#64748b',
        'line-width': 7,
        'line-opacity': 0.78,
      },
    });
  } else {
    map.setPaintProperty('alt-routes-layer', 'line-color', isDark ? '#94a3b8' : '#64748b');
  }
  if (!map.getLayer('alt-routes-hit')) {
    map.addLayer({
      id: 'alt-routes-hit',
      type: 'line',
      source: 'alt-routes-src',
      paint: { 'line-width': 18, 'line-opacity': 0 },
    });
  }

  if (!map.getSource('route-traveled-src')) {
    map.addSource('route-traveled-src', { type: 'geojson', data: EMPTY_FC });
  }
  if (!map.getLayer('route-traveled-layer')) {
    map.addLayer({
      id: 'route-traveled-layer',
      type: 'line',
      source: 'route-traveled-src',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': isDark ? '#475569' : '#94a3b8',
        'line-width': 9,
        'line-opacity': 0.65,
      },
    });
  } else {
    map.setPaintProperty('route-traveled-layer', 'line-color', isDark ? '#475569' : '#94a3b8');
  }

  if (!map.getSource('route-active-src')) {
    map.addSource('route-active-src', { type: 'geojson', data: EMPTY_FC });
  }
  if (!map.getLayer('route-glow-layer')) {
    map.addLayer({
      id: 'route-glow-layer',
      type: 'line',
      source: 'route-active-src',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#38bdf8',
        'line-width': 17,
        'line-opacity': 0.28,
      },
    });
  }
  if (!map.getLayer('route-casing-layer')) {
    map.addLayer({
      id: 'route-casing-layer',
      type: 'line',
      source: 'route-active-src',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#1e3a8a',
        'line-width': 13,
        'line-opacity': 0.95,
      },
    });
  }
  if (!map.getLayer('route-core-layer')) {
    map.addLayer({
      id: 'route-core-layer',
      type: 'line',
      source: 'route-active-src',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#2563eb',
        'line-width': 8.5,
        'line-opacity': 1,
      },
    });
  }
  if (!map.getLayer('route-arrows-layer')) {
    map.addLayer({
      id: 'route-arrows-layer',
      type: 'symbol',
      source: 'route-active-src',
      layout: {
        'symbol-placement': 'line',
        'symbol-spacing': 85,
        'text-field': '❯',
        'text-size': 15,
        'text-keep-upright': false,
        'text-allow-overlap': true,
        'text-ignore-placement': true,
      },
      paint: {
        'text-color': '#ffffff',
        'text-halo-color': '#1e3a8a',
        'text-halo-width': 1.2,
      },
    });
  }

  if (!map.getSource('measure-src')) {
    map.addSource('measure-src', { type: 'geojson', data: EMPTY_FC });
  }
  if (!map.getLayer('measure-casing-layer')) {
    map.addLayer({
      id: 'measure-casing-layer',
      type: 'line',
      source: 'measure-src',
      paint: { 'line-color': '#ffffff', 'line-width': 6, 'line-opacity': 0.9 },
    });
  }
  if (!map.getLayer('measure-core-layer')) {
    map.addLayer({
      id: 'measure-core-layer',
      type: 'line',
      source: 'measure-src',
      paint: { 'line-color': '#0f172a', 'line-width': 3, 'line-dasharray': [2.5, 2] },
    });
  }
}

function createVehicleMarkerEl(mode: TravelMode): HTMLDivElement {
  const wrap = document.createElement('div');
  wrap.className = 'nav-3d-puck';
  const modeBadge =
    mode === 'motorcycle'
      ? '<path d="M12 4l6 14-6-3.2L6 18 12 4z" fill="#fff"/>'
      : mode === 'driving'
        ? '<rect x="8.5" y="5" width="7" height="14" rx="3" fill="#fff"/><path d="M10 8h4v3h-4z" fill="#1d4ed8"/>'
        : '<path d="M12 3.5l6.5 16L12 15.5 5.5 19.5 12 3.5z" fill="#fff"/>';
  wrap.innerHTML = `
    <div style="position:relative;width:54px;height:54px;display:flex;align-items:center;justify-content:center;">
      <div class="nav-arrow-pulse" style="width:52px;height:52px;"></div>
      <div style="width:36px;height:36px;border-radius:9999px;background:linear-gradient(180deg,#3b82f6 0%,#1d4ed8 100%);border:3px solid #fff;box-shadow:0 6px 18px rgba(29,78,216,0.58);display:flex;align-items:center;justify-content:center;">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none">${modeBadge}</svg>
      </div>
    </div>
  `;
  return wrap;
}

function createSpeedSignMarkerEl(sign: SpeedSign): HTMLDivElement {
  const el = document.createElement('div');
  if (sign.kind === 'traffic_light') {
    el.title = `Đèn giao thông${sign.roadName ? ` — ${sign.roadName}` : ''}`;
    el.innerHTML = `<div style="width:18px;height:30px;border-radius:9px;background:#0f172a;border:2px solid #fff;box-shadow:0 2px 8px rgba(15,23,42,0.45);display:flex;flex-direction:column;align-items:center;justify-content:space-evenly;padding:2px 0;"><span style="width:6px;height:6px;border-radius:9999px;background:#ef4444;display:block;"></span><span style="width:6px;height:6px;border-radius:9999px;background:#facc15;display:block;"></span><span style="width:6px;height:6px;border-radius:9999px;background:#22c55e;display:block;"></span></div>`;
  } else if (sign.kind === 'camera') {
    el.title = `${sign.cameraNote || 'Camera phạt nguội / bắn tốc độ'}${sign.speedLimit ? ` (${sign.speedLimit} km/h)` : ''}`;
    el.innerHTML = `<div style="width:28px;height:28px;border-radius:9999px;background:#e11d48;border:2.5px solid #fff;box-shadow:0 2px 8px rgba(15,23,42,0.4);display:flex;align-items:center;justify-content:center;"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4"><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/></svg></div>`;
  } else {
    el.title = `Giới hạn ${sign.speedLimit} km/h${sign.roadName ? ` — ${sign.roadName}` : ''}`;
    const lbl = sign.speedLimit ? String(sign.speedLimit) : '!';
    el.innerHTML = `<div style="width:28px;height:28px;border-radius:9999px;background:#fff;border:3.5px solid #dc2626;box-shadow:0 2px 8px rgba(15,23,42,0.38);display:flex;align-items:center;justify-content:center;font-weight:800;font-size:${lbl.length >= 3 ? '10px' : '11px'};color:#0f172a;">${escapeHtml(lbl)}</div>`;
  }
  return el;
}

function createTollBoothMarkerEl(booth: RouteTollBooth): HTMLDivElement {
  const el = document.createElement('div');
  const isEntry = booth.boothRole === 'entry';
  const hasFee = booth.feeVnd !== null && booth.feeVnd > 0;
  const bg = isEntry ? '#0d9488' : hasFee ? '#d97706' : '#b45309';
  const label = isEntry ? 'ETC Vào' : hasFee ? formatVnd(booth.feeVnd!) : 'Thu phí';
  el.title = `${booth.name} — ${booth.expresswayName} (${booth.feeNote})`;
  el.innerHTML = `<div style="display:inline-flex;align-items:center;gap:4px;height:24px;padding:0 8px;border-radius:9999px;background:${bg};color:#fff;border:2px solid #fff;box-shadow:0 3px 10px rgba(15,23,42,0.42);font-family:'Be Vietnam Pro',system-ui,sans-serif;font-size:10px;font-weight:800;white-space:nowrap;line-height:1;"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;"><path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z"/><path d="M13 5v2"/><path d="M13 17v2"/><path d="M13 11v2"/></svg><span>${escapeHtml(label)}</span></div>`;
  return el;
}

function MapView3D({
  perspective,
  initialCenter,
  initialZoom,
  activeLayer,
  showSatelliteLabels,
  showSpeedSigns,
  showSpeedHud,
  travelMode,
  selectedPlace,
  quickInspectPlace,
  categoryPlaces,
  categoryColor,
  waypoints,
  routes,
  selectedRouteIndex,
  activeStep,
  userLocation,
  liveFix,
  deviceHeading = null,
  followHeading = true,
  navigationMode,
  navProgress,
  autoFollow,
  speedSigns,
  tollBooths = [],
  communityReports = [],
  showCommunityReports = true,
  corridorPois = [],
  tomtomApiKey = '',
  showTrafficOverlay = false,
  currentUserUid = null,
  measurePoints,
  locatingGps,
  flyTarget,
  fitBoundsTarget,
  sidebarOpen,
  mapPickTarget,
  onMapMoveEnd,
  onContextMenu,
  onMapClick,
  onSelectRoute,
  onSelectCategoryPlace,
  onDragWaypoint,
  onLocateMe,
  onToggleSpeedHud,
  onToggleFollowHeading,
  onUserManualPan,
  onRecenter,
  onCancelMapPick,
  onUseBasicMap,
  onConfirmReport,
  onResolveReport,
  onDeleteReport,
  onAddCorridorStop,
  onOpenReportModal,
}: MapView3DProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const compassIconRef = useRef<SVGSVGElement>(null);

  const [styleLoadedVersion, setStyleLoadedVersion] = useState(0);
  // Only coarse booleans live in React state so 60fps camera/heading updates never trigger re-renders
  const [isGlobeView, setIsGlobeView] = useState(initialZoom <= 5.5);
  const [showHorizonFade, setShowHorizonFade] = useState(
    (perspective === '3d-first' || perspective === '3d-third') && initialZoom > 6,
  );
  const [cursorCoords, setCursorCoords] = useState<LatLng | null>(null);

  const staticMarkersRef = useRef<maplibregl.Marker[]>([]);
  const signMarkersMapRef = useRef<Map<string, maplibregl.Marker>>(new Map());
  const tollMarkersMapRef = useRef<Map<string, maplibregl.Marker>>(new Map());
  const reportMarkersMapRef = useRef<Map<string, maplibregl.Marker>>(new Map());
  const corridorMarkersMapRef = useRef<Map<string, maplibregl.Marker>>(new Map());
  const vehicleMarkerRef = useRef<maplibregl.Marker | null>(null);
  const vehicleMarkerKindRef = useRef<'puck' | 'dot' | null>(null);
  const vehicleMarkerModeRef = useRef<TravelMode>(travelMode);
  const beaconMarkerRef = useRef<maplibregl.Marker | null>(null);

  const lastBearingRef = useRef<number>(0);
  const currentZoomRef = useRef<number>(initialZoom);
  const prevPerspectiveRef = useRef<CameraPerspective | null>(null);
  const prevNavRef = useRef<boolean>(false);
  const isRafCameraUpdateRef = useRef<boolean>(false);
  const lastNavBoundsEmitRef = useRef<number>(0);
  const camCurrentRef = useRef<SmoothNavCameraState | null>(null);
  const navCamTargetRef = useRef<SmoothNavCameraState | null>(null);
  const lastRouteSplitRef = useRef<{ routeId: string; mode: boolean; idx: number; ts: number }>({
    routeId: '',
    mode: false,
    idx: -1,
    ts: 0,
  });

  // Permanent user navigation zoom state (no auto-reset timer, no countdown UI)
  const userZoomRef = useRef<number | null>(null);
  const zoomHoldUntilRef = useRef<number>(0);
  const isUserZoomingRef = useRef<boolean>(false);
  const zoomReturnTimerRef = useRef<number | null>(null);
  const userZoomSafetyTimerRef = useRef<number | null>(null);

  const styleKey = `${activeLayer}|${showSatelliteLabels}`;
  const mapLoad = useMapLoad(styleKey);
  const { ready: mapLoadReady, failed: mapLoadFailed, attempt: mapLoadAttempt } = mapLoad;

  const isDark = activeLayer === 'dark';
  const activeLayerRef = useRef(activeLayer);
  activeLayerRef.current = activeLayer;
  const isDarkRef = useRef(isDark);
  isDarkRef.current = isDark;

  const isNavigating = navigationMode !== 'off';
  const activeRoute = routes[selectedRouteIndex] ?? null;
  const shouldRenderSpeedSigns =
    showSpeedSigns || isNavigating || showSpeedHud || activeRoute !== null;

  // Pre-convert active route coordinates once per route object instead of every GPS tick
  const activeRouteLngLat = useMemo<[number, number][]>(
    () => (activeRoute ? activeRoute.coordinates.map(([lat, lng]) => [lng, lat]) : []),
    [activeRoute],
  );

  const routeAheadBearing = useMemo(() => {
    if (!activeRoute || activeRoute.coordinates.length < 2) return null;
    return computeRouteLookaheadBearing(
      activeRoute.coordinates,
      navProgress?.nearestCoordIndex ?? 0,
    );
  }, [activeRoute, navProgress?.nearestCoordIndex]);

  const effectiveHeading = useMemo(
    () =>
      resolveTravelHeading({
        gpsHeading: liveFix?.heading ?? null,
        speedKmh: liveFix?.speedKmh ?? 0,
        deviceHeading,
        routeBearing: routeAheadBearing,
        isSimulated: navigationMode === 'simulate',
      }),
    [liveFix?.heading, liveFix?.speedKmh, deviceHeading, routeAheadBearing, navigationMode],
  );

  const callbacksRef = useRef({
    onMapMoveEnd,
    onContextMenu,
    onMapClick,
    onSelectRoute,
    onSelectCategoryPlace,
    onDragWaypoint,
    onUserManualPan,
    navigationMode,
    autoFollow,
  });
  callbacksRef.current = {
    onMapMoveEnd,
    onContextMenu,
    onMapClick,
    onSelectRoute,
    onSelectCategoryPlace,
    onDragWaypoint,
    onUserManualPan,
    navigationMode,
    autoFollow,
  };

  const syncCoarseViewFlags = (zoom: number, pitch: number) => {
    currentZoomRef.current = zoom;
    setIsGlobeView(zoom <= 5.5);
    setShowHorizonFade(pitch >= 50 && zoom > 6);
  };

  const setCompassRotationDom = (bearing: number) => {
    if (compassIconRef.current) {
      compassIconRef.current.style.transform = `rotate(${(-bearing).toFixed(1)}deg)`;
    }
  };

  const clearZoomHold = () => {
    if (zoomReturnTimerRef.current !== null) {
      window.clearTimeout(zoomReturnTimerRef.current);
      zoomReturnTimerRef.current = null;
    }
    userZoomRef.current = null;
    zoomHoldUntilRef.current = 0;
  };

  // User-chosen zoom is kept permanently for the whole navigation session.
  const scheduleUserZoomHold = (targetZoom: number) => {
    userZoomRef.current = targetZoom;
    zoomHoldUntilRef.current = Number.POSITIVE_INFINITY;
  };

  const currentNavStep =
    activeRoute && navProgress ? activeRoute.steps[navProgress.currentStepIndex] ?? null : null;

  // Initialize MapLibre instance once with WebGL tuning & Globe projection
  useEffect(() => {
    const container = containerRef.current;
    if (!container || mapRef.current) return;

    const preset = getCamera3DPreset(perspective, {
      isNavigating,
      heading: effectiveHeading,
      fallbackBearing: routeAheadBearing ?? 0,
      followHeading,
      currentZoom: initialZoom,
      viewportHeight: window.innerHeight,
    });

    const map = new maplibregl.Map({
      container,
      style: buildMapLibreStyle(activeLayer, showSatelliteLabels),
      center: [initialCenter.lng, initialCenter.lat],
      zoom: initialZoom,
      minZoom: 0.8,
      maxZoom: 20,
      pitch: preset.pitch,
      bearing: preset.bearing,
      maxPitch: 85,
      renderWorldCopies: false,
      pixelRatio: Math.min(window.devicePixelRatio || 1, 1.5),
      fadeDuration: 150,
      maxTileCacheSize: 64,
      canvasContextAttributes: { antialias: false, powerPreference: 'high-performance' },
      attributionControl: false,
    });

    map.addControl(
      new maplibregl.ScaleControl({ maxWidth: 110, unit: 'metric' }),
      'bottom-right',
    );

    lastBearingRef.current = preset.bearing;
    setCompassRotationDom(preset.bearing);
    syncCoarseViewFlags(initialZoom, preset.pitch);

    const emitBounds = (force = false) => {
      if (isRafCameraUpdateRef.current) return;
      const now = Date.now();
      if (!force && callbacksRef.current.navigationMode !== 'off') {
        if (now - lastNavBoundsEmitRef.current < 2500) return;
      }
      lastNavBoundsEmitRef.current = now;
      const c = map.getCenter();
      const b = map.getBounds();
      const z = map.getZoom();
      syncCoarseViewFlags(z, map.getPitch());
      callbacksRef.current.onMapMoveEnd(
        { lat: c.lat, lng: c.lng },
        z,
        {
          north: b.getNorth(),
          south: b.getSouth(),
          east: b.getEast(),
          west: b.getWest(),
        },
      );
    };

    const hasOrigEvent = (ev: unknown): boolean =>
      typeof ev === 'object' &&
      ev !== null &&
      Boolean((ev as { originalEvent?: unknown }).originalEvent);

    map.on('error', (e) => {
      if (
        !('sourceId' in e) ||
        ['openmaptiles', 'esri-imagery', 'esri-dark-base'].includes(String(e.sourceId))
      ) {
        mapLoadFailed();
      }
    });
    map.on('sourcedata', (e) => {
      const baseId =
        activeLayerRef.current === 'standard'
          ? 'openmaptiles'
          : activeLayerRef.current === 'satellite'
            ? 'esri-imagery'
            : 'esri-dark-base';
      if (e.sourceId === baseId && e.tile) {
        mapLoadReady();
      }
    });
    map.on('webglcontextlost', mapLoadFailed);

    map.on('style.load', () => {
      try {
        map.setProjection({ type: 'globe' });
        map.setSky(buildGlobeSky(isDarkRef.current));
      } catch {
        // Graceful fallback if GPU doesn't support globe sky
      }
      setStyleLoadedVersion((v) => v + 1);
    });

    map.on('load', () => emitBounds(true));
    map.on('moveend', () => emitBounds(false));
    map.on('zoomstart', (e) => {
      if (hasOrigEvent(e) && callbacksRef.current.navigationMode !== 'off') {
        isUserZoomingRef.current = true;
      }
    });
    map.on('zoom', (e) => {
      if (isRafCameraUpdateRef.current) return;
      const z = map.getZoom();
      currentZoomRef.current = z;
      if (hasOrigEvent(e) && callbacksRef.current.navigationMode !== 'off') {
        scheduleUserZoomHold(z);
      }
    });
    map.on('zoomend', (e) => {
      if (isRafCameraUpdateRef.current) return;
      isUserZoomingRef.current = false;
      const z = map.getZoom();
      syncCoarseViewFlags(z, map.getPitch());
      if (hasOrigEvent(e) && callbacksRef.current.navigationMode !== 'off') {
        scheduleUserZoomHold(z);
      }
    });
    map.on('rotate', () => {
      if (isRafCameraUpdateRef.current) return;
      const b = map.getBearing();
      setCompassRotationDom(b);
    });
    map.on('pitch', () => {
      if (isRafCameraUpdateRef.current) return;
      setShowHorizonFade(map.getPitch() >= 50 && map.getZoom() > 6);
    });

    map.on('dragstart', () => {
      callbacksRef.current.onUserManualPan();
    });

    map.on('click', (e) => {
      const altLayers = map.getLayer('alt-routes-hit') ? ['alt-routes-hit'] : [];
      if (altLayers.length > 0 && callbacksRef.current.navigationMode === 'off') {
        const feats = map.queryRenderedFeatures(e.point, { layers: altLayers });
        if (feats.length > 0) {
          const idx = Number(feats[0].properties?.routeIndex);
          if (Number.isFinite(idx)) {
            callbacksRef.current.onSelectRoute(idx);
            return;
          }
        }
      }
      callbacksRef.current.onMapClick({ lat: e.lngLat.lat, lng: e.lngLat.lng });
    });

    map.on('mousemove', (e) => {
      if (callbacksRef.current.navigationMode !== 'off') return;
      setCursorCoords({ lat: e.lngLat.lat, lng: e.lngLat.lng });
      if (!map.getLayer('alt-routes-hit')) {
        map.getCanvas().style.cursor = '';
        return;
      }
      const feats = map.queryRenderedFeatures(e.point, { layers: ['alt-routes-hit'] });
      map.getCanvas().style.cursor = feats.length > 0 ? 'pointer' : '';
    });

    map.on('mouseout', () => {
      setCursorCoords(null);
    });

    map.on('contextmenu', (e) => {
      e.preventDefault();
      callbacksRef.current.onContextMenu({
        x: e.originalEvent.clientX,
        y: e.originalEvent.clientY,
        latlng: { lat: e.lngLat.lat, lng: e.lngLat.lng },
      });
    });

    const detachLongPress = attachMapLongPress(container, (x, y) => {
      const lngLat = map.unproject([x, y]);
      const proj = map.project(lngLat);
      if (Math.hypot(proj.x - x, proj.y - y) <= 2) {
        callbacksRef.current.onMapClick({ lat: lngLat.lat, lng: lngLat.wrap().lng }, 'hold');
      }
    });

    mapRef.current = map;

    return () => {
      detachLongPress();
      clearZoomHold();
      if (userZoomSafetyTimerRef.current !== null) {
        window.clearTimeout(userZoomSafetyTimerRef.current);
        userZoomSafetyTimerRef.current = null;
      }
      staticMarkersRef.current.forEach((m) => m.remove());
      staticMarkersRef.current = [];
      signMarkersMapRef.current.forEach((m) => m.remove());
      signMarkersMapRef.current.clear();
      tollMarkersMapRef.current.forEach((m) => m.remove());
      tollMarkersMapRef.current.clear();
      reportMarkersMapRef.current.forEach((m) => m.remove());
      reportMarkersMapRef.current.clear();
      corridorMarkersMapRef.current.forEach((m) => m.remove());
      corridorMarkersMapRef.current.clear();
      vehicleMarkerRef.current?.remove();
      vehicleMarkerRef.current = null;
      vehicleMarkerKindRef.current = null;
      beaconMarkerRef.current?.remove();
      beaconMarkerRef.current = null;
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Update MapLibre style whenever base layer, satellite labels, or retry attempt change
  const lastStyleKeyRef = useRef(`${styleKey}|${mapLoadAttempt}`);
  useEffect(() => {
    const map = mapRef.current;
    const key = `${styleKey}|${mapLoadAttempt}`;
    if (!map || key === lastStyleKeyRef.current) return;
    lastStyleKeyRef.current = key;
    map.setStyle(buildMapLibreStyle(activeLayer, showSatelliteLabels), { diff: false });
  }, [activeLayer, showSatelliteLabels, styleKey, mapLoadAttempt]);

  // Keep latest navigation camera target in ref (zero map.easeTo inside React effects!)
  useEffect(() => {
    if (!isNavigating || !autoFollow || !liveFix) {
      navCamTargetRef.current = null;
      return;
    }

    const preset = getCamera3DPreset(perspective, {
      isNavigating: true,
      heading: effectiveHeading,
      fallbackBearing: routeAheadBearing ?? 0,
      followHeading,
      currentZoom: currentZoomRef.current,
      viewportHeight: window.innerHeight,
    });

    const nextBearing = followHeading
      ? lastBearingRef.current + shortestAngleDelta(lastBearingRef.current, preset.bearing)
      : 0;
    lastBearingRef.current = nextBearing;

    navCamTargetRef.current = {
      lng: liveFix.lng,
      lat: liveFix.lat,
      bearing: nextBearing,
      heading: effectiveHeading,
      zoom: preset.zoom,
      pitch: preset.pitch,
      paddingTop: preset.padding.top,
      paddingBottom: preset.padding.bottom,
    };
  }, [
    isNavigating,
    autoFollow,
    liveFix,
    perspective,
    effectiveHeading,
    routeAheadBearing,
    followHeading,
  ]);

  // Smoothly apply perspective switches when NOT actively following in navigation (rAF handles nav+follow)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (prevPerspectiveRef.current === null) {
      prevPerspectiveRef.current = perspective;
      prevNavRef.current = isNavigating;
      return;
    }

    const changed = prevPerspectiveRef.current !== perspective || prevNavRef.current !== isNavigating;
    if (!changed) return;

    prevPerspectiveRef.current = perspective;
    prevNavRef.current = isNavigating;
    clearZoomHold();

    if (isNavigating && autoFollow) {
      return;
    }

    const anchor: LatLng | null =
      liveFix ??
      (isNavigating && activeRoute?.coordinates[0]
        ? { lat: activeRoute.coordinates[0][0], lng: activeRoute.coordinates[0][1] }
        : null);

    const preset = getCamera3DPreset(perspective, {
      isNavigating,
      heading: effectiveHeading,
      fallbackBearing: isNavigating ? (routeAheadBearing ?? 0) : map.getBearing(),
      followHeading,
      currentZoom: map.getZoom(),
      viewportHeight: window.innerHeight,
    });

    const targetBearing = followHeading
      ? lastBearingRef.current + shortestAngleDelta(lastBearingRef.current, preset.bearing)
      : 0;
    lastBearingRef.current = targetBearing;

    if (perspective === '2d') {
      map.easeTo({
        ...(anchor ? { center: [anchor.lng, anchor.lat] as [number, number] } : {}),
        ...(isNavigating ? { zoom: preset.zoom } : {}),
        pitch: 0,
        bearing: isNavigating ? targetBearing : 0,
        padding: preset.padding,
        duration: 550,
      });
      return;
    }

    map.easeTo({
      ...(anchor ? { center: [anchor.lng, anchor.lat] as [number, number] } : {}),
      zoom: preset.zoom,
      pitch: preset.pitch,
      bearing: targetBearing,
      padding: preset.padding,
      duration: 650,
    });
  }, [perspective, isNavigating, autoFollow]);

  // Dedicated 60fps requestAnimationFrame camera & vehicle puck loop during navigation
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !isNavigating || !autoFollow) {
      camCurrentRef.current = null;
      return;
    }

    let rafId = 0;
    let lastTs = performance.now();

    const frame = (now: number) => {
      const dt = Math.max(0, Math.min(0.05, (now - lastTs) / 1000));
      lastTs = now;

      const target = navCamTargetRef.current;
      if (target) {
        if (!camCurrentRef.current) {
          const c = map.getCenter();
          const pad = map.getPadding();
          camCurrentRef.current = {
            lng: c.lng,
            lat: c.lat,
            bearing: map.getBearing(),
            heading: target.heading,
            zoom: map.getZoom(),
            pitch: map.getPitch(),
            paddingTop: pad.top ?? 0,
            paddingBottom: pad.bottom ?? 0,
          };
        }

        if (isUserZoomingRef.current) {
          camCurrentRef.current.zoom = map.getZoom();
        } else {
          const zoomState = resolveNavigationZoom(
            target.zoom,
            userZoomRef.current,
            zoomHoldUntilRef.current,
          );
          const stepped = stepSmoothNavCamera(
            camCurrentRef.current,
            { ...target, zoom: zoomState.zoom },
            dt,
          );
          if (stepped.changed) {
            const s = stepped.state;
            camCurrentRef.current = s;
            currentZoomRef.current = s.zoom;
            isRafCameraUpdateRef.current = true;
            map.jumpTo({
              center: [s.lng, s.lat],
              zoom: s.zoom,
              pitch: s.pitch,
              bearing: s.bearing,
              padding: {
                top: Math.round(s.paddingTop),
                bottom: Math.round(s.paddingBottom),
                left: 0,
                right: 0,
              },
            });
            isRafCameraUpdateRef.current = false;

            setCompassRotationDom(s.bearing);
            if (vehicleMarkerRef.current && vehicleMarkerKindRef.current === 'puck') {
              vehicleMarkerRef.current.setLngLat([s.lng, s.lat]).setRotation(s.heading);
            }
            const nextHorizon = s.pitch >= 50 && s.zoom > 6;
            setShowHorizonFade((prev) => (prev === nextHorizon ? prev : nextHorizon));

            const nowMs = Date.now();
            if (nowMs - lastNavBoundsEmitRef.current >= 2500) {
              lastNavBoundsEmitRef.current = nowMs;
              const b = map.getBounds();
              callbacksRef.current.onMapMoveEnd(
                { lat: s.lat, lng: s.lng },
                s.zoom,
                {
                  north: b.getNorth(),
                  south: b.getSouth(),
                  east: b.getEast(),
                  west: b.getWest(),
                },
              );
            }
          }
        }
      }

      rafId = window.requestAnimationFrame(frame);
    };

    rafId = window.requestAnimationFrame(frame);
    return () => {
      window.cancelAnimationFrame(rafId);
      camCurrentRef.current = null;
    };
  }, [isNavigating, autoFollow]);

  // Also orient map toward real direction of travel when Speed HUD is active outside navigation
  useEffect(() => {
    const map = mapRef.current;
    if (!map || isNavigating || !showSpeedHud || currentZoomRef.current <= 6) return;
    if (isUserZoomingRef.current) return;

    const targetBearing = followHeading
      ? lastBearingRef.current + shortestAngleDelta(lastBearingRef.current, effectiveHeading)
      : 0;
    if (Math.abs(shortestAngleDelta(lastBearingRef.current, targetBearing)) < 1.5) return;
    lastBearingRef.current = targetBearing;

    map.easeTo({
      bearing: targetBearing,
      duration: 260,
    });
  }, [isNavigating, showSpeedHud, followHeading, effectiveHeading]);

  // Handle one-off flyTo requests
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !flyTarget) return;
    map.flyTo({
      center: [flyTarget.lng, flyTarget.lat],
      zoom: flyTarget.zoom,
      offset:
        window.innerWidth < 768 && sidebarOpen && selectedPlace
          ? [0, (156 - mobileSheetPadding(window.innerHeight)) / 2]
          : [0, 0],
      duration: 850,
    });
  }, [flyTarget]);

  // Handle fitBounds requests
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !fitBoundsTarget || isNavigating) return;
    const isDesktop = window.innerWidth >= 768;
    const [[minLat, minLng], [maxLat, maxLng]] = fitBoundsTarget.bounds;
    map.fitBounds(
      [
        [minLng, minLat],
        [maxLng, maxLat],
      ],
      {
        padding: {
          top: 84,
          bottom: isDesktop ? 72 : mobileSheetPadding(window.innerHeight),
          left: isDesktop && sidebarOpen ? 430 : 36,
          right: isDesktop ? 76 : 36,
        },
        maxZoom: 16.5,
        duration: 700,
      },
    );
  }, [fitBoundsTarget, sidebarOpen, isNavigating]);

  // Effect A: Ensure persistent GeoJSON sources & layers once per style load / theme change (zero teardown)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || styleLoadedVersion === 0) return;
    ensureRouteLayers(map, isDark);
  }, [styleLoadedVersion, isDark]);

  // Effect B: Update alternative routes & measure GeoJSON via setData
  useEffect(() => {
    const map = mapRef.current;
    if (!map || styleLoadedVersion === 0) return;

    const altSrc = map.getSource('alt-routes-src') as maplibregl.GeoJSONSource | undefined;
    if (altSrc) {
      const altFeatures: GeoJSON.Feature[] = !isNavigating
        ? routes
            .map((r, idx) =>
              idx === selectedRouteIndex
                ? null
                : {
                    type: 'Feature' as const,
                    properties: { routeIndex: idx },
                    geometry: {
                      type: 'LineString' as const,
                      coordinates: r.coordinates.map(([lat, lng]) => [lng, lat]),
                    },
                  },
            )
            .filter((f): f is NonNullable<typeof f> => f !== null)
        : [];
      altSrc.setData({ type: 'FeatureCollection', features: altFeatures });
    }

    const measureSrc = map.getSource('measure-src') as maplibregl.GeoJSONSource | undefined;
    if (measureSrc) {
      measureSrc.setData(toLineFeature(measurePoints.map((p) => [p.lng, p.lat])));
    }
  }, [styleLoadedVersion, routes, selectedRouteIndex, isNavigating, measurePoints]);

  // Effect C: Update active/traveled route ribbon via setData (throttled during navigation)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || styleLoadedVersion === 0) return;

    const traveledSrc = map.getSource('route-traveled-src') as maplibregl.GeoJSONSource | undefined;
    const activeSrc = map.getSource('route-active-src') as maplibregl.GeoJSONSource | undefined;
    if (!traveledSrc || !activeSrc) return;

    if (!activeRoute || activeRouteLngLat.length < 2) {
      traveledSrc.setData(EMPTY_FC);
      activeSrc.setData(EMPTY_FC);
      lastRouteSplitRef.current = { routeId: '', mode: isNavigating, idx: -1, ts: 0 };
      return;
    }

    const nearestIdx = navProgress?.nearestCoordIndex ?? -1;
    const now = Date.now();
    const prev = lastRouteSplitRef.current;
    const sameRouteAndMode = prev.routeId === activeRoute.id && prev.mode === isNavigating;

    if (
      isNavigating &&
      sameRouteAndMode &&
      prev.idx === nearestIdx &&
      now - prev.ts < 600
    ) {
      return;
    }
    lastRouteSplitRef.current = {
      routeId: activeRoute.id,
      mode: isNavigating,
      idx: nearestIdx,
      ts: now,
    };

    if (isNavigating && navProgress) {
      const idx = Math.max(0, Math.min(activeRouteLngLat.length - 1, navProgress.nearestCoordIndex));
      const snapped: [number, number] = [
        navProgress.snappedPoint.lng,
        navProgress.snappedPoint.lat,
      ];
      traveledSrc.setData(toLineFeature([...activeRouteLngLat.slice(0, idx + 1), snapped]));
      activeSrc.setData(toLineFeature([snapped, ...activeRouteLngLat.slice(idx + 1)]));
    } else {
      traveledSrc.setData(EMPTY_FC);
      activeSrc.setData(toLineFeature(activeRouteLngLat));
    }
  }, [
    styleLoadedVersion,
    activeRoute,
    activeRouteLngLat,
    isNavigating,
    navProgress?.nearestCoordIndex,
    navProgress?.snappedPoint.lat,
    navProgress?.snappedPoint.lng,
  ]);

  // Vehicle / Rider 3D Puck marker or static pulsing GPS dot (hidden in 1st-person POV)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const showPuck =
      perspective !== '3d-first' && (liveFix !== null || (isNavigating && activeRoute));
    const showDot = !showPuck && perspective !== '3d-first' && userLocation !== null;

    if (!showPuck && !showDot) {
      vehicleMarkerRef.current?.remove();
      vehicleMarkerRef.current = null;
      vehicleMarkerKindRef.current = null;
      return;
    }

    const desiredKind: 'puck' | 'dot' = showPuck ? 'puck' : 'dot';
    if (
      vehicleMarkerRef.current &&
      (vehicleMarkerKindRef.current !== desiredKind ||
        (desiredKind === 'puck' && vehicleMarkerModeRef.current !== travelMode))
    ) {
      vehicleMarkerRef.current.remove();
      vehicleMarkerRef.current = null;
      vehicleMarkerKindRef.current = null;
    }

    if (desiredKind === 'puck') {
      const pos: LatLng =
        liveFix ??
        (activeRoute?.coordinates[0]
          ? { lat: activeRoute.coordinates[0][0], lng: activeRoute.coordinates[0][1] }
          : userLocation ?? initialCenter);
      const heading = effectiveHeading;

      if (!vehicleMarkerRef.current) {
        const el = createVehicleMarkerEl(travelMode);
        vehicleMarkerRef.current = new maplibregl.Marker({
          element: el,
          rotationAlignment: 'map',
          pitchAlignment: 'map',
        })
          .setLngLat([pos.lng, pos.lat])
          .setRotation(heading)
          .addTo(map);
        vehicleMarkerKindRef.current = 'puck';
        vehicleMarkerModeRef.current = travelMode;
      } else if (!isNavigating || !autoFollow) {
        // During active nav+follow, rAF loop drives puck position/rotation in lockstep with the camera
        vehicleMarkerRef.current.setLngLat([pos.lng, pos.lat]).setRotation(heading);
      }
    } else if (userLocation) {
      if (!vehicleMarkerRef.current) {
        const el = document.createElement('div');
        el.innerHTML =
          '<div class="gps-marker-wrapper"><div class="gps-marker-pulse"></div><div class="gps-marker-dot"></div></div>';
        vehicleMarkerRef.current = new maplibregl.Marker({ element: el })
          .setLngLat([userLocation.lng, userLocation.lat])
          .addTo(map);
        vehicleMarkerKindRef.current = 'dot';
      } else {
        vehicleMarkerRef.current.setLngLat([userLocation.lng, userLocation.lat]);
      }
    }
  }, [
    perspective,
    liveFix,
    isNavigating,
    autoFollow,
    activeRoute,
    travelMode,
    userLocation,
    initialCenter,
    effectiveHeading,
  ]);

  // Upcoming turn / selected step pulsing beacon in 3D space
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const targetStep = isNavigating ? currentNavStep : activeStep;
    if (!targetStep) {
      beaconMarkerRef.current?.remove();
      beaconMarkerRef.current = null;
      return;
    }

    if (!beaconMarkerRef.current) {
      const el = document.createElement('div');
      el.innerHTML = `<div class="maneuver-marker-wrapper"><div class="maneuver-marker-ring" style="border-color:#06b6d4;background:rgba(6,182,212,0.22);"></div><div class="maneuver-marker-core" style="background:#06b6d4;"></div></div>`;
      beaconMarkerRef.current = new maplibregl.Marker({ element: el })
        .setLngLat([targetStep.location.lng, targetStep.location.lat])
        .addTo(map);
    } else {
      beaconMarkerRef.current.setLngLat([targetStep.location.lng, targetStep.location.lat]);
    }
  }, [isNavigating, currentNavStep, activeStep]);

  // Static HTML markers pool (waypoints, place pin, quick pin, POIs, route callouts, measure dots)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    staticMarkersRef.current.forEach((m) => m.remove());
    staticMarkersRef.current = [];

    const placedWaypoints = waypoints.filter((w) => w.place !== null);

    waypoints.forEach((wp, idx) => {
      if (!wp.place) return;
      if (isNavigating && idx === 0) return;
      const isOrigin = idx === 0;
      const isDest = idx === waypoints.length - 1;
      const bg = isOrigin ? '#059669' : isDest ? '#dc2626' : '#d97706';
      const label = getWaypointLabel(idx, waypoints.length);
      const el = document.createElement('div');
      el.innerHTML = `<div style="width:32px;height:32px;border-radius:9999px;background:${bg};color:#fff;border:3px solid #fff;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:12px;box-shadow:0 4px 12px rgba(15,23,42,0.42);cursor:${isNavigating ? 'default' : 'grab'};">${escapeHtml(label)}</div>`;
      const marker = new maplibregl.Marker({
        element: el,
        draggable: !isNavigating,
      })
        .setLngLat([wp.place.lng, wp.place.lat])
        .addTo(map);

      if (!isNavigating) {
        marker.on('dragend', () => {
          const ll = marker.getLngLat();
          callbacksRef.current.onDragWaypoint(wp.id, { lat: ll.lat, lng: ll.lng });
        });
      }
      staticMarkersRef.current.push(marker);
    });

    if (!isNavigating && selectedPlace && placedWaypoints.length === 0) {
      const el = document.createElement('div');
      el.innerHTML = `<div style="filter:drop-shadow(0 4px 8px rgba(15,23,42,0.35));"><svg width="34" height="42" viewBox="0 0 36 44" fill="none"><path d="M18 2C9.163 2 2 9.163 2 18C2 29.25 18 42 18 42C18 42 34 29.25 34 18C34 9.163 26.837 2 18 2Z" fill="#EA4335" stroke="#fff" stroke-width="2.5"/><circle cx="18" cy="17.5" r="6" fill="#fff"/><circle cx="18" cy="17.5" r="3" fill="#B31412"/></svg></div>`;
      staticMarkersRef.current.push(
        new maplibregl.Marker({ element: el, anchor: 'bottom' })
          .setLngLat([selectedPlace.lng, selectedPlace.lat])
          .addTo(map),
      );
    }

    if (!isNavigating && quickInspectPlace) {
      const el = document.createElement('div');
      el.innerHTML = `<svg width="24" height="30" viewBox="0 0 24 30" fill="none"><path d="M12 2C6.477 2 2 6.477 2 12C2 19.5 12 28 12 28C12 28 22 19.5 22 12C22 6.477 17.523 2 12 2Z" fill="#475569" stroke="#fff" stroke-width="2"/><circle cx="12" cy="11.5" r="3.5" fill="#fff"/></svg>`;
      staticMarkersRef.current.push(
        new maplibregl.Marker({ element: el, anchor: 'bottom' })
          .setLngLat([quickInspectPlace.lng, quickInspectPlace.lat])
          .addTo(map),
      );
    }

    if (!isNavigating) {
      categoryPlaces.forEach((place) => {
        const el = document.createElement('div');
        el.title = place.name;
        el.style.cursor = 'pointer';
        el.innerHTML = `<div style="width:26px;height:26px;border-radius:9999px;background:${escapeHtml(categoryColor)};border:2.5px solid #fff;box-shadow:0 3px 9px rgba(15,23,42,0.34);display:flex;align-items:center;justify-content:center;"><span style="width:6px;height:6px;border-radius:9999px;background:#fff;"></span></div>`;
        el.addEventListener('click', (ev) => {
          ev.stopPropagation();
          callbacksRef.current.onSelectCategoryPlace(place);
        });
        staticMarkersRef.current.push(
          new maplibregl.Marker({ element: el })
            .setLngLat([place.lng, place.lat])
            .addTo(map),
        );
      });
    }

    if (!isNavigating) {
      routes.forEach((route, idx) => {
        const coords = route.coordinates;
        if (coords.length < 2) return;
        const ratio = routes.length <= 1 ? 0.5 : idx === 0 ? 0.5 : idx % 2 === 1 ? 0.34 : 0.66;
        const pt = coords[Math.min(coords.length - 1, Math.floor(coords.length * ratio))];
        const el = document.createElement('div');
        const cls = idx === selectedRouteIndex ? 'route-callout-active' : 'route-callout-alt';
        el.innerHTML = `<div class="route-callout-pill ${cls}" style="transform:none;left:0;"><span class="route-callout-dur">${escapeHtml(formatDuration(route.duration))}</span><span class="route-callout-sep">•</span><span class="route-callout-dist">${escapeHtml(formatDistance(route.distance))}</span></div>`;
        el.addEventListener('click', (ev) => {
          ev.stopPropagation();
          callbacksRef.current.onSelectRoute(idx);
        });
        staticMarkersRef.current.push(
          new maplibregl.Marker({ element: el }).setLngLat([pt[1], pt[0]]).addTo(map),
        );
      });
    }

    measurePoints.forEach((pt, idx) => {
      const isLast = idx === measurePoints.length - 1;
      const el = document.createElement('div');
      const cum = computePolylineLength(measurePoints.slice(0, idx + 1));
      el.innerHTML = `
        <div style="display:flex;flex-direction:column;align-items:center;gap:2px;">
          ${isLast && idx > 0 ? `<div class="vietmaps-measure-label">${escapeHtml(formatDistance(cum))}</div>` : ''}
          <div style="width:${isLast ? 15 : 11}px;height:${isLast ? 15 : 11}px;border-radius:9999px;background:${idx === 0 ? '#059669' : '#0f172a'};border:2px solid #fff;box-shadow:0 2px 6px rgba(15,23,42,0.35);"></div>
        </div>
      `;
      staticMarkersRef.current.push(
        new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([pt.lng, pt.lat]).addTo(map),
      );
    });
  }, [
    waypoints,
    selectedPlace,
    quickInspectPlace,
    categoryPlaces,
    categoryColor,
    routes,
    selectedRouteIndex,
    isNavigating,
    measurePoints,
  ]);

  // Diff-reconciled Speed Signs, Traffic Lights & Cameras marker pool
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const pool = signMarkersMapRef.current;
    if (!shouldRenderSpeedSigns || speedSigns.length === 0) {
      pool.forEach((m) => m.remove());
      pool.clear();
      return;
    }

    const activeIds = new Set<string>();
    for (const sign of speedSigns) {
      activeIds.add(sign.id);
      if (!pool.has(sign.id)) {
        const el = createSpeedSignMarkerEl(sign);
        const marker = new maplibregl.Marker({ element: el })
          .setLngLat([sign.lng, sign.lat])
          .addTo(map);
        pool.set(sign.id, marker);
      }
    }

    for (const [id, marker] of pool) {
      if (!activeIds.has(id)) {
        marker.remove();
        pool.delete(id);
      }
    }
  }, [shouldRenderSpeedSigns, speedSigns]);

  // Diff-reconciled Toll Booth marker pool
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const pool = tollMarkersMapRef.current;
    if (tollBooths.length === 0) {
      pool.forEach((m) => m.remove());
      pool.clear();
      return;
    }

    const activeKeys = new Set<string>();
    for (const booth of tollBooths) {
      const key = `${booth.id}|${booth.feeVnd ?? 'na'}|${booth.boothRole}`;
      activeKeys.add(key);
      if (!pool.has(key)) {
        const el = createTollBoothMarkerEl(booth);
        const marker = new maplibregl.Marker({ element: el })
          .setLngLat([booth.lng, booth.lat])
          .addTo(map);
        pool.set(key, marker);
      }
    }

    for (const [key, marker] of pool) {
      if (!activeKeys.has(key)) {
        marker.remove();
        pool.delete(key);
      }
    }
  }, [tollBooths]);

  // Optional TomTom real-time traffic flow raster overlay (only when user provides API key)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const srcId = 'tomtom-traffic-src';
    const layerId = 'tomtom-traffic-layer';
    const cleanKey = tomtomApiKey.trim();

    if (map.getLayer(layerId)) map.removeLayer(layerId);
    if (map.getSource(srcId)) map.removeSource(srcId);

    if (!showTrafficOverlay || !cleanKey) return;

    try {
      map.addSource(srcId, {
        type: 'raster',
        tiles: [
          `https://api.tomtom.com/traffic/map/4/tile/flow/relative0/{z}/{x}/{y}.png?key=${encodeURIComponent(cleanKey)}`,
        ],
        tileSize: 256,
        maxzoom: 22,
      });
      map.addLayer(
        {
          id: layerId,
          type: 'raster',
          source: srcId,
          paint: { 'raster-opacity': 0.78 },
        },
        map.getLayer('alt-routes-layer') ? 'alt-routes-layer' : undefined,
      );
    } catch {
      // Ignore transient style reload races
    }
  }, [styleLoadedVersion, showTrafficOverlay, tomtomApiKey]);

  // Diff-reconciled Community Road Report marker pool
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const pool = reportMarkersMapRef.current;

    if (!showCommunityReports || communityReports.length === 0) {
      pool.forEach((m) => m.remove());
      pool.clear();
      return;
    }

    const badgeColors: Record<CommunityReport['kind'], { bg: string; label: string }> = {
      camera: { bg: '#7c3aed', label: 'CAM' },
      traffic_jam: { bg: '#ea580c', label: 'KẸT' },
      flood: { bg: '#0284c7', label: 'NGẬP' },
      roadwork: { bg: '#d97706', label: 'SỬA' },
      accident: { bg: '#dc2626', label: 'TN' },
    };

    const activeKeys = new Set<string>();
    for (const report of communityReports) {
      const isOwner = Boolean(currentUserUid && report.authorUid === currentUserUid);
      const confirmed = Boolean(currentUserUid && report.confirmedBy.includes(currentUserUid));
      const resolved = Boolean(currentUserUid && report.resolvedBy.includes(currentUserUid));
      const key = `${report.id}|${report.confirmCount}|${report.resolveCount}|${currentUserUid ?? ''}`;
      activeKeys.add(key);

      if (!pool.has(key)) {
        const cfg = badgeColors[report.kind] ?? badgeColors.traffic_jam;
        const el = document.createElement('button');
        el.type = 'button';
        el.style.cssText = `background:${cfg.bg};color:#fff;font-size:9px;font-weight:800;padding:2px 6px;border-radius:999px;border:2px solid #fff;box-shadow:0 3px 8px rgba(15,23,42,.35);cursor:pointer;white-space:nowrap;`;
        el.textContent = cfg.label;
        el.title = COMMUNITY_REPORT_LABELS[report.kind] ?? 'Báo cáo sự cố';

        const popupNode = document.createElement('div');
        popupNode.style.cssText = 'max-width:220px;font-size:12px;color:#0f172a;';
        const title = document.createElement('p');
        title.style.cssText = 'font-weight:700;margin:0 0 3px;';
        title.textContent = `${COMMUNITY_REPORT_LABELS[report.kind] ?? 'Sự cố'}${
          report.kind === 'camera' && report.speedLimit > 0 ? ` (${report.speedLimit} km/h)` : ''
        }`;
        popupNode.appendChild(title);

        if (report.note) {
          const noteEl = document.createElement('p');
          noteEl.style.cssText = 'font-size:11px;color:#475569;margin:0 0 3px;';
          noteEl.textContent = report.note;
          popupNode.appendChild(noteEl);
        }

        const meta = document.createElement('p');
        meta.style.cssText = 'font-size:10px;color:#64748b;margin:0 0 6px;';
        meta.textContent = `Báo bởi ${report.authorName} · ${report.confirmCount} xác nhận`;
        popupNode.appendChild(meta);

        const actions = document.createElement('div');
        actions.style.cssText = 'display:flex;gap:4px;';
        if (!isOwner && onConfirmReport) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.textContent = `Còn (${report.confirmCount})`;
          btn.style.cssText = `flex:1;padding:4px 6px;border-radius:8px;font-size:10px;font-weight:700;border:none;cursor:pointer;${
            confirmed ? 'background:#059669;color:#fff;' : 'background:#d1fae5;color:#065f46;'
          }`;
          btn.addEventListener('click', (e) => {
            e.stopPropagation();
            onConfirmReport(report);
          });
          actions.appendChild(btn);
        }
        if (!isOwner && onResolveReport) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.textContent = `Đã hết (${report.resolveCount})`;
          btn.style.cssText = `flex:1;padding:4px 6px;border-radius:8px;font-size:10px;font-weight:700;border:none;cursor:pointer;${
            resolved ? 'background:#334155;color:#fff;' : 'background:#e2e8f0;color:#1e293b;'
          }`;
          btn.addEventListener('click', (e) => {
            e.stopPropagation();
            onResolveReport(report);
          });
          actions.appendChild(btn);
        }
        if (isOwner && onDeleteReport) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.textContent = 'Xóa báo cáo';
          btn.style.cssText =
            'flex:1;padding:4px 6px;border-radius:8px;font-size:10px;font-weight:700;border:none;cursor:pointer;background:#ffe4e6;color:#be123c;';
          btn.addEventListener('click', (e) => {
            e.stopPropagation();
            onDeleteReport(report.id);
          });
          actions.appendChild(btn);
        }
        popupNode.appendChild(actions);

        const marker = new maplibregl.Marker({ element: el })
          .setLngLat([report.lng, report.lat])
          .setPopup(new maplibregl.Popup({ offset: 14 }).setDOMContent(popupNode))
          .addTo(map);
        pool.set(key, marker);
      }
    }

    for (const [key, marker] of pool) {
      if (!activeKeys.has(key)) {
        marker.remove();
        pool.delete(key);
      }
    }
  }, [
    showCommunityReports,
    communityReports,
    currentUserUid,
    onConfirmReport,
    onResolveReport,
    onDeleteReport,
  ]);

  // Diff-reconciled Corridor POI marker pool
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const pool = corridorMarkersMapRef.current;

    if (corridorPois.length === 0) {
      pool.forEach((m) => m.remove());
      pool.clear();
      return;
    }

    const activeKeys = new Set<string>();
    for (const poi of corridorPois) {
      activeKeys.add(poi.id);
      if (!pool.has(poi.id)) {
        const el = document.createElement('button');
        el.type = 'button';
        el.textContent = '+';
        el.style.cssText =
          'width:22px;height:22px;border-radius:999px;background:#0f766e;color:#fff;font-size:12px;font-weight:800;display:flex;align-items:center;justify-content:center;border:2px solid #fff;box-shadow:0 3px 8px rgba(15,23,42,.3);cursor:pointer;';
        el.title = poi.name;

        const popupNode = document.createElement('div');
        popupNode.style.cssText = 'max-width:210px;font-size:12px;color:#0f172a;';
        const title = document.createElement('p');
        title.style.cssText = 'font-weight:700;margin:0 0 2px;';
        title.textContent = poi.name;
        const sub = document.createElement('p');
        sub.style.cssText = 'font-size:11px;color:#64748b;margin:0 0 6px;';
        sub.textContent = `Cách đầu tuyến ${formatDistance(poi.alongRouteMeters)} · lệch ${poi.detourMeters} m`;
        popupNode.appendChild(title);
        popupNode.appendChild(sub);

        if (onAddCorridorStop) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.textContent = '+ Thêm điểm dừng';
          btn.style.cssText =
            'width:100%;padding:6px;border-radius:8px;background:#2563eb;color:#fff;font-weight:700;font-size:11px;border:none;cursor:pointer;';
          btn.addEventListener('click', (e) => {
            e.stopPropagation();
            onAddCorridorStop(poi);
          });
          popupNode.appendChild(btn);
        }

        const marker = new maplibregl.Marker({ element: el })
          .setLngLat([poi.lng, poi.lat])
          .setPopup(new maplibregl.Popup({ offset: 14 }).setDOMContent(popupNode))
          .addTo(map);
        pool.set(poi.id, marker);
      }
    }

    for (const [key, marker] of pool) {
      if (!activeKeys.has(key)) {
        marker.remove();
        pool.delete(key);
      }
    }
  }, [corridorPois, onAddCorridorStop]);

  const showArOverlay = perspective === '3d-first' && (isNavigating || activeRoute !== null);
  const arStep = isNavigating
    ? currentNavStep
    : activeRoute?.steps[1] ?? activeRoute?.steps[0] ?? null;

  const controlSurfaceBlur = isNavigating ? '' : 'backdrop-blur-md';

  return (
    <div
      className={`relative w-full h-full overflow-hidden transition-colors duration-500 ${
        isGlobeView ? 'globe-space-bg' : isDark ? 'bg-slate-950' : 'bg-slate-200'
      } ${mapPickTarget || measurePoints.length > 0 ? 'cursor-crosshair' : ''}`}
      data-map-theme={isDark ? 'dark' : 'light'}
    >
      <MapLoadOverlay state={mapLoad} onUseBasicMap={onUseBasicMap} />
      <div ref={containerRef} className="w-full h-full" />

      {/* Atmospheric Horizon Sky / Night Fade for 3D tilted street cameras */}
      {showHorizonFade && (
        <div
          className={`pointer-events-none absolute inset-x-0 top-0 z-[5] transition-opacity duration-500 ${
            isDark ? 'sky-horizon-night' : 'sky-horizon-day'
          }`}
          style={{
            height: perspective === '3d-first' ? '34%' : '20%',
            opacity: perspective === '3d-first' ? 0.96 : 0.72,
          }}
        />
      )}

      {/* 1st-Person AR / Driver POV 3D Turn Guidance Card & Forward Reticle */}
      {showArOverlay && arStep && (
        <div className="pointer-events-none absolute inset-x-0 bottom-[132px] md:bottom-[142px] z-[1090] flex flex-col items-center gap-3">
          <div className="ar-3d-turn-card flex items-center gap-3 px-4 py-2.5 rounded-2xl bg-slate-950/90 text-white border border-cyan-400/50 shadow-2xl max-w-[90vw]">
            <ManeuverGlyph
              type={arStep.iconType}
              exitNumber={arStep.roundaboutExit}
              bearingAfter={arStep.bearingAfter}
              className="w-8 h-8 text-cyan-200 drop-shadow shrink-0"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <p className="text-base font-extrabold text-cyan-300 tabular-nums leading-none">
                  {isNavigating && navProgress
                    ? `Còn ${formatDistance(navProgress.distanceToNextStep)}`
                    : formatDistance(arStep.distance)}
                </p>
                {arStep.roundaboutExit && arStep.roundaboutExit > 0 && (
                  <span className="px-1.5 py-0.5 rounded-md bg-cyan-400/20 text-cyan-100 text-[10px] font-bold leading-none">
                    Lối ra số {arStep.roundaboutExit}
                  </span>
                )}
              </div>
              <p className="text-xs font-semibold text-white truncate max-w-[220px] mt-0.5">
                {arStep.instruction}
              </p>
            </div>
          </div>

          {/* Minimalist forward cockpit chevron */}
          <div className="w-8 h-8 rounded-full border-2 border-cyan-300/70 bg-blue-600/45 flex items-center justify-center shadow-lg">
            <Navigation className="w-4 h-4 text-white fill-white/40" />
          </div>
        </div>
      )}

      {/* Desktop bottom-left live cursor coordinates readout */}
      {!sidebarOpen && !isNavigating && !showSpeedHud && cursorCoords && (
        <div
          className={`hidden md:flex fixed bottom-9 left-4 z-[1040] items-center px-2.5 py-1 rounded-lg border text-[11px] font-mono tabular-nums backdrop-blur-md shadow-sm pointer-events-none ${
            isDark
              ? 'bg-slate-900/82 border-slate-700/70 text-slate-300'
              : 'bg-white/88 border-slate-200/80 text-slate-600'
          }`}
        >
          {formatCoords(cursorCoords.lat, cursorCoords.lng, 5)}
        </div>
      )}

      {/* Pick-on-map floating helper banner */}
      {mapPickTarget && (
        <div className="fixed top-20 md:top-4 left-1/2 -translate-x-1/2 z-[1150] flex items-center gap-2.5 px-4 py-2.5 rounded-full bg-blue-600 text-white shadow-xl animate-slide-down max-w-[calc(100vw-2rem)]">
          <Crosshair className="w-4 h-4 shrink-0 animate-pulse" />
          <span className="text-xs sm:text-sm font-semibold truncate">
            Nhấn lên bản đồ để chọn {mapPickTarget.label}
          </span>
          <button
            type="button"
            onClick={onCancelMapPick}
            className="p-1 rounded-full bg-white/20 hover:bg-white/30 transition-colors shrink-0 cursor-pointer"
            aria-label="Hủy chọn trên bản đồ"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Bottom-right floating controls: Compass, Speedometer, Locate Me, Zoom +/- */}
      <div
        className={`map-controls fixed right-3 md:right-4 z-[1040] flex flex-col gap-2 transition-all ${
          isNavigating ? 'bottom-24' : 'bottom-16'
        }`}
      >
        {/* Rotating Compass / Heading-Up Toggle */}
        <button
          id="compass-3d-btn"
          type="button"
          onClick={() => {
            if (isNavigating || showSpeedHud) {
              if (!autoFollow && isNavigating) onRecenter();
              onToggleFollowHeading?.();
            } else {
              const targetPitch =
                perspective === '3d-first' ? 74 : perspective === '3d-third' ? 58 : 0;
              mapRef.current?.easeTo({ bearing: 0, pitch: targetPitch, duration: 500 });
            }
          }}
          className={`w-10 h-10 rounded-xl shadow-lg border ${controlSurfaceBlur} flex items-center justify-center transition-colors cursor-pointer ${
            (isNavigating || showSpeedHud) && followHeading
              ? 'bg-blue-600 border-blue-500 text-white hover:bg-blue-700'
              : isDark
                ? 'bg-slate-900/95 border-slate-700/80 text-slate-100 hover:bg-slate-800'
                : 'bg-white/95 border-slate-200/90 text-slate-700 hover:bg-slate-50'
          }`}
          title={
            isNavigating || showSpeedHud
              ? followHeading
                ? 'Đang khóa theo hướng di chuyển (nhấn để cố định hướng Bắc)'
                : 'Đang cố định hướng Bắc (nhấn để xoay theo hướng đang đi)'
              : 'Xoay hướng Bắc'
          }
          aria-label="La bàn định hướng và xoay theo hướng di chuyển"
        >
          <Compass
            ref={compassIconRef}
            className={`w-5 h-5 will-change-transform ${
              (isNavigating || showSpeedHud) && followHeading ? 'text-white' : 'text-rose-500'
            }`}
          />
        </button>

        {!isNavigating && onOpenReportModal && (
          <button
            id="report-incident-btn"
            type="button"
            onClick={onOpenReportModal}
            className={`w-10 h-10 rounded-xl shadow-lg border ${controlSurfaceBlur} flex items-center justify-center transition-colors cursor-pointer ${
              isDark
                ? 'bg-slate-900/95 border-purple-500/50 text-purple-300 hover:bg-slate-800'
                : 'bg-white/95 border-purple-200 text-purple-700 hover:bg-purple-50'
            }`}
            title="Báo cáo sự cố / camera phạt nguội"
            aria-label="Báo cáo sự cố hoặc camera"
          >
            <AlertTriangle className="w-5 h-5" />
          </button>
        )}

        {!isNavigating && (
          <button
            id="toggle-speed-hud-btn"
            type="button"
            onClick={onToggleSpeedHud}
            className={`w-10 h-10 rounded-xl shadow-lg border ${controlSurfaceBlur} flex items-center justify-center transition-colors cursor-pointer ${
              showSpeedHud
                ? 'bg-rose-600 border-rose-500 text-white hover:bg-rose-700'
                : isDark
                  ? 'bg-slate-900/95 border-slate-700/80 text-slate-200 hover:bg-slate-800'
                  : 'bg-white/95 border-slate-200/90 text-slate-700 hover:bg-slate-50'
            }`}
            title="Chế độ xem trực tiếp tốc độ & biển báo tốc độ"
            aria-label="Bật hoặc tắt đồng hồ tốc độ"
          >
            <Gauge className="w-5 h-5" />
          </button>
        )}

        <button
          id="locate-me-btn"
          type="button"
          onClick={onLocateMe}
          disabled={locatingGps}
          className={`w-10 h-10 rounded-xl shadow-lg border ${controlSurfaceBlur} flex items-center justify-center transition-colors cursor-pointer disabled:opacity-70 ${
            userLocation || liveFix
              ? isDark
                ? 'bg-slate-900/95 border-blue-500/60 text-blue-400 hover:bg-slate-800'
                : 'bg-white/95 border-blue-200 text-blue-600 hover:bg-blue-50'
              : isDark
                ? 'bg-slate-900/95 border-slate-700/80 text-slate-200 hover:bg-slate-800'
                : 'bg-white/95 border-slate-200/90 text-slate-700 hover:bg-slate-50'
          }`}
          title="Vị trí của tôi"
          aria-label="Định vị vị trí hiện tại"
        >
          {locatingGps ? (
            <Loader2 className="w-5 h-5 animate-spin text-blue-500" />
          ) : (
            <LocateFixed className="w-5 h-5" />
          )}
        </button>

        <div
          className={`flex flex-col rounded-xl shadow-lg border ${controlSurfaceBlur} overflow-hidden self-end ${
            isDark
              ? 'bg-slate-900/95 border-slate-700/80 text-slate-200'
              : 'bg-white/95 border-slate-200/90 text-slate-700'
          }`}
        >
          <button
            id="zoom-in-btn"
            type="button"
            onClick={() => {
              const map = mapRef.current;
              if (!map) return;
              if (isNavigating) {
                const nextZ = Math.min(20, map.getZoom() + 1);
                isUserZoomingRef.current = true;
                scheduleUserZoomHold(nextZ);
                map.zoomTo(nextZ, { duration: 200 });
                if (userZoomSafetyTimerRef.current !== null) {
                  window.clearTimeout(userZoomSafetyTimerRef.current);
                }
                userZoomSafetyTimerRef.current = window.setTimeout(() => {
                  isUserZoomingRef.current = false;
                }, 260);
              } else {
                map.zoomIn();
              }
            }}
            className={`w-10 h-10 flex items-center justify-center transition-colors cursor-pointer ${
              isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'
            }`}
            title="Phóng to"
            aria-label="Phóng to bản đồ"
          >
            <Plus className="w-4.5 h-4.5" />
          </button>
          <div className={`h-px w-full ${isDark ? 'bg-slate-700/80' : 'bg-slate-200/90'}`} />
          <button
            id="zoom-out-btn"
            type="button"
            onClick={() => {
              const map = mapRef.current;
              if (!map) return;
              if (isNavigating) {
                const nextZ = Math.max(0.8, map.getZoom() - 1);
                isUserZoomingRef.current = true;
                scheduleUserZoomHold(nextZ);
                map.zoomTo(nextZ, { duration: 200 });
                if (userZoomSafetyTimerRef.current !== null) {
                  window.clearTimeout(userZoomSafetyTimerRef.current);
                }
                userZoomSafetyTimerRef.current = window.setTimeout(() => {
                  isUserZoomingRef.current = false;
                }, 260);
              } else {
                map.zoomOut();
              }
            }}
            className={`w-10 h-10 flex items-center justify-center transition-colors cursor-pointer ${
              isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'
            }`}
            title="Thu nhỏ"
            aria-label="Thu nhỏ bản đồ"
          >
            <Minus className="w-4.5 h-4.5" />
          </button>
        </div>
      </div>
    </div>
  );
}

export default memo(MapView3D);
