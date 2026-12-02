import { randomUUID } from 'node:crypto';
import { deleteQueryInBatches } from './infrastructure/cleanup.js';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore, Timestamp } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions';
import { defineSecret } from 'firebase-functions/params';
import { HttpsError, onCall, onRequest } from 'firebase-functions/v2/https';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { analysisRequestState, assertAnalysisLease, claimAnalysisRequest, failAnalysisRequest, REQUEST_CACHE_MS, type CachedResponse } from './analysis/analysisRequests.js';
import { assertUserActive, beginAccountDeletion, finishAccountDeletion } from './accounts/userLifecycle.js';
import { completeAccountMerge, createAccountMergeTicket } from './accounts/accountMerge.js';
import {
  commercialPrincipalFromAuthToken,
  hasRecentGoogleAuthentication,
  installationPrincipalId,
  validInstallationToken,
  type CommercialPrincipal,
} from './access/commercialIdentity.js';
import {
  bindInstallationToAccount,
  consumeProviderAttempt,
  getCommercialConfig,
  identityFromAuthToken,
  readCommercialAccess,
  readCommercialAccessWithBindingCheck,
  reconcileStaleAnalysisReservations,
  refundAnalysisQuota,
  reserveAnalysisQuota,
  settleAnalysisQuota,
} from './access/commercialAccess.js';
import { initializeFeedbackRecord, submitFeedback } from './feedback/feedbackService.js';
import {
  minimizeInstallationProfileForDeletion,
  removeOrRetainCommercialUsage,
  unlinkCommercialInstallations,
} from './accounts/dataDeletion.js';
import { ProviderCircuitBreaker } from './analysis/providerCircuitBreaker.js';
import { ENFORCE_APP_CHECK } from './infrastructure/releaseSecurity.js';
import type { RenderedMathAnalysis } from './analysis/mathRenderer.js';
import { getAIAnalysisConfig } from './infrastructure/runtimeConfig.js';

if (getApps().length === 0) initializeApp();

const db = getFirestore();
const openAiApiKey = defineSecret('OPENAI_API_KEY');
const commercialIdentityHmacKey = defineSecret('COMMERCIAL_IDENTITY_HMAC_KEY');
// Firebase loads this non-secret flag from the Functions environment both
// during discovery and at runtime. Until RevenueCat is configured for real,
// its endpoints do not exist and the CLI cannot request placeholder secrets.
const revenueCatEnabled = process.env.PROFU_ENABLE_REVENUECAT === 'true';
const revenueCatSecrets = revenueCatEnabled ? {
  apiKey: defineSecret('REVENUECAT_SECRET_API_KEY'),
  webhookAuth: defineSecret('REVENUECAT_WEBHOOK_AUTH'),
  webhookSigning: defineSecret('REVENUECAT_WEBHOOK_SIGNING_SECRET'),
} : null;
// Each workload has its own least-privilege identity; never fall back to the default Editor account.
const AI_RUNTIME_SERVICE_ACCOUNT = 'profu-ai-runtime@profu-de-mate-danmat88.iam.gserviceaccount.com';
const DATA_RUNTIME_SERVICE_ACCOUNT = 'profu-data-runtime@profu-de-mate-danmat88.iam.gserviceaccount.com';
const CLEANUP_RUNTIME_SERVICE_ACCOUNT = 'profu-cleanup-runtime@profu-de-mate-danmat88.iam.gserviceaccount.com';
const WEBHOOK_LEASE_MS = 2 * 60 * 1000;
const providerCircuit = new ProviderCircuitBreaker();

function safeErrorDescriptor(error: unknown): { name: string; code?: string } {
  if (!error || typeof error !== 'object') return { name: typeof error };
  const value = error as { name?: unknown; code?: unknown };
  return {
    name: typeof value.name === 'string' ? value.name.slice(0, 80) : 'UnknownError',
    ...(typeof value.code === 'string' ? { code: value.code.slice(0, 80) } : {}),
  };
}

function shouldTripCircuitBreaker(error: unknown): boolean {
  if (error instanceof HttpsError) return false;
  if (error && typeof error === 'object') {
    const status = (error as { status?: unknown }).status;
    if (typeof status === 'number' && status >= 400 && status < 500 && status !== 408 && status !== 429) {
      return false;
    }
  }
  return true;
}

function requestCommercialPrincipal(token: unknown, userId: string, installationToken?: unknown): CommercialPrincipal {
  return commercialPrincipalFromAuthToken(token, userId, commercialIdentityHmacKey.value(), installationToken);
}

function installationTokenFromData(data: unknown): string {
  const value = data && typeof data === 'object'
    ? (data as { installationToken?: unknown }).installationToken
    : undefined;
  if (!validInstallationToken(value)) {
    throw new HttpsError('invalid-argument', 'Identitatea instalării nu este validă.');
  }
  return value;
}

function pendingMergeTicketsFromData(data: unknown): string[] {
  const value = data && typeof data === 'object'
    ? (data as { pendingMergeTickets?: unknown }).pendingMergeTickets
    : undefined;
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 5
    || value.some((ticket) => typeof ticket !== 'string' || !/^[a-f0-9-]{36}$/i.test(ticket))) {
    throw new HttpsError('invalid-argument', 'Starea conectării contului nu este validă.');
  }
  return [...new Set(value as string[])];
}

