import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  CameraPerspective,
  CommunityReport,
  DeviationEntry,
  LiveGpsFix,
  NavigationMode,
  Place,
  RouteOption,
  RouteTollBooth,
  SpeedSign,
  ToastType,
  TravelMode,
  Waypoint,
} from '../types/map';
import { calculateRoutes } from '../services/routingService';
import { formatVnd } from '../services/tollService';
import { COMMUNITY_REPORT_LABELS } from '../services/communityService';
import { formatDistance, haversineDistance } from '../utils/formatters';
import {
  filterSignsAlongRoute,
  interpolateAlongRoute,
  snapFixToRoute,
  trackPositionOnRoute,
  updateOffRouteStreak,
} from '../utils/navigationTracker';
import {
  hasVietnameseVoice,
  playNavChime,
  speakVietnamese,
  unlockAudio,
} from '../utils/soundAlerts';

interface UseNavigationSessionParams {
  activeRoute: RouteOption | null;
  isDirectionsView: boolean;
  travelMode: TravelMode;
  avoidHighways: boolean;
  resolvedWaypoints: Array<Waypoint & { place: Place }>;
  gpsLiveFix: LiveGpsFix | null;
  allSpeedSigns: SpeedSign[];
  routeTolls: RouteTollBooth[];
  communityReports: CommunityReport[];
  voiceEnabled: boolean;
  alertMuted: boolean;
  deviationLogEnabled: boolean;
  onRecordDeviation: (entry: DeviationEntry) => void;
  use3D: boolean;
  cameraPerspective: CameraPerspective;
  setCameraPerspective: (next: CameraPerspective) => void;
  requestCompassPermission: () => void;
  rerouteLegOffsetRef: React.MutableRefObject<number>;
  setRoutes: (routes: RouteOption[]) => void;
  setSelectedRouteIndex: (index: number) => void;
  onClearTransientUi: () => void;
  onFitRouteBounds: (bounds: [[number, number], [number, number]]) => void;
  addToast: (type: ToastType, message: string) => void;
}

