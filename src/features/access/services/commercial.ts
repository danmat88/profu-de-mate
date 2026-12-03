import { getApp } from '@react-native-firebase/app';
import {
  getAuth,
  getIdToken,
  GoogleAuthProvider,
  linkWithCredential,
  onIdTokenChanged,
  reauthenticateWithCredential,
  signOut,
  signInWithCredential,
  type User,
} from '@react-native-firebase/auth';
import { getFunctions, httpsCallable } from '@react-native-firebase/functions';
import * as SecureStore from 'expo-secure-store';
import type { CommercialAccess } from '../../../shared/types';
import { clearCachedCommercialAccess, writeCachedCommercialAccess } from './commercialAccessCache';
import {
  createOfflineError,
  isLikelyOffline,
  isOfflineError,
  probeConnectivity,
  reportNetworkFailure,
  reportNetworkSuccess,
} from '../../../shared/services/connectivity';
import { createWelcomeIntegrityProof } from '../../../shared/services/deviceIntegrity';
import {
  firebaseUserSessionKey,
  initializeVerifiedFirebaseServices,
  recoverFirebaseSessionAfterCallableFailure,
  resetFirebaseAuthState,
  resetFirebaseInitialization,
  seedVerifiedFirebaseSession,
} from '../../../shared/services/firebase';
import { getInstallationToken } from '../../../shared/services/installationIdentity';
import { clearFavoriteLessonsCache } from '../../lessons/services/lessons';
import { clearExamLocalState } from '../../exams/services/examStorage';
import { clearPracticeLocalState } from '../../practice/services/practiceStorage';
import { clearStudyLocalState } from '../../study/services/studyStorage';
import {
  flushStudyProgressSync,
  refreshStudyProgressFromCloud,
  stopStudyProgressSync,
} from '../../study/services/studySync';
import { initializePurchases, resetPurchasesForSignedOutUser } from './purchases';
import { recordDiagnosticError } from '../../../shared/services/diagnostics';
import { discardPendingAnalysis } from '../../analysis/services/pendingAnalysis';
import { clearMathDrafts } from '../../math/services/mathDraft';
import {
  type ActiveSession,
  assertSessionActive,
  captureSession,
  currentSessionGeneration,
  invalidateSessionOperations,
  SessionChangedError,
} from '../../../shared/services/sessionGuard';
import { isGoogleSignInCancelledError } from './googleAuthErrors';

type PrepareMergeResponse = { ticket: string };
type CompleteMergeResponse = { merged: true; copiedLessons: number };
type PendingMerge = { ticket: string; sourceUserId: string; targetUserId?: string; createdAt: number };
type GuestMergePrep = { sourceUser: User; sourceSession: ActiveSession; pending: PendingMerge | null };

let googleConfigured = false;
let playServicesVerified = false;
let googleSigninModulePromise: Promise<typeof import('react-native-nitro-google-signin')> | null = null;
let googleSignOutInFlight: Promise<void> | null = null;
let mergeResume: { userId: string; promise: Promise<void> } | null = null;
let cachedPendingMerges: PendingMerge[] | null = null;
let accessRequest: { sessionKey: string | null; generation: number; promise: Promise<CommercialAccess> } | null = null;
const PENDING_MERGES_KEY = 'commercial.pending-google-merges.v2';
const LEGACY_PENDING_MERGE_KEY = 'commercial.pending-google-merge.v1';
const MERGE_TICKET_CLIENT_LIFETIME_MS = 6 * 24 * 60 * 60 * 1000;
const INLINE_MERGE_WAIT_MS = 3_500;
const MAX_PENDING_MERGES = 5;

export function resetCommercialAccessRequest(): void {
  accessRequest = null;
}

export class CommercialGateError extends Error {
  readonly reason: string;
  readonly access: CommercialAccess | null;

  constructor(message: string, reason: string, access: CommercialAccess | null = null) {
    super(message);
    this.name = 'CommercialGateError';
    this.reason = reason;
    this.access = access;
  }
}

export class StaleCommercialSessionError extends Error {
  readonly code = 'commercial/stale-session';