async function removePendingMergeSourcesForDeletion(
  ticketIds: readonly string[],
  installationPrincipal: string,
  currentUserId: string,
): Promise<void> {
  if (ticketIds.length === 0) return;
  const ticketRefs = ticketIds.map((ticket) => db.collection('_accountMergeTickets').doc(ticket));
  const snapshots = await db.getAll(...ticketRefs);
  const sourceUserIds = new Set<string>();
  const ownedTickets = snapshots.filter((snapshot) => {
    const data = snapshot.data();
    const targetBelongsToAccount = data?.targetUserId === undefined || data?.targetUserId === currentUserId;
    if (data?.sourcePrincipalId !== installationPrincipal || !targetBelongsToAccount) return false;
    if (typeof data?.sourceUserId === 'string' && data.sourceUserId !== currentUserId) {
      sourceUserIds.add(data.sourceUserId);
    }
    return true;
  });

  const deletableSourceIds = new Set<string>();
  const protectedSourceIds = new Set<string>();
  await Promise.all([...sourceUserIds].map(async (sourceUserId) => {
    try {
      const userRecord = await getAuth().getUser(sourceUserId);
      // Never delete a source UID that was already linked to Google or another
      // non-anonymous provider (e.g., via linkWithCredential before a failed merge).
      if (userRecord.providerData.length > 0) {
        protectedSourceIds.add(sourceUserId);
        logger.warn('Skipped pending merge source deletion for non-anonymous account');
        return;
      }
      deletableSourceIds.add(sourceUserId);
    } catch (error: unknown) {
      const code = error && typeof error === 'object' ? (error as { code?: unknown }).code : undefined;
      if (code === 'auth/user-not-found') {
        deletableSourceIds.add(sourceUserId);
        return;
      }
      throw error;
    }
  }));

  await Promise.all([...deletableSourceIds].map(async (sourceUserId) => {
    await beginAccountDeletion(db, sourceUserId);
    await Promise.all([
      db.recursiveDelete(db.collection('users').doc(sourceUserId)),
      deleteQueryInBatches(db, db.collection('feedback').where('userId', '==', sourceUserId)),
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
  }));

  const deletableTickets = ownedTickets.filter((ticket) => {
    const sourceId = ticket.data()?.sourceUserId;
    if (typeof sourceId === 'string' && protectedSourceIds.has(sourceId)) {
      return ticket.data()?.targetUserId === currentUserId;
    }
    return true;
  });
  if (deletableTickets.length > 0) {
    const batch = db.batch();
    deletableTickets.forEach((ticket) => batch.delete(ticket.ref));
    await batch.commit();
  }
}

export const analyzeMathImage = onCall({
  region: 'europe-west1',
  serviceAccount: AI_RUNTIME_SERVICE_ACCOUNT,
  memory: '1GiB',
  cpu: 1,
  timeoutSeconds: 120,
  maxInstances: 6,
  concurrency: 4,
  enforceAppCheck: ENFORCE_APP_CHECK,
  secrets: [openAiApiKey, commercialIdentityHmacKey],
}, async (request) => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Trebuie să pornești aplicația din nou.');
  }

  const [
    { parseAnalyzeRequest },
    { createMathProvider },
    { PROVIDER_CALL_TIMEOUT_MS, PROVIDER_MEDIUM_CALL_TIMEOUT_MS, runProviderPipeline },
    { assertFirestoreSafeAnalysis },
  ] = await Promise.all([
    import('./analysis/validation.js'),
    import('./analysis/aiProvider.js'),
    import('./analysis/providerPipeline.js'),
    import('./analysis/documentSize.js'),
  ]);

  const input = parseAnalyzeRequest(request.data);
  const requestRef = db.collection('_analysisRequests').doc(`${request.auth.uid}_${input.requestId}`);
  const claim = await claimAnalysisRequest(db, request.auth.uid, input);
  if (claim.response) return claim.response;

  let commercialPrincipal: CommercialPrincipal | null = null;
  let quotaReserved = false;
  let circuitProbeActive = false;

  try {
    const aiConfig = await getAIAnalysisConfig(db);
    if (!aiConfig.enabled) {
      throw new HttpsError('unavailable', 'Profu’ este într-o scurtă pauză tehnică. Încearcă din nou peste câteva minute.');
    }
    if (!providerCircuit.canRequest()) {
      throw new HttpsError('unavailable', 'Profu’ este într-o scurtă pauză tehnică. Încearcă din nou peste un minut.');
    }
    circuitProbeActive = true;

    const installationPrincipal = installationPrincipalId(input.installationToken, commercialIdentityHmacKey.value());
    commercialPrincipal = requestCommercialPrincipal(request.auth.token, request.auth.uid, input.installationToken);
    const reservedAccess = await reserveAnalysisQuota(
      db,
      request.auth.uid,
      input.requestId,
      commercialPrincipal,
      Date.now(),
      installationPrincipal,
    );
    quotaReserved = true;
    const reasoningEffort = reservedAccess.premium.tier === 'max' ? 'medium' : 'low';
    const provider = createMathProvider(openAiApiKey.value(), undefined, undefined, reasoningEffort);
    let result: RenderedMathAnalysis;

    try {
      result = await runProviderPipeline({
        ...input,
        callTimeoutMs: reasoningEffort === 'medium' ? PROVIDER_MEDIUM_CALL_TIMEOUT_MS : PROVIDER_CALL_TIMEOUT_MS,
        beforeGenerate: async () => {
          await consumeProviderAttempt(db, aiConfig.maxDailyRequests, Date.now(), request.auth!.uid);
          logger.info('Provider attempt reserved', { mode: input.mode });
        },
        generate: (providerRequest, context) => provider.generate(providerRequest, context),
        onRejected: (event, error) => {
          logger.warn('Structured math response rejected', {
            call: event.call,
            mode: input.mode,
            requestKind: event.requestKind,
            stage: event.stage,
            issues: event.issues,
            ...(event.stage === 'schema' ? {} : safeErrorDescriptor(error)),
          });
        },
      });
      providerCircuit.recordSuccess();
      circuitProbeActive = false;
    } catch (error) {
      if (shouldTripCircuitBreaker(error)) providerCircuit.recordFailure();
      else providerCircuit.releaseProbe();
      circuitProbeActive = false;
      throw error;
    }

    assertFirestoreSafeAnalysis(result);
    const lessonRef = result.status === 'ready'
      ? db.collection('users').doc(request.auth.uid).collection('lessons').doc(input.requestId)
      : null;

    const response: CachedResponse = { lessonId: lessonRef?.id ?? null, result };
    await settleAnalysisQuota(
      db,
      commercialPrincipal.principalId,
      input.requestId,
      result.status === 'ready',
      (transaction) => {
        if (lessonRef) {
          transaction.set(lessonRef, {
            ...result,
            model: provider.model,
            isFavorite: false,
            expiresAt: Timestamp.fromMillis(Date.now() + REQUEST_CACHE_MS),
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
        transaction.set(requestRef, {
          userId: request.auth!.uid,
          state: 'completed',
          response,
          updatedAt: FieldValue.serverTimestamp(),
          expiresAt: Timestamp.fromMillis(Date.now() + REQUEST_CACHE_MS),
        }, { merge: true });
      },
      undefined,
      (transaction) => assertAnalysisLease(transaction, db, request.auth!.uid, input.requestId, claim.leaseId),
      { expectedUserId: request.auth.uid },
      { countTowardsRefundCap: result.status !== 'ready' },
    );

    logger.info('Math problem analyzed', {
      inputKind: input.kind ?? 'image',
      status: result.status,
      mode: result.mode,
      stored: Boolean(lessonRef),
    });

    return response;
  } catch (error) {
    if (circuitProbeActive) providerCircuit.releaseProbe();
    if (quotaReserved && commercialPrincipal) {
      await refundAnalysisQuota(
        db,
        commercialPrincipal.principalId,
        input.requestId,
        undefined,
        (transaction) => assertAnalysisLease(transaction, db, request.auth!.uid, input.requestId, claim.leaseId),
        { expectedUserId: request.auth.uid },
      ).catch(() => undefined);
    }
    await failAnalysisRequest(db, request.auth.uid, input.requestId, claim.leaseId).catch(() => undefined);
    if (error instanceof HttpsError) throw error;
    logger.error('Math analysis failed', safeErrorDescriptor(error));
    throw new HttpsError('internal', 'Nu am putut analiza problema acum. Încearcă din nou.');
  }
});

export const getAnalysisStatus = onCall({
  region: 'europe-west1',
  serviceAccount: AI_RUNTIME_SERVICE_ACCOUNT,
  memory: '512MiB',
  cpu: 1,
  timeoutSeconds: 20,
  maxInstances: 15,
  concurrency: 40,
  enforceAppCheck: ENFORCE_APP_CHECK,
}, async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sesiunea nu este validă.');
  const { parseAnalysisStatusRequest } = await import('./analysis/validation.js');
  const { requestId } = parseAnalysisStatusRequest(request.data);
  const snapshot = await db.runTransaction(async (transaction) => {
    await assertUserActive(transaction, db, request.auth!.uid);
    return transaction.get(db.collection('_analysisRequests').doc(`${request.auth!.uid}_${requestId}`));
  });
  if (!snapshot.exists) return { state: 'missing' as const };

  const data = snapshot.data();
  const state = analysisRequestState(data);
  if (state === 'completed') return { state, response: data!.response as CachedResponse };
  return { state };
});

export const generatePracticeExercise = onCall({
  region: 'europe-west1',
  serviceAccount: AI_RUNTIME_SERVICE_ACCOUNT,
  memory: '1GiB',
  cpu: 1,
  timeoutSeconds: 95,
  maxInstances: 6,
  concurrency: 4,
  enforceAppCheck: ENFORCE_APP_CHECK,
  secrets: [openAiApiKey, commercialIdentityHmacKey],
}, async (request) => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Trebuie să pornești aplicația din nou.');
  }

  const [
    { parseGeneratePracticeRequest },
    { generateRenderedPracticeExercise, PracticeProviderError },
  ] = await Promise.all([
    import('./study/practiceSchema.js'),
    import('./study/practiceService.js'),
  ]);

  const input = parseGeneratePracticeRequest(request.data);
  const installationPrincipal = installationPrincipalId(input.installationToken, commercialIdentityHmacKey.value());
  const commercialPrincipal = requestCommercialPrincipal(request.auth.token, request.auth.uid, input.installationToken);
  const reservationKey = `practice_${input.requestId}`;
  const leaseId = randomUUID();
  let quotaReserved = false;
  let circuitProbeActive = false;

  try {
    const aiConfig = await getAIAnalysisConfig(db);
    if (!aiConfig.enabled) {
      throw new HttpsError('unavailable', 'Profu’ este într-o scurtă pauză tehnică. Încearcă din nou peste câteva minute.');
    }
    if (!providerCircuit.canRequest()) {
      throw new HttpsError('unavailable', 'Profu’ este într-o scurtă pauză tehnică. Încearcă din nou peste un minut.');
    }
    circuitProbeActive = true;

    const reservedAccess = await reserveAnalysisQuota(
      db,
      request.auth.uid,
      reservationKey,
      commercialPrincipal,
      Date.now(),
      installationPrincipal,
      { allowExistingReserved: false, leaseId },
    );
    quotaReserved = true;

    let exercise;
    try {
      exercise = await generateRenderedPracticeExercise({
        apiKey: openAiApiKey.value(),
        request: input,
        reasoningEffort: reservedAccess.premium.tier === 'max' ? 'medium' : 'low',
        beforeGenerate: async () => {
          await consumeProviderAttempt(db, aiConfig.maxDailyRequests, Date.now(), request.auth!.uid);
          logger.info('Practice AI attempt reserved', { track: input.track, category: input.category, difficulty: input.difficulty });
        },
        onRejected: (event) => {
          logger.warn('Practice AI response rejected', {
            attempt: event.attempt,
            stage: event.stage,
            issues: event.issues,
            track: input.track,
            category: input.category,
          });
        },
      });
      providerCircuit.recordSuccess();
      circuitProbeActive = false;
    } catch (error) {
      if (shouldTripCircuitBreaker(error)) providerCircuit.recordFailure();
      else providerCircuit.releaseProbe();
      circuitProbeActive = false;
      if (error instanceof PracticeProviderError) {
        throw new HttpsError(error.httpCode, error.userMessage);
      }
      throw error;
    }

    await settleAnalysisQuota(
      db,
      commercialPrincipal.principalId,
      reservationKey,
      true,
      () => undefined,
      undefined,
      undefined,
      { expectedUserId: request.auth.uid, expectedLeaseId: leaseId },
    );
    logger.info('Practice AI exercise generated', {
      track: input.track,
      category: input.category,
      difficulty: input.difficulty,
    });
    return { exercise };
  } catch (error) {
    if (circuitProbeActive) providerCircuit.releaseProbe();
    if (quotaReserved) {
      await refundAnalysisQuota(
        db,
        commercialPrincipal.principalId,
        reservationKey,
        undefined,
        undefined,
        { expectedUserId: request.auth.uid, expectedLeaseId: leaseId },
      ).catch(() => undefined);
    }
    if (error instanceof HttpsError) throw error;
    logger.error('Practice AI exercise failed', safeErrorDescriptor(error));
    throw new HttpsError('internal', 'Nu am putut genera exercițiul acum. Încearcă din nou.');
  }
});

