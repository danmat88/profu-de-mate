import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
  friendlyGoogleConnectError,
  isGoogleSignInCancelledError,
} from '../../src/features/access/services/googleAuthErrors.ts';
import { serviceLoader } from '../helpers/loadService.mts';

type MockUser = {
  uid: string;
  isAnonymous: boolean;
  providerData: { providerId: string }[];
};

function createGoogleConnectHarness(options: {
  collision?: boolean;
  lagAuthUpdateMs?: number;
  failPostAuthTokenRefresh?: boolean;
  throwCancelled?: boolean;
  returnCancelled?: boolean;
  prepareMerge?: () => Promise<{ data: { ticket: string } }>;
  onExplicitSignIn?: () => Promise<{ type: string; data: { idToken: string } | null }>;
} = {}) {
  const anonUser: MockUser = { uid: 'anon-1', isAnonymous: true, providerData: [] };
  const linkedSameUidUser: MockUser = {
    uid: 'anon-1',
    isAnonymous: false,
    providerData: [{ providerId: 'google.com' }],
  };
  const existingGoogleUser: MockUser = {
    uid: 'google-99',
    isAnonymous: false,
    providerData: [{ providerId: 'google.com' }],
  };
  const authState: { currentUser: MockUser | null } = { currentUser: anonUser };
  const listeners = new Set<(user: MockUser | null) => void>();
  const disk = new Map<string, string>();
  const diagnosticContexts: string[] = [];
  const events: string[] = [];
  let mergeCompletedCount = 0;

  const scheduleAuthCommit = (nextUser: MockUser) => {
    const commit = () => {
      authState.currentUser = nextUser;
      listeners.forEach((listener) => listener(nextUser));
    };
    if (options.lagAuthUpdateMs && options.lagAuthUpdateMs > 0) {
      setTimeout(commit, options.lagAuthUpdateMs);
    } else {
      commit();
    }
  };

  const load = serviceLoader({
    '@react-native-firebase/app': { getApp: () => ({}) },
    '@react-native-firebase/auth': {
      getAuth: () => authState,
      GoogleAuthProvider: { credential: (token: string) => ({ token }) },
      onIdTokenChanged: (_auth: unknown, cb: (user: MockUser | null) => void) => {
        listeners.add(cb);
        return () => listeners.delete(cb);
      },
      linkWithCredential: async () => {
        events.push('linkWithCredential');
        if (options.collision) {
          throw Object.assign(new Error('in use'), { code: 'auth/credential-already-in-use' });
        }
        // Simulate Android native bridge lag: linkWithCredential resolves BEFORE
        // auth.currentUser flips from anonymous to identified.
        scheduleAuthCommit(linkedSameUidUser);
        return { user: linkedSameUidUser };
      },
      signInWithCredential: async () => {
        events.push('signInWithCredential');
        scheduleAuthCommit(existingGoogleUser);
        return { user: existingGoogleUser };
      },
      getIdToken: async () => {
        if (options.failPostAuthTokenRefresh) {
          throw Object.assign(new Error('network blip'), { code: 'auth/network-request-failed' });
        }
        return 'fresh-token';
      },
      reauthenticateWithCredential: async () => ({}),
      signOut: async () => { authState.currentUser = null; },
    },
    '@react-native-firebase/functions': {
      getFunctions: () => ({}),
      httpsCallable: (_f: unknown, name: string) => async () => {
        if (name === 'prepareAccountMerge') {
          events.push('prepareAccountMerge:start');
          const res = options.prepareMerge
            ? await options.prepareMerge()
            : { data: { ticket: '12345678-1234-1234-1234-123456789abc' } };
          events.push('prepareAccountMerge:end');
          return res;
        }
        if (name === 'completeAccountMergeWithGoogle') {
          mergeCompletedCount += 1;
          return { data: { merged: true, copiedLessons: 1 } };
        }
        return { data: {} };
      },
    },
    'expo-secure-store': {
      getItemAsync: async (key: string) => disk.get(key) ?? null,
      setItemAsync: async (key: string, value: string) => { disk.set(key, value); },
      deleteItemAsync: async (key: string) => { disk.delete(key); },
    },
    'react-native-nitro-google-signin': {
      GoogleOneTapSignIn: {
        configure() { events.push('configure'); },
        checkPlayServices: async (showDialog = true) => { events.push(`checkPlayServices:${showDialog}`); },
        signIn: async () => {
          events.push('signIn');
          return { type: 'cancelled', data: null };
        },
        createAccount: async () => {
          events.push('createAccount');
          return { type: 'cancelled', data: null };
        },
        presentExplicitSignIn: async () => {
          events.push('presentExplicitSignIn');
          if (options.onExplicitSignIn) return options.onExplicitSignIn();
          if (options.throwCancelled) {
            throw Object.assign(new Error('User cancelled'), { code: 'SIGN_IN_CANCELLED' });
          }
          if (options.returnCancelled) {
            return { type: 'cancelled', data: null };
          }
          return { type: 'success', data: { idToken: 'google-id-token' } };
        },
      },
      isCancelledResponse: (r: { type?: string }) => r?.type === 'cancelled',
      isNoSavedCredentialFoundResponse: (r: { type?: string }) => r?.type === 'noSavedCredentialFound',
      isSuccessResponse: (r: { type?: string }) => r?.type === 'success',
    },
    'src/features/access/services/commercialAccessCache.ts': {
      clearCachedCommercialAccess: async () => {},
      writeCachedCommercialAccess: async () => {},
    },
    'src/shared/services/deviceIntegrity.ts': { createWelcomeIntegrityProof: async () => ({}) },
    'src/shared/services/firebase.ts': {
      firebaseUserSessionKey: (u: MockUser | null) => (u ? `${u.uid}|${u.isAnonymous ? 'anonymous' : 'identified'}|${u.providerData.map((p) => p.providerId).join(',')}` : null),
      initializeVerifiedFirebaseServices: async () => authState.currentUser,
      recoverFirebaseSessionAfterCallableFailure: async () => null,
      resetFirebaseInitialization() {},
    },
    'src/shared/services/installationIdentity.ts': { getInstallationToken: async () => 'install-token' },
    'src/features/lessons/services/lessons.ts': { clearFavoriteLessonsCache() {} },
    'src/features/exams/services/examStorage.ts': { clearExamLocalState() {} },
    'src/features/practice/services/practiceStorage.ts': { clearPracticeLocalState() {} },
    'src/features/study/services/studyStorage.ts': { clearStudyLocalState() {} },
    'src/features/study/services/studySync.ts': {
      flushStudyProgressSync: async () => {},
      refreshStudyProgressFromCloud() {},
      stopStudyProgressSync() {},
    },
    'src/features/access/services/purchases.ts': {
      initializePurchases: async () => true,
      resetPurchasesForSignedOutUser: async () => {},
    },
    'src/shared/services/diagnostics.ts': {
      recordDiagnosticError: (context: string) => { diagnosticContexts.push(context); },
    },
    'src/features/analysis/services/pendingAnalysis.ts': { discardPendingAnalysis() {} },
    'src/features/math/services/mathDraft.ts': { clearMathDrafts() {} },
  }, {
    process: { env: { EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID: 'test-web-client-id.apps.googleusercontent.com' } },
  });

  const service = load('src/features/access/services/commercial.ts');
  return { service, authState, diagnosticContexts, events, getMergeCompletedCount: () => mergeCompletedCount };
}