  constructor() {
    super('Commercial access was returned for an authentication state that is no longer active.');
    this.name = 'StaleCommercialSessionError';
  }
}

function functionsInstance() {
  return getFunctions(getApp(), 'europe-west1');
}

function googleSigninModule() {
  if (!googleSigninModulePromise) {
    googleSigninModulePromise = import('react-native-nitro-google-signin').catch((error) => {
      googleSigninModulePromise = null;
      throw error;
    });
  }
  return googleSigninModulePromise;
}

function validPendingMerge(value: unknown): value is PendingMerge {
  if (!value || typeof value !== 'object') return false;
  const data = value as Partial<PendingMerge>;
  return typeof data.ticket === 'string'
    && /^[a-f0-9-]{36}$/i.test(data.ticket)
    && typeof data.sourceUserId === 'string'
    && data.sourceUserId.length >= 1
    && data.sourceUserId.length <= 128
    && !data.sourceUserId.includes('/')
    && (data.targetUserId === undefined || (
      typeof data.targetUserId === 'string'
      && data.targetUserId.length >= 1
      && data.targetUserId.length <= 128
      && !data.targetUserId.includes('/')
    ))
    && typeof data.createdAt === 'number'
    && Number.isSafeInteger(data.createdAt);
}

function uniquePendingMerges(values: readonly PendingMerge[]): PendingMerge[] {
  const tickets = new Set<string>();
  const sources = new Set<string>();
  return values.filter((value) => {
    if (tickets.has(value.ticket) || sources.has(value.sourceUserId)) return false;
    tickets.add(value.ticket);
    sources.add(value.sourceUserId);
    return true;
  });
}

function filterActivePendingMerges(values: readonly PendingMerge[], now = Date.now()): PendingMerge[] {
  return uniquePendingMerges(values.filter((value): value is PendingMerge => (
    validPendingMerge(value)
    && value.createdAt <= now + 5 * 60 * 1000
    && (value.targetUserId !== undefined || now - value.createdAt <= MERGE_TICKET_CLIENT_LIFETIME_MS)
  )));
}

async function readPendingMerges(): Promise<PendingMerge[]> {
  try {
    if (cachedPendingMerges !== null) {
      const filtered = filterActivePendingMerges(cachedPendingMerges);
      if (filtered.length !== cachedPendingMerges.length) {
        cachedPendingMerges = filtered;
        if (filtered.length > 0) void SecureStore.setItemAsync(PENDING_MERGES_KEY, JSON.stringify(filtered)).catch(() => undefined);
        else void SecureStore.deleteItemAsync(PENDING_MERGES_KEY).catch(() => undefined);
      }
      return filtered;
    }
    const storage = SecureStore;
    const [raw, legacyRaw] = await Promise.all([
      storage.getItemAsync(PENDING_MERGES_KEY),
      storage.getItemAsync(LEGACY_PENDING_MERGE_KEY),
    ]);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    const legacy: unknown = legacyRaw ? JSON.parse(legacyRaw) : null;
    const candidates = [
      ...(Array.isArray(parsed) ? parsed : []),
      ...(validPendingMerge(legacy) ? [legacy] : []),
    ];
    const pending = filterActivePendingMerges(candidates);
    const serialized = pending.length > 0 ? JSON.stringify(pending) : null;
    if (serialized !== raw) {
      if (serialized !== null) await storage.setItemAsync(PENDING_MERGES_KEY, serialized);
      else if (raw !== null) await storage.deleteItemAsync(PENDING_MERGES_KEY);
    }
    if (legacyRaw !== null) await storage.deleteItemAsync(LEGACY_PENDING_MERGE_KEY);
    cachedPendingMerges = pending;
    return pending;
  } catch {
    return [];
  }
}