export const gradeExamSolution = onCall({
  region: 'europe-west1',
  serviceAccount: AI_RUNTIME_SERVICE_ACCOUNT,
  memory: '1GiB',
  cpu: 1,
  timeoutSeconds: 100,
  maxInstances: 6,
  concurrency: 4,
  enforceAppCheck: ENFORCE_APP_CHECK,
  secrets: [openAiApiKey, commercialIdentityHmacKey],
}, async (request) => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Trebuie să pornești aplicația din nou.');
  }

  const [
    { parseGradeExamSolutionRequest },
    { ExamGradingProviderError, gradeExamSolutionWithAi },
  ] = await Promise.all([
    import('./study/examGradingSchema.js'),
    import('./study/examGradingService.js'),
  ]);

  const input = parseGradeExamSolutionRequest(request.data);
  const installationPrincipal = installationPrincipalId(input.installationToken, commercialIdentityHmacKey.value());
  const commercialPrincipal = requestCommercialPrincipal(request.auth.token, request.auth.uid, input.installationToken);
  const reservationKey = `grade_${input.requestId}`;
  const leaseId = randomUUID();
  let quotaReserved = false;
  let circuitProbeActive = false;

  try {
    const aiConfig = await getAIAnalysisConfig(db);
    if (!aiConfig.enabled) {
      throw new HttpsError('unavailable', 'Profu’ este într-o scurtă pauză tehnică. Încearcă din nou peste câteva minute.');
    }
    if (!providerCircuit.canRequest()) {
      throw new HttpsError('unavailable', 'Profu’ este într-o scurtă pauză tehnică. Încearcă din nou peste un minut.');
    }
    circuitProbeActive = true;

    const reservedAccess = await reserveAnalysisQuota(
      db,
      request.auth.uid,
      reservationKey,
      commercialPrincipal,
      Date.now(),
      installationPrincipal,
      { allowExistingReserved: false, leaseId },
    );
    quotaReserved = true;

    let grading;
    try {
      grading = await gradeExamSolutionWithAi({
        apiKey: openAiApiKey.value(),
        request: input,
        reasoningEffort: reservedAccess.premium.tier === 'max' ? 'medium' : 'low',
        beforeGenerate: async () => {
          await consumeProviderAttempt(db, aiConfig.maxDailyRequests, Date.now(), request.auth!.uid);
          logger.info('Exam grading AI attempt reserved', { examId: input.examId, maxPoints: input.maxPoints });
        },
        onRejected: (event) => {
          logger.warn('Exam grading AI response rejected', {
            stage: event.stage,
            issues: event.issues,
            examId: input.examId,
          });
        },
      });
      providerCircuit.recordSuccess();
      circuitProbeActive = false;
    } catch (error) {
      if (shouldTripCircuitBreaker(error)) providerCircuit.recordFailure();
      else providerCircuit.releaseProbe();
      circuitProbeActive = false;
      if (error instanceof ExamGradingProviderError) {
        throw new HttpsError(error.httpCode, error.userMessage);
      }
      throw error;
    }

    await settleAnalysisQuota(
      db,
      commercialPrincipal.principalId,
      reservationKey,
      grading.status === 'graded',
      () => undefined,
      undefined,
      undefined,
      { expectedUserId: request.auth.uid, expectedLeaseId: leaseId },
      { countTowardsRefundCap: grading.status !== 'graded' },
    );
    logger.info('Exam solution graded', {
      examId: input.examId,
      status: grading.status,
      awardedPoints: grading.awardedPoints,
      maxPoints: grading.maxPoints,
    });
    return { grading };
  } catch (error) {
    if (circuitProbeActive) providerCircuit.releaseProbe();
    if (quotaReserved) {
      await refundAnalysisQuota(
        db,
        commercialPrincipal.principalId,
        reservationKey,
        undefined,
        undefined,
        { expectedUserId: request.auth.uid, expectedLeaseId: leaseId },
      ).catch(() => undefined);
    }
    if (error instanceof HttpsError) throw error;
    logger.error('Exam solution grading failed', safeErrorDescriptor(error));
    throw new HttpsError('internal', 'Nu am putut corecta fotografia acum. Încearcă din nou.');
  }
});