test('connectWithGoogle opens explicit Google picker immediately in parallel with prepareAccountMerge and skips One-Tap waterfall', async () => {
  let resolveMerge!: (value: { data: { ticket: string } }) => void;
  const mergeDeferred = new Promise<{ data: { ticket: string } }>((resolve) => {
    resolveMerge = resolve;
  });
  let pickerSawPendingMerge = false;
  let releasePicker!: (value: { type: string; data: { idToken: string } | null }) => void;
  const pickerDeferred = new Promise<{ type: string; data: { idToken: string } | null }>((resolve) => {
    releasePicker = resolve;
  });

  const { service, events, getMergeCompletedCount } = createGoogleConnectHarness({
    prepareMerge: () => mergeDeferred,
    onExplicitSignIn: () => {
      pickerSawPendingMerge = !events.includes('prepareAccountMerge:end');
      return pickerDeferred;
    },
  });

  await service.prewarmGoogleSignIn();
  assert.deepEqual(events, ['configure', 'checkPlayServices:false']);

  const connectPromise = service.connectWithGoogle();
  // Yield microtasks so both parallel branches start.
  await new Promise((resolve) => setTimeout(resolve, 10));

  assert.equal(pickerSawPendingMerge, true, 'Google account picker must open before prepareAccountMerge finishes');
  assert.equal(events.includes('presentExplicitSignIn'), true);
  assert.equal(events.includes('signIn'), false, 'explicit button tap must never waste time on One-Tap signIn() first');
  assert.equal(events.includes('createAccount'), false, 'explicit button tap must never cascade through createAccount() on success');
  assert.equal(events.includes('checkPlayServices:true'), false, 'prewarmed Play Services must not re-run blocking check on tap');
  assert.equal(events.includes('linkWithCredential'), false, 'Firebase Auth must never switch before merge ticket is ready');

  // User picks an account while prepareAccountMerge is still running: auth must wait for the ticket.
  releasePicker({ type: 'success', data: { idToken: 'google-id-token' } });
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(events.includes('linkWithCredential'), false, 'linkWithCredential must strictly wait for prepareAccountMerge');

  resolveMerge({ data: { ticket: '12345678-1234-1234-1234-123456789abc' } });
  const user = await connectPromise;
  assert.ok(user);
  assert.ok(events.indexOf('prepareAccountMerge:end') < events.indexOf('linkWithCredential'));
  assert.equal(getMergeCompletedCount(), 1);
});

test('connectWithGoogle returns null immediately on picker cancel without waiting for a slow or failing prepareAccountMerge', async () => {
  let rejectMerge!: (error: Error) => void;
  const { service, events } = createGoogleConnectHarness({
    returnCancelled: true,
    prepareMerge: () => new Promise((_resolve, reject) => {
      rejectMerge = reject;
    }),
  });

  const result = await service.connectWithGoogle();
  assert.equal(result, null);
  assert.equal(events.includes('linkWithCredential'), false);

  // Trigger a late rejection from the background merge call — must not cause an unhandled rejection.
  rejectMerge(new Error('network dropped after cancel'));
  await new Promise((resolve) => setTimeout(resolve, 10));
});

test('connectWithGoogle preserves guest account untouched if prepareAccountMerge fails after user picks a Google account', async () => {
  const { service, authState, events } = createGoogleConnectHarness({
    prepareMerge: async () => {
      throw Object.assign(new Error('unavailable'), { code: 'functions/unavailable' });
    },
  });

  await assert.rejects(() => service.connectWithGoogle(), /unavailable/);
  assert.equal(events.includes('linkWithCredential'), false);
  assert.equal(events.includes('signInWithCredential'), false);
  assert.equal(authState.currentUser?.uid, 'anon-1');
  assert.equal(authState.currentUser?.isAnonymous, true);
});

test('connectWithGoogle waits for native auth.currentUser propagation after linkWithCredential without false failure', async () => {
  const { service, authState, getMergeCompletedCount } = createGoogleConnectHarness({
    collision: false,
    lagAuthUpdateMs: 25,
    failPostAuthTokenRefresh: true,
  });

  const user = await service.connectWithGoogle();
  assert.ok(user);
  assert.equal(user.uid, 'anon-1');
  assert.equal(user.isAnonymous, false);
  assert.equal(authState.currentUser?.isAnonymous, false);
  assert.equal(getMergeCompletedCount(), 1, 'merge completes cleanly once auth.currentUser catches up');
});

