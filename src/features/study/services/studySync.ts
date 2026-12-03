import { getApp } from '@react-native-firebase/app';
import { getAuth } from '@react-native-firebase/auth';
import { doc, getDoc, getFirestore, serverTimestamp, setDoc } from '@react-native-firebase/firestore';
import { isLikelyOffline } from '../../../shared/services/connectivity';
import { withDeadline } from '../../../shared/utils/latestTask';
import {
  getExamHistory,
  mergeRemoteExamHistory,
  sanitizeExamRecords,
  subscribeExamHistory,
} from '../../exams/services/examStorage';
import type { ExamSimulationRecord } from '../../exams/types';
import {
  getPracticeState,
  mergeRemotePracticeState,
  subscribePracticeState,
} from '../../practice/services/practiceStorage';
import type { StudyTrackId } from '../types';
import {
  getStudyProfile,
  mergeRemoteStudyProfile,
  subscribeStudyProfile,
} from './studyStorage';

type RemoteStudyProgressDoc = {
  track?: StudyTrackId;
  hasChosenTrack?: boolean;
  favoriteFormulaIds?: readonly string[];
  exploredFormulaIds?: readonly string[];
  masteredQuestionIds?: readonly string[];
  wrongQuestionIds?: readonly string[];
  sessionsCompleted?: number;
  totalAnswered?: number;
  totalCorrect?: number;
  examRecords?: readonly unknown[];
};

type StudyProgressPayload = {
  track: StudyTrackId;
  hasChosenTrack: boolean;
  favoriteFormulaIds: string[];
  exploredFormulaIds: string[];
  masteredQuestionIds: string[];
  wrongQuestionIds: string[];
  // Wire-compatibility constants required by deployed firestore.rules validStudyProgress().
  streakDays: 0;
  lastPracticeDateKey: null;
  sessionsCompleted: number;
  totalAnswered: number;
  totalCorrect: number;
  examRecords: ExamSimulationRecord[];
};

type PullState = 'idle' | 'pulling' | 'ready' | 'failed';

let pushTimer: ReturnType<typeof setTimeout> | null = null;
let pushInFlight: Promise<void> | null = null;
let pushQueuedAgain = false;
let pullInFlight: Promise<void> | null = null;
let lastPushedSignature = '';
let activeSyncUid: string | null = null;
let pullState: PullState = 'idle';
let dirtyWhilePulling = false;
let repullRequested = false;
let applyingRemoteMerge = false;
let syncGeneration = 0;
let unsubStudy: (() => void) | null = null;
let unsubPractice: (() => void) | null = null;
let unsubExams: (() => void) | null = null;

function sanitizeList(value: unknown, limit: number): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const output: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    output.push(trimmed);
    if (output.length >= limit) break;
  }
  return output;
}

function buildPayload(): StudyProgressPayload {
  const study = getStudyProfile();
  const practice = getPracticeState();
  const examHistory = getExamHistory();
  const safeAnswered = Math.min(1_000_000, Math.max(0, Math.floor(practice.totalAnswered)));
  const safeCorrect = Math.min(safeAnswered, Math.max(0, Math.floor(practice.totalCorrect)));
  const safeSessions = Math.min(100_000, Math.max(0, Math.floor(practice.sessionsCompleted)));
  const mastered = [...practice.masteredQuestionIds].slice(0, 250);
  const masteredSet = new Set(mastered);
  return {
    track: study.track,
    hasChosenTrack: study.hasChosenTrack,
    favoriteFormulaIds: [...study.favoriteFormulaIds].slice(0, 100),
    exploredFormulaIds: [...study.exploredFormulaIds].slice(0, 120),
    masteredQuestionIds: mastered,
    wrongQuestionIds: [...practice.wrongQuestionIds].filter((id) => !masteredSet.has(id)).slice(0, 120),
    streakDays: 0,
    lastPracticeDateKey: null,
    sessionsCompleted: safeSessions,
    totalAnswered: safeAnswered,
    totalCorrect: safeCorrect,
    examRecords: sanitizeExamRecords(examHistory.records),
  };
}

function canonicalRemoteSignature(data: RemoteStudyProgressDoc): string {
  const safeAnswered = typeof data.totalAnswered === 'number' && Number.isFinite(data.totalAnswered)
    ? Math.min(1_000_000, Math.max(0, Math.floor(data.totalAnswered)))
    : 0;
  const safeCorrect = typeof data.totalCorrect === 'number' && Number.isFinite(data.totalCorrect)
    ? Math.min(safeAnswered, Math.max(0, Math.floor(data.totalCorrect)))
    : 0;
  const safeSessions = typeof data.sessionsCompleted === 'number' && Number.isFinite(data.sessionsCompleted)
    ? Math.min(100_000, Math.max(0, Math.floor(data.sessionsCompleted)))
    : 0;
  const mastered = sanitizeList(data.masteredQuestionIds, 250);
  const masteredSet = new Set(mastered);
  const payload: StudyProgressPayload = {
    track: data.track ?? 'en',
    hasChosenTrack: data.hasChosenTrack === true,
    favoriteFormulaIds: sanitizeList(data.favoriteFormulaIds, 100),
    exploredFormulaIds: sanitizeList(data.exploredFormulaIds, 120),
    masteredQuestionIds: mastered,
    wrongQuestionIds: sanitizeList(data.wrongQuestionIds, 120).filter((id) => !masteredSet.has(id)),
    streakDays: 0,
    lastPracticeDateKey: null,
    sessionsCompleted: safeSessions,
    totalAnswered: safeAnswered,
    totalCorrect: safeCorrect,
    examRecords: sanitizeExamRecords(data.examRecords),
  };
  return JSON.stringify(payload);
}

