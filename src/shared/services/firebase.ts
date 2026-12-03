import { getApp } from '@react-native-firebase/app';
import {
  getToken as getAppCheckToken,
  initializeAppCheck,
  ReactNativeFirebaseAppCheckProvider,
  type AppCheck,
} from '@react-native-firebase/app-check';
import { getAuth, getIdToken, signInAnonymously, signOut, type User } from '@react-native-firebase/auth';
import { authSessionIdentityKey } from './authSessionIdentity';
import {
  createOfflineError,
  isLikelyOffline,
  isOfflineError,
  reportNetworkFailure,
  reportNetworkSuccess,
} from './connectivity';
import { isTerminalAuthSessionError, isUnauthenticatedCallableError } from './firebaseAuthRecovery';
import { invalidateSessionOperations, SessionChangedError } from './sessionGuard';
import { withDeadline } from '../utils/latestTask';

const AUTH_OPERATION_TIMEOUT_MS = 10_000;
const APP_CHECK_ATTEMPT_TIMEOUT_MS = 8_000;

let initialization: Promise<User> | null = null;
let appCheckVerification: Promise<void> | null = null;
let authVerification: { sessionKey: string; promise: Promise<User> } | null = null;
let terminalReplacement: { sessionKey: string; generation: number; promise: Promise<User> } | null = null;
let freshlyCreatedAnonymousUid: string | null = null;
let appCheckInstance: AppCheck | null = null;
let initializationGeneration = 0;
let locallyDeletedUserId: string | null = null;
let terminalSessionRecoveryActive = false;
let terminalSessionCleanup: (() => void) | null = null;
let terminalSessionRotated: ((user: User) => void) | null = null;

export function registerTerminalSessionCleanup(handler: () => void): void {
  terminalSessionCleanup = handler;
}

export function registerTerminalSessionRotated(handler: ((user: User) => void) | null): void {
  terminalSessionRotated = handler;
}

export function isTerminalSessionRecoveryInFlight(): boolean {
  return terminalSessionRecoveryActive;
}

export function seedVerifiedFirebaseSession(user: User): void {
  const sessionKey = authSessionIdentityKey(user);
  if (!sessionKey) return;
  initialization = Promise.resolve(user);
  authVerification = { sessionKey, promise: Promise.resolve(user) };
}

function assertInitializationCurrent(generation: number): void {
  if (generation !== initializationGeneration) throw new SessionChangedError();
}

/** A deleted local identity must not reopen cached data while sign-out retries. */
export function getRestoredFirebaseUser(): User | null {
  const user = getAuth(getApp()).currentUser;
  return user?.uid === locallyDeletedUserId ? null : user;
}

type AppCheckMode = 'debug' | 'none' | 'playIntegrity';

function configuredAppCheckMode(): AppCheckMode {
  if (__DEV__) return 'debug';
  const configured = process.env.EXPO_PUBLIC_APP_CHECK_PROVIDER?.trim();
  if (configured === 'debug' || configured === 'none' || configured === 'playIntegrity') return configured;
  // A release with a missing or mistyped setting fails closed instead of
  // silently disabling production attestation.
  return 'playIntegrity';
}

async function currentOrAnonymousUser(): Promise<User> {
  const auth = getAuth(getApp());
  let current = auth.currentUser;
  if (current?.uid === locallyDeletedUserId) {
    // A confirmed remote deletion stays terminal even if the first native
    // sign-out failed. Retry local cleanup before returning an identity to any
    // caller, including the offline Notebook cache.
    await signOut(auth);
    current = auth.currentUser;
    if (current?.uid === locallyDeletedUserId) {
      throw Object.assign(new Error('Închiderea sesiunii locale trebuie reîncercată.'), { code: 'auth/local-sign-out-pending' });
    }
  }
  // Native Firebase persists the session and refreshes ID tokens when a
  // protected operation needs one. A forced token refresh here would turn
  // every cold start into an unnecessary network dependency.
  if (current) return current;
  const created = (await withDeadline(signInAnonymously(auth), AUTH_OPERATION_TIMEOUT_MS, 'Autentificarea anonimă a expirat.')).user;
  freshlyCreatedAnonymousUid = created.uid;
  return created;
}

