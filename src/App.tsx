import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ChevronUp, ChevronDown } from 'lucide-react';
import type {
  CameraPerspective,
  CategoryItem,
  ContextMenuState,
  CurrentSpeedLimit,
  DeviationEntry,
  FitBoundsTarget,
  FlyTarget,
  LatLng,
  MapBounds,
  MapPickTarget,
  MobileSheetSnap,
  Place,
  RouteStep,
  RouteTollBooth,
  SidebarView,
  SpeedSign,
  TileLayerId,
  TravelMode,
  Waypoint,
} from './types/map';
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
import CommunityReportModal from './components/CommunityReportModal';
import { useLocalStorage } from './hooks/useLocalStorage';
import { useGeolocation } from './hooks/useGeolocation';
import { useLiveTracking } from './hooks/useLiveTracking';
import { useDeviceHeading } from './hooks/useDeviceHeading';
import { useDebounce } from './hooks/useDebounce';
import { useToast } from './hooks/useToast';
import { useCommunityReports } from './hooks/useCommunityReports';
import { useRouteCalculation } from './hooks/useRouteCalculation';
import { useNavigationSession } from './hooks/useNavigationSession';
import {
  GeocodingError,
  reverseGeocode,
  searchNearbyCategory,
} from './services/geocodingService';
import { fetchSpeedSignsInBounds, lookupRoadSpeedLimit } from './services/speedLimitService';
import { VN_CURATED_CAMERAS } from './data/vnCameras';
import { isWebGLSupported } from './utils/camera3d';
import { addWaypointStop, resolveWaypoints, removeWaypointAt, reorderWaypoints } from './utils/waypoints';
import { formatCoords, generateId, haversineDistance } from './utils/formatters';
import { buildUrlQuery, parseUrlState, syncUrlState } from './utils/urlSync';
import { unlockAudio } from './utils/soundAlerts';

