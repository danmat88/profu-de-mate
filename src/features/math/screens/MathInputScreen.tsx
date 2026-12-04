import { useFocusEffect } from '@react-navigation/native';
import type { StackScreenProps } from '@react-navigation/stack';
import { LinearGradient } from 'expo-linear-gradient';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, AppState, BackHandler, Pressable, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { useSafeAreaFrame, useSafeAreaInsets } from 'react-native-safe-area-context';
import { beginAppTransition } from '../../../shared/context/TransitionMotionContext';
import { useActionToast } from '../../../shared/hooks/useActionToast';
import { useReducedMotion } from '../../../shared/hooks/useReducedMotion';
import { useResponsiveLayout } from '../../../shared/hooks/useResponsiveLayout';
import { isLikelyOffline, isOfflineError, probeConnectivity } from '../../../shared/services/connectivity';
import * as Haptics from '../../../shared/services/haptics';
import { assertSessionActive, captureSession, type ActiveSession } from '../../../shared/services/sessionGuard';
import { colors, fonts, radii, typography } from '../../../shared/theme';
import type { FlowMode, RootStackParamList } from '../../../shared/types';
import { ActionToast } from '../../../shared/ui/ActionToast';
import { AppIcon } from '../../../shared/ui/AppIcon';
import {
  CachedInsetRelief,
  CachedOutsetShadow,
  CachedSurface,
  LIQUID_SHADOWS,
} from '../../../shared/ui/CachedRelief';
import { ComicBackdrop } from '../../../shared/ui/ComicBackdrop';
import { IconButton } from '../../../shared/ui/IconButton';
import { InlineNotice } from '../../../shared/ui/InlineNotice';
import { MiniGlyph } from '../../../shared/ui/MiniGlyph';
import { PlayfulLoader } from '../../../shared/ui/PlayfulLoader';
import { PressableScale } from '../../../shared/ui/PressableScale';
import { RoyalHeroCanopyBackdrop } from '../../../shared/ui/RoyalHeroCanopyBackdrop';
import { SmoothPop, SmoothPresence } from '../../../shared/ui/SmoothReveal';
import { Text } from '../../../shared/ui/Typography';
import { useCommercial } from '../../access/context/CommercialContext';
import { isCommercialAccessExpired } from '../../access/services/commercialRefreshPolicy';
import { commercialGateFromError, isTemporaryCommercialLimit, preflightAnalysisAccess } from '../../access/services/commercial';
import { createAnalysisRequestId } from '../../analysis/services/mathAnalysis';
import { getPreparedPendingAnalysis, savePendingWrittenMath } from '../../analysis/services/pendingAnalysis';
import { MathEditor, type MathEditorExample } from '../components/MathEditor';
import { getCachedMathDraft, readMathDraft, writeMathDraft, type MathDraft } from '../services/mathDraft';
import { evaluateInstantMath } from '../utils/instantMathEvaluator';
import {
  createEmptyMathDocument,
  formatMathPreview,
  serializeMathDocument,
  validateMathDocument,
  type MathDocument,
  type MathSymbol,
} from '../utils/mathEditor';

type Props = StackScreenProps<RootStackParamList, 'MathInput'>;
type Field = keyof MathDraft;
type SaveState = 'saved' | 'saving' | 'error';

const SAVE_DELAY_MS = 420;
const FIELD_TRACK_PADDING = 4;
const FIELD_TRACK_BORDER = 1.2;
const FIELD_TRACK_GAP = 6;

const sym = (value: MathSymbol) => ({ type: 'symbol' as const, value });

const SOLVE_EXAMPLES: readonly MathEditorExample[] = [
  {
    label: '2x + 5 = 13',
    document: { version: 1, nodes: [sym('2'), sym('x'), sym('+'), sym('5'), sym('='), sym('1'), sym('3')] },
  },
  {
    label: 'x² − 9 = 0',
    document: {
      version: 1,
      nodes: [
        { type: 'power', base: [sym('x')], exponent: [sym('2')] },
        sym('-'),
        sym('9'),
        sym('='),
        sym('0'),
      ],
    },
  },
  {
    label: '3/4 + 1/2',
    document: {
      version: 1,
      nodes: [
        { type: 'fraction', numerator: [sym('3')], denominator: [sym('4')] },
        sym('+'),
        { type: 'fraction', numerator: [sym('1')], denominator: [sym('2')] },
      ],
    },
  },
];

