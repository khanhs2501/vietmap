import { useCallback, useEffect, useRef, useState } from 'react';
import type { LiveGpsFix } from '../types/map';
import { computeBearing, haversineDistance } from '../utils/formatters';
import { shortestAngleDelta } from '../utils/camera3d';
import { classifyGeolocationError, queryBrowserGeoPermission } from './useGeolocation';

export function smoothGpsFix(prev: LiveGpsFix | null, raw: LiveGpsFix): LiveGpsFix | null {
  if (!prev) return raw;
  const dt = (raw.timestamp - prev.timestamp) / 1000;
  if (dt > 0 && dt <= 10) {
    const dist = haversineDistance(prev, raw);
    if (dist / dt > 62 && (raw.accuracy ?? 0) > 45) {
      return null;
    }
  }
  const posAlpha = (raw.accuracy ?? 15) <= 25 ? 0.85 : 0.55;
  const lat = prev.lat + (raw.lat - prev.lat) * posAlpha;
  const lng = prev.lng + (raw.lng - prev.lng) * posAlpha;
  const speedRaw = prev.speedKmh + (raw.speedKmh - prev.speedKmh) * 0.35;
  const speedKmh = speedRaw < 1.2 ? 0 : speedRaw;
  let heading: number | null = raw.heading;
  if (raw.heading !== null && prev.heading !== null) {
    const wrapped = (prev.heading + shortestAngleDelta(prev.heading, raw.heading) * 0.4 + 360) % 360;
    heading = wrapped;
  } else if (raw.heading === null) {
    heading = prev.heading;
  }
  return {
    lat,
    lng,
    speedKmh,
    heading,
    accuracy: raw.accuracy,
    timestamp: raw.timestamp,
  };
}

export interface LiveTrackingState {
  fix: LiveGpsFix | null;
  active: boolean;
  error: string | null;
  start: () => void;
  stop: () => void;
}

export function useLiveTracking(enabled: boolean): LiveTrackingState {
  const [fix, setFix] = useState<LiveGpsFix | null>(null);
  const [active, setActive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [manualActive, setManualActive] = useState(false);

  const watchIdRef = useRef<number | null>(null);
  const lastFixRef = useRef<LiveGpsFix | null>(null);
  const usingFallbackRef = useRef<boolean>(false);
  const lastGoodFixAtRef = useRef<number>(0);

  const shouldRun = enabled || manualActive;

  const stopWatch = useCallback(() => {
    if (watchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    usingFallbackRef.current = false;
    setActive(false);
  }, []);

  useEffect(() => {
    if (!shouldRun) {
      stopWatch();
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setError('Trình duyệt của bạn không hỗ trợ định vị GPS liên tục.');
      setActive(false);
      return;
    }

    const isSecureContext = typeof window === 'undefined' ? true : window.isSecureContext;
    if (!isSecureContext) {
      const classified = classifyGeolocationError(1, '', {
        isSecureContext: false,
        browserPermission: 'prompt',
      });
      setError(classified.message);
      setActive(false);
      return;
    }

    let cancelled = false;
    setError(null);
    setActive(true);
    usingFallbackRef.current = false;

    const handlePosition = (pos: GeolocationPosition) => {
      if (cancelled) return;
      const now = pos.timestamp || Date.now();
      const prev = lastFixRef.current;
      const currLat = pos.coords.latitude;
      const currLng = pos.coords.longitude;
      const accuracy = Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : null;

      let speedKmh = 0;
      if (pos.coords.speed !== null && Number.isFinite(pos.coords.speed) && pos.coords.speed >= 0) {
        speedKmh = pos.coords.speed * 3.6;
      } else if (prev && now > prev.timestamp && (accuracy === null || accuracy <= 60)) {
        const dtSec = (now - prev.timestamp) / 1000;
        const distM = haversineDistance(prev, { lat: currLat, lng: currLng });
        if (dtSec >= 0.4 && distM >= 2.5) {
          const derived = (distM / dtSec) * 3.6;
          speedKmh = derived <= 180 ? derived : prev.speedKmh;
        }
      }

      let heading: number | null =
        pos.coords.heading !== null && Number.isFinite(pos.coords.heading)
          ? pos.coords.heading
          : null;
      if (heading === null && prev) {
        const moved = haversineDistance(prev, { lat: currLat, lng: currLng });
        if (moved >= 3) {
          heading = computeBearing(prev, { lat: currLat, lng: currLng });
        } else {
          heading = prev.heading;
        }
      }

      const rawFix: LiveGpsFix = {
        lat: currLat,
        lng: currLng,
        speedKmh: speedKmh < 1.2 ? 0 : speedKmh,
        heading,
        accuracy,
        timestamp: now,
      };
      const smoothed = smoothGpsFix(prev, rawFix);
      if (!smoothed) return;
      lastFixRef.current = smoothed;
      lastGoodFixAtRef.current = Date.now();
      setFix(smoothed);
      setError(null);
    };

    const startWatcher = (highAccuracy: boolean) => {
      if (cancelled) return;
      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }

      watchIdRef.current = navigator.geolocation.watchPosition(
        handlePosition,
        (geoErr) => {
          if (cancelled) return;

          if (geoErr.code === geoErr.PERMISSION_DENIED) {
            void queryBrowserGeoPermission('prompt').then((livePerm) => {
              if (cancelled) return;
              const classified = classifyGeolocationError(geoErr.code, geoErr.message || '', {
                isSecureContext,
                browserPermission: livePerm,
              });
              setError(classified.message);
              stopWatch();
            });
            return;
          }

          // Automatically downgrade from high-accuracy GPS to network/fused watcher indoors
          if (
            highAccuracy &&
            !usingFallbackRef.current &&
            (geoErr.code === geoErr.TIMEOUT || geoErr.code === geoErr.POSITION_UNAVAILABLE)
          ) {
            usingFallbackRef.current = true;
            startWatcher(false);
            return;
          }

          // Suppress transient errors if we recently received a valid fix
          if (Date.now() - lastGoodFixAtRef.current < 30_000) {
            return;
          }

          const classified = classifyGeolocationError(geoErr.code, geoErr.message || '', {
            isSecureContext,
            browserPermission: 'granted',
          });
          setError(classified.message);
        },
        highAccuracy
          ? {
              enableHighAccuracy: true,
              maximumAge: 5000,
              timeout: 20000,
            }
          : {
              enableHighAccuracy: false,
              maximumAge: 10000,
              timeout: 20000,
            },
      );
    };

    startWatcher(true);

    return () => {
      cancelled = true;
      stopWatch();
    };
  }, [shouldRun, stopWatch]);

  const start = useCallback(() => setManualActive(true), []);
  const stop = useCallback(() => {
    setManualActive(false);
    stopWatch();
  }, [stopWatch]);

  return { fix, active, error, start, stop };
}
