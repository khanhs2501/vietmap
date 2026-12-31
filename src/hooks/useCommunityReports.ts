import { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import type { CommunityReport, Place, ToastType } from '../types/map';
import type { CreateRoadReportInput } from '../services/communityService';

const loadService = () => import('../services/communityService');

interface UseCommunityReportsParams {
  enabled: boolean;
  accountOpen: boolean;
  favorites: Place[];
  savedRoutes: string[];
  onMergeLibrary: (nextFavorites: Place[], nextRoutes: string[]) => void;
  addToast: (type: ToastType, message: string) => void;
}

export function useCommunityReports({
  enabled,
  accountOpen,
  favorites,
  savedRoutes,
  onMergeLibrary,
  addToast,
}: UseCommunityReportsParams) {
  const [user, setUser] = useState<User | null>(null);
  const [authFallbackUrl, setAuthFallbackUrl] = useState<string | null>(null);
  const [reports, setReports] = useState<CommunityReport[]>([]);
  const [submittingReport, setSubmittingReport] = useState(false);
  const [syncingLibrary, setSyncingLibrary] = useState(false);

  const [accountError, setAccountError] = useState<string | null>(null);
  const [service, setService] = useState<Awaited<ReturnType<typeof loadService>> | null>(null);

  // Keep authentication and Firestore off the initial map rendering path.
  useEffect(() => {
    if (service || (!enabled && !accountOpen)) return;
    let cancelled = false;
    const load = () => {
      if (!navigator.onLine) return;
      void loadService().then(module => {
        if (!cancelled) setService(module);
      }).catch(() => {
        if (!cancelled && accountOpen) setAccountError('Chưa kết nối được dịch vụ tài khoản.');
      });
    };
    const timer = window.setTimeout(load, accountOpen ? 0 : 1500);
    window.addEventListener('online', load);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      window.removeEventListener('online', load);
    };
  }, [enabled, accountOpen, service]);

  useEffect(() => service?.auth.onAuthStateChanged(next => {
    setUser(next);
    if (next) setAuthFallbackUrl(null);
  }), [service]);

  useEffect(() => {
    if (!enabled || !service) {
      setReports([]);
      return;
    }
    return service.subscribeActiveReports(setReports, () => setReports([]));
  }, [enabled, service]);

  const ensureSignedIn = useCallback(async (): Promise<User | null> => {
    setAccountError(null);
    try {
      if (!navigator.onLine) throw new Error('offline');
      const api = service ?? await loadService();
      if (api.auth.currentUser) return api.auth.currentUser;
      const res = await api.signInWithGoogle();
      setAuthFallbackUrl(res.fallbackUrl ?? null);
      setAccountError(res.errorMessage ?? null);
      return res.user;
    } catch {
      setAccountError('Cần kết nối mạng để đăng nhập. Hãy thử lại.');
      return null;
    }
  }, [service]);

  const signIn = useCallback(async () => {
    const signed = await ensureSignedIn();
    if (signed) {
      addToast('success', `Đã đăng nhập: ${signed.displayName || 'Tài khoản Google'}`);
      setSyncingLibrary(true);
      try {
        const { loadUserLibrary, saveUserLibrary } = await loadService();
        const remote = await loadUserLibrary(signed.uid);
        if (remote) {
          const favMap = new Map<string, Place>();
          for (const p of [...remote.favorites, ...favorites]) {
            favMap.set(p.id, p);
          }
          const mergedRoutes = Array.from(new Set([...savedRoutes, ...remote.savedRoutes])).slice(
            0,
            30,
          );
          const mergedFavs = Array.from(favMap.values()).slice(0, 100);
          onMergeLibrary(mergedFavs, mergedRoutes);
          await saveUserLibrary(signed.uid, mergedFavs, mergedRoutes);
        } else {
          await saveUserLibrary(signed.uid, favorites, savedRoutes);
        }
      } catch {
        setAccountError('Đã đăng nhập nhưng chưa đồng bộ được thư viện. Hãy thử lại.');
      } finally {
        setSyncingLibrary(false);
      }
    }
  }, [ensureSignedIn, favorites, savedRoutes, onMergeLibrary, addToast]);

  const signOut = useCallback(async () => {
    setAccountError(null);
    try {
      await (await loadService()).signOutGoogle();
    } catch {
      setAccountError('Chưa đăng xuất được. Hãy thử lại.');
    }
  }, [addToast]);

  const syncLibraryNow = useCallback(async () => {
    setAccountError(null);
    if (!navigator.onLine) {
      setAccountError('Cần kết nối mạng để đồng bộ.');
      return;
    }
    const current = service?.auth.currentUser;
    if (!current) {
      await signIn();
      return;
    }
    setSyncingLibrary(true);
    try {
      await (await loadService()).saveUserLibrary(current.uid, favorites, savedRoutes);
      addToast('success', 'Đã sao lưu địa điểm & lộ trình lên đám mây.');
    } catch {
      setAccountError('Chưa thể đồng bộ lúc này. Vui lòng thử lại sau.');
    } finally {
      setSyncingLibrary(false);
    }
  }, [service, signIn, favorites, savedRoutes, addToast]);

  const submitReport = useCallback(
    async (input: CreateRoadReportInput): Promise<boolean> => {
      setSubmittingReport(true);
      try {
        const signed = await ensureSignedIn();
        if (!signed) return false;
        await (await loadService()).createRoadReport(input);
        addToast('success', 'Đã gửi báo cáo cộng đồng lên bản đồ!');
        return true;
      } catch {
        addToast('error', 'Không thể gửi báo cáo lúc này. Vui lòng thử lại.');
        return false;
      } finally {
        setSubmittingReport(false);
      }
    },
    [ensureSignedIn, addToast],
  );

  const confirmReport = useCallback(
    async (report: CommunityReport) => {
      try {
        const signed = await ensureSignedIn();
        if (!signed) return;
        await (await loadService()).toggleReportVote(report, 'confirm');
        addToast('success', 'Đã cập nhật xác nhận báo cáo.');
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Chưa thể xác nhận báo cáo.';
        addToast('warning', msg.includes('tự bình chọn') ? msg : 'Chưa thể xác nhận báo cáo.');
      }
    },
    [ensureSignedIn, addToast],
  );

  const resolveReport = useCallback(
    async (report: CommunityReport) => {
      try {
        const signed = await ensureSignedIn();
        if (!signed) return;
        await (await loadService()).toggleReportVote(report, 'resolve');
        addToast('info', 'Đã gửi phản hồi sự cố đã hết.');
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Chưa thể cập nhật trạng thái.';
        addToast('warning', msg.includes('tự bình chọn') ? msg : 'Chưa thể cập nhật trạng thái.');
      }
    },
    [ensureSignedIn, addToast],
  );

  const removeReport = useCallback(
    async (reportId: string) => {
      try {
        await (await loadService()).deleteRoadReport(reportId);
        addToast('info', 'Đã xóa báo cáo của bạn.');
      } catch {
        addToast('warning', 'Không thể xóa báo cáo này.');
      }
    },
    [addToast],
  );

  return {
    user,
    authFallbackUrl,
    accountError,
    reports,
    submittingReport,
    syncingLibrary,
    signIn,
    signOut,
    syncLibraryNow,
    submitReport,
    confirmReport,
    resolveReport,
    removeReport,
  };
}
