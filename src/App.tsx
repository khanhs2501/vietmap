import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ChevronUp, ChevronDown } from 'lucide-react';
import type {
  CameraPerspective,
  CategoryItem,
  ContextMenuState,
  CurrentSpeedLimit,
  DeviationEntry,
  LatLng,
  LiveGpsFix,
  MapBounds,
  MapPickTarget,
  MobileSheetSnap,
  NavigationMode,
  Place,
  RouteOption,
  RouteStep,
  RouteTollBooth,
  SidebarView,
  SpeedSign,
  TileLayerId,
  TravelMode,
  Waypoint,
} from './types/map';
import MapView, { type FitBoundsTarget, type FlyTarget } from './components/MapView';
import MapErrorBoundary from './components/MapErrorBoundary';
import SearchBar from './components/SearchBar';
import CategoryBar from './components/CategoryBar';
import ExplorePanel from './components/ExplorePanel';
import PlaceDetailPanel from './components/PlaceDetailPanel';
import DirectionsPanel from './components/DirectionsPanel';
import LayerSwitcher from './components/LayerSwitcher';
import LocationPermissionPrompt from './components/LocationPermissionPrompt';
import MapContextMenu from './components/MapContextMenu';
import SavedPlacesPanel from './components/SavedPlacesPanel';
import QuickInspectCard from './components/QuickInspectCard';
import MeasureCard from './components/MeasureCard';
import SpeedHud from './components/SpeedHud';
import LiveNavigationHud from './components/LiveNavigationHud';
import ToastContainer from './components/ToastContainer';
import { useLocalStorage } from './hooks/useLocalStorage';
import { useGeolocation } from './hooks/useGeolocation';
import { useLiveTracking } from './hooks/useLiveTracking';
import { useDeviceHeading } from './hooks/useDeviceHeading';
import { useDebounce } from './hooks/useDebounce';
import { useToast } from './hooks/useToast';
import {
  GeocodingError,
  reverseGeocode,
  searchNearbyCategory,
} from './services/geocodingService';
import { calculateRoutes, RoutingError } from './services/routingService';
import { fetchSpeedSignsInBounds, lookupRoadSpeedLimit } from './services/speedLimitService';
import { analyzeRouteTolls, fetchRouteTolls, formatVnd } from './services/tollService';
import {
  filterSignsAlongRoute,
  interpolateAlongRoute,
  trackPositionOnRoute,
} from './utils/navigationTracker';
import { isWebGLSupported } from './utils/camera3d';
import { addWaypointStop, removeWaypointAt, reorderWaypoints } from './utils/waypoints';
import { formatCoords, formatDistance, generateId, haversineDistance } from './utils/formatters';
import { buildUrlQuery, parseUrlState, syncUrlState } from './utils/urlSync';

const MapView3D = lazy(() => import('./components/MapView3D'));

const DEFAULT_CENTER: LatLng = { lat: 21.028511, lng: 105.854165 }; // Hồ Hoàn Kiếm, Hà Nội
const DEFAULT_ZOOM = 13;

function createDefaultWaypoints(): Waypoint[] {
  return [
    { id: 'wp_origin', label: '', place: null },
    { id: 'wp_destination', label: '', place: null },
  ];
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

function speakVietnamese(text: string): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'vi-VN';
    utter.rate = 1.04;
    window.speechSynthesis.speak(utter);
  } catch {
    // Ignore speech synthesis failures gracefully
  }
}