export const submitLessonFeedback = onCall({
  region: 'europe-west1',
  serviceAccount: DATA_RUNTIME_SERVICE_ACCOUNT,
  memory: '512MiB',
  cpu: 1,
  timeoutSeconds: 20,
  maxInstances: 15,
  concurrency: 40,
  enforceAppCheck: ENFORCE_APP_CHECK,
}, async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sesiunea nu este validă.');
  await submitFeedback(db, request.auth.uid, request.data);
  return { submitted: true };
});

export const getCommercialAccess = onCall({
  region: 'europe-west1',
  serviceAccount: DATA_RUNTIME_SERVICE_ACCOUNT,
  memory: '512MiB',
  cpu: 1,
  timeoutSeconds: 30,
  maxInstances: 15,
  concurrency: 40,
  enforceAppCheck: ENFORCE_APP_CHECK,
  secrets: [commercialIdentityHmacKey],
}, async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sesiunea nu este validă.');
  const installationToken = installationTokenFromData(request.data);
  const installationPrincipal = installationPrincipalId(installationToken, commercialIdentityHmacKey.value());
  const principal = requestCommercialPrincipal(request.auth.token, request.auth.uid, installationToken);
  await Promise.all([
    reconcileStaleAnalysisReservations(db, principal.principalId),
    installationPrincipal !== principal.principalId
      ? reconcileStaleAnalysisReservations(db, installationPrincipal)
      : Promise.resolve(0),
  ]).catch((error) => {
    // Index propagation or a transient database failure must not block access;
    // the same idempotent recovery runs again on the next refresh.
    logger.warn('Stale quota reconciliation deferred', safeErrorDescriptor(error));
  });
  const { access, needsBinding } = await readCommercialAccessWithBindingCheck(
    db,
    request.auth.uid,
    principal,
    Date.now(),
    installationPrincipal,
  );
  if (principal.identity === 'google' && needsBinding) {
    await bindInstallationToAccount(
      db,
      installationPrincipal,
      principal.principalId,
      request.auth.uid,
    );
  }
  return access;
});

