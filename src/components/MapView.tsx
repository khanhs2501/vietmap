import { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  MapContainer,
  TileLayer,
  Marker,
  Popup,
  Polyline,
  Circle,
  ScaleControl,
  Tooltip,
  useMap,
  useMapEvents,
} from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import L from 'leaflet';
import { Plus, Minus, LocateFixed, Loader2, X, Crosshair, Gauge, AlertTriangle } from 'lucide-react';
import type {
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
  Waypoint,
} from '../types/map';
import {
  createManeuverHighlightIcon,
  createMeasureVertexIcon,
  createNavigationArrowIcon,
  createPlaceMarkerIcon,
  createPoiMarkerIcon,
  createQuickPinIcon,
  createRouteCalloutIcon,
  createSpeedSignIcon,
  createTollBoothIcon,
  createUserLocationIcon,
  createWaypointIcon,
  fixLeafletDefaultIcon,
} from '../utils/leafletIcons';
import { COMMUNITY_REPORT_LABELS } from '../data/reportLabels';
import { formatVnd } from '../services/tollService';
import {
  computePolylineLength,
  formatCoords,
  formatDistance,
  formatDuration,
  getWaypointLabel,
} from '../utils/formatters';
import { mobileSheetPadding, resolveNavigationZoom } from '../utils/camera3d';
import { attachMapLongPress } from '../utils/mapLongPress';
import { useMapLoad } from '../hooks/useMapLoad';
import MapLoadOverlay from './MapLoadOverlay';

fixLeafletDefaultIcon();

export type { FlyTarget, FitBoundsTarget };

const REPORT_BADGE_COLORS: Record<CommunityReport['kind'], { bg: string; label: string }> = {
  camera: { bg: '#7c3aed', label: 'CAM' },
  traffic_jam: { bg: '#ea580c', label: 'KẸT' },
  flood: { bg: '#0284c7', label: 'NGẬP' },
  roadwork: { bg: '#d97706', label: 'SỬA' },
  accident: { bg: '#dc2626', label: 'TN' },
};

function createReportMarkerIcon(kind: CommunityReport['kind']): L.DivIcon {
  const cfg = REPORT_BADGE_COLORS[kind] ?? REPORT_BADGE_COLORS.traffic_jam;
  return L.divIcon({
    className: 'vietmaps-report-icon',
    html: `<div style="background:${cfg.bg};color:#fff;font-size:9px;font-weight:800;padding:2px 6px;border-radius:999px;border:2px solid #fff;box-shadow:0 3px 8px rgba(15,23,42,.32);white-space:nowrap;">${cfg.label}</div>`,
    iconSize: [38, 22],
    iconAnchor: [19, 11],
  });
}

function createCorridorPoiIcon(): L.DivIcon {
  return L.divIcon({
    className: 'vietmaps-corridor-icon',
    html: `<div style="width:22px;height:22px;border-radius:999px;background:#0f766e;color:#fff;font-size:12px;font-weight:800;display:flex;align-items:center;justify-content:center;border:2px solid #fff;box-shadow:0 3px 8px rgba(15,23,42,.3);">+</div>`,
    iconSize: [22, 22],
    iconAnchor: [11, 11],
  });
}

interface MapViewProps {
  initialCenter: LatLng;
  initialZoom: number;
  activeLayer: TileLayerId;
  showSatelliteLabels: boolean;
  showSpeedSigns: boolean;
  showSpeedHud: boolean;
  selectedPlace: Place | null;
  quickInspectPlace: Place | null;
  categoryPlaces: Place[];
  categoryColor: string;
  waypoints: Waypoint[];
  routes: RouteOption[];
  selectedRouteIndex: number;
  activeStep: RouteStep | null;
  userLocation: LatLng | null;
  userAccuracy: number | null;
  liveFix: LiveGpsFix | null;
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
  onUserManualPan: () => void;
  onCancelMapPick: () => void;
  onConfirmReport?: (report: CommunityReport) => void;
  onResolveReport?: (report: CommunityReport) => void;
  onDeleteReport?: (reportId: string) => void;
  onAddCorridorStop?: (place: Place) => void;
  onOpenReportModal?: () => void;
}

const TILE_CONFIG: Record<
  TileLayerId,
  {
    url: string;
    attribution: string;
    subdomains?: string;
    maxZoom: number;
    maxNativeZoom: number;
  }