export function useNavigationSession({
  activeRoute,
  isDirectionsView,
  travelMode,
  avoidHighways,
  resolvedWaypoints,
  gpsLiveFix,
  allSpeedSigns,
  routeTolls,
  communityReports,
  voiceEnabled,
  alertMuted,
  deviationLogEnabled,
  onRecordDeviation,
  use3D,
  cameraPerspective,
  setCameraPerspective,
  requestCompassPermission,
  rerouteLegOffsetRef,
  setRoutes,
  setSelectedRouteIndex,
  onClearTransientUi,
  onFitRouteBounds,
  addToast,
}: UseNavigationSessionParams) {
  const [navigationMode, setNavigationMode] = useState<NavigationMode>('off');
  const [autoFollow, setAutoFollow] = useState(true);
  const [rerouting, setRerouting] = useState(false);
  const [simSpeedMultiplier, setSimSpeedMultiplier] = useState(1);
  const [simulatedFix, setSimulatedFix] = useState<LiveGpsFix | null>(null);

  const rerouteAbortRef = useRef<AbortController | null>(null);
  const loggedCurrentOffRouteRef = useRef(false);
  const offRouteStreakRef = useRef(0);
  const simDistanceRef = useRef(0);
  const lastRerouteAtRef = useRef(0);
  const spokenKeysRef = useRef<Set<string>>(new Set());
  const alertedCamerasRef = useRef<Set<string>>(new Set());
  const alertedTollsRef = useRef<Set<string>>(new Set());
  const alertedHazardsRef = useRef<Set<string>>(new Set());
  const navCoordHintRef = useRef(0);
  const lastVisibleSignsRef = useRef<{ sig: string; items: SpeedSign[] }>({ sig: '', items: [] });
  const lastVisibleTollsRef = useRef<{ sig: string; items: RouteTollBooth[] }>({
    sig: '',
    items: [],
  });
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);
  const arrivedAnnouncedRef = useRef(false);

  const isNavigating = navigationMode !== 'off';
  const isInRouteMode = (isDirectionsView || isNavigating) && activeRoute !== null;
  const rawActiveLiveFix: LiveGpsFix | null =
    navigationMode === 'simulate' ? simulatedFix : gpsLiveFix;

  // Reset O(1) hint when route changes
  useEffect(() => {
    navCoordHintRef.current = 0;
  }, [activeRoute]);

  // Abort any pending reroute on unmount
  useEffect(() => {
    return () => {
      rerouteAbortRef.current?.abort();
    };
  }, []);

  // Route simulation loop
  useEffect(() => {
    if (navigationMode !== 'simulate' || !activeRoute) {
      setSimulatedFix(null);
      simDistanceRef.current = 0;
      return;
    }

    const baseMetersPerSec =
      travelMode === 'walking' ? 2.2 : travelMode === 'cycling' ? 5.5 : 11.5;
    const tickMs = 250;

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

  const navProgress = useMemo(() => {
    if (navigationMode === 'off' || !activeRoute || !rawActiveLiveFix) return null;
    const res = trackPositionOnRoute(rawActiveLiveFix, activeRoute, navCoordHintRef.current);
    navCoordHintRef.current = res.nearestCoordIndex;
    return res;
  }, [navigationMode, activeRoute, rawActiveLiveFix]);

  // Snap displayed vehicle arrow onto route centerline when within 35 m
  const activeLiveFix: LiveGpsFix | null = useMemo(() => {
    if (!rawActiveLiveFix) return null;
    if (navigationMode !== 'gps' || !navProgress) return rawActiveLiveFix;
    return snapFixToRoute(rawActiveLiveFix, navProgress, 35);
  }, [rawActiveLiveFix, navigationMode, navProgress]);

  const currentNavStep =
    activeRoute && navProgress ? activeRoute.steps[navProgress.currentStepIndex] ?? null : null;
  const nextNavStep =
    activeRoute && navProgress
      ? activeRoute.steps[navProgress.currentStepIndex + 1] ?? null
      : null;

  // Corridor-filtered speed signs & cameras (stable reference avoids marker churn)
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

  // Toll booths ahead during live nav, all route tolls while browsing (stable ref)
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

  // Voice & chime alert when approaching an enforcement camera within 250 m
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
            'camera',
          );
        } else if (!alertMuted) {
          playNavChime('camera');
        }
      }
    }
  }, [isNavigating, activeLiveFix, visibleSpeedSigns, voiceEnabled, alertMuted, addToast]);

  // Voice & chime alert for active community road hazards within 350 m
  useEffect(() => {
    if (!isNavigating || !activeLiveFix || communityReports.length === 0) return;

    for (const report of communityReports) {
      if (report.status !== 'active' || alertedHazardsRef.current.has(report.id)) continue;
      const dist = haversineDistance(activeLiveFix, report);
      if (dist <= 350) {
        alertedHazardsRef.current.add(report.id);
        const label = COMMUNITY_REPORT_LABELS[report.kind] ?? 'sự cố giao thông';
        const noteText = report.note ? ` — ${report.note}` : '';
        addToast('warning', `Cộng đồng báo: ${label} cách ${formatDistance(dist)}${noteText}`);
        const chimeKind = report.kind === 'camera' ? 'camera' : 'hazard';
        if (voiceEnabled && !alertMuted) {
          speakVietnamese(
            `Chú ý, phía trước ${Math.round(dist)} mét có ${label}${report.kind === 'camera' && report.speedLimit ? `, giới hạn ${report.speedLimit} ki lô mét trên giờ` : ''}.`,
            chimeKind,
          );
        } else if (!alertMuted) {
          playNavChime(chimeKind);
        }
      }
    }
  }, [isNavigating, activeLiveFix, communityReports, voiceEnabled, alertMuted, addToast]);

  // Voice & chime alert when approaching a toll booth within 600 m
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
            'toll',
          );
        } else if (!alertMuted) {
          playNavChime('toll');
        }
      }
    }
  }, [isNavigating, travelMode, activeLiveFix, visibleTollBooths, voiceEnabled, alertMuted, addToast]);

  // Turn-by-turn voice announcements with automatic chime fallback
  useEffect(() => {
    if (!isNavigating || !voiceEnabled || !navProgress || !currentNavStep) return;

    if (navProgress.isArrived && !arrivedAnnouncedRef.current) {
      arrivedAnnouncedRef.current = true;
      speakVietnamese('Bạn đã đến nơi. Chúc bạn thượng lộ bình an.', 'arrive');
      return;
    }

    const dist = navProgress.distanceToNextStep;
    const farKey = `${currentNavStep.id}_far`;
    const nearKey = `${currentNavStep.id}_near`;

    if (dist <= 260 && dist > 85 && !spokenKeysRef.current.has(farKey)) {
      spokenKeysRef.current.add(farKey);
      speakVietnamese(`Sau ${formatDistance(dist)}, ${currentNavStep.instruction}`, 'turn');
    } else if (dist <= 75 && dist >= 8 && !spokenKeysRef.current.has(nearKey)) {
      spokenKeysRef.current.add(nearKey);
      speakVietnamese(currentNavStep.instruction, 'turn');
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
      !rawActiveLiveFix ||
      (rawActiveLiveFix.accuracy ?? 0) > 50 ||
      loggedCurrentOffRouteRef.current
    ) {
      return;
    }
    loggedCurrentOffRouteRef.current = true;
    onRecordDeviation({
      time: rawActiveLiveFix.timestamp,
      mode: travelMode,
      provider: activeRoute?.provider,
      distanceMeters: Math.round(navProgress.distanceFromRoute),
      accuracyMeters: rawActiveLiveFix.accuracy,
    });
  }, [
    navigationMode,
    navProgress?.isOffRoute,
    navProgress?.distanceFromRoute,
    deviationLogEnabled,
    rawActiveLiveFix,
    travelMode,
    activeRoute?.provider,
    onRecordDeviation,
  ]);

  // Debounced off-route re-routing (3 consecutive ticks or >120 m accurate jump)
  useEffect(() => {
    if (navigationMode !== 'gps' || !rawActiveLiveFix) {
      offRouteStreakRef.current = 0;
      return;
    }
    const { streak, shouldReroute } = updateOffRouteStreak(
      offRouteStreakRef.current,
      navProgress,
      rawActiveLiveFix.accuracy,
    );
    offRouteStreakRef.current = streak;

    if (!shouldReroute || rerouting || resolvedWaypoints.length < 2) {
      return;
    }
    const now = Date.now();
    if (now - lastRerouteAtRef.current < 10000) return;

    const nextLegOffset = rerouteLegOffsetRef.current + (currentNavStep?.legIndex ?? 0);
    const remaining = resolvedWaypoints.slice(nextLegOffset + 1);
    if (remaining.length === 0) return;

    lastRerouteAtRef.current = now;
    offRouteStreakRef.current = 0;
    rerouteAbortRef.current?.abort();
    const controller = new AbortController();
    rerouteAbortRef.current = controller;
    setRerouting(true);
    addToast('info', 'Bạn đã đi lệch lộ trình — đang tính lại đường mới...');
    if (voiceEnabled && !alertMuted) speakVietnamese('Đang tính lại lộ trình.', 'reroute');

    calculateRoutes(
      [
        { lat: rawActiveLiveFix.lat, lng: rawActiveLiveFix.lng },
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
          alertedHazardsRef.current.clear();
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
    navProgress,
    rawActiveLiveFix,
    rerouting,
    resolvedWaypoints,
    currentNavStep?.legIndex,
    travelMode,
    avoidHighways,
    voiceEnabled,
    alertMuted,
    rerouteLegOffsetRef,
    setRoutes,
    setSelectedRouteIndex,
    addToast,
  ]);

  // Warn once if Vietnamese TTS voice is unavailable (app will fall back to Web Audio chimes)
  useEffect(() => {
    if (!voiceEnabled || !isNavigating) return;
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const timer = window.setTimeout(() => {
      if (!hasVietnameseVoice()) {
        addToast(
          'warning',
          'Chưa có giọng tiếng Việt trên máy — đã tự dùng âm báo gọn cho các mốc rẽ & camera.',
        );
      }
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [voiceEnabled, isNavigating, addToast]);

  // Screen Wake Lock during navigation (re-acquires on tab return)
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

  const startNavigation = useCallback(
    (mode: 'gps' | 'simulate') => {
      if (!activeRoute) return;
      unlockAudio();
      requestCompassPermission();
      rerouteLegOffsetRef.current = 0;
      loggedCurrentOffRouteRef.current = false;
      offRouteStreakRef.current = 0;
      spokenKeysRef.current.clear();
      alertedCamerasRef.current.clear();
      alertedTollsRef.current.clear();
      alertedHazardsRef.current.clear();
      navCoordHintRef.current = 0;
      arrivedAnnouncedRef.current = false;
      simDistanceRef.current = 0;
      onClearTransientUi();
      setAutoFollow(true);
      if (use3D && cameraPerspective === '2d') {
        setCameraPerspective('3d-third');
      }
      setNavigationMode(mode);
      if (mode === 'gps') {
        addToast('success', 'Đã bật định vị tuyến đường liên tục (bám tim đường + chống nhảy GPS).');
      } else {
        addToast(
          'info',
          'Đang chạy mô phỏng. Bạn có thể đổi tốc độ 1x/2x/3x và góc nhìn trong mục Lớp bản đồ.',
        );
      }
      if (voiceEnabled && activeRoute.steps[0]) {
        speakVietnamese(`Bắt đầu dẫn đường. ${activeRoute.steps[0].instruction}`, 'turn');
      }
    },
    [
      activeRoute,
      requestCompassPermission,
      rerouteLegOffsetRef,
      onClearTransientUi,
      use3D,
      cameraPerspective,
      setCameraPerspective,
      voiceEnabled,
      addToast,
    ],
  );

  const exitNavigation = useCallback(() => {
    rerouteAbortRef.current?.abort();
    rerouteLegOffsetRef.current = 0;
    loggedCurrentOffRouteRef.current = false;
    offRouteStreakRef.current = 0;
    setNavigationMode('off');
    setSimulatedFix(null);
    setRerouting(false);
    setAutoFollow(true);
    setCameraPerspective('2d');
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    if (activeRoute) {
      onFitRouteBounds(activeRoute.bounds);
    }
  }, [activeRoute, rerouteLegOffsetRef, setCameraPerspective, onFitRouteBounds]);

  const cycleSimSpeed = useCallback(() => setSimSpeedMultiplier((m) => (m >= 3 ? 1 : m + 1)), []);

  return {
    navigationMode,
    isNavigating,
    isInRouteMode,
    autoFollow,
    setAutoFollow,
    rerouting,
    simSpeedMultiplier,
    activeLiveFix,
    navProgress,
    currentNavStep,
    nextNavStep,
    visibleSpeedSigns,
    visibleTollBooths,
    startNavigation,
    exitNavigation,
    cycleSimSpeed,
  };
}