export const prepareAccountLogout = onCall({
  region: 'europe-west1',
  serviceAccount: DATA_RUNTIME_SERVICE_ACCOUNT,
  memory: '512MiB',
  cpu: 1,
  timeoutSeconds: 30,
  maxInstances: 15,
  concurrency: 40,
  enforceAppCheck: ENFORCE_APP_CHECK,
  secrets: [commercialIdentityHmacKey],
}, async (request) => {
  // Compatibility endpoint for already-installed clients. Logging out no
  // longer depends on it; it only refreshes the reversible installation link.
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sesiunea nu este validă.');
  const installationToken = installationTokenFromData(request.data);
  const principal = requestCommercialPrincipal(request.auth.token, request.auth.uid, installationToken);
  if (principal.identity !== 'google') {
    throw new HttpsError('failed-precondition', 'Nu există un cont Google conectat.');
  }
  await bindInstallationToAccount(
    db,
    installationPrincipalId(installationToken, commercialIdentityHmacKey.value()),
    principal.principalId,
    request.auth.uid,
  );
  return { ready: true as const };
});

export const claimGuestWelcome = onCall({
  region: 'europe-west1',
  serviceAccount: DATA_RUNTIME_SERVICE_ACCOUNT,
  memory: '512MiB',
  cpu: 1,
  timeoutSeconds: 30,
  maxInstances: 15,
  concurrency: 40,
  enforceAppCheck: ENFORCE_APP_CHECK,
  secrets: [commercialIdentityHmacKey],
}, async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sesiunea nu este validă.');
  if (identityFromAuthToken(request.auth.token) !== 'anonymous') return { verified: true };
  const { claimWelcomeDevice, welcomeClaimHash } = await import('./access/deviceRecall.js');
  const data = request.data && typeof request.data === 'object'
    ? request.data as { requestId?: unknown; integrityToken?: unknown; requestHash?: unknown; installationToken?: unknown }
    : {};
  if (typeof data.requestId !== 'string' || !/^analysis-[a-z0-9-]{8,80}$/i.test(data.requestId)
    || typeof data.integrityToken !== 'string' || data.integrityToken.length < 100 || data.integrityToken.length > 20_000
    || typeof data.requestHash !== 'string' || data.requestHash !== welcomeClaimHash(request.auth.uid, data.requestId)
    || !validInstallationToken(data.installationToken)) {
    throw new HttpsError('invalid-argument', 'Verificarea problemelor de bun-venit nu este validă.');
  }
  const config = await getCommercialConfig(db);
  return claimWelcomeDevice({
    db,
    userId: request.auth.uid,
    principalId: installationPrincipalId(data.installationToken, commercialIdentityHmacKey.value()),
    requestId: data.requestId,
    integrityToken: data.integrityToken,
    requestHash: data.requestHash,
    mode: config.deviceRecallMode,
    freeDailyLimit: config.freeDailyLimit,
  });
});

