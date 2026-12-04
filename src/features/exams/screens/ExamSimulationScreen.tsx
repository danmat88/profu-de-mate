import { useIsFocused } from '@react-navigation/native';
import type { StackScreenProps } from '@react-navigation/stack';
import * as ImagePicker from 'expo-image-picker';
import { LinearGradient } from 'expo-linear-gradient';
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import {
  AppState,
  BackHandler,
  InteractionManager,
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaFrame, useSafeAreaInsets } from 'react-native-safe-area-context';
import { beginAppTransition } from '../../../shared/context/TransitionMotionContext';
import { useAfterKeyboardDismiss } from '../../../shared/hooks/useAfterKeyboardDismiss';
import { useKeyboardHeight } from '../../../shared/hooks/useKeyboardHeight';
import { useReducedMotion } from '../../../shared/hooks/useReducedMotion';
import { useResponsiveLayout } from '../../../shared/hooks/useResponsiveLayout';
import * as Haptics from '../../../shared/services/haptics';
import {
  mathReadingScaleBadge,
  nextMathReadingScale,
  setMathReadingScale,
  useMathReadingScale,
} from '../../../shared/storage/localPreferences';
import { colors, fonts, radii } from '../../../shared/theme';
import { RoyalHeroCanopyBackdrop } from '../../../shared/ui/RoyalHeroCanopyBackdrop';
import type { ExamResultItemSummary, RootStackParamList } from '../../../shared/types';
import { AiBlockingOverlay } from '../../../shared/ui/AiBlockingOverlay';
import { AppIcon } from '../../../shared/ui/AppIcon';
import {
  CachedInsetRelief,
  CachedOutsetShadow,
  CachedSurface,
  LIQUID_SHADOWS,
} from '../../../shared/ui/CachedRelief';
import { ComicBackdrop } from '../../../shared/ui/ComicBackdrop';
import { ComicBottomSheet } from '../../../shared/ui/ComicBottomSheet';
import { InlineNotice } from '../../../shared/ui/InlineNotice';
import { Mascot } from '../../../shared/ui/Mascot';
import { MiniGlyph } from '../../../shared/ui/MiniGlyph';
import { PressableScale } from '../../../shared/ui/PressableScale';
import { SmoothPop, SmoothPresence, SmoothReveal } from '../../../shared/ui/SmoothReveal';
import { SpotlightAura } from '../../../shared/ui/SpotlightAura';
import { StepTransitionStage } from '../../../shared/ui/StepTransitionStage';
import { Text, TextInput } from '../../../shared/ui/Typography';
import { useCommercial } from '../../access/context/CommercialContext';
import { commercialGateFromError, isTemporaryCommercialLimit } from '../../access/services/commercial';
import { deleteTemporaryCapturedImages } from '../../capture/services/temporaryImages';
import { StudyInlineText } from '../../study/components/StudyInlineText';
import { StudyBlocksView } from '../../study/components/StudyRichContent';
import { prewarmStudyMath } from '../../study/utils/prewarmStudyMath';
import { EXAM_SIMULATIONS, getExamSimulationById } from '../data/examSimulationsCatalog';
import { clearExamDraft, getExamDraft, getExamDraftEpoch, saveExamDraft } from '../services/examDraftStorage';
import { friendlyExamGradingError, gradeExamSolutionPhoto } from '../services/examGrading';
import { recordExamSimulation } from '../services/examStorage';
import type { AiRubricGradingResult, ExamItemKind, ExamSubjectKey } from '../types';
import {
  hasMeaningfulDraftProgress,
  isDraftForSimulation,
  type ExamSimulationDraft,
} from '../utils/examDraft';
import {
  computeExamScore,
  evaluateAutoExamItem,
  getScopeDurationMinutes,
  getScopeItems,
} from '../utils/examEngine';

type Props = StackScreenProps<RootStackParamList, 'ExamSimulation'>;

const CHOICE_LETTERS = ['A', 'B', 'C', 'D'] as const;
const QUICK_MATH_SYMBOLS = ['−', ',', '/', '√', 'π'] as const;
const SUBJECT_ACCENT: Record<ExamSubjectKey, 'violet' | 'cyan' | 'peach'> = {
  s1: 'violet',
  s2: 'cyan',
  s3: 'peach',
};
const SUBJECT_BADGE_BG: Record<ExamSubjectKey, string> = {
  s1: colors.violetSoft,
  s2: colors.cyanSoft,
  s3: colors.peachSoft,
};
const SUBJECT_BADGE_TEXT: Record<ExamSubjectKey, string> = {
  s1: colors.violetDeep,
  s2: colors.cyanDeep,
  s3: colors.peachDeep,
};

const GRADING_AI_STAGES: readonly string[] = [
  'Citim rezolvarea scrisă de mână din fotografie...',
  'Verificăm fiecare etapă din baremul model...',
  'Calculăm punctajul final și recomandările...',
];

function formatCountdown(secondsLeft: number): string {
  const safe = Math.max(0, secondsLeft);
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins < 10 ? '0' : ''}${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

type ExamTimerPillProps = {
  startedAtRef: MutableRefObject<number | null>;
  pausedAtRef: MutableRefObject<number | null>;
  totalSeconds: number;
  initialRemaining: number;
  timerPaused: boolean;
  examPaused: boolean;
  gradingBusy: boolean;
  timeExpired: boolean;
  onExpire: () => void;
  onTogglePause: () => void;
};

/**
 * Isolated 1Hz exam countdown pill so ticking seconds never re-render the full
 * simulation tree, Skia math blocks, or navigation strip.
 */
const ExamTimerPill = memo(function ExamTimerPill({
  startedAtRef,
  pausedAtRef,
  totalSeconds,
  initialRemaining,
  timerPaused,
  examPaused,
  gradingBusy,
  timeExpired,
  onExpire,
  onTogglePause,
}: ExamTimerPillProps) {
  const [secondsLeft, setSecondsLeft] = useState(initialRemaining);
  const onExpireRef = useRef(onExpire);
  onExpireRef.current = onExpire;

  useEffect(() => {
    const syncRemaining = () => {
      if (startedAtRef.current === null) return;
      const effectiveNow = pausedAtRef.current ?? Date.now();
      const elapsed = Math.max(0, Math.floor((effectiveNow - startedAtRef.current) / 1000));
      const next = Math.max(0, totalSeconds - elapsed);
      setSecondsLeft((prev) => (prev === next ? prev : next));
      if (next === 0 && !timerPaused) {
        onExpireRef.current();
      }
    };

    syncRemaining();
    if (timerPaused || timeExpired) return undefined;
    const interval = setInterval(syncRemaining, 1000);
    return () => clearInterval(interval);
  }, [pausedAtRef, startedAtRef, timeExpired, timerPaused, totalSeconds]);

  const lowTime = secondsLeft < 600;
  const expired = timeExpired || secondsLeft === 0;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={examPaused ? 'Reia cronometrul simulării' : 'Pune cronometrul simulării pe pauză'}
      disabled={gradingBusy || expired}
      hitSlop={4}
      onPress={onTogglePause}
      style={({ pressed }) => [
        styles.timerPill,
        examPaused ? styles.timerPillPaused : lowTime && styles.timerPillLow,
        pressed && styles.pressed,
      ]}
    >
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.82}
        maxFontSizeMultiplier={1.12}
        style={[
          styles.timerText,
          examPaused ? styles.timerTextPaused : lowTime && styles.timerTextLow,
        ]}
      >
        {examPaused ? `▶ ${formatCountdown(secondsLeft)}` : `⏱ ${formatCountdown(secondsLeft)} · ⏸`}
      </Text>
    </Pressable>
  );
});

/**
 * Pure native 60fps timed EN/BAC exam simulation screen. Paints every item,
 * subpoint, MathJax SVG choice, and official rubric sheet synchronously on
 * Frame 0 with zero WebView boot lag, full keyboard ergonomics, timer pause
 * during AI photo grading, and airtight interaction locks.
 */
