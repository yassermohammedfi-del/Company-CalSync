import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  browserLocalPersistence,
  browserPopupRedirectResolver,
  browserSessionPersistence,
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  inMemoryPersistence,
  indexedDBLocalPersistence,
  initializeAuth,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type Auth,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);

let authInstance: Auth;
try {
  authInstance = initializeAuth(app, {
    persistence: [
      indexedDBLocalPersistence,
      browserLocalPersistence,
      browserSessionPersistence,
      inMemoryPersistence,
    ],
    popupRedirectResolver: browserPopupRedirectResolver,
  });
} catch {
  authInstance = getAuth(app);
}

export const auth = authInstance;

export const ALLOWED_MANAGER_EMAIL = 'y3ssermohamedd@gmail.com';

export function getUserEmail(user: User | null | undefined): string {
  if (!user) return '';
  const direct = (user.email || '').toLowerCase().trim();
  if (direct) return direct;
  const fromProvider = user.providerData?.find((p) => p?.email)?.email || '';
  return fromProvider.toLowerCase().trim();
}

export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/documents',
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/presentations',
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/meetings.space.created',
  'https://www.googleapis.com/auth/meetings.space.readonly',
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.compose',
  'https://www.googleapis.com/auth/tasks',
  'https://www.googleapis.com/auth/contacts.readonly',
] as const;

const provider = new GoogleAuthProvider();
for (const scope of WORKSPACE_SCOPES) {
  provider.addScope(scope);
}
provider.setCustomParameters({
  prompt: 'select_account',
  login_hint: ALLOWED_MANAGER_EMAIL,
});

const basicProvider = new GoogleAuthProvider();
basicProvider.setCustomParameters({
  prompt: 'select_account',
  login_hint: ALLOWED_MANAGER_EMAIL,
});

// In-memory OAuth access token cache (never stored in localStorage/sessionStorage)
let cachedWorkspaceToken: string | null = null;
let isSigningIn = false;

export const isInsideIframe = (): boolean => {
  try {
    return typeof window !== 'undefined' && window.self !== window.top;
  } catch {
    return true;
  }
};

export const initAuth = (
  onReady: (user: User | null, workspaceToken: string | null) => void,
) => {
  // Check any redirect result when running in a standalone (top-level) browser tab
  if (!isInsideIframe()) {
    void getRedirectResult(auth)
      .then((result) => {
        if (result) {
          const credential = GoogleAuthProvider.credentialFromResult(result);
          if (credential?.accessToken) {
            cachedWorkspaceToken = credential.accessToken;
          }
          onReady(result.user, cachedWorkspaceToken);
        }
      })
      .catch(() => {
        // Redirect result is optional; ignore transient errors
      });
  }

  return onAuthStateChanged(auth, (user) => {
    if (user) {
      onReady(user, cachedWorkspaceToken);
      return;
    }
    if (!isSigningIn) {
      cachedWorkspaceToken = null;
      onReady(null, null);
    }
  });
};

export const signInManagerWithGoogle = async (): Promise<{
  user: User;
  accessToken: string | null;
}> => {
  isSigningIn = true;
  try {
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    cachedWorkspaceToken = credential?.accessToken ?? null;
    return {
      user: result.user,
      accessToken: cachedWorkspaceToken,
    };
  } finally {
    isSigningIn = false;
  }
};

export const signInBasicWithGoogle = async (): Promise<{
  user: User;
  accessToken: null;
}> => {
  isSigningIn = true;
  try {
    const result = await signInWithPopup(auth, basicProvider);
    cachedWorkspaceToken = null;
    return {
      user: result.user,
      accessToken: null,
    };
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    // Only use redirect fallback when NOT embedded in an iframe (Google blocks iframe redirects)
    if (
      !isInsideIframe() &&
      (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment')
    ) {
      await signInWithRedirect(auth, basicProvider);
    }
    throw err;
  } finally {
    isSigningIn = false;
  }
};

export const getWorkspaceToken = (): string | null => cachedWorkspaceToken;

export const disconnectWorkspace = async (): Promise<void> => {
  cachedWorkspaceToken = null;
  if (auth.currentUser) {
    await signOut(auth).catch(() => undefined);
  }
};

export const signOutManager = disconnectWorkspace;

export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  await auth.authStateReady().catch(() => undefined);
  const user = auth.currentUser;
  const headers = new Headers(init.headers);
  if (user) {
    try {
      const idToken = await user.getIdToken();
      headers.set('Authorization', `Bearer ${idToken}`);
    } catch {
      // Proceed without Firebase ID token if session is in direct owner mode
    }
  }
  if (cachedWorkspaceToken) {
    headers.set('X-Workspace-Token', cachedWorkspaceToken);
  }
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(input, { ...init, headers });
}
