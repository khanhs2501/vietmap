import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
  type DocumentData,
  type Unsubscribe,
} from 'firebase/firestore';
import type { CommunityReport, CommunityReportKind, Place, ReportSeverity } from '../types/map';
import { auth, db, handleFirestoreError, OperationType } from './firebase';

const REPORTS_COLLECTION = 'reports';
const USER_LIBRARIES_COLLECTION = 'userLibraries';

const REPORT_TTL_MS: Record<CommunityReportKind, number> = {
  traffic_jam: 2 * 60 * 60 * 1000, // 2h
  accident: 4 * 60 * 60 * 1000, // 4h
  flood: 6 * 60 * 60 * 1000, // 6h
  roadwork: 7 * 24 * 60 * 60 * 1000, // 7d
  camera: 30 * 24 * 60 * 60 * 1000, // 30d
};

export const COMMUNITY_REPORT_LABELS: Record<CommunityReportKind, string> = {
  camera: 'Camera phạt nguội',
  traffic_jam: 'Kẹt xe',
  flood: 'Ngập nước',
  roadwork: 'Công trình',
  accident: 'Tai nạn',
};

function toMillis(val: unknown): number {
  if (val && typeof val === 'object' && 'toMillis' in val && typeof (val as Timestamp).toMillis === 'function') {
    return (val as Timestamp).toMillis();
  }
  return typeof val === 'number' && Number.isFinite(val) ? val : 0;
}

function sanitizeFavoritePlace(raw: unknown): Place | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;
  if (
    typeof item.id !== 'string' ||
    typeof item.name !== 'string' ||
    typeof item.lat !== 'number' ||
    typeof item.lng !== 'number' ||
    !Number.isFinite(item.lat) ||
    !Number.isFinite(item.lng) ||
    Math.abs(item.lat) > 90 ||
    Math.abs(item.lng) > 180
  ) {
    return null;
  }
  return {
    id: item.id.slice(0, 128),
    name: item.name.slice(0, 160),
    address: typeof item.address === 'string' ? item.address.slice(0, 260) : '',
    lat: item.lat,
    lng: item.lng,
    ...(typeof item.category === 'string' ? { category: item.category.slice(0, 60) } : {}),
    ...(typeof item.savedAt === 'number' && Number.isFinite(item.savedAt)
      ? { savedAt: item.savedAt }
      : {}),
  };
}

function sanitizeSavedRoutes(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((s): s is string => typeof s === 'string' && s.length > 0 && s.length <= 600)
    .slice(0, 30);
}

function mapDocToReport(id: string, data: DocumentData): CommunityReport | null {
  if (
    typeof data.lat !== 'number' ||
    typeof data.lng !== 'number' ||
    typeof data.kind !== 'string' ||
    typeof data.authorUid !== 'string'
  ) {
    return null;
  }
  const confirmedBy = Array.isArray(data.confirmedBy)
    ? data.confirmedBy.filter((x): x is string => typeof x === 'string')
    : [];
  const resolvedBy = Array.isArray(data.resolvedBy)
    ? data.resolvedBy.filter((x): x is string => typeof x === 'string')
    : [];

  return {
    id,
    authorUid: data.authorUid,
    authorName: typeof data.authorName === 'string' ? data.authorName : 'Tài xế VietMap',
    kind: data.kind as CommunityReportKind,
    severity: (data.severity as ReportSeverity) || 'medium',
    lat: data.lat,
    lng: data.lng,
    note: typeof data.note === 'string' ? data.note : '',
    speedLimit: typeof data.speedLimit === 'number' ? data.speedLimit : 0,
    confirmedBy,
    confirmCount: typeof data.confirmCount === 'number' ? data.confirmCount : confirmedBy.length,
    resolvedBy,
    resolveCount: typeof data.resolveCount === 'number' ? data.resolveCount : resolvedBy.length,
    status: data.status === 'resolved' ? 'resolved' : 'active',
    createdAtMs: toMillis(data.createdAt),
    expiresAtMs: toMillis(data.expiresAt),
  };
}

export function subscribeActiveReports(
  onData: (reports: CommunityReport[]) => void,
  onError?: (err: unknown) => void,
): Unsubscribe {
  const q = query(
    collection(db, REPORTS_COLLECTION),
    where('expiresAt', '>', Timestamp.now()),
    orderBy('expiresAt', 'desc'),
    limit(150),
  );
  return onSnapshot(
    q,
    (snap) => {
      const active: CommunityReport[] = [];
      snap.forEach((docSnap) => {
        const mapped = mapDocToReport(docSnap.id, docSnap.data());
        // Require resolveCount >= 3 AND strictly greater than confirmCount to resist Sybil hiding
        if (
          mapped &&
          mapped.status === 'active' &&
          !(mapped.resolveCount >= 3 && mapped.resolveCount > mapped.confirmCount)
        ) {
          active.push(mapped);
        }
      });
      onData(active);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, REPORTS_COLLECTION);
      } catch (wrapped) {
        onError?.(wrapped);
      }
    },
  );
}