export default function App() {
  const initialUrl = useMemo(
    () => (typeof window !== 'undefined' ? parseUrlState(window.location.search) : {}),
    [],
  );

  const [activeLayer, setActiveLayer] = useState<TileLayerId>(initialUrl.layer ?? 'standard');
  const [showSatelliteLabels, setShowSatelliteLabels] = useLocalStorage<boolean>(
    'vietmaps_sat_labels_v1',
    true,
  );
  const [showSpeedSigns, setShowSpeedSigns] = useLocalStorage<boolean>(
    'vietmaps_speed_signs_v1',
    false,
  );
  const [voiceEnabled, setVoiceEnabled] = useLocalStorage<boolean>('vietmaps_voice_v1', true);
  const [alertMuted, setAlertMuted] = useLocalStorage<boolean>('vietmaps_speed_mute_v1', false);

  const [mapCenter, setMapCenter] = useState<LatLng>(() => {
    if (initialUrl.lat !== undefined && initialUrl.lng !== undefined) {
      return { lat: initialUrl.lat, lng: initialUrl.lng };
    }
    if (initialUrl.selectedPlace) {
      return { lat: initialUrl.selectedPlace.lat, lng: initialUrl.selectedPlace.lng };
    }
    if (initialUrl.directions && initialUrl.directions.waypoints.length > 0) {
      return {
        lat: initialUrl.directions.waypoints[0].lat,
        lng: initialUrl.directions.waypoints[0].lng,
      };
    }
    return DEFAULT_CENTER;
  });
  const [mapZoom, setMapZoom] = useState<number>(
    initialUrl.zoom ?? (initialUrl.selectedPlace ? 16 : DEFAULT_ZOOM),
  );
  const [mapBounds, setMapBounds] = useState<MapBounds | null>(null);

  const [sidebarView, setSidebarView] = useState<SidebarView>(() => {
    if (initialUrl.directions) return 'directions';
    if (initialUrl.selectedPlace) return 'place';
    return 'search';
  });
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(width < 48rem)').matches : false,
  );
  useEffect(() => {
    const mq = window.matchMedia('(width < 48rem)');
    const onChange = () => setIsMobileViewport(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const syncViewportVars = () => {
      document.documentElement.style.setProperty('--visible-height', `${vv.height}px`);
      document.documentElement.style.setProperty(
        '--keyboard-inset',
        `${Math.max(0, window.innerHeight - vv.height - vv.offsetTop)}px`,
      );
    };
    syncViewportVars();
    vv.addEventListener('resize', syncViewportVars);
    vv.addEventListener('scroll', syncViewportVars);
    return () => {
      vv.removeEventListener('resize', syncViewportVars);
      vv.removeEventListener('scroll', syncViewportVars);
    };
  }, []);
  const [mobileSnap, setMobileSnap] = useState<MobileSheetSnap>('half');

  const [searchQuery, setSearchQuery] = useState(initialUrl.selectedPlace?.name ?? '');
  const [selectedPlace, setSelectedPlace] = useState<Place | null>(
    initialUrl.selectedPlace ?? null,
  );
  const [loadingReversePlace, setLoadingReversePlace] = useState(false);

  // Quick inspect card on long-press empty map spot
  const [quickInspectPlace, setQuickInspectPlace] = useState<Place | null>(null);
  const [loadingQuickInspect, setLoadingQuickInspect] = useState(false);

  // Category exploration state
  const [activeCategory, setActiveCategory] = useState<CategoryItem | null>(null);
  const [categoryPlaces, setCategoryPlaces] = useState<Place[]>([]);
  const [loadingCategory, setLoadingCategory] = useState(false);

  // Distance measurement tool
  const [measurePoints, setMeasurePoints] = useState<LatLng[]>([]);

  // Routing state
  const [travelMode, setTravelMode] = useState<TravelMode>(
    initialUrl.directions?.mode ?? 'driving',
  );
  const [avoidHighways, setAvoidHighways] = useState<boolean>(() =>
    Boolean(initialUrl.directions?.avoidHighways),
  );
  const [waypoints, setWaypoints] = useState<Waypoint[]>(() => {
    if (initialUrl.directions && initialUrl.directions.waypoints.length >= 2) {
      return initialUrl.directions.waypoints.map((pt, idx) => ({
        id:
          idx === 0
            ? 'wp_origin'
            : idx === initialUrl.directions!.waypoints.length - 1
              ? 'wp_destination'
              : generateId('wp'),
        label: pt.name,
        place: {
          id: `url_wp_${idx}_${pt.lat.toFixed(5)}`,
          name: pt.name,
          address: formatCoords(pt.lat, pt.lng),
          lat: pt.lat,
          lng: pt.lng,
        },
      }));
    }
    return createDefaultWaypoints();
  });

  const [routes, setRoutes] = useState<RouteOption[]>([]);
  const [selectedRouteIndex, setSelectedRouteIndex] = useState(0);
  const [activeStep, setActiveStep] = useState<RouteStep | null>(null);
  const [loadingRoute, setLoadingRoute] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);
  const forceRouteRefreshRef = useRef(false);
  const [routeRetryToken, setRouteRetryToken] = useState(0);
  const [routeTolls, setRouteTolls] = useState<RouteTollBooth[]>([]);

  // Live navigation & speedometer state
  const [useBasicMap, setUseBasicMap] = useState(() => {
    const conn = (
      navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }
    ).connection;
    return (
      !navigator.onLine ||
      Boolean(conn?.saveData) ||
      ['slow-2g', '2g'].includes(conn?.effectiveType ?? '')
    );
  });
  const webglSupported = useMemo(() => isWebGLSupported(), []);
  const use3D = webglSupported && !useBasicMap;
  const [cameraPerspective, setCameraPerspective] = useState<CameraPerspective>('2d');
  const [followHeading, setFollowHeading] = useState<boolean>(true);
  const [locationPromptDismissed, setLocationPromptDismissed] = useState(false);

  const [showSpeedHud, setShowSpeedHud] = useState(false);
  const [navigationMode, setNavigationMode] = useState<NavigationMode>('off');
  const [autoFollow, setAutoFollow] = useState(true);
  const [rerouting, setRerouting] = useState(false);
  const [simSpeedMultiplier, setSimSpeedMultiplier] = useState(1);
  const [simulatedFix, setSimulatedFix] = useState<LiveGpsFix | null>(null);

  const [customCameras, setCustomCameras] = useLocalStorage<SpeedSign[]>('vietmaps_cameras_v1', []);
  const [deviationLogEnabled, setDeviationLogEnabled] = useLocalStorage<boolean>(
    'vietmaps_log_enabled_v1',
    false,
  );
  const [deviations, setDeviations] = useLocalStorage<DeviationEntry[]>(
    'vietmaps_deviations_v1',
    [],
  );
  const [speedSigns, setSpeedSigns] = useState<SpeedSign[]>([]);
  const [currentSpeedLimit, setCurrentSpeedLimit] = useState<CurrentSpeedLimit | null>(null);

  const [flyTarget, setFlyTarget] = useState<FlyTarget | null>(null);
  const [fitBoundsTarget, setFitBoundsTarget] = useState<FitBoundsTarget | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [mapPickTarget, setMapPickTarget] = useState<MapPickTarget>(null);

  const [savedRoutes, setSavedRoutes] = useLocalStorage<string[]>('vietmaps_routes_v1', []);
  const [history, setHistory] = useLocalStorage<Place[]>('vietmaps_history_v1', []);
  const [favorites, setFavorites] = useLocalStorage<Place[]>('vietmaps_favorites_v1', []);

  const {
    position: userLocation,
    accuracy: userAccuracy,
    loading: locatingGps,
    permissionState,
    locate,
  } = useGeolocation();

  const [followMe, setFollowMe] = useState(false);
  const liveTrackingEnabled = navigationMode === 'gps' || showSpeedHud || followMe;
  const { fix: gpsLiveFix, error: liveTrackingError } = useLiveTracking(liveTrackingEnabled);
  const { heading: deviceHeading, requestCompassPermission } = useDeviceHeading(
    navigationMode === 'gps' || showSpeedHud || (followHeading && userLocation !== null),
  );
  const { toasts, addToast, removeToast } = useToast();

  const rerouteAbortRef = useRef<AbortController | null>(null);
  const rerouteLegOffsetRef = useRef<number>(0);
  const loggedCurrentOffRouteRef = useRef<boolean>(false);
  const sheetDragStartY = useRef<number | null>(null);
  const simDistanceRef = useRef<number>(0);
  const lastRerouteAtRef = useRef<number>(0);
  const lastSpeedLookupPosRef = useRef<LatLng | null>(null);
  const spokenKeysRef = useRef<Set<string>>(new Set());
  const alertedCamerasRef = useRef<Set<string>>(new Set());
  const alertedTollsRef = useRef<Set<string>>(new Set());
  const navCoordHintRef = useRef<number>(0);
  const lastVisibleSignsRef = useRef<{ sig: string; items: SpeedSign[] }>({ sig: '', items: [] });
  const lastVisibleTollsRef = useRef<{ sig: string; items: RouteTollBooth[] }>({
    sig: '',
    items: [],
  });
  const autoLocatedRef = useRef<boolean>(false);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);
  const arrivedAnnouncedRef = useRef<boolean>(false);

  const isDark = activeLayer === 'dark';
  const isNavigating = navigationMode !== 'off';
  const activeRoute = routes[selectedRouteIndex] ?? null;
  const activeLiveFix: LiveGpsFix | null =
    navigationMode === 'simulate' ? simulatedFix : gpsLiveFix;
  // While live tracking is on, the blue dot follows the real GPS stream instead of the one-shot fix.
  const displayUserLocation: LatLng | null =
    liveTrackingEnabled && gpsLiveFix
      ? { lat: gpsLiveFix.lat, lng: gpsLiveFix.lng }
      : userLocation;
  const lastFollowRef = useRef<{ lat: number; lng: number; at: number } | null>(null);

  // Auto-locate silently once if browser already granted GPS permission
  useEffect(() => {
    if (
      permissionState === 'granted' &&
      !autoLocatedRef.current &&
      !initialUrl.selectedPlace &&
      !initialUrl.directions
    ) {
      autoLocatedRef.current = true;
      locate().catch(() => {});
    }
  }, [permissionState, initialUrl.selectedPlace, initialUrl.directions, locate]);

  // Notify live tracking GPS errors gracefully
  useEffect(() => {
    if (liveTrackingError) {
      addToast('warning', liveTrackingError);
    }
  }, [liveTrackingError, addToast]);

  const triggerFlyTo = useCallback((lat: number, lng: number, zoom = 16) => {
    setFlyTarget({ lat, lng, zoom, ts: Date.now() });
  }, []);

  const triggerFitBounds = useCallback((bounds: [[number, number], [number, number]]) => {
    setFitBoundsTarget({ bounds, ts: Date.now() });
  }, []);

  const addToHistory = useCallback(
    (place: Place) => {
      setHistory((prev) => {
        const filtered = prev.filter(
          (item) =>
            item.id !== place.id &&
            !(Math.abs(item.lat - place.lat) < 0.0001 && Math.abs(item.lng - place.lng) < 0.0001),
        );
        return [{ ...place, savedAt: Date.now() }, ...filtered].slice(0, 15);
      });
    },
    [setHistory],
  );

  const isFavoritePlace = useCallback(
    (place: Place | null): boolean => {
      if (!place) return false;
      return favorites.some(
        (fav) =>
          fav.id === place.id ||
          (Math.abs(fav.lat - place.lat) < 0.0001 && Math.abs(fav.lng - place.lng) < 0.0001),
      );
    },
    [favorites],
  );

  const handleToggleFavorite = useCallback(
    (place: Place) => {
      const exists = isFavoritePlace(place);
      if (exists) {
        setFavorites((prev) =>
          prev.filter(
            (fav) =>
              fav.id !== place.id &&
              !(Math.abs(fav.lat - place.lat) < 0.0001 && Math.abs(fav.lng - place.lng) < 0.0001),
          ),
        );
        addToast('info', `Đã bỏ lưu "${place.name}".`);
      } else {
        setFavorites((prev) => [{ ...place, savedAt: Date.now() }, ...prev]);
        addToast('success', `Đã lưu "${place.name}" vào danh sách yêu thích.`);
      }
    },
    [isFavoritePlace, setFavorites, addToast],
  );

  const resolvedWaypoints = useMemo(
    () => waypoints.filter((w): w is Waypoint & { place: Place } => w.place !== null),
    [waypoints],
  );

  const routeSignature = useMemo(() => {
    if (navigationMode !== 'off') return '';
    if (sidebarView !== 'directions' || resolvedWaypoints.length < 2) return '';
    const coords = resolvedWaypoints
      .map((w) => `${w.place.lat.toFixed(6)},${w.place.lng.toFixed(6)}`)
      .join(';');
    const hwKey = travelMode === 'driving' && avoidHighways ? 'nohw' : 'hw';
    return `${travelMode}|${hwKey}|${coords}|${routeRetryToken}`;
  }, [navigationMode, sidebarView, resolvedWaypoints, travelMode, avoidHighways, routeRetryToken]);

  useEffect(() => {
    if (navigationMode !== 'off') return;
    if (!routeSignature) {
      setRoutes([]);
      setSelectedRouteIndex(0);
      setActiveStep(null);
      setRouteError(null);
      setLoadingRoute(false);
      return;
    }

    const controller = new AbortController();
    const refresh = forceRouteRefreshRef.current;
    forceRouteRefreshRef.current = false;
    setLoadingRoute(true);
    setRoutes([]);
    setRouteError(null);
    setActiveStep(null);

    const points: LatLng[] = resolvedWaypoints.map((w) => ({
      lat: w.place.lat,
      lng: w.place.lng,
    }));

    calculateRoutes(points, travelMode, controller.signal, {
      avoidHighways: travelMode === 'driving' && avoidHighways,
      refresh,
    })
      .then((calculated) => {
        if (controller.signal.aborted) return;
        rerouteLegOffsetRef.current = 0;
        setRoutes(calculated);
        setSelectedRouteIndex(0);
        setLoadingRoute(false);
        setMobileSnap('half');
        if (calculated[0]) {
          triggerFitBounds(calculated[0].bounds);
        }
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setRoutes([]);
        setLoadingRoute(false);
        const message =
          err instanceof RoutingError
            ? err.message
            : 'Không thể tính toán lộ trình. Vui lòng thử lại.';
        setRouteError(message);
      });

    return () => controller.abort();
  }, [
    navigationMode,
    routeSignature,
    resolvedWaypoints,
    travelMode,
    avoidHighways,
    triggerFitBounds,
  ]);

  // Expressway toll booth analysis (seed immediately, then enrich with Overpass OSM toll booths)
  useEffect(() => {
    if (travelMode !== 'driving' || !activeRoute) {
      setRouteTolls([]);
      return;
    }
    const controller = new AbortController();
    setRouteTolls(analyzeRouteTolls(activeRoute));

    fetchRouteTolls(activeRoute, controller.signal)
      .then((merged) => {
        if (!controller.signal.aborted) {
          setRouteTolls(merged);
        }
      })
      .catch(() => {
        // Keep seeded curated toll plazas on transient Overpass errors
      });

    return () => controller.abort();
  }, [travelMode, activeRoute]);

  // Reset O(1) route tracking hint when activeRoute changes
  useEffect(() => {
    navCoordHintRef.current = 0;
  }, [activeRoute]);

  // Debounced Overpass speed signs, traffic lights & cameras fetch when enabled OR viewing a route
  const debouncedBounds = useDebounce(mapBounds, 500);
  const isInRouteMode = (sidebarView === 'directions' || isNavigating) && activeRoute !== null;
  const shouldLoadSpeedSigns = showSpeedSigns || showSpeedHud || isNavigating || isInRouteMode;

  useEffect(() => {
    if (!shouldLoadSpeedSigns || !debouncedBounds) {
      if (!shouldLoadSpeedSigns) setSpeedSigns([]);
      return;
    }

    const controller = new AbortController();
    fetchSpeedSignsInBounds(debouncedBounds, controller.signal)
      .then((signs) => {
        if (!controller.signal.aborted) {
          setSpeedSigns(signs);
        }
      })
      .catch(() => {
        // Silently ignore transient Overpass throttling
      });

    return () => controller.abort();
  }, [shouldLoadSpeedSigns, debouncedBounds]);

  // Live current road speed limit lookup when moving
  useEffect(() => {
    if (!shouldLoadSpeedSigns) {
      setCurrentSpeedLimit(null);
      return;
    }
    const targetPos: LatLng | null = activeLiveFix ?? userLocation ?? mapCenter;
    if (!targetPos) return;

    const last = lastSpeedLookupPosRef.current;
    if (last && haversineDistance(last, targetPos) < 40) return;
    lastSpeedLookupPosRef.current = targetPos;

    const controller = new AbortController();
    lookupRoadSpeedLimit(targetPos, speedSigns, travelMode, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted && res) {
          setCurrentSpeedLimit(res);
        }
      })
      .catch(() => {});

    return () => controller.abort();
  }, [shouldLoadSpeedSigns, activeLiveFix, userLocation, mapCenter, speedSigns, travelMode]);

  // Route simulation loop (lets user experience live speed, speed signs, split progress & voice right away)
  useEffect(() => {
    if (navigationMode !== 'simulate' || !activeRoute) {
      setSimulatedFix(null);
      simDistanceRef.current = 0;
      return;
    }

    const baseMetersPerSec =
      travelMode === 'walking' ? 2.2 : travelMode === 'cycling' ? 5.5 : 11.5; // ~41 km/h at 1x for motorbike/car
    const tickMs = 250;

    // Seed initial fix immediately
    const initial = interpolateAlongRoute(activeRoute.coordinates, 0);
    setSimulatedFix({
      lat: initial.point.lat,
      lng: initial.point.lng,
      speedKmh: 0,
      heading: initial.heading,
      accuracy: 8,
      timestamp: Date.now(),
    });

    const timer = window.setInterval(() => {
      const mps = baseMetersPerSec * simSpeedMultiplier;
      simDistanceRef.current += mps * (tickMs / 1000);
      const step = interpolateAlongRoute(activeRoute.coordinates, simDistanceRef.current);
      // Add slight natural speed fluctuation
      const wave = 1 + 0.08 * Math.sin(simDistanceRef.current / 120);
      const speedKmh = step.done ? 0 : mps * 3.6 * wave;

      setSimulatedFix({
        lat: step.point.lat,
        lng: step.point.lng,
        speedKmh,
        heading: step.heading,
        accuracy: 8,
        timestamp: Date.now(),
      });

      if (step.done) {
        window.clearInterval(timer);
      }
    }, tickMs);

    return () => window.clearInterval(timer);
  }, [navigationMode, activeRoute, travelMode, simSpeedMultiplier]);

  // Compute live navigation progress on route using O(1) cached local window hint
  const navProgress = useMemo(() => {
    if (navigationMode === 'off' || !activeRoute || !activeLiveFix) return null;
    const res = trackPositionOnRoute(activeLiveFix, activeRoute, navCoordHintRef.current);
    navCoordHintRef.current = res.nearestCoordIndex;
    return res;
  }, [navigationMode, activeRoute, activeLiveFix]);

  const currentNavStep =
    activeRoute && navProgress ? activeRoute.steps[navProgress.currentStepIndex] ?? null : null;
  const nextNavStep =
    activeRoute && navProgress
      ? activeRoute.steps[navProgress.currentStepIndex + 1] ?? null
      : null;

  const allSpeedSigns = useMemo(() => {
    if (customCameras.length === 0) return speedSigns;
    const filteredCustom = debouncedBounds
      ? customCameras.filter(
          (cam) =>
            cam.lat >= debouncedBounds.south &&
            cam.lat <= debouncedBounds.north &&
            cam.lng >= debouncedBounds.west &&
            cam.lng <= debouncedBounds.east,
        )
      : customCameras;
    return filteredCustom.length > 0 ? [...speedSigns, ...filteredCustom] : speedSigns;
  }, [speedSigns, customCameras, debouncedBounds]);

  // Show ONLY alerts on the active route corridor during directions/navigation (stable ref avoids marker reconciliation churn)
  const visibleSpeedSigns = useMemo(() => {
    const raw =
      isInRouteMode && activeRoute
        ? filterSignsAlongRoute(allSpeedSigns, activeRoute, {
            fromCoordIndex: isNavigating ? (navProgress?.nearestCoordIndex ?? 0) : 0,
          })
        : allSpeedSigns;
    const sig = raw.map((s) => s.id).join(',');
    if (sig === lastVisibleSignsRef.current.sig) {
      return lastVisibleSignsRef.current.items;
    }
    lastVisibleSignsRef.current = { sig, items: raw };
    return raw;
  }, [isInRouteMode, activeRoute, allSpeedSigns, isNavigating, navProgress?.nearestCoordIndex]);

  // Show toll booths ahead during live nav, all route tolls while browsing (stable ref)
  const visibleTollBooths = useMemo(() => {
    const raw =
      travelMode !== 'driving'
        ? []
        : isNavigating
          ? routeTolls.filter((b) => b.coordIndex >= (navProgress?.nearestCoordIndex ?? 0) - 2)
          : routeTolls;
    const sig = raw.map((b) => `${b.id}:${b.feeVnd ?? 'na'}:${b.boothRole}`).join(',');
    if (sig === lastVisibleTollsRef.current.sig) {
      return lastVisibleTollsRef.current.items;
    }
    lastVisibleTollsRef.current = { sig, items: raw };
    return raw;
  }, [travelMode, isNavigating, routeTolls, navProgress?.nearestCoordIndex]);

  // Voice & toast alert when approaching an enforcement camera within 250m during navigation
  useEffect(() => {
    if (!isNavigating || !activeLiveFix || visibleSpeedSigns.length === 0) return;

    for (const sign of visibleSpeedSigns) {
      if (sign.kind !== 'camera' || alertedCamerasRef.current.has(sign.id)) continue;
      const dist = haversineDistance(activeLiveFix, sign);
      if (dist <= 250) {
        alertedCamerasRef.current.add(sign.id);
        const label = sign.cameraNote || 'camera phạt nguội';
        const limitText = sign.speedLimit ? ` (${sign.speedLimit} km/h)` : '';
        addToast('warning', `Sắp đến ${label}${limitText} cách ${formatDistance(dist)}.`);
        if (voiceEnabled && !alertMuted) {
          speakVietnamese(
            `Phía trước ${Math.round(dist)} mét có ${label}${sign.speedLimit ? `, giới hạn ${sign.speedLimit} ki lô mét trên giờ` : ''}.`,
          );
        }
      }
    }
  }, [isNavigating, activeLiveFix, visibleSpeedSigns, voiceEnabled, alertMuted, addToast]);

  // Voice & toast alert when approaching a toll booth within 600m during navigation
  useEffect(() => {
    if (
      !isNavigating ||
      travelMode !== 'driving' ||
      !activeLiveFix ||
      visibleTollBooths.length === 0
    ) {
      return;
    }

    for (const booth of visibleTollBooths) {
      if (alertedTollsRef.current.has(booth.id)) continue;
      const dist = haversineDistance(activeLiveFix, booth);
      if (dist <= 600) {
        alertedTollsRef.current.add(booth.id);
        const feeText =
          booth.boothRole === 'entry'
            ? 'trạm vào ETC'
            : booth.feeVnd !== null
              ? `phí dự kiến khoảng ${formatVnd(booth.feeVnd)}`
              : 'thu phí ETC';
        addToast('info', `Sắp đến ${booth.name} cách ${formatDistance(dist)} — ${feeText}.`);
        if (voiceEnabled && !alertMuted) {
          speakVietnamese(
            booth.boothRole === 'entry'
              ? `Phía trước ${Math.round(dist)} mét là ${booth.name}, trạm vào thu phí tự động.`
              : booth.feeVnd !== null
                ? `Phía trước ${Math.round(dist)} mét là ${booth.name}, phí dự kiến khoảng ${booth.feeVnd.toLocaleString('vi-VN')} đồng.`
                : `Phía trước ${Math.round(dist)} mét là ${booth.name}.`,
          );
        }
      }
    }
  }, [isNavigating, travelMode, activeLiveFix, visibleTollBooths, voiceEnabled, alertMuted, addToast]);

  // Voice turn-by-turn announcements (vi-VN)
  useEffect(() => {
    if (!isNavigating || !voiceEnabled || !navProgress || !currentNavStep) return;

    if (navProgress.isArrived && !arrivedAnnouncedRef.current) {
      arrivedAnnouncedRef.current = true;
      speakVietnamese('Bạn đã đến nơi. Chúc bạn thượng lộ bình an.');
      return;
    }

    const dist = navProgress.distanceToNextStep;
    const farKey = `${currentNavStep.id}_far`;
    const nearKey = `${currentNavStep.id}_near`;

    if (dist <= 260 && dist > 85 && !spokenKeysRef.current.has(farKey)) {
      spokenKeysRef.current.add(farKey);
      speakVietnamese(`Sau ${formatDistance(dist)}, ${currentNavStep.instruction}`);
    } else if (dist <= 75 && dist >= 8 && !spokenKeysRef.current.has(nearKey)) {
      spokenKeysRef.current.add(nearKey);
      speakVietnamese(currentNavStep.instruction);
    }
  }, [isNavigating, voiceEnabled, navProgress, currentNavStep]);

  // Privacy-safe off-route deviation logging (no coordinates stored)
  useEffect(() => {
    if (!navProgress?.isOffRoute) {
      loggedCurrentOffRouteRef.current = false;
      return;
    }
    if (
      navigationMode !== 'gps' ||
      !deviationLogEnabled ||
      !activeLiveFix ||
      (activeLiveFix.accuracy ?? 0) > 50 ||
      loggedCurrentOffRouteRef.current
    ) {
      return;
    }
    loggedCurrentOffRouteRef.current = true;
    const entry: DeviationEntry = {
      time: activeLiveFix.timestamp,
      mode: travelMode,
      provider: activeRoute?.provider,
      distanceMeters: Math.round(navProgress.distanceFromRoute),
      accuracyMeters: activeLiveFix.accuracy,
    };
    setDeviations((prev) => [entry, ...prev].slice(0, 100));
  }, [
    navigationMode,
    navProgress?.isOffRoute,
    navProgress?.distanceFromRoute,
    deviationLogEnabled,
    activeLiveFix,
    travelMode,
    activeRoute?.provider,
    setDeviations,
  ]);

  // Abort any in-flight reroute on unmount
  useEffect(() => {
    return () => {
      rerouteAbortRef.current?.abort();
    };
  }, []);

  // Automatic off-route re-routing in live GPS mode
  useEffect(() => {
    if (
      navigationMode !== 'gps' ||
      !navProgress?.isOffRoute ||
      !activeLiveFix ||
      (activeLiveFix.accuracy ?? 0) > 50 ||
      rerouting ||
      resolvedWaypoints.length < 2
    ) {
      return;
    }
    const now = Date.now();
    if (now - lastRerouteAtRef.current < 10000) return;

    const nextLegOffset = rerouteLegOffsetRef.current + (currentNavStep?.legIndex ?? 0);
    const remaining = resolvedWaypoints.slice(nextLegOffset + 1);
    if (remaining.length === 0) return;

    lastRerouteAtRef.current = now;
    rerouteAbortRef.current?.abort();
    const controller = new AbortController();
    rerouteAbortRef.current = controller;
    setRerouting(true);
    addToast('info', 'Bạn đã đi lệch lộ trình — đang tính lại đường mới...');
    if (voiceEnabled) speakVietnamese('Đang tính lại lộ trình.');

    calculateRoutes(
      [
        { lat: activeLiveFix.lat, lng: activeLiveFix.lng },
        ...remaining.map((w) => ({ lat: w.place.lat, lng: w.place.lng })),
      ],
      travelMode,
      controller.signal,
      { avoidHighways: travelMode === 'driving' && avoidHighways },
    )
      .then((nextRoutes) => {
        if (controller.signal.aborted) return;
        if (travelMode === 'driving' && avoidHighways && !nextRoutes[0]?.avoidsHighway) {
          addToast('warning', 'Chưa tìm được tuyến mới tránh cao tốc. Đang giữ lộ trình cũ.');
          return;
        }
        if (nextRoutes.length > 0) {
          if (travelMode === 'driving' && nextRoutes[0].provider === 'OSRM') {
            addToast('warning', 'Đã chuyển sang tuyến dự phòng OSRM.');
          }
          rerouteLegOffsetRef.current = nextLegOffset;
          setRoutes(nextRoutes);
          setSelectedRouteIndex(0);
          spokenKeysRef.current.clear();
          alertedCamerasRef.current.clear();
          alertedTollsRef.current.clear();
          navCoordHintRef.current = 0;
          arrivedAnnouncedRef.current = false;
        }
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        addToast('warning', 'Chưa thể tính lại đường. Đang giữ lộ trình cũ.');
      })
      .finally(() => {
        if (rerouteAbortRef.current === controller) {
          rerouteAbortRef.current = null;
          setRerouting(false);
        }
      });
  }, [
    navigationMode,
    navProgress?.isOffRoute,
    activeLiveFix,
    rerouting,
    resolvedWaypoints,
    currentNavStep?.legIndex,
    travelMode,
    avoidHighways,
    voiceEnabled,
    addToast,
  ]);

  // Warn if no Vietnamese TTS voice is installed while voice guidance is active
  useEffect(() => {
    if (!voiceEnabled || !isNavigating) return;
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const timer = window.setTimeout(() => {
      const voices = window.speechSynthesis.getVoices();
      const hasVi = voices.some((v) => /^vi($|[-_])/i.test(v.lang));
      if (!hasVi) {
        addToast(
          'warning',
          'Chưa tìm thấy giọng tiếng Việt. Hãy xem hướng dẫn trên màn hình hoặc cài giọng Việt trên máy.',
        );
      }
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [voiceEnabled, isNavigating, addToast]);

  // Screen Wake Lock during navigation (re-acquires when returning to foreground)
  useEffect(() => {
    if (!isNavigating) {
      if (wakeLockRef.current) {
        void wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
      return;
    }
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
    };
    const requestWakeLock = () => {
      if (!nav.wakeLock || document.hidden) return;
      nav.wakeLock
        .request('screen')
        .then((lock) => {
          wakeLockRef.current = lock;
        })
        .catch(() => {});
    };
    requestWakeLock();
    const onVisibilityChange = () => {
      if (!document.hidden) requestWakeLock();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (wakeLockRef.current) {
        void wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
    };
  }, [isNavigating]);

  // Sync URL state (skip replaceState while actively navigating to avoid main-thread stalls)
  useEffect(() => {
    if (isNavigating) return;
    const urlState = {
      lat: mapCenter.lat,
      lng: mapCenter.lng,
      zoom: mapZoom,
      layer: activeLayer,
      selectedPlace: sidebarView === 'place' && selectedPlace ? selectedPlace : undefined,
      directions:
        sidebarView === 'directions' && resolvedWaypoints.length >= 2
          ? {
              mode: travelMode,
              avoidHighways: travelMode === 'driving' && avoidHighways ? true : undefined,
              waypoints: resolvedWaypoints.map((w) => ({
                lat: w.place.lat,
                lng: w.place.lng,
                name: w.place.name,
              })),
            }
          : undefined,
    };
    syncUrlState(urlState);
  }, [
    isNavigating,
    mapCenter,
    mapZoom,
    activeLayer,
    sidebarView,
    selectedPlace,
    resolvedWaypoints,
    travelMode,
    avoidHighways,
  ]);

  // Global keyboard shortcuts ('/' focuses search, 'Escape' closes overlays)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);

      if (e.key === '/' && !isTyping && !isNavigating) {
        e.preventDefault();
        document.getElementById('map-search-input')?.focus();
      } else if (e.key === 'Escape') {
        setContextMenu(null);
        setMapPickTarget(null);
        setQuickInspectPlace(null);
        if (measurePoints.length > 0) setMeasurePoints([]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isNavigating, measurePoints.length]);

  const handleSelectPlace = useCallback(
    (place: Place) => {
      setSelectedPlace(place);
      setQuickInspectPlace(null);
      setSearchQuery(place.name);
      setWaypoints(createDefaultWaypoints());
      setRoutes([]);
      setActiveStep(null);
      setMapPickTarget(null);
      setSidebarView('place');
      setSidebarCollapsed(false);
      setMobileSnap('half');
      addToHistory(place);
      triggerFlyTo(place.lat, place.lng, 16);
    },
    [addToHistory, triggerFlyTo],
  );

  const handleSelectCategory = useCallback(
    async (category: CategoryItem | null) => {
      if (!category) {
        setActiveCategory(null);
        setCategoryPlaces([]);
        if (sidebarView === 'explore') setSidebarView('search');
        return;
      }
      if (!mapBounds) return;

      setActiveCategory(category);
      setQuickInspectPlace(null);
      setLoadingCategory(true);
      setSidebarView('explore');
      setSidebarCollapsed(false);
      setMobileSnap('half');

      try {
        const items = await searchNearbyCategory(category.query, mapBounds, mapCenter);
        setCategoryPlaces(items);
        if (items.length === 0) {
          addToast('info', `Không tìm thấy ${category.label.toLowerCase()} ở khu vực hiện tại.`);
        }
      } catch (err: unknown) {
        const msg =
          err instanceof GeocodingError ? err.message : 'Không thể tìm địa điểm quanh đây.';
        addToast('error', msg);
      } finally {
        setLoadingCategory(false);
      }
    },
    [mapBounds, mapCenter, sidebarView, addToast],
  );

  const openDirectionsWithPoint = useCallback(
    (slot: 'origin' | 'destination', place: Place, asyncReverseCoords?: LatLng) => {
      setQuickInspectPlace(null);
      setSidebarView('directions');
      setSidebarCollapsed(false);
      setMobileSnap('half');
      setMapPickTarget(null);

      let targetWaypointId = '';
      setWaypoints((prev) => {
        const list = prev.length >= 2 ? [...prev] : createDefaultWaypoints();
        const idx = slot === 'origin' ? 0 : list.length - 1;
        targetWaypointId = list[idx].id;
        list[idx] = { ...list[idx], label: place.name, place };
        return list;
      });

      if (asyncReverseCoords) {
        reverseGeocode(asyncReverseCoords.lat, asyncReverseCoords.lng)
          .then((resolved) => {
            setWaypoints((prev) =>
              prev.map((w) =>
                w.id === targetWaypointId ? { ...w, label: resolved.name, place: resolved } : w,
              ),
            );
          })
          .catch(() => {});
      }
    },
    [],
  );

  const handleDirectionsFromCoords = useCallback(
    (lat: number, lng: number) => {
      const placeholder: Place = {
        id: `pt_${lat.toFixed(6)}_${lng.toFixed(6)}`,
        name: formatCoords(lat, lng, 5),
        address: formatCoords(lat, lng),
        lat,
        lng,
      };
      openDirectionsWithPoint('origin', placeholder, { lat, lng });
    },
    [openDirectionsWithPoint],
  );

  const handleDirectionsToCoords = useCallback(
    (lat: number, lng: number) => {
      const placeholder: Place = {
        id: `pt_${lat.toFixed(6)}_${lng.toFixed(6)}`,
        name: formatCoords(lat, lng, 5),
        address: formatCoords(lat, lng),
        lat,
        lng,
      };
      openDirectionsWithPoint('destination', placeholder, { lat, lng });
    },
    [openDirectionsWithPoint],
  );

  const handleLookupAddress = useCallback(
    async (lat: number, lng: number) => {
      const tempPlace: Place = {
        id: `rev_${lat.toFixed(6)}_${lng.toFixed(6)}`,
        name: 'Đang tra cứu địa chỉ...',
        address: formatCoords(lat, lng),
        lat,
        lng,
        category: 'Vị trí trên bản đồ',
      };
      setSelectedPlace(tempPlace);
      setQuickInspectPlace(null);
      setWaypoints(createDefaultWaypoints());
      setRoutes([]);
      setActiveStep(null);
      setSidebarView('place');
      setSidebarCollapsed(false);
      setMobileSnap('half');
      setLoadingReversePlace(true);
      triggerFlyTo(lat, lng, Math.max(mapZoom, 16));

      try {
        const resolved = await reverseGeocode(lat, lng);
        setSelectedPlace(resolved);
        setSearchQuery(resolved.name);
        addToHistory(resolved);
      } catch (err: unknown) {
        const fallbackPlace: Place = {
          id: `coord_${lat.toFixed(6)}_${lng.toFixed(6)}`,
          name: `Vị trí (${formatCoords(lat, lng, 5)})`,
          address: `Tọa độ ${formatCoords(lat, lng)}`,
          lat,
          lng,
          category: 'Tọa độ',
        };
        setSelectedPlace(fallbackPlace);
        if (err instanceof GeocodingError) {
          addToast('warning', err.message);
        } else {
          addToast('warning', 'Không tìm thấy địa chỉ chi tiết cho tọa độ này.');
        }
      } finally {
        setLoadingReversePlace(false);
      }
    },
    [mapZoom, triggerFlyTo, addToHistory, addToast],
  );

  const handleDragWaypoint = useCallback((waypointId: string, latlng: LatLng) => {
    const coordLabel = formatCoords(latlng.lat, latlng.lng, 5);
    setWaypoints((prev) =>
      prev.map((w) =>
        w.id === waypointId
          ? {
              ...w,
              label: coordLabel,
              place: {
                id: `drag_${latlng.lat.toFixed(6)}_${latlng.lng.toFixed(6)}`,
                name: coordLabel,
                address: formatCoords(latlng.lat, latlng.lng),
                lat: latlng.lat,
                lng: latlng.lng,
              },
            }
          : w,
      ),
    );
    reverseGeocode(latlng.lat, latlng.lng)
      .then((resolved) => {
        setWaypoints((prev) =>
          prev.map((w) => (w.id === waypointId ? { ...w, label: resolved.name, place: resolved } : w)),
        );
      })
      .catch(() => {});
  }, []);

  const handleStartMeasure = useCallback(
    (lat: number, lng: number) => {
      setQuickInspectPlace(null);
      setMeasurePoints([{ lat, lng }]);
      addToast('info', 'Chế độ đo khoảng cách: nhấn lên bản đồ để thêm điểm.');
    },
    [addToast],
  );

  const handleLocateMe = useCallback(async () => {
    try {
      const pos = await locate();
      setLocationPromptDismissed(true);
      triggerFlyTo(pos.lat, pos.lng, 16);
      lastFollowRef.current = null;
      setFollowMe(true);
      setAutoFollow(true);
      addToast('success', 'Đã định vị vị trí hiện tại của bạn.');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Không thể truy cập vị trí GPS của bạn.';
      if (msg.includes('chặn') || permissionState === 'denied') {
        setLocationPromptDismissed(false);
      }
      addToast('error', msg);
    }
  }, [locate, permissionState, triggerFlyTo, addToast]);

  const handleUseCurrentLocationForWaypoint = useCallback(
    async (waypointId: string) => {
      try {
        const pos = userLocation ?? (await locate());
        const gpsPlace: Place = {
          id: `gps_${pos.lat.toFixed(5)}_${pos.lng.toFixed(5)}`,
          name: 'Vị trí hiện tại của tôi',
          address: formatCoords(pos.lat, pos.lng),
          lat: pos.lat,
          lng: pos.lng,
        };
        setWaypoints((prev) =>
          prev.map((w) =>
            w.id === waypointId ? { ...w, label: gpsPlace.name, place: gpsPlace } : w,
          ),
        );
        triggerFlyTo(pos.lat, pos.lng, 15);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Không thể lấy vị trí GPS hiện tại.';
        addToast('error', msg);
      }
    },
    [userLocation, locate, triggerFlyTo, addToast],
  );

  const handleMapClick = useCallback(
    (latlng: LatLng, source: 'click' | 'hold' = 'click') => {
      setContextMenu(null);

      // Priority 1: Picking a waypoint on map
      if (mapPickTarget) {
        const targetId = mapPickTarget.waypointId;
        const coordLabel = formatCoords(latlng.lat, latlng.lng, 5);
        const pickedPlace: Place = {
          id: `pick_${latlng.lat.toFixed(6)}_${latlng.lng.toFixed(6)}`,
          name: coordLabel,
          address: formatCoords(latlng.lat, latlng.lng),
          lat: latlng.lat,
          lng: latlng.lng,
        };
        setWaypoints((prev) =>
          prev.map((w) => (w.id === targetId ? { ...w, label: coordLabel, place: pickedPlace } : w)),
        );
        setMapPickTarget(null);
        reverseGeocode(latlng.lat, latlng.lng)
          .then((resolved) => {
            setWaypoints((prev) =>
              prev.map((w) => (w.id === targetId ? { ...w, label: resolved.name, place: resolved } : w)),
            );
          })
          .catch(() => {});
        return;
      }

      // Priority 2: Distance measurement active
      if (measurePoints.length > 0) {
        setMeasurePoints((prev) => [...prev, latlng]);
        return;
      }

      // Priority 3: Quick inspect card on long-press empty map; plain click dismisses it
      if (navigationMode === 'off') {
        if (source !== 'hold') {
          setQuickInspectPlace(null);
          return;
        }
        const temp: Place = {
          id: `quick_${latlng.lat.toFixed(6)}_${latlng.lng.toFixed(6)}`,
          name: formatCoords(latlng.lat, latlng.lng, 5),
          address: 'Đang tra cứu địa chỉ...',
          lat: latlng.lat,
          lng: latlng.lng,
        };
        setQuickInspectPlace(temp);
        setLoadingQuickInspect(true);
        reverseGeocode(latlng.lat, latlng.lng)
          .then((resolved) => {
            setQuickInspectPlace((curr) =>
              curr && curr.lat === latlng.lat && curr.lng === latlng.lng ? resolved : curr,
            );
          })
          .catch(() => {
            setQuickInspectPlace((curr) =>
              curr && curr.lat === latlng.lat && curr.lng === latlng.lng
                ? { ...curr, address: formatCoords(latlng.lat, latlng.lng) }
                : curr,
            );
          })
          .finally(() => setLoadingQuickInspect(false));
      }
    },
    [mapPickTarget, measurePoints.length, navigationMode],
  );

  const handleCopyCoords = useCallback(
    async (lat: number, lng: number) => {
      const text = formatCoords(lat, lng);
      const ok = await copyTextToClipboard(text);
      if (ok) addToast('success', `Đã sao chép tọa độ: ${text}`);
      else addToast('warning', `Tọa độ: ${text}`);
    },
    [addToast],
  );

  const handleSharePlace = useCallback(
    async (place: Place) => {
      const query = buildUrlQuery({
        lat: place.lat,
        lng: place.lng,
        zoom: 16,
        layer: activeLayer,
        selectedPlace: place,
      });
      const url = `${window.location.origin}${window.location.pathname}${query}`;
      const ok = await copyTextToClipboard(url);
      if (ok) addToast('success', 'Đã sao chép liên kết chia sẻ địa điểm!');
      else addToast('warning', 'Chưa thể sao chép. Hãy dùng liên kết trên thanh địa chỉ.');
    },
    [activeLayer, addToast],
  );

  const currentRouteQuery = useMemo(() => {
    if (resolvedWaypoints.length < 2) return '';
    return buildUrlQuery({
      directions: {
        mode: travelMode,
        avoidHighways: travelMode === 'driving' && avoidHighways ? true : undefined,
        waypoints: resolvedWaypoints.map((w) => ({
          lat: w.place.lat,
          lng: w.place.lng,
          name: w.place.name,
        })),
      },
    });
  }, [resolvedWaypoints, travelMode, avoidHighways]);

  const isCurrentRouteSaved = Boolean(currentRouteQuery && savedRoutes.includes(currentRouteQuery));

  const handleToggleSavedRoute = useCallback(() => {
    if (!currentRouteQuery) return;
    setSavedRoutes((prev) =>
      prev.includes(currentRouteQuery)
        ? prev.filter((item) => item !== currentRouteQuery)
        : [currentRouteQuery, ...prev].slice(0, 30),
    );
  }, [currentRouteQuery, setSavedRoutes]);

  const handleShareRoute = useCallback(async () => {
    if (resolvedWaypoints.length < 2) return;
    const query = buildUrlQuery({
      lat: mapCenter.lat,
      lng: mapCenter.lng,
      zoom: mapZoom,
      layer: activeLayer,
      directions: {
        mode: travelMode,
        avoidHighways: travelMode === 'driving' && avoidHighways ? true : undefined,
        waypoints: resolvedWaypoints.map((w) => ({
          lat: w.place.lat,
          lng: w.place.lng,
          name: w.place.name,
        })),
      },
    });
    const url = `${window.location.origin}${window.location.pathname}${query}`;
    const ok = await copyTextToClipboard(url);
    if (ok) addToast('success', 'Đã sao chép liên kết chia sẻ lộ trình!');
    else addToast('warning', 'Chưa thể sao chép. Hãy dùng liên kết trên thanh địa chỉ.');
  }, [resolvedWaypoints, mapCenter, mapZoom, activeLayer, travelMode, avoidHighways, addToast]);

  const handleUseBasicMap = useCallback(() => {
    setCameraPerspective('2d');
    setUseBasicMap(true);
    setActiveLayer('standard');
  }, []);

  const handleChangePerspective = useCallback(
    (next: CameraPerspective) => {
      if (next !== '2d' && !use3D) {
        addToast('warning', 'Trình duyệt của bạn không hỗ trợ bản đồ 3D lúc này.');
        return;
      }
      requestCompassPermission();
      setCameraPerspective(next);
    },
    [use3D, requestCompassPermission, addToast],
  );

  const handleToggleFollowHeading = useCallback(() => {
    requestCompassPermission();
    setFollowHeading((prev) => {
      const next = !prev;
      addToast(
        'info',
        next ? 'Đã bật xoay bản đồ theo hướng đang đi.' : 'Đã cố định bản đồ hướng Bắc.',
      );
      return next;
    });
  }, [requestCompassPermission, addToast]);

  const handleStartNavigation = useCallback(
    (mode: 'gps' | 'simulate') => {
      if (!activeRoute) return;
      requestCompassPermission();
      rerouteLegOffsetRef.current = 0;
      loggedCurrentOffRouteRef.current = false;
      spokenKeysRef.current.clear();
      alertedCamerasRef.current.clear();
      alertedTollsRef.current.clear();
      navCoordHintRef.current = 0;
      arrivedAnnouncedRef.current = false;
      simDistanceRef.current = 0;
      lastSpeedLookupPosRef.current = null;
      setQuickInspectPlace(null);
      setMeasurePoints([]);
      setAutoFollow(true);
      setFollowHeading(true);
      if (use3D && cameraPerspective === '2d') {
        setCameraPerspective('3d-third');
      }
      setNavigationMode(mode);
      if (mode === 'gps') {
        addToast('success', 'Đã bật định vị tuyến đường liên tục.');
      } else {
        addToast('info', 'Đang chạy mô phỏng. Bạn có thể đổi tốc độ 1x/2x/3x và góc nhìn trong mục Lớp bản đồ.');
      }
      if (voiceEnabled && activeRoute.steps[0]) {
        speakVietnamese(`Bắt đầu dẫn đường. ${activeRoute.steps[0].instruction}`);
      }
    },
    [activeRoute, requestCompassPermission, use3D, cameraPerspective, voiceEnabled, addToast],
  );

  const handleExitNavigation = useCallback(() => {
    rerouteAbortRef.current?.abort();
    rerouteLegOffsetRef.current = 0;
    loggedCurrentOffRouteRef.current = false;
    setNavigationMode('off');
    setSimulatedFix(null);
    setRerouting(false);
    setAutoFollow(true);
    setCameraPerspective('2d');
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    if (activeRoute) {
      triggerFitBounds(activeRoute.bounds);
    }
  }, [activeRoute, triggerFitBounds]);

  const handleSelectRoute = useCallback(
    (index: number) => {
      setSelectedRouteIndex(index);
      setActiveStep(null);
      const chosen = routes[index];
      if (chosen) triggerFitBounds(chosen.bounds);
    },
    [routes, triggerFitBounds],
  );

  const handleSelectStep = useCallback(
    (step: RouteStep) => {
      setActiveStep(step);
      triggerFlyTo(step.location.lat, step.location.lng, 17);
      if (window.innerWidth < 768) {
        setMobileSnap('peek');
      }
    },
    [triggerFlyTo],
  );

  const handleMapMoveEnd = useCallback((center: LatLng, zoom: number, bounds: MapBounds) => {
    setMapCenter(center);
    setMapZoom(zoom);
    setMapBounds(bounds);
  }, []);

  const handleToggleVoice = useCallback(() => setVoiceEnabled((v) => !v), [setVoiceEnabled]);
  const handleRecenter = useCallback(() => setAutoFollow(true), []);
  const handleCycleSimSpeed = useCallback(
    () => setSimSpeedMultiplier((m) => (m >= 3 ? 1 : m + 1)),
    [],
  );
  const handleToggleAlertMute = useCallback(() => setAlertMuted((m) => !m), [setAlertMuted]);
  const handleCloseSpeedHud = useCallback(() => setShowSpeedHud(false), []);
  const handleToggleSpeedHud = useCallback(() => setShowSpeedHud((v) => !v), []);
  const [panNonce, setPanNonce] = useState(0);

  // Free-roam follow: keep the map centered on the moving GPS dot (outside navigation).
  useEffect(() => {
    if (!followMe || isNavigating || !autoFollow || !gpsLiveFix) return;
    const last = lastFollowRef.current;
    const now = Date.now();
    if (last) {
      const moved = haversineDistance(last, gpsLiveFix);
      if (now - last.at < 1200 || moved < 3) return;
    }
    lastFollowRef.current = { lat: gpsLiveFix.lat, lng: gpsLiveFix.lng, at: now };
    setFlyTarget({ lat: gpsLiveFix.lat, lng: gpsLiveFix.lng, zoom: mapZoom, ts: now });
  }, [followMe, isNavigating, autoFollow, gpsLiveFix, mapZoom]);
  const handleUserManualPan = useCallback(() => {
    setAutoFollow(false);
    setPanNonce((n) => n + 1);
  }, []);

  // After the user browses away from the vehicle, jump back after ~30s of inactivity.
  useEffect(() => {
    if (!(isNavigating || followMe) || autoFollow) return;
    const timer = window.setTimeout(() => {
      lastFollowRef.current = null;
      setAutoFollow(true);
    }, 30_000);
    return () => window.clearTimeout(timer);
  }, [isNavigating, followMe, autoFollow, panNonce]);
  const handleCancelMapPick = useCallback(() => setMapPickTarget(null), []);
  const handleToggleAvoidHighways = useCallback(() => setAvoidHighways((v) => !v), []);
  const handleSelectTollBooth = useCallback(
    (booth: RouteTollBooth) => {
      triggerFlyTo(booth.lat, booth.lng, 16);
      if (window.innerWidth < 768) {
        setMobileSnap('peek');
      }
    },
    [triggerFlyTo],
  );

  const cycleMobileSnap = () => {
    setMobileSnap((prev) => (prev === 'peek' ? 'half' : prev === 'half' ? 'full' : 'peek'));
  };

  const handleSheetTouchStart = (e: React.TouchEvent) => {
    sheetDragStartY.current = e.touches[0].clientY;
  };

  const handleSheetTouchEnd = (e: React.TouchEvent) => {
    if (sheetDragStartY.current === null) return;
    const deltaY = e.changedTouches[0].clientY - sheetDragStartY.current;
    sheetDragStartY.current = null;
    if (Math.abs(deltaY) < 30) return;
    if (deltaY < 0) setMobileSnap((prev) => (prev === 'peek' ? 'half' : 'full'));
    else setMobileSnap((prev) => (prev === 'full' ? 'half' : 'peek'));
  };

  const hasOpenPanel = !isNavigating && sidebarView !== 'search';
  const isSidebarCollapsed = hasOpenPanel && sidebarCollapsed;
  const mobileSheetHeightClass =
    mobileSnap === 'full'
      ? 'h-[84dvh]'
      : mobileSnap === 'half'
        ? 'h-[min(65dvh,max(390px,50dvh))]'
        : 'h-[106px]';

  const panelSurfaceClass = isDark
    ? 'bg-slate-900/95 border-slate-700/80 text-slate-100'
    : 'bg-white/97 border-slate-200/90 text-slate-800';

  const renderPanelContent = () => {
    if (sidebarView === 'place' && selectedPlace) {
      return (
        <PlaceDetailPanel
          place={selectedPlace}
          isFavorite={isFavoritePlace(selectedPlace)}
          loadingAddress={loadingReversePlace}
          onClose={() => {
            setSelectedPlace(null);
            setSidebarView('search');
            setSidebarCollapsed(false);
          }}
          onDirectionsTo={(place) => openDirectionsWithPoint('destination', place)}
          onDirectionsFrom={(place) => openDirectionsWithPoint('origin', place)}
          onToggleFavorite={handleToggleFavorite}
          onShare={handleSharePlace}
          onCopyCoords={handleCopyCoords}
          isDark={isDark}
        />
      );
    }

    if (sidebarView === 'explore' && activeCategory) {
      return (
        <ExplorePanel
          category={activeCategory}
          places={categoryPlaces}
          loading={loadingCategory}
          mapCenter={mapCenter}
          onSelectPlace={handleSelectPlace}
          onDirectionsTo={(place) => openDirectionsWithPoint('destination', place)}
          onRefresh={() => {
            if (activeCategory) void handleSelectCategory(activeCategory);
          }}
          onClose={() => {
            setActiveCategory(null);
            setCategoryPlaces([]);
            setSidebarView('search');
            setSidebarCollapsed(false);
          }}
          isDark={isDark}
        />
      );
    }

    if (sidebarView === 'directions') {
      return (
        <DirectionsPanel
          waypoints={waypoints}
          travelMode={travelMode}
          avoidHighways={avoidHighways}
          tollBooths={visibleTollBooths}
          routes={routes}
          selectedRouteIndex={selectedRouteIndex}
          activeStepId={activeStep?.id ?? null}
          loadingRoute={loadingRoute}
          routeError={routeError}
          mapCenter={mapCenter}
          mapBounds={mapBounds}
          favorites={favorites}
          history={history}
          mapPickTarget={mapPickTarget}
          locatingGps={locatingGps}
          onClose={() => {
            setSidebarView(selectedPlace ? 'place' : 'search');
            setSidebarCollapsed(false);
            setWaypoints(createDefaultWaypoints());
            setRoutes([]);
            setActiveStep(null);
            setMapPickTarget(null);
          }}
          onChangeMode={setTravelMode}
          onToggleAvoidHighways={handleToggleAvoidHighways}
          onSelectTollBooth={handleSelectTollBooth}
          onUpdateWaypointLabel={(id, label) =>
            setWaypoints((prev) => prev.map((w) => (w.id === id ? { ...w, label } : w)))
          }
          onSetWaypointPlace={(id, place) =>
            setWaypoints((prev) =>
              prev.map((w) =>
                w.id === id ? { ...w, label: place ? place.name : w.label, place } : w,
              ),
            )
          }
          onUseCurrentLocation={handleUseCurrentLocationForWaypoint}
          onStartPickOnMap={setMapPickTarget}
          onSwapWaypoints={() => setWaypoints((prev) => [...prev].reverse())}
          onReorderWaypoints={(fromIndex, toIndex) =>
            setWaypoints((prev) => reorderWaypoints(prev, fromIndex, toIndex))
          }
          onAddWaypoint={() => {
            setWaypoints((prev) =>
              addWaypointStop(prev, { id: generateId('wp'), label: '', place: null }, 8),
            );
          }}
          onRemoveWaypoint={(id) =>
            setWaypoints((prev) => removeWaypointAt(prev, id))
          }
          onSelectRoute={handleSelectRoute}
          onSelectStep={handleSelectStep}
          onStartNavigation={() => handleStartNavigation('gps')}
          onStartSimulation={() => handleStartNavigation('simulate')}
          routeSaved={isCurrentRouteSaved}
          onToggleSavedRoute={handleToggleSavedRoute}
          onShareRoute={handleShareRoute}
          onRetryRoute={() => {
            forceRouteRefreshRef.current = true;
            setRouteRetryToken((n) => n + 1);
          }}
          onNotifyError={(msg) => addToast('error', msg)}
          isDark={isDark}
        />
      );
    }

    if (sidebarView === 'saved') {
      return (
        <SavedPlacesPanel
          travelData={{
            cameraCount: customCameras.length,
            onCameras: (cams) => {
              setCustomCameras(cams);
              if (cams.length) setShowSpeedSigns(true);
            },
            logEnabled: deviationLogEnabled,
            onLogEnabled: setDeviationLogEnabled,
            deviations,
            onClearLog: () => setDeviations([]),
          }}
          savedRoutes={savedRoutes}
          onRemoveRoute={(q) => setSavedRoutes((prev) => prev.filter((item) => item !== q))}
          favorites={favorites}
          history={history}
          onSelectPlace={handleSelectPlace}
          onRemoveFavorite={(id) => {
            setFavorites((prev) => prev.filter((item) => item.id !== id));
            addToast('info', 'Đã xóa khỏi danh sách đã lưu.');
          }}
          onRemoveHistory={(id) => setHistory((prev) => prev.filter((item) => item.id !== id))}
          onClearHistory={() => {
            setHistory([]);
            addToast('info', 'Đã xóa toàn bộ lịch sử tìm kiếm.');
          }}
          onClose={() => {
            setSidebarView('search');
            setSidebarCollapsed(false);
          }}
          isDark={isDark}
        />
      );
    }

    return null;
  };

  const showSpeedWidget = isNavigating || showSpeedHud;
  const showLocationPrompt =
    !isNavigating &&
    !hasOpenPanel &&
    !userLocation &&
    !locationPromptDismissed &&
    (permissionState === 'prompt' || permissionState === 'denied');

  const roundedSpeedKmh = Math.round(activeLiveFix?.speedKmh ?? 0);

  const leafletFallback = (
    <MapView
      initialCenter={mapCenter}
      initialZoom={mapZoom}
      activeLayer={activeLayer}
      showSatelliteLabels={showSatelliteLabels}
      showSpeedSigns={showSpeedSigns}
      showSpeedHud={showSpeedHud}
      selectedPlace={selectedPlace}
      quickInspectPlace={quickInspectPlace}
      categoryPlaces={categoryPlaces}
      categoryColor={activeCategory?.color ?? '#2563eb'}
      waypoints={waypoints}
      routes={routes}
      selectedRouteIndex={selectedRouteIndex}
      activeStep={activeStep}
      userLocation={displayUserLocation}
      userAccuracy={userAccuracy}
      liveFix={activeLiveFix}
      navigationMode={navigationMode}
      navProgress={navProgress}
      autoFollow={autoFollow}
      speedSigns={visibleSpeedSigns}
      tollBooths={visibleTollBooths}
      measurePoints={measurePoints}
      locatingGps={locatingGps}
      flyTarget={flyTarget}
      fitBoundsTarget={fitBoundsTarget}
      sidebarOpen={hasOpenPanel && !isSidebarCollapsed}
      mapPickTarget={mapPickTarget}
      onMapMoveEnd={handleMapMoveEnd}
      onContextMenu={setContextMenu}
      onMapClick={handleMapClick}
      onSelectRoute={handleSelectRoute}
      onSelectCategoryPlace={handleSelectPlace}
      onDragWaypoint={handleDragWaypoint}
      onLocateMe={handleLocateMe}
      onToggleSpeedHud={handleToggleSpeedHud}
      onUserManualPan={handleUserManualPan}
      onCancelMapPick={handleCancelMapPick}
    />
  );

  const layerSwitcherNode = (
    <LayerSwitcher
      navigating={isNavigating}
      perspective={use3D ? cameraPerspective : undefined}
      onChangePerspective={handleChangePerspective}
      activeLayer={activeLayer}
      showSatelliteLabels={showSatelliteLabels}
      showSpeedSigns={showSpeedSigns}
      onRestore3D={useBasicMap && webglSupported ? () => setUseBasicMap(false) : undefined}
      onChangeLayer={setActiveLayer}
      onToggleSatelliteLabels={() => setShowSatelliteLabels((v) => !v)}
      onToggleSpeedSigns={() => setShowSpeedSigns((v) => !v)}
    />
  );

  return (
    <main
      data-theme={isDark ? 'dark' : 'light'}
      data-panel={hasOpenPanel && !isSidebarCollapsed ? mobileSnap : 'closed'}
      data-navigating={isNavigating}
      className="relative w-screen h-dvh overflow-hidden select-none"
    >
      <h1 className="sr-only">Bản Đồ Việt — Ứng dụng bản đồ tương tác và dẫn đường trực tiếp</h1>

      {use3D ? (
        <MapErrorBoundary onFailure={handleUseBasicMap}>
          <Suspense
            fallback={
              <div
                className="grid h-full place-items-center bg-slate-100 text-sm text-slate-600 dark:bg-slate-900 dark:text-slate-200"
                role="status"
              >
                Đang tải bản đồ…
              </div>
            }
          >
            <MapView3D
              perspective={cameraPerspective}
              initialCenter={mapCenter}
              initialZoom={mapZoom}
              activeLayer={activeLayer}
              showSatelliteLabels={showSatelliteLabels}
              showSpeedSigns={showSpeedSigns}
              showSpeedHud={showSpeedHud}
              travelMode={travelMode}
              selectedPlace={selectedPlace}
              quickInspectPlace={quickInspectPlace}
              categoryPlaces={categoryPlaces}
              categoryColor={activeCategory?.color ?? '#2563eb'}
              waypoints={waypoints}
              routes={routes}
              selectedRouteIndex={selectedRouteIndex}
              activeStep={activeStep}
              userLocation={displayUserLocation}
              userAccuracy={userAccuracy}
              liveFix={activeLiveFix}
              deviceHeading={deviceHeading}
              followHeading={followHeading}
              navigationMode={navigationMode}
              navProgress={navProgress}
              autoFollow={autoFollow}
              speedSigns={visibleSpeedSigns}
              tollBooths={visibleTollBooths}
              measurePoints={measurePoints}
              locatingGps={locatingGps}
              flyTarget={flyTarget}
              fitBoundsTarget={fitBoundsTarget}
              sidebarOpen={hasOpenPanel && !isSidebarCollapsed}
              mapPickTarget={mapPickTarget}
              onUseBasicMap={handleUseBasicMap}
              onMapMoveEnd={handleMapMoveEnd}
              onContextMenu={setContextMenu}
              onMapClick={handleMapClick}
              onSelectRoute={handleSelectRoute}
              onSelectCategoryPlace={handleSelectPlace}
              onDragWaypoint={handleDragWaypoint}
              onLocateMe={handleLocateMe}
              onToggleSpeedHud={handleToggleSpeedHud}
              onToggleFollowHeading={handleToggleFollowHeading}
              onUserManualPan={handleUserManualPan}
              onRecenter={handleRecenter}
              onCancelMapPick={handleCancelMapPick}
            />
          </Suspense>
        </MapErrorBoundary>
      ) : (
        leafletFallback
      )}

      {!isNavigating && (
        <div
          className={`map-credits fixed bottom-1.5 left-2 z-[900] max-w-[75vw] truncate rounded-md px-1.5 py-0.5 text-[10px] leading-tight pointer-events-auto ${
            isDark
              ? 'bg-slate-950/75 text-slate-300'
              : 'bg-white/80 text-slate-600'
          }`}
        >
          {activeLayer !== 'standard' && 'Esri · '}
          {use3D && (
            <>
              <a
                href="https://openfreemap.org/"
                target="_blank"
                rel="noreferrer"
              >
                OpenFreeMap
              </a>
              {' · '}
            </>
          )}
          <a
            href="https://www.openstreetmap.org/copyright"
            target="_blank"
            rel="noreferrer"
          >
            © OpenStreetMap
          </a>
        </div>
      )}

      {/* Layer Switcher (embeds 2D/3D camera perspective controls; moves into LiveNavigationHud during nav) */}
      {!isNavigating && layerSwitcherNode}

      {/* Desktop Top Category Pills */}
      {!isNavigating && !isMobileViewport && sidebarView !== 'directions' && (
        <div className="hidden md:block fixed top-[18px] left-[432px] right-[82px] z-[1045] pointer-events-auto">
          <CategoryBar
            activeCategory={activeCategory?.id ?? null}
            loading={loadingCategory}
            onSelectCategory={handleSelectCategory}
            isDark={isDark}
          />
        </div>
      )}

      {/* Desktop Left Floating Search & Collapsible Sidebar */}
      {!isNavigating && !isMobileViewport && (
        <div className="hidden md:flex fixed top-4 left-4 z-[1060] items-start pointer-events-none">
          <div
            className={`flex flex-col gap-2.5 w-[400px] max-h-[calc(100dvh-2rem)] transition-all duration-300 ease-out ${
              isSidebarCollapsed
                ? '-translate-x-[416px] opacity-0 pointer-events-none'
                : 'translate-x-0 opacity-100 pointer-events-auto'
            }`}
          >
            {sidebarView !== 'directions' && (
              <SearchBar
                query={searchQuery}
                onQueryChange={setSearchQuery}
                mapCenter={mapCenter}
                mapBounds={mapBounds}
                userLocation={userLocation}
                history={history}
                favorites={favorites}
                onSelectPlace={handleSelectPlace}
                onQuickDirectionsTo={(place) => openDirectionsWithPoint('destination', place)}
                onOpenDirections={() => {
                  setSidebarView('directions');
                  setSidebarCollapsed(false);
                }}
                onOpenSaved={() => {
                  setSidebarView((v) => (v === 'saved' ? 'search' : 'saved'));
                  setSidebarCollapsed(false);
                }}
                onRemoveHistory={(id) =>
                  setHistory((prev) => prev.filter((item) => item.id !== id))
                }
                onClearHistory={() => {
                  setHistory([]);
                  addToast('info', 'Đã xóa toàn bộ lịch sử tìm kiếm.');
                }}
                onError={(msg) => addToast('error', msg)}
                isDark={isDark}
              />
            )}

            {hasOpenPanel && (
              <section
                className={`rounded-2xl border shadow-2xl backdrop-blur-md overflow-hidden flex flex-col max-h-[calc(100dvh-6.5rem)] animate-slide-down ${panelSurfaceClass}`}
                aria-label="Bảng thông tin bản đồ"
              >
                {renderPanelContent()}
              </section>
            )}
          </div>

          {hasOpenPanel && (
            <button
              id="sidebar-collapse-toggle"
              type="button"
              onClick={() => setSidebarCollapsed((c) => !c)}
              className={`pointer-events-auto mt-3 h-11 w-6 rounded-r-xl border border-l-0 shadow-md backdrop-blur-md flex items-center justify-center transition-all cursor-pointer ${
                isSidebarCollapsed ? '-ml-[400px] rounded-xl border-l' : 'ml-0'
              } ${
                isDark
                  ? 'bg-slate-900/95 border-slate-700 text-slate-300 hover:bg-slate-800'
                  : 'bg-white/95 border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
              title={isSidebarCollapsed ? 'Mở rộng thanh bên' : 'Thu gọn thanh bên'}
              aria-label={isSidebarCollapsed ? 'Mở rộng thanh bên' : 'Thu gọn thanh bên'}
            >
              {isSidebarCollapsed ? (
                <ChevronRight className="w-4 h-4" />
              ) : (
                <ChevronLeft className="w-4 h-4" />
              )}
            </button>
          )}
        </div>
      )}

      {/* Mobile Top Search Bar + Category Pills */}
      {!isNavigating && isMobileViewport && sidebarView !== 'directions' && (
        <div className="mobile-search md:hidden fixed top-3 left-3 right-[70px] z-[1060] space-y-2">
          <SearchBar
            query={searchQuery}
            onQueryChange={setSearchQuery}
            mapCenter={mapCenter}
            mapBounds={mapBounds}
            userLocation={userLocation}
            history={history}
            favorites={favorites}
            onSelectPlace={handleSelectPlace}
            onQuickDirectionsTo={(place) => openDirectionsWithPoint('destination', place)}
            onOpenDirections={() => {
              setSidebarView('directions');
              setMobileSnap('half');
            }}
            onOpenSaved={() => {
              setSidebarView((v) => (v === 'saved' ? 'search' : 'saved'));
              setMobileSnap('half');
            }}
            onRemoveHistory={(id) => setHistory((prev) => prev.filter((item) => item.id !== id))}
            onClearHistory={() => {
              setHistory([]);
              addToast('info', 'Đã xóa toàn bộ lịch sử tìm kiếm.');
            }}
            onError={(msg) => addToast('error', msg)}
            isDark={isDark}
            compact
          />
          <CategoryBar
            activeCategory={activeCategory?.id ?? null}
            loading={loadingCategory}
            onSelectCategory={handleSelectCategory}
            isDark={isDark}
          />
        </div>
      )}

      {/* Mobile Bottom Sheet */}
      {hasOpenPanel && isMobileViewport && (
        <section
          className={`mobile-sheet md:hidden fixed inset-x-0 bottom-0 z-[1080] rounded-t-3xl border-t shadow-2xl backdrop-blur-md flex flex-col transition-[height] duration-300 ease-out ${mobileSheetHeightClass} ${panelSurfaceClass}`}
          aria-label="Bảng thông tin di động"
        >
          <div
            onTouchStart={handleSheetTouchStart}
            onTouchEnd={handleSheetTouchEnd}
            onClick={cycleMobileSnap}
            className="flex flex-col items-center pt-2.5 pb-1.5 cursor-pointer shrink-0"
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') cycleMobileSnap();
            }}
            aria-label="Thay đổi chiều cao bảng"
          >
            <div className={`w-10 h-1 rounded-full ${isDark ? 'bg-slate-600' : 'bg-slate-300'}`} />
            <span className="mt-0.5 text-[10px] text-slate-400 flex items-center gap-0.5">
              {mobileSnap === 'full' ? (
                <>
                  <ChevronDown className="w-3 h-3" /> Thu gọn
                </>
              ) : (
                <>
                  <ChevronUp className="w-3 h-3" /> Kéo lên để xem thêm
                </>
              )}
            </span>
          </div>
          <div className="flex-1 min-h-0 overflow-hidden flex flex-col">
            {renderPanelContent()}
          </div>
        </section>
      )}

      {/* Mobile & Desktop Location Permission Prompt */}
      {showLocationPrompt && (
        <LocationPermissionPrompt
          permissionState={permissionState}
          loading={locatingGps}
          onRequestLocation={handleLocateMe}
          onDismiss={() => setLocationPromptDismissed(true)}
          isDark={isDark}
        />
      )}

      {/* Live Navigation Turn-by-Turn Overlay */}
      {isNavigating && (
        <LiveNavigationHud
          notice={toasts.at(-1)?.message}
          currentStep={currentNavStep}
          nextStep={nextNavStep}
          progress={navProgress}
          rerouting={rerouting}
          autoFollow={autoFollow}
          voiceEnabled={voiceEnabled}
          isSimulated={navigationMode === 'simulate'}
          simSpeedMultiplier={simSpeedMultiplier}
          layerSwitcher={layerSwitcherNode}
          onToggleVoice={handleToggleVoice}
          onRecenter={handleRecenter}
          onCycleSimSpeed={handleCycleSimSpeed}
          onExit={handleExitNavigation}
        />
      )}

      {/* Floating Live Speedometer & Speed Limit Sign HUD */}
      {showSpeedWidget && (
        <SpeedHud
          speedKmh={roundedSpeedKmh}
          speedLimit={currentSpeedLimit}
          alertMuted={alertMuted}
          onToggleAlertMute={handleToggleAlertMute}
          onClose={handleCloseSpeedHud}
          isNavigating={isNavigating}
          isSimulated={navigationMode === 'simulate'}
          sidebarOffsetDesktop={hasOpenPanel && !isSidebarCollapsed}
          isDark={isDark}
        />
      )}

      {/* Long-press Quick Inspect Card */}
      {!isNavigating && measurePoints.length === 0 && quickInspectPlace && (
        <QuickInspectCard
          place={quickInspectPlace}
          loading={loadingQuickInspect}
          onDirectionsTo={(place) => openDirectionsWithPoint('destination', place)}
          onViewDetail={handleSelectPlace}
          onMore={(x, y) => setContextMenu({ x, y, latlng: quickInspectPlace })}
          onClose={() => setQuickInspectPlace(null)}
          isDark={isDark}
        />
      )}

      {/* Distance Measurement Floating Card */}
      {!isNavigating && measurePoints.length > 0 && (
        <MeasureCard
          points={measurePoints}
          onUndo={() => setMeasurePoints((prev) => prev.slice(0, -1))}
          onClear={() => setMeasurePoints([])}
          isDark={isDark}
        />
      )}

      {/* Right-click / Mobile Long-press Context Menu */}
      <MapContextMenu
        menu={contextMenu}
        onClose={() => setContextMenu(null)}
        onDirectionsFrom={handleDirectionsFromCoords}
        onDirectionsTo={handleDirectionsToCoords}
        onLookupAddress={handleLookupAddress}
        onStartMeasure={handleStartMeasure}
        onCopyCoords={handleCopyCoords}
        isDark={isDark}
      />

      {/* Toast Notifications (shown inside LiveNavigationHud banner during active nav) */}
      {!isNavigating && <ToastContainer toasts={toasts} onDismiss={removeToast} isDark={isDark} />}
    </main>
  );
}
