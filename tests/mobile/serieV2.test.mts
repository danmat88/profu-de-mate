import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import {
  buildWeeklyStreakCalendar,
  computeStreakMilestoneProgress,
  computeStreakShieldAutoSave,
  DAILY_STREAK_IGNITION_XP,
  DAILY_XP_GOAL,
  isStreakActiveTodayOrYesterday,
  MAX_STREAK_SHIELDS,
  mergeStreakHistory,
  STREAK_MILESTONES,
} from '../../src/features/practice/utils/practiceEngine.ts';
import { subscribeAppToastBus, type AppToastEvent } from '../../src/shared/services/toastBus.ts';
import { serviceLoader } from '../helpers/loadService.mts';

test('Serie 2.0 pure engine: timezone skew tolerance, permanent trophies, shield auto-save, and multi-day offline chain merge', () => {
  // Bug 1 fix: 1-day westward timezone skew must NOT zero out an active streak.
  assert.equal(isStreakActiveTodayOrYesterday('2026-12-03', '2026-12-02'), true);
  assert.equal(isStreakActiveTodayOrYesterday('2026-12-03', '2026-12-03'), true);
  assert.equal(isStreakActiveTodayOrYesterday('2026-12-03', '2026-12-04'), true);
  assert.equal(isStreakActiveTodayOrYesterday('2026-12-03', '2026-12-05'), false);

  // Streak Shield auto-save covers 1 missed day and keeps streak alive + renders cyan shielded day.
  const autoSave = computeStreakShieldAutoSave({
    streakDays: 5,
    lastPracticeDateKey: '2026-11-30', // Mon
    shieldsAvailable: 1,
    shieldedDateKeys: [],
    todayDateKey: '2026-12-02', // Wed (missed Tue Dec 1)
  });
  assert.equal(autoSave.applied, true);
  assert.equal(autoSave.consumedCount, 1);
  assert.equal(autoSave.shieldsAvailable, 0);
  assert.deepEqual(autoSave.addedShieldedKeys, ['2026-12-01']);
  assert.equal(
    isStreakActiveTodayOrYesterday('2026-11-30', '2026-12-02', autoSave.shieldedDateKeys),
    true,
  );

  // Weekly calendar marks Tue Dec 1 as shielded (NOT green completed).
  const wed = new Date(2026, 11, 2, 12, 0, 0); // Wed Dec 2, 2026
  const week = buildWeeklyStreakCalendar(
    ['2026-11-30'],
    '2026-11-30',
    1,
    wed,
    autoSave.shieldedDateKeys,
  );
  assert.equal(week[0]?.completed, true); // Mon
  assert.equal(week[1]?.completed, false); // Tue
  assert.equal(week[1]?.shielded, true); // Tue protected by shield
  assert.equal(week[2]?.isToday, true); // Wed pending

  // Bug 3 fix: multi-day offline chain (2 local days) connects cleanly onto 5-day remote streak -> 7 days!
  const bridged = mergeStreakHistory(
    {
      lastPracticeDateKey: '2026-12-03',
      streakDays: 2,
      bestStreakDays: 2,
      activeDateKeys: ['2026-12-03', '2026-12-02'],
    },
    {
      lastPracticeDateKey: '2026-12-01',
      streakDays: 5,
      bestStreakDays: 5,
      activeDateKeys: ['2026-12-01', '2026-11-30', '2026-11-29', '2026-11-28', '2026-11-27'],
    },
  );
  assert.equal(bridged.streakDays, 7);
  assert.equal(bridged.bestStreakDays, 7);
  assert.equal(bridged.lastPracticeDateKey, '2026-12-03');

  // Expired streaks must STILL never be grafted onto today.
  const unbridged = mergeStreakHistory(
    { lastPracticeDateKey: '2026-12-03', streakDays: 2, bestStreakDays: 2 },
    { lastPracticeDateKey: '2026-11-01', streakDays: 20, bestStreakDays: 20 },
  );
  assert.equal(unbridged.streakDays, 2);
  assert.equal(unbridged.bestStreakDays, 20);

  // Permanent trophies stay unlocked via bestStreakDays even after active streak resets.
  assert.deepEqual(STREAK_MILESTONES.map((m) => m.days), [3, 7, 14, 30, 60, 100]);
  const trophies = computeStreakMilestoneProgress(2, 14);
  assert.equal(trophies.unlockedCount, 3);
  assert.equal(trophies.milestones[0]?.unlocked, true);
  assert.equal(trophies.milestones[1]?.unlocked, true);
  assert.equal(trophies.milestones[2]?.unlocked, true);
  assert.equal(trophies.milestones[2]?.activeReached, false);
  assert.equal(trophies.nextMilestone?.days, 30);
});

