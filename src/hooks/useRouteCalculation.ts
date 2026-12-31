import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  CorridorPoi,
  CorridorPoiCategory,
  LatLng,
  NavigationProgress,
  OfflineRoutePack,
  Place,
  RouteOption,
  RouteStep,
  RouteTollBooth,
  SpeedSign,
  TravelMode,
  VehicleTollGroup,
  Waypoint,
} from '../types/map';
import { calculateRoutes, RoutingError } from '../services/routingService';
import { analyzeRouteTolls, fetchRouteTolls } from '../services/tollService';
import { searchPlacesAlongRoute } from '../services/geocodingService';
import {
  deleteOfflineRoutePack,
  getOfflineRoutePack,
  listOfflineRoutePacks,
  saveOfflineRoutePack,
} from '../utils/offlineStore';
import { countCachedCorridorTiles } from '../utils/offlineTiles';
import { buildUrlQuery } from '../utils/urlSync';
import { useLocalStorage } from './useLocalStorage';

interface UseRouteCalculationParams {
  navigationMode: 'off' | 'gps' | 'simulate';
  sidebarView: string;
  resolvedWaypoints: Array<Waypoint & { place: Place }>;
  travelMode: TravelMode;
  avoidHighways: boolean;
  avoidTolls: boolean;
  onFitBounds: (bounds: [[number, number], [number, number]]) => void;
  onSetMobileSnap: (snap: 'peek' | 'half' | 'full') => void;
}