function replaceTerminalFirebaseSession(expectedSessionKey: string, generation = initializationGeneration): Promise<User> {
  assertInitializationCurrent(generation);
  if (terminalReplacement?.sessionKey === expectedSessionKey && terminalReplacement.generation === generation) {
    return terminalReplacement.promise;
  }
  const promise = (async () => {
    const auth = getAuth(getApp());
    const active = auth.currentUser;
    const activeSessionKey = authSessionIdentityKey(active);

    // Another account transition won the race. Never sign that newer identity
    // out while recovering an older request.
    if (active && activeSessionKey !== expectedSessionKey) return active;

    // Clear stale auth singletons before signing out so a transient sign-out
    // or sign-in failure can never leave the deleted user cached.
    initialization = null;
    authVerification = null;
    terminalSessionRecoveryActive = true;
    try {
      if (active) await signOut(auth).catch(() => undefined);
      assertInitializationCurrent(generation);
      invalidateSessionOperations();
      try {
        terminalSessionCleanup?.();
      } catch {
        // Local cache wipe is best-effort during terminal auth rotation.
      }
      const replacement = (await withDeadline(
        signInAnonymously(auth),
        AUTH_OPERATION_TIMEOUT_MS,
        'Autentificarea anonimă a expirat.',
      )).user;
      assertInitializationCurrent(generation);
      const replacementKey = authSessionIdentityKey(replacement);
      initialization = Promise.resolve(replacement);
      authVerification = replacementKey ? { sessionKey: replacementKey, promise: Promise.resolve(replacement) } : null;
      try {
        terminalSessionRotated?.(replacement);
      } catch {
        // Context notification is best-effort.
      }
      return replacement;
    } finally {
      terminalSessionRecoveryActive = false;
    }
  })().finally(() => {
    if (terminalReplacement?.promise === promise) terminalReplacement = null;
  });
  terminalReplacement = { sessionKey: expectedSessionKey, generation, promise };
  return promise;
}

async function verifyServerAuthSession(user: User): Promise<User> {
  const generation = initializationGeneration;
  const sessionKey = authSessionIdentityKey(user);
  if (!sessionKey) return currentOrAnonymousUser();
  if (freshlyCreatedAnonymousUid && user.uid === freshlyCreatedAnonymousUid && user.isAnonymous) {
    freshlyCreatedAnonymousUid = null;
    authVerification = { sessionKey, promise: Promise.resolve(user) };
    return user;
  }
  if (authVerification?.sessionKey === sessionKey) return authVerification.promise;

  const promise = withDeadline(getIdToken(user, true), AUTH_OPERATION_TIMEOUT_MS, 'Verificarea sesiunii a expirat.')
    .then(() => {
      reportNetworkSuccess();
      assertInitializationCurrent(generation);
      const active = getAuth(getApp()).currentUser;
      return authSessionIdentityKey(active) === sessionKey ? user : currentOrAnonymousUser();
    })
    .catch((error: unknown) => {
      if (authVerification?.sessionKey === sessionKey) authVerification = null;
      assertInitializationCurrent(generation);
      if (isOfflineError(error)) {
        reportNetworkFailure(error);
      }
      if (!isTerminalAuthSessionError(error)) {
        // A temporary network / Play Services failure must not poison the
        // process-wide verification cache. The next protected request gets a
        // clean retry without forcing the user to restart the app.
        throw error;
      }
      return replaceTerminalFirebaseSession(sessionKey, generation);
    });
  authVerification = { sessionKey, promise };
  return promise;
}

/**
 * Identifies the locally visible authentication state, including an anonymous
 * account that was linked in place and therefore kept the same Firebase UID.
 * It is local cache metadata, never a server-side credential.
 */
export const firebaseUserSessionKey = authSessionIdentityKey;

function isJwt(token: string): boolean {
  return token.split('.').length === 3;
}

async function ensureAppCheckReady(appCheck: AppCheck): Promise<void> {
  const retryDelays = [0, 200, 600, 1_200];
  let lastError: unknown;

  for (const delay of retryDelays) {
    if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));

    try {
      const { token } = await withDeadline(
        getAppCheckToken(appCheck, delay > 0),
        APP_CHECK_ATTEMPT_TIMEOUT_MS,
        'Verificarea App Check a expirat.',
      );
      if (isJwt(token)) {
        reportNetworkSuccess();
        return;
      }
      lastError = new Error('Firebase App Check returned a malformed token.');
    } catch (error) {
      lastError = error;
      if (isOfflineError(error)) {
        reportNetworkFailure(error);
        throw createOfflineError();
      }
    }
  }

  if (isLikelyOffline() || isOfflineError(lastError)) {
    throw createOfflineError();
  }
  const error = new Error('Firebase App Check could not establish a verified session.', { cause: lastError });
  Object.assign(error, { code: 'app-check/not-ready' });
  throw error;
}