function hasMeaningfulProgress(payload: StudyProgressPayload): boolean {
  return payload.hasChosenTrack
    || payload.favoriteFormulaIds.length > 0
    || payload.exploredFormulaIds.length > 0
    || payload.masteredQuestionIds.length > 0
    || payload.wrongQuestionIds.length > 0
    || payload.sessionsCompleted > 0
    || payload.totalAnswered > 0
    || payload.examRecords.length > 0;
}

async function pushStudyProgressNow(expectedUid: string, expectedGeneration: number): Promise<void> {
  if (pushInFlight) {
    if (expectedGeneration === syncGeneration && activeSyncUid === expectedUid) {
      pushQueuedAgain = true;
    }
    return pushInFlight;
  }

  const run = (async () => {
    while (true) {
      pushQueuedAgain = false;
      try {
        if (expectedGeneration !== syncGeneration || activeSyncUid !== expectedUid || pullState !== 'ready') return;
        if (isLikelyOffline()) return;
        const user = getAuth(getApp()).currentUser;
        if (!user || user.uid !== expectedUid) return;
        const payload = buildPayload();
        const signature = JSON.stringify(payload);
        if (signature === lastPushedSignature) return;
        const ref = doc(getFirestore(getApp()), 'users', user.uid, 'studyProgress', 'summary');
        await withDeadline(
          setDoc(ref, {
            ...payload,
            updatedAt: serverTimestamp(),
          }),
          12_000,
          'Sincronizarea progresului a expirat.',
          'offline/unavailable',
        );
        if (expectedGeneration === syncGeneration && activeSyncUid === expectedUid) {
          lastPushedSignature = signature;
        }
      } catch {
        // Offline or rules not yet deployed: local persistence stays authoritative and retries later.
        return;
      }
      if (!pushQueuedAgain || expectedGeneration !== syncGeneration || activeSyncUid !== expectedUid) {
        return;
      }
    }
  })().finally(() => {
    if (pushInFlight === run) {
      pushInFlight = null;
    }
  });

  pushInFlight = run;
  return run;
}

function schedulePush(expectedUid: string, expectedGeneration: number): void {
  if (expectedGeneration !== syncGeneration || activeSyncUid !== expectedUid) return;
  if (pullState !== 'ready') {
    dirtyWhilePulling = true;
    return;
  }
  const currentSignature = JSON.stringify(buildPayload());
  if (!pushTimer && !pushInFlight && currentSignature === lastPushedSignature) {
    return;
  }
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = setTimeout(() => {
    pushTimer = null;
    void pushStudyProgressNow(expectedUid, expectedGeneration);
  }, 1_800);
}

function pullAndSync(uid: string, generation: number): Promise<void> {
  if (pushTimer) {
    clearTimeout(pushTimer);
    pushTimer = null;
    dirtyWhilePulling = true;
  }
  pullState = 'pulling';
  const task = (async () => {
    try {
      if (isLikelyOffline()) {
        if (generation === syncGeneration && activeSyncUid === uid) {
          pullState = 'failed';
        }
        return;
      }
      const ref = doc(getFirestore(getApp()), 'users', uid, 'studyProgress', 'summary');
      const snapshot = await withDeadline(
        getDoc(ref),
        12_000,
        'Citirea progresului a expirat.',
        'offline/unavailable',
      );
      if (generation !== syncGeneration || activeSyncUid !== uid) return;
      const remoteData = snapshot.exists()
        ? (snapshot.data() as RemoteStudyProgressDoc | undefined)
        : undefined;
      if (remoteData) {
        applyingRemoteMerge = true;
        try {
          mergeRemoteStudyProfile(remoteData);
          mergeRemotePracticeState(remoteData);
          mergeRemoteExamHistory(remoteData.examRecords);
        } finally {
          applyingRemoteMerge = false;
        }
      }
      if (generation !== syncGeneration || activeSyncUid !== uid) return;
      if (repullRequested) {
        repullRequested = false;
        await pullAndSync(uid, generation);
        return;
      }
      pullState = 'ready';
      const localPayload = buildPayload();
      const localSignature = JSON.stringify(localPayload);
      if (remoteData) {
        const remoteSignature = canonicalRemoteSignature(remoteData);
        dirtyWhilePulling = false;
        if (localSignature === remoteSignature) {
          lastPushedSignature = localSignature;
        } else {
          schedulePush(uid, generation);
        }
      } else if (hasMeaningfulProgress(localPayload) || dirtyWhilePulling) {
        dirtyWhilePulling = false;
        schedulePush(uid, generation);
      } else {
        lastPushedSignature = localSignature;
      }
    } catch {
      if (generation === syncGeneration && activeSyncUid === uid) {
        if (repullRequested) {
          repullRequested = false;
          await pullAndSync(uid, generation);
          return;
        }
        pullState = 'failed';
      }
    }
  })().finally(() => {
    if (pullInFlight === task) {
      pullInFlight = null;
    }
  });
  pullInFlight = task;
  return task;
}

