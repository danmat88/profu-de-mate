import { File, Paths } from 'expo-file-system';
import { useSyncExternalStore } from 'react';
import type { PracticeSessionRecord } from '../types';

export type PracticeState = {
  wrongQuestionIds: readonly string[];
  masteredQuestionIds: readonly string[];
  sessionsCompleted: number;
  totalAnswered: number;
  totalCorrect: number;
  recentSessions: readonly PracticeSessionRecord[];
};

const MAX_RECENT_SESSIONS = 12;

const DEFAULT_PRACTICE_STATE: PracticeState = {
  wrongQuestionIds: [],
  masteredQuestionIds: [],
  sessionsCompleted: 0,
  totalAnswered: 0,
  totalCorrect: 0,
  recentSessions: [],
};

const practiceFile = new File(Paths.document, 'study-practice-v1.json');

let cachedState: PracticeState | null = null;
let removedWrongIds = new Set<string>();
let regressedQuestionIds = new Set<string>();
const listeners = new Set<() => void>();

function safeNonNegInt(value: unknown, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.min(max, Math.max(0, Math.floor(value)));
}

function sanitizeStringList(value: unknown, limit: number): readonly string[] {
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

function sanitizeSessions(value: unknown): readonly PracticeSessionRecord[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((entry): entry is PracticeSessionRecord => (
      Boolean(entry)
      && typeof entry === 'object'
      && typeof (entry as PracticeSessionRecord).id === 'string'
      && typeof (entry as PracticeSessionRecord).correctCount === 'number'
      && typeof (entry as PracticeSessionRecord).totalCount === 'number'
    ))
    .slice(0, MAX_RECENT_SESSIONS);
}

function readFromDisk(): PracticeState {
  try {
    if (!practiceFile.exists) {
      removedWrongIds = new Set();
      regressedQuestionIds = new Set();
      return DEFAULT_PRACTICE_STATE;
    }
    const parsed = JSON.parse(practiceFile.textSync()) as Partial<PracticeState> & {
      _removedWrongIds?: unknown;
      _regressedQuestionIds?: unknown;
    };
    const wrongQuestionIds = sanitizeStringList(parsed.wrongQuestionIds, 120);
    const masteredQuestionIds = sanitizeStringList(parsed.masteredQuestionIds, 250);
    const wrongSet = new Set(wrongQuestionIds);
    const masteredSet = new Set(masteredQuestionIds);
    removedWrongIds = new Set(
      sanitizeStringList(parsed._removedWrongIds, 120).filter((id) => !wrongSet.has(id)),
    );
    regressedQuestionIds = new Set(
      sanitizeStringList(parsed._regressedQuestionIds, 120).filter((id) => !masteredSet.has(id)),
    );
    const totalAnswered = safeNonNegInt(parsed.totalAnswered, 1_000_000);
    const totalCorrect = Math.min(totalAnswered, safeNonNegInt(parsed.totalCorrect, 1_000_000));
    const sessionsCompleted = safeNonNegInt(parsed.sessionsCompleted, 100_000);
    return {
      wrongQuestionIds,
      masteredQuestionIds,
      sessionsCompleted,
      totalAnswered,
      totalCorrect,
      recentSessions: sanitizeSessions(parsed.recentSessions),
    };
  } catch {
    removedWrongIds = new Set();
    regressedQuestionIds = new Set();
    return DEFAULT_PRACTICE_STATE;
  }
}

function writeToDisk(state: PracticeState): void {
  try {
    if (!practiceFile.exists) practiceFile.create({ intermediates: true });
    const serialized = removedWrongIds.size > 0 || regressedQuestionIds.size > 0
      ? {
          ...state,
          ...(removedWrongIds.size > 0 ? { _removedWrongIds: Array.from(removedWrongIds).slice(0, 120) } : null),
          ...(regressedQuestionIds.size > 0 ? { _regressedQuestionIds: Array.from(regressedQuestionIds).slice(0, 120) } : null),
        }
      : state;
    practiceFile.write(JSON.stringify(serialized));
  } catch {
    // Keep in-memory practice state active even if disk write fails.
  }
}

function emit(): void {
  listeners.forEach((listener) => listener());
}

function commit(next: PracticeState): PracticeState {
  cachedState = next;
  writeToDisk(next);
  emit();
  return next;
}

export function getPracticeState(): PracticeState {
  if (!cachedState) {
    cachedState = readFromDisk();
  }
  return cachedState;
}

export function subscribePracticeState(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function usePracticeState(): PracticeState {
  return useSyncExternalStore(subscribePracticeState, getPracticeState, getPracticeState);
}

function sameStringList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((item, index) => item === b[index]);
}

export function recordPracticeAnswer(
  questionId: string,
  correct: boolean,
  isCurated = true,
): PracticeState {
  const current = getPracticeState();
  if (isCurated) {
    removedWrongIds.delete(questionId);
    if (correct) {
      regressedQuestionIds.delete(questionId);
    } else if (current.masteredQuestionIds.includes(questionId)) {
      regressedQuestionIds.add(questionId);
    }
  }
  const nextWrong = !isCurated
    ? current.wrongQuestionIds
    : correct
      ? current.wrongQuestionIds.filter((id) => id !== questionId)
      : [questionId, ...current.wrongQuestionIds.filter((id) => id !== questionId)];
  const nextMastered = !isCurated
    ? current.masteredQuestionIds
    : correct
      ? current.masteredQuestionIds.includes(questionId)
        ? current.masteredQuestionIds
        : [...current.masteredQuestionIds, questionId]
      : current.masteredQuestionIds.filter((id) => id !== questionId);

  return commit({
    ...current,
    wrongQuestionIds: nextWrong,
    masteredQuestionIds: nextMastered,
    totalAnswered: current.totalAnswered + 1,
    totalCorrect: current.totalCorrect + (correct ? 1 : 0),
  });
}

export function recordCompletedPracticeSession(record: PracticeSessionRecord): PracticeState {
  const current = getPracticeState();
  return commit({
    ...current,
    sessionsCompleted: current.sessionsCompleted + 1,
    recentSessions: [record, ...current.recentSessions].slice(0, MAX_RECENT_SESSIONS),
  });
}

export function removeWrongQuestion(questionId: string): PracticeState {
  const current = getPracticeState();
  if (!current.wrongQuestionIds.includes(questionId)) return current;
  removedWrongIds.add(questionId);
  return commit({
    ...current,
    wrongQuestionIds: current.wrongQuestionIds.filter((id) => id !== questionId),
  });
}

export function mergeRemotePracticeState(remote: {
  masteredQuestionIds?: readonly string[];
  wrongQuestionIds?: readonly string[];
  sessionsCompleted?: number;
  totalAnswered?: number;
  totalCorrect?: number;
}): PracticeState {
  const current = getPracticeState();
  const remoteMastered = sanitizeStringList(remote.masteredQuestionIds, 250);
  const remoteMasteredSet = new Set(remoteMastered);
  const remoteWrong = sanitizeStringList(remote.wrongQuestionIds, 120);
  const remoteWrongSet = new Set(remoteWrong);

  let tombstonesPruned = false;
  for (const id of regressedQuestionIds) {
    if (!remoteMasteredSet.has(id)) {
      regressedQuestionIds.delete(id);
      tombstonesPruned = true;
    }
  }
  for (const id of removedWrongIds) {
    if (!remoteWrongSet.has(id)) {
      removedWrongIds.delete(id);
      tombstonesPruned = true;
    }
  }

  const nextMastered = sanitizeStringList(
    [...current.masteredQuestionIds, ...remoteMastered.filter((id) => !regressedQuestionIds.has(id))],
    250,
  );
  const masteredSet = new Set(nextMastered);
  const nextWrong = sanitizeStringList(
    [...current.wrongQuestionIds, ...remoteWrong.filter((id) => !removedWrongIds.has(id))].filter((id) => !masteredSet.has(id)),
    120,
  );
  const nextSessions = Math.max(current.sessionsCompleted, safeNonNegInt(remote.sessionsCompleted, 100_000));
  const nextAnswered = Math.max(current.totalAnswered, safeNonNegInt(remote.totalAnswered, 1_000_000));
  const nextCorrect = Math.min(
    nextAnswered,
    Math.max(current.totalCorrect, safeNonNegInt(remote.totalCorrect, 1_000_000)),
  );

  if (
    sameStringList(nextMastered, current.masteredQuestionIds)
    && sameStringList(nextWrong, current.wrongQuestionIds)
    && nextSessions === current.sessionsCompleted
    && nextAnswered === current.totalAnswered
    && nextCorrect === current.totalCorrect
  ) {
    if (tombstonesPruned) writeToDisk(current);
    return current;
  }

  return commit({
    ...current,
    masteredQuestionIds: nextMastered,
    wrongQuestionIds: nextWrong,
    sessionsCompleted: nextSessions,
    totalAnswered: nextAnswered,
    totalCorrect: nextCorrect,
  });
}

export function clearPracticeLocalState(): void {
  cachedState = DEFAULT_PRACTICE_STATE;
  removedWrongIds = new Set();
  regressedQuestionIds = new Set();
  try {
    if (practiceFile.exists) practiceFile.delete();
  } catch {
    // Cleanup will be retried on the next deletion request.
  }
  emit();
}