test('connectWithGoogle waits for native auth.currentUser propagation after signInWithCredential collision switch', async () => {
  const { service, authState, getMergeCompletedCount } = createGoogleConnectHarness({
    collision: true,
    lagAuthUpdateMs: 25,
  });

  const user = await service.connectWithGoogle();
  assert.ok(user);
  assert.equal(user.uid, 'google-99');
  assert.equal(authState.currentUser?.uid, 'google-99');
  assert.equal(getMergeCompletedCount(), 1);
});

test('connectWithGoogle treats thrown SIGN_IN_CANCELLED cleanly as user cancellation', async () => {
  const { service } = createGoogleConnectHarness({ throwCancelled: true });
  const result = await service.connectWithGoogle();
  assert.equal(result, null);
});

test('googleAuthErrors classifies cancellations and native Google Sign-In errors into accurate Romanian copy', () => {
  assert.equal(isGoogleSignInCancelledError({ code: 'SIGN_IN_CANCELLED' }), true);
  assert.equal(isGoogleSignInCancelledError({ code: '12501' }), true);
  assert.equal(isGoogleSignInCancelledError({ code: 'PLAY_SERVICES_NOT_AVAILABLE' }), false);

  assert.match(friendlyGoogleConnectError({ code: 'PLAY_SERVICES_NOT_AVAILABLE' }), /Google Play/);
  assert.match(friendlyGoogleConnectError({ code: 'ONE_TAP_START_FAILED' }), /cont Google disponibil/);
  assert.match(friendlyGoogleConnectError({ code: 'IN_PROGRESS' }), /deja în curs/);
  assert.match(friendlyGoogleConnectError({ code: 'auth/user-disabled' }), /dezactivat/);
  assert.match(friendlyGoogleConnectError({ code: 'auth/network-request-failed' }), /Verifică internetul/);
  assert.equal(
    friendlyGoogleConnectError(new Error('Mai multe conectări așteaptă recuperarea lecțiilor.')),
    'Mai multe conectări așteaptă recuperarea lecțiilor.',
  );
});

test('disconnectGoogleAccount flushes unsaved study progress, stops sync, and wipes all account-owned local stores before signOut', async () => {
  const events: string[] = [];
  const googleUser: MockUser = {
    uid: 'google-1',
    isAnonymous: false,
    providerData: [{ providerId: 'google.com' }],
  };
  const authState: { currentUser: MockUser | null } = { currentUser: googleUser };
  const load = serviceLoader({
    '@react-native-firebase/app': { getApp: () => ({}) },
    '@react-native-firebase/auth': {
      getAuth: () => authState,
      signOut: async () => {
        events.push('signOut');
        authState.currentUser = null;
      },
    },
    '@react-native-firebase/functions': {},
    'expo-secure-store': {},
    'react-native-nitro-google-signin': { GoogleOneTapSignIn: { signOut: async () => {} } },
    'src/features/access/services/commercialAccessCache.ts': { clearCachedCommercialAccess: async () => { events.push('clearAccessCache'); } },
    'src/shared/services/deviceIntegrity.ts': {},
    'src/shared/services/firebase.ts': { resetFirebaseInitialization: () => { events.push('resetFirebase'); } },
    'src/shared/services/installationIdentity.ts': {},
    'src/shared/services/diagnostics.ts': {},
    'src/features/lessons/services/lessons.ts': { clearFavoriteLessonsCache: () => { events.push('clearLessons'); } },
    'src/features/analysis/services/pendingAnalysis.ts': { discardPendingAnalysis: () => { events.push('clearPendingAnalysis'); } },
    'src/features/math/services/mathDraft.ts': { clearMathDrafts: () => { events.push('clearMathDrafts'); } },
    'src/features/exams/services/examStorage.ts': { clearExamLocalState: () => { events.push('clearExams'); } },
    'src/features/practice/services/practiceStorage.ts': { clearPracticeLocalState: () => { events.push('clearPractice'); } },
    'src/features/study/services/studyStorage.ts': { clearStudyLocalState: () => { events.push('clearStudy'); } },
    'src/features/study/services/studySync.ts': {
      flushStudyProgressSync: async () => { events.push('flushStudy'); },
      refreshStudyProgressFromCloud() {},
      stopStudyProgressSync: () => { events.push('stopStudySync'); },
    },
    'src/features/access/services/purchases.ts': { resetPurchasesForSignedOutUser: async () => {} },
  });

  const service = load('src/features/access/services/commercial.ts');
  assert.equal(await service.disconnectGoogleAccount(), null);
  assert.equal(authState.currentUser, null);
  assert.ok(events.indexOf('flushStudy') < events.indexOf('stopStudySync'), 'flush must run before stopping studySync');
  assert.ok(events.indexOf('stopStudySync') < events.indexOf('clearStudy'), 'sync must stop before clearing local stores');
  for (const step of ['clearStudy', 'clearPractice', 'clearExams', 'clearLessons', 'clearPendingAnalysis', 'clearMathDrafts']) {
    assert.ok(events.includes(step), `disconnect must execute ${step}`);
    assert.ok(events.indexOf(step) < events.indexOf('signOut'), `${step} must complete before Firebase signOut`);
  }
});