async function writePendingMerges(values: readonly PendingMerge[]): Promise<void> {
  const pending = uniquePendingMerges(values);
  if (pending.length > MAX_PENDING_MERGES) {
    throw new Error('Mai multe conectări așteaptă recuperarea lecțiilor. Contactează suportul înainte să adaugi un alt cont pe acest dispozitiv.');
  }
  try {
    const storage = SecureStore;
    if (pending.length > 0) await storage.setItemAsync(PENDING_MERGES_KEY, JSON.stringify(pending));
    else if (cachedPendingMerges === null || cachedPendingMerges.length > 0) {
      await storage.deleteItemAsync(PENDING_MERGES_KEY);
    }
    cachedPendingMerges = pending;
  } catch {
    throw new Error('Conectarea sigură cu Google nu este disponibilă temporar pe acest dispozitiv. Încearcă să repornești aplicația.');
  }
}

export async function removePendingGoogleMergesForUser(userId: string): Promise<void> {
  const pending = await readPendingMerges();
  await writePendingMerges(pending.filter((merge) => (
    merge.targetUserId !== undefined && merge.targetUserId !== userId
  )));
}

export async function pendingGoogleMergeTickets(userId: string): Promise<string[]> {
  return (await readPendingMerges())
    .filter((pending) => pending.targetUserId === undefined || pending.targetUserId === userId)
    .map((pending) => pending.ticket);
}

function terminalMergeError(error: unknown): boolean {
  const code = error && typeof error === 'object' ? (error as { code?: unknown }).code : undefined;
  const details = error && typeof error === 'object' ? (error as { details?: unknown }).details : undefined;
  const mergeReason = details && typeof details === 'object'
    ? (details as { mergeReason?: unknown }).mergeReason
    : undefined;
  // Never treat generic `functions/deadline-exceeded` as terminal: client and
  // server network timeouts share that code, while an expired merge ticket is
  // explicitly tagged by the backend (`mergeReason: 'ticket_expired'`).
  if (code === 'functions/deadline-exceeded') {
    return mergeReason === 'ticket_expired';
  }
  return code === 'functions/permission-denied'
    || code === 'functions/failed-precondition'
    || code === 'functions/invalid-argument'
    || code === 'functions/not-found';
}