test('Serie 2.0 storage: honest 15 XP ignition, 30 XP daily goal, shield reward at day 3, auto-save toast, and honest activity counter', () => {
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
  const bus = load('src/shared/services/toastBus.ts');
  const toasts: AppToastEvent[] = [];
  const unsub = bus.subscribeAppToastBus((event: AppToastEvent) => {
    toasts.push(event);
  });

  try {
    // 1. A single wrong answer awards 5 XP (< 15 XP) and must NOT falsely ignite the streak.
    storage.recordPracticeAnswer('q-1', false, true);
    let state = storage.getPracticeState();
    assert.equal(state.streakDays, 0);
    assert.equal(state.dailyXp, 5);
    assert.equal(toasts.length, 0);

    // 2. A correct answer (+10 XP -> 15 XP total) ignites today's streak and emits flagship streak toast.
    storage.recordPracticeAnswer('q-2', true, true);
    state = storage.getPracticeState();
    assert.equal(state.streakDays, 1);
    assert.equal(state.dailyXp, DAILY_STREAK_IGNITION_XP);
    assert.equal(toasts.length, 1);
    assert.equal(toasts[0]?.tone, 'streak');
    assert.equal(toasts[0]?.icon, 'flame');

    // 3. Reaching 30 XP emits the gold daily goal celebration toast.
    storage.awardBonusDailyXp(DAILY_XP_GOAL - DAILY_STREAK_IGNITION_XP);
    state = storage.getPracticeState();
    assert.equal(state.dailyXp, DAILY_XP_GOAL);
    assert.equal(toasts.length, 2);
    assert.equal(toasts[1]?.tone, 'gold');

    // 4. Consecutive 3-day streak earns +1 Streak Shield, and missing day 4 auto-consumes it on day 5!
    storage.clearPracticeLocalState();
    toasts.length = 0;
    storage.recordDailyStudyActivity({ todayKey: '2026-11-28', xp: 15 });
    storage.recordDailyStudyActivity({ todayKey: '2026-11-29', xp: 15 });
    storage.recordDailyStudyActivity({ todayKey: '2026-11-30', xp: 15 });
    state = storage.getPracticeState();
    assert.equal(state.streakDays, 3);
    assert.equal(state.shieldsAvailable, 1);
    assert.equal(state.totalStudyActivities, 3);
    assert.match(toasts.at(-1)?.subtitle ?? '', /Scut de serie/i);

    // Missed 2026-12-01, opened app on 2026-12-02 -> shield auto-saves the 3-day streak!
    const savedByShield = storage.checkAndApplyStreakShield('2026-12-02');
    assert.equal(savedByShield, true);
    state = storage.getPracticeState();
    assert.equal(state.shieldsAvailable, 0);
    assert.deepEqual(Array.from(state.shieldedDateKeys), ['2026-12-01']);
    assert.equal(storage.getActiveStreakDays(state, '2026-12-02'), 3);
    assert.equal(toasts.at(-1)?.tone, 'cyan');
    assert.equal(toasts.at(-1)?.icon, 'shield');

    // Earning 15 XP on 2026-12-02 advances the protected streak cleanly from 3 -> 4!
    storage.recordDailyStudyActivity({ todayKey: '2026-12-02', xp: 15 });
    state = storage.getPracticeState();
    assert.equal(state.streakDays, 4);
    assert.equal(state.bestStreakDays, 4);
    assert.ok(state.shieldsAvailable <= MAX_STREAK_SHIELDS);
  } finally {
    unsub();
    storage.clearPracticeLocalState();
  }
});

test('Serie 2.0 UI wiring: always-visible Home streak pill, live midnight hook, and zero raw flame emoji on summary', async () => {
  const [studioSrc, homeSurfaceSrc, practiceSummarySrc, streakSheetSrc, examResultSrc, summarySrc] = await Promise.all([
    readFile(path.resolve('src/app/screens/StudioScreen.tsx'), 'utf8'),
    readFile(path.resolve('src/features/home/components/HomeSurface.tsx'), 'utf8'),
    readFile(path.resolve('src/features/practice/screens/PracticeSummaryScreen.tsx'), 'utf8'),
    readFile(path.resolve('src/features/practice/components/StreakInfoSheet.tsx'), 'utf8'),
    readFile(path.resolve('src/features/exams/screens/ExamResultScreen.tsx'), 'utf8'),
    readFile(path.resolve('src/features/lessons/screens/SummaryScreen.tsx'), 'utf8'),
  ]);

  assert.match(studioSrc, /useTodayDateKey/);
  assert.match(studioSrc, /checkAndApplyStreakShield/);
  assert.match(studioSrc, /<StreakInfoSheet/);
  assert.match(homeSurfaceSrc, /onOpenStreak/);
  assert.match(homeSurfaceSrc, /homeStreakPill/);
  assert.doesNotMatch(practiceSummarySrc, /🔥/);
  assert.match(practiceSummarySrc, /useTodayDateKey/);
  assert.match(streakSheetSrc, /SCUTURI DE SERIE/);
  assert.match(streakSheetSrc, /TROFEE PERMANENTE/);
  assert.match(streakSheetSrc, /OBIECTIV ZILNIC/);
  assert.match(examResultSrc, /streakResultPill/);
  assert.match(summarySrc, /heroStreakBadge/);

  // Keep toastBus subscription import verified live.
  let seen = 0;
  const unsub = subscribeAppToastBus(() => { seen += 1; });
  unsub();
  assert.equal(seen, 0);
});
