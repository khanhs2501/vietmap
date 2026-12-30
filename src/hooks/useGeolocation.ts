import { useCallback, useEffect, useRef, useState } from 'react';
import type { LatLng } from '../types/map';

export type LocationPermissionState = 'prompt' | 'granted' | 'denied' | 'unsupported';

export interface GeolocationResult {
  position: LatLng | null;
  accuracy: number | null;
  loading: boolean;
  error: string | null;
  permissionState: LocationPermissionState;
  locate: () => Promise<LatLng>;
}

export function classifyGeolocationError(
  code: number,
  rawMessage: string,
  options: { isSecureContext: boolean; browserPermission: LocationPermissionState },
): { message: string; nextPermission: LocationPermissionState | null } {
  if (!options.isSecureContext) {
    return {
      message:
        'Trình duyệt điện thoại chỉ cấp quyền GPS trên kết nối HTTPS. Hãy mở bằng https://vietmap.cloud.run.',
      nextPermission: null,
    };
  }

  if (code === 1) {
    if (options.browserPermission === 'granted') {
      return {
        message:
          'Trình duyệt đã cấp quyền, nhưng Dịch vụ vị trí (GPS) của điện thoại đang tắt hoặc bị chặn bởi trình duyệt trong ứng dụng (Zalo/Facebook). Hãy bật Vị trí trong Cài đặt máy hoặc mở bằng Safari / Chrome.',
        nextPermission: null,
      };
    }
    if (/permissions policy|feature policy|disallowed/i.test(rawMessage)) {
      return {
        message:
          'Trang đang bị chặn quyền vị trí bởi chính sách nhúng/trình duyệt trong ứng dụng. Hãy mở trực tiếp bằng Safari hoặc Chrome.',
        nextPermission: null,
      };
    }
    return {
      message:
        'Quyền truy cập vị trí đang bị chặn. Hãy mở cài đặt trình duyệt → Quyền vị trí → Cho phép (và bật Dịch vụ vị trí của máy).',
      nextPermission: 'denied',
    };
  }

  if (code === 2) {
    return {
      message:
        'Điện thoại chưa lấy được tín hiệu vị trí (có thể đang trong nhà hoặc tắt GPS máy). Hãy bật Định vị chính xác và thử lại.',
      nextPermission: null,
    };
  }

  if (code === 3) {
    return {
      message:
        'Quá thời gian chờ định vị GPS. Hãy kiểm tra Dịch vụ vị trí trên máy và thử lại.',
      nextPermission: null,
    };
  }

  return {
    message: 'Không thể xác định vị trí hiện tại của bạn.',
    nextPermission: null,
  };
}

export async function queryBrowserGeoPermission(
  fallback: LocationPermissionState,
): Promise<LocationPermissionState> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.permissions ||
    typeof navigator.permissions.query !== 'function'
  ) {
    return fallback;
  }
  try {
    const status = await navigator.permissions.query({ name: 'geolocation' as PermissionName });
    if (status.state === 'granted' || status.state === 'denied' || status.state === 'prompt') {
      return status.state;
    }
  } catch {
    // iOS Safari may throw for geolocation permission query
  }
  return fallback;
}

