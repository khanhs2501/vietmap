import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo: { providerId?: string | null; email?: string | null }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const u = auth.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    authInfo: {
      userId: u?.uid ?? null,
      email: u?.email ?? null,
      emailVerified: u?.emailVerified ?? null,
      isAnonymous: u?.isAnonymous ?? null,
      tenantId: u?.tenantId ?? null,
      providerInfo:
        u?.providerData?.map((p) => ({
          providerId: p.providerId,
          email: p.email,
        })) ?? [],
    },
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export interface SignInResult {
  user: User | null;
  fallbackUrl?: string;
  errorMessage?: string;
}

/**
 * Sign in via Google Popup ONLY (normalized from 127.0.0.1 -> localhost).
 * Returns a standalone browser fallback link if embedded webview or popup blockers intervene.
 */
export async function signInWithGoogle(): Promise<SignInResult> {
  if (typeof window === 'undefined') {
    return { user: null, errorMessage: 'Chỉ hỗ trợ đăng nhập trên trình duyệt.' };
  }

  const standaloneUrl = new URL(window.location.href);
  if (standaloneUrl.hostname === '127.0.0.1') {
    standaloneUrl.hostname = 'localhost';
    window.location.replace(standaloneUrl.toString());
    return { user: null };
  }

  if (window.self !== window.top) {
    return {
      user: null,
      fallbackUrl: standaloneUrl.toString(),
      errorMessage: 'Không thể mở cửa sổ đăng nhập trong khung xem trước.',
    };
  }

  try {
    const provider = new GoogleAuthProvider();
    const cred = await signInWithPopup(auth, provider);
    return { user: cred.user };
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code ?? '';
    if (
      code === 'auth/popup-blocked' ||
      code === 'auth/popup-closed-by-user' ||
      code === 'auth/cancelled-popup-request' ||
      code === 'auth/unauthorized-domain'
    ) {
      return {
        user: null,
        fallbackUrl: standaloneUrl.toString(),
        errorMessage:
          code === 'auth/unauthorized-domain'
            ? 'Tên miền đang đồng bộ xác thực. Vui lòng thử lại sau khoảng 60 giây hoặc mở trực tiếp bằng trình duyệt.'
            : 'Cửa sổ đăng nhập Google bị chặn hoặc đóng sớm.',
      };
    }
    return {
      user: null,
      errorMessage: 'Không thể đăng nhập Google lúc này. Vui lòng thử lại.',
    };
  }
}

export async function signOutGoogle(): Promise<void> {
  await firebaseSignOut(auth);
}
