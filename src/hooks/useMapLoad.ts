import { useCallback, useEffect, useRef, useState } from 'react';

export interface MapLoadState {
  status: 'loading' | 'ready' | 'error';
  attempt: number;
  offline: boolean;
  ready: () => void;
  failed: () => void;
  retry: () => void;
}

export function useMapLoad(resetKey: string): MapLoadState {
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  const [offline, setOffline] = useState(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false,
  );
  const failTimerRef = useRef<number | undefined>(undefined);

  const ready = useCallback(() => {
    window.clearTimeout(failTimerRef.current);
    failTimerRef.current = undefined;
    setStatus('ready');
  }, []);

  const failed = useCallback(() => {
    if (failTimerRef.current === undefined) {
      failTimerRef.current = window.setTimeout(() => {
        failTimerRef.current = undefined;
        setStatus('error');
      }, 1400);
    }
  }, []);

  const retry = useCallback(() => {
    setOffline(!navigator.onLine);
    setAttempt((n) => n + 1);
  }, []);

  useEffect(() => {
    setStatus('loading');
    return () => {
      window.clearTimeout(failTimerRef.current);
      failTimerRef.current = undefined;
    };
  }, [resetKey, attempt]);

  useEffect(() => {
    if (status !== 'loading') return;
    const timer = window.setTimeout(() => setStatus('error'), 15_000);
    return () => window.clearTimeout(timer);
  }, [status, resetKey, attempt]);

  useEffect(() => {
    const onOffline = () => setOffline(true);
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', retry);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', retry);
    };
  }, [retry]);

  return { status, attempt, offline, ready, failed, retry };
}
