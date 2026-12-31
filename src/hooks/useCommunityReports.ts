import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import type { CommunityReport, Place, ToastType } from '../types/map';
import { auth, signInWithGoogle, signOutGoogle } from '../services/firebase';
import {
  createRoadReport,
  deleteRoadReport,
  loadUserLibrary,
  saveUserLibrary,
  subscribeActiveReports,
  toggleReportVote,
  type CreateRoadReportInput,
} from '../services/communityService';

interface UseCommunityReportsParams {
  enabled: boolean;
  favorites: Place[];
  savedRoutes: string[];
  onMergeLibrary: (nextFavorites: Place[], nextRoutes: string[]) => void;
  addToast: (type: ToastType, message: string) => void;
}

export function useCommunityReports({
  enabled,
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

  // Track Firebase Auth user state
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      if (nextUser) {
        setAuthFallbackUrl(null);
      }
    });
    return () => unsub();
  }, []);

  // Subscribe to public PII-free active community reports layer
  useEffect(() => {
    if (!enabled) {
      setReports([]);
      return;
    }
    const unsub = subscribeActiveReports(
      (items) => setReports(items),
      () => {
        // Keep UI graceful if offline or Firestore rules/index still syncing
      },
    );
    return () => unsub();
  }, [enabled]);

  const ensureSignedIn = useCallback(async (): Promise<User | null> => {
    if (auth.currentUser) return auth.currentUser;
    const res = await signInWithGoogle();
    if (res.fallbackUrl) setAuthFallbackUrl(res.fallbackUrl);
    if (res.errorMessage) addToast('warning', res.errorMessage);
    return res.user;
  }, [addToast]);

  const signIn = useCallback(async () => {
    const signed = await ensureSignedIn();
    if (signed) {
      addToast('success', `Đã đăng nhập: ${signed.displayName || 'Tài khoản Google'}`);
      setSyncingLibrary(true);
      try {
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
        addToast('warning', 'Đã đăng nhập, nhưng chưa đồng bộ được thư viện đám mây.');
      } finally {
        setSyncingLibrary(false);
      }
    }
  }, [ensureSignedIn, favorites, savedRoutes, onMergeLibrary, addToast]);

  const signOut = useCallback(async () => {
    await signOutGoogle();
    addToast('info', 'Đã đăng xuất khỏi tài khoản Google.');
  }, [addToast]);

  const syncLibraryNow = useCallback(async () => {
    const current = auth.currentUser;
    if (!current) {
      await signIn();
      return;
    }
    setSyncingLibrary(true);
    try {
      await saveUserLibrary(current.uid, favorites, savedRoutes);
      addToast('success', 'Đã sao lưu địa điểm & lộ trình lên đám mây.');
    } catch {
      addToast('warning', 'Chưa thể đồng bộ lúc này. Vui lòng thử lại sau.');
    } finally {
      setSyncingLibrary(false);
    }
  }, [signIn, favorites, savedRoutes, addToast]);

  const submitReport = useCallback(
    async (input: CreateRoadReportInput): Promise<boolean> => {
      setSubmittingReport(true);
      try {
        const signed = await ensureSignedIn();
        if (!signed) return false;
        await createRoadReport(input);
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
        await toggleReportVote(report, 'confirm');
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
        await toggleReportVote(report, 'resolve');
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
        await deleteRoadReport(reportId);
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
