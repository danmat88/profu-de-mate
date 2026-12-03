import { getApp } from '@react-native-firebase/app';
import { getFunctions, httpsCallable } from '@react-native-firebase/functions';
import { File } from 'expo-file-system';
import * as ImageManipulator from 'expo-image-manipulator';
import { createOfflineError, isLikelyOffline, probeConnectivity } from '../../../shared/services/connectivity';
import { initializeVerifiedFirebaseServices } from '../../../shared/services/firebase';
import { getInstallationToken } from '../../../shared/services/installationIdentity';
import { assertSessionActive, captureSession } from '../../../shared/services/sessionGuard';
import { createAnalysisRequestId } from '../../analysis/services/mathAnalysis';
import type { ExamGuideId } from '../../study/types';
import type { AiRubricCriterionResult, AiRubricGradingResult, ExamSimulationItem } from '../types';

type GradeExamSolutionWireRequest = {
  examId: ExamGuideId;
  itemTitle: string;
  maxPoints: number;
  problemText: string;
  rubricCriteria: { step: string; points: number }[];
  imageBase64: string;
  mimeType: 'image/jpeg';
  requestId: string;
  installationToken: string;
};

type GradeExamSolutionWireResponse = {
  grading?: AiRubricGradingResult;
};

async function preparePhotoBase64(
  uri: string,
  dimensions?: { width?: number; height?: number },
): Promise<string> {
  const width = dimensions?.width ?? 0;
  const height = dimensions?.height ?? 0;
  const actions: ImageManipulator.Action[] = [];
  if (width > 0 && height > 0) {
    if (Math.max(width, height) > 1600) {
      actions.push(width >= height ? { resize: { width: 1600 } } : { resize: { height: 1600 } });
    }
  } else {
    actions.push({ resize: { width: 1600 } });
  }
  const manipulated = await ImageManipulator.manipulateAsync(
    uri,
    actions,
    { compress: 0.82, format: ImageManipulator.SaveFormat.JPEG },
  );
  const file = new File(manipulated.uri);
  try {
    return await file.base64();
  } finally {
    try {
      if (file.exists) file.delete();
    } catch {
      // Non-critical temporary file cleanup.
    }
  }
}

export function friendlyExamGradingError(error: unknown): string {
  const code = error && typeof error === 'object' && typeof (error as { code?: unknown }).code === 'string'
    ? (error as { code: string }).code.toLocaleLowerCase('en-US')
    : '';
  const message = error && typeof error === 'object' && typeof (error as { message?: unknown }).message === 'string'
    ? (error as { message: string }).message.toLocaleLowerCase('ro-RO')
    : '';
  if (message.includes('pauză tehnică')) {
    return 'Profu’ AI este într-o scurtă pauză tehnică. Poți folosi baremul oficial offline de mai jos.';
  }
  if (code.includes('not-found') || code.includes('unimplemented')) {
    return 'Corectarea foto pe barem cu AI se activează în curând. Între timp poți folosi baremul oficial pas cu pas de mai jos!';
  }
  if (code.includes('app-check') || code.includes('permission-denied') || code.includes('unauthorized') || code.includes('failed-precondition')) {
    return 'Nu am putut verifica această instalare. Repornește aplicația și încearcă din nou.';
  }
  if (code.includes('unauthenticated')) {
    return 'Sesiunea aplicației nu a pornit. Închide aplicația, apoi deschide-o din nou.';
  }
  if (code.includes('resource-exhausted')) {
    return 'Ai atins limita temporară pentru corectarea foto AI. Încearcă din nou peste puțin timp sau folosește baremul oficial.';
  }
  if (code.includes('aborted') || code.includes('already-exists')) {
    return 'Fotografia este încă analizată. Așteaptă câteva secunde și încearcă din nou.';
  }
  if (code.includes('invalid-argument')) {
    return 'Nu am putut citi fotografia rezolvării. Fotografiază din nou pagina completă, într-o lumină bună.';
  }
  if (code.includes('deadline-exceeded') || message.includes('timed out') || message.includes('timeout')) {
    return 'Corectarea a durat prea mult. Încearcă din nou sau folosește baremul oficial offline.';
  }
  if (
    code.includes('unavailable')
    || code.includes('network')
    || message.includes('network request failed')
    || message.includes('failed to fetch')
  ) {
    return 'Conexiunea nu răspunde acum. Poți verifica rezolvarea folosind baremul oficial offline.';
  }
  return 'Nu am putut analiza fotografia acum. Încearcă o poză mai clară sau folosește baremul oficial.';
}

