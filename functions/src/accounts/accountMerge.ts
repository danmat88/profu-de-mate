import { createHash, randomUUID } from 'node:crypto';
import { getAuth } from 'firebase-admin/auth';
import {
  FieldPath,
  FieldValue,
  type Firestore,
  type Query,
  type Transaction,
  Timestamp,
} from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import {
  bucharestQuotaWindow,
  COMMERCIAL_PROFILE_RETENTION_MS,
  getCommercialConfig,
  reconcileStaleAnalysisReservations,
} from '../access/commercialAccess.js';
import { assertUserActive, finishAccountDeletion } from './userLifecycle.js';
import { analysisRequestState } from '../analysis/analysisRequests.js';
import { isCommercialPrincipalId } from '../access/commercialIdentity.js';

// Account selection can outlive a short callable timeout or an app restart.
// Keep the signed, installation-bound handoff recoverable without forcing the
// user to lose the anonymous notebook after Google authentication succeeds.
const MERGE_TICKET_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;
const COMPLETED_TICKET_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_EXAM_RECORDS = 24;
const VALID_EXAM_IDS = new Set(['en', 'bac_m1', 'bac_m2', 'bac_m3']);
const VALID_EXAM_SCOPES = new Set(['full', 's1', 's2', 's3']);

export type StoredExamRecord = {
  id: string;
  variantId: string;
  examId: 'en' | 'bac_m1' | 'bac_m2' | 'bac_m3';
  scope: 'full' | 's1' | 's2' | 's3';
  completedAt: string;
  awardedPoints: number;
  maxPoints: number;
  grade: number | null;
  elapsedSeconds: number;
  subjectPoints: { s1: number; s2: number; s3: number };
  pauseCount?: number;
};

function clampFinite(value: unknown, min: number, max: number): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Math.min(max, Math.max(min, value));
}

function sanitizeExamRecord(value: unknown): StoredExamRecord | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  const id = typeof raw.id === 'string' ? raw.id.trim() : '';
  const variantId = typeof raw.variantId === 'string' ? raw.variantId.trim() : '';
  const examId = typeof raw.examId === 'string' && VALID_EXAM_IDS.has(raw.examId)
    ? (raw.examId as StoredExamRecord['examId'])
    : null;
  const scope = typeof raw.scope === 'string' && VALID_EXAM_SCOPES.has(raw.scope)
    ? (raw.scope as StoredExamRecord['scope'])
    : null;
  const completedAt = typeof raw.completedAt === 'string' ? raw.completedAt.trim() : '';
  const maxPoints = clampFinite(raw.maxPoints, 1, 100);
  const awardedPoints = maxPoints === null ? null : clampFinite(raw.awardedPoints, 0, maxPoints);
  const grade = raw.grade === null ? null : clampFinite(raw.grade, 1, 10);
  const elapsedSeconds = clampFinite(raw.elapsedSeconds, 0, 86_400);
  const rawSubjects = raw.subjectPoints && typeof raw.subjectPoints === 'object'
    ? (raw.subjectPoints as Record<string, unknown>)
    : null;
  const s1 = rawSubjects ? clampFinite(rawSubjects.s1, 0, 100) : null;
  const s2 = rawSubjects ? clampFinite(rawSubjects.s2, 0, 100) : null;
  const s3 = rawSubjects ? clampFinite(rawSubjects.s3, 0, 100) : null;
  const rawPauseCount = raw.pauseCount === undefined ? undefined : clampFinite(raw.pauseCount, 0, 500);

  if (
    !id || id.length > 64
    || !variantId || variantId.length > 64
    || !examId || !scope
    || completedAt.length < 10 || completedAt.length > 40
    || awardedPoints === null || maxPoints === null
    || (raw.grade !== null && grade === null)
    || elapsedSeconds === null
    || s1 === null || s2 === null || s3 === null
  ) {
    return null;
  }

  return {
    id,
    variantId,
    examId,
    scope,
    completedAt,
    awardedPoints,
    maxPoints,
    grade,
    elapsedSeconds: Math.round(elapsedSeconds),
    subjectPoints: { s1, s2, s3 },
    ...(rawPauseCount !== undefined && rawPauseCount !== null ? { pauseCount: Math.round(rawPauseCount) } : {}),
  };
}