async function waitBriefly(promise: Promise<void>, timeoutMs: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      promise,
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function resumePendingMergeWithoutBlocking(user: User): Promise<void> {
  try {
    await completePendingMerges(user);
  } catch (error) {
    // Authentication already succeeded. Keep transient handoffs in secure
    // storage and retry them on the next access/foreground instead of making
    // the signed-in app unusable or claiming that sign-in failed.
    recordDiagnosticError('google_account_merge', error);
  }
}

async function completePendingMerges(user: User): Promise<void> {
  if (!isGoogleFirebaseUser(user)) return;
  const session = captureSession(user.uid);
  if (mergeResume) {
    if (mergeResume.userId === user.uid) return mergeResume.promise;
    await mergeResume.promise.catch(() => undefined);
    assertSessionActive(session);
  }
  const promise = (async () => {
    const pendingMerges = await readPendingMerges();
    assertSessionActive(session);
    if (pendingMerges.length === 0) return;
    // Bind every legacy/unbound handoff to the first Google identity that can
    // actually complete it. On a shared device, a later account must never
    // inherit a previous person's pending notebook.
    const needsBinding = pendingMerges.some((pending) => !pending.targetUserId);
    const boundMerges = needsBinding
      ? pendingMerges.map((pending) => (pending.targetUserId ? pending : { ...pending, targetUserId: user.uid }))
      : pendingMerges;
    if (needsBinding) await writePendingMerges(boundMerges);
    const ownedMerges = boundMerges.filter((merge) => merge.targetUserId === user.uid);
    if (ownedMerges.length === 0) return;
    const installationToken = await getInstallationToken();
    assertSessionActive(session);
    const complete = httpsCallable<{ ticket: string; installationToken: string }, CompleteMergeResponse>(functionsInstance(), 'completeAccountMergeWithGoogle', { timeout: 120_000 });
    const remaining = [...boundMerges];
    let firstError: unknown;
    for (const pending of ownedMerges) {
      try {
        assertSessionActive(session);
        await complete({ ticket: pending.ticket, installationToken });
        assertSessionActive(session);
        const idx = remaining.findIndex((value) => value.ticket === pending.ticket);
        if (idx >= 0) remaining.splice(idx, 1);
        clearFavoriteLessonsCache({ preserveActiveSession: true });
        refreshStudyProgressFromCloud();
      } catch (error) {
        if (terminalMergeError(error)) {
          const idx = remaining.findIndex((value) => value.ticket === pending.ticket);
          if (idx >= 0) remaining.splice(idx, 1);
        } else if (firstError === undefined) {
          firstError = error;
        }
      }
    }
    assertSessionActive(session);
    if (remaining.length !== boundMerges.length) await writePendingMerges(remaining);
    if (firstError !== undefined) throw firstError;
  })().finally(() => {
    if (mergeResume?.promise === promise) mergeResume = null;
  });
  mergeResume = { userId: user.uid, promise };
  return promise;
}

async function configureGoogle(): Promise<void> {
  if (googleConfigured) return;
  const webClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID?.trim();
  if (!webClientId) throw new Error('Conectarea cu Google nu este disponibilă momentan.');
  const { GoogleOneTapSignIn } = await googleSigninModule();
  GoogleOneTapSignIn.configure({
    webClientId,
    offlineAccess: false,
    autoSelectOnSignIn: false,
  });
  googleConfigured = true;
}

/**
 * Preloads and configures Android Credential Manager and silently verifies
 * Google Play Services in the background so tapping Google sign-in
 * opens the native account chooser on the first tick with zero cold-init stall.
 */
export async function prewarmGoogleSignIn(): Promise<void> {
  try {
    await configureGoogle();
    if (playServicesVerified) return;
    const { GoogleOneTapSignIn } = await googleSigninModule();
    if (typeof GoogleOneTapSignIn.checkPlayServices === 'function') {
      await GoogleOneTapSignIn.checkPlayServices(false);
      playServicesVerified = true;
    }
  } catch {
    // Silent best-effort prewarm; real errors surface with resolution UI on tap.
  }
}

async function requestCommercialAccess(allowSessionRecovery: boolean): Promise<CommercialAccess> {
  const startedAt = Date.now();
  // Installation storage does not depend on authentication. Resolve both in
  // parallel; this module is part of the initial bundle rather than a second
  // Metro download in the middle of startup.
  const [user, installationToken] = await Promise.all([initializeVerifiedFirebaseServices(), getInstallationToken()]);
  const sessionReadyAt = Date.now();
  const requestedSessionKey = firebaseUserSessionKey(user);
  if (!requestedSessionKey) throw new StaleCommercialSessionError();
  if (accessRequest && accessRequest.sessionKey === null) {
    accessRequest.sessionKey = requestedSessionKey;
  }
  const session = captureSession(user.uid);
  if (isGoogleFirebaseUser(user)) {
    await waitBriefly(resumePendingMergeWithoutBlocking(user), INLINE_MERGE_WAIT_MS);
  }
  const requestStartedAt = Date.now();
  assertSessionActive(session);
  const callable = httpsCallable<{ installationToken: string }, CommercialAccess>(functionsInstance(), 'getCommercialAccess', { timeout: 12_000 });
  let access: CommercialAccess;
  try {
    access = (await callable({ installationToken })).data;
  } catch (error) {
    const replacement = allowSessionRecovery
      ? await recoverFirebaseSessionAfterCallableFailure(error, requestedSessionKey)
      : null;
    if (replacement) return requestCommercialAccess(false);
    reportNetworkFailure(error);
    throw error;
  }
  reportNetworkSuccess();
  const activeSessionKey = firebaseUserSessionKey(getAuth(getApp()).currentUser);
  const responseAt = Date.now();
  if (activeSessionKey !== requestedSessionKey) throw new StaleCommercialSessionError();
  assertSessionActive(session);
  void writeCachedCommercialAccess(access, requestedSessionKey).catch(() => undefined);
  if (access.identity === 'google') {
    void initializePurchases(access.purchaseUserId, session).catch((error) => {
      recordDiagnosticError('purchases_identity', error);
      return false;
    });
  }
  assertSessionActive(session);
  if (__DEV__) console.info('[access:ready]', {
    session: sessionReadyAt - startedAt,
    merge: requestStartedAt - sessionReadyAt,
    request: responseAt - requestStartedAt,
    persistence: Date.now() - responseAt,
    total: Date.now() - startedAt,
  });
  return access;
}

export function getCommercialAccess(): Promise<CommercialAccess> {
  const sessionKey = firebaseUserSessionKey(getAuth(getApp()).currentUser);
  const generation = currentSessionGeneration();
  if (accessRequest?.sessionKey === sessionKey && accessRequest.generation === generation) {
    return accessRequest.promise;
  }
  const promise = requestCommercialAccess(true).finally(() => {
    if (accessRequest?.promise === promise) accessRequest = null;
  });
  accessRequest = { sessionKey, generation, promise };
  return promise;
}

function detailsFromError(error: unknown): { reason: string; access: CommercialAccess | null } | null {
  if (!error || typeof error !== 'object') return null;
  const details = (error as { details?: unknown }).details;
  if (!details || typeof details !== 'object') return null;
  const reason = (details as { commercialReason?: unknown }).commercialReason;
  const access = (details as { access?: unknown }).access;
  return typeof reason === 'string'
    ? { reason, access: access && typeof access === 'object' ? access as CommercialAccess : null }
    : null;
}

export function isTemporaryCommercialLimit(reason: string): boolean {
  return reason === 'burst_limited' || reason === 'service_capacity';
}

function fallbackCommercialGateMessage(reason: string): string {
  switch (reason) {
    case 'guest_exhausted':
    case 'free_daily_exhausted':
    case 'premium_daily_exhausted':
    case 'max_daily_exhausted':
      return 'Ai ajuns la limita de acțiuni AI pentru azi.';
    case 'burst_limited':
      return 'Prea multe cereri într-un timp scurt. Așteaptă câteva momente și încearcă din nou.';
    case 'service_capacity':
      return 'Profu’ procesează foarte multe cereri acum. Încearcă din nou peste câteva momente.';
    case 'device_verification_unavailable':
      return 'Nu am putut verifica dispozitivul momentan. Conectează-te cu Google pentru accesul gratuit zilnic.';
    default:
      return 'Accesul pentru această acțiune AI nu este disponibil momentan.';
  }
}

export function commercialGateFromError(error: unknown): CommercialGateError | null {
  if (error instanceof CommercialGateError) return error;
  const parsed = detailsFromError(error);
  if (!parsed) return null;
  const rawMessage = error && typeof error === 'object' && typeof (error as { message?: unknown }).message === 'string'
    ? (error as { message: string }).message.replace(/^\[[^\]]+\]\s*/, '').trim()
    : '';
  // Guard against raw uppercase Firebase/gRPC codes or untranslated English strings.
  const looksLikeRawSdkCode = !rawMessage
    || /^[A-Z0-9_\s-]+$/.test(rawMessage)
    || /\b(resource exhausted|permission denied|unauthenticated|failed precondition|deadline exceeded|unavailable)\b/i.test(rawMessage);
  const message = looksLikeRawSdkCode ? fallbackCommercialGateMessage(parsed.reason) : rawMessage;
  return new CommercialGateError(message, parsed.reason, parsed.access);
}

