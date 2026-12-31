import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  CorridorPoi,
  CorridorPoiCategory,
  LatLng,
  OfflineRoutePack,
  Place,
  RouteOption,
  RouteStep,
  RouteTollBooth,
  SpeedSign,
  ToastType,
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
import { downloadCorridorTiles } from '../utils/offlineTiles';
import { buildUrlQuery } from '../utils/urlSync';
import { useLocalStorage } from './useLocalStorage';

interface UseRouteCalculationParams {
  navigationMode: 'off' | 'gps' | 'simulate';
  sidebarView: string;
  resolvedWaypoints: Array<Waypoint & { place: Place }>;
  travelMode: TravelMode;
  avoidHighways: boolean;
  onFitBounds: (bounds: [[number, number], [number, number]]) => void;
  onSetMobileSnap: (snap: 'peek' | 'half' | 'full') => void;
  addToast: (type: ToastType, message: string) => void;
}

export function useRouteCalculation({
  navigationMode,
  sidebarView,
  resolvedWaypoints,
  travelMode,
  avoidHighways,
  onFitBounds,
  onSetMobileSnap,
  addToast,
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
  const [offlineProgress, setOfflineProgress] = useState<{ done: number; total: number } | null>(
    null,
  );
  const offlineAbortRef = useRef<AbortController | null>(null);

  const rerouteLegOffsetRef = useRef<number>(0);

  const activeRoute = routes[selectedRouteIndex] ?? null;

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
  }, [navigationMode, sidebarView, resolvedWaypoints, travelMode, avoidHighways, routeRetryToken]);

  useEffect(() => {
    if (navigationMode !== 'off') return;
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
        onSetMobileSnap('half');
        if (calculated[0]) {
          onFitBounds(calculated[0].bounds);
        }
      })
      .catch(async (err: unknown) => {
        if (controller.signal.aborted) return;
        // Transparent offline fallback if user previously downloaded this exact route
        if (currentRouteQuery) {
          const offlinePack = await getOfflineRoutePack(currentRouteQuery);
          if (!controller.signal.aborted && offlinePack) {
            rerouteLegOffsetRef.current = 0;
            setRoutes([offlinePack.route]);
            setRouteTolls(offlinePack.tolls);
            setSelectedRouteIndex(0);
            setLoadingRoute(false);
            setRouteError(null);
            onSetMobileSnap('half');
            onFitBounds(offlinePack.route.bounds);
            addToast('info', 'Đang dùng tuyến offline đã lưu trên máy.');
            return;
          }
        }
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
    currentRouteQuery,
    onFitBounds,
    onSetMobileSnap,
    addToast,
  ]);

  // Expressway toll booth analysis (seed immediately, then enrich with Overpass OSM toll booths)
  useEffect(() => {
    if (travelMode !== 'driving' || !activeRoute) {
      setRouteTolls([]);
      return;
    }
    const controller = new AbortController();
    setRouteTolls(analyzeRouteTolls(activeRoute, [], vehicleTollGroup));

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
  }, [travelMode, activeRoute, vehicleTollGroup]);

  const searchCorridor = useCallback(
    async (categoryId: CorridorPoiCategory | null) => {
      corridorAbortRef.current?.abort();
      if (!categoryId || !activeRoute) {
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
        const items = await searchPlacesAlongRoute(categoryId, activeRoute, controller.signal);
        if (controller.signal.aborted) return;
        setCorridorPois(items);
        if (items.length === 0) {
          addToast('info', 'Chưa tìm thấy điểm phù hợp nằm sát tuyến đường này.');
        }
      } catch {
        if (!controller.signal.aborted) {
          addToast('warning', 'Không thể tìm điểm dừng dọc tuyến lúc này.');
        }
      } finally {
        if (corridorAbortRef.current === controller) {
          corridorAbortRef.current = null;
          setLoadingCorridorPois(false);
        }
      }
    },
    [activeRoute, addToast],
  );

  const clearCorridor = useCallback(() => {
    corridorAbortRef.current?.abort();
    setCorridorCategory(null);
    setCorridorPois([]);
    setLoadingCorridorPois(false);
  }, []);

  const isCurrentRouteOffline = useMemo(
    () => Boolean(currentRouteQuery && offlineRoutePacks.some((p) => p.query === currentRouteQuery)),
    [currentRouteQuery, offlineRoutePacks],
  );

  const downloadCurrentRouteOffline = useCallback(
    async (signs: SpeedSign[]) => {
      if (!activeRoute || !currentRouteQuery || resolvedWaypoints.length < 2) return;
      offlineAbortRef.current?.abort();
      const controller = new AbortController();
      offlineAbortRef.current = controller;
      setDownloadingOffline(true);
      setOfflineProgress({ done: 0, total: 1 });

      const label = `${resolvedWaypoints[0].place.name} → ${resolvedWaypoints[resolvedWaypoints.length - 1].place.name}`;
      try {
        const tileCount = await downloadCorridorTiles(
          activeRoute.coordinates,
          (done, total) => setOfflineProgress({ done, total }),
          controller.signal,
        );
        if (controller.signal.aborted) return;
        await saveOfflineRoutePack({
          query: currentRouteQuery,
          label,
          savedAt: Date.now(),
          mode: travelMode,
          avoidHighways: travelMode === 'driving' && avoidHighways,
          route: activeRoute,
          tolls: routeTolls,
          signs: signs.slice(0, 120),
          tileCount,
        });
        await refreshOfflinePacks();
        addToast(
          'success',
          `Đã lưu tuyến offline (${tileCount} ô bản đồ sẵn sàng khi mất sóng).`,
        );
      } catch {
        if (!controller.signal.aborted) {
          addToast('warning', 'Chưa thể lưu gói offline trên trình duyệt này.');
        }
      } finally {
        if (offlineAbortRef.current === controller) {
          offlineAbortRef.current = null;
          setDownloadingOffline(false);
          setOfflineProgress(null);
        }
      }
    },
    [
      activeRoute,
      currentRouteQuery,
      resolvedWaypoints,
      travelMode,
      avoidHighways,
      routeTolls,
      refreshOfflinePacks,
      addToast,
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
    offlineProgress,
    downloadCurrentRouteOffline,
    removeOfflinePack,
    refreshOfflinePacks,
    retryRoute,
  };
}