export const prepareAccountMerge = onCall({
  region: 'europe-west1',
  serviceAccount: DATA_RUNTIME_SERVICE_ACCOUNT,
  memory: '512MiB',
  cpu: 1,
  timeoutSeconds: 30,
  maxInstances: 15,
  concurrency: 40,
  enforceAppCheck: ENFORCE_APP_CHECK,
  secrets: [commercialIdentityHmacKey],
}, async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sesiunea nu este validă.');
  if (identityFromAuthToken(request.auth.token) !== 'anonymous') {
    throw new HttpsError('failed-precondition', 'Contul este deja conectat.');
  }
  const installationToken = installationTokenFromData(request.data);
  const sourcePrincipalId = installationPrincipalId(installationToken, commercialIdentityHmacKey.value());
  return { ticket: await createAccountMergeTicket(db, request.auth.uid, sourcePrincipalId) };
});

export const completeAccountMergeWithGoogle = onCall({
  region: 'europe-west1',
  serviceAccount: DATA_RUNTIME_SERVICE_ACCOUNT,
  memory: '512MiB',
  cpu: 1,
  timeoutSeconds: 120,
  maxInstances: 6,
  concurrency: 10,
  enforceAppCheck: ENFORCE_APP_CHECK,
  secrets: [commercialIdentityHmacKey],
}, async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sesiunea nu este validă.');
  if (identityFromAuthToken(request.auth.token) !== 'google') {
    throw new HttpsError('failed-precondition', 'Conectarea cu Google nu este finalizată.');
  }
  const ticket = request.data && typeof request.data === 'object'
    ? (request.data as { ticket?: unknown }).ticket
    : undefined;
  if (typeof ticket !== 'string' || !/^[a-f0-9-]{36}$/i.test(ticket)) {
    throw new HttpsError('invalid-argument', 'Legătura dintre conturi nu este validă.');
  }
  const installationToken = installationTokenFromData(request.data);
  const principal = requestCommercialPrincipal(request.auth.token, request.auth.uid);
  return completeAccountMerge({
    db,
    ticket,
    targetUserId: request.auth.uid,
    targetPrincipalId: principal.principalId,
    expectedSourcePrincipalId: installationPrincipalId(installationToken, commercialIdentityHmacKey.value()),
  });
});

export const syncPremiumAccess = revenueCatSecrets ? onCall({
  region: 'europe-west1',
  serviceAccount: DATA_RUNTIME_SERVICE_ACCOUNT,
  memory: '512MiB',
  cpu: 1,
  timeoutSeconds: 30,
  maxInstances: 15,
  concurrency: 40,
  enforceAppCheck: ENFORCE_APP_CHECK,
  secrets: [revenueCatSecrets.apiKey, commercialIdentityHmacKey],
}, async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sesiunea nu este validă.');
  const identity = identityFromAuthToken(request.auth.token);
  if (identity !== 'google') {
    throw new HttpsError('failed-precondition', 'Conectează-te cu Google înainte să restaurezi abonamentul.');
  }
  const { syncRevenueCatEntitlement } = await import('./billing/revenueCat.js');
  const config = await getCommercialConfig(db);
  const principal = requestCommercialPrincipal(request.auth.token, request.auth.uid);
  const rawInstallToken = request.data && typeof request.data === 'object'
    ? (request.data as { installationToken?: unknown }).installationToken
    : undefined;
  const installationPrincipal = validInstallationToken(rawInstallToken)
    ? installationPrincipalId(rawInstallToken, commercialIdentityHmacKey.value())
    : undefined;
  if (installationPrincipal) {
    await bindInstallationToAccount(db, installationPrincipal, principal.principalId, request.auth.uid);
  }
  await syncRevenueCatEntitlement({
    db,
    appUserId: principal.principalId,
    secretApiKey: revenueCatSecrets.apiKey.value(),
    entitlementId: config.premiumEntitlementId,
    maxEntitlementId: config.maxEntitlementId,
    source: 'callable',
    userId: request.auth.uid,
  });
  return readCommercialAccess(db, request.auth.uid, principal, Date.now(), installationPrincipal);
}) : undefined;

