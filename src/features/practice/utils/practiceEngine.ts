import type { MathDocumentDefinition } from '../../math/utils/mathDocument.ts';
import {
  FORMULA_CATEGORIES,
  getFormulaCategoryMeta,
  type FormulaCategoryId,
  type StudyTrackId,
} from '../../study/types.ts';
import { resolveStudyContentBlocks } from '../../study/utils/studyDocumentBuilder.ts';
import { PRACTICE_BANK } from '../data/practiceBank.ts';
import {
  PRACTICE_DIFFICULTY_META,
  type PracticeChoice,
  type PracticeQuestion,
  type PracticeSessionMode,
} from '../types.ts';

export type CategoryPracticeStat = {
  categoryId: FormulaCategoryId;
  label: string;
  shortLabel: string;
  accent: string;
  total: number;
  mastered: number;
  wrong: number;
};

export type PracticeSelectionOptions = {
  mode: PracticeSessionMode;
  track: StudyTrackId | null;
  category?: FormulaCategoryId;
  formulaId?: string;
  questionId?: string;
  wrongIds?: readonly string[];
  masteredIds?: readonly string[];
  limit?: number;
  seed?: number;
};

export const DAILY_XP_GOAL = 30;
export const DAILY_STREAK_IGNITION_XP = 15;
export const MAX_STREAK_SHIELDS = 2;

export type StudyActivityKind =
  | 'practice_correct'
  | 'practice_wrong'
  | 'practice_session'
  | 'ai_lesson'
  | 'exam_partial'
  | 'exam_full'
  | 'formula_explored';

export const STUDY_ACTIVITY_XP: Record<StudyActivityKind, number> = {
  practice_correct: 10,
  practice_wrong: 5,
  practice_session: 5,
  ai_lesson: 15,
  exam_partial: 20,
  exam_full: 30,
  formula_explored: 5,
};

export function isShieldRewardStreak(streakDays: number): boolean {
  if (!Number.isFinite(streakDays) || streakDays < 3) return false;
  const whole = Math.floor(streakDays);
  return whole === 3 || (whole >= 7 && whole % 7 === 0);
}

export function getLocalDateKey(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function parseDateKeyUtcDays(dateKey: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) return null;
  return Math.floor(Date.UTC(year, month - 1, day) / 86_400_000);
}