const CHECK_PROBLEM_EXAMPLES: readonly MathEditorExample[] = [
  {
    label: '2x + 4 = 10',
    document: { version: 1, nodes: [sym('2'), sym('x'), sym('+'), sym('4'), sym('='), sym('1'), sym('0')] },
  },
  {
    label: '3x − 6 = 9',
    document: { version: 1, nodes: [sym('3'), sym('x'), sym('-'), sym('6'), sym('='), sym('9')] },
  },
];

const CHECK_SOLUTION_EXAMPLES: readonly MathEditorExample[] = [
  {
    label: 'x = 3',
    document: { version: 1, nodes: [sym('x'), sym('='), sym('3')] },
  },
  {
    label: 'x = 5',
    document: { version: 1, nodes: [sym('x'), sym('='), sym('5')] },
  },
];

function loadInitialDraft(mode: FlowMode, session: ActiveSession | null): MathDraft {
  if (session) {
    const cached = getCachedMathDraft(mode, session);
    if (cached !== undefined) {
      return cached ?? { problem: createEmptyMathDocument(), solution: createEmptyMathDocument() };
    }
    const stored = readMathDraft(mode, session);
    if (stored) return stored;
  }
  return { problem: createEmptyMathDocument(), solution: createEmptyMathDocument() };
}