test('lessons cache coalesces in-flight prewarm with Caiet subscription, emits live cache updates, and preserves live stream across background merge', async () => {
  const googleUser: MockUser = {
    uid: 'google-42',
    isAnonymous: false,
    providerData: [{ providerId: 'google.com' }],
  };
  const authState: { currentUser: MockUser | null } = { currentUser: googleUser };
  let snapshotCalls = 0;
  let unsubCalls = 0;
  let latestSnapshotCb!: (snap: any) => void;
  let releaseInit!: () => void;
  const initGate = new Promise<void>((resolve) => { releaseInit = resolve; });

  const load = serviceLoader({
    '@react-native-firebase/app': { getApp: () => ({}) },
    '@react-native-firebase/auth': { getAuth: () => authState },
    '@react-native-firebase/firestore': {
      collection() {},
      getFirestore() {},
      orderBy() {},
      query() {},
      where() {},
      onSnapshot: (_q: unknown, cb: (snap: any) => void) => {
        snapshotCalls += 1;
        latestSnapshotCb = cb;
        return () => { unsubCalls += 1; };
      },
    },
    'src/shared/services/firebase.ts': {
      initializeFirebaseServices: async () => {
        await initGate;
        return authState.currentUser;
      },
      firebaseUserSessionKey: (u: MockUser | null) => (u ? `${u.uid}|${u.isAnonymous ? 'anon' : 'google'}` : null),
    },
    'src/features/math/utils/mathContent.ts': { isMathAnalysis: () => true },
  });

  const lessons = load('src/features/lessons/services/lessons.ts');
  const cacheCounts: Array<number | undefined> = [];
  const stopCacheWatch = lessons.subscribeFavoriteLessonsCache(() => {
    cacheCounts.push(lessons.getCachedFavoriteLessons()?.length);
  });

  // Start prewarm and Caiet subscription concurrently while initializeFirebaseServices is still in flight.
  const prewarmPromise = lessons.prewarmFavoriteLessonsCache();
  const notebookDeliveries: number[] = [];
  const subPromise = lessons.subscribeToFavoriteLessons(
    (list: unknown[]) => notebookDeliveries.push(list.length),
    assert.fail,
  );

  releaseInit();
  const unsubNotebook = await subPromise;
  assert.equal(snapshotCalls, 1, 'concurrent prewarm + Caiet subscribe must open exactly one Firestore onSnapshot');

  const doc1 = { id: 'lesson-1', data: () => ({ isFavorite: true, expiresAt: { toMillis: () => Date.now() + 400 * 86400000 } }) };
  latestSnapshotCb({ docs: [doc1], docChanges: () => [{ type: 'added', doc: doc1 }] });
  await prewarmPromise;

  assert.deepEqual(notebookDeliveries, [1]);
  assert.deepEqual(cacheCounts, [1]);

  // Background merge completion for the same signed-in user must preserve the live listener.
  lessons.clearFavoriteLessonsCache({ preserveActiveSession: true });
  assert.equal(unsubCalls, 0);

  const doc2 = { id: 'lesson-2', data: () => ({ isFavorite: true, expiresAt: { toMillis: () => Date.now() + 400 * 86400000 } }) };
  latestSnapshotCb({ docs: [doc1, doc2], docChanges: () => [{ type: 'added', doc: doc2 }] });
  assert.deepEqual(notebookDeliveries, [1, 2], 'merged lesson must stream live into mounted Caiet without restart');
  assert.deepEqual(cacheCounts, [1, 2], 'Studio badge and Home preview listeners must update live');

  // Signed-out reset clears cache and notifies cache listeners immediately.
  lessons.clearFavoriteLessonsCache();
  assert.equal(unsubCalls, 1);
  assert.equal(cacheCounts.at(-1), undefined);

  // Offline signed-out prewarm must be a no-op (never creating a rogue anonymous session).
  authState.currentUser = null;
  await lessons.prewarmFavoriteLessonsCache();
  assert.equal(snapshotCalls, 1);

  unsubNotebook();
  stopCacheWatch();
});