export function useGeolocation(): GeolocationResult {
  const [position, setPosition] = useState<LatLng | null>(null);
  const [accuracy, setAccuracy] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [permissionState, setPermissionState] = useState<LocationPermissionState>(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      return 'unsupported';
    }
    return 'prompt';
  });

  const permissionStateRef = useRef<LocationPermissionState>(permissionState);
  permissionStateRef.current = permissionState;
  const accuracyRef = useRef<number | null>(accuracy);
  accuracyRef.current = accuracy;
  const inFlightPromiseRef = useRef<Promise<LatLng> | null>(null);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setPermissionState('unsupported');
      return;
    }
    if (!navigator.permissions || typeof navigator.permissions.query !== 'function') {
      return;
    }

    let statusRef: PermissionStatus | null = null;
    const handleChange = () => {
      if (!statusRef) return;
      if (statusRef.state === 'granted' || statusRef.state === 'denied' || statusRef.state === 'prompt') {
        setPermissionState(statusRef.state);
      }
    };

    try {
      navigator.permissions
        .query({ name: 'geolocation' as PermissionName })
        .then((status) => {
          statusRef = status;
          handleChange();
          status.addEventListener?.('change', handleChange);
        })
        .catch(() => {
          // iOS Safari may throw for geolocation permission query — default to 'prompt'
        });
    } catch {
      // Ignore safely
    }

    return () => {
      statusRef?.removeEventListener?.('change', handleChange);
    };
  }, []);

  const locate = useCallback((): Promise<LatLng> => {
    if (inFlightPromiseRef.current) {
      return inFlightPromiseRef.current;
    }

    const promise = new Promise<LatLng>((resolve, reject) => {
      if (typeof navigator === 'undefined' || !navigator.geolocation) {
        const msg = 'Trình duyệt của bạn không hỗ trợ định vị GPS.';
        setPermissionState('unsupported');
        setError(msg);
        inFlightPromiseRef.current = null;
        reject(new Error(msg));
        return;
      }

      const isSecureContext = typeof window === 'undefined' ? true : window.isSecureContext;
      if (!isSecureContext) {
        const classified = classifyGeolocationError(1, '', {
          isSecureContext: false,
          browserPermission: permissionStateRef.current,
        });
        setError(classified.message);
        inFlightPromiseRef.current = null;
        reject(new Error(classified.message));
        return;
      }

      setLoading(true);
      setError(null);

      const finishResolve = (pos: GeolocationPosition, allowSilentUpgrade: boolean) => {
        const next: LatLng = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        };
        const acc = Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : null;
        setPosition(next);
        setAccuracy(acc);
        setPermissionState('granted');
        setLoading(false);
        setError(null);
        inFlightPromiseRef.current = null;
        resolve(next);

        if (allowSilentUpgrade) {
          navigator.geolocation.getCurrentPosition(
            (betterPos) => {
              const betterAcc = Number.isFinite(betterPos.coords.accuracy)
                ? betterPos.coords.accuracy
                : null;
              const currAcc = accuracyRef.current;
              if (betterAcc !== null && (currAcc === null || betterAcc < currAcc)) {
                setPosition({
                  lat: betterPos.coords.latitude,
                  lng: betterPos.coords.longitude,
                });
                setAccuracy(betterAcc);
              }
            },
            () => {
              // Silent background upgrade never rejects or shows an error
            },
            {
              enableHighAccuracy: true,
              timeout: 15000,
              maximumAge: 15000,
            },
          );
        }
      };

      const handleFinalError = async (geoErr: GeolocationPositionError) => {
        const livePerm =
          geoErr.code === geoErr.PERMISSION_DENIED
            ? await queryBrowserGeoPermission(permissionStateRef.current)
            : permissionStateRef.current;
        const classified = classifyGeolocationError(geoErr.code, geoErr.message || '', {
          isSecureContext,
          browserPermission: livePerm,
        });
        if (classified.nextPermission) {
          setPermissionState(classified.nextPermission);
        }
        setError(classified.message);
        setLoading(false);
        inFlightPromiseRef.current = null;
        reject(new Error(classified.message));
      };

      // Fast-first fused fix synchronously inside user gesture (works indoors & with Approximate Location)
      navigator.geolocation.getCurrentPosition(
        (pos) => finishResolve(pos, true),
        (geoErr) => {
          // Android phones without GMS network location may fail low-accuracy; retry hardware GPS once
          if (
            geoErr.code === geoErr.TIMEOUT ||
            geoErr.code === geoErr.POSITION_UNAVAILABLE
          ) {
            navigator.geolocation.getCurrentPosition(
              (pos) => finishResolve(pos, false),
              (finalErr) => {
                void handleFinalError(finalErr);
              },
              {
                enableHighAccuracy: true,
                timeout: 18000,
                maximumAge: 300000,
              },
            );
            return;
          }
          void handleFinalError(geoErr);
        },
        {
          enableHighAccuracy: false,
          timeout: 7000,
          maximumAge: 120000,
        },
      );
    });

    inFlightPromiseRef.current = promise;
    return promise;
  }, []);

  return { position, accuracy, loading, error, permissionState, locate };
}
