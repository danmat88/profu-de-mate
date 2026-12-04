import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import type { StackScreenProps } from '@react-navigation/stack';
import { LinearGradient } from 'expo-linear-gradient';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaFrame, useSafeAreaInsets } from 'react-native-safe-area-context';
import { beginAppTransition } from '../../../shared/context/TransitionMotionContext';
import { useReducedMotion } from '../../../shared/hooks/useReducedMotion';
import { useResponsiveLayout } from '../../../shared/hooks/useResponsiveLayout';
import { recordDiagnosticError } from '../../../shared/services/diagnostics';
import { assertSessionActive, captureSession } from '../../../shared/services/sessionGuard';
import { resetPreservingHome, returnHomePreservingStack } from '../../../shared/utils/stackReset';
import { colors, fonts } from '../../../shared/theme';
import type { CommercialAccess, MathAnalysis, RootStackParamList } from '../../../shared/types';
import { AppIcon } from '../../../shared/ui/AppIcon';
import {
  CachedInsetRelief,
  CachedOutsetShadow,
  LIQUID_SHADOWS,
} from '../../../shared/ui/CachedRelief';
import { Chip } from '../../../shared/ui/Chip';
import { ComicBackdrop } from '../../../shared/ui/ComicBackdrop';
import { ComicButton } from '../../../shared/ui/ComicButton';
import { Enter } from '../../../shared/ui/Enter';
import { Mascot } from '../../../shared/ui/Mascot';
import { MiniGlyph } from '../../../shared/ui/MiniGlyph';
import { PressableScale } from '../../../shared/ui/PressableScale';
import {
  CHECK_HERO_GRADIENT,
  ROYAL_HERO_GRADIENT,
  RoyalHeroCanopyBackdrop,
  StudioCardBackdrop,
} from '../../../shared/ui/RoyalHeroCanopyBackdrop';
import { SmoothPop, SmoothReveal, SmoothSettle } from '../../../shared/ui/SmoothReveal';
import { SpotlightAura } from '../../../shared/ui/SpotlightAura';
import { Text } from '../../../shared/ui/Typography';
import { QuotaResetTimer } from '../../access/components/QuotaResetTimer';
import { useCommercial } from '../../access/context/CommercialContext';
import { commercialGateFromError, isTemporaryCommercialLimit } from '../../access/services/commercial';
import { FeedbackSheet } from '../../feedback/components/FeedbackSheet';
import { beginLessonPresentation, waitForLessonPresentation } from '../../lessons/services/lessonPresentation';
import { MathExpression } from '../../math/components/MathEditor';
import { getCachedMathDraft, readMathDraft } from '../../math/services/mathDraft';
import { contentToAccessibleText } from '../../math/utils/mathContent';
import { serializeMathDocument } from '../../math/utils/mathEditor';
import { AnalysisActivity } from '../components/AnalysisActivity';
import { analyzeOrResumeWrittenMath } from '../services/mathAnalysis';
import { clearPendingAnalysis, savePendingWrittenMath } from '../services/pendingAnalysis';
import { friendlyWrittenMathError } from '../utils/writtenMathErrors';

type Props = StackScreenProps<RootStackParamList, 'MathProcessing'>;
type State = { kind: 'working' } | { kind: 'error'; message: string; canEdit?: boolean }
  | { kind: 'commercial'; message: string; access: CommercialAccess | null }
  | { kind: 'rejected'; result: MathAnalysis };

