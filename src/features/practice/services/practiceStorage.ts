import { File, Paths } from 'expo-file-system';
import { useFocusedStore } from '../../../shared/hooks/useFocusedStore';
import type { PracticeSessionRecord } from '../types';
import {
  computeNextStreak,
  getLocalDateKey,
  isStreakActiveTodayOrYesterday,
  reconstructStreakDateKeys,
} from '../utils/practiceEngine';

export type PracticeState = {
  wrongQuestionIds: readonly string[];
  masteredQuestionIds: readonly string[];
  streakDays: number;
  bestStreakDays: number;
  lastPracticeDateKey: string | null;
  activeDateKeys: readonly string[];
  sessionsCompleted: number;
  totalAnswered: number;
  totalCorrect: number;
  recentSessions: readonly PracticeSessionRecord[];
};

const MAX_RECENT_SESSIONS = 12;
const MAX_ACTIVE_DATE_KEYS = 21;

const DEFAULT_PRACTICE_STATE: PracticeState = {
  wrongQuestionIds: [],
  masteredQuestionIds: [],
  streakDays: 0,
  bestStreakDays: 0,
  lastPracticeDateKey: null,
  activeDateKeys: [],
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

function dateKeyDiffDays(laterKey: string, earlierKey: string): number | null {
  const parse = (key: string) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
    if (!m) return null;
    return Math.floor(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86_400_000);
  };
  const later = parse(laterKey);
  const earlier = parse(earlierKey);
  if (later === null || earlier === null) return null;
  return later - earlier;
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

function sanitizeDateKeys(value: unknown): readonly string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const valid: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed) || seen.has(trimmed)) continue;
    seen.add(trimmed);
    valid.push(trimmed);
  }
  return valid.sort((a, b) => b.localeCompare(a)).slice(0, MAX_ACTIVE_DATE_KEYS);
}