const MapView3D = lazy(() => import('./components/MapView3D'));
const MapView = lazy(() => import('./components/MapView'));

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
  const [showVnCuratedCameras, setShowVnCuratedCameras] = useLocalStorage<boolean>(
    'vietmaps_vn_cams_v1',
    true,
  );
  const [showCommunityReports, setShowCommunityReports] = useLocalStorage<boolean>(
    'vietmaps_community_v1',
    true,
  );
  const [tomtomApiKey, setTomTomApiKey] = useLocalStorage<string>('vietmaps_tomtom_key_v1', '');
  const [showTrafficOverlay, setShowTrafficOverlay] = useLocalStorage<boolean>(
    'vietmaps_traffic_overlay_v1',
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
  useEffect(() => {
    if (!loadingQuickInspect || !quickInspectPlace) return;
    const { lat, lng } = quickInspectPlace;
    const controller = new AbortController();
    const { signal } = controller;
    reverseGeocode(lat, lng, signal)
      .then((place) => {
        if (!signal.aborted) setQuickInspectPlace(place);
      })
      .catch(() => {
        if (!signal.aborted) setQuickInspectPlace({ ...quickInspectPlace, address: formatCoords(lat, lng) });
      })
      .finally(() => {
        if (!signal.aborted) setLoadingQuickInspect(false);
      });
    return () => controller.abort();
  }, [loadingQuickInspect, quickInspectPlace]);

  // Category exploration state
  const [activeCategory, setActiveCategory] = useState<CategoryItem | null>(null);
  const [categoryPlaces, setCategoryPlaces] = useState<Place[]>([]);
  const [loadingCategory, setLoadingCategory] = useState(false);

  // Distance measurement tool
  const [measurePoints, setMeasurePoints] = useState<LatLng[]>([]);

  // Community report modal
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [reportLocation, setReportLocation] = useState<LatLng>(DEFAULT_CENTER);

  // Routing inputs
  const [travelMode, setTravelMode] = useState<TravelMode>(
    initialUrl.directions?.mode ?? 'driving',
  );
  const [avoidTolls, setAvoidTolls] = useState(Boolean(initialUrl.directions?.avoidTolls));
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

  // 2D / 3D rendering fallback & camera perspective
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
    error: gpsError,
    permissionState,
    locate,
  } = useGeolocation();

  const [followMe, setFollowMe] = useState(false);
  // Navigation mode tracked via bridge ref to satisfy liveTrackingEnabled before hook mounts
  const [navModeMirror, setNavModeMirror] = useState<'off' | 'gps' | 'simulate'>('off');
  const liveTrackingEnabled = navModeMirror === 'gps' || showSpeedHud || followMe;
  const { fix: gpsLiveFix, error: liveTrackingError } = useLiveTracking(liveTrackingEnabled);
  const { heading: deviceHeading, requestCompassPermission } = useDeviceHeading(
    navModeMirror === 'gps' || showSpeedHud || (followHeading && userLocation !== null),
  );
  const { toasts, addToast } = useToast();

  const sheetDragStartY = useRef<number | null>(null);
  const lastSpeedLookupPosRef = useRef<LatLng | null>(null);
  const autoLocatedRef = useRef<boolean>(false);
  const lastFollowRef = useRef<{ lat: number; lng: number; at: number } | null>(null);
  const [panNonce, setPanNonce] = useState(0);

  const isDark = activeLayer === 'dark';

  const triggerFlyTo = useCallback((lat: number, lng: number, zoom = 16) => {
    setFitBoundsTarget(null);
    setFlyTarget({ lat, lng, zoom, ts: Date.now() });
  }, []);

  const triggerFitBounds = useCallback((bounds: [[number, number], [number, number]]) => {
    setFlyTarget(null);
    setFitBoundsTarget({ bounds, ts: Date.now() });
  }, []);

  const resolvedWaypoints = useMemo(
    () => resolveWaypoints(waypoints),
    [waypoints],
  );

  // Community reports & optional private Google cloud sync
  const handleMergeLibrary = useCallback(
    (nextFavs: Place[], nextRoutes: string[]) => {
      setFavorites(nextFavs);
      setSavedRoutes(nextRoutes);
    },
    [setFavorites, setSavedRoutes],
  );

  const community = useCommunityReports({
    enabled: showCommunityReports,
    accountOpen: sidebarView === 'saved' || reportModalOpen,
    favorites,
    savedRoutes,
    onMergeLibrary: handleMergeLibrary,
    addToast,
  });

  // Route calculation, tolls (Nhóm 1–5), corridor POI search, and offline packs
  const routing = useRouteCalculation({
    navigationMode: navModeMirror,
    sidebarView,
    resolvedWaypoints,
    travelMode,
    avoidHighways,
    avoidTolls,
    onFitBounds: triggerFitBounds,
    onSetMobileSnap: setMobileSnap,
  });

  // Debounced Overpass speed signs, traffic lights & cameras fetch
  const debouncedBounds = useDebounce(mapBounds, 500);
  const shouldLoadSpeedSigns =
    showSpeedSigns || showSpeedHud || navModeMirror !== 'off' || (sidebarView === 'directions' && routing.activeRoute !== null);

  useEffect(() => {
    if (!shouldLoadSpeedSigns || !debouncedBounds || !navigator.onLine) {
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
      .catch(() => {});

    return () => controller.abort();
  }, [shouldLoadSpeedSigns, debouncedBounds]);

  // Merge Overpass signs + curated VN cameras + custom GeoJSON cameras (bounded to viewport)
  const allSpeedSigns = useMemo(() => {
    const extras: SpeedSign[] = [];
    const inBounds = (s: SpeedSign) =>
      !debouncedBounds ||
      (s.lat >= debouncedBounds.south &&
        s.lat <= debouncedBounds.north &&
        s.lng >= debouncedBounds.west &&
        s.lng <= debouncedBounds.east);

    if (showVnCuratedCameras) {
      for (const cam of VN_CURATED_CAMERAS) {
        if (inBounds(cam)) extras.push(cam);
      }
    }
    if (customCameras.length > 0) {
      for (const cam of customCameras) {
        if (inBounds(cam)) extras.push(cam);
      }
    }
    return extras.length > 0 ? [...speedSigns, ...extras] : speedSigns;
  }, [speedSigns, customCameras, showVnCuratedCameras, debouncedBounds]);

  const handleRecordDeviation = useCallback(
    (entry: DeviationEntry) => {
      setDeviations((prev) => [entry, ...prev].slice(0, 100));
    },
    [setDeviations],
  );

  const handleClearTransientUi = useCallback(() => {
    setQuickInspectPlace(null);
    setMeasurePoints([]);
    lastSpeedLookupPosRef.current = null;
  }, []);

  // Navigation session (GPS snap-to-road, 3-strike reroute, chimes/voice, Wake Lock)
  const nav = useNavigationSession({
    activeRoute: routing.activeRoute,
    isDirectionsView: sidebarView === 'directions',
    travelMode,
    avoidHighways,
    avoidTolls,
    resolvedWaypoints,
    gpsLiveFix,
    allSpeedSigns: routing.offlinePack?.signs ?? allSpeedSigns,
    routeTolls: routing.routeTolls,
    communityReports: community.reports,
    voiceEnabled,
    alertMuted,
    deviationLogEnabled,
    onRecordDeviation: handleRecordDeviation,
    use3D,
    cameraPerspective,
    setCameraPerspective,
    requestCompassPermission,
    rerouteLegOffsetRef: routing.rerouteLegOffsetRef,
    setRoutes: routing.setRoutes,
    setSelectedRouteIndex: routing.setSelectedRouteIndex,
    onClearTransientUi: handleClearTransientUi,
    onFitRouteBounds: triggerFitBounds,
    addToast,
  });

  // Sync navigationMode into mirror state used by live tracking / route signature
  useEffect(() => {
    setNavModeMirror(nav.navigationMode);
  }, [nav.navigationMode]);

  const isNavigating = nav.isNavigating;
  const activeRoute = routing.activeRoute;
  const activeLiveFix = nav.activeLiveFix;
  // While live tracking is on, the blue dot follows the real GPS stream instead of the one-shot fix.
  const displayUserLocation: LatLng | null =
    liveTrackingEnabled && gpsLiveFix
      ? { lat: gpsLiveFix.lat, lng: gpsLiveFix.lng }
      : userLocation;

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

  // Small GPS updates must not cancel a lookup that is still useful.
  const [lookupPoint, setLookupPoint] = useState<LatLng | null>(null);
  useEffect(() => {
    const point = activeLiveFix ?? userLocation;
    if (!shouldLoadSpeedSigns || !point) {
      lastSpeedLookupPosRef.current = null;
      setLookupPoint(null);
      return;
    }
    const previous = lastSpeedLookupPosRef.current;
    if (previous && haversineDistance(previous, point) < 40) return;
    lastSpeedLookupPosRef.current = point;
    setLookupPoint(point);
  }, [activeLiveFix, userLocation, shouldLoadSpeedSigns]);

  const lookupSigns = routing.offlinePack?.signs ?? speedSigns;
  useEffect(() => {
    if (!lookupPoint) {
      setCurrentSpeedLimit(null);
      return;
    }
    const controller = new AbortController();
    lookupRoadSpeedLimit(lookupPoint, lookupSigns, travelMode, controller.signal)
      .then((limit) => {
        if (!controller.signal.aborted) setCurrentSpeedLimit(limit);
      })
      .catch(() => {
        if (!controller.signal.aborted) setCurrentSpeedLimit(null);
      });
    return () => controller.abort();
  }, [lookupPoint, lookupSigns, travelMode]);

  // Sync URL state (skip replaceState while actively navigating to avoid main-thread stalls)
  useEffect(() => {
    if (isNavigating) return;
    syncUrlState({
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
              avoidTolls: travelMode === 'driving' && avoidTolls ? true : undefined,
              waypoints: resolvedWaypoints.map((w) => ({
                lat: w.place.lat,
                lng: w.place.lng,
                name: w.place.name,
              })),
            }
          : undefined,
    });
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
    avoidTolls,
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
        setReportModalOpen(false);
        if (measurePoints.length > 0) setMeasurePoints([]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isNavigating, measurePoints.length]);

  // Free-roam follow: keep the map centered on the moving GPS dot (outside navigation).
  useEffect(() => {
    if (!followMe || isNavigating || !nav.autoFollow || !gpsLiveFix) return;
    const last = lastFollowRef.current;
    const now = Date.now();
    if (last) {
      const moved = haversineDistance(last, gpsLiveFix);
      if (now - last.at < 1200 || moved < 3) return;
    }
    lastFollowRef.current = { lat: gpsLiveFix.lat, lng: gpsLiveFix.lng, at: now };
    setFlyTarget({ lat: gpsLiveFix.lat, lng: gpsLiveFix.lng, zoom: mapZoom, ts: now });
  }, [followMe, isNavigating, nav.autoFollow, gpsLiveFix, mapZoom]);

  // After the user browses away from the vehicle, jump back after ~30s of inactivity.
  useEffect(() => {
    if (!(isNavigating || followMe) || nav.autoFollow) return;
    const timer = window.setTimeout(() => {
      lastFollowRef.current = null;
      nav.setAutoFollow(true);
    }, 30_000);
    return () => window.clearTimeout(timer);
  }, [isNavigating, followMe, nav.autoFollow, nav.setAutoFollow, panNonce]);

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

  const handleSelectPlace = useCallback(
    (place: Place) => {
      setSelectedPlace(place);
      setQuickInspectPlace(null);
      setSearchQuery(place.name);
      setWaypoints(createDefaultWaypoints());
      routing.setRoutes([]);
      routing.setActiveStep(null);
      setMapPickTarget(null);
      setSidebarView('place');
      setSidebarCollapsed(false);
      setMobileSnap('half');
      addToHistory(place);
      triggerFlyTo(place.lat, place.lng, 16);
    },
    [addToHistory, triggerFlyTo, routing],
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
                w.id === targetWaypointId && w.place === place ? { ...w, label: resolved.name, place: resolved } : w,
              ),
            );
          })
          .catch(() => {});
      }
    },
    [],
  );

  const handleAddCorridorStop = useCallback(
    (place: Place) => {
      const offset = routing.rerouteLegOffsetRef.current + (nav.currentNavStep?.legIndex ?? 0);
      const fix = isNavigating ? activeLiveFix : null;
      const origin = fix && {
        id: generateId('wp'),
        label: 'Vị trí hiện tại',
        place: { id: 'current', name: 'Vị trí hiện tại', address: formatCoords(fix.lat, fix.lng), lat: fix.lat, lng: fix.lng },
      };
      const points = origin ? [origin, ...waypoints.slice(offset + 1)] : [...waypoints];
      if (points.length >= 8) {
        addToast('warning', 'Đã đạt tối đa 8 điểm trên một lộ trình.');
        return;
      }
      // Preview the change from the current fix, keeping all unvisited stops.
      if (isNavigating) nav.exitNavigation();
      points.splice(isNavigating ? 1 : points.length - 1, 0, {
        id: generateId('wp'), label: place.name, place,
      });
      setWaypoints(points);
      routing.clearCorridor();
      setMobileSnap('half');
    },
    [routing, addToast, activeLiveFix, isNavigating, nav, waypoints],
  );

  const handleDirectionsFromCoords = useCallback(
    (lat: number, lng: number) => {
      openDirectionsWithPoint(
        'origin',
        {
          id: `pt_${lat.toFixed(6)}_${lng.toFixed(6)}`,
          name: formatCoords(lat, lng, 5),
          address: formatCoords(lat, lng),
          lat,
          lng,
        },
        { lat, lng },
      );
    },
    [openDirectionsWithPoint],
  );

  const handleDirectionsToCoords = useCallback(
    (lat: number, lng: number) => {
      openDirectionsWithPoint(
        'destination',
        {
          id: `pt_${lat.toFixed(6)}_${lng.toFixed(6)}`,
          name: formatCoords(lat, lng, 5),
          address: formatCoords(lat, lng),
          lat,
          lng,
        },
        { lat, lng },
      );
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
      routing.setRoutes([]);
      routing.setActiveStep(null);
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
        setSelectedPlace({
          id: `coord_${lat.toFixed(6)}_${lng.toFixed(6)}`,
          name: `Vị trí (${formatCoords(lat, lng, 5)})`,
          address: `Tọa độ ${formatCoords(lat, lng)}`,
          lat,
          lng,
          category: 'Tọa độ',
        });
        addToast(
          'warning',
          err instanceof GeocodingError
            ? err.message
            : 'Không tìm thấy địa chỉ chi tiết cho tọa độ này.',
        );
      } finally {
        setLoadingReversePlace(false);
      }
    },
    [mapZoom, triggerFlyTo, addToHistory, addToast, routing],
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
          prev.map((w) => (w.id === waypointId && w.place?.lat === latlng.lat && w.place.lng === latlng.lng
                ? { ...w, label: resolved.name, place: resolved }
                : w)),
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
    unlockAudio();
    try {
      const pos = await locate();
      setLocationPromptDismissed(true);
      triggerFlyTo(pos.lat, pos.lng, 16);
      lastFollowRef.current = null;
      setFollowMe(true);
      nav.setAutoFollow(true);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Không thể truy cập vị trí GPS của bạn.';
      setLocationPromptDismissed(false);
      addToast('error', msg);
    }
  }, [locate, triggerFlyTo, nav, addToast]);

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
              prev.map((w) => (w.id === targetId && w.place?.lat === latlng.lat && w.place.lng === latlng.lng
                ? { ...w, label: resolved.name, place: resolved }
                : w)),
            );
          })
          .catch(() => {});
        return;
      }

      if (measurePoints.length > 0) {
        setMeasurePoints((prev) => [...prev, latlng]);
        return;
      }

      if (nav.navigationMode === 'off') {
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
      }
    },
    [mapPickTarget, measurePoints.length, nav.navigationMode],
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

  const isCurrentRouteSaved = Boolean(
    routing.currentRouteQuery && savedRoutes.includes(routing.currentRouteQuery),
  );

  const handleToggleSavedRoute = useCallback(() => {
    const q = routing.currentRouteQuery;
    if (!q) return;
    setSavedRoutes((prev) =>
      prev.includes(q) ? prev.filter((item) => item !== q) : [q, ...prev].slice(0, 30),
    );
  }, [routing.currentRouteQuery, setSavedRoutes]);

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
        avoidTolls: travelMode === 'driving' && avoidTolls ? true : undefined,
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
  }, [resolvedWaypoints, mapCenter, mapZoom, activeLayer, travelMode, avoidHighways, avoidTolls, addToast]);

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

  const handleOpenReportModal = useCallback(
    (coords?: LatLng) => {
      setReportLocation(coords ?? activeLiveFix ?? displayUserLocation ?? mapCenter);
      setReportModalOpen(true);
    },
    [activeLiveFix, displayUserLocation, mapCenter],
  );

  const handleSelectRoute = useCallback(
    (index: number) => {
      routing.setSelectedRouteIndex(index);
      routing.setActiveStep(null);
      const chosen = routing.routes[index];
      if (chosen) triggerFitBounds(chosen.bounds);
    },
    [routing, triggerFitBounds],
  );

  const handleSelectStep = useCallback(
    (step: RouteStep) => {
      routing.setActiveStep(step);
      triggerFlyTo(step.location.lat, step.location.lng, 17);
      if (window.innerWidth < 768) {
        setMobileSnap('peek');
      }
    },
    [routing, triggerFlyTo],
  );

  const handleMapMoveEnd = useCallback((center: LatLng, zoom: number, bounds: MapBounds) => {
    setMapCenter(center);
    setMapZoom(zoom);
    setMapBounds(bounds);
  }, []);

  const handleToggleVoice = useCallback(() => {
    unlockAudio();
    setVoiceEnabled((v) => !v);
  }, [setVoiceEnabled]);
  const handleToggleAlertMute = useCallback(() => {
    unlockAudio();
    setAlertMuted((m) => !m);
  }, [setAlertMuted]);
  const handleRecenter = useCallback(() => nav.setAutoFollow(true), [nav]);
  const handleCloseSpeedHud = useCallback(() => setShowSpeedHud(false), []);
  const handleToggleSpeedHud = useCallback(() => setShowSpeedHud((v) => !v), []);
  const handleUserManualPan = useCallback(() => {
    nav.setAutoFollow(false);
    setPanNonce((n) => n + 1);
  }, [nav]);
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
          avoidTolls={avoidTolls}
          onToggleAvoidTolls={() => setAvoidTolls(value => !value)}
          tollBooths={nav.visibleTollBooths}
          vehicleTollGroup={routing.vehicleTollGroup}
          onChangeVehicleTollGroup={routing.setVehicleTollGroup}
          communityReports={community.reports}
          corridorCategory={routing.corridorCategory}
          corridorPois={routing.corridorPois}
          loadingCorridorPois={routing.loadingCorridorPois}
          onSearchCorridor={(cat) => void routing.searchCorridor(cat)}
          onAddCorridorStop={handleAddCorridorStop}
          offlineSaved={routing.isCurrentRouteOffline}
          downloadingOffline={routing.downloadingOffline}
          offlineSavedAt={routing.offlinePack?.savedAt}
          saveError={routing.saveError}
          corridorError={routing.corridorError}
          onDownloadOffline={() => void routing.downloadCurrentRouteOffline(nav.visibleSpeedSigns)}
          routes={routing.routes}
          selectedRouteIndex={routing.selectedRouteIndex}
          activeStepId={routing.activeStep?.id ?? null}
          loadingRoute={routing.loadingRoute}
          routeError={routing.routeError}
          mapCenter={mapCenter}
          mapBounds={mapBounds}
          favorites={favorites}
          history={history}
          mapPickTarget={mapPickTarget}
          locatingGps={locatingGps}
          gpsError={gpsError}
          onClose={() => {
            setSidebarView(selectedPlace ? 'place' : 'search');
            setSidebarCollapsed(false);
            setWaypoints(createDefaultWaypoints());
            routing.setRoutes([]);
            routing.setActiveStep(null);
            routing.clearCorridor();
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
          onRemoveWaypoint={(id) => setWaypoints((prev) => removeWaypointAt(prev, id))}
          onSelectRoute={handleSelectRoute}
          onSelectStep={handleSelectStep}
          onStartNavigation={() => nav.startNavigation('gps')}
          onStartSimulation={() => nav.startNavigation('simulate')}
          routeSaved={isCurrentRouteSaved}
          onToggleSavedRoute={handleToggleSavedRoute}
          onShareRoute={handleShareRoute}
          onRetryRoute={routing.retryRoute}
          isDark={isDark}
        />
      );
    }

    if (sidebarView === 'saved') {
      return (
        <SavedPlacesPanel
          cloudAccount={{
            signedIn: Boolean(community.user),
            displayName: community.user?.displayName ?? null,
            syncing: community.syncingLibrary,
            error: community.accountError,
            fallbackUrl: community.authFallbackUrl,
            onSignIn: () => void community.signIn(),
            onSignOut: () => void community.signOut(),
            onSyncNow: () => void community.syncLibraryNow(),
          }}
          travelData={{
            cameraCount: customCameras.length,
            onCameras: (cams) => {
              setCustomCameras(cams);
              if (cams.length) setShowSpeedSigns(true);
            },
            showVnCuratedCameras,
            onToggleVnCuratedCameras: setShowVnCuratedCameras,
            tomtomApiKey,
            onTomTomApiKeyChange: setTomTomApiKey,
            showTrafficOverlay,
            onToggleTrafficOverlay: setShowTrafficOverlay,
            offlinePacks: routing.offlineRoutePacks,
            onRefreshOfflinePacks: () => void routing.refreshOfflinePacks(),
            logEnabled: deviationLogEnabled,
            onLogEnabled: setDeviationLogEnabled,
            deviations,
            onClearLog: () => setDeviations([]),
          }}
          savedRoutes={savedRoutes}
          onRemoveRoute={(q) => {
            setSavedRoutes((prev) => prev.filter((item) => item !== q));
            void routing.removeOfflinePack(q);
          }}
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
    (permissionState === 'prompt' || permissionState === 'denied' || Boolean(gpsError));
  const roundedSpeedKmh = Math.round(activeLiveFix?.speedKmh ?? 0);

  const mapFallbackNode = (
    <div
      className="grid h-full place-items-center bg-slate-100 text-sm text-slate-600 dark:bg-slate-900 dark:text-slate-200"
      role="status"
    >
      Đang tải bản đồ…
    </div>
  );

  const layerSwitcherNode = (
    <LayerSwitcher
      navigating={isNavigating}
      perspective={use3D ? cameraPerspective : undefined}
      onChangePerspective={handleChangePerspective}
      activeLayer={activeLayer}
      showSatelliteLabels={showSatelliteLabels}
      showSpeedSigns={showSpeedSigns}
      showCommunityReports={showCommunityReports}
      onToggleCommunityReports={() => setShowCommunityReports((v) => !v)}
      hasTomTomKey={tomtomApiKey.trim().length > 0}
      showTrafficOverlay={showTrafficOverlay}
      onToggleTrafficOverlay={() => setShowTrafficOverlay((v) => !v)}
      onRestore3D={useBasicMap && webglSupported ? () => setUseBasicMap(false) : undefined}
      onChangeLayer={setActiveLayer}
      onToggleSatelliteLabels={() => setShowSatelliteLabels((v) => !v)}
      onToggleSpeedSigns={() => setShowSpeedSigns((v) => !v)}
    />
  );

  const sharedMapProps = {
    initialCenter: mapCenter,
    initialZoom: mapZoom,
    activeLayer,
    showSatelliteLabels,
    showSpeedSigns,
    showSpeedHud,
    selectedPlace,
    quickInspectPlace,
    categoryPlaces,
    categoryColor: activeCategory?.color ?? '#2563eb',
    waypoints,
    routes: routing.routes,
    selectedRouteIndex: routing.selectedRouteIndex,
    activeStep: routing.activeStep,
    userLocation: displayUserLocation,
    userAccuracy,
    liveFix: activeLiveFix,
    navigationMode: nav.navigationMode,
    navProgress: nav.navProgress,
    autoFollow: nav.autoFollow,
    speedSigns: nav.visibleSpeedSigns,
    tollBooths: nav.visibleTollBooths,
    communityReports: community.reports,
    showCommunityReports,
    corridorPois: routing.corridorPois,
    tomtomApiKey,
    showTrafficOverlay,
    currentUserUid: community.user?.uid ?? null,
    measurePoints,
    locatingGps,
    flyTarget,
    fitBoundsTarget,
    sidebarOpen: hasOpenPanel && !isSidebarCollapsed,
    mapPickTarget,
    onMapMoveEnd: handleMapMoveEnd,
    onContextMenu: setContextMenu,
    onMapClick: handleMapClick,
    onSelectRoute: handleSelectRoute,
    onSelectCategoryPlace: handleSelectPlace,
    onDragWaypoint: handleDragWaypoint,
    onLocateMe: handleLocateMe,
    onToggleSpeedHud: handleToggleSpeedHud,
    onUserManualPan: handleUserManualPan,
    onCancelMapPick: handleCancelMapPick,
    onConfirmReport: (r: typeof community.reports[number]) => void community.confirmReport(r),
    onResolveReport: (r: typeof community.reports[number]) => void community.resolveReport(r),
    onDeleteReport: (id: string) => void community.removeReport(id),
    onAddCorridorStop: handleAddCorridorStop,
    onOpenReportModal: () => handleOpenReportModal(),
  };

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
          <Suspense fallback={mapFallbackNode}>
            <MapView3D
              {...sharedMapProps}
              perspective={cameraPerspective}
              travelMode={travelMode}
              deviceHeading={deviceHeading}
              followHeading={followHeading}
              onUseBasicMap={handleUseBasicMap}
              onToggleFollowHeading={handleToggleFollowHeading}
              onRecenter={handleRecenter}
            />
          </Suspense>
        </MapErrorBoundary>
      ) : (
        <Suspense fallback={mapFallbackNode}>
          <MapView {...sharedMapProps} />
        </Suspense>
      )}

      {!isNavigating && (
        <div
          className={`map-credits fixed bottom-1.5 left-2 z-[900] max-w-[75vw] truncate rounded-md px-1.5 py-0.5 text-[10px] leading-tight pointer-events-auto ${
            isDark ? 'bg-slate-950/75 text-slate-300' : 'bg-white/80 text-slate-600'
          }`}
        >
          {activeLayer !== 'standard' && 'Esri · '}
          {use3D && (
            <>
              <a href="https://openfreemap.org/" target="_blank" rel="noreferrer">
                OpenFreeMap
              </a>
              {' · '}
            </>
          )}
          <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
            © OpenStreetMap
          </a>
        </div>
      )}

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

      {showLocationPrompt && (
        <LocationPermissionPrompt
          permissionState={permissionState}
          error={gpsError}
          loading={locatingGps}
          onRequestLocation={handleLocateMe}
          onDismiss={() => setLocationPromptDismissed(true)}
          isDark={isDark}
        />
      )}

      {isNavigating && (
        <LiveNavigationHud
          steps={activeRoute?.steps ?? []}
          stops={routing.corridorPois}
          searchingStops={routing.loadingCorridorPois}
          onAddStop={handleAddCorridorStop}
          onClearStops={routing.clearCorridor}
          notice={(nav.navigationMode === 'gps' ? liveTrackingError : null) ?? toasts.at(-1)?.message ?? routing.corridorError ?? undefined}
          currentStep={nav.currentNavStep}
          nextStep={nav.nextNavStep}
          progress={nav.navProgress}
          rerouting={nav.rerouting}
          autoFollow={nav.autoFollow}
          voiceEnabled={voiceEnabled}
          isSimulated={nav.navigationMode === 'simulate'}
          simSpeedMultiplier={nav.simSpeedMultiplier}
          layerSwitcher={layerSwitcherNode}
          onOpenReport={() => handleOpenReportModal()}
          onQuickCorridorSearch={(cat) => void routing.searchCorridor(cat, nav.navProgress)}
          onToggleVoice={handleToggleVoice}
          onRecenter={handleRecenter}
          onCycleSimSpeed={nav.cycleSimSpeed}
          onExit={nav.exitNavigation}
        />
      )}

      {showSpeedWidget && (
        <SpeedHud
          speedKmh={roundedSpeedKmh}
          speedLimit={currentSpeedLimit}
          alertMuted={alertMuted}
          voiceEnabled={voiceEnabled}
          onToggleAlertMute={handleToggleAlertMute}
          onClose={handleCloseSpeedHud}
          isNavigating={isNavigating}
          isSimulated={nav.navigationMode === 'simulate'}
          sidebarOffsetDesktop={hasOpenPanel && !isSidebarCollapsed}
          isDark={isDark}
        />
      )}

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

      {!isNavigating && measurePoints.length > 0 && (
        <MeasureCard
          points={measurePoints}
          onUndo={() => setMeasurePoints((prev) => prev.slice(0, -1))}
          onClear={() => setMeasurePoints([])}
          isDark={isDark}
        />
      )}

      <MapContextMenu
        menu={contextMenu}
        onClose={() => setContextMenu(null)}
        onDirectionsFrom={handleDirectionsFromCoords}
        onDirectionsTo={handleDirectionsToCoords}
        onLookupAddress={handleLookupAddress}
        onStartMeasure={handleStartMeasure}
        onCopyCoords={handleCopyCoords}
        onReportHere={(lat, lng) => handleOpenReportModal({ lat, lng })}
        isDark={isDark}
      />

      <CommunityReportModal
        open={reportModalOpen}
        location={reportLocation}
        signedIn={Boolean(community.user)}
        authFallbackUrl={community.authFallbackUrl}
        submitting={community.submittingReport}
        onSubmit={community.submitReport}
        onClose={() => setReportModalOpen(false)}
        isDark={isDark}
      />

    </main>
  );
}