function utcDaysToDateKey(utcDays: number): string {
  const date = new Date(utcDays * 86_400_000);
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Resolves the latest contiguous calendar date protected by streak shields
 * directly following `lastDateKey` (without mutating the true last study date).
 */
export function effectiveStreakLastDateKey(
  lastDateKey: string | null,
  shieldedDateKeys: readonly string[] = [],
): string | null {
  if (!lastDateKey) return null;
  const startDays = parseDateKeyUtcDays(lastDateKey);
  if (startDays === null) return lastDateKey;
  if (shieldedDateKeys.length === 0) return lastDateKey;
  const shieldSet = new Set(shieldedDateKeys);
  let frontier = startDays;
  for (let step = 0; step < 14; step += 1) {
    const nextKey = utcDaysToDateKey(frontier + 1);
    if (!shieldSet.has(nextKey)) break;
    frontier += 1;
  }
  return utcDaysToDateKey(frontier);
}

export function computeNextStreak(
  previousStreak: number,
  lastDateKey: string | null,
  todayDateKey: string,
  shieldedDateKeys: readonly string[] = [],
): { streakDays: number; lastPracticeDateKey: string } {
  const safePrev = Number.isFinite(previousStreak) && previousStreak > 0 ? Math.floor(previousStreak) : 0;
  if (!lastDateKey) {
    return { streakDays: 1, lastPracticeDateKey: todayDateKey };
  }
  if (lastDateKey === todayDateKey) {
    return { streakDays: Math.max(1, safePrev), lastPracticeDateKey: todayDateKey };
  }
  const effectiveLast = effectiveStreakLastDateKey(lastDateKey, shieldedDateKeys) ?? lastDateKey;
  const prevDays = parseDateKeyUtcDays(effectiveLast);
  const todayDays = parseDateKeyUtcDays(todayDateKey);
  if (prevDays !== null && todayDays !== null && todayDays - prevDays === 1) {
    return { streakDays: safePrev + 1, lastPracticeDateKey: todayDateKey };
  }
  if (prevDays !== null && todayDays !== null && todayDays < prevDays) {
    return { streakDays: Math.max(1, safePrev), lastPracticeDateKey: lastDateKey };
  }
  return { streakDays: 1, lastPracticeDateKey: todayDateKey };
}

/**
 * Evaluates whether available Streak Shields automatically protect missed
 * calendar days between the last active/shielded frontier and `todayDateKey`.
 */
export function computeStreakShieldAutoSave(params: {
  streakDays: number;
  lastPracticeDateKey: string | null;
  shieldsAvailable: number;
  shieldedDateKeys: readonly string[];
  todayDateKey: string;
}): {
  applied: boolean;
  consumedCount: number;
  shieldsAvailable: number;
  addedShieldedKeys: string[];
  shieldedDateKeys: string[];
} {
  const safeStreak = Number.isFinite(params.streakDays) && params.streakDays > 0 ? Math.floor(params.streakDays) : 0;
  const safeShields = Number.isFinite(params.shieldsAvailable)
    ? Math.min(MAX_STREAK_SHIELDS, Math.max(0, Math.floor(params.shieldsAvailable)))
    : 0;
  const existingShielded = [...params.shieldedDateKeys];
  if (safeStreak <= 0 || !params.lastPracticeDateKey || safeShields <= 0) {
    return {
      applied: false,
      consumedCount: 0,
      shieldsAvailable: safeShields,
      addedShieldedKeys: [],
      shieldedDateKeys: existingShielded,
    };
  }
  const effectiveLast = effectiveStreakLastDateKey(params.lastPracticeDateKey, existingShielded);
  if (!effectiveLast) {
    return {
      applied: false,
      consumedCount: 0,
      shieldsAvailable: safeShields,
      addedShieldedKeys: [],
      shieldedDateKeys: existingShielded,
    };
  }
  const lastDays = parseDateKeyUtcDays(effectiveLast);
  const todayDays = parseDateKeyUtcDays(params.todayDateKey);
  if (lastDays === null || todayDays === null) {
    return {
      applied: false,
      consumedCount: 0,
      shieldsAvailable: safeShields,
      addedShieldedKeys: [],
      shieldedDateKeys: existingShielded,
    };
  }
  const missedDays = todayDays - lastDays - 1;
  if (missedDays < 1 || missedDays > safeShields) {
    return {
      applied: false,
      consumedCount: 0,
      shieldsAvailable: safeShields,
      addedShieldedKeys: [],
      shieldedDateKeys: existingShielded,
    };
  }
  const addedShieldedKeys: string[] = [];
  for (let offset = 1; offset <= missedDays; offset += 1) {
    addedShieldedKeys.push(utcDaysToDateKey(lastDays + offset));
  }
  const merged = Array.from(new Set([...addedShieldedKeys, ...existingShielded]))
    .sort((a, b) => b.localeCompare(a))
    .slice(0, 14);
  return {
    applied: true,
    consumedCount: missedDays,
    shieldsAvailable: safeShields - missedDays,
    addedShieldedKeys,
    shieldedDateKeys: merged,
  };
}

/**
 * Checks whether the streak is currently alive (active today, yesterday,
 * bridged by a Streak Shield, or within 1-day westward timezone skew).
 */
export function isStreakActiveTodayOrYesterday(
  lastDateKey: string | null,
  todayDateKey: string,
  shieldedDateKeys: readonly string[] = [],
): boolean {
  if (!lastDateKey) return false;
  const effectiveLast = effectiveStreakLastDateKey(lastDateKey, shieldedDateKeys) ?? lastDateKey;
  const prevDays = parseDateKeyUtcDays(effectiveLast);
  const todayDays = parseDateKeyUtcDays(todayDateKey);
  if (prevDays === null || todayDays === null) return false;
  const diff = todayDays - prevDays;
  return diff <= 1 && diff >= -1;
}

export function reconstructStreakDateKeys(
  lastDateKey: string | null,
  streakDays: number,
  maxDays = 14,
  shieldedDateKeys: readonly string[] = [],
): string[] {
  if (!lastDateKey || !Number.isFinite(streakDays) || streakDays <= 0) return [];
  const endDays = parseDateKeyUtcDays(lastDateKey);
  if (endDays === null) return [];
  const targetCount = Math.min(maxDays, Math.floor(streakDays));
  const shieldSet = new Set(shieldedDateKeys);
  const keys: string[] = [];
  let cursor = endDays;
  let guard = 0;
  while (keys.length < targetCount && guard < maxDays + 14) {
    const key = utcDaysToDateKey(cursor);
    if (!shieldSet.has(key) || cursor === endDays) {
      keys.push(key);
    }
    cursor -= 1;
    guard += 1;
  }
  return keys;
}

/**
 * Honest calendar-aware streak merger shared between offline client sync and
 * multi-device recovery: unions active + shielded dates, connects multi-day
 * offline chains, and never grafts expired streaks onto today.
 */
export function mergeStreakHistory(
  local: {
    lastPracticeDateKey: string | null;
    streakDays: number;
    bestStreakDays: number;
    activeDateKeys?: readonly string[];
    shieldedDateKeys?: readonly string[];
  },
  remote: {
    lastPracticeDateKey: string | null;
    streakDays: number;
    bestStreakDays?: number;
    activeDateKeys?: readonly string[];
    shieldedDateKeys?: readonly string[];
  },
): {
  lastPracticeDateKey: string | null;
  streakDays: number;
  bestStreakDays: number;
  activeDateKeys: string[];
  shieldedDateKeys: string[];
} {
  const localStreak = Number.isFinite(local.streakDays) && local.streakDays > 0 ? Math.min(3650, Math.floor(local.streakDays)) : 0;
  const remoteStreak = Number.isFinite(remote.streakDays) && remote.streakDays > 0 ? Math.min(3650, Math.floor(remote.streakDays)) : 0;
  const localBest = Math.max(localStreak, Number.isFinite(local.bestStreakDays) ? Math.min(3650, Math.max(0, Math.floor(local.bestStreakDays))) : 0);
  const remoteBest = Math.max(remoteStreak, Number.isFinite(remote.bestStreakDays ?? 0) ? Math.min(3650, Math.max(0, Math.floor(remote.bestStreakDays ?? 0))) : 0);

  const mergedShielded = Array.from(
    new Set([...(local.shieldedDateKeys ?? []), ...(remote.shieldedDateKeys ?? [])]),
  )
    .filter((key) => /^\d{4}-\d{2}-\d{2}$/.test(key))
    .sort((a, b) => b.localeCompare(a))
    .slice(0, 14);

  const localActiveSet = new Set<string>([
    ...(local.activeDateKeys ?? []),
    ...reconstructStreakDateKeys(local.lastPracticeDateKey, localStreak, 21, mergedShielded),
  ]);
  const remoteActiveSet = new Set<string>([
    ...(remote.activeDateKeys ?? []),
    ...reconstructStreakDateKeys(remote.lastPracticeDateKey, remoteStreak, 21, mergedShielded),
  ]);
  const unionActive = Array.from(new Set([...localActiveSet, ...remoteActiveSet]))
    .filter((key) => /^\d{4}-\d{2}-\d{2}$/.test(key))
    .sort((a, b) => b.localeCompare(a));
  const unionActiveSet = new Set(unionActive);

  // Strip any shielded date that actually became active on another device.
  const cleanedShielded = mergedShielded.filter((key) => !unionActiveSet.has(key));
  const cleanShieldSet = new Set(cleanedShielded);

  const localDate = local.lastPracticeDateKey && /^\d{4}-\d{2}-\d{2}$/.test(local.lastPracticeDateKey)
    ? local.lastPracticeDateKey
    : null;
  const remoteDate = remote.lastPracticeDateKey && /^\d{4}-\d{2}-\d{2}$/.test(remote.lastPracticeDateKey)
    ? remote.lastPracticeDateKey
    : null;

  if (!localDate && !remoteDate) {
    return {
      lastPracticeDateKey: null,
      streakDays: 0,
      bestStreakDays: Math.max(localBest, remoteBest),
      activeDateKeys: unionActive.slice(0, 21),
      shieldedDateKeys: cleanedShielded,
    };
  }

  const latestDate = localDate && remoteDate
    ? (localDate >= remoteDate ? localDate : remoteDate)
    : (localDate ?? remoteDate)!;
  const latestDays = parseDateKeyUtcDays(latestDate)!;

  // Walk backward from latestDate through contiguous active & shielded days.
  let walkedActive = 0;
  let earliestConnectedDay = latestDays;
  let cursor = latestDays;
  let guard = 0;
  while (guard < 60) {
    const key = utcDaysToDateKey(cursor);
    if (unionActiveSet.has(key)) {
      walkedActive += 1;
      earliestConnectedDay = cursor;
      cursor -= 1;
    } else if (cleanShieldSet.has(key) && walkedActive > 0) {
      earliestConnectedDay = cursor;
      cursor -= 1;
    } else {
      break;
    }
    guard += 1;
  }

  // Also preserve streaks longer than the 21-day key window when either side's
  // lastPracticeDateKey sits on or immediately adjacent to the connected chain.
  const sideChainTotal = (sideDate: string | null, sideStreak: number): number => {
    if (!sideDate || sideStreak <= 0) return 0;
    const effectiveSide = effectiveStreakLastDateKey(sideDate, cleanedShielded) ?? sideDate;
    const sideEnd = parseDateKeyUtcDays(sideDate);
    const sideEffEnd = parseDateKeyUtcDays(effectiveSide);
    if (sideEnd === null || sideEffEnd === null) return 0;
    if (sideEffEnd < earliestConnectedDay - 1) return 0;
    // Count how many active days in the connected chain are strictly AFTER sideDate.
    let activeAfterSide = 0;
    for (let d = sideEnd + 1; d <= latestDays; d += 1) {
      if (unionActiveSet.has(utcDaysToDateKey(d))) {
        activeAfterSide += 1;
      }
    }
    return Math.min(3650, sideStreak + activeAfterSide);
  };

  const nextStreak = Math.min(
    3650,
    Math.max(
      walkedActive,
      sideChainTotal(localDate, localStreak),
      sideChainTotal(remoteDate, remoteStreak),
    ),
  );
  const nextBest = Math.min(3650, Math.max(localBest, remoteBest, nextStreak));

  return {
    lastPracticeDateKey: latestDate,
    streakDays: nextStreak,
    bestStreakDays: nextBest,
    activeDateKeys: unionActive.slice(0, 21),
    shieldedDateKeys: cleanedShielded,
  };
}

export type WeeklyStreakDay = {
  key: string;
  shortLabel: string;
  fullLabel: string;
  completed: boolean;
  shielded: boolean;
  isToday: boolean;
  isFuture: boolean;
};

const RO_WEEK_DAYS = [
  { shortLabel: 'L', fullLabel: 'Luni' },
  { shortLabel: 'Ma', fullLabel: 'Marți' },
  { shortLabel: 'Mi', fullLabel: 'Miercuri' },
  { shortLabel: 'J', fullLabel: 'Joi' },
  { shortLabel: 'V', fullLabel: 'Vineri' },
  { shortLabel: 'S', fullLabel: 'Sâmbătă' },
  { shortLabel: 'D', fullLabel: 'Duminică' },
] as const;

/**
 * Builds the 7-day Monday-to-Sunday Romanian week strip for the streak sheet,
 * combining explicitly recorded local activity keys, Streak Shield days, and
 * reconstructed streak keys.
 */
export function buildWeeklyStreakCalendar(
  activeDateKeys: readonly string[],
  lastPracticeDateKey: string | null,
  streakDays: number,
  today = new Date(),
  shieldedDateKeys: readonly string[] = [],
): WeeklyStreakDay[] {
  const todayKey = getLocalDateKey(today);
  const todayUtc = parseDateKeyUtcDays(todayKey);
  if (todayUtc === null) return [];

  // JS getDay(): 0 = Sunday, 1 = Monday ... 6 = Saturday -> Monday offset 0..6
  const mondayOffset = (today.getDay() + 6) % 7;
  const mondayUtc = todayUtc - mondayOffset;

  const shieldSet = new Set<string>(shieldedDateKeys);
  const completedSet = new Set<string>([
    ...activeDateKeys,
    ...reconstructStreakDateKeys(lastPracticeDateKey, streakDays, 14, shieldedDateKeys),
  ]);

  return RO_WEEK_DAYS.map((meta, index) => {
    const dayUtc = mondayUtc + index;
    const key = utcDaysToDateKey(dayUtc);
    const completed = completedSet.has(key);
    return {
      key,
      shortLabel: meta.shortLabel,
      fullLabel: meta.fullLabel,
      completed,
      shielded: !completed && shieldSet.has(key),
      isToday: dayUtc === todayUtc,
      isFuture: dayUtc > todayUtc,
    };
  });
}

export type StreakMilestone = {
  days: number;
  title: string;
  shortLabel: string;
  caption: string;
};

export const STREAK_MILESTONES: readonly StreakMilestone[] = [
  { days: 3, title: 'Încălzire', shortLabel: '3z', caption: 'Start' },
  { days: 7, title: 'O săptămână completă', shortLabel: '7z', caption: '7 zile' },
  { days: 14, title: 'Ritm de examen', shortLabel: '14z', caption: 'Examen' },
  { days: 30, title: 'Constanță de top', shortLabel: '30z', caption: 'Top' },
  { days: 60, title: 'Campion de semestru', shortLabel: '60z', caption: '60 zile' },
  { days: 100, title: 'Legendă la mate', shortLabel: '100z', caption: '100 zile' },
] as const;

export type StreakMilestoneProgress = {
  milestones: readonly (StreakMilestone & {
    unlocked: boolean;
    activeReached: boolean;
    isNextTarget: boolean;
  })[];
  unlockedCount: number;
  nextMilestone: StreakMilestone | null;
  daysRemaining: number;
  progressRatio: number;
};

/**
 * Computes permanent trophy milestones (unlocked forever via `bestStreakDays`)
 * alongside active progress toward the next unachieved milestone.
 */
export function computeStreakMilestoneProgress(
  activeStreakDays: number,
  bestStreakDays = activeStreakDays,
): StreakMilestoneProgress {
  const safeActive = Number.isFinite(activeStreakDays) && activeStreakDays > 0
    ? Math.floor(activeStreakDays)
    : 0;
  const safeBest = Math.max(
    safeActive,
    Number.isFinite(bestStreakDays) && bestStreakDays > 0 ? Math.floor(bestStreakDays) : 0,
  );
  const nextIndex = STREAK_MILESTONES.findIndex((item) => item.days > safeBest);
  const nextMilestone = nextIndex >= 0 ? STREAK_MILESTONES[nextIndex] : null;
  const unlockedCount = nextIndex >= 0 ? nextIndex : STREAK_MILESTONES.length;
  const daysRemaining = nextMilestone ? Math.max(0, nextMilestone.days - safeActive) : 0;
  const progressRatio = nextMilestone
    ? Math.min(1, Math.max(0, safeActive / nextMilestone.days))
    : 1;

  return {
    milestones: STREAK_MILESTONES.map((item, idx) => ({
      ...item,
      unlocked: safeBest >= item.days,
      activeReached: safeActive >= item.days,
      isNextTarget: idx === nextIndex,
    })),
    unlockedCount,
    nextMilestone,
    daysRemaining,
    progressRatio,
  };
}

function parseSimpleNumeric(value: string): number | null {
  const fractionMatch = /^(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)$/.exec(value);
  if (fractionMatch) {
    const num = Number(fractionMatch[1]);
    const den = Number(fractionMatch[2]);
    if (Number.isFinite(num) && Number.isFinite(den) && den !== 0) {
      return num / den;
    }
    return null;
  }
  if (/^-?\d+(?:\.\d+)?$/.test(value)) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export function normalizeShortAnswer(raw: string): string {
  return raw
    .trim()
    .toLocaleLowerCase('ro-RO')
    .replace(/[−–—]/g, '-')
    .replace(/,/g, '.')
    .replace(/\s*(?:cm\^?3|cm³|cm\^?2|cm²|cm|m\^?2|m²|m|°|grade)\s*$/i, '')
    .replace(/\s+/g, '')
    .replace(/^(?:sqrt|radical)\((\d+(?:\.\d+)?)\)$/i, '√$1')
    .replace(/^√\((\d+(?:\.\d+)?)\)$/i, '√$1')
    .replace(/^\+/, '');
}

export function evaluatePracticeAnswer(
  question: PracticeQuestion,
  submission: { choiceIndex?: number; text?: string },
): boolean {
  if (question.kind === 'choice') {
    return typeof submission.choiceIndex === 'number' && submission.choiceIndex === question.correctIndex;
  }
  const normalizedInput = normalizeShortAnswer(submission.text ?? '');
  if (!normalizedInput) return false;

  const accepted = question.acceptedAnswers ?? [question.answerDisplay];
  const inputNumber = parseSimpleNumeric(normalizedInput);

  for (const candidate of accepted) {
    const normalizedCandidate = normalizeShortAnswer(candidate);
    if (normalizedInput === normalizedCandidate) return true;
    if (inputNumber !== null) {
      const candidateNumber = parseSimpleNumeric(normalizedCandidate);
      if (candidateNumber !== null && Math.abs(inputNumber - candidateNumber) < 1e-6) {
        return true;
      }
    }
  }
  return false;
}

function nextSeededRandom(state: { seed: number }): number {
  state.seed = (state.seed * 1664525 + 1013904223) >>> 0;
  return state.seed / 0x100000000;
}

function shuffleArray<T>(items: readonly T[], seed: number): T[] {
  const copy = [...items];
  const rng = { seed: (seed >>> 0) || 1 };
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(nextSeededRandom(rng) * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

export function shuffleQuestionChoices(question: PracticeQuestion, seed: number): PracticeQuestion {
  if (question.kind !== 'choice' || !question.choices || question.correctIndex === undefined) {
    return question;
  }
  const indexed = question.choices.map((choice, originalIndex) => ({
    choice,
    isCorrect: originalIndex === question.correctIndex,
  }));
  const shuffled = shuffleArray(indexed, seed);
  const nextCorrect = shuffled.findIndex((item) => item.isCorrect);
  return {
    ...question,
    choices: shuffled.map((item) => item.choice) as unknown as readonly [
      PracticeChoice,
      PracticeChoice,
      PracticeChoice,
      PracticeChoice,
    ],
    correctIndex: (nextCorrect >= 0 ? nextCorrect : 0) as 0 | 1 | 2 | 3,
  };
}

const PRACTICE_BY_ID = new Map<string, PracticeQuestion>(
  PRACTICE_BANK.map((item) => [item.id, item]),
);
const PRACTICE_BY_FORMULA = new Map<string, PracticeQuestion[]>();
for (const item of PRACTICE_BANK) {
  const list = PRACTICE_BY_FORMULA.get(item.formulaId);
  if (list) list.push(item);
  else PRACTICE_BY_FORMULA.set(item.formulaId, [item]);
}

export function getPracticeQuestionById(id: string): PracticeQuestion | undefined {
  return PRACTICE_BY_ID.get(id);
}

export function getPracticeQuestionsForFormula(formulaId: string): PracticeQuestion[] {
  return PRACTICE_BY_FORMULA.get(formulaId) ?? [];
}

export function selectPracticeQuestions(
  bank: readonly PracticeQuestion[],
  options: PracticeSelectionOptions,
): PracticeQuestion[] {
  const seed = options.seed ?? Date.now();
  const wrongSet = new Set(options.wrongIds ?? []);
  const masteredSet = new Set(options.masteredIds ?? []);

  // Targeted single-question drill (e.g. tapping a specific problem in Caiet -> De repetat).
  if (options.questionId) {
    const exact = bank.find((q) => q.id === options.questionId);
    if (exact) {
      return [shuffleQuestionChoices(exact, seed + 97)];
    }
  }

  const limit = options.limit ?? (options.mode === 'mistakes' ? Math.max(20, wrongSet.size) : 5);

  let pool: PracticeQuestion[];

  if (options.mode === 'mistakes') {
    pool = bank.filter((q) => wrongSet.has(q.id));
  } else if (options.mode === 'formula' && options.formulaId) {
    pool = bank.filter((q) => q.formulaId === options.formulaId);
  } else if (options.mode === 'category' && options.category) {
    const trackMatches = options.track
      ? bank.filter((q) => q.category === options.category && q.tracks.includes(options.track!))
      : bank.filter((q) => q.category === options.category);
    pool = trackMatches.length > 0
      ? trackMatches
      : bank.filter((q) => q.category === options.category);
  } else {
    pool = options.track ? bank.filter((q) => q.tracks.includes(options.track!)) : [...bank];
    if (pool.length === 0) pool = [...bank];
  }

  // Prioritize unmastered & previously missed questions, while keeping variety.
  const wrongItems = shuffleArray(pool.filter((q) => wrongSet.has(q.id)), seed + 11);
  const freshItems = shuffleArray(
    pool.filter((q) => !wrongSet.has(q.id) && !masteredSet.has(q.id)),
    seed + 29,
  );
  const masteredItems = shuffleArray(
    pool.filter((q) => !wrongSet.has(q.id) && masteredSet.has(q.id)),
    seed + 53,
  );

  const ordered = [...wrongItems, ...freshItems, ...masteredItems].slice(0, limit);
  return ordered.map((question, index) => shuffleQuestionChoices(question, seed + (index + 1) * 97));
}

export function computeCategoryStats(
  bank: readonly PracticeQuestion[],
  track: StudyTrackId | null,
  masteredIds: readonly string[],
  wrongIds: readonly string[],
): CategoryPracticeStat[] {
  const masteredSet = new Set(masteredIds);
  const wrongSet = new Set(wrongIds);
  const trackBank = track ? bank.filter((q) => q.tracks.includes(track)) : bank;

  return FORMULA_CATEGORIES
    .map((cat) => {
      const items = trackBank.filter((q) => q.category === cat.id);
      if (items.length === 0) return null;
      return {
        categoryId: cat.id,
        label: cat.label,
        shortLabel: cat.shortLabel,
        accent: cat.accent,
        total: items.length,
        mastered: items.filter((q) => masteredSet.has(q.id)).length,
        wrong: items.filter((q) => wrongSet.has(q.id)).length,
      };
    })
    .filter((item): item is CategoryPracticeStat => Boolean(item));
}

export function buildPracticePromptDocument(question: PracticeQuestion): MathDocumentDefinition {
  const categoryMeta = getFormulaCategoryMeta(question.category);
  const diffMeta = PRACTICE_DIFFICULTY_META[question.difficulty];
  const promptContent = question.renderedPrompt ?? resolveStudyContentBlocks(question.prompt);

  return {
    accessibilityLabel: `Exercițiu: ${question.title}`,
    variant: 'problem',
    sections: [
      {
        kind: 'heading',
        eyebrow: `${categoryMeta.shortLabel.toUpperCase()} · ${diffMeta.badge}${question.aiGenerated ? ' · AI' : ''}`,
        title: question.title,
        tone: question.aiGenerated ? 'lime' : 'violet',
      },
      {
        kind: 'content',
        content: promptContent,
      },
    ],
  };
}

export function buildPracticeExplanationDocument(question: PracticeQuestion): MathDocumentDefinition {
  const categoryMeta = getFormulaCategoryMeta(question.category);
  const explanationContent = question.renderedExplanation ?? resolveStudyContentBlocks(question.explanation);

  return {
    accessibilityLabel: `Explicație pas cu pas: ${question.title}`,
    variant: 'summary',
    sections: [
      {
        kind: 'answer',
        label: 'RĂSPUNS CORECT',
        caption: `${categoryMeta.shortLabel} · ${question.title}`,
        content: [{ type: 'text', text: question.answerDisplay, latex: '', spoken: '' }],
      },
      {
        kind: 'section_title',
        eyebrow: 'PAS CU PAS',
        title: 'Cum ajungi la rezultat',
      },
      {
        kind: 'content',
        content: explanationContent,
      },
    ],
  };
}