export function MathProcessingScreen({ route, navigation }: Props) {
  const frame = useSafeAreaFrame();
  const { gutter, isVeryShort, isNarrow } = useResponsiveLayout(frame);
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const focused = useIsFocused();
  const { access: commercialAccess } = useCommercial();
  const [state, setState] = useState<State>({ kind: 'working' });
  const [attempt, setAttempt] = useState(0);
  const [slow, setSlow] = useState(false);
  const [feedback, setFeedback] = useState(false);
  const [preparingLesson, setPreparingLesson] = useState(false);
  const [sceneReady, setSceneReady] = useState(reducedMotion);
  const reducedMotionRef = useRef(reducedMotion);
  reducedMotionRef.current = reducedMotion;
  const returningFromPaywall = useRef(false);
  const { mode, math, requestId, userId, origin } = route.params;
  const topSpace = Math.max(insets.top ?? 0, 0);
  const [preview] = useState(() => {
    try {
      const session = captureSession(userId);
      const cached = getCachedMathDraft(mode, session);
      const draft = cached !== undefined ? cached : readMathDraft(mode, session);
      // A resumed request may outlive an edited draft. Show only the exact submitted problem.
      return draft && serializeMathDocument(draft.problem) === math.problemLatex ? draft.problem : null;
    } catch { return null; }
  });
  const goHome = () => {
    if (state.kind !== 'working') clearPendingAnalysis(requestId);
    beginAppTransition();
    returnHomePreservingStack(navigation);
  };

  useEffect(() => {
    if (reducedMotion) {
      setSceneReady(true);
      return undefined;
    }
    setSceneReady(false);
    let settled = false;
    let raf1 = 0;
    let raf2 = 0;
    let settleTimer: ReturnType<typeof setTimeout> | null = null;
    const markReady = () => {
      if (settled) return;
      settled = true;
      raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => {
          settleTimer = setTimeout(() => setSceneReady(true), 80);
        });
      });
    };
    const unsubscribe = navigation.addListener('transitionEnd', (event) => {
      if (!event.data.closing) markReady();
    });
    const fallback = setTimeout(markReady, 620);
    return () => {
      settled = true;
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
      if (settleTimer) clearTimeout(settleTimer);
      clearTimeout(fallback);
      unsubscribe();
    };
  }, [navigation, reducedMotion]);

  const hardwareBackRef = useRef(() => {
    if (state.kind === 'working') {
      goHome();
      return;
    }
    clearPendingAnalysis(requestId);
    beginAppTransition();
    if (origin === 'editor' && navigation.canGoBack()) navigation.goBack();
    else returnHomePreservingStack(navigation);
  });
  hardwareBackRef.current = () => {
    if (state.kind === 'working') {
      goHome();
      return;
    }
    clearPendingAnalysis(requestId);
    beginAppTransition();
    if (origin === 'editor' && navigation.canGoBack()) navigation.goBack();
    else returnHomePreservingStack(navigation);
  };

  useFocusEffect(useCallback(() => {
    if (returningFromPaywall.current && commercialAccess?.canAnalyze) {
      returningFromPaywall.current = false;
      setAttempt((value) => value + 1);
    }
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (feedback) return false;
      hardwareBackRef.current();
      return true;
    });
    return () => subscription.remove();
  }, [commercialAccess?.canAnalyze, feedback]));

  useEffect(() => {
    let mounted = true;
    let session: ReturnType<typeof captureSession>;
    try {
      session = captureSession(userId);
    } catch {
      clearPendingAnalysis(requestId);
      setState({ kind: 'error', message: 'Contul s-a schimbat. Revino acasă și reia problema.' });
      return undefined;
    }
    savePendingWrittenMath(mode, math, requestId, userId);
    const active = () => { if (!mounted) return false; try { assertSessionActive(session); return true; } catch { return false; } };
    setState({ kind: 'working' });
    setSlow(false);
    setPreparingLesson(false);
    const timer = setTimeout(() => { if (active()) setSlow(true); }, 20_000);
    void analyzeOrResumeWrittenMath(mode, math, requestId, origin === 'home' || attempt > 0, () => !active(), userId)
      .then(async ({ result, lessonId }) => {
        if (!active()) return;
        if (result.status === 'ready' && lessonId) {
          setPreparingLesson(true);
          const params: RootStackParamList['Lesson'] = { lesson: result, lessonId, source: 'flow' };
          beginLessonPresentation(lessonId);
          navigation.preload('Lesson', params);
          const celebrationBeat = reducedMotionRef.current
            ? Promise.resolve()
            : new Promise<void>((resolve) => { setTimeout(resolve, 520); });
          await waitForLessonPresentation(lessonId);
          await celebrationBeat;
          if (!active()) return;
          clearPendingAnalysis(requestId);
          beginAppTransition();
          navigation.replace('Lesson', params);
        } else if (result.status !== 'ready') {
          clearPendingAnalysis(requestId);
          setState({ kind: 'rejected', result });
        } else {
          clearPendingAnalysis(requestId);
          setState({ kind: 'error', message: 'Rezultatul nu a putut fi deschis. Încearcă din nou.' });
        }
      })
      .catch((error) => {
        if (!active()) return;
        recordDiagnosticError('analysis_request', error);
        const gate = commercialGateFromError(error);
        if (gate && !isTemporaryCommercialLimit(gate.reason)) {
          clearPendingAnalysis(requestId);
          setState({ kind: 'commercial', message: gate.message, access: gate.access });
        } else if (gate) {
          setState({ kind: 'error', message: gate.message });
        } else {
          setState({ kind: 'error', message: friendlyWrittenMathError(error), canEdit: String(error?.code).endsWith('/invalid-argument') });
        }
      });
    return () => { mounted = false; clearTimeout(timer); };
  }, [attempt, math, mode, navigation, origin, requestId, userId]);

  const edit = () => {
    clearPendingAnalysis(requestId);
    beginAppTransition();
    if (origin === 'editor' && navigation.canGoBack()) navigation.goBack();
    else resetPreservingHome(navigation, [{ name: 'MathInput', params: { mode } }]);
  };

  const working = state.kind === 'working';
  const isCheck = mode === 'check';
  const title = working
    ? preparingLesson
      ? 'Lecția ta e gata!'
      : isCheck ? 'Verific rezolvarea ta.' : 'Pregătesc explicația.'
    : state.kind === 'rejected'
      ? 'Mai avem ceva de clarificat.'
      : state.kind === 'commercial' ? 'Ai ajuns la limita de azi.' : 'Nu am terminat analiza.';
  const message = working
    ? preparingLesson
      ? 'Așez pașii și formulele frumos în pagină.'
      : slow
        ? 'Încă lucrez. Unele probleme au nevoie de mai mult timp.'
        : isCheck
          ? 'Verificăm fiecare pas al rezolvării tale. Poate dura puțin.'
          : 'Problema ta, explicată pas cu pas. Poate dura puțin.'
    : state.kind === 'rejected' ? contentToAccessibleText(state.result.summary) : state.message;

  const mascotPose = working
    ? preparingLesson ? 'cheer' : 'thinking'
    : state.kind === 'commercial' ? 'point' : 'oops';

  return (
    <View style={styles.safe}>
      <ComicBackdrop />

      <View style={styles.canopyOuter}>
        <CachedOutsetShadow
          topFlat
          borderRadius={30}
          shadow={LIQUID_SHADOWS.canopyArchOutset}
          padTop={0}
          padX={0}
          padBottom={32}
        />
        <View
          style={[
            working ? styles.heroCanopy : styles.compactCanopy,
            isVeryShort && working && styles.heroCanopyShort,
            { paddingTop: topSpace + 4, paddingHorizontal: gutter },
          ]}
        >
          <RoyalHeroCanopyBackdrop
            colors={isCheck ? CHECK_HERO_GRADIENT : ROYAL_HERO_GRADIENT}
            topLeftAccent={isCheck ? '#FFD84D' : '#43D6E6'}
            bottomRightAccent={isCheck ? '#FF947A' : '#FFC42E'}
            rimRadius={30}
          />
          <View style={styles.header}>
            <View style={styles.brandRow}>
              {working ? (
                <View style={[styles.brandDotHalo, isCheck && styles.brandDotHaloCheck]}>
                  <View style={[styles.brandDot, isCheck && styles.brandDotCheck]} />
                </View>
              ) : null}
              <Text style={styles.brand}>{working ? 'Profu’ lucrează' : 'Profu’ de mate'}</Text>
            </View>
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel={working ? 'Continuă analiza în fundal și revino acasă' : 'Înapoi acasă'}
              pressedScale={0.95}
              haptic="selection"
              onPress={goHome}
              backdrop={
                <CachedOutsetShadow
                  borderRadius={999}
                  shadow={LIQUID_SHADOWS.canopyGlassOutset}
                  padTop={4}
                  padX={6}
                  padBottom={10}
                />
              }
              contentStyle={styles.home}
            >
              <LinearGradient
                pointerEvents="none"
                colors={['rgba(255, 255, 255, 0.28)', 'rgba(255, 255, 255, 0.12)']}
                start={{ x: 0.5, y: 0 }}
                end={{ x: 0.5, y: 1 }}
                style={StyleSheet.absoluteFill}
              />
              <CachedInsetRelief borderRadius={999} shadow={LIQUID_SHADOWS.canopyGlassInset} zIndex={0} />
              <View style={styles.frontLayer}>
                <MiniGlyph name="back" size={16} color={colors.paper} />
              </View>
              <Text style={styles.homeText}>ACASĂ</Text>
            </PressableScale>
          </View>

          {working ? (
            <SmoothSettle changeKey={`${preparingLesson}-${slow}`} distance={5} style={styles.workingCopy}>
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.74}
                style={[styles.title, styles.workingTitle, isNarrow && styles.titleNarrow, isNarrow && styles.workingTitleNarrow]}
              >
                {title}
              </Text>
              <Text
                accessibilityLiveRegion="polite"
                numberOfLines={2}
                adjustsFontSizeToFit
                minimumFontScale={0.78}
                style={[styles.copy, styles.workingSubtitle]}
              >
                {message}
              </Text>
            </SmoothSettle>
          ) : null}
        </View>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.content, isVeryShort && styles.contentCompact, { paddingHorizontal: gutter }]}
        bounces={false}
        showsVerticalScrollIndicator={false}
      >
        <View style={[styles.stage, isVeryShort && styles.stageCompact, !working && styles.messageStage]}>
          {working ? (
            <View style={styles.paperWrap}>
              <CachedOutsetShadow
                borderRadius={28}
                shadow={isCheck ? LIQUID_SHADOWS.roseSoftOutset : LIQUID_SHADOWS.cardOutset}
                padTop={12}
                padX={16}
                padBottom={22}
              />
              <View style={[styles.paper, isVeryShort && styles.paperCompact]}>
                <StudioCardBackdrop checkTheme={isCheck} />
                <CachedInsetRelief
                  borderRadius={27}
                  shadow={isCheck ? LIQUID_SHADOWS.roseSoftInset : LIQUID_SHADOWS.cardInset}
                  zIndex={0}
                />
                <View style={styles.paperTopBand}>
                  <View style={[styles.paperDot, isCheck && styles.paperDotCheck]} />
                  <Text style={[styles.paperLabel, isCheck && styles.paperLabelCheck]}>
                    {isCheck ? 'VERIFICĂM ÎMPREUNĂ' : 'PROBLEMA TA'}
                  </Text>
                </View>
                <View style={styles.formula}>
                  {preview ? <MathExpression document={preview} accessibilityLabel="Problema trimisă spre analiză" /> : <AppIcon name="practice" size={62} />}
                </View>
                <View style={[styles.paperRule, isCheck && styles.paperRuleCheck]} />
              </View>
            </View>
          ) : null}

          <View pointerEvents="none" style={[styles.mascotWrap, !working && styles.messageMascotWrap]}>
            <SpotlightAura
              size={working ? (isVeryShort ? 124 : 148) : 156}
              tone={working ? (isCheck ? 'peach' : 'violet') : state.kind === 'commercial' ? 'peach' : 'rose'}
              active={focused && (working ? sceneReady : true)}
            />
            {working ? (
              <SmoothPop
                trigger={preparingLesson}
                animateOnMount={false}
                fromScale={0.86}
                fadeOnMount={false}
                style={[styles.bubble, isCheck && styles.bubbleCheck, preparingLesson && styles.bubbleReady]}
              >
                <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={styles.bubbleText}>{preparingLesson ? 'Gata! O așez…' : 'Hai să vedem!'}</Text>
              </SmoothPop>
            ) : null}
            <Mascot pose={mascotPose} size={working ? (isVeryShort ? 122 : 144) : 146} active={focused && (working ? sceneReady : true)} />
          </View>
        </View>

        {!working ? (
          <>
            <Enter delay={60} distance={14} style={styles.messageCardWrap}>
              <CachedOutsetShadow
                borderRadius={28}
                shadow={LIQUID_SHADOWS.cardOutset}
                padTop={12}
                padX={16}
                padBottom={22}
              />
              <View style={styles.messageCard}>
                <LinearGradient
                  pointerEvents="none"
                  colors={['#FFFFFF', '#FBF8FF']}
                  start={{ x: 0.5, y: 0 }}
                  end={{ x: 0.5, y: 1 }}
                  style={StyleSheet.absoluteFill}
                />
                <CachedInsetRelief borderRadius={27} shadow={LIQUID_SHADOWS.cardInset} zIndex={0} />
                <View accessibilityRole="alert" accessibilityLiveRegion="assertive" style={styles.frontLayer}>
                  <Chip
                    label={state.kind === 'rejected' ? 'HAI SĂ MAI ÎNCERCĂM' : state.kind === 'commercial' ? 'CONTINUĂ ÎN RITMUL TĂU' : 'MAI ÎNCERCĂM O DATĂ'}
                    tone={state.kind === 'commercial' ? 'gold' : state.kind === 'rejected' ? 'peach' : 'roseSoft'}
                  />
                  <Text style={[styles.title, isNarrow && styles.titleNarrow, styles.messageTitle]}>{title}</Text>
                  <Text accessibilityLiveRegion="polite" style={[styles.copy, styles.messageCopy]}>{message}</Text>
                </View>
              </View>
            </Enter>
            {state.kind === 'commercial' && (state.access?.resetAt ?? commercialAccess?.resetAt) ? (
              <Enter delay={110} distance={14}>
                <QuotaResetTimer
                  resetAt={state.access?.resetAt ?? commercialAccess?.resetAt}
                  remaining={state.access?.remaining ?? commercialAccess?.remaining ?? 0}
                  limit={state.access?.limit ?? commercialAccess?.limit ?? 5}
                  premium={Boolean(state.access?.premium.active ?? commercialAccess?.premium.active)}
                  planName={
                    (state.access?.premium.active ?? commercialAccess?.premium.active)
                      ? ((state.access?.premium.tier ?? commercialAccess?.premium.tier) === 'max' ? 'Max' : 'Pro')
                      : null
                  }
                  variant="hero"
                  active={focused}
                />
              </Enter>
            ) : null}
          </>
        ) : null}
      </ScrollView>

      <View style={[styles.actions, { paddingHorizontal: gutter, paddingBottom: Math.max(insets.bottom, 12) }]}>
        {working ? <AnalysisActivity preparing={preparingLesson} check={isCheck} active={focused && sceneReady} /> : null}
        {state.kind === 'error' ? (
          <SmoothReveal delay={110} distance={12} duration={230}>
            <ComicButton
              compact
              title={state.canEdit ? 'Editează problema' : 'Încearcă din nou'}
              icon={state.canEdit ? 'practice' : undefined}
              trailingIcon={state.canEdit ? undefined : 'retry'}
              tone="lime"
              onPress={state.canEdit ? edit : () => setAttempt((value) => value + 1)}
            />
            {!state.canEdit && origin === 'editor' ? (
              <Pressable accessibilityRole="button" onPress={edit} style={styles.report}>
                <Text style={styles.reportText}>Înapoi la editor</Text>
              </Pressable>
            ) : null}
          </SmoothReveal>
        ) : null}
        {state.kind === 'commercial' ? (
          <SmoothReveal delay={110} distance={12} duration={230}>
            <ComicButton
              compact
              title="Vezi opțiunile"
              icon="trophy"
              tone="lime"
              onPress={() => {
                returningFromPaywall.current = true;
                beginAppTransition();
                navigation.navigate('Paywall', { source: 'quota', ...(state.access ? { access: state.access } : {}) });
              }}
            />
          </SmoothReveal>
        ) : null}
        {state.kind === 'rejected' ? (
          <SmoothReveal delay={110} distance={12} duration={230}>
            <ComicButton compact title="Editează problema" icon="practice" tone="lime" onPress={edit} />
            <Pressable accessibilityRole="button" onPress={() => setFeedback(true)} style={styles.report}>
              <Text style={styles.reportText}>Raportează răspunsul</Text>
            </Pressable>
          </SmoothReveal>
        ) : null}
      </View>
      <FeedbackSheet visible={feedback} requestId={requestId} onClose={() => setFeedback(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.canvas, overflow: 'hidden' },
  frontLayer: { zIndex: 2, alignItems: 'flex-start' },
  canopyOuter: { position: 'relative', zIndex: 1 },
  compactCanopy: {
    borderBottomLeftRadius: 30,
    borderBottomRightRadius: 30,
    paddingBottom: 10,
    overflow: 'hidden',
    position: 'relative',
  },
  heroCanopy: {
    borderBottomLeftRadius: 30,
    borderBottomRightRadius: 30,
    paddingBottom: 18,
    overflow: 'hidden',
    position: 'relative',
  },
  heroCanopyShort: { paddingBottom: 12 },
  header: { minHeight: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, zIndex: 2 },
  brandRow: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 9 },
  brandDotHalo: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: 'rgba(255, 196, 46, 0.24)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandDotHaloCheck: { backgroundColor: 'rgba(255, 212, 71, 0.28)' },
  brandDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: colors.lime },
  brandDotCheck: { backgroundColor: colors.gold },
  brand: { fontFamily: fonts.displaySemi, color: colors.paper, fontSize: 19 },
  home: {
    height: 40,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    borderWidth: 1.15,
    borderColor: 'rgba(255, 255, 255, 0.34)',
    borderRadius: 999,
    overflow: 'hidden',
    position: 'relative',
  },
  homeText: { fontFamily: fonts.bodyBold, color: colors.paper, fontSize: 12, letterSpacing: 0.8, zIndex: 2 },
  scroll: { flex: 1, zIndex: 2 },
  content: { flexGrow: 1, paddingVertical: 16, justifyContent: 'center', gap: 18 },
  contentCompact: { paddingVertical: 10, gap: 12 },
  stage: { height: 238, justifyContent: 'center', alignItems: 'center' },
  stageCompact: { height: 186 },
  paperWrap: {
    width: '86%',
    alignSelf: 'flex-start',
    position: 'relative',
  },
  paper: {
    width: '100%',
    minHeight: 176,
    padding: 18,
    paddingRight: 74,
    borderRadius: 28,
    borderWidth: 1.4,
    borderColor: '#FFFFFF',
    backgroundColor: '#FFFFFF',
    overflow: 'hidden',
    position: 'relative',
  },
  paperCompact: { minHeight: 148, paddingVertical: 12 },
  paperTopBand: { flexDirection: 'row', alignItems: 'center', gap: 7, marginBottom: 6, zIndex: 2 },
  paperDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.violet },
  paperDotCheck: { backgroundColor: colors.berry },
  paperLabel: { fontFamily: fonts.bodyBold, color: colors.violetDeep, fontSize: 11, letterSpacing: 0.85 },
  paperLabelCheck: { color: colors.berryDeep },
  formula: { minHeight: 84, maxHeight: 108, justifyContent: 'center', overflow: 'hidden', zIndex: 2 },
  paperRule: { height: 1.5, backgroundColor: colors.borderHairline, zIndex: 2 },
  paperRuleCheck: { backgroundColor: 'rgba(214, 61, 115, 0.16)' },
  mascotWrap: { position: 'absolute', bottom: -6, right: -8, alignItems: 'center', justifyContent: 'center' },
  bubble: {
    marginBottom: -10,
    marginRight: 6,
    zIndex: 3,
    minWidth: 108,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 13,
    borderRadius: 999,
    borderWidth: 1.25,
    borderColor: '#FFFFFF',
    backgroundColor: colors.lime,
  },
  bubbleCheck: { backgroundColor: colors.gold },
  bubbleReady: { backgroundColor: colors.lime },
  bubbleText: { fontFamily: fonts.bodyBold, fontSize: 11.5, color: colors.ink },
  workingCopy: { alignItems: 'center', marginTop: 4, zIndex: 2 },
  title: { fontFamily: fonts.display, fontSize: 28, lineHeight: 35, color: colors.paper, textAlign: 'center' },
  workingTitle: { height: 35 },
  titleNarrow: { fontSize: 25, lineHeight: 30 },
  workingTitleNarrow: { height: 30 },
  copy: { marginTop: 6, paddingHorizontal: 6, fontFamily: fonts.body, fontSize: 13.5, lineHeight: 20, color: '#EFEAFF', textAlign: 'center' },
  workingSubtitle: { height: 42 },
  actions: { paddingTop: 8, gap: 8 },
  report: { minHeight: 46, alignItems: 'center', justifyContent: 'center' },
  reportText: { fontFamily: fonts.bodyBold, fontSize: 13.5, color: colors.violetDeep },
  messageStage: { height: 170 },
  messageMascotWrap: { position: 'relative', right: 0, bottom: 0 },
  messageCardWrap: { width: '100%', position: 'relative' },
  messageCard: {
    borderRadius: 28,
    borderWidth: 1.4,
    borderColor: '#FFFFFF',
    backgroundColor: '#FFFFFF',
    padding: 20,
    overflow: 'hidden',
    position: 'relative',
  },
  messageTitle: { color: colors.ink, textAlign: 'left', marginTop: 10, fontSize: 24, lineHeight: 29 },
  messageCopy: { color: colors.inkSoft, textAlign: 'left', paddingHorizontal: 0 },
});