function mergeActiveDateKeys(
  existing: readonly string[],
  additions: readonly string[],
): readonly string[] {
  return sanitizeDateKeys([...existing, ...additions]);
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
    const lastPracticeDateKey = typeof parsed.lastPracticeDateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.lastPracticeDateKey)
      ? parsed.lastPracticeDateKey
      : null;
    const rawStreak = safeNonNegInt(parsed.streakDays, 3650);
    const rawBest = Math.max(rawStreak, safeNonNegInt(parsed.bestStreakDays, 3650));
    const activeDateKeys = mergeActiveDateKeys(
      sanitizeDateKeys(parsed.activeDateKeys),
      reconstructStreakDateKeys(lastPracticeDateKey, rawStreak, 14),
    );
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
    return {
      wrongQuestionIds,
      masteredQuestionIds,
      streakDays: rawStreak,
      bestStreakDays: rawBest,
      lastPracticeDateKey,
      activeDateKeys,
      sessionsCompleted: safeNonNegInt(parsed.sessionsCompleted, 100_000),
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

export function usePracticeState(enabled = true): PracticeState {
  return useFocusedStore(subscribePracticeState, getPracticeState, enabled);
}

export function getActiveStreakDays(state: PracticeState, todayKey = getLocalDateKey()): number {
  if (state.streakDays <= 0) return 0;
  return isStreakActiveTodayOrYesterday(state.lastPracticeDateKey, todayKey) ? state.streakDays : 0;
}

export function isStreakCompletedToday(state: PracticeState, todayKey = getLocalDateKey()): boolean {
  return state.lastPracticeDateKey === todayKey || state.activeDateKeys.includes(todayKey);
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

  const todayKey = getLocalDateKey();
  const streak = computeNextStreak(current.streakDays, current.lastPracticeDateKey, todayKey);
  const nextBest = Math.max(current.bestStreakDays, streak.streakDays);
  const nextActiveDates = mergeActiveDateKeys(current.activeDateKeys, [todayKey]);

  return commit({
    ...current,
    wrongQuestionIds: nextWrong,
    masteredQuestionIds: nextMastered,
    streakDays: streak.streakDays,
    bestStreakDays: nextBest,
    lastPracticeDateKey: streak.lastPracticeDateKey,
    activeDateKeys: nextActiveDates,
    totalAnswered: current.totalAnswered + 1,
    totalCorrect: current.totalCorrect + (correct ? 1 : 0),
  });
}

/**
 * Counts any real math learning activity (AI problem solved/checked, exam simulation,
 * practice session) toward today's daily streak. Safe & idempotent on repeated calls.
 */
export function recordDailyStudyActivity(todayKey = getLocalDateKey()): PracticeState {
  const current = getPracticeState();
  const streak = computeNextStreak(current.streakDays, current.lastPracticeDateKey, todayKey);
  const nextBest = Math.max(current.bestStreakDays, streak.streakDays);
  const nextActiveDates = mergeActiveDateKeys(current.activeDateKeys, [todayKey]);

  if (
    streak.streakDays === current.streakDays
    && nextBest === current.bestStreakDays
    && streak.lastPracticeDateKey === current.lastPracticeDateKey
    && sameStringList(nextActiveDates, current.activeDateKeys)
  ) {
    return current;
  }

  return commit({
    ...current,
    streakDays: streak.streakDays,
    bestStreakDays: nextBest,
    lastPracticeDateKey: streak.lastPracticeDateKey,
    activeDateKeys: nextActiveDates,
  });
}

export function recordCompletedPracticeSession(record: PracticeSessionRecord): PracticeState {
  const current = getPracticeState();
  const todayKey = getLocalDateKey();
  const streak = computeNextStreak(current.streakDays, current.lastPracticeDateKey, todayKey);
  return commit({
    ...current,
    streakDays: streak.streakDays,
    bestStreakDays: Math.max(current.bestStreakDays, streak.streakDays),
    lastPracticeDateKey: streak.lastPracticeDateKey,
    activeDateKeys: mergeActiveDateKeys(current.activeDateKeys, [todayKey]),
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

function sameStringList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((item, index) => item === b[index]);
}

function mergeStreakStates(
  localDate: string | null,
  localStreak: number,
  remoteDate: string | null,
  remoteStreak: number,
): { date: string | null; streak: number } {
  if (!localDate && !remoteDate) return { date: null, streak: 0 };
  if (!remoteDate) return { date: localDate, streak: localStreak };
  if (!localDate) return { date: remoteDate, streak: remoteStreak };
  if (localDate === remoteDate) {
    return { date: localDate, streak: Math.max(localStreak, remoteStreak) };
  }
  if (localDate > remoteDate) {
    const gap = dateKeyDiffDays(localDate, remoteDate);
    if (gap === 1 && localStreak <= 1 && remoteStreak >= 1) {
      return { date: localDate, streak: Math.min(3650, remoteStreak + 1) };
    }
    return { date: localDate, streak: localStreak };
  }
  const gap = dateKeyDiffDays(remoteDate, localDate);
  if (gap === 1 && remoteStreak <= 1 && localStreak >= 1) {
    return { date: remoteDate, streak: Math.min(3650, localStreak + 1) };
  }
  return { date: remoteDate, streak: remoteStreak };
}

export function mergeRemotePracticeState(remote: {
  masteredQuestionIds?: readonly string[];
  wrongQuestionIds?: readonly string[];
  streakDays?: number;
  lastPracticeDateKey?: string | null;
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
  const remoteDate = typeof remote.lastPracticeDateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(remote.lastPracticeDateKey)
    ? remote.lastPracticeDateKey
    : null;
  const remoteStreak = safeNonNegInt(remote.streakDays, 3650);
  const mergedStreak = mergeStreakStates(
    current.lastPracticeDateKey,
    current.streakDays,
    remoteDate,
    remoteStreak,
  );
  const nextDate = mergedStreak.date;
  const nextStreak = mergedStreak.streak;
  const nextBest = Math.max(current.bestStreakDays, nextStreak, remoteStreak);
  const nextActiveDates = mergeActiveDateKeys(
    current.activeDateKeys,
    [
      ...reconstructStreakDateKeys(nextDate, nextStreak, 14),
      ...reconstructStreakDateKeys(remoteDate, remoteStreak, 14),
    ],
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
    && nextStreak === current.streakDays
    && nextBest === current.bestStreakDays
    && nextDate === current.lastPracticeDateKey
    && sameStringList(nextActiveDates, current.activeDateKeys)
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
    streakDays: nextStreak,
    bestStreakDays: nextBest,
    lastPracticeDateKey: nextDate,
    activeDateKeys: nextActiveDates,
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