export function ExamSimulationScreen({ navigation, route }: Props) {
  const isFocused = useIsFocused();
  const frame = useSafeAreaFrame();
  const { gutter, contentWidth } = useResponsiveLayout(frame);
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const { keyboardInset, keyboardVisible } = useKeyboardHeight(isFocused);
  const { runAfterKeyboardDismiss } = useAfterKeyboardDismiss(keyboardVisible);
  const { authSessionKey, access, refresh: refreshAccess, applyServerAccess } = useCommercial();
  const { variantId, scope, fresh } = route.params;

  const variant = useMemo(
    () => getExamSimulationById(variantId) ?? EXAM_SIMULATIONS[0],
    [variantId],
  );
  const items = useMemo(() => getScopeItems(variant, scope), [scope, variant]);
  const totalSeconds = useMemo(
    () => getScopeDurationMinutes(variant, scope) * 60,
    [scope, variant],
  );

  const [initialDraft] = useState<ExamSimulationDraft | null>(() => {
    if (fresh) {
      clearExamDraft();
      return null;
    }
    const existing = getExamDraft();
    return isDraftForSimulation(existing, variant.id, scope) ? existing : null;
  });

  const initialElapsedSeconds = initialDraft
    ? Math.min(totalSeconds, Math.max(initialDraft.elapsedSeconds, totalSeconds - initialDraft.secondsLeft))
    : 0;
  const initialRemainingSeconds = initialDraft
    ? Math.min(totalSeconds, Math.max(0, initialDraft.secondsLeft))
    : totalSeconds;

  const [currentIndex, setCurrentIndex] = useState(() => (
    initialDraft ? Math.min(Math.max(0, items.length - 1), Math.max(0, initialDraft.currentIndex)) : 0
  ));
  const [stepTransition, setStepTransition] = useState<{ direction: -1 | 0 | 1; animate: boolean }>({
    direction: 0,
    animate: false,
  });
  const [timeExpired, setTimeExpired] = useState(() => initialRemainingSeconds === 0);
  const readingScale = useMathReadingScale();
  const [choiceAnswers, setChoiceAnswers] = useState<Record<string, number>>(
    () => initialDraft?.choiceAnswers ?? {},
  );
  const [textAnswers, setTextAnswers] = useState<Record<string, string>>(
    () => initialDraft?.textAnswers ?? {},
  );
  const [checkedRubricSteps, setCheckedRubricSteps] = useState<Record<string, readonly string[]>>(
    () => initialDraft?.checkedRubricSteps ?? {},
  );
  const [rubricScores, setRubricScores] = useState<Record<string, number>>(
    () => initialDraft?.rubricScores ?? {},
  );
  const [aiGradingResults, setAiGradingResults] = useState<Record<string, AiRubricGradingResult>>(
    () => initialDraft?.aiGradingResults ?? {},
  );
  const [gradingBusy, setGradingBusy] = useState(false);
  const [gradingTargetLabel, setGradingTargetLabel] = useState('');
  const [gradingError, setGradingError] = useState<string | null>(null);
  const [rubricSheetOpen, setRubricSheetOpen] = useState(false);
  const [rubricSheetEverOpened, setRubricSheetEverOpened] = useState(false);
  const [confirmMode, setConfirmMode] = useState<'submit' | 'exit' | null>(null);
  const [renderedConfirmMode, setRenderedConfirmMode] = useState<'submit' | 'exit'>('exit');
  const pendingConfirmActionRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (confirmMode !== null) {
      setRenderedConfirmMode(confirmMode);
    }
  }, [confirmMode]);
  const [examPaused, setExamPaused] = useState(false);
  const [pauseCount, setPauseCount] = useState(() => initialDraft?.pauseCount ?? 0);
  const [flaggedIds, setFlaggedIds] = useState<Record<string, boolean>>(
    () => initialDraft?.flaggedIds ?? {},
  );

  const mountedRef = useRef(true);
  const focusedRef = useRef(isFocused);
  const initialSessionKeyRef = useRef(authSessionKey);
  const latestSessionKeyRef = useRef(authSessionKey);
  const draftEpochRef = useRef(getExamDraftEpoch());
  const gradingLockRef = useRef(false);
  const gradingRequestSeqRef = useRef(0);
  const confirmModeRef = useRef<'submit' | 'exit' | null>(null);
  const leavingAllowedRef = useRef(false);
  const submittedOrDiscardedRef = useRef(false);
  const pauseCountRef = useRef<number>(initialDraft?.pauseCount ?? 0);
  const startedAtRef = useRef<number | null>(null);
  const pausedAtRef = useRef<number | null>(null);
  const timeExpiredNotifiedRef = useRef(false);
  const scrollRef = useRef<ScrollView>(null);
  const navStripRef = useRef<ScrollView>(null);
  const navChipPositionsRef = useRef<Record<number, number>>({});
  const currentItem = items[currentIndex] ?? items[0];

  useLayoutEffect(() => {
    if (startedAtRef.current === null) {
      startedAtRef.current = Date.now() - initialElapsedSeconds * 1000;
    }
  }, [initialElapsedSeconds]);

  const getRemainingSeconds = useCallback(() => {
    if (startedAtRef.current === null) return initialRemainingSeconds;
    const effectiveNow = pausedAtRef.current ?? Date.now();
    const elapsed = Math.max(0, Math.floor((effectiveNow - startedAtRef.current) / 1000));
    return Math.max(0, totalSeconds - elapsed);
  }, [initialRemainingSeconds, totalSeconds]);

  const latestDraftRef = useRef({
    currentIndex,
    choiceAnswers,
    textAnswers,
    checkedRubricSteps,
    rubricScores,
    aiGradingResults,
    flaggedIds,
    examPaused,
    gradingBusy,
  });

  useEffect(() => {
    latestDraftRef.current = {
      currentIndex,
      choiceAnswers,
      textAnswers,
      checkedRubricSteps,
      rubricScores,
      aiGradingResults,
      flaggedIds,
      examPaused,
      gradingBusy,
    };
  }, [
    aiGradingResults,
    checkedRubricSteps,
    choiceAnswers,
    currentIndex,
    examPaused,
    flaggedIds,
    gradingBusy,
    rubricScores,
    textAnswers,
  ]);

  useEffect(() => {
    focusedRef.current = isFocused;
  }, [isFocused]);

  useEffect(() => {
    latestSessionKeyRef.current = authSessionKey;
  }, [authSessionKey]);

  const persistDraftNow = useCallback((force: boolean) => {
    if (submittedOrDiscardedRef.current) return;
    if (latestSessionKeyRef.current !== initialSessionKeyRef.current) return;
    if (getExamDraftEpoch() !== draftEpochRef.current) return;
    const snap = latestDraftRef.current;
    const effectiveNow = pausedAtRef.current ?? Date.now();
    const elapsed = startedAtRef.current !== null
      ? Math.max(0, Math.floor((effectiveNow - startedAtRef.current) / 1000))
      : initialElapsedSeconds;
    const remaining = Math.max(0, totalSeconds - elapsed);
    const draft: ExamSimulationDraft = {
      version: 1,
      variantId: variant.id,
      examId: variant.examId,
      scope,
      currentIndex: snap.currentIndex,
      secondsLeft: remaining,
      elapsedSeconds: elapsed,
      pauseCount: pauseCountRef.current,
      choiceAnswers: snap.choiceAnswers,
      textAnswers: snap.textAnswers,
      checkedRubricSteps: snap.checkedRubricSteps,
      rubricScores: snap.rubricScores,
      aiGradingResults: snap.aiGradingResults,
      flaggedIds: snap.flaggedIds,
      savedAt: new Date().toISOString(),
    };
    if (!force && !snap.examPaused && !hasMeaningfulDraftProgress(draft)) return;
    saveExamDraft(draft);
  }, [initialElapsedSeconds, scope, totalSeconds, variant.examId, variant.id]);

  useEffect(() => () => {
    mountedRef.current = false;
    persistDraftNow(Boolean(initialDraft));
  }, [initialDraft, persistDraftNow]);

  // Debounced auto-save whenever answers, flags, rubric scores, or current item change.
  useEffect(() => {
    const timer = setTimeout(() => {
      persistDraftNow(examPaused);
    }, 350);
    return () => clearTimeout(timer);
  }, [
    aiGradingResults,
    checkedRubricSteps,
    choiceAnswers,
    currentIndex,
    examPaused,
    flaggedIds,
    persistDraftNow,
    rubricScores,
    textAnswers,
  ]);

  useEffect(() => {
    confirmModeRef.current = confirmMode;
  }, [confirmMode]);

  const [appBackgrounded, setAppBackgrounded] = useState(false);
  const appBackgroundedRef = useRef(false);

  const resumeTimerIfUnlocked = useCallback(() => {
    if (
      pausedAtRef.current !== null
      && startedAtRef.current !== null
      && !appBackgroundedRef.current
      && !latestDraftRef.current.examPaused
      && !latestDraftRef.current.gradingBusy
      && confirmModeRef.current === null
    ) {
      startedAtRef.current += Date.now() - pausedAtRef.current;
      pausedAtRef.current = null;
    }
  }, []);

  // Automatically freeze timer and persist draft if the app moves to background
  // (e.g. phone locked, incoming call, switching apps), except while launching camera/gallery
  // or while another screen (e.g. Paywall) covers the exam.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      const backgrounded = nextState !== 'active';
      appBackgroundedRef.current = backgrounded;
      setAppBackgrounded(backgrounded);
      if (!focusedRef.current) return;
      if (backgrounded) {
        if (pausedAtRef.current === null) {
          pausedAtRef.current = Date.now();
        }
        if (!gradingLockRef.current && !latestDraftRef.current.gradingBusy && !submittedOrDiscardedRef.current) {
          if (!latestDraftRef.current.examPaused) {
            latestDraftRef.current.examPaused = true;
            pauseCountRef.current = Math.min(500, pauseCountRef.current + 1);
            setPauseCount(pauseCountRef.current);
          }
          setExamPaused(true);
        }
        persistDraftNow(true);
      } else {
        resumeTimerIfUnlocked();
      }
    });
    return () => sub.remove();
  }, [persistDraftNow, resumeTimerIfUnlocked]);

  // Reset scroll synchronously right as the newly keyed exam item mounts.
  useLayoutEffect(() => {
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [currentIndex]);

  // Silently pre-parse neighboring exam item SVG ASTs so stepping paints in 0ms.
  useEffect(() => {
    const neighbors = [items[currentIndex + 1], items[currentIndex - 1]].filter(Boolean);
    if (neighbors.length === 0) return undefined;
    const task = InteractionManager.runAfterInteractions(() => {
      for (const neighbor of neighbors) {
        prewarmStudyMath({
          blocks: neighbor.prompt,
          inlineTexts: [
            ...(neighbor.choices ?? []),
            neighbor.answerDisplay,
          ],
        });
      }
    });
    return () => task.cancel();
  }, [currentIndex, items]);

  // Pause the exam countdown fairly while unfocused (e.g. Paywall), backgrounded, AI grading, manually paused, or confirming exit/submit.
  const timerPaused = !isFocused || appBackgrounded || gradingBusy || examPaused || confirmMode !== null;
  useEffect(() => {
    if (timerPaused) {
      if (pausedAtRef.current === null) pausedAtRef.current = Date.now();
    } else if (pausedAtRef.current !== null && startedAtRef.current !== null) {
      startedAtRef.current += Date.now() - pausedAtRef.current;
      pausedAtRef.current = null;
    }
  }, [timerPaused]);

  const handleTimerExpire = useCallback(() => {
    if (!focusedRef.current || timeExpiredNotifiedRef.current) return;
    timeExpiredNotifiedRef.current = true;
    setTimeExpired(true);
    Keyboard.dismiss();
    Haptics.notification(Haptics.NotificationFeedbackType.Warning);
    setRubricSheetOpen(false);
    setConfirmMode('submit');
  }, []);

  // Auto-scroll smoothly into short-answer input when the soft keyboard opens.
  useEffect(() => {
    if (!keyboardVisible || currentItem.kind !== 'short_answer') return undefined;
    const timer = setTimeout(() => {
      scrollRef.current?.scrollToEnd({ animated: true });
    }, 90);
    return () => clearTimeout(timer);
  }, [currentItem.kind, keyboardVisible]);

  const cycleScale = useCallback(() => {
    if (gradingBusy) return;
    Keyboard.dismiss();
    Haptics.selection();
    setMathReadingScale(nextMathReadingScale(readingScale));
  }, [gradingBusy, readingScale]);

  const isItemAnswered = useCallback((itemId: string, kind: ExamItemKind): boolean => {
    if (kind === 'choice') return choiceAnswers[itemId] !== undefined;
    if (kind === 'short_answer') return Boolean(textAnswers[itemId]?.trim());
    return rubricScores[itemId] !== undefined || aiGradingResults[itemId]?.status === 'graded';
  }, [aiGradingResults, choiceAnswers, rubricScores, textAnswers]);

  const unansweredItems = useMemo(
    () => items
      .map((item, idx) => ({ item, idx }))
      .filter(({ item }) => !isItemAnswered(item.id, item.kind)),
    [isItemAnswered, items],
  );
  const flaggedItems = useMemo(
    () => items
      .map((item, idx) => ({ item, idx }))
      .filter(({ item }) => Boolean(flaggedIds[item.id])),
    [flaggedIds, items],
  );
  const answeredCount = items.length - unansweredItems.length;

  const toggleExamPause = useCallback(() => {
    if (gradingBusy || timeExpired) return;
    Keyboard.dismiss();
    Haptics.selection();
    setRubricSheetOpen(false);
    if (!examPaused) {
      if (pausedAtRef.current === null) pausedAtRef.current = Date.now();
      if (!latestDraftRef.current.examPaused) {
        latestDraftRef.current.examPaused = true;
        pauseCountRef.current = Math.min(500, pauseCountRef.current + 1);
        setPauseCount(pauseCountRef.current);
      }
      setExamPaused(true);
      persistDraftNow(true);
    } else {
      latestDraftRef.current.examPaused = false;
      setExamPaused(false);
    }
  }, [examPaused, gradingBusy, persistDraftNow, timeExpired]);

  const saveAndExitSimulation = () => {
    if (gradingBusy || submittedOrDiscardedRef.current || leavingAllowedRef.current) return;
    Keyboard.dismiss();
    Haptics.selection();
    if (pausedAtRef.current === null) pausedAtRef.current = Date.now();
    if (!latestDraftRef.current.examPaused) {
      latestDraftRef.current.examPaused = true;
      pauseCountRef.current = Math.min(500, pauseCountRef.current + 1);
      setPauseCount(pauseCountRef.current);
    }
    persistDraftNow(true);
    leavingAllowedRef.current = true;
    const navigateBack = () => {
      beginAppTransition();
      navigation.goBack();
    };
    if (confirmModeRef.current !== null) {
      pendingConfirmActionRef.current = navigateBack;
      setConfirmMode(null);
    } else {
      navigateBack();
    }
  };

  const discardAndExitSimulation = () => {
    if (gradingBusy || submittedOrDiscardedRef.current || leavingAllowedRef.current) return;
    Keyboard.dismiss();
    Haptics.selection();
    submittedOrDiscardedRef.current = true;
    clearExamDraft();
    leavingAllowedRef.current = true;
    const navigateBack = () => {
      beginAppTransition();
      navigation.goBack();
    };
    if (confirmModeRef.current !== null) {
      pendingConfirmActionRef.current = navigateBack;
      setConfirmMode(null);
    } else {
      navigateBack();
    }
  };

  const toggleCurrentFlag = () => {
    if (gradingBusy || examPaused) return;
    Haptics.selection();
    setFlaggedIds((map) => ({ ...map, [currentItem.id]: !map[currentItem.id] }));
  };

  const hasSessionProgress = useCallback(() => (
    Boolean(initialDraft)
    || answeredCount > 0
    || examPaused
    || flaggedItems.length > 0
    || currentIndex > 0
    || getRemainingSeconds() < totalSeconds - 3
  ), [answeredCount, currentIndex, examPaused, flaggedItems.length, getRemainingSeconds, initialDraft, totalSeconds]);

  // Block hardware Back and navigation removal while AI grades.
  useEffect(() => {
    if (!gradingBusy) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => true);
    const removeUnsub = navigation.addListener('beforeRemove', (event) => {
      if (!leavingAllowedRef.current && event.data.action.type !== 'RESET') {
        event.preventDefault();
      }
    });
    return () => {
      sub.remove();
      removeUnsub();
    };
  }, [gradingBusy, navigation]);

  useEffect(() => {
    if (!isFocused || gradingBusy || confirmMode !== null || rubricSheetOpen) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!examPaused && !hasSessionProgress()) return false;
      Keyboard.dismiss();
      Haptics.selection();
      if (examPaused) {
        latestDraftRef.current.examPaused = false;
        setExamPaused(false);
      } else {
        setConfirmMode('exit');
      }
      return true;
    });
    return () => sub.remove();
  }, [confirmMode, examPaused, gradingBusy, hasSessionProgress, isFocused, rubricSheetOpen]);

  const jumpToIndex = (nextIdx: number) => {
    if (gradingBusy || nextIdx < 0 || nextIdx >= items.length || nextIdx === currentIndex) return;
    const stepDirection: -1 | 1 = nextIdx > currentIndex ? 1 : -1;
    Haptics.selection();
    runAfterKeyboardDismiss(() => {
      if (!mountedRef.current) return;
      setGradingError(null);
      setStepTransition({ direction: stepDirection, animate: true });
      setCurrentIndex(nextIdx);
      const chipX = navChipPositionsRef.current[nextIdx];
      if (chipX !== undefined) {
        navStripRef.current?.scrollTo({
          x: Math.max(0, chipX - Math.round(frame.width * 0.32)),
          animated: !reducedMotion,
        });
      }
    });
  };

  const openConfirmModal = useCallback((mode: 'submit' | 'exit') => {
    if (gradingBusy) return;
    Haptics.selection();
    runAfterKeyboardDismiss(() => {
      if (mountedRef.current) setConfirmMode(mode);
    });
  }, [gradingBusy, runAfterKeyboardDismiss]);

  const toggleRubricCriterion = (criterionId: string) => {
    if (!currentItem.rubric || gradingBusy) return;
    Keyboard.dismiss();
    Haptics.selection();
    const prev = checkedRubricSteps[currentItem.id] ?? [];
    const nextIds = prev.includes(criterionId)
      ? prev.filter((id) => id !== criterionId)
      : [...prev, criterionId];
    const nextPoints = currentItem.rubric
      .filter((c) => nextIds.includes(c.id))
      .reduce((sum, c) => sum + c.points, 0);
    setCheckedRubricSteps((map) => ({ ...map, [currentItem.id]: nextIds }));
    setRubricScores((map) => ({ ...map, [currentItem.id]: nextPoints }));
    setAiGradingResults((map) => {
      if (!(currentItem.id in map)) return map;
      const next = { ...map };
      delete next[currentItem.id];
      return next;
    });
  };

  const handleCancelGrading = useCallback(() => {
    gradingRequestSeqRef.current += 1;
    gradingLockRef.current = false;
    latestDraftRef.current.gradingBusy = false;
    setGradingBusy(false);
    setGradingError('Corectarea a durat prea mult. Poți reîncerca sau completa baremul manual.');
    Haptics.selection();
  }, []);

  const launchPhotoGrading = async (source: 'camera' | 'gallery') => {
    if (gradingLockRef.current || gradingBusy) return;
    Keyboard.dismiss();
    if (access && !access.canAnalyze) {
      beginAppTransition();
      navigation.navigate('Paywall', { source: 'quota', access });
      return;
    }

    const targetItem = currentItem;
    const requestSeq = gradingRequestSeqRef.current + 1;
    gradingRequestSeqRef.current = requestSeq;
    gradingLockRef.current = true;
    setGradingError(null);
    let pickedUri: string | undefined;
    try {
      let picked: ImagePicker.ImagePickerResult;
      if (source === 'camera') {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) {
          gradingLockRef.current = false;
          resumeTimerIfUnlocked();
          if (mountedRef.current) {
            setGradingError('Permisiunea pentru cameră este necesară ca să fotografiezi rezolvarea.');
          }
          return;
        }
        picked = await ImagePicker.launchCameraAsync({
          mediaTypes: ['images'],
          quality: 0.9,
          exif: false,
        });
      } else {
        picked = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images'],
          quality: 0.9,
          exif: false,
        });
      }
      pickedUri = picked.assets?.[0]?.uri;
      if (!mountedRef.current || gradingRequestSeqRef.current !== requestSeq) return;
      if (picked.canceled || !pickedUri) {
        gradingLockRef.current = false;
        resumeTimerIfUnlocked();
        return;
      }

      setGradingTargetLabel(`${targetItem.numberLabel} · ${targetItem.maxPoints} PUNCTE`);
      setGradingBusy(true);
      Haptics.impact(Haptics.ImpactFeedbackStyle.Light);
      const asset = picked.assets[0];
      const grading = await gradeExamSolutionPhoto({
        examId: variant.examId,
        item: targetItem,
        imageUri: pickedUri,
        imageDimensions: { width: asset.width, height: asset.height },
      });
      if (!mountedRef.current || gradingRequestSeqRef.current !== requestSeq) {
        void refreshAccess();
        return;
      }
      void refreshAccess();
      setAiGradingResults((map) => ({ ...map, [targetItem.id]: grading }));
      if (grading.status === 'graded') {
        setCheckedRubricSteps((map) => {
          if (!(targetItem.id in map)) return map;
          const next = { ...map };
          delete next[targetItem.id];
          return next;
        });
        setRubricScores((map) => ({ ...map, [targetItem.id]: grading.awardedPoints }));
        Haptics.notification(Haptics.NotificationFeedbackType.Success);
      } else {
        Haptics.notification(Haptics.NotificationFeedbackType.Warning);
      }
      gradingLockRef.current = false;
      setGradingBusy(false);
    } catch (error) {
      if (!mountedRef.current || gradingRequestSeqRef.current !== requestSeq) return;
      const wasBusy = latestDraftRef.current.gradingBusy;
      gradingLockRef.current = false;
      latestDraftRef.current.gradingBusy = false;
      setGradingBusy(false);
      if (!wasBusy) {
        resumeTimerIfUnlocked();
      }
      const gate = commercialGateFromError(error);
      if (gate) {
        if (gate.access) applyServerAccess(gate.access);
        if (isTemporaryCommercialLimit(gate.reason)) {
          setGradingError(gate.message);
          Haptics.notification(Haptics.NotificationFeedbackType.Warning);
          return;
        }
        const gateAccess = gate.access ?? access;
        beginAppTransition();
        navigation.navigate('Paywall', { source: 'quota', ...(gateAccess ? { access: gateAccess } : {}) });
        return;
      }
      setGradingError(friendlyExamGradingError(error));
      Haptics.notification(Haptics.NotificationFeedbackType.Error);
    } finally {
      if (pickedUri) {
        deleteTemporaryCapturedImages([pickedUri]);
      }
    }
  };

  const finishExam = () => {
    if (gradingBusy || submittedOrDiscardedRef.current || leavingAllowedRef.current) return;
    Keyboard.dismiss();
    submittedOrDiscardedRef.current = true;
    leavingAllowedRef.current = true;
    clearExamDraft();
    setExamPaused(false);
    const itemAwarded: Record<string, number> = {};
    const summaryItems: ExamResultItemSummary[] = items.map((item) => {
      let pts = 0;
      let userAnswerLabel: string | undefined;
      let answerStatus: ExamResultItemSummary['answerStatus'];
      if (item.kind === 'choice') {
        const chosenIdx = choiceAnswers[item.id];
        const evaluation = evaluateAutoExamItem(item, { choiceIndex: chosenIdx });
        pts = evaluation.awardedPoints;
        userAnswerLabel = chosenIdx !== undefined && item.choices?.[chosenIdx]
          ? `${CHOICE_LETTERS[chosenIdx]}) ${item.choices[chosenIdx]}`
          : 'Fără răspuns';
        answerStatus = chosenIdx === undefined ? 'skipped' : evaluation.correct ? 'correct' : 'wrong';
      } else if (item.kind === 'short_answer') {
        const rawText = textAnswers[item.id]?.trim() ?? '';
        const evaluation = evaluateAutoExamItem(item, { text: rawText });
        pts = evaluation.awardedPoints;
        userAnswerLabel = rawText ? rawText : 'Fără răspuns';
        answerStatus = !rawText ? 'skipped' : evaluation.correct ? 'correct' : 'wrong';
      } else {
        pts = rubricScores[item.id] ?? 0;
        answerStatus = 'rubric';
        userAnswerLabel = aiGradingResults[item.id]?.status === 'graded'
          ? 'Corectat cu Profu’ AI'
          : rubricScores[item.id] !== undefined
            ? 'Autoevaluare pe barem'
            : 'Nepunctat pe barem';
      }
      itemAwarded[item.id] = pts;
      return {
        itemId: item.id,
        numberLabel: item.numberLabel,
        title: item.title,
        subject: item.subject,
        awardedPoints: pts,
        maxPoints: item.maxPoints,
        userAnswerLabel,
        answerStatus,
      };
    });

    const score = computeExamScore(variant, scope, itemAwarded);
    const effectiveNow = pausedAtRef.current ?? Date.now();
    const elapsedSeconds = Math.min(
      totalSeconds,
      Math.max(1, Math.floor((effectiveNow - (startedAtRef.current ?? effectiveNow)) / 1000)),
    );

    const finalPauseCount = pauseCountRef.current;

    recordExamSimulation({
      id: `exam-${Date.now()}`,
      variantId: variant.id,
      examId: variant.examId,
      scope,
      completedAt: new Date().toISOString(),
      awardedPoints: score.awardedPoints,
      maxPoints: score.maxPoints,
      grade: score.grade,
      elapsedSeconds,
      subjectPoints: score.subjectPoints,
      pauseCount: finalPauseCount,
    });

    Haptics.notification(Haptics.NotificationFeedbackType.Success);
    leavingAllowedRef.current = true;
    const openResult = () => {
      beginAppTransition();
      navigation.replace('ExamResult', {
        variantId: variant.id,
        examId: variant.examId,
        scope,
        officePoints: score.officePoints,
        subjectPoints: score.subjectPoints,
        awardedPoints: score.awardedPoints,
        maxPoints: score.maxPoints,
        grade: score.grade,
        elapsedSeconds,
        pauseCount: finalPauseCount,
        items: summaryItems,
      });
    };
    if (confirmModeRef.current !== null) {
      pendingConfirmActionRef.current = openResult;
      setConfirmMode(null);
    } else {
      openResult();
    }
  };

  const displayRemainingSeconds = examPaused || confirmMode !== null ? getRemainingSeconds() : initialRemainingSeconds;
  const currentRubricScore = rubricScores[currentItem.id];
  const currentAiResult = aiGradingResults[currentItem.id];
  const currentCheckedSteps = checkedRubricSteps[currentItem.id] ?? [];
  const currentTextValue = textAnswers[currentItem.id] ?? '';
  const isCurrentFlagged = Boolean(flaggedIds[currentItem.id]);
  const innerMathWidth = Math.max(220, Math.min(contentWidth, frame.width - gutter * 2) - 32);
  const showShortKeyboardDock = currentItem.kind === 'short_answer' && keyboardVisible;
  const scrollBottomPadding = keyboardVisible ? 18 : 22;
  const unansweredPreview = unansweredItems
    .slice(0, 4)
    .map(({ item }) => item.numberLabel)
    .join(', ');
  const flaggedPreview = flaggedItems
    .slice(0, 4)
    .map(({ item }) => item.numberLabel)
    .join(', ');

  return (
    <View style={styles.safe}>
      <ComicBackdrop />

      {/* Compact curved Sapphire-Violet Exam Simulation Canopy */}
      <Pressable
        accessible={false}
        onPress={Keyboard.dismiss}
        style={[styles.canopy, { paddingTop: insets.top ?? 0 }]}
      >
        <LinearGradient
          colors={['#227CE2', '#3B42E4', '#4B1EC8', '#2F0F94']}
          start={{ x: 0.05, y: 0 }}
          end={{ x: 0.95, y: 1 }}
          style={styles.fill}
        />
        <RoyalHeroCanopyBackdrop rimRadius={26} showGradient={false} />

        <View style={[styles.topBar, { paddingHorizontal: gutter }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Ieși din simulare"
            disabled={gradingBusy}
            hitSlop={8}
            onPress={() => {
              if (hasSessionProgress()) {
                openConfirmModal('exit');
              } else {
                Keyboard.dismiss();
                Haptics.selection();
                submittedOrDiscardedRef.current = true;
                leavingAllowedRef.current = true;
                beginAppTransition();
                navigation.goBack();
              }
            }}
            style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}
          >
            <CachedSurface
              borderRadius={19}
              backgroundColor="#FFFFFF"
              shadow={LIQUID_SHADOWS.canopyGlassOutset}
              borderWidth={1.1}
              borderColor="rgba(255, 255, 255, 0.94)"
              padTop={3}
              padX={5}
              padBottom={7}
            />
            <MiniGlyph name="close" size={16} color={colors.violetDeep} />
          </Pressable>

          <ExamTimerPill
            startedAtRef={startedAtRef}
            pausedAtRef={pausedAtRef}
            totalSeconds={totalSeconds}
            initialRemaining={initialRemainingSeconds}
            timerPaused={timerPaused}
            examPaused={examPaused}
            gradingBusy={gradingBusy}
            timeExpired={timeExpired}
            onExpire={handleTimerExpire}
            onTogglePause={toggleExamPause}
          />

          <View style={styles.progressPill}>
            <Text maxFontSizeMultiplier={1.12} style={styles.progressPillText}>
              {answeredCount}/{items.length}
            </Text>
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Mărime text: ${mathReadingScaleBadge(readingScale)}`}
            disabled={gradingBusy}
            hitSlop={6}
            onPress={cycleScale}
            style={({ pressed }) => [styles.scalePill, pressed && styles.pressed]}
          >
            <CachedSurface
              borderRadius={radii.pill}
              backgroundColor="#FFFFFF"
              shadow={LIQUID_SHADOWS.canopyGlassOutset}
              borderWidth={1.1}
              borderColor="rgba(255, 255, 255, 0.94)"
              padTop={3}
              padX={4}
              padBottom={6}
            />
            <Text maxFontSizeMultiplier={1.12} style={styles.scalePillText}>
              {mathReadingScaleBadge(readingScale)}
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Predă lucrarea și calculează nota"
            disabled={gradingBusy}
            onPress={() => openConfirmModal('submit')}
            style={({ pressed }) => [styles.submitPill, pressed && styles.pressed]}
          >
            <CachedSurface
              borderRadius={radii.pill}
              backgroundColor={colors.lime}
              shadow={LIQUID_SHADOWS.limeOutset}
              borderWidth={1.1}
              borderColor="rgba(255, 255, 255, 0.72)"
              padTop={3}
              padX={4}
              padBottom={6}
            />
            <Text maxFontSizeMultiplier={1.12} style={styles.submitPillText}>Predă</Text>
          </Pressable>
        </View>
      </Pressable>

      {examPaused ? (
        <ScrollView
          bounces={false}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[
            styles.pauseStageWrap,
            { paddingHorizontal: gutter, paddingBottom: Math.max(insets.bottom, 20) + 12 },
          ]}
        >
          <SmoothReveal distance={16} scaleFrom={0.968} duration={250} style={[styles.cardWrap, styles.fullWidth, { maxWidth: contentWidth }]}>
            <CachedOutsetShadow borderRadius={28} shadow={LIQUID_SHADOWS.cardOutset} />
            <View style={styles.pauseCard}>
              <LinearGradient
                colors={['#FFFFFF', '#FBF8FF']}
                start={{ x: 0.5, y: 0 }}
                end={{ x: 0.5, y: 1 }}
                style={styles.fill}
              />
              <CachedInsetRelief borderRadius={28} shadow={LIQUID_SHADOWS.cardInset} />
              <SmoothPop fromScale={0.82} style={styles.pauseMascotWrap}>
                <SpotlightAura size={96} tone="violet" active={!reducedMotion} />
                <Mascot pose="wave" size={88} active={!reducedMotion} />
              </SmoothPop>
              <View style={styles.pauseBadge}>
                <Text style={styles.pauseBadgeText}>
                  CRONOMETRU OPRIT · {formatCountdown(displayRemainingSeconds)}{pauseCount > 0 ? ` · PAUZA #${pauseCount}` : ''}
                </Text>
              </View>
              <Text style={styles.pauseTitle}>Simulare în pauză</Text>
              <Text style={styles.pauseText}>
                Cronometrul este oprit, iar progresul tău ({answeredCount}/{items.length}) este salvat automat — poți reveni oricând din Examene sau Învață.
              </Text>
              <PressableScale
                accessibilityRole="button"
                accessibilityLabel="Continuă simularea"
                pressedScale={0.97}
                haptic="medium"
                onPress={toggleExamPause}
                style={styles.pauseResumeWrap}
                backdrop={
                  <CachedOutsetShadow
                    borderRadius={radii.pill}
                    shadow={LIQUID_SHADOWS.limeOutset}
                    padTop={10}
                    padX={16}
                    padBottom={20}
                  />
                }
                contentStyle={styles.pauseResumeBtn}
              >
                <LinearGradient
                  colors={['#FFE278', '#FFC02E', '#EA940A']}
                  start={{ x: 0.08, y: 0 }}
                  end={{ x: 0.92, y: 1 }}
                  style={styles.fill}
                />
                <CachedInsetRelief borderRadius={radii.pill} shadow={LIQUID_SHADOWS.limeInset} />
                <Text style={styles.pauseResumeText}>Continuă simularea</Text>
                <View style={styles.mainNavArrow}>
                  <MiniGlyph name="next" size={16} color={colors.paper} />
                </View>
              </PressableScale>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Salvează simularea și ieși pentru mai târziu"
                onPress={saveAndExitSimulation}
                style={({ pressed }) => [styles.pauseSaveExitBtn, pressed && styles.pressed]}
              >
                <Text style={styles.pauseSaveExitText}>Salvează și ieși pentru mai târziu</Text>
              </Pressable>
            </View>
          </SmoothReveal>
        </ScrollView>
      ) : (
      <>
      <View style={styles.navStripWrap}>
        <ScrollView
          ref={navStripRef}
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[styles.navStrip, { paddingHorizontal: gutter }]}
        >
          {items.map((item, idx) => {
            const active = idx === currentIndex;
            const answered = isItemAnswered(item.id, item.kind);
            const flagged = Boolean(flaggedIds[item.id]);
            const chipBg = active
              ? colors.violet
              : flagged
                ? '#FFF8D8'
                : answered
                  ? '#F5FFD6'
                  : '#FFFFFF';
            const chipBorder = active
              ? 'rgba(255, 255, 255, 0.36)'
              : flagged
                ? 'rgba(220, 168, 22, 0.45)'
                : answered
                  ? 'rgba(130, 184, 16, 0.4)'
                  : 'rgba(255, 255, 255, 0.94)';
            return (
              <Pressable
                key={item.id}
                accessibilityRole="tab"
                accessibilityState={{ selected: active, disabled: gradingBusy }}
                disabled={gradingBusy}
                onLayout={(event) => {
                  navChipPositionsRef.current[idx] = event.nativeEvent.layout.x;
                }}
                onPress={() => jumpToIndex(idx)}
                style={({ pressed }) => [
                  styles.navChip,
                  pressed && styles.pressed,
                ]}
              >
                <CachedSurface
                  borderRadius={radii.pill}
                  backgroundColor={chipBg}
                  shadow={active ? LIQUID_SHADOWS.pillActiveViolet : LIQUID_SHADOWS.chipSurface}
                  borderWidth={1.1}
                  borderColor={chipBorder}
                  padTop={6}
                  padX={9}
                  padBottom={11}
                />
                <Text style={[styles.navChipText, active && styles.navChipTextActive]}>
                  {item.numberLabel}
                </Text>
                {flagged ? (
                  <Text accessible={false} style={[styles.flagChipStar, active && styles.flagChipStarActive]}>
                    ★
                  </Text>
                ) : answered ? (
                  <View style={[styles.answeredDot, active && styles.answeredDotActive]} />
                ) : null}
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      <View style={[styles.flexBody, keyboardVisible && { paddingBottom: keyboardInset }]}>
        <ScrollView
          ref={scrollRef}
          style={styles.flexBody}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={[
            styles.scrollBody,
            { paddingHorizontal: gutter, paddingBottom: scrollBottomPadding },
          ]}
        >
          <StepTransitionStage
            key={currentItem.id}
            direction={stepTransition.direction}
            animate={stepTransition.animate}
            style={[styles.stageWrap, { maxWidth: contentWidth }]}
          >
            <View style={styles.cardWrap}>
              <CachedOutsetShadow borderRadius={26} shadow={LIQUID_SHADOWS.cardOutset} />
              <Pressable
                accessible={false}
                onPress={Keyboard.dismiss}
                style={styles.promptCard}
              >
                <LinearGradient
                  colors={['#FFFFFF', '#FBF8FF']}
                  start={{ x: 0.5, y: 0 }}
                  end={{ x: 0.5, y: 1 }}
                  style={styles.fill}
                />
                <CachedInsetRelief borderRadius={26} shadow={LIQUID_SHADOWS.cardInset} />
                <View style={styles.itemMetaRow}>
                  <View style={[styles.subjectBadge, { backgroundColor: SUBJECT_BADGE_BG[currentItem.subject] }]}>
                    <Text style={[styles.subjectBadgeText, { color: SUBJECT_BADGE_TEXT[currentItem.subject] }]}>
                      {currentItem.numberLabel}
                    </Text>
                  </View>
                  <View style={styles.itemMetaRight}>
                    <SmoothPop trigger={isCurrentFlagged} animateOnMount={false} fromScale={0.88} fadeOnMount={false}>
                      <PressableScale
                        accessibilityRole="button"
                        accessibilityState={{ selected: isCurrentFlagged }}
                        accessibilityLabel={isCurrentFlagged ? 'Scoate marcajul de revizuit' : 'Marchează itemul de revizuit mai târziu'}
                        disabled={gradingBusy}
                        pressedScale={0.95}
                        haptic="none"
                        onPress={toggleCurrentFlag}
                        contentStyle={styles.flagPill}
                      >
                        <CachedSurface
                          borderRadius={radii.pill}
                          backgroundColor={isCurrentFlagged ? '#FFF7CE' : '#FAF8FF'}
                          borderWidth={1.1}
                          borderColor={isCurrentFlagged ? 'rgba(220, 168, 22, 0.55)' : '#FFFFFF'}
                          shadow={LIQUID_SHADOWS.chipSurface}
                          padTop={3}
                          padX={5}
                          padBottom={7}
                        />
                        <Text style={[styles.flagPillText, isCurrentFlagged && styles.flagPillTextActive]}>
                          {isCurrentFlagged ? '★ De revizuit' : '☆ Revizuiește'}
                        </Text>
                      </PressableScale>
                    </SmoothPop>
                    <View style={styles.pointsBadge}>
                      <Text style={styles.pointsBadgeText}>{currentItem.maxPoints}p</Text>
                    </View>
                  </View>
                </View>

                <Text style={styles.itemTitle}>{currentItem.title}</Text>

                <StudyBlocksView
                  blocks={currentItem.prompt}
                  scale={readingScale}
                  maxWidth={innerMathWidth}
                  accent={SUBJECT_ACCENT[currentItem.subject]}
                />
              </Pressable>
            </View>

          {currentItem.kind === 'choice' && currentItem.choices ? (
            <View style={styles.choicesStack}>
              {currentItem.choices.map((label, idx) => {
                const selected = choiceAnswers[currentItem.id] === idx;
                return (
                  <PressableScale
                    key={`${currentItem.id}-c-${idx}`}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected, disabled: gradingBusy }}
                    disabled={gradingBusy}
                    pressedScale={0.978}
                    haptic="none"
                    onPress={() => {
                      Keyboard.dismiss();
                      Haptics.selection();
                      setChoiceAnswers((map) => ({ ...map, [currentItem.id]: idx }));
                    }}
                    contentStyle={styles.choiceCard}
                  >
                    <CachedSurface
                      borderRadius={20}
                      backgroundColor={selected ? colors.violetSoft : '#FFFFFF'}
                      shadow={selected ? LIQUID_SHADOWS.cardOutsetSoft : LIQUID_SHADOWS.chipSurface}
                      borderWidth={1.2}
                      borderColor={selected ? 'rgba(124, 60, 255, 0.55)' : 'rgba(255, 255, 255, 0.94)'}
                      padTop={3}
                      padX={6}
                      padBottom={9}
                    />
                    <SmoothPop
                      trigger={selected}
                      animateOnMount={false}
                      fromScale={0.78}
                      fadeOnMount={false}
                      style={[styles.choiceBadge, selected && styles.choiceBadgeSelected]}
                    >
                      <Text style={[styles.choiceBadgeText, selected && styles.choiceBadgeTextSelected]}>
                        {CHOICE_LETTERS[idx]}
                      </Text>
                    </SmoothPop>
                    <View style={styles.choiceBody}>
                      <StudyInlineText
                        text={label}
                        scale={readingScale}
                        mathSize="choice"
                        maxMathWidth={innerMathWidth - 58}
                        textStyle={styles.choiceLabel}
                      />
                    </View>
                  </PressableScale>
                );
              })}
            </View>
          ) : currentItem.kind === 'short_answer' ? (
            <View style={styles.shortAnswerBox}>
              <View style={styles.cardWrap}>
                <CachedOutsetShadow borderRadius={20} shadow={LIQUID_SHADOWS.cardOutsetSoft} padTop={6} padX={10} padBottom={14} />
                <View style={[styles.inputWrap, Boolean(currentTextValue.trim()) && styles.inputWrapFilled]}>
                  <CachedInsetRelief borderRadius={19} shadow={LIQUID_SHADOWS.trackRecess} zIndex={0} />
                  <TextInput
                    editable={!gradingBusy}
                    autoCorrect={false}
                    autoCapitalize="none"
                    returnKeyType={currentIndex + 1 < items.length ? 'next' : 'done'}
                    value={currentTextValue}
                    onSubmitEditing={() => {
                      if (currentTextValue.trim() && currentIndex + 1 < items.length) {
                        jumpToIndex(currentIndex + 1);
                      } else {
                        Keyboard.dismiss();
                      }
                    }}
                    onChangeText={(value) => setTextAnswers((map) => ({ ...map, [currentItem.id]: value }))}
                    placeholder={currentItem.inputHint ?? 'Scrie răspunsul final'}
                    placeholderTextColor={colors.inkMuted}
                    selectionColor={colors.violet}
                    style={styles.shortInput}
                  />
                  {currentTextValue ? (
                    <SmoothPop fromScale={0.7}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Șterge răspunsul"
                        hitSlop={8}
                        onPress={() => setTextAnswers((map) => ({ ...map, [currentItem.id]: '' }))}
                        style={styles.clearInputBtn}
                      >
                        <MiniGlyph name="close" size={14} color={colors.ink} />
                      </Pressable>
                    </SmoothPop>
                  ) : null}
                </View>
              </View>

              {!showShortKeyboardDock ? (
                <>
                  <View style={styles.symbolChipsRow}>
                    {QUICK_MATH_SYMBOLS.map((sym) => (
                      <Pressable
                        key={sym}
                        accessibilityRole="button"
                        accessibilityLabel={`Inserează simbolul ${sym}`}
                        onPress={() => {
                          Haptics.selection();
                          setTextAnswers((map) => ({
                            ...map,
                            [currentItem.id]: `${map[currentItem.id] ?? ''}${sym === '−' ? '-' : sym}`,
                          }));
                        }}
                        style={({ pressed }) => [styles.symbolChip, pressed && styles.pressed]}
                      >
                        <CachedSurface
                          borderRadius={13}
                          backgroundColor="#FFFFFF"
                          borderWidth={1.1}
                          borderColor="#FFFFFF"
                          shadow={LIQUID_SHADOWS.chipSurface}
                          padTop={4}
                          padX={5}
                          padBottom={8}
                        />
                        <Text style={styles.symbolChipText}>{sym}</Text>
                      </Pressable>
                    ))}
                  </View>

                  <SmoothPresence visible={Boolean(currentTextValue.trim())} distance={6} enterDuration={190} exitDuration={120}>
                    <View style={styles.savedInlinePill}>
                      <MiniGlyph name="check" size={12} color={colors.limeDeep} />
                      <Text style={styles.savedInlineText}>Răspuns salvat pentru acest item</Text>
                    </View>
                  </SmoothPresence>
                </>
              ) : null}
            </View>
          ) : (
            <View style={styles.cardWrap}>
              <CachedOutsetShadow borderRadius={26} shadow={LIQUID_SHADOWS.cardOutset} />
              <View style={styles.rubricWorkspace}>
                <LinearGradient
                  colors={['#FFFFFF', '#FBF8FF']}
                  start={{ x: 0.5, y: 0 }}
                  end={{ x: 0.5, y: 1 }}
                  style={styles.fill}
                />
                <CachedInsetRelief borderRadius={26} shadow={LIQUID_SHADOWS.cardInset} />
                <View style={styles.rubricHeaderRow}>
                  <View style={styles.rubricHeaderCopy}>
                    <Text style={styles.cardKicker}>REDACTARE PE CAIET · {currentItem.maxPoints} PUNCTE</Text>
                    <Text style={styles.rubricTitle}>Verifică rezolvarea pe barem</Text>
                  </View>
                  <SmoothPop
                    trigger={currentRubricScore ?? -1}
                    animateOnMount={false}
                    fromScale={0.84}
                    fadeOnMount={false}
                    style={[styles.rubricPtsPill, currentRubricScore !== undefined && styles.rubricPtsPillScored]}
                  >
                    <Text style={[styles.rubricPtsText, currentRubricScore !== undefined && styles.rubricPtsTextScored]}>
                      {currentRubricScore !== undefined ? `${currentRubricScore}/${currentItem.maxPoints}p` : `0/${currentItem.maxPoints}p`}
                    </Text>
                  </SmoothPop>
                </View>

                <Text style={styles.rubricNote}>
                  Rezolvă problema pe hârtie ca la examen, apoi fotografiază pagina pentru corectare pe barem cu Profu’ AI sau notează-te offline după baremul model.
                </Text>

                <View style={styles.photoActionsRow}>
                  <PressableScale
                    accessibilityRole="button"
                    accessibilityLabel="Fotografiază rezolvarea pentru corectare pe barem cu Profu AI"
                    disabled={gradingBusy}
                    pressedScale={0.97}
                    haptic="medium"
                    onPress={() => void launchPhotoGrading('camera')}
                    style={styles.cameraBtnWrap}
                    backdrop={
                      <CachedOutsetShadow
                        borderRadius={radii.pill}
                        shadow={LIQUID_SHADOWS.limeOutset}
                        padTop={4}
                        padX={8}
                        padBottom={12}
                      />
                    }
                    contentStyle={styles.cameraBtn}
                  >
                    <LinearGradient
                      colors={['#FFE278', '#FFC02E', '#EA940A']}
                      start={{ x: 0.08, y: 0 }}
                      end={{ x: 0.92, y: 1 }}
                      style={styles.fill}
                    />
                    <CachedInsetRelief borderRadius={radii.pill} shadow={LIQUID_SHADOWS.limeInset} />
                    <AppIcon name="camera" size={22} />
                    <Text style={styles.cameraBtnText}>
                      Corectează poza (AI)
                    </Text>
                  </PressableScale>

                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Alege o fotografie din galerie pentru barem"
                    disabled={gradingBusy}
                    onPress={() => void launchPhotoGrading('gallery')}
                    style={({ pressed }) => [styles.galleryMiniBtn, pressed && styles.pressed]}
                  >
                    <CachedSurface
                      borderRadius={18}
                      backgroundColor={colors.violetSoft}
                      shadow={LIQUID_SHADOWS.orbSurface}
                      borderWidth={1.1}
                      borderColor="rgba(255, 255, 255, 0.94)"
                      padTop={3}
                      padX={4}
                      padBottom={7}
                    />
                    <AppIcon name="gallery" size={22} />
                  </Pressable>
                </View>

                {gradingError ? (
                  <InlineNotice tone="error" compact message={gradingError} />
                ) : null}

                {currentAiResult ? (
                  <SmoothReveal distance={14} duration={250} style={styles.aiResultCard}>
                    <LinearGradient
                      pointerEvents="none"
                      colors={['#FFFFFF', '#F6F0FF']}
                      start={{ x: 0.5, y: 0 }}
                      end={{ x: 0.5, y: 1 }}
                      style={styles.fill}
                    />
                    <CachedInsetRelief borderRadius={19} shadow={LIQUID_SHADOWS.cardInsetSoft} zIndex={0} />
                    <View style={styles.aiResultTop}>
                      <Text style={styles.aiResultTag}>✦ CORECTARE PE BAREM · PROFU’ AI</Text>
                      <Text style={styles.aiResultPts}>
                        {currentAiResult.awardedPoints}/{currentAiResult.maxPoints}p
                      </Text>
                    </View>
                    <Text style={styles.aiResultSummary}>{currentAiResult.summary}</Text>
                    {currentAiResult.criteriaScores.map((crit, cIdx) => (
                      <View key={`${crit.step}-${cIdx}`} style={styles.aiCritRow}>
                        <View style={styles.aiCritPts}>
                          <Text style={styles.aiCritPtsText}>{crit.awardedPoints}/{crit.maxPoints}p</Text>
                        </View>
                        <View style={styles.aiCritCopy}>
                          <StudyInlineText
                            text={crit.step}
                            scale={0.9}
                            textStyle={styles.aiCritStep}
                            maxMathWidth={innerMathWidth - 96}
                          />
                          <Text style={styles.aiCritComment}>{crit.comment}</Text>
                        </View>
                      </View>
                    ))}
                    {currentAiResult.improvementTip?.trim() ? (
                      <View style={styles.aiTipPill}>
                        <Text style={styles.aiTipText}>💡 {currentAiResult.improvementTip.trim()}</Text>
                      </View>
                    ) : null}
                  </SmoothReveal>
                ) : null}

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Deschide baremul model și notează-te offline"
                  disabled={gradingBusy}
                  onPress={() => {
                    Keyboard.dismiss();
                    Haptics.selection();
                    setRubricSheetEverOpened(true);
                    setRubricSheetOpen(true);
                  }}
                  style={({ pressed }) => [styles.manualRubricBtn, pressed && styles.pressed]}
                >
                  <CachedSurface
                    borderRadius={16}
                    backgroundColor={colors.violetSoft}
                    borderWidth={1.1}
                    borderColor="#FFFFFF"
                    shadow={LIQUID_SHADOWS.chipSurface}
                    padTop={4}
                    padX={6}
                    padBottom={8}
                  />
                  <AppIcon name="explain" size={20} />
                  <Text style={styles.manualRubricText}>
                    Vezi baremul model & notează-te offline
                  </Text>
                  <MiniGlyph name="next" size={14} color={colors.violetDeep} />
                </Pressable>
              </View>
            </View>
          )}
          </StepTransitionStage>
        </ScrollView>

      {showShortKeyboardDock ? (
        <SmoothReveal distance={18} scaleFrom={1} duration={190} style={[styles.keyboardDock, { paddingHorizontal: gutter }]}>
          <View style={[styles.keyboardDockInner, { maxWidth: contentWidth }]}>
            <View style={styles.symbolChipsRow}>
              {QUICK_MATH_SYMBOLS.map((sym) => (
                <Pressable
                  key={`dock-${sym}`}
                  accessibilityRole="button"
                  accessibilityLabel={`Inserează simbolul ${sym}`}
                  onPress={() => {
                    Haptics.selection();
                    setTextAnswers((map) => ({
                      ...map,
                      [currentItem.id]: `${map[currentItem.id] ?? ''}${sym === '−' ? '-' : sym}`,
                    }));
                  }}
                  style={({ pressed }) => [styles.dockSymbolChip, pressed && styles.pressed]}
                >
                  <Text style={styles.symbolChipText}>{sym}</Text>
                </Pressable>
              ))}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Ascunde tastatura"
                onPress={() => {
                  Haptics.selection();
                  Keyboard.dismiss();
                }}
                style={({ pressed }) => [styles.dockHideBtn, pressed && styles.pressed]}
              >
                <Text style={styles.dockHideText}>Gata ↓</Text>
              </Pressable>
            </View>

            <View style={styles.keyboardActionRow}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Itemul anterior"
                disabled={currentIndex === 0 || gradingBusy}
                onPress={() => jumpToIndex(currentIndex - 1)}
                style={({ pressed }) => [
                  styles.dockPrevBtn,
                  currentIndex === 0 && styles.stepNavBtnDisabled,
                  pressed && currentIndex > 0 && styles.pressed,
                ]}
              >
                <MiniGlyph name="back" size={17} color={currentIndex > 0 ? colors.ink : colors.inkMuted} />
              </Pressable>

              {currentIndex + 1 < items.length ? (
                <PressableScale
                  accessibilityRole="button"
                  accessibilityLabel="Salvează și mergi la itemul următor"
                  disabled={gradingBusy}
                  pressedScale={0.97}
                  haptic="selection"
                  onPress={() => jumpToIndex(currentIndex + 1)}
                  style={styles.mainNavWrap}
                  backdrop={
                    <CachedOutsetShadow
                      borderRadius={radii.pill}
                      shadow={LIQUID_SHADOWS.limeOutset}
                      padTop={4}
                      padX={8}
                      padBottom={10}
                    />
                  }
                  contentStyle={styles.dockNextBtn}
                >
                  <LinearGradient
                    colors={['#FFE278', '#FFC02E', '#EA940A']}
                    start={{ x: 0.08, y: 0 }}
                    end={{ x: 0.92, y: 1 }}
                    style={styles.fill}
                  />
                  <CachedInsetRelief borderRadius={radii.pill} shadow={LIQUID_SHADOWS.limeInset} />
                  <Text style={styles.keyboardNextText}>
                    Itemul următor →
                  </Text>
                </PressableScale>
              ) : (
                <PressableScale
                  accessibilityRole="button"
                  accessibilityLabel="Predă lucrarea și vezi nota finală"
                  disabled={gradingBusy}
                  pressedScale={0.97}
                  haptic="medium"
                  onPress={() => openConfirmModal('submit')}
                  style={styles.mainNavWrap}
                  backdrop={
                    <CachedOutsetShadow
                      borderRadius={radii.pill}
                      shadow={LIQUID_SHADOWS.limeOutset}
                      padTop={4}
                      padX={8}
                      padBottom={10}
                    />
                  }
                  contentStyle={styles.dockNextBtn}
                >
                  <LinearGradient
                    colors={['#FFE278', '#FFC02E', '#EA940A']}
                    start={{ x: 0.08, y: 0 }}
                    end={{ x: 0.92, y: 1 }}
                    style={styles.fill}
                  />
                  <CachedInsetRelief borderRadius={radii.pill} shadow={LIQUID_SHADOWS.limeInset} />
                  <Text style={styles.keyboardNextText}>
                    Predă lucrarea ★
                  </Text>
                </PressableScale>
              )}
            </View>
          </View>
        </SmoothReveal>
      ) : !keyboardVisible ? (
        <View
          style={[
            styles.bottomBar,
            { paddingHorizontal: gutter, paddingBottom: Math.max(insets.bottom, 12) + 6 },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Itemul anterior"
            disabled={currentIndex === 0 || gradingBusy}
            onPress={() => jumpToIndex(currentIndex - 1)}
            style={({ pressed }) => [
              styles.stepNavBtn,
              currentIndex === 0 && styles.stepNavBtnDisabled,
              pressed && currentIndex > 0 && styles.pressed,
            ]}
          >
            <CachedSurface
              borderRadius={18}
              backgroundColor="#FFFFFF"
              shadow={LIQUID_SHADOWS.orbSurface}
              borderWidth={1.1}
              borderColor="rgba(255, 255, 255, 0.94)"
              padTop={3}
              padX={4}
              padBottom={7}
            />
            <MiniGlyph name="back" size={18} color={currentIndex > 0 ? colors.ink : colors.inkMuted} />
          </Pressable>

          {currentIndex + 1 < items.length ? (
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel="Itemul următor"
              disabled={gradingBusy}
              pressedScale={0.97}
              haptic="selection"
              onPress={() => jumpToIndex(currentIndex + 1)}
              style={styles.mainNavWrap}
              backdrop={
                <CachedOutsetShadow
                  borderRadius={radii.pill}
                  shadow={LIQUID_SHADOWS.limeOutset}
                  padTop={4}
                  padX={8}
                  padBottom={12}
                />
              }
              contentStyle={styles.mainNavBtn}
            >
              <LinearGradient
                colors={['#FFE278', '#FFC02E', '#EA940A']}
                start={{ x: 0.08, y: 0 }}
                end={{ x: 0.92, y: 1 }}
                style={styles.fill}
              />
              <CachedInsetRelief borderRadius={radii.pill} shadow={LIQUID_SHADOWS.limeInset} />
              <Text style={styles.mainNavText}>Itemul următor</Text>
              <View style={styles.mainNavArrow}>
                <MiniGlyph name="next" size={16} color={colors.paper} />
              </View>
            </PressableScale>
          ) : (
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel="Predă lucrarea și vezi nota finală"
              disabled={gradingBusy}
              pressedScale={0.97}
              haptic="medium"
              onPress={() => openConfirmModal('submit')}
              style={styles.mainNavWrap}
              backdrop={
                <CachedOutsetShadow
                  borderRadius={radii.pill}
                  shadow={LIQUID_SHADOWS.limeOutset}
                  padTop={4}
                  padX={8}
                  padBottom={12}
                />
              }
              contentStyle={styles.mainNavBtn}
            >
              <LinearGradient
                colors={['#FFE278', '#FFC02E', '#EA940A']}
                start={{ x: 0.08, y: 0 }}
                end={{ x: 0.92, y: 1 }}
                style={styles.fill}
              />
              <CachedInsetRelief borderRadius={radii.pill} shadow={LIQUID_SHADOWS.limeInset} />
              <Text style={styles.mainNavText}>Predă lucrarea ★</Text>
              <View style={styles.mainNavArrow}>
                <MiniGlyph name="check" size={16} color={colors.paper} />
              </View>
            </PressableScale>
          )}
        </View>
      ) : null}
      </View>
      </>
      )}

      {rubricSheetEverOpened ? (
        <ComicBottomSheet
          visible={rubricSheetOpen}
          onClose={() => setRubricSheetOpen(false)}
          maxHeight="90%"
          sheetStyle={styles.rubricSheetContainer}
        >
          <View style={styles.sheetHeader}>
            <View style={styles.sheetHeaderCopy}>
              <Text style={styles.cardKicker}>{currentItem.numberLabel} · BAREM MODEL</Text>
              <Text style={styles.sheetTitle}>{currentItem.title}</Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Închide baremul"
              hitSlop={8}
              onPress={() => setRubricSheetOpen(false)}
              style={({ pressed }) => [styles.sheetCloseBtn, pressed && styles.pressed]}
            >
              <MiniGlyph name="close" size={16} color={colors.ink} />
            </Pressable>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.sheetScrollBody}
          >
            <View style={styles.sheetAnswerCard}>
              <Text style={styles.sheetAnswerEyebrow}>RĂSPUNS MODEL · {currentItem.maxPoints} PUNCTE</Text>
              <StudyInlineText
                text={currentItem.answerDisplay}
                scale={readingScale * 1.02}
                textStyle={styles.sheetAnswerText}
                maxMathWidth={innerMathWidth - 20}
              />
            </View>

            <Text style={styles.cardKicker}>REZOLVARE MODEL PAS CU PAS</Text>
            <StudyBlocksView
              key={`sol-${currentItem.id}`}
              blocks={currentItem.solution}
              scale={readingScale}
              maxWidth={innerMathWidth - 10}
              accent={SUBJECT_ACCENT[currentItem.subject]}
            />

            {currentItem.rubric && currentItem.rubric.length > 0 ? (
              <View style={styles.checklistBox}>
                <Text style={styles.checklistTitle}>Bifează etapele rezolvate corect pe caiet:</Text>
                {currentItem.rubric.map((criterion) => {
                  const checked = currentCheckedSteps.includes(criterion.id);
                  return (
                    <Pressable
                      key={criterion.id}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked }}
                      onPress={() => toggleRubricCriterion(criterion.id)}
                      style={({ pressed }) => [
                        styles.checkRow,
                        checked && styles.checkRowActive,
                        pressed && styles.pressed,
                      ]}
                    >
                      <SmoothPop
                        trigger={checked}
                        animateOnMount={false}
                        fromScale={0.72}
                        fadeOnMount={false}
                        style={[styles.checkboxBox, checked && styles.checkboxBoxActive]}
                      >
                        {checked ? <MiniGlyph name="check" size={12} color={colors.ink} /> : null}
                      </SmoothPop>
                      <View style={styles.checkRowBody}>
                        <StudyInlineText
                          text={criterion.step}
                          scale={readingScale * 0.9}
                          maxMathWidth={innerMathWidth - 102}
                          textStyle={styles.checkRowText}
                        />
                      </View>
                      <Text style={styles.checkRowPts}>+{criterion.points}p</Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : null}
          </ScrollView>

          <PressableScale
            accessibilityRole="button"
            accessibilityLabel={`Salvează punctajul de ${currentRubricScore ?? 0} din ${currentItem.maxPoints} puncte`}
            pressedScale={0.97}
            haptic="selection"
            onPress={() => {
              setRubricScores((map) => (currentItem.id in map ? map : { ...map, [currentItem.id]: 0 }));
              setRubricSheetOpen(false);
            }}
            backdrop={
              <CachedOutsetShadow
                borderRadius={radii.pill}
                shadow={LIQUID_SHADOWS.limeOutset}
                padTop={4}
                padX={8}
                padBottom={12}
              />
            }
            contentStyle={styles.rubricSaveBtn}
          >
            <LinearGradient
              colors={['#FFE278', '#FFC02E', '#EA940A']}
              start={{ x: 0.08, y: 0 }}
              end={{ x: 0.92, y: 1 }}
              style={styles.fill}
            />
            <CachedInsetRelief borderRadius={radii.pill} shadow={LIQUID_SHADOWS.limeInset} />
            <Text style={styles.rubricSaveBtnText}>
              Salvează punctajul ({currentRubricScore ?? 0}/{currentItem.maxPoints}p)
            </Text>
            <MiniGlyph name="check" size={15} color={colors.ink} />
          </PressableScale>
        </ComicBottomSheet>
      ) : null}

      <ComicBottomSheet
        visible={confirmMode !== null}
        onClose={() => setConfirmMode(null)}
        onAfterClose={() => {
          const action = pendingConfirmActionRef.current;
          pendingConfirmActionRef.current = null;
          action?.();
        }}
        maxHeight="76%"
      >
        <ScrollView
          bounces={false}
          showsVerticalScrollIndicator={false}
          style={{ marginHorizontal: -20 }}
          contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 4, paddingBottom: 14 }}
        >
          <Text style={styles.confirmTitle}>
            {renderedConfirmMode === 'submit'
              ? timeExpired
                ? 'Timpul alocat a expirat!'
                : 'Predai lucrarea acum?'
              : 'Salvezi simularea pentru mai târziu?'}
          </Text>
          <Text style={styles.confirmText}>
            {renderedConfirmMode === 'submit'
              ? timeExpired
                ? `Ai completat ${answeredCount} din ${items.length} itemi. Poți preda lucrarea acum pentru ${scope === 'full' ? 'nota estimată' : 'punctajul estimat'} sau poți finaliza punctarea pe barem.`
                : `Ai completat ${answeredCount} din ${items.length} itemi. Calculăm punctajul și afișăm baremul complet.`
              : `Ai completat ${answeredCount} din ${items.length} itemi (${formatCountdown(displayRemainingSeconds)} timp rămas). Poți salva acum și relua oricând exact de unde ai rămas.`}
          </Text>

          {renderedConfirmMode === 'submit' && flaggedItems.length > 0 ? (
            <InlineNotice
              tone="warning"
              compact
              message={`Marcați de revizuit (${flaggedItems.length}): ${flaggedPreview}${flaggedItems.length > 4 ? ` +${flaggedItems.length - 4}` : ''}`}
              style={styles.confirmNotice}
            />
          ) : null}

          {renderedConfirmMode === 'submit' && unansweredItems.length > 0 ? (
            <InlineNotice
              tone="warning"
              compact
              message={`Necompletați (${unansweredItems.length}): ${unansweredPreview}${unansweredItems.length > 4 ? ` +${unansweredItems.length - 4}` : ''}`}
              style={styles.confirmNotice}
            />
          ) : null}

          <View style={styles.confirmActions}>
            {renderedConfirmMode === 'submit' && flaggedItems.length > 0 && !timeExpired ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Mergi la primul item marcat de revizuit: ${flaggedItems[0].item.numberLabel}`}
                onPress={() => {
                  const targetIdx = flaggedItems[0].idx;
                  setConfirmMode(null);
                  setExamPaused(false);
                  jumpToIndex(targetIdx);
                }}
                style={({ pressed }) => [styles.jumpFlaggedBtn, pressed && styles.pressed]}
              >
                <Text style={styles.jumpFlaggedText}>
                  ★ Mergi la {flaggedItems[0].item.numberLabel} (de revizuit)
                </Text>
              </Pressable>
            ) : null}

            {renderedConfirmMode === 'submit' && unansweredItems.length > 0 && !timeExpired ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Mergi la primul item necompletat: ${unansweredItems[0].item.numberLabel}`}
                onPress={() => {
                  const targetIdx = unansweredItems[0].idx;
                  setConfirmMode(null);
                  setExamPaused(false);
                  jumpToIndex(targetIdx);
                }}
                style={({ pressed }) => [styles.jumpUnansweredBtn, pressed && styles.pressed]}
              >
                <Text style={styles.jumpUnansweredText}>
                  Mergi la {unansweredItems[0].item.numberLabel} (necompletat)
                </Text>
              </Pressable>
            ) : null}

            <PressableScale
              accessibilityRole="button"
              accessibilityLabel={renderedConfirmMode === 'submit' ? 'Confirmă predarea lucrării' : 'Salvează simularea și continuă mai târziu'}
              pressedScale={0.97}
              haptic="medium"
              onPress={() => {
                if (renderedConfirmMode === 'submit') {
                  finishExam();
                } else {
                  saveAndExitSimulation();
                }
              }}
              backdrop={
                <CachedOutsetShadow
                  borderRadius={radii.pill}
                  shadow={LIQUID_SHADOWS.limeOutset}
                  padTop={4}
                  padX={8}
                  padBottom={12}
                />
              }
              contentStyle={styles.confirmPrimaryBtn}
            >
              <LinearGradient
                colors={['#FFE278', '#FFC02E', '#EA940A']}
                start={{ x: 0.08, y: 0 }}
                end={{ x: 0.92, y: 1 }}
                style={styles.fill}
              />
              <CachedInsetRelief borderRadius={radii.pill} shadow={LIQUID_SHADOWS.limeInset} />
              <Text style={styles.confirmPrimaryText}>
                {renderedConfirmMode === 'submit'
                  ? scope === 'full'
                    ? 'Da, predă și calculează nota'
                    : 'Da, predă și calculează punctajul'
                  : 'Salvează și continuă mai târziu'}
              </Text>
            </PressableScale>
            {renderedConfirmMode === 'exit' ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Renunță la simulare și șterge progresul"
                onPress={discardAndExitSimulation}
                style={({ pressed }) => [styles.confirmDiscardBtn, pressed && styles.pressed]}
              >
                <Text style={styles.confirmDiscardText}>Renunță și șterge progresul</Text>
              </Pressable>
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={renderedConfirmMode === 'submit' && timeExpired ? 'Verifică baremul înainte de predare' : 'Rămâi în simulare'}
              onPress={() => setConfirmMode(null)}
              style={({ pressed }) => [styles.confirmSecondaryBtn, pressed && styles.pressed]}
            >
              <Text style={styles.confirmSecondaryText}>
                {renderedConfirmMode === 'submit' && timeExpired ? 'Verifică baremul înainte de predare' : 'Rămâi la simulare'}
              </Text>
            </Pressable>
          </View>
        </ScrollView>
      </ComicBottomSheet>

      <AiBlockingOverlay
        visible={gradingBusy}
        eyebrow={`BAREM MODEL · ${gradingTargetLabel || currentItem.numberLabel}`}
        title="Profu’ AI corectează rezolvarea"
        stages={GRADING_AI_STAGES}
        subtitle="Cronometrul simulării este pus pe pauză până terminăm corectarea."
        onCancel={gradingBusy ? handleCancelGrading : undefined}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.canvas },
  fill: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  flexBody: { flex: 1, minHeight: 0 },
  cardWrap: { position: 'relative' },
  fullWidth: { width: '100%' },

  canopy: {
    width: '100%',
    borderBottomLeftRadius: 26,
    borderBottomRightRadius: 26,
    overflow: 'hidden',
    paddingBottom: 24,
    position: 'relative',
    zIndex: 4,
  },
  topBar: {
    minHeight: 54,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 6,
  },
  closeBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    position: 'relative',
  },
  sheetCloseBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1.1,
    borderColor: 'rgba(124, 60, 255, 0.18)',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  timerPill: {
    flex: 1,
    minWidth: 80,
    minHeight: 36,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.22)',
    backgroundColor: 'rgba(18, 12, 46, 0.34)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 9,
  },
  timerPillLow: {
    borderColor: 'rgba(224, 124, 144, 0.72)',
    backgroundColor: '#FFE8EC',
  },
  timerPillPaused: {
    borderColor: 'rgba(220, 168, 22, 0.72)',
    backgroundColor: '#FFF7CE',
  },
  timerText: {
    fontFamily: fonts.display,
    color: colors.paper,
    fontSize: 13,
    includeFontPadding: false,
  },
  timerTextLow: {
    color: '#A51D36',
  },
  timerTextPaused: {
    color: '#6E4600',
  },
  progressPill: {
    minHeight: 34,
    paddingHorizontal: 9,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.2)',
    backgroundColor: 'rgba(18, 12, 46, 0.28)',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  progressPillText: {
    fontFamily: fonts.bodyBold,
    color: colors.paper,
    fontSize: 11.5,
    includeFontPadding: false,
  },
  scalePill: {
    minWidth: 36,
    minHeight: 34,
    paddingHorizontal: 8,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    position: 'relative',
  },
  scalePillText: {
    fontFamily: fonts.display,
    color: colors.violetDeep,
    fontSize: 12,
    includeFontPadding: false,
  },
  submitPill: {
    minHeight: 36,
    paddingHorizontal: 13,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    position: 'relative',
  },
  submitPillText: {
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 13,
    includeFontPadding: false,
  },

  navStripWrap: {
    marginTop: -21,
    paddingBottom: 4,
    zIndex: 8,
  },
  navStrip: {
    gap: 7,
    paddingTop: 6,
    paddingBottom: 12,
    alignItems: 'center',
  },
  navChip: {
    minHeight: 36,
    paddingHorizontal: 12,
    borderRadius: radii.pill,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    position: 'relative',
  },
  navChipText: {
    fontFamily: fonts.bodyBold,
    color: colors.inkSoft,
    fontSize: 11.5,
  },
  navChipTextActive: {
    color: colors.paper,
  },
  flagChipStar: {
    fontFamily: fonts.display,
    fontSize: 11,
    color: colors.goldDeep,
    includeFontPadding: false,
  },
  flagChipStarActive: {
    color: colors.gold,
  },
  answeredDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.limeDeep,
  },
  answeredDotActive: {
    backgroundColor: colors.lime,
  },

  pauseStageWrap: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 20,
  },
  pauseCard: {
    width: '100%',
    borderRadius: 28,
    borderWidth: 1.1,
    borderColor: 'rgba(255, 255, 255, 0.92)',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 22,
    paddingVertical: 26,
    alignItems: 'center',
    gap: 11,
    overflow: 'hidden',
    position: 'relative',
  },
  pauseMascotWrap: {
    width: 98,
    height: 98,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  pauseBadge: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: radii.pill,
    backgroundColor: '#FFF6CC',
    borderWidth: 1.1,
    borderColor: 'rgba(232, 197, 79, 0.65)',
  },
  pauseBadgeText: {
    fontFamily: fonts.bodyBold,
    fontSize: 10.5,
    letterSpacing: 0.7,
    color: '#734A00',
    includeFontPadding: false,
  },
  pauseTitle: {
    fontFamily: fonts.display,
    fontSize: 22,
    lineHeight: 26,
    color: colors.ink,
    textAlign: 'center',
  },
  pauseText: {
    fontFamily: fonts.body,
    fontSize: 14,
    lineHeight: 20,
    color: colors.inkSoft,
    textAlign: 'center',
  },
  pauseResumeWrap: {
    width: '100%',
    marginTop: 6,
  },
  pauseResumeBtn: {
    minHeight: 54,
    borderRadius: radii.pill,
    borderWidth: 1.1,
    borderColor: 'rgba(255, 255, 255, 0.72)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
    paddingVertical: 10,
    gap: 10,
    overflow: 'hidden',
    position: 'relative',
  },
  pauseResumeText: {
    fontFamily: fonts.display,
    fontSize: 16.5,
    color: colors.ink,
  },
  pauseSaveExitBtn: {
    width: '100%',
    minHeight: 48,
    borderRadius: radii.pill,
    borderWidth: 1.1,
    borderColor: 'rgba(124, 60, 255, 0.18)',
    backgroundColor: colors.violetSoft,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  pauseSaveExitText: {
    fontFamily: fonts.bodyBold,
    fontSize: 13.5,
    color: colors.violetDeep,
    textAlign: 'center',
  },

  scrollBody: {
    flexGrow: 1,
    paddingTop: 10,
    alignItems: 'center',
  },
  stageWrap: {
    width: '100%',
    gap: 12,
  },
  promptCard: {
    borderRadius: 26,
    borderWidth: 1.1,
    borderColor: 'rgba(255, 255, 255, 0.92)',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 17,
    paddingVertical: 15,
    gap: 10,
    overflow: 'hidden',
    position: 'relative',
  },
  itemMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  itemMetaRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
  },
  flagPill: {
    borderRadius: radii.pill,
    paddingHorizontal: 10,
    paddingVertical: 3,
    position: 'relative',
  },
  flagPillText: {
    fontFamily: fonts.bodyBold,
    fontSize: 11,
    color: colors.inkSoft,
    zIndex: 2,
  },
  flagPillTextActive: {
    color: '#734A00',
  },
  subjectBadge: {
    borderRadius: radii.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  subjectBadgeText: {
    fontFamily: fonts.display,
    fontSize: 12,
  },
  pointsBadge: {
    borderRadius: radii.pill,
    backgroundColor: colors.limeSoft,
    borderWidth: 1.1,
    borderColor: 'rgba(130, 184, 16, 0.34)',
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  pointsBadgeText: {
    fontFamily: fonts.bodyBold,
    fontSize: 11,
    color: colors.limeDeep,
  },
  itemTitle: {
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 19.5,
    lineHeight: 24,
  },

  choicesStack: { gap: 10 },
  choiceCard: {
    minHeight: 56,
    borderRadius: 20,
    paddingHorizontal: 13,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    position: 'relative',
  },
  choiceBadge: {
    width: 32,
    height: 32,
    borderRadius: 11,
    backgroundColor: 'rgba(124, 60, 255, 0.08)',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  choiceBadgeSelected: { backgroundColor: colors.violet },
  choiceBadgeText: {
    fontFamily: fonts.display,
    color: colors.violetDeep,
    fontSize: 14.5,
  },
  choiceBadgeTextSelected: { color: colors.paper },
  choiceBody: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
  },
  choiceLabel: {
    fontFamily: fonts.bodyBold,
    color: colors.ink,
    fontSize: 15.5,
    lineHeight: 22,
  },

  shortAnswerBox: { gap: 9 },
  inputWrap: {
    minHeight: 56,
    borderRadius: 20,
    borderWidth: 1.4,
    borderColor: 'rgba(124, 60, 255, 0.22)',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    overflow: 'hidden',
    position: 'relative',
    zIndex: 1,
  },
  inputWrapFilled: {
    borderColor: colors.violet,
  },
  shortInput: {
    flex: 1,
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 19,
    paddingVertical: 9,
    zIndex: 2,
  },
  clearInputBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.violetSoft,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
  symbolChipsRow: { flexDirection: 'row', gap: 7 },
  symbolChip: {
    flex: 1,
    minHeight: 40,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  symbolChipText: {
    fontFamily: fonts.display,
    color: colors.violetDeep,
    fontSize: 17.5,
    zIndex: 2,
  },
  keyboardActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  keyboardDock: {
    borderTopWidth: 1.2,
    borderTopColor: 'rgba(124, 60, 255, 0.14)',
    backgroundColor: '#FFFFFF',
    paddingTop: 9,
    paddingBottom: 10,
    alignItems: 'center',
  },
  keyboardDockInner: {
    width: '100%',
    gap: 8,
  },
  dockSymbolChip: {
    flex: 1,
    minHeight: 38,
    borderRadius: 12,
    borderWidth: 1.1,
    borderColor: 'rgba(124, 60, 255, 0.16)',
    backgroundColor: '#FAF7FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dockHideBtn: {
    minHeight: 38,
    paddingHorizontal: 11,
    borderRadius: 12,
    borderWidth: 1.1,
    borderColor: 'rgba(124, 60, 255, 0.18)',
    backgroundColor: colors.violetSoft,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  dockHideText: {
    fontFamily: fonts.bodyBold,
    color: colors.violetDeep,
    fontSize: 12.5,
  },
  dockPrevBtn: {
    width: 46,
    height: 46,
    borderRadius: 15,
    borderWidth: 1.1,
    borderColor: 'rgba(124, 60, 255, 0.16)',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  dockNextBtn: {
    minHeight: 46,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: radii.pill,
    borderWidth: 1.1,
    borderColor: 'rgba(255, 255, 255, 0.72)',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    position: 'relative',
  },
  keyboardNextText: {
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 15.5,
    textAlign: 'center',
  },
  savedInlinePill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radii.pill,
    backgroundColor: '#F4FFD2',
  },
  savedInlineText: {
    fontFamily: fonts.bodyBold,
    color: colors.limeDeep,
    fontSize: 11.5,
  },

  rubricWorkspace: {
    borderRadius: 26,
    borderWidth: 1.1,
    borderColor: 'rgba(255, 255, 255, 0.92)',
    backgroundColor: '#FFFFFF',
    padding: 16,
    paddingBottom: 20,
    gap: 11,
    overflow: 'hidden',
    position: 'relative',
  },
  rubricHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  rubricHeaderCopy: { flex: 1, minWidth: 0 },
  cardKicker: {
    fontFamily: fonts.bodyBold,
    color: colors.violetDeep,
    fontSize: 10.5,
    letterSpacing: 0.75,
  },
  rubricTitle: {
    marginTop: 2,
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 17.5,
  },
  rubricPtsPill: {
    minHeight: 32,
    paddingHorizontal: 11,
    borderRadius: radii.pill,
    backgroundColor: colors.violetSoft,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  rubricPtsPillScored: { backgroundColor: colors.lime },
  rubricPtsText: {
    fontFamily: fonts.display,
    color: colors.violetDeep,
    fontSize: 13.5,
  },
  rubricPtsTextScored: { color: colors.ink },
  rubricNote: {
    fontFamily: fonts.body,
    color: colors.inkSoft,
    fontSize: 13,
    lineHeight: 18.5,
  },
  photoActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  cameraBtnWrap: { flex: 1, minWidth: 0 },
  cameraBtn: {
    minHeight: 52,
    borderRadius: radii.pill,
    borderWidth: 1.1,
    borderColor: 'rgba(255, 255, 255, 0.72)',
    paddingHorizontal: 14,
    paddingVertical: 9,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    overflow: 'hidden',
    position: 'relative',
  },
  cameraBtnText: {
    flexShrink: 1,
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 15,
    lineHeight: 19,
    textAlign: 'center',
  },
  galleryMiniBtn: {
    width: 52,
    height: 52,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    position: 'relative',
  },

  aiResultCard: {
    borderRadius: 20,
    borderWidth: 1.25,
    borderColor: '#FFFFFF',
    backgroundColor: '#F8F4FF',
    padding: 12,
    gap: 8,
    overflow: 'hidden',
    position: 'relative',
  },
  aiResultTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    zIndex: 2,
  },
  aiResultTag: {
    flexShrink: 1,
    fontFamily: fonts.bodyBold,
    color: colors.violetDeep,
    fontSize: 10.5,
    letterSpacing: 0.6,
  },
  aiResultPts: {
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 16,
    flexShrink: 0,
  },
  aiResultSummary: {
    fontFamily: fonts.bodyMedium,
    color: colors.ink,
    fontSize: 13,
    lineHeight: 18,
    zIndex: 2,
  },
  aiCritRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: 'rgba(124, 60, 255, 0.08)',
    zIndex: 2,
  },
  aiCritPts: {
    minWidth: 42,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: radii.pill,
    backgroundColor: colors.limeSoft,
    alignItems: 'center',
    flexShrink: 0,
  },
  aiCritPtsText: {
    fontFamily: fonts.bodyBold,
    color: colors.limeDeep,
    fontSize: 11,
  },
  aiCritCopy: { flex: 1, minWidth: 0, gap: 2 },
  aiCritStep: {
    fontFamily: fonts.bodyBold,
    color: colors.ink,
    fontSize: 12.5,
  },
  aiCritComment: {
    fontFamily: fonts.body,
    color: colors.inkSoft,
    fontSize: 12,
    lineHeight: 16.5,
  },
  aiTipPill: {
    borderRadius: 12,
    backgroundColor: colors.paper,
    padding: 9,
    zIndex: 2,
  },
  aiTipText: {
    fontFamily: fonts.bodyMedium,
    color: colors.violetDeep,
    fontSize: 12,
    lineHeight: 16.5,
  },

  manualRubricBtn: {
    minHeight: 48,
    borderRadius: 16,
    paddingHorizontal: 13,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    position: 'relative',
  },
  manualRubricText: {
    flex: 1,
    flexShrink: 1,
    fontFamily: fonts.bodyBold,
    color: colors.violetDeep,
    fontSize: 12.5,
    lineHeight: 17,
    zIndex: 2,
  },

  bottomBar: {
    paddingTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  stepNavBtn: {
    width: 48,
    height: 48,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    position: 'relative',
  },
  stepNavBtnDisabled: { opacity: 0.4 },
  mainNavWrap: { flex: 1, minWidth: 0 },
  mainNavBtn: {
    minHeight: 54,
    borderRadius: radii.pill,
    borderWidth: 1.1,
    borderColor: 'rgba(255, 255, 255, 0.72)',
    paddingLeft: 18,
    paddingRight: 10,
    paddingVertical: 9,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    overflow: 'hidden',
    position: 'relative',
  },
  mainNavText: {
    flex: 1,
    flexShrink: 1,
    textAlign: 'center',
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 16.5,
    lineHeight: 20,
  },
  mainNavArrow: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },

  rubricSheetContainer: {
    height: '88%',
    paddingHorizontal: 20,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 8,
  },
  sheetHeaderCopy: { flex: 1, minWidth: 0 },
  sheetTitle: {
    marginTop: 1,
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 17.5,
    lineHeight: 21.5,
  },
  sheetScrollBody: {
    paddingTop: 4,
    paddingBottom: 18,
    gap: 14,
  },
  sheetAnswerCard: {
    borderRadius: 18,
    borderWidth: 1.2,
    borderColor: 'rgba(130, 184, 16, 0.36)',
    backgroundColor: '#F5FFD6',
    padding: 13,
    gap: 4,
  },
  sheetAnswerEyebrow: {
    fontFamily: fonts.bodyBold,
    fontSize: 10.5,
    letterSpacing: 0.8,
    color: colors.limeDeep,
  },
  sheetAnswerText: {
    fontFamily: fonts.bodyBold,
    fontSize: 15,
    lineHeight: 22,
    color: colors.ink,
  },
  checklistBox: {
    marginTop: 4,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: 'rgba(124, 60, 255, 0.1)',
    gap: 7,
  },
  checklistTitle: {
    fontFamily: fonts.bodyBold,
    color: colors.ink,
    fontSize: 12.5,
  },
  checkRow: {
    minHeight: 44,
    borderRadius: 14,
    borderWidth: 1.1,
    borderColor: 'rgba(124, 60, 255, 0.16)',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 10,
    paddingVertical: 9,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  checkRowActive: {
    borderColor: 'rgba(130, 184, 16, 0.48)',
    backgroundColor: '#F4FFD2',
  },
  checkboxBox: {
    width: 22,
    height: 22,
    borderRadius: 7,
    borderWidth: 1.5,
    borderColor: colors.violet,
    backgroundColor: colors.paper,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  checkboxBoxActive: {
    borderColor: colors.limeDeep,
    backgroundColor: colors.lime,
  },
  checkRowBody: {
    flex: 1,
    minWidth: 0,
  },
  checkRowText: {
    fontFamily: fonts.bodyMedium,
    color: colors.ink,
    fontSize: 12.5,
    lineHeight: 17.5,
  },
  checkRowPts: {
    fontFamily: fonts.display,
    color: colors.violetDeep,
    fontSize: 13,
    flexShrink: 0,
  },
  rubricSaveBtn: {
    marginTop: 10,
    minHeight: 48,
    borderRadius: radii.pill,
    borderWidth: 1.1,
    borderColor: 'rgba(255, 255, 255, 0.72)',
    paddingHorizontal: 16,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    overflow: 'hidden',
    position: 'relative',
  },
  rubricSaveBtnText: {
    flexShrink: 1,
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 15,
    textAlign: 'center',
  },

  confirmTitle: {
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 22,
    textAlign: 'center',
  },
  confirmText: {
    marginTop: 6,
    fontFamily: fonts.body,
    color: colors.inkSoft,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
  confirmNotice: {
    marginTop: 10,
  },
  confirmActions: {
    marginTop: 14,
    gap: 9,
  },
  jumpFlaggedBtn: {
    minHeight: 46,
    borderRadius: radii.pill,
    borderWidth: 1.1,
    borderColor: 'rgba(220, 168, 22, 0.48)',
    backgroundColor: '#FFF7CE',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  jumpFlaggedText: {
    fontFamily: fonts.bodyBold,
    color: '#734A00',
    fontSize: 13,
    textAlign: 'center',
  },
  jumpUnansweredBtn: {
    minHeight: 46,
    borderRadius: radii.pill,
    borderWidth: 1.1,
    borderColor: 'rgba(124, 60, 255, 0.18)',
    backgroundColor: colors.violetSoft,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  jumpUnansweredText: {
    fontFamily: fonts.bodyBold,
    color: colors.violetDeep,
    fontSize: 13,
    textAlign: 'center',
  },
  confirmPrimaryBtn: {
    minHeight: 52,
    borderRadius: radii.pill,
    borderWidth: 1.1,
    borderColor: 'rgba(255, 255, 255, 0.72)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    overflow: 'hidden',
    position: 'relative',
  },
  confirmPrimaryText: {
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 16,
    textAlign: 'center',
  },
  confirmDiscardBtn: {
    minHeight: 44,
    borderRadius: radii.pill,
    borderWidth: 1.1,
    borderColor: 'rgba(214, 34, 92, 0.25)',
    backgroundColor: '#FFF1F4',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  confirmDiscardText: {
    fontFamily: fonts.bodyBold,
    color: '#A51D36',
    fontSize: 13,
    textAlign: 'center',
  },
  confirmSecondaryBtn: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
  },
  confirmSecondaryText: {
    fontFamily: fonts.bodyBold,
    color: colors.violetDeep,
    fontSize: 13.5,
  },
  pressed: { opacity: 0.78 },
});