function ensureAppCheckInitialized(): AppCheck | null {
  const appCheckMode = configuredAppCheckMode();
  if (appCheckMode === 'none') return null;
  if (!appCheckInstance) {
    const app = getApp();
    const useDebugAppCheck = appCheckMode === 'debug';
    const sharedDebugToken = process.env.EXPO_PUBLIC_APP_CHECK_DEBUG_TOKEN?.trim();
    if (!__DEV__ && useDebugAppCheck && !sharedDebugToken) {
      throw new Error('Firebase App Check debug token is missing from the EAS build environment.');
    }
    const provider = new ReactNativeFirebaseAppCheckProvider();
    provider.configure({
      android: {
        provider: useDebugAppCheck ? 'debug' : 'playIntegrity',
        ...(useDebugAppCheck && sharedDebugToken ? { debugToken: sharedDebugToken } : {}),
      },
      apple: {
        provider: useDebugAppCheck ? 'debug' : 'appAttestWithDeviceCheckFallback',
        ...(useDebugAppCheck && sharedDebugToken ? { debugToken: sharedDebugToken } : {}),
      },
    });
    appCheckInstance = initializeAppCheck(app, { provider, isTokenAutoRefreshEnabled: true });
  }
  return appCheckInstance;
}

export function initializeFirebaseServices(): Promise<User> {
  if (initialization) return initialization;
  const generation = initializationGeneration;
  const operation = (async () => {
    ensureAppCheckInitialized();
    const user = await currentOrAnonymousUser();
    assertInitializationCurrent(generation);
    return user;
  })().catch((error) => {
    if (initialization === operation) initialization = null;
    throw error;
  });
  initialization = operation;
  return initialization;
}

export async function initializeVerifiedFirebaseServices(): Promise<User> {
  const generation = initializationGeneration;
  const appCheck = ensureAppCheckInitialized();
  // Overlap App Check attestation with Firebase session creation/restoration.
  if (appCheck && !appCheckVerification) {
    appCheckVerification = ensureAppCheckReady(appCheck).catch((error) => {
      appCheckVerification = null;
      throw error;
    });
  }
  const initializedUser = await initializeFirebaseServices();
  assertInitializationCurrent(generation);
  const verifiedUser = verifyServerAuthSession(initializedUser);
  if (!appCheck) return verifiedUser;
  const [user] = await Promise.all([verifiedUser, appCheckVerification!]);
  assertInitializationCurrent(generation);
  if (authSessionIdentityKey(getAuth(getApp()).currentUser) !== authSessionIdentityKey(user)) throw new SessionChangedError();
  return user;
}

/**
 * A deleted/disabled account can keep an already-issued ID token briefly. If
 * a callable rejects it, force-refresh the token and rotate only when Firebase
 * confirms that the identity is terminal. Returns the refreshed or replacement
 * user when the caller should safely retry once.
 */
export async function recoverFirebaseSessionAfterCallableFailure(
  error: unknown,
  expectedSessionKey: string,
): Promise<User | null> {
  if (!isUnauthenticatedCallableError(error)) return null;
  const active = getAuth(getApp()).currentUser;
  const generation = initializationGeneration;
  if (!active || authSessionIdentityKey(active) !== expectedSessionKey) return null;

  try {
    await withDeadline(getIdToken(active, true), AUTH_OPERATION_TIMEOUT_MS, 'Verificarea sesiunii a expirat.');
    assertInitializationCurrent(generation);
    return active;
  } catch (refreshError) {
    if (!isTerminalAuthSessionError(refreshError)) return null;
    return replaceTerminalFirebaseSession(expectedSessionKey, generation);
  }
}

/** Clears cached auth session state while keeping verified App Check attestation intact. */
export function resetFirebaseAuthState() {
  initializationGeneration += 1;
  initialization = null;
  authVerification = null;
  terminalReplacement = null;
  freshlyCreatedAnonymousUid = null;
}

export function resetFirebaseInitialization() {
  resetFirebaseAuthState();
  appCheckVerification = null;
}

export function markFirebaseUserDeleted(uid: string): void {
  locallyDeletedUserId = uid;
  resetFirebaseInitialization();
}
