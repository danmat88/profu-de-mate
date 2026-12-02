import { getApp } from '@react-native-firebase/app';
import { getFunctions, httpsCallable } from '@react-native-firebase/functions';
import { File } from 'expo-file-system';
import type { CapturedImage, FlowMode, MathAnalysis, WrittenMathProblem } from '../../../shared/types';
import { isMathAnalysis } from '../../math/utils/mathContent';
import { initializeVerifiedFirebaseServices } from '../../../shared/services/firebase';
import { getInstallationToken } from '../../../shared/services/installationIdentity';
import { assertSessionActive, captureSession, type ActiveSession } from '../../../shared/services/sessionGuard';

export { friendlyAnalysisError } from '../utils/analysisErrors';

type AnalyzeMathRequest = {
  mode: FlowMode;
  imageBase64: string;
  mimeType: 'image/jpeg';
  requestId: string;
  installationToken: string;
};

type AnalyzeMathResponse = {
  lessonId: string | null;
  result: MathAnalysis;
};

type AnalysisStatusResponse =
  | { state: 'missing' | 'processing' | 'failed' }
  | { state: 'completed'; response: AnalyzeMathResponse };

// The callable itself can run for 120 seconds. The client must leave enough
// room for the platform to deliver the function's terminal response.
const ANALYSIS_CLIENT_TIMEOUT_MS = 135_000;
const ANALYSIS_POLL_DELAYS_MS = [1_500, 2_200, 3_200, 4_500, 5_000] as const;
const MAX_TRANSIENT_POLL_ERRORS = 3;

type InFlightAnalysisEntry = {
  sessionKey: string;
  promise: Promise<AnalyzeMathResponse>;
  watchers: Set<() => boolean>;
};

const inFlightAnalyses = new Map<string, InFlightAnalysisEntry>();

function validAnalyzeMathResponse(value: unknown, mode: FlowMode): value is AnalyzeMathResponse {
  if (!value || typeof value !== 'object') return false;
  const response = value as Partial<AnalyzeMathResponse>;
  return (typeof response.lessonId === 'string' || response.lessonId === null)
    && isMathAnalysis(response.result)
    && response.result.mode === mode;
}

function callableCode(error: unknown): string {
  if (!error || typeof error !== 'object') return '';
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' ? code : '';
}

function isRecoverableAnalysisTransportError(error: unknown): boolean {
  const code = callableCode(error);
  if (!code) return true;
  if (
    code === 'session/changed'
    || code.endsWith('/invalid-argument')
    || code.endsWith('/resource-exhausted')
    || code.endsWith('/permission-denied')
    || code.endsWith('/failed-precondition')
    || code.endsWith('/unauthenticated')
  ) {
    return false;
  }
  return code.endsWith('/aborted')
    || code.endsWith('/unavailable')
    || code.endsWith('/deadline-exceeded')
    || code.endsWith('/internal')
    || code.endsWith('/unknown')
    || code.includes('network');
}