> = {
  standard: {
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    maxZoom: 19,
    maxNativeZoom: 19,
  },
  satellite: {
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics',
    maxZoom: 19,
    maxNativeZoom: 18,
  },
  dark: {
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
    attribution:
      'Tiles &copy; Esri &mdash; Esri, HERE, Garmin, OpenStreetMap contributors',
    maxZoom: 19,
    maxNativeZoom: 16,
  },
};

function getCalloutPosition(route: RouteOption, index: number, total: number): [number, number] {
  const coords = route.coordinates;
  if (coords.length === 0) return [0, 0];
  if (coords.length === 1) return coords[0];
  // Stagger callout pills slightly so alternative route labels never overlap
  const ratio = total <= 1 ? 0.5 : index === 0 ? 0.5 : index % 2 === 1 ? 0.34 : 0.66;
  const idx = Math.min(coords.length - 1, Math.max(0, Math.floor(coords.length * ratio)));
  return coords[idx];
}

function MapController({
  flyTarget,
  fitBoundsTarget,
  sidebarOpen,
  navigationMode,
  autoFollow,
  liveFix,
  onMapMoveEnd,
  onContextMenu,
  onMapClick,
  onUserManualPan,
  onCursorMove,
  mapInstanceRef,
  zoomHoldRef,
}: {
  flyTarget: FlyTarget | null;
  fitBoundsTarget: FitBoundsTarget | null;
  sidebarOpen: boolean;
  navigationMode: NavigationMode;
  autoFollow: boolean;
  liveFix: LiveGpsFix | null;
  onMapMoveEnd: (center: LatLng, zoom: number, bounds: MapBounds) => void;
  onContextMenu: (menu: ContextMenuState) => void;
  onMapClick: (latlng: LatLng, source?: 'click' | 'hold') => void;
  onUserManualPan: () => void;
  onCursorMove: (coords: LatLng | null) => void;
  mapInstanceRef: React.MutableRefObject<L.Map | null>;
  zoomHoldRef: React.MutableRefObject<{
    userZoom: number | null;
    holdUntil: number;
    programmatic: boolean;
    timer: number | null;
  }>;
}) {
  const map = useMap();

  const recordUserZoom = (zoomVal: number) => {
    const state = zoomHoldRef.current;
    state.userZoom = zoomVal;
    state.holdUntil = Number.POSITIVE_INFINITY;
  };

  useEffect(() => {
    if (navigationMode === 'off') {
      const state = zoomHoldRef.current;
      state.userZoom = null;
      state.holdUntil = 0;
      if (state.timer !== null) {
        window.clearTimeout(state.timer);
        state.timer = null;
      }
    }
  }, [navigationMode, zoomHoldRef]);

  useEffect(() => {
    mapInstanceRef.current = map;
    const b = map.getBounds();
    const c = map.getCenter();
    onMapMoveEnd(
      { lat: c.lat, lng: c.lng },
      map.getZoom(),
      {
        north: b.getNorth(),
        south: b.getSouth(),
        east: b.getEast(),
        west: b.getWest(),
      },
    );
    return () => {
      mapInstanceRef.current = null;
    };
  }, [map, mapInstanceRef, onMapMoveEnd]);

  useEffect(() => {
    if (!flyTarget) return;
    zoomHoldRef.current.programmatic = true;
    const pt = map.project([flyTarget.lat, flyTarget.lng], flyTarget.zoom);
    if (window.innerWidth < 768 && sidebarOpen) {
      pt.y += (mobileSheetPadding(window.innerHeight) - 156) / 2;
    }
    map.flyTo(map.unproject(pt, flyTarget.zoom), flyTarget.zoom, {
      duration: 0.9,
      easeLinearity: 0.25,
    });
    window.setTimeout(() => {
      zoomHoldRef.current.programmatic = false;
    }, 950);
  }, [flyTarget, map, zoomHoldRef]);

  useEffect(() => {
    if (!fitBoundsTarget) return;
    const isDesktop = window.innerWidth >= 768;
    zoomHoldRef.current.programmatic = true;
    map.fitBounds(fitBoundsTarget.bounds, {
      paddingTopLeft: isDesktop && sidebarOpen ? [430, 84] : [36, 92],
      paddingBottomRight: isDesktop ? [76, 72] : [36, mobileSheetPadding(window.innerHeight)],
      maxZoom: 16,
      animate: true,
    });
    window.setTimeout(() => {
      zoomHoldRef.current.programmatic = false;
    }, 600);
  }, [fitBoundsTarget, sidebarOpen, map, zoomHoldRef]);

  const lastNavEmitRef = useRef<number>(0);

  const emitMapMove = (force = false) => {
    const now = Date.now();
    if (!force && navigationMode !== 'off' && now - lastNavEmitRef.current < 2500) {
      return;
    }
    lastNavEmitRef.current = now;
    const c = map.getCenter();
    const b = map.getBounds();
    onMapMoveEnd(
      { lat: c.lat, lng: c.lng },
      map.getZoom(),
      {
        north: b.getNorth(),
        south: b.getSouth(),
        east: b.getEast(),
        west: b.getWest(),
      },
    );
  };

  // Continuous auto-follow camera during live navigation (preserves permanent user zoom)
  useEffect(() => {
    if (navigationMode === 'off' || !autoFollow || !liveFix) return;
    const resolved = resolveNavigationZoom(
      16.5,
      zoomHoldRef.current.userZoom,
      zoomHoldRef.current.holdUntil,
    );
    zoomHoldRef.current.programmatic = true;
    if (Math.abs(map.getZoom() - resolved.zoom) < 0.05) {
      map.panTo([liveFix.lat, liveFix.lng], {
        animate: true,
        duration: 0.25,
      });
    } else {
      map.setView([liveFix.lat, liveFix.lng], resolved.zoom, {
        animate: true,
        duration: 0.35,
      });
    }
    window.setTimeout(() => {
      zoomHoldRef.current.programmatic = false;
    }, 400);
  }, [navigationMode, autoFollow, liveFix, map, zoomHoldRef]);

  useMapEvents({
    moveend: () => {
      emitMapMove(false);
    },
    zoomend: () => {
      const z = map.getZoom();
      if (navigationMode !== 'off' && !zoomHoldRef.current.programmatic) {
        recordUserZoom(z);
      }
      emitMapMove(true);
    },
    dragstart: () => {
      onUserManualPan();
    },
    contextmenu: (e) => {
      e.originalEvent.preventDefault();
      onContextMenu({
        x: e.originalEvent.clientX,
        y: e.originalEvent.clientY,
        latlng: { lat: e.latlng.lat, lng: e.latlng.lng },
      });
    },
    click: (e) => {
      onMapClick({ lat: e.latlng.lat, lng: e.latlng.lng });
    },
    mousemove: (e) => {
      onCursorMove({ lat: e.latlng.lat, lng: e.latlng.lng });
    },
    mouseout: () => {
      onCursorMove(null);
    },
  });

  useEffect(() => {
    return attachMapLongPress(map.getContainer(), (x, y) => {
      const latlng = map.containerPointToLatLng([x, y]).wrap();
      onMapClick({ lat: latlng.lat, lng: latlng.lng }, 'hold');
    });
  }, [map, onMapClick]);

  return null;
}

