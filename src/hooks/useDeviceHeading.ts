import { useCallback, useEffect, useRef, useState } from 'react';
import { shortestAngleDelta } from '../utils/camera3d';

export interface DeviceHeadingState {
  heading: number | null;
  requestCompassPermission: () => void;
}

interface WebKitDeviceOrientationEvent extends DeviceOrientationEvent {
  webkitCompassHeading?: number;
}

/**
 * Tracks real device compass heading (0-360°, 0 = North, clockwise).
 * Throttles updates (~120ms / >= 2° change) to avoid excessive React re-renders.
 */
export function useDeviceHeading(enabled: boolean): DeviceHeadingState {
  const [heading, setHeading] = useState<number | null>(null);
  const lastUpdateRef = useRef<number>(0);
  const lastHeadingRef = useRef<number | null>(null);
  const permissionRequestedRef = useRef(false);

  const requestCompassPermission = useCallback(() => {
    if (typeof window === 'undefined' || permissionRequestedRef.current) return;
    const ctor = window.DeviceOrientationEvent as unknown as
      | { requestPermission?: () => Promise<'granted' | 'denied'> }
      | undefined;
    if (ctor && typeof ctor.requestPermission === 'function') {
      permissionRequestedRef.current = true;
      ctor.requestPermission().catch(() => {
        permissionRequestedRef.current = false;
      });
    }
  }, []);

  useEffect(() => {
    if (!enabled || typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) {
      return;
    }

    const handleOrientation = (event: Event) => {
      const e = event as WebKitDeviceOrientationEvent;
      let raw: number | null = null;

      if (typeof e.webkitCompassHeading === 'number' && Number.isFinite(e.webkitCompassHeading)) {
        raw = ((e.webkitCompassHeading % 360) + 360) % 360;
      } else if (e.absolute && typeof e.alpha === 'number' && Number.isFinite(e.alpha)) {
        raw = ((360 - e.alpha) % 360 + 360) % 360;
      }

      if (raw === null) return;

      const now = Date.now();
      if (now - lastUpdateRef.current < 120) return;

      const prev = lastHeadingRef.current;
      if (prev !== null && Math.abs(shortestAngleDelta(prev, raw)) < 2) {
        return;
      }

      const smoothed =
        prev === null ? raw : ((prev + shortestAngleDelta(prev, raw) * 0.45) % 360 + 360) % 360;

      lastHeadingRef.current = smoothed;
      lastUpdateRef.current = now;
      setHeading(smoothed);
    };

    window.addEventListener('deviceorientationabsolute', handleOrientation, true);
    window.addEventListener('deviceorientation', handleOrientation, true);

    return () => {
      window.removeEventListener('deviceorientationabsolute', handleOrientation, true);
      window.removeEventListener('deviceorientation', handleOrientation, true);
    };
  }, [enabled]);

  return { heading, requestCompassPermission };
}