export const revenueCatWebhook = revenueCatSecrets ? onRequest({
  region: 'europe-west1',
  serviceAccount: DATA_RUNTIME_SERVICE_ACCOUNT,
  memory: '512MiB',
  cpu: 1,
  timeoutSeconds: 60,
  maxInstances: 15,
  concurrency: 40,
  secrets: [revenueCatSecrets.apiKey, revenueCatSecrets.webhookAuth, revenueCatSecrets.webhookSigning],
}, async (request, response) => {
  if (request.method !== 'POST') {
    response.status(405).send('Method not allowed');
    return;
  }
  const {
    parseRevenueCatWebhook,
    secureSecretEquals,
    syncRevenueCatEntitlement,
    verifyRevenueCatSignature,
  } = await import('./billing/revenueCat.js');
  if (!secureSecretEquals(request.get('authorization'), revenueCatSecrets.webhookAuth.value())) {
    response.status(401).send('Unauthorized');
    return;
  }
  const rawBody = request.rawBody;
  const signature = request.get('x-revenuecat-webhook-signature');
  if (!Buffer.isBuffer(rawBody) || !signature || !verifyRevenueCatSignature(rawBody, signature, revenueCatSecrets.webhookSigning.value())) {
    response.status(401).send('Invalid signature');
    return;
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody.toString('utf8'));
  } catch {
    response.status(400).send('Invalid JSON');
    return;
  }
  const event = parseRevenueCatWebhook(payload);
  if (!event) {
    response.status(400).send('Invalid event');
    return;
  }

  const eventRef = db.collection('_commercialEvents').doc(event.eventId);
  const claim = await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(eventRef);
    const data = snapshot.data();
    if (data?.state === 'completed') return 'completed' as const;
    const updatedAt = data?.updatedAt instanceof Timestamp ? data.updatedAt.toMillis() : 0;
    if (data?.state === 'processing' && Date.now() - updatedAt < WEBHOOK_LEASE_MS) return 'busy' as const;
    transaction.set(eventRef, {
      eventId: event.eventId,
      eventType: event.eventType,
      state: 'processing',
      attempts: typeof data?.attempts === 'number' ? data.attempts + 1 : 1,
      updatedAt: Timestamp.now(),
      expiresAt: Timestamp.fromMillis(Date.now() + 400 * 24 * 60 * 60 * 1000),
    }, { merge: true });
    return 'claimed' as const;
  });
  if (claim === 'completed') {
    response.status(200).send('Already processed');
    return;
  }
  if (claim === 'busy') {
    response.status(409).send('Processing');
    return;
  }

  try {
    const config = await getCommercialConfig(db);
    const commercialUsers = event.appUserIds.filter((appUserId) => appUserId.startsWith('g_'));
    await Promise.all(commercialUsers.map((appUserId) => syncRevenueCatEntitlement({
      db,
      appUserId,
      secretApiKey: revenueCatSecrets.apiKey.value(),
      entitlementId: config.premiumEntitlementId,
      maxEntitlementId: config.maxEntitlementId,
      source: 'webhook',
    })));
    await eventRef.set({
      state: 'completed',
      syncedUsers: commercialUsers.length,
      completedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
    logger.info('RevenueCat webhook processed', { eventType: event.eventType, syncedUsers: commercialUsers.length });
    response.status(200).send('OK');
  } catch (error) {
    await eventRef.set({ state: 'failed', updatedAt: FieldValue.serverTimestamp() }, { merge: true }).catch(() => undefined);
    logger.error('RevenueCat webhook failed', safeErrorDescriptor(error));
    response.status(500).send('Sync failed');
  }
}) : undefined;