export interface CreateRoadReportInput {
  kind: CommunityReportKind;
  severity: ReportSeverity;
  lat: number;
  lng: number;
  note?: string;
  speedLimit?: number;
}

export async function createRoadReport(input: CreateRoadReportInput): Promise<string> {
  const user = auth.currentUser;
  if (!user) throw new Error('AUTH_REQUIRED');

  const safeNote = (input.note ?? '').trim().slice(0, 180);
  // Read name from ID token claims when present so it matches Firestore rules authorName binding
  let tokenName = '';
  try {
    const tokenRes = await user.getIdTokenResult();
    if (typeof tokenRes.claims.name === 'string') {
      tokenName = tokenRes.claims.name.trim().slice(0, 60);
    }
  } catch {
    tokenName = '';
  }
  const authorName = tokenName.length > 0 ? tokenName : 'Tài xế VietMap';
  const rawSpeed = Number(input.speedLimit ?? 0);
  const speedLimit =
    input.kind === 'camera' && Number.isInteger(rawSpeed) && rawSpeed >= 10 && rawSpeed <= 150
      ? rawSpeed
      : 0;
  const ttlMs = REPORT_TTL_MS[input.kind] ?? REPORT_TTL_MS.traffic_jam;

  const payload = {
    authorUid: user.uid,
    authorName,
    kind: input.kind,
    severity: input.severity,
    lat: input.lat,
    lng: input.lng,
    note: safeNote,
    speedLimit,
    confirmedBy: [user.uid],
    confirmCount: 1,
    resolvedBy: [] as string[],
    resolveCount: 0,
    status: 'active',
    createdAt: serverTimestamp(),
    expiresAt: Timestamp.fromMillis(Date.now() + ttlMs),
  };

  try {
    const ref = await addDoc(collection(db, REPORTS_COLLECTION), payload);
    return ref.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, REPORTS_COLLECTION);
  }
}

export async function toggleReportVote(
  report: CommunityReport,
  field: 'confirm' | 'resolve',
): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('AUTH_REQUIRED');
  if (report.authorUid === user.uid) {
    throw new Error('Bạn không thể tự bình chọn báo cáo của chính mình.');
  }

  const ref = doc(db, REPORTS_COLLECTION, report.id);
  const path = `${REPORTS_COLLECTION}/${report.id}`;

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists()) return;
      const data = snap.data();
      if (data.authorUid === user.uid) {
        throw new Error('Bạn không thể tự bình chọn báo cáo của chính mình.');
      }

      if (field === 'confirm') {
        const list = Array.isArray(data.confirmedBy)
          ? data.confirmedBy.filter((x): x is string => typeof x === 'string')
          : [];
        const hasVote = list.includes(user.uid);
        if (!hasVote && data.status !== 'active') return;
        const nextList = hasVote ? list.filter((id) => id !== user.uid) : [...list, user.uid];
        if (nextList.length > 200) return;
        tx.update(ref, {
          confirmedBy: nextList,
          confirmCount: nextList.length,
        });
      } else {
        const list = Array.isArray(data.resolvedBy)
          ? data.resolvedBy.filter((x): x is string => typeof x === 'string')
          : [];
        const hasVote = list.includes(user.uid);
        if (!hasVote && data.status !== 'active') return;
        const nextList = hasVote ? list.filter((id) => id !== user.uid) : [...list, user.uid];
        if (nextList.length > 50) return;
        tx.update(ref, {
          resolvedBy: nextList,
          resolveCount: nextList.length,
        });
      }
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteRoadReport(reportId: string): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('AUTH_REQUIRED');
  const path = `${REPORTS_COLLECTION}/${reportId}`;
  try {
    await deleteDoc(doc(db, REPORTS_COLLECTION, reportId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function loadUserLibrary(
  uid: string,
): Promise<{ favorites: Place[]; savedRoutes: string[] } | null> {
  const user = auth.currentUser;
  if (!user || user.uid !== uid) return null;
  const path = `${USER_LIBRARIES_COLLECTION}/${uid}`;
  try {
    const snap = await getDoc(doc(db, USER_LIBRARIES_COLLECTION, uid));
    if (!snap.exists()) return null;
    const data = snap.data();
    const favorites = Array.isArray(data.favorites)
      ? data.favorites.map(sanitizeFavoritePlace).filter((p): p is Place => p !== null).slice(0, 100)
      : [];
    return {
      favorites,
      savedRoutes: sanitizeSavedRoutes(data.savedRoutes),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function saveUserLibrary(
  uid: string,
  favorites: Place[],
  savedRoutes: string[],
): Promise<void> {
  const user = auth.currentUser;
  if (!user || user.uid !== uid) throw new Error('AUTH_REQUIRED');
  const path = `${USER_LIBRARIES_COLLECTION}/${uid}`;
  const cleanFavorites = favorites
    .map(sanitizeFavoritePlace)
    .filter((p): p is Place => p !== null)
    .slice(0, 100);
  try {
    await setDoc(doc(db, USER_LIBRARIES_COLLECTION, uid), {
      ownerId: uid,
      favorites: cleanFavorites,
      savedRoutes: sanitizeSavedRoutes(savedRoutes),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}