export function useRouteCalculation({
  navigationMode,
  sidebarView,
  resolvedWaypoints,
  travelMode,
  avoidHighways,
  avoidTolls,
  onFitBounds,
  onSetMobileSnap,
}: UseRouteCalculationParams) {
  const [routes, setRoutes] = useState<RouteOption[]>([]);
  const [selectedRouteIndex, setSelectedRouteIndex] = useState(0);
  const [activeStep, setActiveStep] = useState<RouteStep | null>(null);
  const [loadingRoute, setLoadingRoute] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);
  const forceRouteRefreshRef = useRef(false);
  const [routeRetryToken, setRouteRetryToken] = useState(0);
  const [routeTolls, setRouteTolls] = useState<RouteTollBooth[]>([]);
  const [vehicleTollGroup, setVehicleTollGroup] = useLocalStorage<VehicleTollGroup>(
    'vietmaps_toll_group_v1',
    1,
  );

  const [corridorCategory, setCorridorCategory] = useState<CorridorPoiCategory | null>(null);
  const [corridorPois, setCorridorPois] = useState<CorridorPoi[]>([]);
  const [loadingCorridorPois, setLoadingCorridorPois] = useState(false);
  const corridorAbortRef = useRef<AbortController | null>(null);

  const [offlineRoutePacks, setOfflineRoutePacks] = useState<OfflineRoutePack[]>([]);
  const [downloadingOffline, setDownloadingOffline] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [fallbackPack, setFallbackPack] = useState<OfflineRoutePack | null>(null);
  const [corridorError, setCorridorError] = useState<string | null>(null);
  const offlineAbortRef = useRef<AbortController | null>(null);

  const rerouteLegOffsetRef = useRef<number>(0);

  const activeRoute = resolvedWaypoints.length >= 2 ? routes[selectedRouteIndex] ?? null : null;
  const offlinePack = fallbackPack && activeRoute === fallbackPack.route ? fallbackPack : null;

  const currentRouteQuery = useMemo(() => {
    if (resolvedWaypoints.length < 2) return '';
    return buildUrlQuery({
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
  }, [resolvedWaypoints, travelMode, avoidHighways, avoidTolls]);

  const refreshOfflinePacks = useCallback(async () => {
    const items = await listOfflineRoutePacks();
    setOfflineRoutePacks(items);
  }, []);

  useEffect(() => {
    void refreshOfflinePacks();
    return () => {
      corridorAbortRef.current?.abort();
      offlineAbortRef.current?.abort();
    };
  }, [refreshOfflinePacks]);

  const routeSignature = useMemo(() => {
    if (navigationMode !== 'off') return '';
    if (sidebarView !== 'directions' || resolvedWaypoints.length < 2) return '';
    const coords = resolvedWaypoints
      .map((w) => `${w.place.lat.toFixed(6)},${w.place.lng.toFixed(6)}`)
      .join(';');
    const hwKey = travelMode === 'driving' && avoidHighways ? 'nohw' : 'hw';
    return `${travelMode}|${hwKey}|${coords}|${routeRetryToken}`;
  }, [navigationMode, sidebarView, resolvedWaypoints, travelMode, avoidHighways, avoidTolls, routeRetryToken]);

  useEffect(() => {
    if (navigationMode !== 'off') return;
    setFallbackPack(null);
    if (!routeSignature) {
      setRoutes([]);
      setSelectedRouteIndex(0);
      setActiveStep(null);
      setRouteError(null);
      setLoadingRoute(false);
      setCorridorCategory(null);
      setCorridorPois([]);
      return;
    }

    const controller = new AbortController();
    const refresh = forceRouteRefreshRef.current;
    forceRouteRefreshRef.current = false;
    setLoadingRoute(true);
    setRoutes([]);
    setRouteError(null);
    setActiveStep(null);
    setCorridorCategory(null);
    setCorridorPois([]);

    const points: LatLng[] = resolvedWaypoints.map((w) => ({
      lat: w.place.lat,
      lng: w.place.lng,
    }));

    const load = async () => {
      const { signal } = controller;
      let calculated: RouteOption[];
      try {
        if (!navigator.onLine) throw new Error('offline');
        calculated = await calculateRoutes(points, travelMode, signal, {
          avoidHighways: travelMode === 'driving' && avoidHighways,
          avoidTolls: travelMode === 'driving' && avoidTolls,
          refresh,
        });
      } catch (err) {
        if (signal.aborted) return;
        const saved = await getOfflineRoutePack(currentRouteQuery);
        if (signal.aborted) return;
        if (!saved) {
          setLoadingRoute(false);
          setRouteError(!navigator.onLine
            ? 'Chưa lưu tuyến này. Hãy mở tuyến ngoại tuyến đã lưu hoặc kết nối mạng và thử lại.'
            : err instanceof RoutingError ? err.message : 'Chưa thể tìm đường. Vui lòng thử lại.');
          return;
        }
        setFallbackPack(saved);
        calculated = [saved.route];
      }
      if (signal.aborted) return;
      rerouteLegOffsetRef.current = 0;
      setRoutes(calculated);
      setSelectedRouteIndex(0);
      setLoadingRoute(false);
      onSetMobileSnap('half');
      if (calculated[0]) onFitBounds(calculated[0].bounds);
    };
    void load();

    return () => controller.abort();
  }, [
    navigationMode,
    routeSignature,
    resolvedWaypoints,
    travelMode,
    avoidHighways,
    avoidTolls,
    currentRouteQuery,
    onFitBounds,
    onSetMobileSnap,
  ]);

  // Expressway toll booth analysis (seed immediately, then enrich with Overpass OSM toll booths)
  useEffect(() => {
    if (travelMode !== 'driving' || !activeRoute) {
      setRouteTolls([]);
      return;
    }
    if (offlinePack && (offlinePack.vehicleTollGroup ?? 1) === vehicleTollGroup) {
      setRouteTolls(offlinePack.tolls);
      return;
    }
    const controller = new AbortController();
    setRouteTolls(analyzeRouteTolls(activeRoute, [], vehicleTollGroup));

    if (!navigator.onLine) return;
    fetchRouteTolls(activeRoute, controller.signal, vehicleTollGroup)
      .then((merged) => {
        if (!controller.signal.aborted) {
          setRouteTolls(merged);
        }
      })
      .catch(() => {
        // Keep seeded curated toll plazas on transient Overpass errors
      });

    return () => controller.abort();
  }, [travelMode, activeRoute, vehicleTollGroup, offlinePack]);

  const searchCorridor = useCallback(
    async (categoryId: CorridorPoiCategory | null, progress?: NavigationProgress | null) => {
      corridorAbortRef.current?.abort();
      setCorridorError(null);
      setCorridorPois([]);
      if (!categoryId || !activeRoute || !navigator.onLine) {
        if (categoryId && !navigator.onLine) setCorridorError('Cần mạng để tìm điểm dừng dọc tuyến.');
        setCorridorCategory(null);
        setCorridorPois([]);
        setLoadingCorridorPois(false);
        return;
      }
      const controller = new AbortController();
      corridorAbortRef.current = controller;
      setCorridorCategory(categoryId);
      setLoadingCorridorPois(true);
      try {
        const ahead: RouteOption = progress ? {
          ...activeRoute,
          coordinates: [
            [progress.snappedPoint.lat, progress.snappedPoint.lng],
            ...activeRoute.coordinates.slice(progress.nearestCoordIndex + 1),
          ],
          distance: progress.remainingDistance,
        } : activeRoute;
        const items = await searchPlacesAlongRoute(categoryId, ahead, controller.signal);
        if (controller.signal.aborted) return;
        setCorridorPois(items);
        if (items.length === 0) {
          setCorridorError('Chưa tìm thấy điểm phù hợp dọc tuyến này.');
        }
      } catch {
        if (!controller.signal.aborted) {
          setCorridorError('Chưa thể tìm điểm dừng. Hãy kiểm tra kết nối mạng.');
        }
      } finally {
        if (corridorAbortRef.current === controller) {
          corridorAbortRef.current = null;
          setLoadingCorridorPois(false);
        }
      }
    },
    [activeRoute],
  );

  const clearCorridor = useCallback(() => {
    corridorAbortRef.current?.abort();
    setCorridorError(null);
    setCorridorCategory(null);
    setCorridorPois([]);
    setLoadingCorridorPois(false);
  }, []);

  useEffect(() => {
    clearCorridor();
    setSaveError(null);
    return () => {
      corridorAbortRef.current?.abort();
      offlineAbortRef.current?.abort();
    };
  }, [activeRoute, clearCorridor]);

  const isCurrentRouteOffline = useMemo(
    () => Boolean(activeRoute && offlineRoutePacks.some(pack =>
      pack.query === currentRouteQuery && pack.route.id === activeRoute.id &&
      pack.route.summary === activeRoute.summary && pack.route.distance === activeRoute.distance,
    )),
    [currentRouteQuery, activeRoute, offlineRoutePacks],
  );

  const downloadCurrentRouteOffline = useCallback(
    async (signs: SpeedSign[]) => {
      if (!activeRoute || !currentRouteQuery || resolvedWaypoints.length < 2) return;
      offlineAbortRef.current?.abort();
      const controller = new AbortController();
      offlineAbortRef.current = controller;
      setDownloadingOffline(true);
      setSaveError(null);

      const label = `${resolvedWaypoints[0].place.name} → ${resolvedWaypoints[resolvedWaypoints.length - 1].place.name}`;
      try {
        const tileCount = await countCachedCorridorTiles(activeRoute.coordinates);
        if (controller.signal.aborted) return;
        await saveOfflineRoutePack({
          query: currentRouteQuery,
          label,
          savedAt: Date.now(),
          mode: travelMode,
          avoidHighways: travelMode === 'driving' && avoidHighways,
          avoidTolls: travelMode === 'driving' && avoidTolls,
          route: activeRoute,
          vehicleTollGroup,
          tolls: routeTolls,
          signs: signs.slice(0, 120),
          tileCount,
        });
        await refreshOfflinePacks();
      } catch {
        if (!controller.signal.aborted) {
          setSaveError('Không lưu được tuyến. Kiểm tra dung lượng và quyền lưu dữ liệu của trình duyệt.');
        }
      } finally {
        if (offlineAbortRef.current === controller) {
          offlineAbortRef.current = null;
          setDownloadingOffline(false);
        }
      }
    },
    [
      activeRoute,
      currentRouteQuery,
      resolvedWaypoints,
      travelMode,
      avoidHighways,
      avoidTolls,
      routeTolls,
      vehicleTollGroup,
      refreshOfflinePacks,
    ],
  );

  const removeOfflinePack = useCallback(
    async (query: string) => {
      await deleteOfflineRoutePack(query);
      await refreshOfflinePacks();
    },
    [refreshOfflinePacks],
  );

  const retryRoute = useCallback(() => {
    forceRouteRefreshRef.current = true;
    setRouteRetryToken((n) => n + 1);
  }, []);

  return {
    routes,
    setRoutes,
    selectedRouteIndex,
    setSelectedRouteIndex,
    activeRoute,
    activeStep,
    setActiveStep,
    loadingRoute,
    routeError,
    routeTolls,
    vehicleTollGroup,
    setVehicleTollGroup,
    currentRouteQuery,
    rerouteLegOffsetRef,
    corridorCategory,
    corridorPois,
    loadingCorridorPois,
    searchCorridor,
    clearCorridor,
    offlineRoutePacks,
    isCurrentRouteOffline,
    downloadingOffline,
    offlinePack,
    saveError,
    corridorError,
    downloadCurrentRouteOffline,
    removeOfflinePack,
    refreshOfflinePacks,
    retryRoute,
  };
}