export async function preflightAnalysisAccess(requestId: string): Promise<CommercialAccess> {
  if (isLikelyOffline()) {
    const onlineNow = await probeConnectivity({ force: true, timeoutMs: 1_800 });
    if (!onlineNow) throw createOfflineError();
  }
  const session = captureSession();
  let access = await getCommercialAccess();
  assertSessionActive(session);
  if (!access.canAnalyze) throw new CommercialGateError('Nu mai ai probleme disponibile momentan.', access.reason, access);
  if (access.deviceRecall.shouldVerify) {
    const user = await initializeVerifiedFirebaseServices();
    const installationToken = await getInstallationToken();
    let proof: Awaited<ReturnType<typeof createWelcomeIntegrityProof>>;
    try {
      proof = await createWelcomeIntegrityProof(user.uid, requestId);
    } catch (proofError) {
      if (isOfflineError(proofError) || isLikelyOffline()) {
        reportNetworkFailure(proofError);
        throw createOfflineError();
      }
      throw new CommercialGateError(
        'Nu am putut verifica în siguranță problemele de bun-venit. Conectează-te cu Google pentru accesul gratuit zilnic.',
        'device_verification_unavailable',
        access,
      );
    }
    const claim = httpsCallable<typeof proof & { requestId: string; installationToken: string }, { verified: boolean }>(functionsInstance(), 'claimGuestWelcome', { timeout: 30_000 });
    try {
      assertSessionActive(session);
      await claim({ requestId, installationToken, ...proof });
      assertSessionActive(session);
    } catch (error) {
      const gate = commercialGateFromError(error);
      if (gate) throw gate;
      throw error;
    }
    access = await getCommercialAccess();
  }
  assertSessionActive(session);
  return access;
}

