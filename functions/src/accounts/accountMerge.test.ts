import assert from 'node:assert/strict';
import test from 'node:test';
import { mergeConsumedUsage, mergeExamRecords, mergeStudyStreakFields } from './accountMerge.js';

test('merges guest use into the linked daily allowance without granting a bonus', () => {
  const sourcePrincipalId = `i_${'1'.repeat(64)}`;
  const merged = mergeConsumedUsage(
    2,
    ['google-1', 'google-2'],
    [],
    ['guest-1', 'guest-2', 'guest-3'],
    0,
    [],
    sourcePrincipalId,
    5,
  );
  assert.equal(merged.used, 5);
  assert.deepEqual(merged.requestIds, ['google-1', 'google-2', 'guest-1', 'guest-2', 'guest-3']);
  assert.equal(merged.transferHashes.length, 3);
  merged.transferHashes.forEach((hash) => assert.match(hash, /^[a-f0-9]{64}$/));
  const deduplicated = mergeConsumedUsage(2, ['same', 'google-2'], [], ['same', 'guest-1'], 0, [], sourcePrincipalId, 5);
  assert.equal(deduplicated.used, 3);
  assert.deepEqual(deduplicated.requestIds, ['same', 'google-2', 'guest-1']);
  assert.equal(mergeConsumedUsage(29, [], [], ['guest-1', 'guest-2'], 0, [], sourcePrincipalId, 30).used, 30);
});

test('merges a privacy-minimized same-day guest count without resetting or double charging it', () => {
  const sourcePrincipalId = `i_${'2'.repeat(64)}`;
  const first = mergeConsumedUsage(0, [], [], [], 2, [], sourcePrincipalId, 5);
  assert.equal(first.used, 2);
  assert.equal(first.transferHashes.length, 2);
  const repeated = mergeConsumedUsage(
    first.used,
    first.requestIds,
    first.transferHashes,
    [],
    2,
    [],
    sourcePrincipalId,
    5,
  );
  assert.equal(repeated.used, 2);
  assert.deepEqual(repeated.transferHashes, first.transferHashes);
  assert.equal(mergeConsumedUsage(1, ['google-1'], [], ['guest-new'], 2, [], sourcePrincipalId, 5).used, 4);
});

test('one-way transfer hashes deduplicate previously merged guest requests exactly', () => {
  const sourcePrincipalId = `i_${'3'.repeat(64)}`;
  const first = mergeConsumedUsage(0, [], [], ['guest-1', 'guest-2'], 0, [], sourcePrincipalId, 5);
  const reconnected = mergeConsumedUsage(
    first.used,
    first.requestIds,
    first.transferHashes,
    [],
    2,
    first.transferHashes,
    sourcePrincipalId,
    5,
  );
  assert.equal(reconnected.used, 2);
  assert.deepEqual(reconnected.requestIds, ['guest-1', 'guest-2']);
});

test('merges exam simulation records across guest and Google accounts without duplicates and caps at 24', () => {
  const base = {
    id: 'exam-1',
    variantId: 'bac-m1-1',
    examId: 'bac_m1' as const,
    scope: 'full' as const,
    completedAt: '2026-11-24T10:00:00.000Z',
    awardedPoints: 92,
    maxPoints: 100,
    grade: 9.2,
    elapsedSeconds: 5100,
    subjectPoints: { s1: 30, s2: 27, s3: 25 },
    pauseCount: 0,
  };
  const guestNewer = {
    ...base,
    id: 'exam-guest',
    completedAt: '2026-11-25T08:30:00.000Z',
    awardedPoints: 88,
    grade: 8.8,
    pauseCount: 2,
  };
  const merged = mergeExamRecords(
    [base, { id: 'bad', examId: 'unknown', awardedPoints: 500 }],
    [base, guestNewer],
  );
  assert.deepEqual(merged.map((item) => item.id), ['exam-guest', 'exam-1']);
  assert.equal(merged[0].pauseCount, 2);
  assert.equal(merged[1].grade, 9.2);
  assert.equal(merged[1].pauseCount, 0);

  const many = Array.from({ length: 30 }, (_, index) => ({
    ...base,
    id: `exam-many-${index}`,
    completedAt: `2026-11-20T00:00:${String(index).padStart(2, '0')}.000Z`,
  }));
  const capped = mergeExamRecords([guestNewer], many);
  assert.equal(capped.length, 24);
  assert.equal(capped[0].id, 'exam-guest');
});

test('mergeStudyStreakFields never resurrects expired streaks and bridges consecutive or shielded chains', () => {
  // 1. Expired 20-day streak from a month ago merged with today's 1-day guest streak must stay 1 day (best 20).
  const expiredMerge = mergeStudyStreakFields(
    { streakDays: 20, bestStreakDays: 20, lastPracticeDateKey: '2026-11-01', shieldsAvailable: 1 },
    { streakDays: 1, bestStreakDays: 1, lastPracticeDateKey: '2026-12-01', dailyXp: 15, dailyXpDateKey: '2026-12-01' },
  );
  assert.equal(expiredMerge.lastPracticeDateKey, '2026-12-01');
  assert.equal(expiredMerge.streakDays, 1);
  assert.equal(expiredMerge.bestStreakDays, 20);
  assert.equal(expiredMerge.shieldsAvailable, 1);
  assert.equal(expiredMerge.dailyXp, 15);
  assert.equal(expiredMerge.dailyXpDateKey, '2026-12-01');

  // 2. Adjacent multi-day offline chain connects cleanly onto existing cloud streak (5 + 2 = 7).
  const connected = mergeStudyStreakFields(
    {
      streakDays: 5,
      bestStreakDays: 5,
      lastPracticeDateKey: '2026-11-30',
      activeDateKeys: ['2026-11-30', '2026-11-29', '2026-11-28', '2026-11-27', '2026-11-26'],
      shieldsAvailable: 2,
      totalStudyActivities: 9,
    },
    {
      streakDays: 2,
      bestStreakDays: 2,
      lastPracticeDateKey: '2026-12-02',
      activeDateKeys: ['2026-12-02', '2026-12-01'],
      shieldsAvailable: 1,
      totalStudyActivities: 3,
    },
  );
  assert.equal(connected.lastPracticeDateKey, '2026-12-02');
  assert.equal(connected.streakDays, 7);
  assert.equal(connected.bestStreakDays, 7);
  assert.equal(connected.shieldsAvailable, 2);
  assert.equal(connected.totalStudyActivities, 12);

  // 3. Shielded gap bridges two accounts cleanly and sums same-day XP.
  const shieldedBridge = mergeStudyStreakFields(
    {
      streakDays: 3,
      lastPracticeDateKey: '2026-11-30',
      shieldedDateKeys: ['2026-12-01'],
      dailyXp: 15,
      dailyXpDateKey: '2026-12-02',
    },
    {
      streakDays: 1,
      lastPracticeDateKey: '2026-12-02',
      dailyXp: 15,
      dailyXpDateKey: '2026-12-02',
    },
  );
  assert.equal(shieldedBridge.streakDays, 4);
  assert.equal(shieldedBridge.dailyXp, 30);
});