function MapView({
  initialCenter,
  initialZoom,
  activeLayer,
  showSatelliteLabels,
  showSpeedSigns,
  showSpeedHud,
  selectedPlace,
  quickInspectPlace,
  categoryPlaces,
  categoryColor,
  waypoints,
  routes,
  selectedRouteIndex,
  activeStep,
  userLocation,
  userAccuracy,
  liveFix,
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
  onUserManualPan,
  onCancelMapPick,
  onConfirmReport,
  onResolveReport,
  onDeleteReport,
  onAddCorridorStop,
  onOpenReportModal,
}: MapViewProps) {
  const mapInstanceRef = useRef<L.Map | null>(null);
  const zoomHoldRef = useRef<{
    userZoom: number | null;
    holdUntil: number;
    programmatic: boolean;
    timer: number | null;
  }>({ userZoom: null, holdUntil: 0, programmatic: false, timer: null });
  const [cursorCoords, setCursorCoords] = useState<LatLng | null>(null);
  const isDark = activeLayer === 'dark';
  const mapLoad = useMapLoad(activeLayer);
  const isNavigating = navigationMode !== 'off';

  const placeIcon = useMemo(() => createPlaceMarkerIcon(), []);
  const quickPinIcon = useMemo(() => createQuickPinIcon(), []);
  const userIcon = useMemo(() => createUserLocationIcon(), []);
  const maneuverIcon = useMemo(() => createManeuverHighlightIcon(), []);
  const quantizedHeading =
    liveFix?.heading !== null && liveFix?.heading !== undefined && Number.isFinite(liveFix.heading)
      ? Math.round(liveFix.heading / 3) * 3
      : null;
  const navArrowIcon = useMemo(
    () => createNavigationArrowIcon(quantizedHeading),
    [quantizedHeading],
  );

  const tile = TILE_CONFIG[activeLayer];
  const activeRoute = routes[selectedRouteIndex] ?? null;
  const placedWaypoints = waypoints.filter((w) => w.place !== null);

  // Split active route into traveled (muted) vs remaining (vivid) during live navigation
  const splitRoute = useMemo(() => {
    if (!isNavigating || !activeRoute || !navProgress) return null;
    const idx = Math.max(0, Math.min(activeRoute.coordinates.length - 1, navProgress.nearestCoordIndex));
    const snapped: [number, number] = [navProgress.snappedPoint.lat, navProgress.snappedPoint.lng];
    const traveled: [number, number][] = [...activeRoute.coordinates.slice(0, idx + 1), snapped];
    const remaining: [number, number][] = [snapped, ...activeRoute.coordinates.slice(idx + 1)];
    return { traveled, remaining };
  }, [isNavigating, activeRoute, navProgress]);

  const measureActive = measurePoints.length > 0;
  const shouldRenderSpeedSigns =
    showSpeedSigns || isNavigating || showSpeedHud || activeRoute !== null;

  return (
    <div
      className={`relative w-full h-full ${mapPickTarget || measureActive ? 'cursor-crosshair' : ''}`}
      data-map-theme={isDark ? 'dark' : 'light'}
    >
      <MapLoadOverlay state={mapLoad} />
      <MapContainer
        center={[initialCenter.lat, initialCenter.lng]}
        zoom={initialZoom}
        tapHold={false}
        zoomControl={false}
        attributionControl={false}
        zoomSnap={0.5}
        zoomDelta={1}
        wheelDebounceTime={40}
        className="w-full h-full z-0"
      >
        <TileLayer
          key={`${activeLayer}-${mapLoad.attempt}`}
          eventHandlers={{ tileload: mapLoad.ready, tileerror: mapLoad.failed }}
          url={tile.url}
          crossOrigin={activeLayer === 'standard' ? 'anonymous' : false}
          attribution={tile.attribution}
          {...(tile.subdomains ? { subdomains: tile.subdomains } : {})}
          maxZoom={tile.maxZoom}
          maxNativeZoom={tile.maxNativeZoom}
        />

        {/* Satellite labels: clean place/boundary names at ALL zooms; street names ONLY at z>=16 (no thick orange zoomed-out roads!) */}
        {activeLayer === 'satellite' && showSatelliteLabels && (
          <>
            <TileLayer
              key="satellite-places"
              url="https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}"
              maxZoom={19}
              maxNativeZoom={18}
            />
            <TileLayer
              key="satellite-street-labels"
              url="https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}"
              minZoom={16}
              maxZoom={19}
              maxNativeZoom={18}
            />
          </>
        )}

        {activeLayer === 'dark' && (
          <TileLayer
            key="dark-labels"
            url="https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}"
            maxZoom={19}
            maxNativeZoom={16}
          />
        )}

        {showTrafficOverlay && tomtomApiKey.trim().length > 0 && (
          <TileLayer
            key="tomtom-traffic-flow"
            url={`https://api.tomtom.com/traffic/map/4/tile/flow/relative0/{z}/{x}/{y}.png?key=${encodeURIComponent(tomtomApiKey.trim())}`}
            opacity={0.78}
            maxZoom={19}
          />
        )}

        <ScaleControl position="bottomright" imperial={false} metric={true} />

        <MapController
          flyTarget={flyTarget}
          fitBoundsTarget={fitBoundsTarget}
          sidebarOpen={sidebarOpen}
          navigationMode={navigationMode}
          autoFollow={autoFollow}
          liveFix={liveFix}
          onMapMoveEnd={onMapMoveEnd}
          onContextMenu={onContextMenu}
          onMapClick={onMapClick}
          onUserManualPan={onUserManualPan}
          onCursorMove={setCursorCoords}
          mapInstanceRef={mapInstanceRef}
          zoomHoldRef={zoomHoldRef}
        />

        {/* Alternative routes (clickable to switch, hidden during active navigation) */}
        {!isNavigating &&
          routes.map((route, idx) => {
            if (idx === selectedRouteIndex) return null;
            return (
              <Polyline
                key={`alt_${route.id}`}
                positions={route.coordinates}
                pathOptions={{
                  color: isDark ? '#94a3b8' : '#64748b',
                  weight: 6,
                  opacity: 0.78,
                  lineCap: 'round',
                  lineJoin: 'round',
                }}
                eventHandlers={{
                  click: () => onSelectRoute(idx),
                }}
              />
            );
          })}

        {/* Primary route: split into traveled/remaining during Live Navigation */}
        {activeRoute &&
          (splitRoute ? (
            <>
              <Polyline
                key="nav_traveled"
                positions={splitRoute.traveled}
                pathOptions={{
                  color: isDark ? '#475569' : '#94a3b8',
                  weight: 7,
                  opacity: 0.72,
                  lineCap: 'round',
                  lineJoin: 'round',
                }}
              />
              <Polyline
                key="nav_remaining_casing"
                positions={splitRoute.remaining}
                pathOptions={{
                  color: '#1e3a8a',
                  weight: 11,
                  opacity: 0.9,
                  lineCap: 'round',
                  lineJoin: 'round',
                }}
              />
              <Polyline
                key="nav_remaining_core"
                positions={splitRoute.remaining}
                pathOptions={{
                  color: '#2563eb',
                  weight: 6.5,
                  opacity: 1,
                  lineCap: 'round',
                  lineJoin: 'round',
                }}
              />
            </>
          ) : (
            <>
              <Polyline
                key={`active_casing_${activeRoute.id}`}
                positions={activeRoute.coordinates}
                pathOptions={{
                  color: '#1557b0',
                  weight: 9,
                  opacity: 0.92,
                  lineCap: 'round',
                  lineJoin: 'round',
                }}
              />
              <Polyline
                key={`active_core_${activeRoute.id}`}
                positions={activeRoute.coordinates}
                pathOptions={{
                  color: '#2563eb',
                  weight: 5.5,
                  opacity: 1,
                  lineCap: 'round',
                  lineJoin: 'round',
                }}
              />
            </>
          ))}

        {/* Floating route duration/distance callout pills directly on polylines */}
        {!isNavigating &&
          routes.map((route, idx) => {
            const pos = getCalloutPosition(route, idx, routes.length);
            const icon = createRouteCalloutIcon(
              formatDuration(route.duration),
              formatDistance(route.distance),
              idx === selectedRouteIndex,
            );
            return (
              <Marker
                key={`callout_${route.id}`}
                position={pos}
                icon={icon}
                zIndexOffset={idx === selectedRouteIndex ? 880 : 650}
                eventHandlers={{
                  click: () => onSelectRoute(idx),
                }}
              />
            );
          })}

        {/* Speed limit signs & Speed cameras */}
        {shouldRenderSpeedSigns &&
          speedSigns.map((sign) => (
            <Marker
              key={sign.id}
              position={[sign.lat, sign.lng]}
              icon={createSpeedSignIcon(sign)}
              zIndexOffset={520}
            >
              <Tooltip direction="top" offset={[0, -12]}>
                <span className="text-xs font-semibold">
                  {sign.kind === 'traffic_light'
                    ? `Đèn giao thông${sign.roadName ? ` — ${sign.roadName}` : ''}`
                    : sign.kind === 'camera'
                      ? `${sign.cameraNote || 'Camera phạt nguội / bắn tốc độ'}${sign.speedLimit ? ` (${sign.speedLimit} km/h)` : ''}`
                      : `Giới hạn ${sign.speedLimit} km/h${sign.roadName ? ` — ${sign.roadName}` : ''}`}
                </span>
              </Tooltip>
            </Marker>
          ))}

        {/* Expressway toll booths with Group 1 fees */}
        {tollBooths.map((booth) => {
          const isEntry = booth.boothRole === 'entry';
          const priceLabel = isEntry
            ? 'Trạm vào ETC'
            : booth.feeVnd !== null
              ? `~${formatVnd(booth.feeVnd)}`
              : 'Chưa có giá niêm yết';
          return (
            <Marker
              key={`toll_${booth.id}_${booth.feeVnd ?? 'na'}_${booth.boothRole}`}
              position={[booth.lat, booth.lng]}
              icon={createTollBoothIcon(booth)}
              zIndexOffset={560}
            >
              <Tooltip direction="top" offset={[0, -14]}>
                <div className="text-xs">
                  <p className="font-bold text-slate-900">{booth.name}</p>
                  <p className="text-slate-600">{booth.expresswayName}</p>
                  <p className="font-semibold text-amber-700 mt-0.5">
                    {priceLabel} · {booth.feeNote}
                  </p>
                </div>
              </Tooltip>
            </Marker>
          );
        })}

        {/* Category explore POI markers */}
        {!isNavigating &&
          categoryPlaces.map((place) => {
            const isSelected = selectedPlace?.id === place.id;
            return (
              <Marker
                key={`poi_${place.id}`}
                position={[place.lat, place.lng]}
                icon={createPoiMarkerIcon(categoryColor, isSelected)}
                zIndexOffset={isSelected ? 750 : 480}
                eventHandlers={{
                  click: () => onSelectCategoryPlace(place),
                }}
              >
                <Tooltip direction="top" offset={[0, -10]}>
                  <span className="text-xs font-semibold">{place.name}</span>
                </Tooltip>
              </Marker>
            );
          })}

        {/* Distance measurement polyline & vertices */}
        {measurePoints.length >= 2 && (
          <>
            <Polyline
              positions={measurePoints.map((p) => [p.lat, p.lng])}
              pathOptions={{
                color: '#ffffff',
                weight: 6,
                opacity: 0.9,
              }}
            />
            <Polyline
              positions={measurePoints.map((p) => [p.lat, p.lng])}
              pathOptions={{
                color: '#0f172a',
                weight: 3,
                dashArray: '8, 7',
              }}
            />
          </>
        )}
        {measurePoints.map((pt, idx) => {
          const isLast = idx === measurePoints.length - 1;
          const cumulative = computePolylineLength(measurePoints.slice(0, idx + 1));
          return (
            <Marker
              key={`meas_${idx}_${pt.lat.toFixed(5)}`}
              position={[pt.lat, pt.lng]}
              icon={createMeasureVertexIcon(idx, isLast)}
              zIndexOffset={920}
            >
              {idx > 0 && (
                <Tooltip
                  permanent={isLast}
                  direction="top"
                  offset={[0, -8]}
                  className="vietmaps-measure-label"
                >
                  {formatDistance(cumulative)}
                </Tooltip>
              )}
            </Marker>
          );
        })}

        {/* Live GPS navigation arrow OR static blue pulsing GPS dot */}
        {liveFix && (isNavigating || showSpeedHud) ? (
          <>
            {liveFix.accuracy !== null && liveFix.accuracy > 0 && (
              <Circle
                center={[liveFix.lat, liveFix.lng]}
                radius={Math.min(liveFix.accuracy, 500)}
                pathOptions={{
                  color: '#1d4ed8',
                  weight: 1,
                  fillColor: '#3b82f6',
                  fillOpacity: 0.14,
                }}
              />
            )}
            <Marker
              position={[liveFix.lat, liveFix.lng]}
              icon={navArrowIcon}
              zIndexOffset={1000}
            />
          </>
        ) : (
          userLocation && (
            <>
              {userAccuracy !== null && userAccuracy > 0 && (
                <Circle
                  center={[userLocation.lat, userLocation.lng]}
                  radius={Math.min(userAccuracy, 1500)}
                  pathOptions={{
                    color: '#1a73e8',
                    weight: 1,
                    fillColor: '#1a73e8',
                    fillOpacity: 0.14,
                  }}
                />
              )}
              <Marker
                position={[userLocation.lat, userLocation.lng]}
                icon={userIcon}
                zIndexOffset={900}
              >
                <Popup>
                  <div className="text-xs">
                    <p className="font-bold text-slate-900">Vị trí hiện tại của bạn</p>
                    {userAccuracy !== null && (
                      <p className="text-slate-500 mt-0.5">
                        Độ chính xác khoảng {Math.round(userAccuracy)} m
                      </p>
                    )}
                  </div>
                </Popup>
              </Marker>
            </>
          )
        )}

        {/* Selected single place marker */}
        {!isNavigating && selectedPlace && placedWaypoints.length === 0 && (
          <Marker
            position={[selectedPlace.lat, selectedPlace.lng]}
            icon={placeIcon}
            zIndexOffset={720}
          >
            <Popup>
              <div className="max-w-[220px]">
                <p className="text-xs font-bold text-slate-900">{selectedPlace.name}</p>
                <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                  {selectedPlace.address}
                </p>
              </div>
            </Popup>
          </Marker>
        )}

        {/* Left-click quick inspect mini pin */}
        {!isNavigating && quickInspectPlace && (
          <Marker
            position={[quickInspectPlace.lat, quickInspectPlace.lng]}
            icon={quickPinIcon}
            zIndexOffset={710}
          />
        )}

        {/* Draggable Route waypoint markers (A, 1..N, B) */}
        {waypoints.map((wp, idx) => {
          if (!wp.place) return null;
          if (isNavigating && idx === 0) return null; // Keep live nav arrow uncluttered
          const isOrigin = idx === 0;
          const isDest = idx === waypoints.length - 1;
          const type = isOrigin ? 'origin' : isDest ? 'destination' : 'stop';
          const badge = getWaypointLabel(idx, waypoints.length);
          const icon = createWaypointIcon(type, badge);

          return (
            <Marker
              key={`wp_marker_${wp.id}`}
              position={[wp.place.lat, wp.place.lng]}
              icon={icon}
              draggable={!isNavigating}
              zIndexOffset={820}
              eventHandlers={{
                dragend: (e) => {
                  const latlng = e.target.getLatLng();
                  onDragWaypoint(wp.id, { lat: latlng.lat, lng: latlng.lng });
                },
              }}
            >
              <Popup>
                <div className="max-w-[220px]">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-blue-600">
                    {isOrigin ? 'Điểm đi (A)' : isDest ? 'Điểm đến (B)' : `Điểm dừng ${idx}`}
                  </p>
                  <p className="text-xs font-bold text-slate-900 mt-0.5">{wp.place.name}</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">{wp.place.address}</p>
                  {!isNavigating && (
                    <p className="text-[10px] text-slate-400 mt-1 italic">
                      Kéo thả ghim để đổi lộ trình
                    </p>
                  )}
                </div>
              </Popup>
            </Marker>
          );
        })}

        {/* Highlight marker for clicked turn-by-turn step */}
        {!isNavigating && activeStep && (
          <Marker
            position={[activeStep.location.lat, activeStep.location.lng]}
            icon={maneuverIcon}
            zIndexOffset={950}
          >
            <Tooltip permanent direction="top" offset={[0, -14]} className="vietmaps-step-tooltip">
              {activeStep.instruction}
            </Tooltip>
          </Marker>
        )}

        {/* Search-along-route corridor POI markers */}
        {corridorPois.map((poi) => (
          <Marker
            key={poi.id}
            position={[poi.lat, poi.lng]}
            icon={createCorridorPoiIcon()}
            zIndexOffset={780}
          >
            <Popup>
              <div className="max-w-[210px] space-y-1.5 text-xs">
                <p className="font-bold text-slate-900">{poi.name}</p>
                <p className="text-[11px] text-slate-500">
                  Cách đầu tuyến {formatDistance(poi.alongRouteMeters)} · lệch {poi.detourMeters} m
                </p>
                {onAddCorridorStop && (
                  <button
                    type="button"
                    onClick={() => onAddCorridorStop(poi)}
                    className="w-full py-1.5 rounded-lg bg-blue-600 text-white font-bold text-[11px] cursor-pointer"
                  >
                    + Thêm điểm dừng
                  </button>
                )}
              </div>
            </Popup>
          </Marker>
        ))}

        {/* Community road reports */}
        {showCommunityReports &&
          communityReports.map((report) => {
            const label = COMMUNITY_REPORT_LABELS[report.kind] ?? 'Sự cố';
            const isOwner = Boolean(currentUserUid && report.authorUid === currentUserUid);
            const confirmed = Boolean(currentUserUid && report.confirmedBy.includes(currentUserUid));
            const resolved = Boolean(currentUserUid && report.resolvedBy.includes(currentUserUid));
            return (
              <Marker
                key={report.id}
                position={[report.lat, report.lng]}
                icon={createReportMarkerIcon(report.kind)}
                zIndexOffset={860}
              >
                <Popup>
                  <div className="max-w-[220px] space-y-1.5 text-xs text-slate-900">
                    <p className="font-bold">
                      {label}
                      {report.kind === 'camera' && report.speedLimit > 0
                        ? ` (${report.speedLimit} km/h)`
                        : ''}
                    </p>
                    {report.note && <p className="text-[11px] text-slate-600">{report.note}</p>}
                    <p className="text-[10px] text-slate-400">
                      Báo bởi {report.authorName} · {report.confirmCount} xác nhận
                    </p>
                    <div className="flex items-center gap-1 pt-1">
                      {!isOwner && onConfirmReport && (
                        <button
                          type="button"
                          onClick={() => onConfirmReport(report)}
                          className={`flex-1 py-1 rounded-lg text-[10px] font-bold cursor-pointer ${
                            confirmed
                              ? 'bg-emerald-600 text-white'
                              : 'bg-emerald-100 text-emerald-800'
                          }`}
                        >
                          Còn ({report.confirmCount})
                        </button>
                      )}
                      {!isOwner && onResolveReport && (
                        <button
                          type="button"
                          onClick={() => onResolveReport(report)}
                          className={`flex-1 py-1 rounded-lg text-[10px] font-bold cursor-pointer ${
                            resolved
                              ? 'bg-slate-700 text-white'
                              : 'bg-slate-200 text-slate-800'
                          }`}
                        >
                          Đã hết ({report.resolveCount})
                        </button>
                      )}
                      {isOwner && onDeleteReport && (
                        <button
                          type="button"
                          onClick={() => onDeleteReport(report.id)}
                          className="flex-1 py-1 rounded-lg bg-rose-100 text-rose-700 text-[10px] font-bold cursor-pointer"
                        >
                          Xóa báo cáo
                        </button>
                      )}
                    </div>
                  </div>
                </Popup>
              </Marker>
            );
          })}
      </MapContainer>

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

      {/* Subtle desktop cursor coordinate readout */}
      {!isNavigating && cursorCoords && (
        <div
          className={`hidden md:block fixed bottom-1.5 right-44 z-[1030] px-2 py-0.5 rounded text-[10px] font-mono backdrop-blur-sm pointer-events-none ${
            isDark
              ? 'bg-slate-900/75 text-slate-300 border border-slate-700/60'
              : 'bg-white/80 text-slate-600 border border-slate-200/70'
          }`}
        >
          {formatCoords(cursorCoords.lat, cursorCoords.lng, 5)}
        </div>
      )}

      {/* Bottom-right floating controls: Report, Speedometer toggle, Locate Me, Zoom +/- */}
      <div
        className={`map-controls fixed right-3 md:right-4 z-[1040] flex flex-col gap-2 transition-all ${
          isNavigating ? 'bottom-24' : 'bottom-16'
        }`}
      >
        {!isNavigating && onOpenReportModal && (
          <button
            id="report-incident-btn"
            type="button"
            onClick={onOpenReportModal}
            className={`w-10 h-10 rounded-xl shadow-lg border backdrop-blur-md flex items-center justify-center transition-all cursor-pointer ${
              isDark
                ? 'bg-slate-900/90 border-purple-500/50 text-purple-300 hover:bg-slate-800'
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
            className={`w-10 h-10 rounded-xl shadow-lg border backdrop-blur-md flex items-center justify-center transition-all cursor-pointer ${
              showSpeedHud
                ? 'bg-rose-600 border-rose-500 text-white hover:bg-rose-700'
                : isDark
                  ? 'bg-slate-900/90 border-slate-700/80 text-slate-200 hover:bg-slate-800'
                  : 'bg-white/95 border-slate-200/90 text-slate-700 hover:bg-slate-50'
            }`}
            title="Chế độ xem trực tiếp tốc độ & biển báo tốc độ"
            aria-label="Bật hoặc tắt đồng hồ tốc độ và biển báo"
          >
            <Gauge className="w-5 h-5" />
          </button>
        )}

        <button
          id="locate-me-btn"
          type="button"
          onClick={onLocateMe}
          disabled={locatingGps}
          className={`w-10 h-10 rounded-xl shadow-lg border backdrop-blur-md flex items-center justify-center transition-all cursor-pointer disabled:opacity-70 ${
            userLocation || liveFix
              ? isDark
                ? 'bg-slate-900/95 border-blue-500/60 text-blue-400 hover:bg-slate-800'
                : 'bg-white/95 border-blue-200 text-blue-600 hover:bg-blue-50'
              : isDark
                ? 'bg-slate-900/90 border-slate-700/80 text-slate-200 hover:bg-slate-800'
                : 'bg-white/95 border-slate-200/90 text-slate-700 hover:bg-slate-50'
          }`}
          title="Vị trí của tôi"
          aria-label="Định vị vị trí hiện tại của tôi"
        >
          {locatingGps ? (
            <Loader2 className="w-5 h-5 animate-spin text-blue-500" />
          ) : (
            <LocateFixed className="w-5 h-5" />
          )}
        </button>

        <div
          className={`flex flex-col rounded-xl shadow-lg border backdrop-blur-md overflow-hidden ${
            isDark
              ? 'bg-slate-900/90 border-slate-700/80 text-slate-200'
              : 'bg-white/95 border-slate-200/90 text-slate-700'
          }`}
        >
          <button
            id="zoom-in-btn"
            type="button"
            onClick={() => mapInstanceRef.current?.zoomIn()}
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
            onClick={() => mapInstanceRef.current?.zoomOut()}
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

export default memo(MapView);