function isCredentialCollision(error: unknown): boolean {
  const code = error && typeof error === 'object' ? (error as { code?: unknown }).code : undefined;
  return code === 'auth/credential-already-in-use' || code === 'auth/account-exists-with-different-credential';
}

function isGoogleFirebaseUser(user: User | null | undefined): boolean {
  return Boolean(
    user
    && !user.isAnonymous
    && user.providerData.some((provider) => provider.providerId === 'google.com'),
  );
}

export function isCurrentUserGoogle(): boolean {
  try {
    return isGoogleFirebaseUser(getAuth(getApp()).currentUser);
  } catch {
    return false;
  }
}

/**
 * React Native Firebase resolves linkWithCredential / signInWithCredential
 * slightly before its native auth_state_changed bridge event updates
 * auth.currentUser. Wait briefly for auth.currentUser to catch up so follow-up
 * session checks and commercial refreshes see the newly signed-in Google user
 * instead of tripping a false SessionChangedError.
 */
async function waitForFirebaseCurrentUser(
  expectedUid: string,
  expectGoogle: boolean,
  timeoutMs = 1_500,
): Promise<User | null> {
  const auth = getAuth(getApp());
  const matches = (candidate: User | null | undefined): candidate is User => Boolean(
    candidate
    && candidate.uid === expectedUid
    && (!expectGoogle || isGoogleFirebaseUser(candidate)),
  );
  if (matches(auth.currentUser)) return auth.currentUser;
  if (typeof onIdTokenChanged !== 'function') return auth.currentUser ?? null;

  return new Promise<User | null>((resolve) => {
    let settled = false;
    let unsubscribe: (() => void) | undefined;
    let unsubscribePending = false;
    const finish = (resolvedUser: User | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (unsubscribe) unsubscribe();
      else unsubscribePending = true;
      resolve(resolvedUser);
    };
    const timer = setTimeout(() => {
      finish(matches(auth.currentUser) ? auth.currentUser : null);
    }, timeoutMs);
    unsubscribe = onIdTokenChanged(auth, (user) => {
      if (matches(user)) finish(user);
    });
    if (unsubscribePending) unsubscribe();
    else if (matches(auth.currentUser)) finish(auth.currentUser);
  });
}

async function promptGoogleIdToken(): Promise<string | null> {
  if (googleSignOutInFlight) {
    await waitBriefly(googleSignOutInFlight, 1_500);
  }
  await configureGoogle();
  const {
    GoogleOneTapSignIn,
    isCancelledResponse,
    isNoSavedCredentialFoundResponse,
    isSuccessResponse,
  } = await googleSigninModule();
  if (!playServicesVerified) {
    await GoogleOneTapSignIn.checkPlayServices(true);
    playServicesVerified = true;
  }
  let response;
  try {
    // On an explicit button tap, open Android's GetSignInWithGoogleOption
    // account chooser immediately instead of cascading through One-Tap
    // authorized-only lookups that waste seconds on fresh installs or cooldowns.
    response = typeof GoogleOneTapSignIn.presentExplicitSignIn === 'function'
      ? await GoogleOneTapSignIn.presentExplicitSignIn()
      : await GoogleOneTapSignIn.signIn();
    if (
      isNoSavedCredentialFoundResponse(response)
      && typeof GoogleOneTapSignIn.createAccount === 'function'
    ) {
      response = await GoogleOneTapSignIn.createAccount();
    }
  } catch (error) {
    if (isGoogleSignInCancelledError(error)) return null;
    playServicesVerified = false;
    throw error;
  }
  if (isCancelledResponse(response)) {
    return null;
  }
  if (!isSuccessResponse(response) || !response.data.idToken) {
    throw new Error('Google nu a furnizat un token de conectare.');
  }
  return response.data.idToken;
}