test('studySync pulls before pushing, avoids overwriting cloud during slow pull, skips empty guest writes, and flushes on logout', async () => {
  const googleUser: MockUser = {
    uid: 'google-sync',
    isAnonymous: false,
    providerData: [{ providerId: 'google.com' }],
  };
  const authState: { currentUser: MockUser | null } = { currentUser: googleUser };
  let remoteDoc: Record<string, unknown> | null = {
    track: 'bac_m1',
    hasChosenTrack: true,
    favoriteFormulaIds: ['f-cloud'],
    exploredFormulaIds: ['f-cloud'],
    masteredQuestionIds: ['q-1'],
    wrongQuestionIds: ['q-2'],
    streakDays: 4,
    lastPracticeDateKey: '2026-11-25',
    sessionsCompleted: 3,
    totalAnswered: 15,
    totalCorrect: 13,
    examRecords: [{
      id: 'exam-cloud-1',
      variantId: 'bac-m1-2026-1',
      examId: 'bac_m1',
      scope: 'full',
      completedAt: '2026-11-24T12:00:00.000Z',
      awardedPoints: 94,
      maxPoints: 100,
      grade: 9.4,
      elapsedSeconds: 5400,
      subjectPoints: { s1: 30, s2: 28, s3: 26 },
    }],
  };
  let failGetDoc = false;
  let setDocCalls = 0;
  let lastWritten: Record<string, unknown> | null = null;
  let resolvePull!: () => void;
  let pullGate: Promise<void> | null = new Promise<void>((resolve) => { resolvePull = resolve; });

  let studyProfile = {
    track: 'en',
    hasChosenTrack: false,
    favoriteFormulaIds: [] as string[],
    recentFormulaIds: [] as string[],
    exploredFormulaIds: [] as string[],
  };
  const studyListeners = new Set<() => void>();
  let practiceState = {
    wrongQuestionIds: [] as string[],
    masteredQuestionIds: [] as string[],
    streakDays: 0,
    lastPracticeDateKey: null as string | null,
    sessionsCompleted: 0,
    totalAnswered: 0,
    totalCorrect: 0,
    recentSessions: [] as unknown[],
  };
  const practiceListeners = new Set<() => void>();
  let examHistory = { records: [] as any[] };
  const examListeners = new Set<() => void>();

  const load = serviceLoader({
    '@react-native-firebase/app': { getApp: () => ({}) },
    '@react-native-firebase/auth': { getAuth: () => authState },
    '@react-native-firebase/firestore': {
      doc: (_db: unknown, ...parts: string[]) => parts.join('/'),
      getFirestore: () => ({}),
      serverTimestamp: () => 'SERVER_TS',
      getDoc: async () => {
        if (pullGate) await pullGate;
        if (failGetDoc) throw new Error('offline');
        return {
          exists: () => remoteDoc !== null,
          data: () => remoteDoc ?? undefined,
        };
      },
      setDoc: async (_ref: unknown, data: Record<string, unknown>) => {
        setDocCalls += 1;
        lastWritten = data;
      },
    },
    'src/features/study/services/studyStorage.ts': {
      getStudyProfile: () => studyProfile,
      subscribeStudyProfile: (cb: () => void) => {
        studyListeners.add(cb);
        return () => studyListeners.delete(cb);
      },
      mergeRemoteStudyProfile: (remote: any) => {
        studyProfile = {
          ...studyProfile,
          track: !studyProfile.hasChosenTrack && remote.track ? remote.track : studyProfile.track,
          hasChosenTrack: studyProfile.hasChosenTrack || remote.hasChosenTrack === true,
          favoriteFormulaIds: [...new Set([...studyProfile.favoriteFormulaIds, ...(remote.favoriteFormulaIds ?? [])])],
          exploredFormulaIds: [...new Set([...studyProfile.exploredFormulaIds, ...(remote.exploredFormulaIds ?? [])])],
        };
        studyListeners.forEach((cb) => cb());
        return studyProfile;
      },
    },
    'src/features/practice/services/practiceStorage.ts': {
      getPracticeState: () => practiceState,
      subscribePracticeState: (cb: () => void) => {
        practiceListeners.add(cb);
        return () => practiceListeners.delete(cb);
      },
      mergeRemotePracticeState: (remote: any) => {
        practiceState = {
          ...practiceState,
          masteredQuestionIds: [...new Set([...practiceState.masteredQuestionIds, ...(remote.masteredQuestionIds ?? [])])],
          wrongQuestionIds: [...new Set([...practiceState.wrongQuestionIds, ...(remote.wrongQuestionIds ?? [])])],
          streakDays: Math.max(practiceState.streakDays, remote.streakDays ?? 0),
          lastPracticeDateKey: remote.lastPracticeDateKey ?? practiceState.lastPracticeDateKey,
          sessionsCompleted: Math.max(practiceState.sessionsCompleted, remote.sessionsCompleted ?? 0),
          totalAnswered: Math.max(practiceState.totalAnswered, remote.totalAnswered ?? 0),
          totalCorrect: Math.max(practiceState.totalCorrect, remote.totalCorrect ?? 0),
        };
        practiceListeners.forEach((cb) => cb());
        return practiceState;
      },
    },
    'src/features/exams/services/examStorage.ts': {
      getExamHistory: () => examHistory,
      subscribeExamHistory: (cb: () => void) => {
        examListeners.add(cb);
        return () => examListeners.delete(cb);
      },
      sanitizeExamRecords: (records: unknown) => (Array.isArray(records) ? [...records] : []),
      mergeRemoteExamHistory: (records: unknown) => {
        if (!Array.isArray(records) || records.length === 0) return examHistory;
        const seen = new Set(examHistory.records.map((r) => r.id));
        const merged = [...examHistory.records, ...records.filter((r: any) => !seen.has(r.id))];
        examHistory = { records: merged };
        examListeners.forEach((cb) => cb());
        return examHistory;
      },
    },
  });

  const studySync = load('src/features/study/services/studySync.ts');
  const stop = studySync.startStudyProgressSync();

  // User stars a formula while initial cloud pull is still in flight — must NOT overwrite cloud yet!
  studyProfile = { ...studyProfile, favoriteFormulaIds: ['f-local'] };
  studyListeners.forEach((cb) => cb());
  await studySync.flushStudyProgressSync(50);
  assert.equal(setDocCalls, 0, 'must never push before initial cloud pull merges');

  // Now cloud pull finishes: remote + local merge cleanly, and flush pushes the union!
  resolvePull();
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(studyProfile.track, 'bac_m1');
  assert.deepEqual(Array.from(studyProfile.favoriteFormulaIds), ['f-local', 'f-cloud']);
  assert.equal(practiceState.streakDays, 4);
  assert.equal(examHistory.records.length, 1);
  assert.equal(examHistory.records[0].grade, 9.4);

  await studySync.flushStudyProgressSync(200);
  assert.equal(setDocCalls, 1);
  assert.deepEqual(Array.from((lastWritten?.favoriteFormulaIds as string[]) ?? []), ['f-local', 'f-cloud']);
  assert.equal((lastWritten?.examRecords as any[])?.length, 1);

  // Second flush with no further edits must be a 0ms no-op.
  await studySync.flushStudyProgressSync(200);
  assert.equal(setDocCalls, 1);
  stop();

  // Untouched fresh guest with no cloud doc must NOT write an empty doc.
  pullGate = null;
  remoteDoc = null;
  studyProfile = { track: 'en', hasChosenTrack: false, favoriteFormulaIds: [], recentFormulaIds: [], exploredFormulaIds: [] };
  practiceState = { wrongQuestionIds: [], masteredQuestionIds: [], streakDays: 0, lastPracticeDateKey: null, sessionsCompleted: 0, totalAnswered: 0, totalCorrect: 0, recentSessions: [] };
  examHistory = { records: [] };
  authState.currentUser = { uid: 'guest-empty', isAnonymous: true, providerData: [] };
  const stopGuest = studySync.startStudyProgressSync();
  await new Promise((resolve) => setTimeout(resolve, 10));
  await studySync.flushStudyProgressSync(100);
  assert.equal(setDocCalls, 1, 'empty guest must not create an empty Firestore studyProgress doc');
  stopGuest();

  // Offline pull failure recovers automatically when retryStudyProgressSyncIfNeeded runs.
  failGetDoc = true;
  remoteDoc = { track: 'bac_m2', hasChosenTrack: true, favoriteFormulaIds: ['f-recovered'] };
  authState.currentUser = googleUser;
  const stopRetry = studySync.startStudyProgressSync();
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(studyProfile.track, 'en');
  failGetDoc = false;
  studySync.retryStudyProgressSyncIfNeeded();
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(studyProfile.track, 'bac_m2');
  assert.deepEqual(studyProfile.favoriteFormulaIds, ['f-recovered']);
  stopRetry();
});