export function mergeExamRecords(targetRecords: unknown, sourceRecords: unknown): StoredExamRecord[] {
  const byId = new Map<string, StoredExamRecord>();
  for (const list of [targetRecords, sourceRecords]) {
    if (!Array.isArray(list)) continue;
    for (const entry of list) {
      const sanitized = sanitizeExamRecord(entry);
      if (sanitized && !byId.has(sanitized.id)) {
        byId.set(sanitized.id, sanitized);
      }
    }
  }
  return [...byId.values()]
    .sort((a, b) => (a.completedAt === b.completedAt ? a.id.localeCompare(b.id) : b.completedAt.localeCompare(a.completedAt)))
    .slice(0, MAX_EXAM_RECORDS);
}

function numeric(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

function transferHash(requestId: string): string {
  return createHash('sha256').update(`quota-transfer:${requestId}`, 'utf8').digest('hex');
}

function transferHashes(value: unknown): string[] {
  return stringArray(value).filter((item) => /^[a-f0-9]{64}$/.test(item));
}

function legacyTransferHashes(sourcePrincipalId: string, count: number): string[] {
  if (!isCommercialPrincipalId(sourcePrincipalId) || !sourcePrincipalId.startsWith('i_')) return [];
  return Array.from({ length: count }, (_, index) => (
    createHash('sha256')
      .update(`quota-transfer:legacy:${sourcePrincipalId}:${index}`, 'utf8')
      .digest('hex')
  ));
}

export function mergeConsumedUsage(
  targetUsed: unknown,
  targetRequestIds: unknown,
  targetTransferHashes: unknown,
  sourceTodayRequestIds: unknown,
  sourceTodayRetainedRequests: unknown,
  sourceTodayTransferHashes: unknown,
  sourcePrincipalId: string,
  limit: number,
): { used: number; requestIds: string[]; transferHashes: string[] } {
  const targetIds = stringArray(targetRequestIds);
  const sourceIds = stringArray(sourceTodayRequestIds);
  const targetHashes = new Set([
    ...transferHashes(targetTransferHashes),
    ...targetIds.map(transferHash),
  ]);
  const sourceRetainedHashes = [...new Set(transferHashes(sourceTodayTransferHashes))];
  const legacyRetainedCount = Math.max(
    0,
    numeric(sourceTodayRetainedRequests) - sourceRetainedHashes.length,
  );
  // Profiles minimized by the immediately previous schema retained only a
  // count. Derive stable, one-way placeholders from the already opaque
  // installation principal so reconnecting the same profile stays idempotent.
  const legacyHashes = legacyTransferHashes(sourcePrincipalId, legacyRetainedCount);
  const sourceHashes = [...new Set([
    ...sourceIds.map(transferHash),
    ...sourceRetainedHashes,
    ...legacyHashes,
  ])];
  const uniqueSourceAdds = sourceHashes.filter((hash) => !targetHashes.has(hash)).length;
  const requestIds = [...new Set([...targetIds, ...sourceIds])].slice(-limit);
  return {
    used: Math.min(
      limit,
      Math.max(numeric(targetUsed), targetIds.length) + uniqueSourceAdds,
    ),
    requestIds,
    transferHashes: [...new Set([
      ...transferHashes(targetTransferHashes),
      ...sourceHashes,
    ])].slice(-limit),
  };
}

export async function createAccountMergeTicket(
  db: Firestore,
  sourceUserId: string,
  sourcePrincipalId: string,
  now = Date.now(),
): Promise<string> {
  if (!isCommercialPrincipalId(sourcePrincipalId) || !sourcePrincipalId.startsWith('i_')) {
    throw new HttpsError('failed-precondition', 'Identitatea instalării nu este validă.');
  }
  const newTicket = randomUUID();
  const profileRef = db.collection('_commercialUsers').doc(sourcePrincipalId);
  return db.runTransaction(async (transaction) => {
    await assertUserActive(transaction, db, sourceUserId);
    const profile = await transaction.get(profileRef);
    const activeTicket = typeof profile.data()?.activeMergeTicket === 'string'
      ? profile.data()?.activeMergeTicket as string
      : null;
    const activeExpiry = profile.data()?.activeMergeExpiresAt instanceof Timestamp
      ? profile.data()?.activeMergeExpiresAt.toMillis()
      : 0;
    if (activeTicket && activeExpiry > now && /^[a-f0-9-]{36}$/i.test(activeTicket)) {
      const activeSnapshot = await transaction.get(db.collection('_accountMergeTickets').doc(activeTicket));
      if (activeSnapshot.data()?.sourceUserId === sourceUserId
        && activeSnapshot.data()?.sourcePrincipalId === sourcePrincipalId
        && activeSnapshot.data()?.state === 'issued') {
        return activeTicket;
      }
    }

    const expiresAt = Timestamp.fromMillis(now + MERGE_TICKET_LIFETIME_MS);
    transaction.create(db.collection('_accountMergeTickets').doc(newTicket), {
      sourceUserId,
      sourcePrincipalId,
      state: 'issued',
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      expiresAt,
    });
    transaction.set(profileRef, {
      userId: sourceUserId,
      principalId: sourcePrincipalId,
      activeMergeTicket: newTicket,
      activeMergeExpiresAt: expiresAt,
      updatedAt: FieldValue.serverTimestamp(),
      expiresAt: Timestamp.fromMillis(now + COMMERCIAL_PROFILE_RETENTION_MS),
    }, { merge: true });
    return newTicket;
  });
}

async function assertMergeSource(transaction: Transaction, db: Firestore, uid: string, ticket: string): Promise<void> {
  const marker = await transaction.get(db.collection('_accountLifecycle').doc(uid));
  if (marker.data()?.state !== 'merging' || marker.data()?.ticket !== ticket) {
    throw new HttpsError('aborted', 'Transferul datelor nu mai este activ.');
  }
}

async function copyLessons(db: Firestore, sourceUserId: string, targetUserId: string, ticket: string): Promise<number> {
  const source = db.collection('users').doc(sourceUserId).collection('lessons');
  const target = db.collection('users').doc(targetUserId).collection('lessons');
  let copied = 0;
  let lastId: string | null = null;
  while (true) {
    const page = await db.runTransaction(async (transaction) => {
      await assertUserActive(transaction, db, targetUserId);
      await assertMergeSource(transaction, db, sourceUserId, ticket);
      let query = source.orderBy(FieldPath.documentId()).limit(4);
      if (lastId) query = query.startAfter(lastId);
      const snapshot = await transaction.get(query);
      const refs = snapshot.docs.map((document) => target.doc(document.id));
      const existing = await Promise.all(refs.map((ref) => transaction.get(ref)));
      let count = 0;
      snapshot.docs.forEach((document, index) => {
        if (!existing[index].exists) { transaction.create(refs[index], document.data()); count += 1; }
      });
      return { count, size: snapshot.size, lastId: snapshot.docs.at(-1)?.id ?? null };
    });
    copied += page.count;
    lastId = page.lastId;
    if (page.size < 4) return copied;
  }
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

function sanitizeDateKeysServer(value: unknown, limit: number): string[] {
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

function reconstructDateKeysServer(
  lastDateKey: string | null,
  streakDays: number,
  maxDays: number,
  shieldedDateKeys: readonly string[],
): string[] {
  if (!lastDateKey || streakDays <= 0) return [];
  const endDays = parseDateKeyUtcDays(lastDateKey);
  if (endDays === null) return [];
  const target = Math.min(maxDays, Math.floor(streakDays));
  const shieldSet = new Set(shieldedDateKeys);
  const keys: string[] = [];
  let cursor = endDays;
  let guard = 0;
  while (keys.length < target && guard < maxDays + 14) {
    const key = utcDaysToDateKey(cursor);
    if (!shieldSet.has(key) || cursor === endDays) {
      keys.push(key);
    }
    cursor -= 1;
    guard += 1;
  }
  return keys;
}

function effectiveLastDateServer(lastDateKey: string | null, shieldedDateKeys: readonly string[]): string | null {
  if (!lastDateKey) return null;
  const startDays = parseDateKeyUtcDays(lastDateKey);
  if (startDays === null || shieldedDateKeys.length === 0) return lastDateKey;
  const shieldSet = new Set(shieldedDateKeys);
  let frontier = startDays;
  for (let i = 0; i < 14; i += 1) {
    if (!shieldSet.has(utcDaysToDateKey(frontier + 1))) break;
    frontier += 1;
  }
  return utcDaysToDateKey(frontier);
}

/**
 * Honestly merges two accounts' daily streak & Serie 2.0 progress without ever
 * grafting an expired streak onto a newer date while properly bridging adjacent
 * or shielded consecutive study chains.
 */
export function mergeStudyStreakFields(
  tgt: Record<string, unknown>,
  src: Record<string, unknown>,
): {
  streakDays: number;
  bestStreakDays: number;
  lastPracticeDateKey: string | null;
  activeDateKeys: string[];
  dailyXp: number;
  dailyXpDateKey: string | null;
  shieldsAvailable: number;
  shieldedDateKeys: string[];
  totalStudyActivities: number;
} {
  const tgtDate = typeof tgt.lastPracticeDateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(tgt.lastPracticeDateKey)
    ? tgt.lastPracticeDateKey
    : null;
  const srcDate = typeof src.lastPracticeDateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(src.lastPracticeDateKey)
    ? src.lastPracticeDateKey
    : null;
  const tgtStreak = Math.min(3650, numeric(tgt.streakDays));
  const srcStreak = Math.min(3650, numeric(src.streakDays));
  const tgtBest = Math.min(3650, Math.max(tgtStreak, numeric(tgt.bestStreakDays)));
  const srcBest = Math.min(3650, Math.max(srcStreak, numeric(src.bestStreakDays)));

  const mergedShieldedRaw = sanitizeDateKeysServer([
    ...(Array.isArray(tgt.shieldedDateKeys) ? tgt.shieldedDateKeys : []),
    ...(Array.isArray(src.shieldedDateKeys) ? src.shieldedDateKeys : []),
  ], 14);

  const unionActive = sanitizeDateKeysServer([
    ...(Array.isArray(tgt.activeDateKeys) ? tgt.activeDateKeys : []),
    ...(Array.isArray(src.activeDateKeys) ? src.activeDateKeys : []),
    ...reconstructDateKeysServer(tgtDate, tgtStreak, 21, mergedShieldedRaw),
    ...reconstructDateKeysServer(srcDate, srcStreak, 21, mergedShieldedRaw),
  ], 60);
  const unionActiveSet = new Set(unionActive);
  const shieldedDateKeys = mergedShieldedRaw.filter((key) => !unionActiveSet.has(key));
  const shieldSet = new Set(shieldedDateKeys);

  let lastPracticeDateKey: string | null = null;
  let streakDays = 0;

  if (tgtDate || srcDate) {
    lastPracticeDateKey = tgtDate && srcDate
      ? (tgtDate >= srcDate ? tgtDate : srcDate)
      : (tgtDate ?? srcDate)!;
    const latestDays = parseDateKeyUtcDays(lastPracticeDateKey)!;

    let walkedActive = 0;
    let earliestConnected = latestDays;
    let cursor = latestDays;
    let guard = 0;
    while (guard < 60) {
      const key = utcDaysToDateKey(cursor);
      if (unionActiveSet.has(key)) {
        walkedActive += 1;
        earliestConnected = cursor;
        cursor -= 1;
      } else if (shieldSet.has(key) && walkedActive > 0) {
        earliestConnected = cursor;
        cursor -= 1;
      } else {
        break;
      }
      guard += 1;
    }

    const sideTotal = (sideDate: string | null, sideStreak: number): number => {
      if (!sideDate || sideStreak <= 0) return 0;
      const sideEnd = parseDateKeyUtcDays(sideDate);
      const effSide = effectiveLastDateServer(sideDate, shieldedDateKeys) ?? sideDate;
      const effEnd = parseDateKeyUtcDays(effSide);
      if (sideEnd === null || effEnd === null || effEnd < earliestConnected - 1) return 0;
      let activeAfter = 0;
      for (let d = sideEnd + 1; d <= latestDays; d += 1) {
        if (unionActiveSet.has(utcDaysToDateKey(d))) activeAfter += 1;
      }
      return Math.min(3650, sideStreak + activeAfter);
    };

    streakDays = Math.min(
      3650,
      Math.max(walkedActive, sideTotal(tgtDate, tgtStreak), sideTotal(srcDate, srcStreak)),
    );
  }

  const bestStreakDays = Math.min(3650, Math.max(tgtBest, srcBest, streakDays));
  const shieldsAvailable = Math.min(2, Math.max(numeric(tgt.shieldsAvailable), numeric(src.shieldsAvailable)));

  const tgtXpDate = typeof tgt.dailyXpDateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(tgt.dailyXpDateKey)
    ? tgt.dailyXpDateKey
    : null;
  const srcXpDate = typeof src.dailyXpDateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(src.dailyXpDateKey)
    ? src.dailyXpDateKey
    : null;
  const tgtXp = tgtXpDate ? Math.min(10000, numeric(tgt.dailyXp)) : 0;
  const srcXp = srcXpDate ? Math.min(10000, numeric(src.dailyXp)) : 0;

  let dailyXpDateKey: string | null = null;
  let dailyXp = 0;
  if (tgtXpDate && srcXpDate) {
    if (tgtXpDate === srcXpDate) {
      dailyXpDateKey = tgtXpDate;
      dailyXp = Math.min(10000, tgtXp + srcXp);
    } else if (tgtXpDate > srcXpDate) {
      dailyXpDateKey = tgtXpDate;
      dailyXp = tgtXp;
    } else {
      dailyXpDateKey = srcXpDate;
      dailyXp = srcXp;
    }
  } else if (tgtXpDate) {
    dailyXpDateKey = tgtXpDate;
    dailyXp = tgtXp;
  } else if (srcXpDate) {
    dailyXpDateKey = srcXpDate;
    dailyXp = srcXp;
  }

  const totalStudyActivities = Math.min(
    1000000,
    Math.max(
      numeric(tgt.totalStudyActivities) + numeric(src.totalStudyActivities),
      numeric(tgt.sessionsCompleted) + numeric(src.sessionsCompleted),
    ),
  );

  return {
    streakDays,
    bestStreakDays,
    lastPracticeDateKey,
    activeDateKeys: unionActive.slice(0, 21),
    dailyXp,
    dailyXpDateKey,
    shieldsAvailable,
    shieldedDateKeys,
    totalStudyActivities,
  };
}

async function mergeStudyProgress(db: Firestore, sourceUserId: string, targetUserId: string, ticket: string): Promise<void> {
  const sourceRef = db.collection('users').doc(sourceUserId).collection('studyProgress').doc('summary');
  const targetRef = db.collection('users').doc(targetUserId).collection('studyProgress').doc('summary');
  await db.runTransaction(async (transaction) => {
    await assertUserActive(transaction, db, targetUserId);
    await assertMergeSource(transaction, db, sourceUserId, ticket);
    const [sourceSnap, targetSnap] = await Promise.all([
      transaction.get(sourceRef),
      transaction.get(targetRef),
    ]);
    if (!sourceSnap.exists) return;
    const src = sourceSnap.data() ?? {};
    const tgt = targetSnap.data() ?? {};

    const favoriteFormulaIds = [...new Set([
      ...stringArray(tgt.favoriteFormulaIds),
      ...stringArray(src.favoriteFormulaIds),
    ])].slice(0, 100);
    const exploredFormulaIds = [...new Set([
      ...stringArray(tgt.exploredFormulaIds),
      ...stringArray(src.exploredFormulaIds),
    ])].slice(0, 120);
    const masteredQuestionIds = [...new Set([
      ...stringArray(tgt.masteredQuestionIds),
      ...stringArray(src.masteredQuestionIds),
    ])].slice(0, 250);
    const masteredSet = new Set(masteredQuestionIds);
    const wrongQuestionIds = [...new Set([
      ...stringArray(tgt.wrongQuestionIds),
      ...stringArray(src.wrongQuestionIds),
    ])].filter((id) => !masteredSet.has(id)).slice(0, 120);

    const streakMerged = mergeStudyStreakFields(tgt, src);
    const examRecords = mergeExamRecords(tgt.examRecords, src.examRecords);
    const mergedTrack = tgt.hasChosenTrack === true && typeof tgt.track === 'string'
      ? tgt.track
      : src.hasChosenTrack === true && typeof src.track === 'string'
        ? src.track
        : typeof tgt.track === 'string'
          ? tgt.track
          : typeof src.track === 'string'
            ? src.track
            : 'en';

    transaction.set(targetRef, {
      track: mergedTrack,
      hasChosenTrack: tgt.hasChosenTrack === true || src.hasChosenTrack === true,
      favoriteFormulaIds,
      exploredFormulaIds,
      masteredQuestionIds,
      wrongQuestionIds,
      streakDays: streakMerged.streakDays,
      bestStreakDays: streakMerged.bestStreakDays,
      lastPracticeDateKey: streakMerged.lastPracticeDateKey,
      activeDateKeys: streakMerged.activeDateKeys,
      dailyXp: streakMerged.dailyXp,
      dailyXpDateKey: streakMerged.dailyXpDateKey,
      shieldsAvailable: streakMerged.shieldsAvailable,
      shieldedDateKeys: streakMerged.shieldedDateKeys,
      totalStudyActivities: streakMerged.totalStudyActivities,
      sessionsCompleted: Math.min(100000, numeric(tgt.sessionsCompleted) + numeric(src.sessionsCompleted)),
      totalAnswered: Math.min(1000000, numeric(tgt.totalAnswered) + numeric(src.totalAnswered)),
      totalCorrect: Math.min(
        Math.min(1000000, numeric(tgt.totalAnswered) + numeric(src.totalAnswered)),
        numeric(tgt.totalCorrect) + numeric(src.totalCorrect),
      ),
      examRecords,
      updatedAt: FieldValue.serverTimestamp(),
    });
    // Atomically remove source summary in the same transaction so a retry after
    // a later failure cannot double-count cumulative practice totals.
    transaction.delete(sourceRef);
  });
}

async function reassignFeedback(db: Firestore, sourceUserId: string, targetUserId: string, ticket: string): Promise<void> {
  const BATCH_SIZE = 25;
  while (true) {
    const count = await db.runTransaction(async (transaction) => {
      await assertUserActive(transaction, db, targetUserId);
      await assertMergeSource(transaction, db, sourceUserId, ticket);
      const snapshot = await transaction.get(
        db.collection('feedback').where('userId', '==', sourceUserId).select().limit(BATCH_SIZE),
      );
      snapshot.docs.forEach((document) => transaction.update(document.ref, { userId: targetUserId }));
      return snapshot.size;
    });
    if (count < BATCH_SIZE) return;
  }
}
async function deleteQueryInBatches(db: Firestore, query: Query): Promise<void> {
  while (true) {
    const snapshot = await query.select().limit(400).get();
    if (snapshot.empty) return;
    const batch = db.batch();
    snapshot.docs.forEach((document) => batch.delete(document.ref));
    await batch.commit();
  }
}

export async function cleanupMergedSource(db: Firestore, sourceUserId: string): Promise<void> {
  await Promise.all([
    db.recursiveDelete(db.collection('users').doc(sourceUserId)),
    deleteQueryInBatches(db, db.collection('_aiUsage').where('userId', '==', sourceUserId)),
    deleteQueryInBatches(db, db.collection('_analysisRequests').where('userId', '==', sourceUserId)),
    deleteQueryInBatches(db, db.collection('_commercialReservations').where('userId', '==', sourceUserId)),
    db.collection('_commercialUsers').doc(`s_${sourceUserId}`).delete(),
    db.collection('_feedbackRateLimits').doc(sourceUserId).delete(),
  ]);
  await getAuth().deleteUser(sourceUserId).catch((error: unknown) => {
    const code = error && typeof error === 'object' ? (error as { code?: unknown }).code : undefined;
    if (code !== 'auth/user-not-found') throw error;
  });
  await finishAccountDeletion(db, sourceUserId);
}

export async function completeAccountMerge(args: {
  db: Firestore;
  ticket: string;
  targetUserId: string;
  targetPrincipalId: string;
  expectedSourcePrincipalId: string;
  now?: number;
}): Promise<{ merged: true; copiedLessons: number }> {
  const now = args.now ?? Date.now();
  if (!isCommercialPrincipalId(args.targetPrincipalId) || !args.targetPrincipalId.startsWith('g_')) {
    throw new HttpsError('failed-precondition', 'Identitatea Google nu este validă.');
  }
  if (!isCommercialPrincipalId(args.expectedSourcePrincipalId) || !args.expectedSourcePrincipalId.startsWith('i_')) {
    throw new HttpsError('failed-precondition', 'Identitatea instalării nu este validă.');
  }
  const ticketRef = args.db.collection('_accountMergeTickets').doc(args.ticket);
  const ticketSnapshot = await ticketRef.get();
  const ticket = ticketSnapshot.data();
  const sourceUserId = typeof ticket?.sourceUserId === 'string' ? ticket.sourceUserId : null;
  const sourcePrincipalId = typeof ticket?.sourcePrincipalId === 'string' ? ticket.sourcePrincipalId : null;
  if (!sourceUserId || sourcePrincipalId !== args.expectedSourcePrincipalId) {
    throw new HttpsError('failed-precondition', 'Legătura dintre conturi nu este validă.');
  }
  const keepsSameUser = sourceUserId === args.targetUserId;
  const expiresAt = ticket?.expiresAt instanceof Timestamp ? ticket.expiresAt.toMillis() : 0;
  if (ticket?.state === 'issued' && expiresAt < now) {
    throw new HttpsError('deadline-exceeded', 'Conectarea a expirat. Încearcă din nou.', { mergeReason: 'ticket_expired' });
  }
  if (ticket?.state === 'completed' && ticket?.targetUserId !== args.targetUserId) {
    throw new HttpsError('permission-denied', 'Această legătură a fost deja folosită.');
  }

  // Reconcile any stale guest reservations before locking & merging usage.
  await reconcileStaleAnalysisReservations(args.db, sourcePrincipalId, now).catch(() => 0);

  const alreadyCompleted = await args.db.runTransaction(async (transaction) => {
    await assertUserActive(transaction, args.db, args.targetUserId);
    const current = await transaction.get(ticketRef);
    const data = current.data();
    if (data?.sourceUserId !== sourceUserId || data?.sourcePrincipalId !== args.expectedSourcePrincipalId) {
      throw new HttpsError('failed-precondition', 'Legătura dintre conturi nu este validă.');
    }
    if (data?.state === 'completed') {
      if (data.targetUserId !== args.targetUserId) throw new HttpsError('permission-denied', 'Legătura a fost deja folosită.');
      return true;
    }
    if (data?.state !== 'issued' && data?.state !== 'merging') throw new HttpsError('failed-precondition', 'Legătura nu este activă.');
    if (data.state === 'issued' && (!(data.expiresAt instanceof Timestamp) || data.expiresAt.toMillis() < now)) {
      throw new HttpsError('deadline-exceeded', 'Conectarea a expirat.', { mergeReason: 'ticket_expired' });
    }
    if (data?.state === 'merging' && data?.targetUserId !== args.targetUserId) {
      throw new HttpsError('aborted', 'Conturile sunt deja în curs de conectare.');
    }
    const [analyses, activeReservations] = await Promise.all([
      transaction.get(args.db.collection('_analysisRequests').where('userId', '==', sourceUserId).where('state', '==', 'processing')),
      transaction.get(args.db.collection('_commercialReservations').where('userId', '==', sourceUserId).where('state', '==', 'reserved')),
    ]);
    if (analyses.docs.some((doc) => analysisRequestState(doc.data(), now) === 'processing')) {
      throw new HttpsError('aborted', 'Așteaptă finalizarea analizei înainte să conectezi contul.');
    }
    const FRESH_RESERVATION_MS = 5 * 60 * 1000;
    const hasFreshReservation = activeReservations.docs.some((doc) => {
      const reservedAt = doc.data()?.reservedAt;
      return reservedAt instanceof Timestamp && now - reservedAt.toMillis() < FRESH_RESERVATION_MS;
    });
    if (hasFreshReservation) {
      throw new HttpsError('aborted', 'Așteaptă finalizarea acțiunii AI înainte să conectezi contul.');
    }
    if (!keepsSameUser) {
      const markerRef = args.db.collection('_accountLifecycle').doc(sourceUserId);
      const marker = await transaction.get(markerRef);
      if (marker.exists && (marker.data()?.state !== 'merging' || marker.data()?.ticket !== args.ticket)) throw new HttpsError('aborted', 'Datele sursă nu mai pot fi transferate.');
      transaction.set(markerRef, { state: 'merging', ticket: args.ticket, updatedAt: FieldValue.serverTimestamp() });
    }
    transaction.update(ticketRef, {
      state: 'merging',
      targetUserId: args.targetUserId,
      targetPrincipalId: args.targetPrincipalId,
      updatedAt: FieldValue.serverTimestamp(),
      // A frozen source requires this ticket for recovery. TTL must not remove
      // it while a partial transfer is waiting for a retry or operator action.
      expiresAt: FieldValue.delete(),
    });
  });

  if (alreadyCompleted) {
    if (!keepsSameUser) await cleanupMergedSource(args.db, sourceUserId);
    return { merged: true, copiedLessons: 0 };
  }
  const copiedLessons = keepsSameUser ? 0 : await copyLessons(args.db, sourceUserId, args.targetUserId, args.ticket);
  if (!keepsSameUser) {
    await mergeStudyProgress(args.db, sourceUserId, args.targetUserId, args.ticket);
    await reassignFeedback(args.db, sourceUserId, args.targetUserId, args.ticket);
  }

  const commercialConfig = await getCommercialConfig(args.db, now);
  const window = bucharestQuotaWindow(now);
  const sourceProfileRef = args.db.collection('_commercialUsers').doc(sourcePrincipalId);
  const sourceDailyRef = args.db.collection('_commercialUsage').doc(`${sourcePrincipalId}_${window.day}`);
  const targetProfileRef = args.db.collection('_commercialUsers').doc(args.targetPrincipalId);
  const targetDailyRef = args.db.collection('_commercialUsage').doc(`${args.targetPrincipalId}_${window.day}`);
  const targetEntitlementRef = args.db.collection('_commercialEntitlements').doc(args.targetPrincipalId);

  await args.db.runTransaction(async (transaction) => {
    await assertUserActive(transaction, args.db, args.targetUserId);
    if (!keepsSameUser) await assertMergeSource(transaction, args.db, sourceUserId, args.ticket);
    const [currentTicket, sourceProfile, sourceDaily, targetDaily, targetEntitlement] = await Promise.all([
      transaction.get(ticketRef),
      transaction.get(sourceProfileRef),
      transaction.get(sourceDailyRef),
      transaction.get(targetDailyRef),
      transaction.get(targetEntitlementRef),
    ]);
    const data = currentTicket.data();
    if (data?.targetUserId !== args.targetUserId || !['merging', 'completed'].includes(data?.state)) {
      throw new HttpsError('aborted', 'Legătura dintre conturi nu mai este validă.');
    }
    if (data.state === 'completed') return;

    const entitlementData = targetEntitlement.data();
    const entitlementExpiry = entitlementData?.expiresAt instanceof Timestamp ? entitlementData.expiresAt.toMillis() : null;
    const premiumActive = entitlementData?.active === true && (entitlementExpiry === null || entitlementExpiry > now);

    // Paid Pro/Max allowances are strictly account-bound and must never be
    // reduced by anonymous or shared-device usage from the same phone.
    if (!premiumActive) {
      const dailyLimit = commercialConfig.freeDailyLimit;
      const targetUsed = numeric(targetDaily.data()?.requests);

      const sourceDailyData = sourceDaily.data();
      // When another Google account also spent free requests on this shared
      // phone (`hasNonGuestUsage === true`), transfer only genuine guest
      // requests into this target's cloud counter so User A's usage cannot
      // poison User B on User B's other devices. (Shared-device anti-abuse
      // stays enforced locally via `deviceDaily`.)
      const sharedWithGoogle = sourceDailyData?.hasNonGuestUsage === true;
      const sourceDailyRequestIds = sharedWithGoogle
        ? stringArray(sourceDailyData?.guestRequestIds)
        : stringArray(sourceDailyData?.requestIds);
      const sourceDailyTransferHashes = sharedWithGoogle
        ? transferHashes(sourceDailyData?.guestTransferHashes)
        : transferHashes(sourceDailyData?.transferHashes);
      const sourceDailyRetainedRequests = sharedWithGoogle
        ? 0
        : Math.max(0, numeric(sourceDailyData?.requests) - sourceDailyRequestIds.length);

      const legacySameDay = sourceProfile.data()?.welcomeTodayDay === window.day;
      const legacyRequestIds = legacySameDay ? stringArray(sourceProfile.data()?.welcomeTodayRequestIds) : [];
      const legacyTransferHashes = legacySameDay ? transferHashes(sourceProfile.data()?.welcomeTodayTransferHashes) : [];
      const legacyRetainedRequests = legacySameDay ? numeric(sourceProfile.data()?.welcomeTodayRetainedRequests) : 0;

      const sourceTodayRequestIds = [...new Set([...sourceDailyRequestIds, ...legacyRequestIds])];
      const sourceTodayTransferHashes = [...new Set([...sourceDailyTransferHashes, ...legacyTransferHashes])];
      const sourceTodayRetainedRequests = Math.max(sourceDailyRetainedRequests, legacyRetainedRequests);
      const merged = mergeConsumedUsage(
        targetUsed,
        targetDaily.data()?.requestIds,
        targetDaily.data()?.transferHashes,
        sourceTodayRequestIds,
        sourceTodayRetainedRequests,
        sourceTodayTransferHashes,
        sourcePrincipalId,
        dailyLimit,
      );

      transaction.set(targetDailyRef, {
        principalId: args.targetPrincipalId,
        day: window.day,
        requests: merged.used,
        requestIds: merged.requestIds,
        transferHashes: merged.transferHashes,
        updatedAt: FieldValue.serverTimestamp(),
        expiresAt: Timestamp.fromMillis(now + 35 * 24 * 60 * 60 * 1000),
      }, { merge: true });
    }
    transaction.set(targetProfileRef, {
      userId: args.targetUserId,
      principalId: args.targetPrincipalId,
      mergedAnonymousAccountAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      expiresAt: Timestamp.fromMillis(now + COMMERCIAL_PROFILE_RETENTION_MS),
    }, { merge: true });
    transaction.set(sourceProfileRef, {
      userId: keepsSameUser ? sourceUserId : FieldValue.delete(),
      principalId: sourcePrincipalId,
      welcomeLocked: FieldValue.delete(),
      linkedAccountPrincipalId: args.targetPrincipalId,
      linkedAccountUserId: args.targetUserId,
      activeMergeTicket: FieldValue.delete(),
      activeMergeExpiresAt: FieldValue.delete(),
      updatedAt: FieldValue.serverTimestamp(),
      expiresAt: Timestamp.fromMillis(now + COMMERCIAL_PROFILE_RETENTION_MS),
    }, { merge: true });
    transaction.update(ticketRef, {
      state: 'completed',
      completedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      expiresAt: Timestamp.fromMillis(now + COMPLETED_TICKET_RETENTION_MS),
    });
  });

  if (!keepsSameUser) await cleanupMergedSource(args.db, sourceUserId);
  return { merged: true, copiedLessons };
}