export function MathInputScreen({ navigation, route }: Props) {
  const { access: commercialAccess, applyServerAccess } = useCommercial();
  const frame = useSafeAreaFrame();
  const { gutter, isVeryShort, isShort, isNarrow } = useResponsiveLayout(frame);
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const compact = isVeryShort || isShort;
  const session = useRef<ActiveSession | null>(null);
  const userEdited = useRef(false);
  const [activeMode, setActiveMode] = useState<FlowMode>(route.params.mode);
  const [draft, setDraft] = useState<MathDraft>(() => {
    try { session.current = captureSession(); } catch { /* The editor stays usable while authentication recovers. */ }
    return loadInitialDraft(route.params.mode, session.current);
  });
  const draftRef = useRef(draft);
  const modeRef = useRef(activeMode);
  const lastRouteModeRef = useRef(route.params.mode);
  const [field, setField] = useState<Field>('problem');
  const [fieldTrackWidth, setFieldTrackWidth] = useState(0);
  const { toast, showToast, hideToast } = useActionToast();
  const showSubmitToast = useCallback((message: string, tone: 'error' | 'warning' | 'offline' = 'error', subtitle?: string) => {
    showToast({ message, subtitle, tone, durationMs: 3_400 });
  }, [showToast]);
  const fieldInnerWidth = fieldTrackWidth - FIELD_TRACK_BORDER * 2 - FIELD_TRACK_PADDING * 2;
  const fieldPillWidth = fieldInnerWidth > FIELD_TRACK_GAP ? (fieldInnerWidth - FIELD_TRACK_GAP) / 2 : 0;
  const fieldSlideX = useRef(new Animated.Value(0)).current;
  const measuredFieldWidthRef = useRef(0);
  const lastFieldRef = useRef<Field>('problem');
  const [busy, setBusy] = useState(false);
  const [errorSignal, setErrorSignal] = useState(0);
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dirtyRef = useRef(false);
  const inFlight = useRef(false);
  const focused = useRef(true);
  const mounted = useRef(true);

  const persistDraft = useCallback((publish = true) => {
    if (saveTimer.current) {
      clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    try {
      if (!session.current) session.current = captureSession();
      let saved = writeMathDraft(modeRef.current, draftRef.current, session.current);
      if (!saved) {
        session.current = captureSession();
        saved = writeMathDraft(modeRef.current, draftRef.current, session.current);
      }
      if (saved) dirtyRef.current = false;
      if (publish && mounted.current) setSaveState(saved ? 'saved' : 'error');
      return saved;
    } catch {
      if (publish && mounted.current) setSaveState('error');
      return false;
    }
  }, []);

  useFocusEffect(useCallback(() => {
    focused.current = true;
    inFlight.current = false;
    setBusy(false);
    let activeSession = session.current;
    try { activeSession = captureSession(); } catch { /* Keep previous session fallback. */ }
    const sessionChanged = activeSession?.sessionKey !== session.current?.sessionKey;
    const modeChanged = route.params.mode !== lastRouteModeRef.current && !userEdited.current && route.params.mode !== modeRef.current;
    lastRouteModeRef.current = route.params.mode;
    if (sessionChanged || modeChanged) {
      session.current = activeSession;
      const targetMode = route.params.mode;
      const nextDraft = loadInitialDraft(targetMode, activeSession);
      modeRef.current = targetMode;
      draftRef.current = nextDraft;
      userEdited.current = false;
      setActiveMode(targetMode);
      setDraft(nextDraft);
      setField('problem');
      setErrorSignal(0);
      setSaveState('saved');
    }
    return () => {
      focused.current = false;
      if (dirtyRef.current) persistDraft(false);
    };
  }, [persistDraft, route.params.mode]));

  useEffect(() => {
    draftRef.current = draft;
    if (!dirtyRef.current) return undefined;
    setSaveState((prev) => (prev === 'saving' ? prev : 'saving'));
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => persistDraft(), SAVE_DELAY_MS);
    return () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
    };
  }, [draft, persistDraft]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active' && dirtyRef.current) persistDraft();
    });
    return () => {
      mounted.current = false;
      subscription.remove();
      if (dirtyRef.current) persistDraft(false);
    };
  }, [persistDraft]);

  useEffect(() => {
    if (!busy) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => true);
    const removeUnsub = navigation.addListener('beforeRemove', (event) => {
      if (event.data.action.type !== 'RESET' && event.data.action.type !== 'NAVIGATE') {
        event.preventDefault();
      }
    });
    return () => {
      sub.remove();
      removeUnsub();
    };
  }, [busy, navigation]);

  const toggleMode = useCallback(() => {
    if (busy) return;
    Haptics.selection();
    if (userEdited.current) persistDraft(false);
    const nextMode: FlowMode = modeRef.current === 'solve' ? 'check' : 'solve';
    const currentProblem = draftRef.current.problem;
    let nextDraft = loadInitialDraft(nextMode, session.current);
    // Carry over the typed problem if the destination mode doesn't have one yet.
    const carriedOver = nextDraft.problem.nodes.length === 0 && currentProblem.nodes.length > 0;
    if (carriedOver) {
      nextDraft = { ...nextDraft, problem: currentProblem };
    }
    modeRef.current = nextMode;
    draftRef.current = nextDraft;
    userEdited.current = carriedOver;
    dirtyRef.current = carriedOver;
    const jumpToSolution = carriedOver
      && nextMode === 'check'
      && validateMathDocument(nextDraft.problem) === null
      && nextDraft.solution.nodes.length === 0;
    setActiveMode(nextMode);
    setDraft(nextDraft);
    setField(jumpToSolution ? 'solution' : 'problem');
    setErrorSignal(0);
    setSaveState('saved');
  }, [busy, persistDraft]);

  const updateDocument = useCallback((document: MathDocument) => {
    userEdited.current = true;
    dirtyRef.current = true;
    const next = { ...draftRef.current, [field]: document };
    draftRef.current = next;
    setDraft(next);
    setErrorSignal(0);
  }, [field]);

  const selectField = useCallback((next: Field) => {
    if (next === field || busy) return;
    Haptics.selection();
    setField(next);
    setErrorSignal(0);
  }, [busy, field]);

  const isCheck = activeMode === 'check';
  const problemValidationError = useMemo(() => validateMathDocument(draft.problem), [draft.problem]);
  const solutionValidationError = useMemo(
    () => (isCheck ? validateMathDocument(draft.solution) : null),
    [draft.solution, isCheck],
  );
  const problemValid = problemValidationError === null;
  const solutionValid = solutionValidationError === null;
  const problemPreview = useMemo(
    () => (isCheck && field === 'solution' ? formatMathPreview(draft.problem) : ''),
    [draft.problem, field, isCheck],
  );
  const instantResult = useMemo(
    () => (!isCheck ? evaluateInstantMath(draft.problem) : null),
    [draft.problem, isCheck],
  );
  const shouldAdvanceToSolution = isCheck && field === 'problem' && problemValid && draft.solution.nodes.length === 0;

  const submit = async () => {
    if (inFlight.current) return;
    if (shouldAdvanceToSolution) {
      selectField('solution');
      return;
    }

    const problemError = draftRef.current.problem === draft.problem
      ? problemValidationError
      : validateMathDocument(draftRef.current.problem);
    const solutionError = isCheck
      ? (draftRef.current.solution === draft.solution
        ? solutionValidationError
        : validateMathDocument(draftRef.current.solution))
      : null;
    if (problemError || solutionError) {
      const targetField: Field = problemError ? 'problem' : 'solution';
      if (targetField !== field) setField(targetField);
      const validationMessage = problemError ? (isCheck ? `Problema: ${problemError}` : problemError) : `Rezolvarea ta: ${solutionError}`;
      showSubmitToast(validationMessage, 'warning');
      setErrorSignal((value) => value + 1);
      Haptics.notification(Haptics.NotificationFeedbackType.Warning);
      return;
    }

    const pending = getPreparedPendingAnalysis();
    if (pending) {
      inFlight.current = true;
      beginAppTransition();
      if (pending.schemaVersion === 3) navigation.navigate('MathProcessing', { ...pending, origin: 'home' });
      else navigation.navigate('Processing', { ...pending, origin: 'home' });
      return;
    }

    if (dirtyRef.current) persistDraft();
    if (isLikelyOffline() && !(await probeConnectivity({ force: true, timeoutMs: 1_800 }))) {
      if (!focused.current) return;
      Haptics.notification(Haptics.NotificationFeedbackType.Warning);
      showSubmitToast(
        'Rezolvarea AI necesită internet',
        'offline',
        'Problema rămâne salvată. Calculatorul merge și offline.',
      );
      return;
    }
    inFlight.current = true;
    setBusy(true);
    hideToast();
    const requestId = createAnalysisRequestId();
    let navigated = false;
    try {
      const activeSession = captureSession();
      const freshLocalAccess = commercialAccess && !isCommercialAccessExpired(commercialAccess, Date.now())
        ? commercialAccess
        : null;
      if (freshLocalAccess && !freshLocalAccess.deviceRecall.shouldVerify && !freshLocalAccess.canAnalyze) {
        navigated = true;
        beginAppTransition();
        navigation.navigate('Paywall', { source: 'quota', access: freshLocalAccess });
        return;
      }
      const verifiedAccess = await preflightAnalysisAccess(requestId);
      assertSessionActive(activeSession);
      applyServerAccess(verifiedAccess);
      if (!focused.current) return;
      const currentDraft = draftRef.current;
      const math = {
        problemLatex: serializeMathDocument(currentDraft.problem),
        ...(isCheck ? { solutionLatex: serializeMathDocument(currentDraft.solution) } : {}),
      };
      if (!savePendingWrittenMath(activeMode, math, requestId, activeSession.userId)) throw new Error('pending-write');
      navigated = true;
      beginAppTransition();
      navigation.navigate('MathProcessing', { mode: activeMode, math, requestId, userId: activeSession.userId, origin: 'editor' });
    } catch (cause) {
      if (!focused.current) return;
      const gate = commercialGateFromError(cause);
      if (gate) {
        if (isTemporaryCommercialLimit(gate.reason)) {
          Haptics.notification(Haptics.NotificationFeedbackType.Warning);
          showSubmitToast(gate.message, 'warning');
        } else {
          navigated = true;
          beginAppTransition();
          navigation.navigate('Paywall', { source: 'quota', ...(gate.access ? { access: gate.access } : {}) });
        }
      } else if (isOfflineError(cause) || isLikelyOffline()) {
        Haptics.notification(Haptics.NotificationFeedbackType.Warning);
        showSubmitToast(
          'Rezolvarea AI necesită internet',
          'offline',
          'Problema rămâne salvată. Calculatorul merge și offline.',
        );
      } else {
        Haptics.notification(Haptics.NotificationFeedbackType.Error);
        showSubmitToast(
          cause instanceof Error && cause.message === 'pending-write'
            ? 'Nu am putut păstra problema pe telefon.'
            : 'Nu am putut porni analiza acum.',
          'error',
          cause instanceof Error && cause.message === 'pending-write'
            ? 'Verifică spațiul disponibil și încearcă din nou.'
            : 'Verifică internetul și încearcă din nou.',
        );
      }
    } finally {
      if (!navigated) inFlight.current = false;
      if (focused.current) setBusy(false);
    }
  };

  const handleFieldTrackLayout = useCallback((event: LayoutChangeEvent) => {
    const nextWidth = event.nativeEvent.layout.width;
    if (nextWidth > 0 && Math.abs(nextWidth - fieldTrackWidth) > 0.5) {
      setFieldTrackWidth(nextWidth);
    }
  }, [fieldTrackWidth]);

  useEffect(() => {
    if (fieldPillWidth <= 0) return undefined;
    const target = field === 'solution' ? fieldPillWidth + FIELD_TRACK_GAP : 0;
    const widthChanged = Math.abs(measuredFieldWidthRef.current - fieldPillWidth) > 0.5;
    const fieldChanged = lastFieldRef.current !== field;
    measuredFieldWidthRef.current = fieldPillWidth;
    lastFieldRef.current = field;

    fieldSlideX.stopAnimation();
    if (reducedMotion || (widthChanged && !fieldChanged)) {
      fieldSlideX.setValue(target);
      return undefined;
    }
    Animated.spring(fieldSlideX, {
      toValue: target,
      tension: 255,
      friction: 23,
      useNativeDriver: true,
    }).start();

    return () => {
      fieldSlideX.stopAnimation();
    };
  }, [field, fieldPillWidth, fieldSlideX, reducedMotion]);

  const saveLabel = saveState === 'saving' ? 'Salvez ciorna…' : saveState === 'error' ? 'Ciorna nu este salvată' : 'Ciornă salvată';
  const fieldLabel = field === 'problem' ? 'Problema matematică' : 'Rezolvarea mea';
  const currentExamples = isCheck
    ? (field === 'problem' ? CHECK_PROBLEM_EXAMPLES : CHECK_SOLUTION_EXAMPLES)
    : SOLVE_EXAMPLES;
  const currentPlaceholder = isCheck
    ? (field === 'problem' ? 'Scrie mai întâi enunțul problemei' : 'Scrie rezolvarea sau rezultatul tău')
    : 'Construiește formula cu tastele de mai jos';

  const ctaTitle = busy
    ? 'Pregătesc analiza…'
    : shouldAdvanceToSolution
      ? 'Scrie rezolvarea ta'
      : isCheck
        ? 'Verifică rezolvarea'
        : 'Explică problema';

  const ctaNote = shouldAdvanceToSolution
    ? 'Pasul 2: adaugă rezolvarea pe care o verificăm.'
    : isCheck
      ? 'Verificăm fiecare pas și îți arătăm rezultatul.'
      : instantResult && instantResult.kind !== 'warning'
        ? 'Rezultatul instant e deja gata · apasă pentru pașii compleți.'
        : 'Primești explicația completă, pas cu pas.';

  return (
    <View style={styles.safe}>
      <ComicBackdrop />

      {/* Ultra-compact curved mode-aware Math Input Canopy */}
      <View style={[styles.canopy, compact && styles.canopyCompact, { paddingTop: insets.top ?? 0 }]}>
        <LinearGradient
          colors={isCheck
            ? ['#C83B67', '#7F23A8', '#44138F']
            : ['#7A38FF', '#581EE0', '#380E9F']}
          start={{ x: 0.06, y: 0 }}
          end={{ x: 0.94, y: 1 }}
          style={styles.fill}
        />
        <RoyalHeroCanopyBackdrop
          rimRadius={compact ? 18 : 22}
          showGradient={false}
          bottomRightAccent={isCheck ? '#FFD447' : '#FFC42E'}
        />

        <View style={[styles.header, { paddingHorizontal: gutter }, compact && styles.headerCompact]}>
          <IconButton
            label="Înapoi"
            disabled={busy}
            onPress={() => {
              if (busy) return;
              beginAppTransition();
              navigation.goBack();
            }}
            size={compact ? 38 : 42}
            backdrop={
              <CachedOutsetShadow
                borderRadius={compact ? 19 : 21}
                shadow={LIQUID_SHADOWS.canopyGlassOutset}
                padTop={10}
                padX={14}
                padBottom={18}
              />
            }
          >
            <MiniGlyph name="back" size={compact ? 18 : 19} color={colors.violetDeep} />
          </IconButton>

          <View style={styles.headerCopy}>
            <View style={styles.headerMetaRow}>
              <View accessible accessibilityLabel={saveLabel} style={[styles.saveDot, saveState === 'error' && styles.saveDotError]} />
              <Text style={styles.eyebrow}>{isCheck ? 'MOD VERIFICARE' : 'MOD REZOLVARE'}</Text>
            </View>
            <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78} style={[styles.title, (isNarrow || compact) && styles.titleNarrow]}>
              {isCheck && field === 'solution'
                ? <>Rezolvarea <Text style={styles.titleAccent}>ta</Text></>
                : <>Scrie <Text style={styles.titleAccent}>problema</Text></>}
            </Text>
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={isCheck ? 'Schimbă în modul Rezolvă' : 'Schimbă în modul Verifică'}
            disabled={busy}
            onPress={toggleMode}
            style={({ pressed }) => [
              styles.modeSwitchPill,
              pressed && styles.pillPressed,
            ]}
          >
            <CachedSurface
              borderRadius={radii.pill}
              backgroundColor="#FFFFFF"
              shadow={LIQUID_SHADOWS.canopyGlassOutset}
              borderWidth={1.1}
              borderColor="rgba(255, 255, 255, 0.94)"
              padTop={3}
              padX={5}
              padBottom={7}
            />
            <View style={[styles.modeSwitchDot, isCheck && styles.modeSwitchDotCheck]} />
            <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={styles.modeSwitchText}>
              {isCheck ? '⇄ Rezolvă' : '⇄ Verifică'}
            </Text>
          </Pressable>
        </View>
      </View>

      <View style={[styles.workspace, { paddingHorizontal: gutter }]}>
        <SmoothPresence visible={isCheck} distance={-6} enterDuration={210} exitDuration={130}>
          <View
            collapsable={false}
            onLayout={handleFieldTrackLayout}
            style={styles.tabs}
            accessibilityRole="tablist"
          >
            <CachedInsetRelief borderRadius={radii.pill} shadow={LIQUID_SHADOWS.trackRecess} zIndex={0} />
            {fieldPillWidth > 0 ? (
              <Animated.View
                pointerEvents="none"
                style={[
                  styles.tabSlider,
                  field === 'solution' ? styles.tabSliderCheck : styles.tabSliderSolve,
                  {
                    width: fieldPillWidth,
                    transform: [{ translateX: fieldSlideX }],
                  },
                ]}
              />
            ) : null}
            <Pressable
              accessibilityRole="tab"
              accessibilityState={{ selected: field === 'problem', disabled: busy }}
              disabled={busy}
              onPress={() => selectField('problem')}
              style={({ pressed }) => [
                styles.tab,
                fieldPillWidth <= 0 && field === 'problem' && styles.tabActive,
                pressed && styles.tabPressed,
              ]}
            >
              <SmoothPop
                trigger={problemValid}
                animateOnMount={false}
                fromScale={0.7}
                fadeOnMount={false}
                style={[styles.step, problemValid ? styles.stepDone : field === 'problem' && styles.stepActive]}
              >
                {problemValid
                  ? <MiniGlyph name="check" size={12} color={colors.ink} />
                  : <Text style={styles.stepText}>1</Text>}
              </SmoothPop>
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78} style={[styles.tabText, field === 'problem' && styles.tabTextActive]}>Problema</Text>
            </Pressable>

            <Pressable
              accessibilityRole="tab"
              accessibilityState={{ selected: field === 'solution', disabled: busy }}
              disabled={busy}
              onPress={() => selectField('solution')}
              style={({ pressed }) => [
                styles.tab,
                fieldPillWidth <= 0 && field === 'solution' && styles.tabActiveCheck,
                pressed && styles.tabPressed,
              ]}
            >
              <SmoothPop
                trigger={solutionValid}
                animateOnMount={false}
                fromScale={0.7}
                fadeOnMount={false}
                style={[styles.step, solutionValid ? styles.stepDone : field === 'solution' && styles.stepActiveCheck]}
              >
                {solutionValid
                  ? <MiniGlyph name="check" size={12} color={colors.ink} />
                  : <Text style={styles.stepText}>2</Text>}
              </SmoothPop>
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78} style={[styles.tabText, field === 'solution' && styles.tabTextActive]}>Rezolvarea mea</Text>
            </Pressable>
          </View>
        </SmoothPresence>

        <View style={styles.editor}>
          <MathEditor
            documentKey={`${activeMode}:${field}`}
            document={draft[field]}
            accessibilityLabel={fieldLabel}
            disabled={busy}
            accent={isCheck && field === 'solution' ? 'check' : 'solve'}
            examples={currentExamples}
            placeholder={currentPlaceholder}
            referenceText={problemPreview || undefined}
            onPressReference={problemPreview ? () => selectField('problem') : undefined}
            instantResult={instantResult}
            errorSignal={errorSignal}
            onChange={updateDocument}
          />
        </View>

        {saveState === 'error' ? (
          <InlineNotice
            tone="warning"
            compact
            message="Ciorna nu s-a salvat pe telefon."
            actionLabel="Reîncearcă"
            onAction={() => persistDraft()}
            style={styles.noticeRow}
          />
        ) : null}

        <View testID="math-submit-dock" style={[styles.submitDock, { paddingBottom: Math.max(insets.bottom, 14) }]}>
          <PressableScale
            testID="math-submit-button"
            accessibilityRole="button"
            accessibilityState={{ disabled: busy, busy }}
            disabled={busy}
            dimWhenDisabled={false}
            pressedScale={0.97}
            haptic="medium"
            onPress={() => { void submit(); }}
            backdrop={
              <CachedOutsetShadow
                borderRadius={radii.pill}
                shadow={isCheck && !shouldAdvanceToSolution ? LIQUID_SHADOWS.goldOutset : LIQUID_SHADOWS.limeOutset}
                padTop={4}
                padX={8}
                padBottom={12}
              />
            }
            contentStyle={[
              styles.submit,
              compact && styles.submitCompact,
            ]}
          >
            <LinearGradient
              colors={isCheck && !shouldAdvanceToSolution
                ? ['#FFE580', '#FFBE48', '#F29A22']
                : ['#FFE278', '#FFC02E', '#EA940A']}
              start={{ x: 0.08, y: 0 }}
              end={{ x: 0.92, y: 1 }}
              style={styles.fill}
            />
            <CachedInsetRelief
              borderRadius={radii.pill}
              shadow={isCheck && !shouldAdvanceToSolution ? LIQUID_SHADOWS.goldInset : LIQUID_SHADOWS.limeInset}
            />
            {busy
              ? <PlayfulLoader micro />
              : (
                <View style={[styles.submitIcon, compact && styles.submitIconCompact]}>
                  <AppIcon name={shouldAdvanceToSolution ? 'practice' : isCheck ? 'verify' : 'calculator'} size={compact ? 24 : 28} />
                </View>
              )}
            <View style={styles.submitCopy}>
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={[styles.submitText, compact && styles.submitTextCompact]}>
                {ctaTitle}
              </Text>
              {!busy && !compact ? (
                <Text style={styles.submitNote}>{ctaNote}</Text>
              ) : null}
            </View>
            {!busy ? (
              <View style={[styles.submitArrow, compact && styles.submitArrowCompact]}>
                <MiniGlyph name="next" size={compact ? 17 : 19} color={colors.paper} />
              </View>
            ) : null}
          </PressableScale>
        </View>
      </View>

      <ActionToast
        toast={toast}
        bottomOffset={Math.max(insets.bottom, 14) + 84}
        onDismiss={hideToast}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.canvas, overflow: 'hidden' },
  fill: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },

  canopy: {
    width: '100%',
    borderBottomLeftRadius: 22,
    borderBottomRightRadius: 22,
    overflow: 'hidden',
    paddingBottom: 6,
    position: 'relative',
    zIndex: 4,
    flexShrink: 0,
  },
  canopyCompact: {
    borderBottomLeftRadius: 18,
    borderBottomRightRadius: 18,
    paddingBottom: 8,
  },
  header: { flexShrink: 0, minHeight: 50, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4 },
  headerCompact: { minHeight: 44, paddingVertical: 2 },
  canopyActionBtn: {
    borderRadius: 21,
    borderWidth: 1.1,
    borderColor: 'rgba(255, 255, 255, 0.92)',
    backgroundColor: '#FFFFFF',
  },
  canopyActionBtnCompact: {
    borderRadius: 19,
  },
  headerCopy: { flex: 1, minWidth: 0 },
  headerMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  eyebrow: { ...typography.kicker, fontSize: 10, color: 'rgba(242, 240, 255, 0.92)', includeFontPadding: false },
  saveDot: {
    width: 6.5,
    height: 6.5,
    borderRadius: 3.5,
    backgroundColor: colors.lime,
  },
  saveDotError: { backgroundColor: '#FF8EA0' },
  title: {
    fontFamily: fonts.display,
    color: colors.paper,
    fontSize: 20.5,
    lineHeight: 24,
    textShadowColor: 'rgba(18, 6, 62, 0.28)',
    textShadowOffset: { width: 0, height: 1.5 },
    textShadowRadius: 3,
  },
  titleAccent: { color: colors.lime },
  titleNarrow: { fontSize: 18.5, lineHeight: 21.5 },
  modeSwitchPill: {
    minHeight: 36,
    paddingHorizontal: 12,
    borderRadius: radii.pill,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    position: 'relative',
  },
  modeSwitchDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: colors.violet,
  },
  modeSwitchDotCheck: { backgroundColor: colors.peach },
  modeSwitchText: { fontFamily: fonts.bodyBold, color: colors.violetDeep, fontSize: 11.5 },
  pillPressed: { transform: [{ scale: 0.96 }] },
  workspace: { flex: 1, minHeight: 0, maxWidth: 560, width: '100%', alignSelf: 'center', paddingTop: 7 },

  tabs: {
    flexShrink: 0,
    flexDirection: 'row',
    gap: FIELD_TRACK_GAP,
    padding: FIELD_TRACK_PADDING,
    marginBottom: 7,
    borderRadius: radii.pill,
    borderWidth: FIELD_TRACK_BORDER,
    borderColor: 'rgba(255, 255, 255, 0.92)',
    backgroundColor: '#F3ECFF',
    position: 'relative',
    overflow: 'hidden',
  },
  tabSlider: {
    position: 'absolute',
    top: FIELD_TRACK_PADDING,
    bottom: FIELD_TRACK_PADDING,
    left: FIELD_TRACK_PADDING,
    borderRadius: radii.pill,
    borderWidth: 1.2,
    zIndex: 1,
  },
  tabSliderSolve: {
    backgroundColor: '#FFFFFF',
    borderColor: 'rgba(124, 60, 255, 0.55)',
  },
  tabSliderCheck: {
    backgroundColor: '#FFF6F1',
    borderColor: 'rgba(235, 118, 82, 0.6)',
  },
  tab: {
    flex: 1,
    minWidth: 0,
    height: 36,
    paddingHorizontal: 10,
    borderRadius: radii.pill,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    zIndex: 2,
  },
  tabActive: { backgroundColor: '#FFFFFF' },
  tabActiveCheck: { backgroundColor: '#FFF6F1' },
  tabPressed: { transform: [{ scale: 0.97 }] },
  step: {
    width: 22,
    height: 22,
    borderRadius: 999,
    backgroundColor: colors.paperTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepActive: { backgroundColor: colors.lime },
  stepActiveCheck: { backgroundColor: colors.peach },
  stepDone: { backgroundColor: colors.mintSoft },
  stepText: { fontFamily: fonts.bodyBold, color: colors.ink, fontSize: 11 },
  tabText: { flexShrink: 1, fontFamily: fonts.bodyBold, color: colors.inkSoft, fontSize: 12.5 },
  tabTextActive: { color: colors.ink },

  editor: { flex: 1, minHeight: 0 },

  noticeRow: { flexShrink: 0, marginTop: 6 },

  submitDock: { flexShrink: 0, paddingTop: 7 },
  submit: {
    minHeight: 54,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderWidth: 1.1,
    borderColor: 'rgba(255, 255, 255, 0.72)',
    borderRadius: radii.pill,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    overflow: 'hidden',
    position: 'relative',
  },
  submitCompact: { minHeight: 46, gap: 8 },
  submitIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255, 255, 255, 0.72)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitIconCompact: { width: 30, height: 30, borderRadius: 15 },
  submitCopy: { flex: 1, minWidth: 0 },
  submitText: { color: colors.ink, fontSize: 17, lineHeight: 20, fontFamily: fonts.display },
  submitTextCompact: { fontSize: 16, lineHeight: 19 },
  submitNote: { color: colors.inkSoft, fontSize: 11, lineHeight: 14, fontFamily: fonts.bodyMedium },
  submitArrow: {
    width: 34,
    height: 34,
    borderRadius: 999,
    backgroundColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitArrowCompact: { width: 30, height: 30 },
});
