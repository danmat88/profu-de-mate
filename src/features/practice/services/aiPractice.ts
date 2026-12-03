import { getApp } from '@react-native-firebase/app';
import { getFunctions, httpsCallable } from '@react-native-firebase/functions';
import { createOfflineError, isLikelyOffline, probeConnectivity } from '../../../shared/services/connectivity';
import { initializeVerifiedFirebaseServices } from '../../../shared/services/firebase';
import { getInstallationToken } from '../../../shared/services/installationIdentity';
import { assertSessionActive, captureSession } from '../../../shared/services/sessionGuard';
import type {
  AiPracticeExercisePayload,
  PracticeDifficultyParam,
  RichContent,
  StudyFormulaCategoryParam,
} from '../../../shared/types';
import { createAnalysisRequestId } from '../../analysis/services/mathAnalysis';
import type { StudyTrackId } from '../../study/types';
import type { PracticeQuestion } from '../types';

export type GenerateAiExerciseRequest = {
  track: StudyTrackId;
  category: StudyFormulaCategoryParam;
  difficulty: PracticeDifficultyParam;
  formulaTitle?: string;
  seedProblemText?: string;
};

type WireRequest = GenerateAiExerciseRequest & {
  requestId: string;
  installationToken: string;
};

type WireResponse = {
  exercise?: {
    id?: unknown;
    title?: unknown;
    category?: unknown;
    difficulty?: unknown;
    prompt?: unknown;
    choices?: unknown;
    renderedChoices?: unknown;
    correctIndex?: unknown;
    hint?: unknown;
    renderedHint?: unknown;
    explanation?: unknown;
  };
};

const VALID_CATEGORIES = new Set<StudyFormulaCategoryParam>([
  'algebra',
  'geometry',
  'trigonometry',
  'combinatorics',
  'matrices',
  'analysis',
]);
const VALID_DIFFICULTIES = new Set<PracticeDifficultyParam>(['easy', 'medium', 'exam']);

function isValidRenderedMath(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  const r = value as { svg?: unknown; viewBox?: unknown; widthEx?: unknown; heightEx?: unknown };
  return (
    typeof r.svg === 'string'
    && r.svg.includes('<svg')
    && typeof r.viewBox === 'string'
    && r.viewBox.trim().length > 0
    && typeof r.widthEx === 'number'
    && Number.isFinite(r.widthEx)
    && r.widthEx > 0
    && typeof r.heightEx === 'number'
    && Number.isFinite(r.heightEx)
    && r.heightEx > 0
  );
}

function isValidRichContent(value: unknown): value is RichContent {
  return Array.isArray(value) && value.length > 0 && value.every((item) => {
    if (!item || typeof item !== 'object') return false;
    const block = item as { type?: unknown; text?: unknown; rendered?: unknown; spoken?: unknown; visual?: unknown };
    if (block.type === 'text') return typeof block.text === 'string';
    if (block.type === 'math') return isValidRenderedMath(block.rendered);
    if (block.type === 'visual') return Boolean(block.visual) && typeof block.visual === 'object' && typeof block.spoken === 'string';
    return false;
  });
}

function isValidExercisePayload(value: WireResponse['exercise']): value is AiPracticeExercisePayload {
  if (!value || typeof value !== 'object') return false;
  if (typeof value.id !== 'string' || !value.id.trim() || typeof value.title !== 'string' || !value.title.trim()) return false;
  if (typeof value.category !== 'string' || !VALID_CATEGORIES.has(value.category as StudyFormulaCategoryParam)) return false;
  if (typeof value.difficulty !== 'string' || !VALID_DIFFICULTIES.has(value.difficulty as PracticeDifficultyParam)) return false;
  if (typeof value.hint !== 'string') return false;
  if (!Array.isArray(value.choices) || value.choices.length !== 4 || !value.choices.every((c) => typeof c === 'string' && c.trim().length > 0)) {
    return false;
  }
  if (typeof value.correctIndex !== 'number' || ![0, 1, 2, 3].includes(value.correctIndex)) {
    return false;
  }
  if (
    value.renderedChoices !== undefined
    && (!Array.isArray(value.renderedChoices)
      || value.renderedChoices.length !== 4
      || !value.renderedChoices.every((entry) => entry === null || isValidRenderedMath(entry)))
  ) {
    return false;
  }
  if (value.renderedHint !== undefined && !isValidRichContent(value.renderedHint)) {
    return false;
  }
  return isValidRichContent(value.prompt) && isValidRichContent(value.explanation);
}

