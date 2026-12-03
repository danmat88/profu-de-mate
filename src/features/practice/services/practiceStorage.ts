import { File, Paths } from 'expo-file-system';
import { useSyncExternalStore } from 'react';
import { emitAppToast } from '../../../shared/services/toastBus';
import type { PracticeSessionRecord } from '../types';
import {
  computeNextStreak,
  computeStreakShieldAutoSave,
  DAILY_STREAK_IGNITION_XP,
  DAILY_XP_GOAL,
  getLocalDateKey,
  isShieldRewardStreak,
  isStreakActiveTodayOrYesterday,
  MAX_STREAK_SHIELDS,
  mergeStreakHistory,
  reconstructStreakDateKeys,
  STUDY_ACTIVITY_XP,
} from '../utils/practiceEngine';

export type PracticeState = {
  wrongQuestionIds: readonly string[];
  masteredQuestionIds: readonly string[];
  streakDays: number;
  bestStreakDays: number;
  lastPracticeDateKey: string | null;
  activeDateKeys: readonly string[];
  dailyXp: number;
  dailyXpDateKey: string | null;
  shieldsAvailable: number;
  shieldedDateKeys: readonly string[];
  lastShieldEarnedMilestone: number;
  totalStudyActivities: number;
  sessionsCompleted: number;
  totalAnswered: number;
  totalCorrect: number;
  recentSessions: readonly PracticeSessionRecord[];
};

export type DailyStudyActivityOptions = {
  xp?: number;
  todayKey?: string;
  incrementActivity?: boolean;
  silent?: boolean;
};

const MAX_RECENT_SESSIONS = 12;
const MAX_ACTIVE_DATE_KEYS = 21;
const MAX_SHIELDED_DATE_KEYS = 14;