async function prepareGuestMergeContext(startGeneration: number): Promise<GuestMergePrep> {
  if (currentSessionGeneration() !== startGeneration) {
    throw new SessionChangedError();
  }
  const sourceUser = await initializeVerifiedFirebaseServices();
  if (currentSessionGeneration() !== startGeneration) {
    throw new SessionChangedError();
  }
  const sourceSession = captureSession(sourceUser.uid);
  if (isGoogleFirebaseUser(sourceUser)) {
    return { sourceUser, sourceSession, pending: null };
  }

  // Overlap SecureStore reads, installation token lookup, and best-effort guest
  // study flush while the user is choosing their Google account.
  const [pendingMerges, installationToken] = await Promise.all([
    readPendingMerges(),
    getInstallationToken(),
    flushStudyProgressSync(800),
  ]);
  assertSessionActive(sourceSession);

  let pending = pendingMerges.find((value) => value.sourceUserId === sourceUser.uid) ?? null;
  if (!pending) {
    const prepare = httpsCallable<{ installationToken: string }, PrepareMergeResponse>(
      functionsInstance(),
      'prepareAccountMerge',
      { timeout: 30_000 },
    );
    assertSessionActive(sourceSession);
    const { data: merge } = await prepare({ installationToken });
    assertSessionActive(sourceSession);
    pending = { ticket: merge.ticket, sourceUserId: sourceUser.uid, createdAt: Date.now() };
    await writePendingMerges([...pendingMerges, pending]);
  }

  return { sourceUser, sourceSession, pending };
}

export async function connectWithGoogle(): Promise<User | null> {
  const startGeneration = currentSessionGeneration();
  const existingUser = getAuth(getApp()).currentUser;
  if (existingUser && isGoogleFirebaseUser(existingUser)) {
    await resumePendingMergeWithoutBlocking(existingUser);
    return existingUser;
  }

  // Open the native Google account picker immediately while preparing the
  // server-side guest merge ticket in parallel. The server ticket is always
  // awaited before Firebase Auth switches credentials, preserving 100% data
  // integrity while hiding backend cold starts behind account selection.
  const mergePrepPromise = prepareGuestMergeContext(startGeneration);
  // Prevent unhandled rejection noise if the user cancels before prep settles.
  mergePrepPromise.catch(() => undefined);

  const idToken = await promptGoogleIdToken();
  if (!idToken) return null;

  const { sourceUser, sourceSession, pending } = await mergePrepPromise;
  if (isGoogleFirebaseUser(sourceUser)) {
    await resumePendingMergeWithoutBlocking(sourceUser);
    return sourceUser;
  }
  if (!pending) {
    throw new Error('Conectarea sigură cu Google nu este disponibilă temporar. Încearcă din nou.');
  }

  const credential = GoogleAuthProvider.credential(idToken);
  assertSessionActive(sourceSession);
  // Final bounded flush in case anything was queued after prep started (no-op when clean).
  await flushStudyProgressSync(400);
  assertSessionActive(sourceSession);
  const auth = getAuth(getApp());
  let targetUser: User;
  let needsMerge = false;
  try {
    targetUser = (await linkWithCredential(sourceUser, credential)).user;
    needsMerge = true;
  } catch (error) {
    if (!isCredentialCollision(error)) throw error;
    assertSessionActive(sourceSession);
    targetUser = (await signInWithCredential(auth, credential)).user;
    needsMerge = true;
  }

  // Firebase Auth has now committed the Google identity. Keep post-auth
  // housekeeping resilient against native currentUser bridge lag and transient
  // Activity-resume network hiccups so a succeeded login never reports failure.
  const postAuthGeneration = currentSessionGeneration();
  if (typeof resetFirebaseAuthState === 'function') resetFirebaseAuthState();
  else resetFirebaseInitialization();
  stopStudyProgressSync();
  clearFavoriteLessonsCache();
  if (sourceUser.uid !== targetUser.uid) {
    // Switching from a guest UID to an existing Google UID: flush already ran
    // above, so clear guest-only local files (including track choice and exam
    // draft) before the Google account hydrates from its authoritative cloud
    // progress and backend-merged records.
    clearStudyLocalState();
    clearPracticeLocalState();
    clearExamLocalState();
    discardPendingAnalysis();
    clearMathDrafts();
  }
  await writePendingMerges((await readPendingMerges()).map((merge) => (
    merge.ticket === pending.ticket ? { ...merge, targetUserId: targetUser.uid } : merge
  ))).catch((error) => recordDiagnosticError('google_account_merge', error));

  const syncedUser = await waitForFirebaseCurrentUser(targetUser.uid, true) ?? targetUser;
  if (currentSessionGeneration() !== postAuthGeneration) {
    throw new SessionChangedError();
  }

  let tokenRefreshed = false;
  await getIdToken(syncedUser, true)
    .then(() => { tokenRefreshed = true; })
    .catch((error) => {
      recordDiagnosticError('google_connect', error);
    });
  if (currentSessionGeneration() !== postAuthGeneration) {
    throw new SessionChangedError();
  }
  if (tokenRefreshed && typeof seedVerifiedFirebaseSession === 'function') {
    seedVerifiedFirebaseSession(syncedUser);
  }
  if (needsMerge) {
    await waitBriefly(resumePendingMergeWithoutBlocking(syncedUser), INLINE_MERGE_WAIT_MS);
  }
  return syncedUser;
}