function sanitizeGradingResult(
  raw: unknown,
  fallbackMaxPoints: number,
): AiRubricGradingResult | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Partial<AiRubricGradingResult>;
  if (candidate.status !== 'graded' && candidate.status !== 'unclear' && candidate.status !== 'not_math') return null;
  if (typeof candidate.awardedPoints !== 'number' || !Number.isFinite(candidate.awardedPoints)) return null;
  if (typeof candidate.summary !== 'string' || !candidate.summary.trim()) return null;
  if (!Array.isArray(candidate.criteriaScores)) return null;

  const maxPoints = typeof candidate.maxPoints === 'number' && Number.isFinite(candidate.maxPoints) && candidate.maxPoints > 0
    ? Math.min(fallbackMaxPoints, Math.max(1, Math.round(candidate.maxPoints)))
    : fallbackMaxPoints;
  const awardedPoints = Math.min(maxPoints, Math.max(0, Math.round(candidate.awardedPoints)));
  const verdict: AiRubricGradingResult['verdict'] =
    candidate.verdict === 'complete' || candidate.verdict === 'partial' || candidate.verdict === 'needs_work'
      ? candidate.verdict
      : awardedPoints >= maxPoints
        ? 'complete'
        : awardedPoints > 0
          ? 'partial'
          : 'needs_work';
  const criteriaScores: AiRubricCriterionResult[] = [];
  for (const item of candidate.criteriaScores) {
    if (!item || typeof item !== 'object') return null;
    const entry = item as Partial<AiRubricCriterionResult>;
    if (
      typeof entry.step !== 'string'
      || typeof entry.comment !== 'string'
      || typeof entry.awardedPoints !== 'number'
      || !Number.isFinite(entry.awardedPoints)
      || typeof entry.maxPoints !== 'number'
      || !Number.isFinite(entry.maxPoints)
    ) {
      return null;
    }
    const critMax = Math.max(0, Math.round(entry.maxPoints));
    criteriaScores.push({
      step: entry.step,
      awardedPoints: Math.min(critMax, Math.max(0, Math.round(entry.awardedPoints))),
      maxPoints: critMax,
      comment: entry.comment,
    });
  }

  return {
    status: candidate.status,
    awardedPoints,
    maxPoints,
    verdict,
    summary: candidate.summary.trim(),
    criteriaScores,
    improvementTip: typeof candidate.improvementTip === 'string' ? candidate.improvementTip.trim() : '',
  };
}

export async function gradeExamSolutionPhoto(params: {
  examId: ExamGuideId;
  item: ExamSimulationItem;
  imageUri: string;
  imageDimensions?: { width?: number; height?: number };
}): Promise<AiRubricGradingResult> {
  if (isLikelyOffline() && !(await probeConnectivity({ force: true, timeoutMs: 1_800 }))) {
    throw createOfflineError();
  }
  const [user, installationToken, imageBase64] = await Promise.all([
    initializeVerifiedFirebaseServices(),
    getInstallationToken(),
    preparePhotoBase64(params.imageUri, params.imageDimensions),
  ]);
  const session = captureSession(user.uid);
  assertSessionActive(session);

  const functions = getFunctions(getApp(), 'europe-west1');
  const callable = httpsCallable<GradeExamSolutionWireRequest, GradeExamSolutionWireResponse>(
    functions,
    'gradeExamSolution',
    { timeout: 110_000 },
  );

  const rubricCriteria = (params.item.rubric ?? []).map((criterion) => ({
    step: criterion.step,
    points: criterion.points,
  }));

  const response = await callable({
    examId: params.examId,
    itemTitle: `${params.item.numberLabel} — ${params.item.title}`,
    maxPoints: params.item.maxPoints,
    problemText: params.item.plainStatement,
    rubricCriteria: rubricCriteria.length > 0
      ? rubricCriteria
      : [{ step: `Rezolvare completă (${params.item.answerDisplay})`, points: params.item.maxPoints }],
    imageBase64,
    mimeType: 'image/jpeg',
    requestId: createAnalysisRequestId(),
    installationToken,
  });
  assertSessionActive(session);

  const grading = sanitizeGradingResult(response.data?.grading, params.item.maxPoints);
  if (!grading) {
    throw new Error('Rezultatul corectării nu a putut fi validat. Încearcă din nou.');
  }
  return grading;
}