test('practiceStorage merge commits when wrongQuestionIds changes content at identical length', () => {
  let savedText = '';
  class MockFile {
    exists = false;
    create() { this.exists = true; }
    textSync() { return savedText; }
    write(value: string) { this.exists = true; savedText = value; }
    delete() { this.exists = false; savedText = ''; }
  }
  const load = serviceLoader({
    'expo-file-system': { File: MockFile, Paths: { document: 'doc' } },
    react: { useSyncExternalStore: () => null },
  });
  const storage = load('src/features/practice/services/practiceStorage.ts');
  storage.recordPracticeAnswer('q1', false, true);
  assert.deepEqual(Array.from(storage.getPracticeState().wrongQuestionIds), ['q1']);

  // Remote mastered q1 and has q2 wrong -> nextWrong is ['q2'] (same length 1 as ['q1']!).
  storage.mergeRemotePracticeState({
    masteredQuestionIds: ['q1'],
    wrongQuestionIds: ['q2'],
  });
  assert.deepEqual(Array.from(storage.getPracticeState().wrongQuestionIds), ['q2']);
  assert.deepEqual(Array.from(storage.getPracticeState().masteredQuestionIds), ['q1']);

  // Answering a previously mastered question wrong again removes it from mastered so sync preserves it in wrongQuestionIds.
  storage.recordPracticeAnswer('q1', false, true);
  assert.equal(storage.getPracticeState().masteredQuestionIds.includes('q1'), false);
  assert.equal(storage.getPracticeState().wrongQuestionIds.includes('q1'), true);
});

test('examStorage merges cloud simulations by id, sorts newest first, rejects invalid entries, and caps at 24', () => {
  let savedText = '';
  let emitCount = 0;
  class MockFile {
    exists = false;
    create() { this.exists = true; }
    textSync() { return savedText; }
    write(value: string) { this.exists = true; savedText = value; }
    delete() { this.exists = false; savedText = ''; }
  }
  const load = serviceLoader({
    'expo-file-system': { File: MockFile, Paths: { document: 'doc' } },
    react: { useSyncExternalStore: () => null },
  });
  const exams = load('src/features/exams/services/examStorage.ts');
  const unsub = exams.subscribeExamHistory(() => { emitCount += 1; });

  const localRecord = {
    id: 'exam-local',
    variantId: 'en-2026-1',
    examId: 'en',
    scope: 'full',
    completedAt: '2026-11-24T10:00:00.000Z',
    awardedPoints: 85,
    maxPoints: 100,
    grade: 8.5,
    elapsedSeconds: 3200,
    subjectPoints: { s1: 25, s2: 25, s3: 25 },
  };
  const newerCloudRecord = {
    id: 'exam-cloud',
    variantId: 'en-2026-1',
    examId: 'en',
    scope: 'full',
    completedAt: '2026-11-25T09:00:00.000Z',
    awardedPoints: 96,
    maxPoints: 100,
    grade: 9.6,
    elapsedSeconds: 4100,
    subjectPoints: { s1: 30, s2: 30, s3: 26 },
  };

  exams.recordExamSimulation(localRecord);
  exams.mergeRemoteExamHistory([
    localRecord,
    newerCloudRecord,
    { id: 'corrupt', examId: 'invalid', awardedPoints: 999 },
  ]);

  const state = exams.getExamHistory();
  assert.deepEqual(Array.from(state.records.map((r: any) => r.id)), ['exam-cloud', 'exam-local']);
  assert.equal(exams.getBestGradeForExam(state, 'en'), 9.6);

  // Merging the exact same records again must not re-emit or rewrite.
  const emitsBeforeRepeat = emitCount;
  exams.mergeRemoteExamHistory([newerCloudRecord, localRecord]);
  assert.equal(emitCount, emitsBeforeRepeat);

  // Capping at 24 records retains the 24 most recent simulations.
  const extra = Array.from({ length: 30 }, (_, index) => ({
    ...localRecord,
    id: `exam-extra-${index}`,
    completedAt: `2026-11-${String((index % 20) + 1).padStart(2, '0')}T08:00:${String(index).padStart(2, '0')}.000Z`,
  }));
  exams.mergeRemoteExamHistory(extra);
  assert.equal(exams.getExamHistory().records.length, 24);
  assert.equal(exams.getExamHistory().records[0].id, 'exam-cloud');
  unsub();
});