export function aiPayloadToPracticeQuestion(
  payload: AiPracticeExercisePayload,
  track: StudyTrackId,
): PracticeQuestion {
  return {
    id: payload.id,
    title: payload.title,
    category: payload.category,
    tracks: [track],
    difficulty: payload.difficulty,
    formulaId: payload.formulaId ?? '',
    kind: 'choice',
    prompt: [],
    renderedPrompt: payload.prompt,
    choices: [
      { label: payload.choices[0], rendered: payload.renderedChoices?.[0] ?? null },
      { label: payload.choices[1], rendered: payload.renderedChoices?.[1] ?? null },
      { label: payload.choices[2], rendered: payload.renderedChoices?.[2] ?? null },
      { label: payload.choices[3], rendered: payload.renderedChoices?.[3] ?? null },
    ],
    correctIndex: payload.correctIndex,
    answerDisplay: payload.choices[payload.correctIndex],
    hint: payload.hint,
    renderedHint: payload.renderedHint,
    explanation: [],
    renderedExplanation: payload.explanation,
    aiGenerated: true,
  };
}

export function friendlyAiPracticeError(error: unknown): string {
  const code = error && typeof error === 'object' && typeof (error as { code?: unknown }).code === 'string'
    ? (error as { code: string }).code.toLocaleLowerCase('en-US')
    : '';
  const message = error && typeof error === 'object' && typeof (error as { message?: unknown }).message === 'string'
    ? (error as { message: string }).message.toLocaleLowerCase('ro-RO')
    : '';
  if (message.includes('pauză tehnică')) {
    return 'Profu’ AI este într-o scurtă pauză tehnică. Între timp poți exersa testele rapide offline.';
  }
  if (code.includes('not-found') || code.includes('unimplemented')) {
    return 'Generatorul AI este în pregătire și va fi disponibil în curând. Între timp poți exersa nelimitat testele rapide offline!';
  }
  if (code.includes('app-check') || code.includes('permission-denied') || code.includes('unauthorized') || code.includes('failed-precondition')) {
    return 'Nu am putut verifica această instalare. Repornește aplicația și încearcă din nou.';
  }
  if (code.includes('unauthenticated')) {
    return 'Sesiunea aplicației nu a pornit. Închide aplicația, apoi deschide-o din nou.';
  }
  if (code.includes('resource-exhausted')) {
    return 'Ai atins limita temporară pentru generarea de exerciții AI. Încearcă din nou peste puțin timp sau folosește testele rapide offline.';
  }
  if (code.includes('aborted') || code.includes('already-exists')) {
    return 'Exercițiul AI este încă în curs de generare. Așteaptă câteva secunde și încearcă din nou.';
  }
  if (code.includes('deadline-exceeded') || message.includes('timed out') || message.includes('timeout')) {
    return 'Generarea a durat prea mult. Încearcă din nou sau folosește testele rapide offline.';
  }
  if (
    code.includes('unavailable')
    || code.includes('network')
    || message.includes('network request failed')
    || message.includes('failed to fetch')
  ) {
    return 'Conexiunea nu răspunde acum. Verifică internetul sau încearcă un test rapid offline.';
  }
  return 'Nu am putut genera exercițiul AI acum. Încearcă din nou sau folosește testele rapide.';
}

export const AI_PRACTICE_TIMEOUT_MS = 75_000;

const MAX_SEED_PROBLEM_CHARS = 400;

export async function generateAiPracticeExercise(
  params: GenerateAiExerciseRequest,
): Promise<AiPracticeExercisePayload> {
  if (isLikelyOffline() && !(await probeConnectivity({ force: true, timeoutMs: 1_800 }))) {
    throw createOfflineError();
  }
  const [user, installationToken] = await Promise.all([
    initializeVerifiedFirebaseServices(),
    getInstallationToken(),
  ]);
  const session = captureSession(user.uid);
  assertSessionActive(session);

  const functions = getFunctions(getApp(), 'europe-west1');
  const callable = httpsCallable<WireRequest, WireResponse>(
    functions,
    'generatePracticeExercise',
    { timeout: AI_PRACTICE_TIMEOUT_MS },
  );

  const clampedSeed = params.seedProblemText?.trim().slice(0, MAX_SEED_PROBLEM_CHARS);
  const response = await callable({
    track: params.track,
    category: params.category,
    difficulty: params.difficulty,
    ...(params.formulaTitle ? { formulaTitle: params.formulaTitle } : {}),
    ...(clampedSeed ? { seedProblemText: clampedSeed } : {}),
    requestId: createAnalysisRequestId(),
    installationToken,
  });
  assertSessionActive(session);

  if (!isValidExercisePayload(response.data?.exercise)) {
    throw new Error('Exercițiul primit nu a putut fi verificat. Încearcă din nou.');
  }

  return response.data.exercise;
}