const DEFAULT_PRACTICE_STATE: PracticeState = {
  wrongQuestionIds: [],
  masteredQuestionIds: [],
  streakDays: 0,
  bestStreakDays: 0,
  lastPracticeDateKey: null,
  activeDateKeys: [],
  dailyXp: 0,
  dailyXpDateKey: null,
  shieldsAvailable: 0,
  shieldedDateKeys: [],
  lastShieldEarnedMilestone: 0,
  totalStudyActivities: 0,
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

function sanitizeDateKeys(value: unknown, limit = MAX_ACTIVE_DATE_KEYS): readonly string[] {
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
  return valid.sort((a, b) => b.localeCompare(a)).slice(0, limit);
}

function mergeActiveDateKeys(
  existing: readonly string[],
  additions: readonly string[],
): readonly string[] {
  return sanitizeDateKeys([...existing, ...additions], MAX_ACTIVE_DATE_KEYS);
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
    const shieldedDateKeys = sanitizeDateKeys(parsed.shieldedDateKeys, MAX_SHIELDED_DATE_KEYS);
    const activeDateKeys = mergeActiveDateKeys(
      sanitizeDateKeys(parsed.activeDateKeys, MAX_ACTIVE_DATE_KEYS),
      reconstructStreakDateKeys(lastPracticeDateKey, rawStreak, 14, shieldedDateKeys),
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
    const sessionsCompleted = safeNonNegInt(parsed.sessionsCompleted, 100_000);
    const dailyXpDateKey = typeof parsed.dailyXpDateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.dailyXpDateKey)
      ? parsed.dailyXpDateKey
      : null;
    const dailyXp = dailyXpDateKey ? safeNonNegInt(parsed.dailyXp, 10_000) : 0;
    const shieldsAvailable = safeNonNegInt(parsed.shieldsAvailable, MAX_STREAK_SHIELDS);
    const lastShieldEarnedMilestone = safeNonNegInt(parsed.lastShieldEarnedMilestone, 3650);
    const totalStudyActivities = Math.max(
      sessionsCompleted,
      safeNonNegInt(parsed.totalStudyActivities, 1_000_000),
    );
    return {
      wrongQuestionIds,
      masteredQuestionIds,
      streakDays: rawStreak,
      bestStreakDays: rawBest,
      lastPracticeDateKey,
      activeDateKeys,
      dailyXp,
      dailyXpDateKey,
      shieldsAvailable,
      shieldedDateKeys,
      lastShieldEarnedMilestone,
      totalStudyActivities,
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

export function getActiveStreakDays(state: PracticeState, todayKey = getLocalDateKey()): number {
  if (state.streakDays <= 0) return 0;
  return isStreakActiveTodayOrYesterday(
    state.lastPracticeDateKey,
    todayKey,
    state.shieldedDateKeys,
  ) ? state.streakDays : 0;
}

export function isStreakCompletedToday(state: PracticeState, todayKey = getLocalDateKey()): boolean {
  return state.lastPracticeDateKey === todayKey || state.activeDateKeys.includes(todayKey);
}

export function getDailyXp(state: PracticeState, todayKey = getLocalDateKey()): number {
  if (state.dailyXpDateKey === todayKey) {
    return state.dailyXp;
  }
  // Backward compatibility for accounts upgrading from pre-XP versions who
  // already logged activity today before dailyXp was tracked.
  if (isStreakCompletedToday(state, todayKey)) {
    return DAILY_STREAK_IGNITION_XP;
  }
  return 0;
}

export function isDailyGoalReachedToday(state: PracticeState, todayKey = getLocalDateKey()): boolean {
  return getDailyXp(state, todayKey) >= DAILY_XP_GOAL;
}

export function getTotalStudyActivities(state: PracticeState): number {
  return Math.max(state.totalStudyActivities, state.sessionsCompleted, state.activeDateKeys.length);
}

function sameStringList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((item, index) => item === b[index]);
}

/**
 * Automatically consumes available Streak Shield(s) when the user opens the app
 * after missing 1–2 calendar days, protecting their streak and showing a clear
 * cyan confirmation toast. Safe & idempotent on repeated calls.
 */
export function checkAndApplyStreakShield(
  todayKey = getLocalDateKey(),
  options?: { silent?: boolean },
): boolean {
  const current = getPracticeState();
  const autoSave = computeStreakShieldAutoSave({
    streakDays: current.streakDays,
    lastPracticeDateKey: current.lastPracticeDateKey,
    shieldsAvailable: current.shieldsAvailable,
    shieldedDateKeys: current.shieldedDateKeys,
    todayDateKey: todayKey,
  });
  if (!autoSave.applied) return false;

  commit({
    ...current,
    shieldsAvailable: autoSave.shieldsAvailable,
    shieldedDateKeys: autoSave.shieldedDateKeys,
  });

  if (!options?.silent) {
    const dayWord = current.streakDays === 1 ? 'zi' : 'zile';
    emitAppToast({
      message: 'Scutul ți-a salvat seria!',
      subtitle: `${current.streakDays} ${dayWord} păstrate — fă azi ${DAILY_STREAK_IGNITION_XP} XP`,
      tone: 'cyan',
      icon: 'shield',
      durationMs: 3800,
    });
  }
  return true;
}

function applyStudyProgress(
  current: PracticeState,
  params: {
    xp: number;
    todayKey: string;
    incrementActivity: boolean;
    silent: boolean;
  },
): {
  nextFields: Pick<
    PracticeState,
    | 'streakDays'
    | 'bestStreakDays'
    | 'lastPracticeDateKey'
    | 'activeDateKeys'
    | 'dailyXp'
    | 'dailyXpDateKey'
    | 'shieldsAvailable'
    | 'shieldedDateKeys'
    | 'lastShieldEarnedMilestone'
    | 'totalStudyActivities'
  >;
  toast: Parameters<typeof emitAppToast>[0] | null;
} {
  const { todayKey, incrementActivity, silent } = params;
  const safeXp = Math.max(0, Math.floor(params.xp));

  // Step 1: Protect any missed day(s) with available Streak Shields first.
  const autoSave = computeStreakShieldAutoSave({
    streakDays: current.streakDays,
    lastPracticeDateKey: current.lastPracticeDateKey,
    shieldsAvailable: current.shieldsAvailable,
    shieldedDateKeys: current.shieldedDateKeys,
    todayDateKey: todayKey,
  });
  let shieldsAvailable = autoSave.shieldsAvailable;
  const shieldedDateKeys = autoSave.shieldedDateKeys;

  // Step 2: Accumulate today's daily XP.
  const prevDailyXp = getDailyXp(current, todayKey);
  const nextDailyXp = Math.min(10_000, prevDailyXp + safeXp);
  const wasDoneToday = isStreakCompletedToday(current, todayKey);
  const wasGoalReached = prevDailyXp >= DAILY_XP_GOAL;

  let nextStreakDays = current.streakDays;
  let nextBestStreak = current.bestStreakDays;
  let nextLastPracticeDateKey = current.lastPracticeDateKey;
  let nextActiveDateKeys = current.activeDateKeys;
  let nextLastShieldMilestone = current.lastShieldEarnedMilestone;
  let ignitedNow = false;
  let earnedShieldNow = false;

  // Step 3: Honest ignition — streak ignites/extends once >= 15 XP is earned today.
  if (wasDoneToday || nextDailyXp >= DAILY_STREAK_IGNITION_XP) {
    const streak = computeNextStreak(
      current.streakDays,
      current.lastPracticeDateKey,
      todayKey,
      shieldedDateKeys,
    );
    nextStreakDays = streak.streakDays;
    nextLastPracticeDateKey = streak.lastPracticeDateKey;
    nextBestStreak = Math.max(current.bestStreakDays, nextStreakDays);
    nextActiveDateKeys = mergeActiveDateKeys(current.activeDateKeys, [todayKey]);

    if (!wasDoneToday) {
      ignitedNow = true;
      const baseMilestone = nextStreakDays <= 1 ? 0 : current.lastShieldEarnedMilestone;
      nextLastShieldMilestone = baseMilestone;
      if (
        isShieldRewardStreak(nextStreakDays)
        && nextStreakDays > baseMilestone
        && shieldsAvailable < MAX_STREAK_SHIELDS
      ) {
        shieldsAvailable = Math.min(MAX_STREAK_SHIELDS, shieldsAvailable + 1);
        nextLastShieldMilestone = nextStreakDays;
        earnedShieldNow = true;
      }
    }
  }

  const reachedGoalNow = !wasGoalReached && nextDailyXp >= DAILY_XP_GOAL;
  const nextActivities = Math.min(
    1_000_000,
    current.totalStudyActivities + (incrementActivity ? 1 : 0),
  );

  // Step 4: Choose at most one crisp, celebratory flagship toast for this action.
  let toast: Parameters<typeof emitAppToast>[0] | null = null;
  if (!silent) {
    const dayWord = nextStreakDays === 1 ? 'zi' : 'zile';
    if (ignitedNow) {
      if (autoSave.applied) {
        toast = {
          message: `Serie salvată cu scut · ${nextStreakDays} ${dayWord}!`,
          subtitle: reachedGoalNow
            ? `Obiectivul de azi (${DAILY_XP_GOAL} XP) e complet ★`
            : `Obiectiv zilnic: ${nextDailyXp}/${DAILY_XP_GOAL} XP`,
          tone: 'cyan',
          icon: 'shield',
          durationMs: 3600,
        };
      } else if (earnedShieldNow) {
        toast = {
          message: `Serie aprinsă · ${nextStreakDays} ${dayWord}!`,
          subtitle: 'Ai câștigat +1 Scut de serie ★',
          tone: 'streak',
          icon: 'flame',
          durationMs: 3600,
        };
      } else if (reachedGoalNow) {
        toast = {
          message: `Serie aprinsă · ${nextStreakDays} ${dayWord}!`,
          subtitle: `Obiectivul zilnic (${DAILY_XP_GOAL} XP) complet ★`,
          tone: 'streak',
          icon: 'flame',
          durationMs: 3400,
        };
      } else {
        toast = {
          message: `Serie aprinsă · ${nextStreakDays} ${dayWord}!`,
          subtitle: `Obiectiv zilnic: ${nextDailyXp}/${DAILY_XP_GOAL} XP`,
          tone: 'streak',
          icon: 'flame',
          durationMs: 3200,
        };
      }
    } else if (autoSave.applied) {
      toast = {
        message: 'Scutul ți-a salvat seria!',
        subtitle: `${current.streakDays} ${current.streakDays === 1 ? 'zi' : 'zile'} păstrate — mai ai ${Math.max(0, DAILY_STREAK_IGNITION_XP - nextDailyXp)} XP azi`,
        tone: 'cyan',
        icon: 'shield',
        durationMs: 3600,
      };
    } else if (reachedGoalNow) {
      toast = {
        message: `Obiectivul zilnic atins · ${DAILY_XP_GOAL} XP!`,
        subtitle: 'Ritm excelent — ne vedem și mâine',
        tone: 'gold',
        icon: 'flame',
        durationMs: 3200,
      };
    }
  }

  return {
    nextFields: {
      streakDays: nextStreakDays,
      bestStreakDays: nextBestStreak,
      lastPracticeDateKey: nextLastPracticeDateKey,
      activeDateKeys: nextActiveDateKeys,
      dailyXp: nextDailyXp,
      dailyXpDateKey: todayKey,
      shieldsAvailable,
      shieldedDateKeys,
      lastShieldEarnedMilestone: nextLastShieldMilestone,
      totalStudyActivities: nextActivities,
    },
    toast,
  };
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
  const xp = correct ? STUDY_ACTIVITY_XP.practice_correct : STUDY_ACTIVITY_XP.practice_wrong;
  const { nextFields, toast } = applyStudyProgress(current, {
    xp,
    todayKey,
    incrementActivity: false,
    silent: false,
  });

  const saved = commit({
    ...current,
    ...nextFields,
    wrongQuestionIds: nextWrong,
    masteredQuestionIds: nextMastered,
    totalAnswered: current.totalAnswered + 1,
    totalCorrect: current.totalCorrect + (correct ? 1 : 0),
  });
  if (toast) emitAppToast(toast);
  return saved;
}

/**
 * Counts any real math learning activity (AI problem solved/checked, exam simulation,
 * formula exploration) toward today's daily XP and daily streak.
 */
export function recordDailyStudyActivity(
  todayKeyOrOptions?: string | DailyStudyActivityOptions,
): PracticeState {
  const current = getPracticeState();
  const options: DailyStudyActivityOptions = typeof todayKeyOrOptions === 'string'
    ? { todayKey: todayKeyOrOptions }
    : (todayKeyOrOptions ?? {});
  const todayKey = options.todayKey ?? getLocalDateKey();
  const xp = options.xp ?? DAILY_STREAK_IGNITION_XP;
  const incrementActivity = options.incrementActivity ?? true;
  const silent = options.silent ?? false;

  const { nextFields, toast } = applyStudyProgress(current, {
    xp,
    todayKey,
    incrementActivity,
    silent,
  });

  if (
    nextFields.streakDays === current.streakDays
    && nextFields.bestStreakDays === current.bestStreakDays
    && nextFields.lastPracticeDateKey === current.lastPracticeDateKey
    && sameStringList(nextFields.activeDateKeys, current.activeDateKeys)
    && nextFields.dailyXp === current.dailyXp
    && nextFields.dailyXpDateKey === current.dailyXpDateKey
    && nextFields.shieldsAvailable === current.shieldsAvailable
    && sameStringList(nextFields.shieldedDateKeys, current.shieldedDateKeys)
    && nextFields.totalStudyActivities === current.totalStudyActivities
  ) {
    return current;
  }

  const saved = commit({
    ...current,
    ...nextFields,
  });
  if (toast) emitAppToast(toast);
  return saved;
}

/**
 * Awards additional daily XP (for example the bonus for finishing a full EN/BAC
 * exam simulation) without double-counting totalStudyActivities.
 */
export function awardBonusDailyXp(xp: number, todayKey = getLocalDateKey()): PracticeState {
  if (!Number.isFinite(xp) || xp <= 0) return getPracticeState();
  return recordDailyStudyActivity({
    xp,
    todayKey,
    incrementActivity: false,
    silent: false,
  });
}

export function recordCompletedPracticeSession(record: PracticeSessionRecord): PracticeState {
  const current = getPracticeState();
  const todayKey = getLocalDateKey();
  const { nextFields, toast } = applyStudyProgress(current, {
    xp: STUDY_ACTIVITY_XP.practice_session,
    todayKey,
    incrementActivity: true,
    silent: false,
  });

  const saved = commit({
    ...current,
    ...nextFields,
    sessionsCompleted: current.sessionsCompleted + 1,
    recentSessions: [record, ...current.recentSessions].slice(0, MAX_RECENT_SESSIONS),
  });
  if (toast) emitAppToast(toast);
  return saved;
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
  streakDays?: number;
  bestStreakDays?: number;
  lastPracticeDateKey?: string | null;
  activeDateKeys?: readonly string[];
  dailyXp?: number;
  dailyXpDateKey?: string | null;
  shieldsAvailable?: number;
  shieldedDateKeys?: readonly string[];
  totalStudyActivities?: number;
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
  const remoteBest = Math.max(remoteStreak, safeNonNegInt(remote.bestStreakDays, 3650));
  const remoteActiveDates = sanitizeDateKeys(remote.activeDateKeys, MAX_ACTIVE_DATE_KEYS);
  const remoteShieldedDates = sanitizeDateKeys(remote.shieldedDateKeys, MAX_SHIELDED_DATE_KEYS);

  const mergedStreak = mergeStreakHistory(
    {
      lastPracticeDateKey: current.lastPracticeDateKey,
      streakDays: current.streakDays,
      bestStreakDays: current.bestStreakDays,
      activeDateKeys: current.activeDateKeys,
      shieldedDateKeys: current.shieldedDateKeys,
    },
    {
      lastPracticeDateKey: remoteDate,
      streakDays: remoteStreak,
      bestStreakDays: remoteBest,
      activeDateKeys: remoteActiveDates,
      shieldedDateKeys: remoteShieldedDates,
    },
  );

  // Merge shields without letting a stale remote copy re-grant a shield already
  // consumed locally for a missed date.
  const remoteShieldedSet = new Set(remoteShieldedDates);
  const locallyConsumedOnly = current.shieldedDateKeys.filter((k) => !remoteShieldedSet.has(k)).length;
  const remoteShields = safeNonNegInt(remote.shieldsAvailable, MAX_STREAK_SHIELDS);
  const effectiveRemoteShields = Math.max(0, remoteShields - locallyConsumedOnly);
  const nextShieldsAvailable = Math.min(
    MAX_STREAK_SHIELDS,
    Math.max(current.shieldsAvailable, effectiveRemoteShields),
  );

  // Merge daily XP for the freshest calendar date.
  const remoteXpDate = typeof remote.dailyXpDateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(remote.dailyXpDateKey)
    ? remote.dailyXpDateKey
    : null;
  const remoteDailyXp = remoteXpDate ? safeNonNegInt(remote.dailyXp, 10_000) : 0;
  let nextDailyXpDateKey = current.dailyXpDateKey;
  let nextDailyXp = current.dailyXp;
  if (remoteXpDate && (!current.dailyXpDateKey || remoteXpDate > current.dailyXpDateKey)) {
    nextDailyXpDateKey = remoteXpDate;
    nextDailyXp = remoteDailyXp;
  } else if (remoteXpDate && current.dailyXpDateKey === remoteXpDate) {
    nextDailyXp = Math.max(current.dailyXp, remoteDailyXp);
  }

  const nextSessions = Math.max(current.sessionsCompleted, safeNonNegInt(remote.sessionsCompleted, 100_000));
  const nextAnswered = Math.max(current.totalAnswered, safeNonNegInt(remote.totalAnswered, 1_000_000));
  const nextCorrect = Math.min(
    nextAnswered,
    Math.max(current.totalCorrect, safeNonNegInt(remote.totalCorrect, 1_000_000)),
  );
  const nextActivities = Math.max(
    current.totalStudyActivities,
    safeNonNegInt(remote.totalStudyActivities, 1_000_000),
    nextSessions,
  );

  if (
    sameStringList(nextMastered, current.masteredQuestionIds)
    && sameStringList(nextWrong, current.wrongQuestionIds)
    && mergedStreak.streakDays === current.streakDays
    && mergedStreak.bestStreakDays === current.bestStreakDays
    && mergedStreak.lastPracticeDateKey === current.lastPracticeDateKey
    && sameStringList(mergedStreak.activeDateKeys, current.activeDateKeys)
    && sameStringList(mergedStreak.shieldedDateKeys, current.shieldedDateKeys)
    && nextShieldsAvailable === current.shieldsAvailable
    && nextDailyXp === current.dailyXp
    && nextDailyXpDateKey === current.dailyXpDateKey
    && nextActivities === current.totalStudyActivities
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
    streakDays: mergedStreak.streakDays,
    bestStreakDays: mergedStreak.bestStreakDays,
    lastPracticeDateKey: mergedStreak.lastPracticeDateKey,
    activeDateKeys: mergedStreak.activeDateKeys,
    shieldedDateKeys: mergedStreak.shieldedDateKeys,
    shieldsAvailable: nextShieldsAvailable,
    dailyXp: nextDailyXp,
    dailyXpDateKey: nextDailyXpDateKey,
    totalStudyActivities: nextActivities,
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