test('Caiet, Studio, Home, and CommercialContext stay wired for instant live identity transitions', async () => {
  const [notebookSource, studioSource, homeSource, contextSource] = await Promise.all([
    readFile(new URL('../../src/features/lessons/screens/NotebookScreen.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../../src/app/screens/StudioScreen.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../../src/features/home/screens/HomeScreen.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../../src/features/access/context/CommercialContext.tsx', import.meta.url), 'utf8'),
  ]);

  assert.match(notebookSource, /const \{ authSessionKey \} = useCommercial\(\)/);
  assert.match(notebookSource, /syncedSessionKey !== authSessionKey/);
  assert.match(notebookSource, /\}, \[authSessionKey, initialWarmCache, subscriptionAttempt, transitionSettled\]\)/);
  assert.match(studioSource, /subscribeFavoriteLessonsCache/);
  assert.doesNotMatch(studioSource, /startStudyProgressSync/);
  assert.match(homeSource, /subscribeFavoriteLessonsCache/);
  assert.match(contextSource, /if \(!authSessionKey\) return;\s*void prewarmFavoriteLessonsCache\(\)/);
  assert.match(contextSource, /startStudyProgressSync\(\)/);
  assert.match(contextSource, /clearStudyLocalState\(\)/);
  assert.match(contextSource, /clearPracticeLocalState\(\)/);
  assert.match(contextSource, /clearExamLocalState\(\)/);
});

test('Caiet subscription without prior prewarm survives preserveActiveSession cache clear cleanly', async () => {
  const googleUser: MockUser = {
    uid: 'google-offline-start',
    isAnonymous: false,
    providerData: [{ providerId: 'google.com' }],
  };
  const authState: { currentUser: MockUser | null } = { currentUser: googleUser };
  let snapshotCalls = 0;
  let unsubCalls = 0;
  let latestSnapshotCb!: (snap: any) => void;

  const load = serviceLoader({
    '@react-native-firebase/app': { getApp: () => ({}) },
    '@react-native-firebase/auth': { getAuth: () => authState },
    '@react-native-firebase/firestore': {
      collection() {},
      getFirestore() {},
      orderBy() {},
      query() {},
      where() {},
      onSnapshot: (_q: unknown, cb: (snap: any) => void) => {
        snapshotCalls += 1;
        latestSnapshotCb = cb;
        return () => { unsubCalls += 1; };
      },
    },
    'src/shared/services/firebase.ts': {
      initializeFirebaseServices: async () => authState.currentUser,
      firebaseUserSessionKey: (u: MockUser | null) => (u ? `${u.uid}|google` : null),
    },
    'src/features/math/utils/mathContent.ts': { isMathAnalysis: () => true },
  });

  const lessons = load('src/features/lessons/services/lessons.ts');
  const deliveries: number[] = [];
  const stop = await lessons.subscribeToFavoriteLessons(
    (list: unknown[]) => deliveries.push(list.length),
    assert.fail,
  );
  assert.equal(snapshotCalls, 1);

  lessons.clearFavoriteLessonsCache({ preserveActiveSession: true });
  assert.equal(unsubCalls, 0);

  const doc1 = { id: 'merged-1', data: () => ({ isFavorite: true, expiresAt: { toMillis: () => Date.now() + 400 * 86400000 } }) };
  latestSnapshotCb({ docs: [doc1], docChanges: () => [{ type: 'added', doc: doc1 }] });
  assert.deepEqual(deliveries, [1]);
  stop();
  lessons.clearFavoriteLessonsCache();
  assert.equal(unsubCalls, 1);
});

test('transient deadline-exceeded merge errors retain pending Google merge tickets in SecureStore', async () => {
  const googleUser: MockUser = {
    uid: 'google-merge-retry',
    isAnonymous: false,
    providerData: [{ providerId: 'google.com' }],
  };
  const authState: { currentUser: MockUser | null } = { currentUser: googleUser };
  const ticket = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
  const disk = new Map<string, string>([[
    'commercial.pending-google-merges.v2',
    JSON.stringify([{ ticket, sourceUserId: 'guest-src', targetUserId: googleUser.uid, createdAt: Date.now() }]),
  ]]);
  let mergeError: any = Object.assign(new Error('timeout'), { code: 'functions/deadline-exceeded' });

  const load = serviceLoader({
    '@react-native-firebase/app': { getApp: () => ({}) },
    '@react-native-firebase/auth': { getAuth: () => authState },
    '@react-native-firebase/functions': {
      getFunctions: () => ({}),
      httpsCallable: (_f: unknown, name: string) => async () => {
        if (name === 'completeAccountMergeWithGoogle') throw mergeError;
        return { data: { identity: 'google', tier: 'free', limit: 5, used: 0, remaining: 5, canAnalyze: true, reason: 'available', resetAt: null, purchaseUserId: 'g_' + 'a'.repeat(64), allowances: { welcome: 5, freeDaily: 5, premiumDaily: 50, maxDaily: 150 }, premium: { active: false, tier: null, productId: null, expiresAt: null }, deviceRecall: { shouldVerify: false, verified: false } } };
      },
    },
    'expo-secure-store': {
      getItemAsync: async (key: string) => disk.get(key) ?? null,
      setItemAsync: async (key: string, value: string) => { disk.set(key, value); },
      deleteItemAsync: async (key: string) => { disk.delete(key); },
    },
    'src/features/access/services/commercialAccessCache.ts': { writeCachedCommercialAccess: async () => {} },
    'src/shared/services/deviceIntegrity.ts': {},
    'src/shared/services/firebase.ts': {
      firebaseUserSessionKey: (u: MockUser | null) => (u ? `${u.uid}|google` : null),
      initializeVerifiedFirebaseServices: async () => authState.currentUser,
      recoverFirebaseSessionAfterCallableFailure: async () => null,
      resetFirebaseInitialization() {},
    },
    'src/shared/services/installationIdentity.ts': { getInstallationToken: async () => 'a'.repeat(64) },
    'src/features/lessons/services/lessons.ts': { clearFavoriteLessonsCache() {} },
    'src/features/exams/services/examStorage.ts': { clearExamLocalState() {} },
    'src/features/practice/services/practiceStorage.ts': { clearPracticeLocalState() {} },
    'src/features/study/services/studyStorage.ts': { clearStudyLocalState() {} },
    'src/features/study/services/studySync.ts': { flushStudyProgressSync: async () => {}, refreshStudyProgressFromCloud() {}, stopStudyProgressSync() {} },
    'src/features/access/services/purchases.ts': { initializePurchases: async () => true },
    'src/shared/services/diagnostics.ts': { recordDiagnosticError() {} },
    'src/features/analysis/services/pendingAnalysis.ts': {},
    'src/features/math/services/mathDraft.ts': {},
  });

  const commercial = load('src/features/access/services/commercial.ts');
  await commercial.getCommercialAccess();
  assert.deepEqual(Array.from(await commercial.pendingGoogleMergeTickets(googleUser.uid)), [ticket]);

  // Explicit backend ticket_expired detail DOES prune the expired ticket.
  mergeError = Object.assign(new Error('expired'), { code: 'functions/deadline-exceeded', details: { mergeReason: 'ticket_expired' } });
  await commercial.getCommercialAccess();
  assert.deepEqual(Array.from(await commercial.pendingGoogleMergeTickets(googleUser.uid)), []);
});