/**
 * Best-effort bounded flush of any unsynced local study/practice changes for
 * the currently active session. Resolves immediately (0ms) when nothing is
 * pending or before the initial pull completes, and never blocks offline
 * sign-out or account switching.
 */
export async function flushStudyProgressSync(timeoutMs = 1_200): Promise<void> {
  const uid = activeSyncUid;
  const generation = syncGeneration;
  if (!uid) return;
  const startedAt = Date.now();
  if (pullState === 'failed' && (dirtyWhilePulling || hasMeaningfulProgress(buildPayload()))) {
    const pullTask = pullAndSync(uid, generation);
    await new Promise<void>((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(finish, timeoutMs);
      void pullTask.finally(finish);
    });
  }
  if (generation !== syncGeneration || activeSyncUid !== uid || pullState !== 'ready') return;
  const currentSignature = JSON.stringify(buildPayload());
  if (!pushTimer && !pushInFlight && currentSignature === lastPushedSignature) return;
  if (pushTimer) {
    clearTimeout(pushTimer);
    pushTimer = null;
  }
  const remainingMs = Math.max(0, timeoutMs - (Date.now() - startedAt));
  if (remainingMs === 0) return;
  await new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(finish, remainingMs);
    void pushStudyProgressNow(uid, generation).finally(finish);
  });
}

/**
 * Re-pulls cloud study progress for the active user (for example after a
 * background retry of pending Google account merges completes).
 */
export function refreshStudyProgressFromCloud(): void {
  if (!activeSyncUid) return;
  if (pullState === 'pulling') {
    repullRequested = true;
    return;
  }
  void pullAndSync(activeSyncUid, syncGeneration);
}

/** Retries the initial cloud pull or pending dirty pushes when returning online/foreground. */
export function retryStudyProgressSyncIfNeeded(): void {
  if (!activeSyncUid) return;
  if (pullState === 'failed') {
    void pullAndSync(activeSyncUid, syncGeneration);
    return;
  }
  if (pullState === 'ready' && !pushTimer) {
    const signature = JSON.stringify(buildPayload());
    if (signature !== lastPushedSignature) {
      schedulePush(activeSyncUid, syncGeneration);
    }
  }
}

/**
 * Stops active listeners and cancels any pending cloud push.
 * Call before clearing local state during account deletion or sign-out.
 */
export function stopStudyProgressSync(): void {
  syncGeneration += 1;
  activeSyncUid = null;
  pullState = 'idle';
  dirtyWhilePulling = false;
  repullRequested = false;
  pushQueuedAgain = false;
  lastPushedSignature = '';
  if (pushTimer) {
    clearTimeout(pushTimer);
    pushTimer = null;
  }
  unsubStudy?.();
  unsubPractice?.();
  unsubExams?.();
  unsubStudy = null;
  unsubPractice = null;
  unsubExams = null;
}

/**
 * Starts non-blocking offline-first synchronization of study track, favorite
 * formulas, practice mastery, repeat queue, and exam simulations
 * for the active Firebase user. Returns a cleanup function.
 */
export function startStudyProgressSync(): () => void {
  stopStudyProgressSync();
  const user = (() => {
    try {
      return getAuth(getApp()).currentUser;
    } catch {
      return null;
    }
  })();

  if (!user) return () => undefined;
  const uid = user.uid;
  const generation = syncGeneration;
  activeSyncUid = uid;
  lastPushedSignature = '';
  dirtyWhilePulling = false;

  void pullAndSync(uid, generation);

  unsubStudy = subscribeStudyProfile(() => {
    if (!applyingRemoteMerge && generation === syncGeneration && activeSyncUid === uid) schedulePush(uid, generation);
  });
  unsubPractice = subscribePracticeState(() => {
    if (!applyingRemoteMerge && generation === syncGeneration && activeSyncUid === uid) schedulePush(uid, generation);
  });
  unsubExams = subscribeExamHistory(() => {
    if (!applyingRemoteMerge && generation === syncGeneration && activeSyncUid === uid) schedulePush(uid, generation);
  });

  return () => {
    if (generation === syncGeneration && activeSyncUid === uid) {
      stopStudyProgressSync();
    }
  };
}