async function googleCredentialFromPrompt(): Promise<ReturnType<typeof GoogleAuthProvider.credential> | null> {
  const idToken = await promptGoogleIdToken();
  if (!idToken) return null;
  return GoogleAuthProvider.credential(idToken);
}

export async function confirmGoogleIdentityForDeletion(): Promise<boolean> {
  const user = await initializeVerifiedFirebaseServices();
  const hasGoogle = user.providerData.some((provider) => provider.providerId === 'google.com');
  if (user.isAnonymous || !hasGoogle) return true;
  const credential = await googleCredentialFromPrompt();
  if (!credential) return false;
  await reauthenticateWithCredential(user, credential);
  await getIdToken(user, true);
  return true;
}

export async function disconnectGoogleAccount(): Promise<User | null> {
  const app = getApp();
  const current = getAuth(app).currentUser;
  if (current?.isAnonymous) return current;
  // Best-effort bounded flush so any favorite formula, track choice, or
  // practice answer made right before logout reaches the Google account
  // without ever blocking offline sign-out.
  await flushStudyProgressSync(1_200);
  invalidateSessionOperations();
  stopStudyProgressSync();
  clearStudyLocalState();
  clearPracticeLocalState();
  clearExamLocalState();
  clearFavoriteLessonsCache();
  discardPendingAnalysis();
  clearMathDrafts();
  resetFirebaseInitialization();
  // Firebase sign-out is the authoritative local boundary. Clear cached access
  // cleanly before returning so a late SecureStore delete never wipes the next
  // guest session snapshot.
  await Promise.all([
    signOut(getAuth(app)),
    clearCachedCommercialAccess().catch(() => undefined),
  ]);
  // Native provider cleanup may wait for a network-dependent SDK operation;
  // it must never delay completion of local Firebase sign-out. Track the
  // Google sign-out promise so an immediate re-login waits briefly instead of
  // racing clearCredentialState().
  const googleSignOut = googleSigninModule()
    .then(({ GoogleOneTapSignIn }) => GoogleOneTapSignIn.signOut())
    .then(() => undefined, () => undefined);
  googleSignOutInFlight = googleSignOut.finally(() => {
    if (googleSignOutInFlight === googleSignOut) googleSignOutInFlight = null;
  });
  void Promise.allSettled([
    googleSignOutInFlight,
    resetPurchasesForSignedOutUser(),
  ]);
  resetFirebaseInitialization();
  // Guest creation may need a network connection, so the context performs it
  // as a recoverable refresh instead of keeping the logout button blocked.
  return null;
}