function wait(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

export function createAnalysisRequestId(): string {
  const timestamp = Date.now().toString(36);
  const random = Math.random().toString(36).slice(2, 12);
  return `analysis-${timestamp}-${random}`;
}

export async function analyzeMathImage(mode: FlowMode, image: CapturedImage, requestId: string, session: ActiveSession): Promise<AnalyzeMathResponse> {
  assertSessionActive(session);
  const [, installationToken, imageBase64] = await Promise.all([
    initializeVerifiedFirebaseServices(),
    getInstallationToken(),
    new File(image.uri).base64(),
  ]);
  assertSessionActive(session);
  const functions = getFunctions(getApp(), 'europe-west1');
  const analyze = httpsCallable<AnalyzeMathRequest, AnalyzeMathResponse>(functions, 'analyzeMathImage', { timeout: ANALYSIS_CLIENT_TIMEOUT_MS });
  const response = await analyze({ mode, imageBase64, mimeType: 'image/jpeg', requestId, installationToken });
  assertSessionActive(session);

  if (!validAnalyzeMathResponse(response.data, mode)) {
    throw new Error('Răspunsul primit nu este valid.');
  }

  return response.data;
}

async function getAnalysisStatus(requestId: string, mode: FlowMode, session: ActiveSession): Promise<AnalysisStatusResponse> {
  assertSessionActive(session);
  await initializeVerifiedFirebaseServices();
  assertSessionActive(session);
  const functions = getFunctions(getApp(), 'europe-west1');
  const lookup = httpsCallable<{ requestId: string }, AnalysisStatusResponse>(functions, 'getAnalysisStatus', { timeout: 20_000 });
  const response = await lookup({ requestId });
  assertSessionActive(session);
  const status = response.data;
  if (!status || !['missing', 'processing', 'failed', 'completed'].includes(status.state)) {
    throw new Error('Starea analizei nu este validă.');
  }
  if (status.state === 'completed' && !validAnalyzeMathResponse(status.response, mode)) {
    throw new Error('Rezultatul reluat nu este valid.');
  }
  return status;
}

async function waitForExistingAnalysis(
  requestId: string,
  mode: FlowMode,
  shouldStop: () => boolean,
  session: ActiveSession,
): Promise<AnalyzeMathResponse | null> {
  const deadline = Date.now() + ANALYSIS_CLIENT_TIMEOUT_MS;
  let pollAttempt = 0;
  let consecutiveTransientErrors = 0;
  while (!shouldStop() && Date.now() < deadline) {
    try {
      const status = await getAnalysisStatus(requestId, mode, session);
      consecutiveTransientErrors = 0;
      if (status.state === 'completed') return status.response;
      if (status.state === 'missing' || status.state === 'failed') return null;
    } catch (error) {
      assertSessionActive(session);
      if (!isRecoverableAnalysisTransportError(error) || ++consecutiveTransientErrors > MAX_TRANSIENT_POLL_ERRORS) {
        throw error;
      }
    }
    const baseDelay = ANALYSIS_POLL_DELAYS_MS[Math.min(pollAttempt, ANALYSIS_POLL_DELAYS_MS.length - 1)];
    const jitter = Math.round(baseDelay * (0.85 + Math.random() * 0.3));
    pollAttempt += 1;
    await wait(jitter);
  }
  if (shouldStop()) throw new Error('Analiza a fost lăsată să continue în fundal.');
  throw Object.assign(new Error('Analiza durează mai mult decât era de așteptat.'), { code: 'functions/deadline-exceeded' });
}

export async function analyzeOrResumeMathImage(
  mode: FlowMode,
  image: CapturedImage,
  requestId: string,
  resumeExisting: boolean,
  shouldStop: () => boolean,
  userId: string,
): Promise<AnalyzeMathResponse> {
  return analyzeOrResume(mode, requestId, resumeExisting, shouldStop, userId,
    (session) => analyzeMathImage(mode, image, requestId, session));
}

export async function analyzeOrResumeWrittenMath(
  mode: FlowMode,
  math: WrittenMathProblem,
  requestId: string,
  resumeExisting: boolean,
  shouldStop: () => boolean,
  userId: string,
): Promise<AnalyzeMathResponse> {
  return analyzeOrResume(mode, requestId, resumeExisting, shouldStop, userId, async (session) => {
    assertSessionActive(session);
    const [, installationToken] = await Promise.all([
      initializeVerifiedFirebaseServices(),
      getInstallationToken(),
    ]);
    assertSessionActive(session);
    const functions = getFunctions(getApp(), 'europe-west1');
    const analyze = httpsCallable<WrittenMathProblem & {
      kind: 'math'; mode: FlowMode; requestId: string; installationToken: string;
    }, AnalyzeMathResponse>(functions, 'analyzeMathImage', { timeout: ANALYSIS_CLIENT_TIMEOUT_MS });
    const response = await analyze({ ...math, kind: 'math', mode, requestId, installationToken });
    assertSessionActive(session);
    if (!validAnalyzeMathResponse(response.data, mode)) throw new Error('Răspunsul primit nu este valid.');
    return response.data;
  });
}

async function analyzeOrResume(
  mode: FlowMode,
  requestId: string,
  resumeExisting: boolean,
  shouldStop: () => boolean,
  userId: string,
  send: (session: ActiveSession) => Promise<AnalyzeMathResponse>,
): Promise<AnalyzeMathResponse> {
  const session = captureSession(userId);
  const key = `${userId}:${requestId}`;
  const activeInFlight = inFlightAnalyses.get(key);
  if (activeInFlight && activeInFlight.sessionKey === session.sessionKey) {
    activeInFlight.watchers.add(shouldStop);
    return activeInFlight.promise.finally(() => {
      activeInFlight.watchers.delete(shouldStop);
    });
  }

  const watchers = new Set<() => boolean>([shouldStop]);
  const allStopped = () => watchers.size > 0 && Array.from(watchers).every((fn) => fn());

  const execute = (async () => {
    if (resumeExisting) {
      const existing = await waitForExistingAnalysis(requestId, mode, allStopped, session);
      if (existing) return existing;
    }

    if (allStopped()) throw new Error('Analiza a fost lăsată să continue în fundal.');
    try {
      return await send(session);
    } catch (error) {
      assertSessionActive(session);
      if (!isRecoverableAnalysisTransportError(error)) throw error;
      const isAborted = callableCode(error).endsWith('/aborted');
      const existing = await waitForExistingAnalysis(requestId, mode, allStopped, session).catch(() => null);
      if (existing) return existing;
      if (!isAborted || allStopped()) throw error;
      // An expired server lease is retryable with the same idempotency key.
      return send(session);
    }
  })().finally(() => {
    watchers.delete(shouldStop);
    if (inFlightAnalyses.get(key)?.promise === execute) {
      inFlightAnalyses.delete(key);
    }
  });
  inFlightAnalyses.set(key, { sessionKey: session.sessionKey, promise: execute, watchers });
  return execute;
}