test('practiceStorage preserves tombstones, never grafts expired remote streaks onto today, and extends consecutive yesterday streaks', () => {
  let savedText = '';
  class MockFile {
    exists = false;
    create() { this.exists = true; }
    textSync() { return savedText; }
    write(value: string) { this.exists = true; savedText = value; }
    delete() { this.exists = false; savedText = ''; }
  }
  const load = serviceLoader({
    'expo-file-system': { File: MockFile, Paths: { document: 'doc' } },
    react: { useSyncExternalStore: () => null },
  });
  const storage = load('src/features/practice/services/practiceStorage.ts');

  // 1. Local daily activity today (streak 1) must NOT graft a 20-day streak from 30 days ago onto today.
  storage.recordDailyStudyActivity('2026-12-01');
  assert.equal(storage.getPracticeState().streakDays, 1);
  storage.mergeRemotePracticeState({
    streakDays: 20,
    lastPracticeDateKey: '2026-11-01',
    sessionsCompleted: Number.NaN,
    totalAnswered: Number.POSITIVE_INFINITY,
  });
  assert.equal(storage.getPracticeState().lastPracticeDateKey, '2026-12-01');
  assert.equal(storage.getPracticeState().streakDays, 1);
  assert.equal(storage.getPracticeState().bestStreakDays, 20);
  assert.equal(storage.getPracticeState().sessionsCompleted, 0);

  // 2. Merging a remote yesterday streak (5 days) with today offline activity (1 day) extends to 6 days.
  storage.clearPracticeLocalState();
  storage.recordDailyStudyActivity('2026-12-01');
  storage.mergeRemotePracticeState({
    streakDays: 5,
    lastPracticeDateKey: '2026-11-30',
  });
  assert.equal(storage.getPracticeState().lastPracticeDateKey, '2026-12-01');
  assert.equal(storage.getPracticeState().streakDays, 6);

  // 3. Local mistake dismissal and mastered-question regression survive stale remote merges.
  storage.clearPracticeLocalState();
  storage.recordPracticeAnswer('q-dismiss', false, true);
  storage.removeWrongQuestion('q-dismiss');
  storage.recordPracticeAnswer('q-regress', true, true);
  storage.recordPracticeAnswer('q-regress', false, true);
  storage.mergeRemotePracticeState({
    wrongQuestionIds: ['q-dismiss'],
    masteredQuestionIds: ['q-regress'],
  });
  assert.equal(storage.getPracticeState().wrongQuestionIds.includes('q-dismiss'), false);
  assert.equal(storage.getPracticeState().masteredQuestionIds.includes('q-regress'), false);
  assert.equal(storage.getPracticeState().wrongQuestionIds.includes('q-regress'), true);
});

test('studyStorage tombstones prevent stale remote merges from resurrecting unstarred formulas', () => {
  let savedText = '';
  class MockFile {
    exists = false;
    create() { this.exists = true; }
    textSync() { return savedText; }
    write(value: string) { this.exists = true; savedText = value; }
    delete() { this.exists = false; savedText = ''; }
  }
  const load = serviceLoader({
    'expo-file-system': { File: MockFile, Paths: { document: 'doc' } },
    react: { useSyncExternalStore: () => null },
  });
  const study = load('src/features/study/services/studyStorage.ts');
  study.toggleFavoriteFormula('alg-ecuatie-gr2');
  assert.deepEqual(Array.from(study.getStudyProfile().favoriteFormulaIds), ['alg-ecuatie-gr2']);
  study.toggleFavoriteFormula('alg-ecuatie-gr2');
  assert.deepEqual(Array.from(study.getStudyProfile().favoriteFormulaIds), []);

  // Stale cloud snapshot still containing the unstarred formula must not resurrect it.
  study.mergeRemoteStudyProfile({
    favoriteFormulaIds: ['alg-ecuatie-gr2', 'geo-pitagora-metrice'],
  });
  assert.deepEqual(Array.from(study.getStudyProfile().favoriteFormulaIds), ['geo-pitagora-metrice']);
});

test('examDraftStorage increments epoch on clearExamDraft so stale screens cannot resurrect cleared drafts', () => {
  let savedText = '';
  class MockFile {
    exists = false;
    create() { this.exists = true; }
    textSync() { return savedText; }
    write(value: string) { this.exists = true; savedText = value; }
    delete() { this.exists = false; savedText = ''; }
  }
  const load = serviceLoader({
    'expo-file-system': { File: MockFile, Paths: { document: 'doc' } },
    react: { useSyncExternalStore: () => null },
  });
  const drafts = load('src/features/exams/services/examDraftStorage.ts');
  const before = drafts.getExamDraftEpoch();
  drafts.clearExamDraft();
  assert.equal(drafts.getExamDraftEpoch(), before + 1);
});