export const deleteMyData = onCall({
  region: 'europe-west1',
  serviceAccount: DATA_RUNTIME_SERVICE_ACCOUNT,
  memory: '512MiB',
  cpu: 1,
  timeoutSeconds: 120,
  maxInstances: 6,
  concurrency: 10,
  enforceAppCheck: ENFORCE_APP_CHECK,
  secrets: [commercialIdentityHmacKey],
}, async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sesiunea nu este validă.');
  const userId = request.auth.uid;
  const installationToken = installationTokenFromData(request.data);
  const installationPrincipal = installationPrincipalId(installationToken, commercialIdentityHmacKey.value());
  const pendingMergeTickets = pendingMergeTicketsFromData(request.data);
  const principal = requestCommercialPrincipal(request.auth.token, userId, installationToken);
  if (principal.identity === 'google' && !hasRecentGoogleAuthentication(request.auth.token)) {
    throw new HttpsError(
      'failed-precondition',
      'Confirmă din nou contul Google înainte de ștergerea definitivă.',
      { commercialReason: 'recent-auth-required' },
    );
  }

  try {
    await beginAccountDeletion(db, userId);
    let revenueCatDeletionPending = false;
    if (revenueCatSecrets && principal.identity === 'google') {
      const { requestRevenueCatDeletionReview } = await import('./billing/revenueCatDeletion.js');
      await requestRevenueCatDeletionReview(db, principal.principalId, userId);
      revenueCatDeletionPending = true;
      logger.warn('RevenueCat deletion requires review');
    }
    if (principal.identity === 'google') {
      // Run this before updating the current installation profile so two
      // batches never race on the same document.
      await unlinkCommercialInstallations(db, principal.principalId);
    }
    await removePendingMergeSourcesForDeletion(
      pendingMergeTickets,
      installationPrincipal,
      userId,
    );
    await Promise.all([
      db.recursiveDelete(db.collection('users').doc(userId)),
      deleteQueryInBatches(db, db.collection('feedback').where('userId', '==', userId)),
      deleteQueryInBatches(db, db.collection('_aiUsage').where('userId', '==', userId)),
      deleteQueryInBatches(db, db.collection('_analysisRequests').where('userId', '==', userId)),
      removeOrRetainCommercialUsage(db, principal),
      principal.identity === 'google'
        ? removeOrRetainCommercialUsage(db, { identity: 'anonymous', principalId: installationPrincipal })
        : Promise.resolve(),
      deleteQueryInBatches(db, db.collection('_commercialReservations').where('userId', '==', userId)),
      db.collection('_commercialUsers').doc(`s_${userId}`).delete(),
      db.collection('_feedbackRateLimits').doc(userId).delete(),
      deleteQueryInBatches(db, db.collection('_accountMergeTickets').where('sourceUserId', '==', userId)),
      deleteQueryInBatches(db, db.collection('_accountMergeTickets').where('targetUserId', '==', userId)),
      principal.identity === 'google'
        ? db.collection('_commercialUsers').doc(principal.principalId).delete()
        : Promise.resolve(),
      db.collection('_commercialEntitlements').doc(principal.principalId).delete(),
      minimizeInstallationProfileForDeletion(db, installationPrincipal),
    ]);
    await getAuth().deleteUser(userId).catch((error: unknown) => {
      const code = error && typeof error === 'object' ? (error as { code?: unknown }).code : undefined;
      if (code !== 'auth/user-not-found') throw error;
    });
    await finishAccountDeletion(db, userId);
    logger.info('User data deleted');
    return { deleted: true, revenueCatDeletionPending };
  } catch (error) {
    logger.error('User data deletion failed', safeErrorDescriptor(error));
    throw new HttpsError('internal', 'Datele nu au putut fi șterse acum. Încearcă din nou.');
  }
});

export const retryRevenueCatDeletions = revenueCatSecrets ? onSchedule({
  region: 'europe-west1',
  serviceAccount: DATA_RUNTIME_SERVICE_ACCOUNT,
  schedule: 'every day 04:15',
  timeZone: 'Europe/Bucharest',
  memory: '256MiB',
  timeoutSeconds: 300,
}, async () => {
  const { deferUnsafeRevenueCatDeletions } = await import('./billing/revenueCatDeletion.js');
  const summary = await deferUnsafeRevenueCatDeletions(db);
  logger.info('RevenueCat deletion review queued', summary);
}) : undefined;

export const initializeFeedbackTriage = onDocumentCreated({
  document: 'feedback/{feedbackId}',
  region: 'europe-west1',
  serviceAccount: DATA_RUNTIME_SERVICE_ACCOUNT,
  memory: '256MiB',
  maxInstances: 2,
}, async (event) => {
  if (!event.data || event.data.data()?.status !== undefined) return;
  await initializeFeedbackRecord(db, event.data.ref);
});

export const cleanupExpiredData = onSchedule({
  region: 'europe-west1',
  serviceAccount: CLEANUP_RUNTIME_SERVICE_ACCOUNT,
  schedule: 'every day 03:15',
  timeZone: 'Europe/Bucharest',
  memory: '256MiB',
  timeoutSeconds: 300,
}, async () => {
  const now = Timestamp.now();
  const [requests, legacyUsage, commercialProfiles, commercialUsage, commercialReservations, commercialEntitlements, commercialGlobal, commercialEvents, mergeTickets, lessons, feedback, feedbackRateLimits, accountLifecycle] = await Promise.all([
    deleteQueryInBatches(db, db.collection('_analysisRequests').where('expiresAt', '<=', now)),
    deleteQueryInBatches(db, db.collection('_aiUsage').where('expiresAt', '<=', now)),
    deleteQueryInBatches(db, db.collection('_commercialUsers').where('expiresAt', '<=', now)),
    deleteQueryInBatches(db, db.collection('_commercialUsage').where('expiresAt', '<=', now)),
    deleteQueryInBatches(db, db.collection('_commercialReservations').where('expiresAt', '<=', now)),
    deleteQueryInBatches(db, db.collection('_commercialEntitlements').where('retentionExpiresAt', '<=', now)),
    deleteQueryInBatches(db, db.collection('_commercialGlobal').where('expiresAt', '<=', now)),
    deleteQueryInBatches(db, db.collection('_commercialEvents').where('expiresAt', '<=', now)),
    deleteQueryInBatches(db, db.collection('_accountMergeTickets').where('expiresAt', '<=', now)),
    deleteQueryInBatches(db, db.collectionGroup('lessons').where('expiresAt', '<=', now)),
    deleteQueryInBatches(db, db.collection('feedback').where('expiresAt', '<=', now)),
    deleteQueryInBatches(db, db.collection('_feedbackRateLimits').where('expiresAt', '<=', now)),
    deleteQueryInBatches(db, db.collection('_accountLifecycle').where('expiresAt', '<=', now)),
  ]);
  logger.info('Expired data cleaned', {
    requests,
    legacyUsage,
    commercialProfiles,
    commercialUsage,
    commercialReservations,
    commercialEntitlements,
    commercialGlobal,
    commercialEvents,
    mergeTickets,
    lessons,
    feedback,
    feedbackRateLimits,
    accountLifecycle,
  });
});
