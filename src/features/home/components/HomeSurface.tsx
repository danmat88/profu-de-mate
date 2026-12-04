import { LinearGradient } from 'expo-linear-gradient';
import { memo, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, AppState, Easing, Image, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaFrame, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useReducedMotion } from '../../../shared/hooks/useReducedMotion';
import { useResponsiveLayout } from '../../../shared/hooks/useResponsiveLayout';
import { computeHeroGeometry } from '../../../shared/layout/heroGeometry';
import {
  cosinePingPongRange,
  cosinePulseRange,
  createNativeLoop,
  SILKY_EASE_OUT,
  WAVE_INPUT_17,
} from '../../../shared/motion/nativeMotion';
import { bundledImageSource } from '../../../shared/services/bundledImages';
import { colors, fonts, radii } from '../../../shared/theme';
import type { FlowMode } from '../../../shared/types';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { CachedInsetRelief, CachedOutsetShadow, LIQUID_SHADOWS } from '../../../shared/ui/CachedRelief';
import { ComicBackdrop } from '../../../shared/ui/ComicBackdrop';
import { Enter } from '../../../shared/ui/Enter';
import { IconButton } from '../../../shared/ui/IconButton';
import { Mascot, type MascotPose } from '../../../shared/ui/Mascot';
import { MiniGlyph } from '../../../shared/ui/MiniGlyph';
import { PlayfulLoader } from '../../../shared/ui/PlayfulLoader';
import { PressableScale } from '../../../shared/ui/PressableScale';
import { CHECK_HERO_GRADIENT, MissionCardBackdrop, type MissionCardTone, ROYAL_HERO_GRADIENT, RoyalHeroCanopyBackdrop, StudioCardBackdrop } from '../../../shared/ui/RoyalHeroCanopyBackdrop';
import { SegmentedToggle, type SegmentedOption } from '../../../shared/ui/SegmentedToggle';
import { SpeechBubble, type SpeechBubbleTone } from '../../../shared/ui/SpeechBubble';
import { SpotlightAura, type SpotlightAuraTone } from '../../../shared/ui/SpotlightAura';
import { Text } from '../../../shared/ui/Typography';
import { ComicClockIcon, HomeResetPillNote } from '../../access/components/QuotaResetTimer';
import type { AllowancePresentation } from '../../access/utils/commercialPresentation';
import type { ExamSimulationScope } from '../../exams/types';
import { HomeMotionReadyContext } from '../context/HomeMotionContext';

export type HomePausedExamBanner = {
  variantId: string;
  scope: ExamSimulationScope;
  guideTitle: string;
  scopeTitle: string;
  answered: number;
  total: number;
  remaining: string;
};

type Props = {
  mode: FlowMode;
  focused?: boolean;
  pending: boolean;
  pendingKind?: 'photo' | 'written' | null;
  galleryBusy: boolean;
  galleryError: string | null;
  allowance: AllowancePresentation;
  resetAt?: string | null;
  remaining?: number;
  limit?: number;
  premiumActive?: boolean;
  latestLessonTitle?: string | null;
  savedLessonsCount?: number;
  studyTrackLabel?: string;
  studyTrackChosen?: boolean;
  wrongCount?: number;
  pausedExam?: HomePausedExamBanner | null;
  showGuide?: boolean;
  embedded?: boolean;
  animateSkyDome?: boolean;
  splashCurtain?: boolean;
  fromOnboardingCurtain?: boolean;
  bottomClearance?: number;
  onDismissGuide?: () => void;
  onClearGalleryError?: () => void;
  onDiscardPending?: () => void;
  onMode: (mode: FlowMode) => void;
  onCapture: () => void;
  onGallery: () => void;
  onMath: () => void;
  onNotebook: () => void;
  onStudy?: () => void;
  onChooseStudyTrack?: () => void;
  onQuickPractice?: () => void;
  onResumeExam?: () => void;
  onSettings: () => void;
  onAllowance: () => void;
};

const SHADOWS = {
  headerOutset: '0 4px 8px -1px rgba(14, 4, 52, 0.24)',
  logoInset: 'inset 0 1.5px 3px rgba(255, 255, 255, 0.96), inset 0 -2px 4px rgba(34, 18, 92, 0.08)',
  trackOutset: '0 4px 8px -1px rgba(14, 4, 52, 0.20)',
  trackInset: 'inset 0 1.5px 3px rgba(255, 255, 255, 0.34), inset 0 -2px 4px rgba(16, 4, 58, 0.20)',
  allowanceInset: 'inset 0 1.5px 3px rgba(255, 255, 255, 0.98), inset 0 -2.5px 5px rgba(34, 18, 92, 0.08)',
  allowanceInsetPremium: 'inset 0 1.5px 3px rgba(255, 252, 236, 0.98), inset 0 -2.5px 5px rgba(180, 114, 0, 0.14)',
  allowanceInsetExhausted: 'inset 0 1.5px 3px rgba(255, 255, 255, 0.98), inset 0 -2.5px 5px rgba(196, 62, 52, 0.14)',
  stageOutsetSolve: '0 8px 18px -4px rgba(20, 12, 58, 0.13)',
  stageOutsetCheck: '0 8px 18px -4px rgba(132, 20, 66, 0.13)',
  stageInsetSolve: 'inset 0 1.5px 3px rgba(255, 255, 255, 0.98), inset 0 -3px 6px rgba(34, 18, 92, 0.04)',
  stageInsetCheck: 'inset 0 1.5px 3px rgba(255, 255, 255, 0.98), inset 0 -3px 6px rgba(148, 22, 72, 0.05)',
  lensOutsetSolve: '0 5px 12px -2px rgba(56, 16, 172, 0.28)',
  lensOutsetCheck: '0 5px 12px -2px rgba(148, 20, 72, 0.28)',
  lensInset: 'inset 0 2.5px 5px rgba(255, 255, 255, 0.36), inset 0 -4px 8px rgba(16, 4, 58, 0.36)',
  ctaOutset: '0 6px 13px -2px rgba(182, 110, 0, 0.32)',
  ctaInset: 'inset 0 2.5px 5px rgba(255, 252, 232, 0.86), inset 0 -4px 8px rgba(168, 92, 0, 0.28)',
  questOutset: '0 4px 10px -2px rgba(20, 12, 58, 0.08)',
  questInset: 'inset 0 1.5px 2.5px rgba(255, 255, 255, 0.98), inset 0 -2px 4px rgba(34, 18, 92, 0.03)',
} as const;

const modeOptions: readonly [SegmentedOption<FlowMode>, SegmentedOption<FlowMode>] = [
  {
    value: 'solve',
    label: 'Rezolvă',
    subtitle: 'Explică pas cu pas',
    icon: 'scan',
    activeFill: colors.violet,
    activeGradient: ['#7A42FF', '#581EE6', '#3D10B2'],
    activeText: colors.paper,
    dotFill: colors.gold,
    dotText: colors.ink,
  },
  {
    value: 'check',
    label: 'Verifică',
    subtitle: 'Enunț + rezolvare',
    icon: 'verify',
    activeFill: '#C22060',
    activeGradient: ['#DA3170', '#B61B58', '#8A1044'],
    activeText: colors.paper,
    dotFill: colors.gold,
    dotText: colors.ink,
  },
];

type TutorMessage = {
  title: string;
  body: string;
  compactBody: string;
  pose: MascotPose;
  tone: SpeechBubbleTone;
};

const LAST_PROBLEM_MESSAGE: TutorMessage = {
  title: 'Ultima problemă pe azi!',
  body: 'Alege una bună — revin la 00:00.',
  compactBody: 'Ultima pe azi — revin la 00:00.',
  pose: 'point',
  tone: 'peachSoft',
};

const SOLVE_CHEER_MESSAGES: readonly TutorMessage[] = [
  { title: 'Hai că poți!', body: 'Fiecare problemă devine clară pas cu pas.', compactBody: 'Clar, pas cu pas.', pose: 'cheer', tone: 'limeSoft' },
  { title: 'E mai simplu decât pare!', body: 'Fă o poză sau scrie enunțul direct.', compactBody: 'Fă o poză sau scrie enunțul.', pose: 'point', tone: 'limeSoft' },
  { title: 'Sunt aici cu tine!', body: 'Îți explic pe înțeles, fără grabă.', compactBody: 'Îți explic simplu, fără grabă.', pose: 'wave', tone: 'paper' },
  { title: 'Nivel de campion!', body: 'Un exercițiu pe zi face diferența.', compactBody: 'Un exercițiu pe zi contează.', pose: 'cheer', tone: 'limeSoft' },
];

const CHECK_CHEER_MESSAGES: readonly TutorMessage[] = [
  { title: 'Bravo că încerci întâi!', body: 'Așa înveți cel mai repede la mate.', compactBody: 'Așa înveți cel mai repede.', pose: 'cheer', tone: 'limeSoft' },
  { title: 'Verificăm fără stres!', body: 'Prinde enunțul și pașii tăi — vezi ce e bine.', compactBody: 'Enunțul și pașii tăi în cadru.', pose: 'point', tone: 'peachSoft' },
  { title: 'Fiecare pas contează!', body: 'Prinde enunțul și rezolvarea ta în cadru.', compactBody: 'Prinde enunțul și rezolvarea.', pose: 'wave', tone: 'peachSoft' },
];

const EXHAUSTED_FREE_MESSAGES: readonly TutorMessage[] = [
  { title: 'Super treabă azi!', body: 'Problemele revin automat la 00:00.', compactBody: 'Revin automat la 00:00.', pose: 'wave', tone: 'peachSoft' },
  { title: 'Caietul e mereu liber!', body: 'Recitește lecțiile salvate și offline.', compactBody: 'Lecțiile tale merg și offline.', pose: 'point', tone: 'limeSoft' },
  { title: 'Vrei mai multă practică?', body: 'Atinge cronometrul pentru Pro sau Max.', compactBody: 'Atinge sus pentru Pro & Max.', pose: 'cheer', tone: 'violetSoft' },
  { title: 'Pauză binemeritată!', body: 'Sus vezi exact cât mai e până la 00:00.', compactBody: 'Cronometrul arată timpul rămas.', pose: 'thinking', tone: 'peachSoft' },
];

const EXHAUSTED_PREMIUM_MESSAGES: readonly TutorMessage[] = [
  { title: 'Super ritm azi!', body: 'Toate problemele revin la 00:00.', compactBody: 'Revin automat la 00:00.', pose: 'wave', tone: 'limeSoft' },
  { title: 'Caietul e mereu liber!', body: 'Recitește lecțiile salvate și offline.', compactBody: 'Lecțiile tale merg și offline.', pose: 'point', tone: 'limeSoft' },
  { title: 'Pauză binemeritată!', body: 'Sus vezi exact cât mai e până la 00:00.', compactBody: 'Cronometrul arată timpul rămas.', pose: 'thinking', tone: 'peachSoft' },
];

const PENDING_MESSAGES: readonly TutorMessage[] = [
  { title: 'Aproape gata!', body: 'Apasă „Revino la analiză” să vezi starea.', compactBody: 'Apasă „Revino la analiză”.', pose: 'point', tone: 'limeSoft' },
  { title: 'Nu pierzi nimic!', body: 'Între timp poți răsfoi liniștit Caietul.', compactBody: 'Poți răsfoi Caietul între timp.', pose: 'wave', tone: 'limeSoft' },
];

const WAVE_INPUT = WAVE_INPUT_17;
const COS_PING_PONG = cosinePingPongRange(-1, 1);
const COS_PULSE = cosinePulseRange(0, 1);

function solveGreeting(hour: number): string {
  if (hour >= 6 && hour < 12) return 'Bună dimineața!';
  if (hour >= 18 && hour < 23) return 'Lucrăm ceva azi?';
  return 'Salut! Ce rezolvăm?';
}

export const HomeSurface = memo(function HomeSurface({
  mode,
  focused = true,
  pending,
  pendingKind = null,
  galleryBusy,
  galleryError,
  allowance,
  resetAt = null,
  remaining,
  limit,
  premiumActive = false,
  latestLessonTitle = null,
  savedLessonsCount = 0,
  studyTrackLabel,
  studyTrackChosen = true,
  wrongCount = 0,
  pausedExam = null,
  showGuide = false,
  embedded = false,
  animateSkyDome = true,
  splashCurtain = false,
  fromOnboardingCurtain = false,
  bottomClearance = 8,
  onDismissGuide,
  onClearGalleryError,
  onDiscardPending,
  onMode,
  onCapture,
  onGallery,
  onMath,
  onNotebook,
  onStudy,
  onChooseStudyTrack,
  onQuickPractice,
  onResumeExam,
  onSettings,
  onAllowance,
}: Props) {
  const frame = useSafeAreaFrame();
  const { contentWidth, fontScale, isNarrow, isVeryNarrow } = useResponsiveLayout(frame);
  const insets = useSafeAreaInsets();
  const hero = computeHeroGeometry({
    width: frame.width,
    height: frame.height,
    topInset: insets.top,
    fontScale,
  });
  const compact = hero.compact;
  const reducedMotion = useReducedMotion();
  const motionReady = useContext(HomeMotionReadyContext);
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  const [ambientReady, setAmbientReady] = useState(false);
  const [cheer, setCheer] = useState<{ index: number; scope: string } | null>(null);
  const [mascotNudge, setMascotNudge] = useState(0);
  const cheerTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const previousStageSig = useRef(`${mode}:${pending}`);
  const previousTrackSig = useRef(`${studyTrackChosen}:${studyTrackLabel}`);
  const previousQuestSig = useRef(`${Boolean(pausedExam)}:${!studyTrackChosen}:${wrongCount > 0}`);
  const skyDomePlayed = useRef(reducedMotion || !animateSkyDome);
  const useFullSplashCurtain = splashCurtain && !reducedMotion && !animateSkyDome;
  const isPostOnboarding = animateSkyDome && !useFullSplashCurtain;
  const [curtainSettled, setCurtainSettled] = useState(!useFullSplashCurtain);
  const splashCurtainPlayed = useRef(!useFullSplashCurtain);
  const splashCurtainStarted = useRef(false);
  const initialRevealSettled = useRef(false);

  const isSolve = mode === 'solve';
  const hasPendingAnalysis = pending;
  const isOfflineAllowance = allowance.note === 'OFFLINE';
  const quotaExhausted = remaining !== undefined && remaining <= 0;
  const lastProblemLeft = !hasPendingAnalysis && !quotaExhausted && remaining === 1;
  const showPillResetTimer = Boolean(resetAt) && remaining !== undefined && limit !== undefined && remaining < limit;
  const energyRatio = remaining !== undefined && limit !== undefined && limit > 0
    ? Math.max(0, Math.min(1, remaining / limit))
    : null;
  const cheerScope = `${mode}:${hasPendingAnalysis}:${quotaExhausted}:${premiumActive}:${lastProblemLeft}:${galleryError ?? ''}`;
  const baseCheerPool: readonly TutorMessage[] = hasPendingAnalysis
    ? PENDING_MESSAGES
    : quotaExhausted
      ? (premiumActive ? EXHAUSTED_PREMIUM_MESSAGES : EXHAUSTED_FREE_MESSAGES)
      : isSolve
        ? SOLVE_CHEER_MESSAGES
        : CHECK_CHEER_MESSAGES;
  const cheerPool: readonly TutorMessage[] = lastProblemLeft
    ? [LAST_PROBLEM_MESSAGE, ...baseCheerPool]
    : baseCheerPool;
  const cheerIndex = cheer && cheer.scope === cheerScope ? cheer.index % cheerPool.length : null;
  const motionActive = motionReady && focused && foreground && !reducedMotion;

  const skyDomeEnter = useRef(new Animated.Value(reducedMotion || !animateSkyDome ? 1 : 0)).current;
  const splashCurtainProgress = useRef(new Animated.Value(useFullSplashCurtain ? 0 : 1)).current;
  const stagePop = useRef(new Animated.Value(1)).current;
  const medallionPop = useRef(new Animated.Value(1)).current;
  const trackPillPop = useRef(new Animated.Value(1)).current;
  const questPop = useRef(new Animated.Value(1)).current;
  const modeBlend = useRef(new Animated.Value(isSolve ? 0 : 1)).current;
  const beamProgress = useRef(new Animated.Value(0)).current;
  const beamVisible = useRef(new Animated.Value(0)).current;
  const sparkPulse = useRef(new Animated.Value(0)).current;
  const arrowNudge = useRef(new Animated.Value(0)).current;
  const ctaSheen = useRef(new Animated.Value(0)).current;
  const tapSpark = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => setForeground(state === 'active'));
    return () => subscription.remove();
  }, []);

  useEffect(() => () => {
    if (cheerTimer.current) clearTimeout(cheerTimer.current);
  }, []);

  useEffect(() => {
    if (cheerTimer.current) {
      clearTimeout(cheerTimer.current);
      cheerTimer.current = null;
    }
  }, [cheerScope]);

  // Smoothly unfurl the curved Royal-Violet/Coral sky canopy with unhurried splash-like ease.
  useEffect(() => {
    if (reducedMotion || !animateSkyDome) {
      skyDomeEnter.stopAnimation();
      skyDomeEnter.setValue(1);
      skyDomePlayed.current = true;
      return undefined;
    }
    if (!motionReady) {
      if (!skyDomePlayed.current) skyDomeEnter.setValue(0);
      return undefined;
    }
    if (skyDomePlayed.current) {
      skyDomeEnter.setValue(1);
      return undefined;
    }
    skyDomePlayed.current = true;

    let anim: Animated.CompositeAnimation | undefined;
    const frame = requestAnimationFrame(() => {
      anim = Animated.timing(skyDomeEnter, {
        toValue: 1,
        duration: isPostOnboarding ? 420 : 580,
        easing: SILKY_EASE_OUT,
        useNativeDriver: true,
      });
      anim.start();
    });
    const watchdog = setTimeout(() => {
      skyDomeEnter.stopAnimation();
      skyDomeEnter.setValue(1);
    }, isPostOnboarding ? 660 : 820);

    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(watchdog);
      anim?.stop();
      skyDomeEnter.stopAnimation();
    };
  }, [animateSkyDome, isPostOnboarding, motionReady, reducedMotion, skyDomeEnter]);

  // Retract the single continuous full-screen Royal-Violet curtain smoothly into skyDomeHeight
  // right behind Home live header & Mascot (zero double curtain, zero horizontal seam).
  useEffect(() => {
    if (!useFullSplashCurtain) {
      splashCurtainProgress.stopAnimation();
      splashCurtainProgress.setValue(1);
      splashCurtainPlayed.current = true;
      setCurtainSettled(true);
      return undefined;
    }
    if (!motionReady) {
      if (!splashCurtainStarted.current) {
        splashCurtainPlayed.current = false;
        splashCurtainProgress.setValue(0);
        setCurtainSettled(false);
      }
      return undefined;
    }
    if (splashCurtainStarted.current) {
      splashCurtainProgress.setValue(1);
      setCurtainSettled(true);
      return undefined;
    }
    splashCurtainStarted.current = true;
    splashCurtainPlayed.current = true;
    setCurtainSettled(false);

    const curtainDelay = 160;
    let anim: Animated.CompositeAnimation | undefined;
    const frameId = requestAnimationFrame(() => {
      anim = Animated.timing(splashCurtainProgress, {
        toValue: 1,
        duration: 920,
        delay: curtainDelay,
        easing: Easing.bezier(0.42, 0, 0.22, 1),
        useNativeDriver: true,
      });
      anim.start();
    });
    const settleTimer = setTimeout(() => {
      splashCurtainProgress.stopAnimation();
      splashCurtainProgress.setValue(1);
      setCurtainSettled(true);
    }, curtainDelay + 1_160);

    return () => {
      cancelAnimationFrame(frameId);
      clearTimeout(settleTimer);
      anim?.stop();
      splashCurtainProgress.stopAnimation();
    };
  }, [motionReady, splashCurtainProgress, useFullSplashCurtain]);

  // Gate all self-running Home ambient loops strictly AFTER the unhurried entrance lands
  // so cold-start and post-onboarding reveals run at an uninterrupted 60/120fps.
  useEffect(() => {
    if (!motionActive) {
      setAmbientReady(false);
      return undefined;
    }
    const wakeDelay = initialRevealSettled.current
      ? 180
      : (isPostOnboarding ? 760 : (fromOnboardingCurtain ? 320 : 1_540));
    const wakeTimer = setTimeout(() => {
      initialRevealSettled.current = true;
      setAmbientReady(true);
    }, wakeDelay);
    return () => clearTimeout(wakeTimer);
  }, [fromOnboardingCurtain, isPostOnboarding, motionActive]);

  // Ambient studio loops execute via pure single-timing native _startNativeLoop(-1)
  // on Android RenderThread with zero JS callbacks, waking smoothly in Wave B after the owl.
  useEffect(() => {
    if (!ambientReady) {
      beamProgress.stopAnimation();
      beamVisible.stopAnimation();
      sparkPulse.stopAnimation();
      arrowNudge.stopAnimation();
      ctaSheen.stopAnimation();
      beamVisible.setValue(0);
      return undefined;
    }

    const loops: Animated.CompositeAnimation[] = [];
    let fadeAnim: Animated.CompositeAnimation | undefined;
    const startNativeLoop = (value: Animated.Value, duration: number) => {
      const loop = createNativeLoop(value, duration);
      loops.push(loop);
      loop.start();
    };

    const startTimer = setTimeout(() => {
      startNativeLoop(beamProgress, hasPendingAnalysis ? 2_600 : 3_400);
      startNativeLoop(sparkPulse, hasPendingAnalysis ? 2_200 : 2_800);
      startNativeLoop(arrowNudge, 1_900);
      startNativeLoop(ctaSheen, 3_600);
      fadeAnim = Animated.timing(beamVisible, {
        toValue: 0.96,
        duration: 320,
        easing: SILKY_EASE_OUT,
        useNativeDriver: true,
      });
      fadeAnim.start();
    }, 200);

    return () => {
      clearTimeout(startTimer);
      fadeAnim?.stop();
      loops.forEach((loop) => loop.stop());
      beamProgress.stopAnimation();
      beamVisible.stopAnimation();
      sparkPulse.stopAnimation();
      arrowNudge.stopAnimation();
      ctaSheen.stopAnimation();
    };
  }, [ambientReady, arrowNudge, beamProgress, beamVisible, ctaSheen, hasPendingAnalysis, sparkPulse]);

  useEffect(() => {
    const targetBlend = isSolve ? 0 : 1;
    const anims: Animated.CompositeAnimation[] = [];
    if (reducedMotion || !motionReady || !focused) {
      modeBlend.stopAnimation();
      modeBlend.setValue(targetBlend);
    } else {
      const blendAnim = Animated.timing(modeBlend, {
        toValue: targetBlend,
        duration: 320,
        easing: SILKY_EASE_OUT,
        useNativeDriver: true,
      });
      anims.push(blendAnim);
      blendAnim.start();
    }

    const stageSig = `${mode}:${hasPendingAnalysis}`;
    if (previousStageSig.current === stageSig) {
      return () => anims.forEach((anim) => anim.stop());
    }
    previousStageSig.current = stageSig;
    if (reducedMotion || !motionReady || !focused) {
      stagePop.stopAnimation();
      medallionPop.stopAnimation();
      stagePop.setValue(1);
      medallionPop.setValue(1);
      return () => anims.forEach((anim) => anim.stop());
    }
    stagePop.setValue(0.985);
    medallionPop.setValue(0.9);
    const stageAnim = Animated.spring(stagePop, {
      toValue: 1,
      tension: 220,
      friction: 20,
      useNativeDriver: true,
    });
    const medallionAnim = Animated.spring(medallionPop, {
      toValue: 1,
      tension: 200,
      friction: 16,
      useNativeDriver: true,
    });
    anims.push(stageAnim, medallionAnim);
    stageAnim.start();
    medallionAnim.start();

    return () => anims.forEach((anim) => anim.stop());
  }, [focused, hasPendingAnalysis, isSolve, medallionPop, mode, modeBlend, motionReady, reducedMotion, stagePop]);

  useEffect(() => {
    const sig = `${studyTrackChosen}:${studyTrackLabel}`;
    if (previousTrackSig.current === sig) return undefined;
    previousTrackSig.current = sig;
    if (reducedMotion || !motionReady || !focused) {
      trackPillPop.setValue(1);
      return undefined;
    }
    trackPillPop.stopAnimation();
    trackPillPop.setValue(0.88);
    const anim = Animated.spring(trackPillPop, {
      toValue: 1,
      tension: 260,
      friction: 18,
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [focused, motionReady, reducedMotion, studyTrackChosen, studyTrackLabel, trackPillPop]);

  useEffect(() => {
    const sig = `${Boolean(pausedExam)}:${!studyTrackChosen}:${wrongCount > 0}`;
    if (previousQuestSig.current === sig) return undefined;
    previousQuestSig.current = sig;
    if (reducedMotion || !motionReady || !focused) {
      questPop.setValue(1);
      return undefined;
    }
    questPop.stopAnimation();
    questPop.setValue(0.96);
    const anim = Animated.spring(questPop, {
      toValue: 1,
      tension: 240,
      friction: 20,
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [focused, motionReady, pausedExam, questPop, reducedMotion, studyTrackChosen, wrongCount]);

  const cycleEncouragement = () => {
    if (!reducedMotion) {
      tapSpark.stopAnimation();
      tapSpark.setValue(0);
      Animated.timing(tapSpark, {
        toValue: 1,
        duration: 540,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
    }
    if (galleryError) {
      onClearGalleryError?.();
      setCheer(null);
      return;
    }
    if (cheerTimer.current) clearTimeout(cheerTimer.current);
    setCheer((current) => {
      const nextIndex = current && current.scope === cheerScope
        ? (current.index + 1) % cheerPool.length
        : 0;
      return { index: nextIndex, scope: cheerScope };
    });
    cheerTimer.current = setTimeout(() => setCheer(null), 4200);
  };

  const triggerTutorFromHeader = () => {
    setMascotNudge((value) => value + 1);
    cycleEncouragement();
  };

  const skyDomeHeight = hero.homeCanopyHeight;
  const fullCurtainHeight = Math.round(hero.height + hero.canopyRadius + 6);
  const fullCurtainRetractY = -Math.max(100, fullCurtainHeight - skyDomeHeight);
  const skyGradientEndY = Math.max(0.15, Math.min(1, skyDomeHeight / Math.max(1, fullCurtainHeight)));
  const isFullCurtainActive = useFullSplashCurtain && !curtainSettled;

  // Permanent skyDome transform (used ONLY for post-onboarding unfurl; untouched on cold splash launch).
  const skyDomeAnimatedStyle = useMemo(() => ({
    opacity: skyDomeEnter.interpolate({
      inputRange: [0, 0.45, 1],
      outputRange: [0, 1, 1],
      extrapolate: 'clamp',
    }),
    transform: [
      {
        translateY: skyDomeEnter.interpolate({
          inputRange: [0, 1],
          outputRange: [-60, 0],
          extrapolate: 'clamp',
        }),
      },
    ],
  }), [skyDomeEnter]);

  // Outer rounded curtain clip slides smoothly up from full-screen to skyDomeHeight.
  const fullCurtainOuterStyle = useMemo(() => ({
    transform: [
      {
        translateY: splashCurtainProgress.interpolate({
          inputRange: [0, 1],
          outputRange: [0, fullCurtainRetractY],
          extrapolate: 'clamp',
        }),
      },
    ],
  }), [fullCurtainRetractY, splashCurtainProgress]);

  // Inner stage counter-translates by exact (-translateY) so the gradient & grid stay pinned
  // at screen y = 0 throughout retraction — ZERO internal horizontal seam, ZERO double curtain!
  const fullCurtainInnerStyle = useMemo(() => ({
    transform: [
      {
        translateY: splashCurtainProgress.interpolate({
          inputRange: [0, 1],
          outputRange: [0, -fullCurtainRetractY],
          extrapolate: 'clamp',
        }),
      },
    ],
  }), [fullCurtainRetractY, splashCurtainProgress]);

  // Full-height Splash gradient softly cross-fades out into the clamped destination gradient pinned at y = 0.
  const curtainSplashBlendStyle = useMemo(() => ({
    opacity: splashCurtainProgress.interpolate({
      inputRange: [0, 0.82, 1],
      outputRange: [1, 0, 0],
      extrapolate: 'clamp',
    }),
  }), [splashCurtainProgress]);

  // Corner glints & settled canopy grid fade in only on the final ~15px velvet settle onto skyDomeHeight
  // so no clipped box edge can ever appear mid-curtain at y = skyDomeHeight.
  const curtainSettledGridStyle = useMemo(() => ({
    opacity: splashCurtainProgress.interpolate({
      inputRange: [0, 0.84, 1],
      outputRange: [0, 0, 1],
      extrapolate: 'clamp',
    }),
  }), [splashCurtainProgress]);

  const stageAnimated = useMemo(() => ({
    transform: [{ scale: stagePop }],
  }), [stagePop]);

  const checkGradientStyle = useMemo(() => ({
    opacity: modeBlend,
  }), [modeBlend]);

  const medallionAnimated = useMemo(() => ({
    transform: [{ scale: medallionPop }],
  }), [medallionPop]);

  const beamRange = compact ? 22 : isVeryNarrow ? 29 : 34;
  const beamTranslateY = useMemo(
    () => beamProgress.interpolate({
      inputRange: WAVE_INPUT,
      outputRange: COS_PING_PONG.map((value) => value * beamRange),
    }),
    [beamProgress, beamRange],
  );
  const beamStyle = useMemo(() => ({
    opacity: beamVisible,
    transform: [{ translateY: beamTranslateY }],
  }), [beamTranslateY, beamVisible]);

  const sparkStyle = useMemo(() => ({
    opacity: sparkPulse.interpolate({
      inputRange: WAVE_INPUT,
      outputRange: COS_PULSE.map((value) => 0.72 + value * 0.28),
    }),
    transform: [
      {
        scale: sparkPulse.interpolate({
          inputRange: WAVE_INPUT,
          outputRange: COS_PULSE.map((value) => 0.92 + value * 0.18),
        }),
      },
      {
        rotate: sparkPulse.interpolate({
          inputRange: WAVE_INPUT,
          outputRange: COS_PULSE.map((value) => `${(-8 + value * 16).toFixed(2)}deg`),
        }),
      },
    ],
  }), [sparkPulse]);

  const lensHaloStyle = useMemo(() => ({
    opacity: sparkPulse.interpolate({
      inputRange: WAVE_INPUT,
      outputRange: COS_PULSE.map((value) => 0.24 + value * 0.36),
    }),
    transform: [
      {
        scale: sparkPulse.interpolate({
          inputRange: WAVE_INPUT,
          outputRange: COS_PULSE.map((value) => 0.96 + value * 0.08),
        }),
      },
    ],
  }), [sparkPulse]);

  const arrowStyle = useMemo(() => ({
    transform: [
      {
        translateX: arrowNudge.interpolate({
          inputRange: WAVE_INPUT,
          outputRange: COS_PULSE.map((value) => value * 3.5),
        }),
      },
    ],
  }), [arrowNudge]);

  const ctaSheenEndX = Math.round(contentWidth + 60);
  const ctaSheenStyle = useMemo(() => ({
    opacity: ctaSheen.interpolate({
      inputRange: [0, 0.1, 0.14, 0.3, 0.34, 1],
      outputRange: [0, 0, 0.46, 0.46, 0, 0],
      extrapolate: 'clamp',
    }),
    transform: [
      {
        translateX: ctaSheen.interpolate({
          inputRange: [0, 0.1, 0.34, 1],
          outputRange: [-90, -90, ctaSheenEndX, ctaSheenEndX],
        }),
      },
      { skewX: '-22deg' },
    ],
  }), [ctaSheen, ctaSheenEndX]);

  const { sparkTopStyle, sparkRightStyle, sparkLeftStyle } = useMemo(() => {
    const arcOpacity = tapSpark.interpolate({
      inputRange: [0, 0.22, 0.5, 0.78, 1],
      outputRange: [0, 0.78, 1, 0.78, 0],
      extrapolate: 'clamp',
    });
    return {
      sparkTopStyle: {
        opacity: arcOpacity,
        transform: [
          { translateX: tapSpark.interpolate({ inputRange: [0, 1], outputRange: [0, -14] }) },
          { translateY: tapSpark.interpolate({ inputRange: [0, 1], outputRange: [0, -22] }) },
          { scale: tapSpark.interpolate({ inputRange: [0, 1], outputRange: [0.5, 1.25] }) },
          { rotate: tapSpark.interpolate({ inputRange: [0, 1], outputRange: ['-16deg', '18deg'] }) },
        ],
      },
      sparkRightStyle: {
        opacity: arcOpacity,
        transform: [
          { translateX: tapSpark.interpolate({ inputRange: [0, 1], outputRange: [0, 20] }) },
          { translateY: tapSpark.interpolate({ inputRange: [0, 1], outputRange: [0, -16] }) },
          { scale: tapSpark.interpolate({ inputRange: [0, 1], outputRange: [0.45, 1.2] }) },
          { rotate: tapSpark.interpolate({ inputRange: [0, 1], outputRange: ['18deg', '-18deg'] }) },
        ],
      },
      sparkLeftStyle: {
        opacity: arcOpacity,
        transform: [
          { translateX: tapSpark.interpolate({ inputRange: [0, 1], outputRange: [0, -22] }) },
          { translateY: tapSpark.interpolate({ inputRange: [0, 1], outputRange: [0, 6] }) },
          { scale: tapSpark.interpolate({ inputRange: [0, 1], outputRange: [0.45, 1.15] }) },
          { rotate: tapSpark.interpolate({ inputRange: [0, 1], outputRange: ['-10deg', '18deg'] }) },
        ],
      },
    };
  }, [tapSpark]);

  const activeCheer = !galleryError && cheerIndex !== null
    ? cheerPool[cheerIndex]
    : null;

  const mascotPose: MascotPose = galleryError
    ? 'oops'
    : activeCheer
      ? activeCheer.pose
      : hasPendingAnalysis
        ? 'thinking'
        : quotaExhausted
          ? 'cheer'
          : isSolve
            ? 'wave'
            : 'point';

  const bubbleTone: SpeechBubbleTone = galleryError
    ? 'roseSoft'
    : activeCheer
      ? activeCheer.tone
      : hasPendingAnalysis
        ? 'limeSoft'
        : quotaExhausted
          ? 'peachSoft'
          : isSolve
            ? 'paper'
            : 'peachSoft';

  const auraTone: SpotlightAuraTone = galleryError ? 'rose' : 'onViolet';

  const greetingTitle = galleryError
    ? 'Hopa! Încearcă alta.'
    : activeCheer
      ? activeCheer.title
      : hasPendingAnalysis
        ? 'Încă lucrez la ea!'
        : quotaExhausted
          ? 'Ai terminat pe azi!'
          : isSolve
            ? solveGreeting(new Date().getHours())
            : 'Hai să verificăm!';

  const isWrittenPending = hasPendingAnalysis && pendingKind === 'written';
  const fullGreetingBody = galleryError
    ?? activeCheer?.body
    ?? (hasPendingAnalysis
      ? (isWrittenPending ? 'Exercițiul scris și progresul sunt păstrate.' : 'Fotografia și progresul sunt păstrate.')
      : quotaExhausted
        ? 'Revin la 00:00. Offline merge mereu.'
        : isSolve
          ? 'Poză sau scrie enunțul — îți explic pas cu pas.'
          : 'Prinde enunțul și pașii tăi — îți verific rezolvarea.');

  const compactGreetingBody = galleryError
    ?? activeCheer?.compactBody
    ?? (hasPendingAnalysis
      ? 'Progresul tău este păstrat.'
      : quotaExhausted
        ? 'Revin la 00:00. Offline e liber.'
        : isSolve
          ? 'Poză sau scrie enunțul.'
          : 'Prinde enunțul și pașii tăi.');

  const greetingBody = compact ? compactGreetingBody : fullGreetingBody;

  const mascotSize = hero.homeMascotSize;
  const spotlightSize = hero.homeSpotlightSize;
  const isCheckTheme = !isSolve;
  const cornerColor = isCheckTheme ? colors.gold : colors.lime;
  const energyPercent = energyRatio !== null
    ? `${Math.round((energyRatio > 0 ? Math.max(0.08, energyRatio) : 0) * 100)}%` as `${number}%`
    : null;
  const savedCountLabel = savedLessonsCount > 0
    ? `${savedLessonsCount} ${savedLessonsCount === 1 ? 'lecție' : 'lecții'}`
    : null;
  const hasPausedExam = Boolean(pausedExam && onResumeExam);
  const showTrackSetupBanner = !hasPausedExam && !studyTrackChosen && wrongCount === 0 && !hasPendingAnalysis && Boolean(onChooseStudyTrack || onStudy);
  const questTone: MissionCardTone = hasPausedExam
    ? 'exam'
    : showTrackSetupBanner
      ? 'setup'
      : wrongCount > 0
        ? 'mistakes'
        : 'quiz';
  const trackPillLabel = !studyTrackChosen
    ? 'Alege clasa'
    : (studyTrackLabel || 'Clasa ta');
  const handleTrackPillPress = onChooseStudyTrack ?? onStudy ?? triggerTutorFromHeader;

  return (
    <View style={[styles.safe, embedded && styles.safeEmbedded]}>
      {!embedded ? <ComicBackdrop /> : null}
      <View style={styles.homeScene}>
        <View
          style={[
            styles.page,
            compact && styles.pageCompact,
            {
              width: contentWidth,
              paddingTop: insets.top + (compact ? 2 : 4),
              paddingBottom: embedded ? bottomClearance : 22,
            },
          ]}
        >
          <View style={[styles.header, compact && styles.headerCompact]}>
            <View style={[styles.brandRow, isVeryNarrow && styles.brandRowNarrow]}>
              <Enter
                ready={motionReady}
                preRasterize={useFullSplashCurtain}
                delay={fromOnboardingCurtain ? 280 : isPostOnboarding ? 30 : 980}
                duration={fromOnboardingCurtain ? 480 : isPostOnboarding ? 340 : 100}
                distance={fromOnboardingCurtain ? -14 : isPostOnboarding ? -10 : 0}
                scaleFrom={fromOnboardingCurtain ? 0.86 : isPostOnboarding ? 0.88 : 1}
              >
                <PressableScale
                  accessibilityRole="button"
                  accessibilityLabel="Profu’ de mate"
                  pressedScale={0.92}
                  haptic="selection"
                  onPress={triggerTutorFromHeader}
                  backdrop={(
                    <CachedOutsetShadow
                      borderRadius={compact || isVeryNarrow ? 17.5 : 22}
                      shadow={SHADOWS.headerOutset}
                      padTop={12}
                      padX={16}
                      padBottom={20}
                    />
                  )}
                  style={styles.logoShadow}
                  contentStyle={[styles.logo, (compact || isVeryNarrow) && styles.logoCompact]}
                >
                  <CachedInsetRelief
                    borderRadius={compact || isVeryNarrow ? 17.5 : 22}
                    shadow={SHADOWS.logoInset}
                    zIndex={1}
                  />
                  <Image
                    accessible={false}
                    source={bundledImageSource(require('../../../../assets/brand/profu_mark_v2.png'))}
                    resizeMode="contain"
                    fadeDuration={0}
                    style={[styles.logoImage, (compact || isVeryNarrow) && styles.logoImageCompact]}
                  />
                </PressableScale>
              </Enter>
              <Enter
                ready={motionReady}
                preRasterize={useFullSplashCurtain}
                delay={isPostOnboarding ? 60 : 340}
                duration={isPostOnboarding ? 360 : 500}
                distance={-14}
                scaleFrom={0.9}
                style={styles.trackPillEnter}
              >
                <Animated.View style={{ transform: [{ scale: trackPillPop }] }}>
                <PressableScale
                  accessibilityRole="button"
                  accessibilityLabel={
                    !studyTrackChosen
                      ? 'Alege clasa sau examenul pentru a personaliza aplicația'
                      : studyTrackLabel
                        ? `Nivel activ: ${studyTrackLabel}. Schimbă nivelul`
                        : 'Deschide nivelul de studiu'
                  }
                  pressedScale={0.95}
                  haptic="selection"
                  onPress={handleTrackPillPress}
                  backdrop={(
                    <CachedOutsetShadow
                      borderRadius={radii.pill}
                      shadow={SHADOWS.trackOutset}
                      padTop={12}
                      padX={16}
                      padBottom={20}
                    />
                  )}
                  style={styles.trackPillWrap}
                  contentStyle={[
                    styles.trackPill,
                    !studyTrackChosen && styles.trackPillSetup,
                    (compact || isNarrow) && styles.trackPillCompact,
                  ]}
                >
                  <LinearGradient
                    pointerEvents="none"
                    colors={
                      !studyTrackChosen
                        ? ['rgba(255, 232, 126, 0.36)', 'rgba(255, 198, 64, 0.16)']
                        : ['rgba(255, 255, 255, 0.3)', 'rgba(255, 255, 255, 0.12)']
                    }
                    start={{ x: 0.5, y: 0 }}
                    end={{ x: 0.5, y: 1 }}
                    style={styles.fill}
                  />
                  <CachedInsetRelief borderRadius={radii.pill} shadow={SHADOWS.trackInset} zIndex={1} />
                  <View
                    style={[
                      styles.trackDotHalo,
                      !studyTrackChosen && styles.trackDotHaloSetup,
                    ]}
                  >
                    <View
                      style={[
                        styles.trackPillDot,
                        !studyTrackChosen
                          ? styles.trackPillDotSetup
                          : isCheckTheme && styles.trackPillDotCheck,
                      ]}
                    />
                  </View>
                  <Text
                    maxFontSizeMultiplier={1.15}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.74}
                    style={[
                      styles.trackPillText,
                      !studyTrackChosen && styles.trackPillTextSetup,
                      (compact || isVeryNarrow) && styles.trackPillTextCompact,
                    ]}
                  >
                    {trackPillLabel}
                  </Text>
                  <View style={[styles.trackChevronOrb, !studyTrackChosen && styles.trackChevronOrbSetup]}>
                    <Text
                      accessible={false}
                      style={[styles.trackPillChevron, !studyTrackChosen && styles.trackPillChevronSetup]}
                    >
                      ▾
                    </Text>
                  </View>
                </PressableScale>
                </Animated.View>
              </Enter>
            </View>

            <Enter
              ready={motionReady}
              preRasterize={useFullSplashCurtain}
              delay={isPostOnboarding ? 90 : 420}
              duration={isPostOnboarding ? 360 : 500}
              distance={-14}
              scaleFrom={0.9}
              style={[styles.allowanceWrap, isVeryNarrow && styles.allowanceWrapNarrow]}
            >
              <PressableScale
                accessibilityRole="button"
                accessibilityLabel={allowance.accessibilityLabel}
                pressedScale={0.95}
                haptic="selection"
                onPress={onAllowance}
                backdrop={(
                  <CachedOutsetShadow
                    borderRadius={radii.pill}
                    shadow={SHADOWS.headerOutset}
                    padTop={12}
                    padX={16}
                    padBottom={20}
                  />
                )}
                style={styles.allowancePressWrap}
                contentStyle={[
                  styles.allowancePill,
                  (compact || isVeryNarrow) && styles.allowancePillCompact,
                  isOfflineAllowance && styles.allowancePillOffline,
                  !isOfflineAllowance && premiumActive && !quotaExhausted && styles.allowancePillPremium,
                  !isOfflineAllowance && quotaExhausted && styles.allowancePillExhausted,
                ]}
              >
                <LinearGradient
                  pointerEvents="none"
                  colors={
                    isOfflineAllowance
                      ? ['#F2FCFE', '#E2F6FA']
                      : quotaExhausted
                        ? ['#FFF9F6', '#FFEDE6']
                        : premiumActive
                          ? ['#FFFDF4', '#FFF3CE']
                          : ['#FFFFFF', '#F7F5FC']
                  }
                  start={{ x: 0.5, y: 0 }}
                  end={{ x: 0.5, y: 1 }}
                  style={styles.fill}
                />
                <CachedInsetRelief
                  borderRadius={radii.pill}
                  shadow={
                    quotaExhausted && !isOfflineAllowance
                      ? SHADOWS.allowanceInsetExhausted
                      : premiumActive && !isOfflineAllowance
                        ? SHADOWS.allowanceInsetPremium
                        : SHADOWS.allowanceInset
                  }
                  zIndex={1}
                />
                <View
                  style={[
                    styles.allowanceIconWell,
                    isOfflineAllowance && styles.allowanceIconWellOffline,
                    !isOfflineAllowance && premiumActive && !quotaExhausted && styles.allowanceIconWellPremium,
                    !isOfflineAllowance && quotaExhausted && styles.allowanceIconWellExhausted,
                  ]}
                >
                  {quotaExhausted && !isOfflineAllowance ? (
                    <ComicClockIcon size={13} color={colors.peachDeep} accent={colors.peach} />
                  ) : (
                    <MiniGlyph
                      name="spark"
                      size={13}
                      color={isOfflineAllowance ? '#0D6A7A' : premiumActive ? colors.goldDeep : colors.violetDeep}
                    />
                  )}
                </View>
                <View style={styles.allowanceCopy}>
                  <Text
                    maxFontSizeMultiplier={1.25}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.76}
                    style={styles.allowanceText}
                  >
                    {allowance.label.replace(/ /g, '\u00A0')}
                  </Text>
                  {showPillResetTimer ? (
                    <HomeResetPillNote
                      resetAt={resetAt}
                      exhausted={quotaExhausted}
                      active={focused}
                      fallbackNote={allowance.note}
                    />
                  ) : (
                    <Text
                      maxFontSizeMultiplier={1.2}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.76}
                      style={[styles.allowanceNote, isOfflineAllowance && styles.allowanceNoteOffline]}
                    >
                      {allowance.note.replace(/ /g, '\u00A0')}
                    </Text>
                  )}
                </View>
                {energyPercent !== null ? (
                  <View pointerEvents="none" style={styles.energyTrack}>
                    <LinearGradient
                      colors={
                        quotaExhausted
                          ? ['#F06A4A', '#CE2B68']
                          : premiumActive
                            ? ['#FFB82E', '#E8920A']
                            : ['#7A42FF', '#581EE6', '#FFB82E']
                      }
                      start={{ x: 0, y: 0 }}
                      end={{ x: 1, y: 0 }}
                      style={[styles.energyFill, { width: energyPercent }]}
                    />
                  </View>
                ) : null}
              </PressableScale>
            </Enter>

            <Enter
              ready={motionReady}
              preRasterize={useFullSplashCurtain}
              delay={isPostOnboarding ? 115 : 500}
              duration={isPostOnboarding ? 360 : 500}
              distance={-14}
              scaleFrom={0.86}
              style={styles.settingsWrap}
            >
              <IconButton
                label="Deschide setările"
                onPress={onSettings}
                size={compact || isVeryNarrow ? 38 : 42}
                backdrop={(
                  <CachedOutsetShadow
                    borderRadius={compact || isVeryNarrow ? 19 : 21}
                    shadow={SHADOWS.headerOutset}
                    padTop={12}
                    padX={16}
                    padBottom={20}
                  />
                )}
              >
                <AppIcon name="settings" size={compact || isVeryNarrow ? 25 : 28} />
              </IconButton>
            </Enter>
          </View>

          <View style={[styles.tutorRow, compact && styles.tutorRowCompact]}>
            <Enter
              ready={motionReady}
              preRasterize={useFullSplashCurtain}
              delay={isPostOnboarding ? 80 : 390}
              duration={isPostOnboarding ? 380 : 540}
              distance={16}
              scaleFrom={0.95}
              style={styles.tutorSpeechEnter}
            >
              <SpeechBubble
                variant="sky"
                title={greetingTitle}
                body={greetingBody}
                tone={bubbleTone}
                tail="none"
                compact={compact}
                messageKey={`${greetingTitle}:${greetingBody}`}
                onPress={triggerTutorFromHeader}
              />
            </Enter>
            <Enter
              ready={motionReady}
              preRasterize={useFullSplashCurtain}
              delay={isPostOnboarding ? 110 : 460}
              duration={isPostOnboarding ? 420 : 600}
              distance={26}
              scaleFrom={0.74}
              tiltFrom={9}
            >
              <View style={[styles.tutorMascotStage, { width: mascotSize + 4, height: mascotSize + 2 }]}>
                <SpotlightAura size={spotlightSize} tone={auraTone} active={ambientReady} />
                <Animated.View pointerEvents="none" style={[styles.tapSpark, styles.tapSparkTop, sparkTopStyle]}>
                  <Text accessible={false} style={styles.tapSparkGold}>✦</Text>
                </Animated.View>
                <Animated.View pointerEvents="none" style={[styles.tapSpark, styles.tapSparkRight, sparkRightStyle]}>
                  <Text accessible={false} style={styles.tapSparkWhite}>✦</Text>
                </Animated.View>
                <Animated.View pointerEvents="none" style={[styles.tapSpark, styles.tapSparkLeft, sparkLeftStyle]}>
                  <Text accessible={false} style={styles.tapSparkGold}>✦</Text>
                </Animated.View>
                <Mascot
                  pose={mascotPose}
                  size={mascotSize}
                  active={ambientReady}
                  interactive
                  nudgeSignal={mascotNudge}
                  onPress={cycleEncouragement}
                />
              </View>
            </Enter>
          </View>

          <Enter
            ready={motionReady}
            preRasterize={useFullSplashCurtain}
            delay={isPostOnboarding ? 140 : 780}
            duration={isPostOnboarding ? 380 : 500}
            distance={16}
            scaleFrom={0.94}
            style={styles.modeSwitchEnter}
          >
            <SegmentedToggle
              options={modeOptions}
              value={mode}
              onChange={onMode}
              disabled={pending || galleryBusy}
              dimWhenDisabled={false}
              compact={compact}
              style={styles.modeSwitchFloating}
            />
          </Enter>

          <Enter
            ready={motionReady}
            preRasterize={useFullSplashCurtain}
            delay={isPostOnboarding ? 170 : 640}
            duration={isPostOnboarding ? 420 : 540}
            distance={24}
            scaleFrom={0.95}
            style={styles.cameraStageEnter}
          >
            <Animated.View
              style={[
                styles.cameraStageShadow,
                stageAnimated,
              ]}
            >
              <CachedOutsetShadow
                borderRadius={30}
                shadow={isCheckTheme ? SHADOWS.stageOutsetCheck : SHADOWS.stageOutsetSolve}
                padTop={16}
                padX={20}
                padBottom={28}
              />
              <View style={[styles.cameraStage, isCheckTheme && styles.cameraStageCheck, compact && styles.cameraStageCompact]}>
                <View pointerEvents="none" style={styles.cameraStageClip}>
                  <StudioCardBackdrop checkTheme={isCheckTheme} />
                  <CachedInsetRelief
                    borderRadius={29}
                    shadow={isCheckTheme ? SHADOWS.stageInsetCheck : SHADOWS.stageInsetSolve}
                    zIndex={1}
                  />
                </View>

                {/* Clean flat editorial mode cue + framing hint (zero competing 3D pill chrome) */}
                <View style={styles.stageHudBar}>
                  <View
                    style={[
                      styles.stageEyebrowPill,
                      hasPendingAnalysis
                        ? styles.stageEyebrowPillPending
                        : isCheckTheme
                          ? styles.stageEyebrowPillCheck
                          : styles.stageEyebrowPillSolve,
                    ]}
                  >
                    <Animated.View style={[styles.frontLayer, sparkStyle]}>
                      <View
                        style={[
                          styles.stageEyebrowDot,
                          {
                            backgroundColor: hasPendingAnalysis
                              ? colors.mint
                              : isCheckTheme
                                ? '#C82262'
                                : colors.violet,
                          },
                        ]}
                      />
                    </Animated.View>
                    <Text
                      maxFontSizeMultiplier={1.12}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.8}
                      style={[
                        styles.stageEyebrowText,
                        hasPendingAnalysis && styles.stageEyebrowPending,
                        !hasPendingAnalysis && isCheckTheme && styles.stageEyebrowCheck,
                      ]}
                    >
                      {hasPendingAnalysis
                        ? 'ANALIZĂ\u00A0ÎN\u00A0CURS'
                        : isSolve
                          ? 'REZOLVARE\u00A0AI'
                          : 'VERIFICARE\u00A0AI'}
                    </Text>
                  </View>

                  {!isVeryNarrow ? (
                    <Text
                      maxFontSizeMultiplier={1.1}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.8}
                      style={[
                        styles.hudScopeHint,
                        isCheckTheme && styles.hudScopeHintCheck,
                        hasPendingAnalysis && styles.hudScopeHintPending,
                      ]}
                    >
                      {hasPendingAnalysis
                        ? 'În\u00A0fundal'
                        : isSolve
                          ? 'Doar\u00A0enunțul'
                          : 'Enunț\u00A0+\u00A0rezolvare'}
                    </Text>
                  ) : null}
                </View>

                {/* Horizontal Optical Studio Stage — crisp lens + sharp typographic hierarchy */}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={hasPendingAnalysis ? 'Revino la analiza în curs' : 'Deschide camera din cadru'}
                  disabled={galleryBusy}
                  onPress={onCapture}
                  style={({ pressed }) => [
                    styles.portalStage,
                    compact && styles.portalStageCompact,
                    pressed && styles.portalStagePressed,
                  ]}
                >
                  <View style={[styles.lensFrameWrap, isVeryNarrow && styles.lensFrameWrapNarrow, compact && styles.lensFrameWrapCompact]}>
                    <Animated.View
                      pointerEvents="none"
                      style={[
                        styles.lensAuraRing,
                        compact && styles.lensAuraRingCompact,
                        { borderColor: isCheckTheme ? '#E05484' : '#8A5CFF' },
                        lensHaloStyle,
                      ]}
                    />
                    <View style={[styles.lensBoxShadow, compact && styles.lensBoxCompact]}>
                      <CachedOutsetShadow
                        borderRadius={compact ? 18 : 22}
                        shadow={isCheckTheme ? SHADOWS.lensOutsetCheck : SHADOWS.lensOutsetSolve}
                        padTop={12}
                        padX={16}
                        padBottom={20}
                      />
                      <View style={[styles.lensBox, compact && styles.lensBoxCompact]}>
                        <LinearGradient
                          colors={['#763CFF', '#531BD8', '#380E9E']}
                          start={{ x: 0.1, y: 0 }}
                          end={{ x: 0.9, y: 1 }}
                          style={styles.fill}
                        />
                        <Animated.View pointerEvents="none" style={[styles.fill, checkGradientStyle]}>
                          <LinearGradient
                            colors={['#D82D6E', '#AE1753', '#800D3F']}
                            start={{ x: 0.1, y: 0 }}
                            end={{ x: 0.9, y: 1 }}
                            style={styles.fill}
                          />
                        </Animated.View>
                        <CachedInsetRelief borderRadius={compact ? 18 : 22} shadow={SHADOWS.lensInset} zIndex={1} />
                        <View pointerEvents="none" style={[styles.lensLiveDot, { backgroundColor: cornerColor }]} />

                        <View pointerEvents="none" style={[styles.corner, styles.cornerTL, { borderColor: cornerColor }]} />
                        <View pointerEvents="none" style={[styles.corner, styles.cornerTR, { borderColor: cornerColor }]} />
                        <View pointerEvents="none" style={[styles.corner, styles.cornerBL, { borderColor: cornerColor }]} />
                        <View pointerEvents="none" style={[styles.corner, styles.cornerBR, { borderColor: cornerColor }]} />

                        <Animated.View pointerEvents="none" style={[styles.lensIconPlate, compact && styles.lensIconPlateCompact, medallionAnimated]}>
                          <AppIcon
                            name={isWrittenPending ? 'practice' : isSolve ? 'scan' : 'verify'}
                            size={compact ? 30 : isVeryNarrow ? 38 : 42}
                          />
                        </Animated.View>

                        <Animated.View pointerEvents="none" style={[styles.scanBeamWrap, beamStyle]}>
                          <View
                            style={[
                              styles.scanBeamHalo,
                              { backgroundColor: 'rgba(255, 196, 46, 0.42)' },
                            ]}
                          />
                          <View style={[styles.scanBeam, { backgroundColor: cornerColor }]} />
                        </Animated.View>
                      </View>
                    </View>
                  </View>

                  <View style={styles.portalCopy}>
                    <Text
                      maxFontSizeMultiplier={1.25}
                      numberOfLines={2}
                      adjustsFontSizeToFit
                      minimumFontScale={0.84}
                      style={[styles.stageTitle, isVeryNarrow && styles.stageTitleNarrow, compact && styles.stageTitleCompact]}
                    >
                      {hasPendingAnalysis
                        ? 'Analiză în curs'
                        : isSolve
                          ? 'Fotografiază enunțul'
                          : 'Enunțul și rezolvarea'}
                    </Text>
                    <Text
                      maxFontSizeMultiplier={1.25}
                      style={[styles.stageNote, compact && styles.stageNoteCompact]}
                    >
                      {hasPendingAnalysis
                        ? (isWrittenPending
                          ? (isSolve ? 'Exercițiul scris se rezolvă în fundal.' : 'Rezolvarea scrisă se verifică în fundal.')
                          : (isSolve ? 'Fotografia ta se analizează în fundal.' : 'Rezolvarea fotografiată se verifică în fundal.'))
                        : isSolve
                          ? 'Încadrezi enunțul clar și primești rezolvarea pas cu pas.'
                          : 'Prinde atât problema, cât și pașii tăi, să îi verific.'}
                    </Text>
                  </View>
                </Pressable>

                {/* Clear Visual Hierarchy: Dominant Warm-Gold Camera CTA + Calm Neutral Secondary Inputs */}
                <View style={[styles.monolithControls, compact && styles.monolithControlsCompact]}>
                  <PressableScale
                    accessibilityRole="button"
                    accessibilityLabel={
                      hasPendingAnalysis
                        ? 'Revino la analiza în curs'
                        : isSolve
                          ? 'Fotografiază o problemă de rezolvat'
                          : 'Fotografiază o rezolvare de verificat'
                    }
                    disabled={galleryBusy}
                    dimWhenDisabled={false}
                    pressedScale={0.975}
                    haptic="medium"
                    onPress={onCapture}
                    backdrop={(
                      <CachedOutsetShadow
                        borderRadius={radii.pill}
                        shadow={SHADOWS.ctaOutset}
                        padTop={14}
                        padX={18}
                        padBottom={24}
                      />
                    )}
                    style={styles.captureCtaShadow}
                    contentStyle={[
                      styles.captureCta,
                      compact && styles.captureCtaCompact,
                    ]}
                  >
                    <LinearGradient
                      colors={['#FFE278', '#FFC02E', '#EA940A']}
                      start={{ x: 0.06, y: 0 }}
                      end={{ x: 0.94, y: 1 }}
                      style={styles.fill}
                    />
                    <CachedInsetRelief
                      borderRadius={radii.pill}
                      shadow={SHADOWS.ctaInset}
                      zIndex={1}
                    />
                    <Animated.View pointerEvents="none" style={[styles.ctaSweep, ctaSheenStyle]} />
                    <View style={[styles.ctaIconBadge, compact && styles.ctaIconBadgeCompact]}>
                      <AppIcon name={hasPendingAnalysis ? 'scan' : 'camera'} size={compact ? 22 : 25} />
                    </View>
                    <Text
                      maxFontSizeMultiplier={1.3}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.84}
                      style={[styles.captureCtaText, compact && styles.captureCtaTextCompact]}
                    >
                      {hasPendingAnalysis ? 'Revino la analiză' : 'Deschide camera'}
                    </Text>
                    <Animated.View
                      style={[
                        styles.captureArrow,
                        compact && styles.captureArrowCompact,
                        arrowStyle,
                      ]}
                    >
                      <MiniGlyph name="next" size={compact ? 14 : 16} color={colors.paper} />
                    </Animated.View>
                  </PressableScale>

                  {hasPendingAnalysis ? (
                    <View style={[styles.inputDuoRow, compact && styles.inputDuoRowCompact]}>
                      <PressableScale
                        accessibilityRole="button"
                        accessibilityLabel="Anulează analiza în curs și începe altă problemă"
                        disabled={galleryBusy}
                        dimWhenDisabled={false}
                        pressedScale={0.97}
                        haptic="light"
                        onPress={onDiscardPending}
                        style={styles.splitSlotWrap}
                        contentStyle={[styles.splitPill, styles.splitPillDiscard, compact && styles.splitPillCompact]}
                      >
                        <View style={[styles.splitIconWrap, styles.splitIconWrapDiscard, compact && styles.splitIconWrapCompact]}>
                          <MiniGlyph name="close" size={compact ? 14 : 16} color={colors.berryDeep} />
                        </View>
                        <View style={styles.splitCopy}>
                          <Text maxFontSizeMultiplier={1.25} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85} style={[styles.splitTitle, styles.discardTitle, compact && styles.splitTitleCompact]}>
                            Anulează
                          </Text>
                          {!compact ? (
                            <Text maxFontSizeMultiplier={1.15} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.74} style={styles.splitNote}>
                              Începe\u00A0alta
                            </Text>
                          ) : null}
                        </View>
                      </PressableScale>

                      <PressableScale
                        accessibilityRole="button"
                        accessibilityLabel={savedCountLabel ? `Deschide caietul cu ${savedCountLabel} salvate` : 'Deschide caietul cu lecții salvate'}
                        disabled={galleryBusy}
                        dimWhenDisabled={false}
                        pressedScale={0.97}
                        haptic="light"
                        onPress={onNotebook}
                        style={styles.splitSlotWrap}
                        contentStyle={[styles.splitPill, compact && styles.splitPillCompact]}
                      >
                        <View style={[styles.splitIconWrap, compact && styles.splitIconWrapCompact]}>
                          <AppIcon name="notebook" size={compact ? 21 : 24} />
                        </View>
                        <View style={styles.splitCopy}>
                          <Text maxFontSizeMultiplier={1.25} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85} style={[styles.splitTitle, compact && styles.splitTitleCompact]}>
                            Caiet
                          </Text>
                          {!compact ? (
                            <Text maxFontSizeMultiplier={1.15} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.74} style={styles.splitNote}>
                              {(savedCountLabel ?? 'Lecții salvate').replace(/ /g, '\u00A0')}
                            </Text>
                          ) : null}
                        </View>
                      </PressableScale>
                    </View>
                  ) : (
                    <View style={[styles.inputDuoRow, compact && styles.inputDuoRowCompact]}>
                      <PressableScale
                        accessibilityRole="button"
                        accessibilityLabel="Alege o fotografie din galerie"
                        accessibilityState={{ disabled: galleryBusy, busy: galleryBusy }}
                        disabled={galleryBusy}
                        dimWhenDisabled={false}
                        pressedScale={0.97}
                        haptic="light"
                        onPress={onGallery}
                        style={styles.splitSlotWrap}
                        contentStyle={[styles.splitPill, compact && styles.splitPillCompact]}
                      >
                        <View style={[styles.splitIconWrap, compact && styles.splitIconWrapCompact]}>
                          {galleryBusy ? (
                            <PlayfulLoader micro />
                          ) : (
                            <AppIcon name="gallery" size={compact ? 22 : 25} />
                          )}
                        </View>
                        <View style={styles.splitCopy}>
                          <Text maxFontSizeMultiplier={1.25} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85} style={[styles.splitTitle, compact && styles.splitTitleCompact]}>
                            Galerie
                          </Text>
                          {!compact ? (
                            <Text maxFontSizeMultiplier={1.15} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.74} style={styles.splitNote}>
                              {isSolve ? 'Poză\u00A0cu\u00A0enunțul' : 'Enunț\u00A0+\u00A0pașii\u00A0tăi'}
                            </Text>
                          ) : null}
                        </View>
                      </PressableScale>

                      <PressableScale
                        accessibilityRole="button"
                        accessibilityLabel="Scrie o problemă sau o rezolvare"
                        accessibilityState={{ disabled: galleryBusy }}
                        disabled={galleryBusy}
                        dimWhenDisabled={false}
                        pressedScale={0.97}
                        haptic="light"
                        onPress={onMath}
                        style={styles.splitSlotWrap}
                        contentStyle={[styles.splitPill, compact && styles.splitPillCompact]}
                      >
                        <View style={[styles.splitIconWrap, compact && styles.splitIconWrapCompact]}>
                          <AppIcon name="practice" size={compact ? 22 : 25} />
                        </View>
                        <View style={styles.splitCopy}>
                          <Text maxFontSizeMultiplier={1.25} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85} style={[styles.splitTitle, compact && styles.splitTitleCompact]}>
                            Scrie
                          </Text>
                          {!compact ? (
                            <Text maxFontSizeMultiplier={1.15} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.74} style={styles.splitNote}>
                              {isSolve ? 'Scrie\u00A0enunțul' : 'Enunț\u00A0+\u00A0soluția\u00A0ta'}
                            </Text>
                          ) : null}
                        </View>
                      </PressableScale>
                    </View>
                  )}
                </View>
              </View>
            </Animated.View>
          </Enter>

          {/* Restrained Tier-2 Secondary Strip (clearly subordinate to the Tier-1 Photo Studio Card) */}
          <View style={styles.questWrap}>
            {embedded && (hasPausedExam || onQuickPractice || showTrackSetupBanner) ? (
              <Enter
                ready={motionReady}
                preRasterize={useFullSplashCurtain}
                delay={isPostOnboarding ? 220 : 520}
                duration={isPostOnboarding ? 420 : 520}
                distance={22}
                scaleFrom={0.955}
              >
                <Animated.View style={{ transform: [{ scale: questPop }] }}>
                <PressableScale
                  accessibilityRole="button"
                  accessibilityLabel={
                    hasPausedExam && pausedExam
                      ? `Continuă simularea în pauză ${pausedExam.guideTitle}, ${pausedExam.answered} din ${pausedExam.total} itemi`
                      : showTrackSetupBanner
                        ? 'Alege nivelul de studiu pentru a personaliza aplicația'
                        : wrongCount > 0
                          ? (wrongCount === 1 ? 'Reia exercițiul greșit' : `Reia cele ${wrongCount} exerciții greșite`)
                          : 'Începe un antrenament fulger de 5 minute'
                  }
                  accessibilityState={{ disabled: galleryBusy }}
                  disabled={galleryBusy}
                  dimWhenDisabled={false}
                  pressedScale={0.98}
                  haptic="medium"
                  onPress={
                    hasPausedExam
                      ? onResumeExam
                      : showTrackSetupBanner
                        ? (onChooseStudyTrack ?? onStudy)
                        : onQuickPractice
                  }
                  backdrop={(
                    <CachedOutsetShadow
                      borderRadius={compact ? 18 : 22}
                      shadow={SHADOWS.questOutset}
                      padTop={12}
                      padX={16}
                      padBottom={20}
                    />
                  )}
                  style={styles.questShadow}
                  contentStyle={[
                    styles.questCard,
                    compact && styles.questCardCompact,
                  ]}
                >
                  <View pointerEvents="none" style={[styles.questCardClip, compact && styles.questCardClipCompact]}>
                    <MissionCardBackdrop tone={questTone} />
                    <CachedInsetRelief
                      borderRadius={compact ? 17 : 21}
                      shadow={SHADOWS.questInset}
                      zIndex={1}
                    />
                  </View>
                  <View
                    pointerEvents="none"
                    style={[
                      styles.questLeftRail,
                      questTone === 'exam'
                        ? styles.questLeftRailExam
                        : questTone === 'setup'
                          ? styles.questLeftRailSetup
                          : questTone === 'mistakes'
                            ? styles.questLeftRailMistakes
                            : styles.questLeftRailQuiz,
                    ]}
                  />

                  <View style={styles.questMainRow}>
                    <View
                      style={[
                        styles.questIconOrb,
                        questTone === 'exam'
                          ? styles.questIconOrbExam
                          : questTone === 'setup'
                            ? styles.questIconOrbSetup
                            : questTone === 'mistakes'
                              ? styles.questIconOrbMistakes
                              : styles.questIconOrbQuiz,
                        compact && styles.questIconOrbCompact,
                      ]}
                    >
                      <AppIcon
                        name={
                          questTone === 'exam'
                            ? 'trophy'
                            : questTone === 'setup'
                              ? 'class'
                              : questTone === 'mistakes'
                                ? 'retake'
                                : 'test'
                        }
                        size={compact ? 22 : 27}
                      />
                    </View>
                    <View style={styles.questCopy}>
                      {!compact ? (
                        <View style={styles.questEyebrowRow}>
                          <Text
                            maxFontSizeMultiplier={1.08}
                            numberOfLines={1}
                            style={[
                              styles.questEyebrowInline,
                              questTone === 'exam'
                                ? styles.questMetaLabelExam
                                : questTone === 'setup'
                                  ? styles.questMetaLabelSetup
                                  : questTone === 'mistakes' && styles.questMetaLabelMistakes,
                            ]}
                          >
                            {questTone === 'exam'
                              ? 'SIMULARE ÎN PAUZĂ'
                              : questTone === 'setup'
                                ? 'PERSONALIZARE · V–XII · EN · BAC'
                                : questTone === 'mistakes'
                                  ? `RECAPITULARE · ${wrongCount} ${wrongCount === 1 ? 'GREȘEALĂ' : 'GREȘELI'}`
                                  : 'ANTRENAMENT · 5 ÎNTREBĂRI'}
                          </Text>
                          {questTone === 'exam' && pausedExam ? (
                            <Text maxFontSizeMultiplier={1.08} numberOfLines={1} style={styles.questExamMeta}>
                              {`${pausedExam.answered}/${pausedExam.total}\u00A0·\u00A0⏱\u00A0${pausedExam.remaining}`}
                            </Text>
                          ) : null}
                        </View>
                      ) : null}
                      <Text
                        maxFontSizeMultiplier={1.25}
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.82}
                        style={[
                          styles.questTitle,
                          compact && styles.questTitleCompact,
                        ]}
                      >
                        {questTone === 'exam'
                          ? 'Continuă simularea'
                          : questTone === 'setup'
                            ? 'Alege clasa ta'
                            : questTone === 'mistakes'
                              ? 'Repetă greșelile'
                              : 'Antrenament fulger'}
                      </Text>
                      {!compact ? (
                        <Text maxFontSizeMultiplier={1.2} numberOfLines={1} style={styles.questNote}>
                          {questTone === 'exam' && pausedExam
                            ? `${pausedExam.guideTitle} · ${pausedExam.scopeTitle}`
                            : questTone === 'setup'
                              ? 'Formule, teste și simulări pe nivelul tău'
                              : questTone === 'mistakes'
                                ? 'Reia rapid exercițiile greșite'
                                : studyTrackLabel
                                  ? `Test rapid · ${studyTrackLabel}`
                                  : 'Grilă și răspuns scurt, cu explicații'}
                        </Text>
                      ) : null}
                    </View>
                    <View
                      style={[
                        styles.questActionPill,
                        questTone === 'exam'
                          ? styles.questActionPillExam
                          : questTone === 'setup'
                            ? styles.questActionPillSetup
                            : questTone === 'mistakes'
                              ? styles.questActionPillMistakes
                              : styles.questActionPillQuiz,
                        compact && styles.questActionPillCompact,
                      ]}
                    >
                      <Text
                        maxFontSizeMultiplier={1.1}
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.8}
                        style={[
                          styles.questActionText,
                          questTone === 'exam'
                            ? styles.questActionTextExam
                            : questTone === 'setup'
                              ? styles.questActionTextSetup
                              : questTone === 'mistakes'
                                ? styles.questActionTextMistakes
                                : styles.questActionTextQuiz,
                        ]}
                      >
                        {questTone === 'exam'
                          ? 'Continuă'
                          : questTone === 'setup'
                            ? 'Alege'
                            : questTone === 'mistakes'
                              ? 'Reia'
                              : 'Începe'}
                      </Text>
                      <MiniGlyph
                        name="next"
                        size={compact ? 11 : 12}
                        color={
                          questTone === 'exam'
                            ? colors.violetDeep
                            : questTone === 'setup'
                              ? colors.goldDeep
                              : questTone === 'mistakes'
                                ? colors.berryDeep
                                : colors.mintDeep
                        }
                      />
                    </View>
                  </View>
                </PressableScale>
                </Animated.View>
              </Enter>
            ) : null}

            {!embedded ? (
              <Enter ready={motionReady} delay={250} distance={12} scaleFrom={0.97} style={styles.notebookGroup}>
                <PressableScale
                  accessibilityRole="button"
                  accessibilityLabel={savedCountLabel ? `Deschide caietul cu ${savedCountLabel} salvate` : 'Deschide caietul cu lecții salvate'}
                  pressedScale={0.98}
                  haptic="selection"
                  onPress={onNotebook}
                  backdrop={(
                    <CachedOutsetShadow
                      borderRadius={compact ? 18 : 22}
                      shadow={SHADOWS.questOutset}
                      padTop={12}
                      padX={16}
                      padBottom={20}
                    />
                  )}
                  style={styles.questShadow}
                  contentStyle={[styles.questCard, compact && styles.questCardCompact]}
                >
                  <View pointerEvents="none" style={[styles.questCardClip, compact && styles.questCardClipCompact]}>
                    <MissionCardBackdrop tone="exam" />
                    <CachedInsetRelief borderRadius={compact ? 17 : 21} shadow={SHADOWS.questInset} zIndex={1} />
                  </View>
                  <View pointerEvents="none" style={[styles.questLeftRail, styles.questLeftRailExam]} />
                  <View style={styles.questMainRow}>
                    <View style={[styles.questIconOrb, styles.questIconOrbExam, compact && styles.questIconOrbCompact]}>
                      <AppIcon name="notebook" size={compact ? 22 : 27} />
                    </View>
                    <View style={styles.questCopy}>
                      <Text maxFontSizeMultiplier={1.25} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={[styles.questTitle, compact && styles.questTitleCompact]}>
                        Caietul meu
                      </Text>
                      {!compact ? (
                        <Text maxFontSizeMultiplier={1.2} numberOfLines={1} style={styles.questNote}>
                          {latestLessonTitle ? latestLessonTitle : 'Lecțiile tale salvate, disponibile și offline'}
                        </Text>
                      ) : null}
                    </View>
                    <View style={[styles.questActionPill, styles.questActionPillExam, compact && styles.questActionPillCompact]}>
                      <Text maxFontSizeMultiplier={1.1} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={[styles.questActionText, styles.questActionTextExam]}>
                        {savedCountLabel ?? 'Deschide'}
                      </Text>
                      <MiniGlyph name="next" size={compact ? 11 : 12} color={colors.violetDeep} />
                    </View>
                  </View>
                </PressableScale>

                {showGuide && !compact && !hasPendingAnalysis ? (
                  <View
                    accessible
                    accessibilityLabel="Cum funcționează: fotografiezi, înțelegi și salvezi lecția"
                    style={styles.guidePill}
                  >
                    <Text maxFontSizeMultiplier={1.3} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85} style={styles.guideText}>
                      ✦  Fotografiezi  →  Înțelegi  →  Salvezi
                    </Text>
                    {onDismissGuide ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Ascunde ghidul"
                        hitSlop={10}
                        onPress={onDismissGuide}
                        style={styles.guideDismiss}
                      >
                        <MiniGlyph name="close" size={14} color={colors.violetDeep} />
                      </Pressable>
                    ) : null}
                  </View>
                ) : null}
              </Enter>
            ) : null}
          </View>
        </View>
      </View>

      {/* Permanent, rock-solid curved 3D Liquid-Glass hero canopy — NEVER mutates height or transform on cold splash handoff */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.skyDomeShadow,
          { height: skyDomeHeight },
          skyDomeAnimatedStyle,
        ]}
      >
        <CachedOutsetShadow
          topFlat
          borderRadius={hero.canopyRadius}
          shadow={LIQUID_SHADOWS.canopyArchOutset}
          padTop={0}
          padX={0}
          padBottom={32}
        />
        <View
          style={[
            styles.skyDomeInner,
            {
              height: skyDomeHeight,
              borderBottomLeftRadius: hero.canopyRadius,
              borderBottomRightRadius: hero.canopyRadius,
            },
          ]}
        >
          <LinearGradient
            colors={ROYAL_HERO_GRADIENT}
            start={{ x: 0.08, y: 0 }}
            end={{ x: 0.92, y: 1 }}
            style={styles.fill}
          />
          <Animated.View style={[styles.fill, checkGradientStyle]}>
            <LinearGradient
              colors={CHECK_HERO_GRADIENT}
              start={{ x: 0.08, y: 0 }}
              end={{ x: 0.92, y: 1 }}
              style={styles.fill}
            />
          </Animated.View>
          <RoyalHeroCanopyBackdrop
            width={hero.width}
            height={skyDomeHeight}
            rimRadius={hero.canopyRadius}
            showGradient={false}
          />
        </View>
      </Animated.View>

      {/* Temporary full-screen counter-translated curtain (zIndex: 1, strictly behind Home header & Mascot).
          Unmounts cleanly once docked onto the pixel-identical permanent skyDome underneath! */}
      {isFullCurtainActive ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.skyDome,
            {
              height: fullCurtainHeight,
              borderBottomLeftRadius: hero.canopyRadius,
              borderBottomRightRadius: hero.canopyRadius,
            },
            fullCurtainOuterStyle,
          ]}
        >
          <Animated.View
            style={[
              styles.curtainPinnedStage,
              { height: fullCurtainHeight },
              fullCurtainInnerStyle,
            ]}
          >
            {/* Seamless clamped destination gradient pinned at screen y = 0: matches settled skyDome bit-for-bit over 0..skyDomeHeight with ZERO horizontal seam */}
            <LinearGradient
              colors={ROYAL_HERO_GRADIENT}
              start={{ x: 0.08, y: 0 }}
              end={{ x: 0.92, y: skyGradientEndY }}
              style={styles.fill}
            />
            {/* Settled skyDome grid + atmospheric corner glints pinned at screen y = 0..skyDomeHeight */}
            <Animated.View
              style={[
                styles.curtainPinnedCanopyGrid,
                { height: skyDomeHeight },
                curtainSettledGridStyle,
              ]}
            >
              <RoyalHeroCanopyBackdrop
                width={hero.width}
                height={skyDomeHeight}
                showGradient={false}
                showRim={false}
              />
            </Animated.View>
            {/* Full-screen Splash studio gradient + grid pinned at screen y = 0, softly melting away into the destination canopy */}
            <Animated.View style={[styles.fill, curtainSplashBlendStyle]}>
              <LinearGradient
                colors={ROYAL_HERO_GRADIENT}
                start={{ x: 0.08, y: 0 }}
                end={{ x: 0.92, y: 1 }}
                style={styles.fill}
              />
              <RoyalHeroCanopyBackdrop
                width={hero.width}
                height={fullCurtainHeight}
                showGradient={false}
                showRim={false}
              />
            </Animated.View>
          </Animated.View>
          <CachedInsetRelief
            topFlat
            borderRadius={hero.canopyRadius}
            shadow={LIQUID_SHADOWS.canopyArchInset}
            zIndex={2}
          />
        </Animated.View>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  safe: { flex: 1, overflow: 'hidden', backgroundColor: colors.canvas },
  safeEmbedded: { backgroundColor: 'transparent' },
  homeScene: { flex: 1, overflow: 'hidden', zIndex: 2 },
  fill: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  behind: { zIndex: 0 },
  frontLayer: { zIndex: 2, alignItems: 'center', justifyContent: 'center' },
  page: { flex: 1, minHeight: 0, maxWidth: 560, alignSelf: 'center', gap: 10, paddingTop: 4, paddingBottom: 8 },
  pageCompact: { gap: 6, paddingTop: 2 },

  // Full-bleed curved 3D Liquid-Glass sky dome canopy (smooth gradient arch matching LaunchSplash curtain)
  skyDomeShadow: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 1,
  },
  skyDomeInner: {
    width: '100%',
    overflow: 'hidden',
    position: 'relative',
    zIndex: 1,
  },
  skyDome: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 1,
    overflow: 'hidden',
  },
  curtainPinnedStage: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    overflow: 'hidden',
  },
  curtainPinnedCanopyGrid: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    overflow: 'hidden',
  },

  // Brand top bar floating in 3D relief over curved sky dome
  header: { height: 58, flexShrink: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerCompact: { height: 44 },
  brandRow: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 9 },
  brandRowNarrow: { gap: 6 },
  logoShadow: {
    position: 'relative',
  },
  logo: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#FFFFFF',
    borderWidth: 2.5,
    borderColor: colors.lime,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    position: 'relative',
    zIndex: 1,
  },
  logoCompact: { width: 35, height: 35, borderRadius: 17.5, borderWidth: 2 },
  logoImage: { width: 35, height: 35, zIndex: 2 },
  logoImageCompact: { width: 28, height: 28 },
  trackPillEnter: {
    flexShrink: 1,
    minWidth: 0,
    alignSelf: 'center',
  },
  trackPillWrap: {
    flexShrink: 1,
    minWidth: 0,
    alignSelf: 'center',
    position: 'relative',
  },
  trackPill: {
    height: 36,
    alignSelf: 'flex-start',
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.34)',
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingLeft: 9,
    paddingRight: 7,
    overflow: 'hidden',
    position: 'relative',
    zIndex: 1,
  },
  trackPillSetup: {
    backgroundColor: 'rgba(255, 212, 71, 0.2)',
    borderColor: 'rgba(255, 234, 140, 0.56)',
  },
  trackPillCompact: {
    height: 32,
    paddingLeft: 8,
    paddingRight: 6,
    gap: 5,
  },
  trackDotHalo: {
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: 'rgba(255, 196, 46, 0.24)',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    zIndex: 2,
  },
  trackDotHaloSetup: {
    backgroundColor: 'rgba(255, 216, 77, 0.28)',
  },
  trackPillDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: colors.gold,
  },
  trackPillDotCheck: {
    backgroundColor: '#FFE169',
  },
  trackPillDotSetup: {
    backgroundColor: '#FFD84D',
  },
  trackPillText: {
    flexShrink: 1,
    fontFamily: fonts.bodyBold,
    color: colors.paper,
    fontSize: 12.5,
    lineHeight: 15,
    letterSpacing: -0.1,
    includeFontPadding: false,
    zIndex: 2,
  },
  trackPillTextSetup: {
    color: '#FFF8D8',
  },
  trackPillTextCompact: {
    fontSize: 11,
    lineHeight: 13.5,
  },
  trackChevronOrb: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: 'rgba(255, 255, 255, 0.28)',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    zIndex: 2,
  },
  trackChevronOrbSetup: {
    backgroundColor: 'rgba(255, 224, 112, 0.24)',
  },
  trackPillChevron: {
    fontFamily: fonts.bodyBold,
    color: colors.paper,
    fontSize: 10.5,
    lineHeight: 12,
    includeFontPadding: false,
  },
  trackPillChevronSetup: {
    color: '#FFE88A',
  },

  allowanceWrap: {
    marginLeft: 8,
    position: 'relative',
  },
  allowanceWrapNarrow: { marginLeft: 6 },
  allowancePressWrap: { position: 'relative' },
  allowancePill: {
    minWidth: 104,
    maxWidth: 158,
    height: 42,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: '#FFFFFF',
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingLeft: 8,
    paddingRight: 11,
    paddingBottom: 2,
    overflow: 'hidden',
    position: 'relative',
    zIndex: 1,
  },
  allowancePillCompact: { minWidth: 92, height: 36, paddingLeft: 7, paddingRight: 9 },
  allowancePillOffline: { backgroundColor: '#EDF9FC', borderColor: '#C4EAF2' },
  allowancePillPremium: { backgroundColor: '#FFFBF0', borderColor: '#F6E1A4' },
  allowancePillExhausted: { backgroundColor: '#FFF4F0', borderColor: '#F7D4C8' },
  allowanceIconWell: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#F1EBFF',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    zIndex: 2,
  },
  allowanceIconWellOffline: { backgroundColor: '#D6F2F8' },
  allowanceIconWellPremium: { backgroundColor: '#FFECB3' },
  allowanceIconWellExhausted: { backgroundColor: '#FFE0D4' },
  energyTrack: {
    position: 'absolute',
    left: 14,
    right: 14,
    bottom: 2.5,
    height: 3.5,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(124, 60, 255, 0.12)',
    overflow: 'hidden',
    zIndex: 2,
  },
  energyFill: {
    height: '100%',
    borderRadius: radii.pill,
  },
  allowanceCopy: { flexShrink: 0, alignItems: 'flex-start', zIndex: 2 },
  allowanceText: { fontFamily: fonts.bodyBold, color: colors.ink, fontSize: 11.5, lineHeight: 13.5, includeFontPadding: false },
  allowanceNote: { fontFamily: fonts.bodyBold, color: colors.violetDeep, fontSize: 9.5, letterSpacing: 0.35, lineHeight: 11.5, includeFontPadding: false },
  allowanceNoteOffline: { color: '#087A96' },
  settingsWrap: {
    marginLeft: 8,
    position: 'relative',
  },

  // Hero character + borderless high-contrast greeting inside the Royal canopy
  tutorRow: { flexShrink: 0, flexDirection: 'row', alignItems: 'center', gap: 8 },
  tutorRowCompact: { gap: 5 },
  tutorSpeechEnter: { flex: 1, minWidth: 0 },
  tutorMascotStage: {
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    flexShrink: 0,
  },
  tapSpark: { position: 'absolute', zIndex: 8 },
  tapSparkTop: { top: 8, left: '42%' },
  tapSparkRight: { top: 18, right: 6 },
  tapSparkLeft: { bottom: 26, left: 6 },
  tapSparkGold: { fontFamily: fonts.display, fontSize: 16, color: colors.gold },
  tapSparkWhite: { fontFamily: fonts.display, fontSize: 14, color: '#FFFFFF' },

  // Mode switcher straddling the curved sky arch
  modeSwitchEnter: { zIndex: 4 },
  modeSwitchFloating: {
    borderRadius: radii.pill,
  },

  // Tier-1 Primary Ceramic-White Photo Studio Card
  cameraStageEnter: { flex: 1, minHeight: 0, width: '100%', zIndex: 3 },
  cameraStageShadow: { flex: 1, minHeight: 0, width: '100%', position: 'relative' },
  cameraStage: {
    flex: 1,
    minHeight: 0,
    borderWidth: 1,
    borderColor: '#E4DFF2',
    borderRadius: 28,
    backgroundColor: '#FFFFFF',
    justifyContent: 'space-between',
    padding: 15,
    position: 'relative',
    zIndex: 1,
  },
  cameraStageClip: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: 27,
    overflow: 'hidden',
  },
  cameraStageCheck: {
    borderColor: '#F0D8E4',
  },
  cameraStageCompact: { padding: 10 },
  stageHudBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    zIndex: 2,
  },
  stageEyebrowPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4.5,
    borderRadius: radii.pill,
    borderWidth: 1,
  },
  stageEyebrowPillSolve: {
    backgroundColor: '#F3EEFF',
    borderColor: '#E4D9FA',
  },
  stageEyebrowPillCheck: {
    backgroundColor: '#FFF1F6',
    borderColor: '#F5D2E0',
  },
  stageEyebrowPillPending: {
    backgroundColor: '#E7FAF2',
    borderColor: '#BBEAD7',
  },
  stageEyebrowDot: {
    width: 6.5,
    height: 6.5,
    borderRadius: 3.5,
  },
  stageEyebrowText: {
    fontFamily: fonts.bodyBold,
    fontSize: 9.5,
    lineHeight: 12,
    letterSpacing: 0.85,
    color: colors.violetDeep,
    includeFontPadding: false,
    zIndex: 2,
  },
  stageEyebrowCheck: {
    color: '#A5184F',
  },
  stageEyebrowPending: {
    color: colors.mintDeep,
  },
  hudScopeHint: {
    fontFamily: fonts.bodyMedium,
    fontSize: 11.5,
    lineHeight: 14,
    color: colors.inkMuted,
    includeFontPadding: false,
    zIndex: 2,
  },
  hudScopeHintCheck: {
    color: '#8E3056',
  },
  hudScopeHintPending: {
    color: colors.mintDeep,
  },

  // Horizontal Optical Viewfinder Stage
  portalStage: {
    flex: 1,
    minHeight: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-start',
    gap: 14,
    paddingHorizontal: 2,
    zIndex: 2,
  },
  portalStageCompact: {
    gap: 11,
    paddingHorizontal: 1,
  },
  portalStagePressed: {
    opacity: 0.92,
    transform: [{ scale: 0.985 }],
  },
  lensFrameWrap: {
    width: 86,
    height: 86,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    flexShrink: 0,
  },
  lensFrameWrapNarrow: { width: 76, height: 76 },
  lensFrameWrapCompact: { width: 62, height: 62 },
  lensAuraRing: {
    position: 'absolute',
    top: -4,
    right: -4,
    bottom: -4,
    left: -4,
    borderRadius: 26,
    borderWidth: 1.5,
  },
  lensAuraRingCompact: {
    top: -3,
    right: -3,
    bottom: -3,
    left: -3,
    borderRadius: 21,
  },
  lensBoxShadow: {
    width: '100%',
    height: '100%',
    borderRadius: 22,
    position: 'relative',
  },
  lensBox: {
    flex: 1,
    width: '100%',
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    position: 'relative',
    zIndex: 1,
  },
  lensBoxCompact: {
    borderRadius: 18,
  },
  lensLiveDot: {
    position: 'absolute',
    top: 10,
    right: 10,
    width: 5.5,
    height: 5.5,
    borderRadius: 3,
    zIndex: 4,
  },
  corner: {
    position: 'absolute',
    width: 12,
    height: 12,
    zIndex: 3,
  },
  cornerTL: { top: 8, left: 8, borderTopWidth: 2.2, borderLeftWidth: 2.2, borderTopLeftRadius: 4 },
  cornerTR: { top: 8, right: 8, borderTopWidth: 2.2, borderRightWidth: 2.2, borderTopRightRadius: 4 },
  cornerBL: { bottom: 8, left: 8, borderBottomWidth: 2.2, borderLeftWidth: 2.2, borderBottomLeftRadius: 4 },
  cornerBR: { bottom: 8, right: 8, borderBottomWidth: 2.2, borderRightWidth: 2.2, borderBottomRightRadius: 4 },
  lensIconPlate: {
    width: 54,
    height: 54,
    borderRadius: 16,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    zIndex: 2,
  },
  lensIconPlateCompact: {
    width: 40,
    height: 40,
    borderRadius: 12,
  },
  scanBeamWrap: {
    position: 'absolute',
    left: 10,
    right: 10,
    height: 10,
    justifyContent: 'center',
    zIndex: 4,
  },
  scanBeamHalo: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: 5,
  },
  scanBeam: { width: '100%', height: 2.2, borderRadius: 2.2 },
  portalCopy: {
    flex: 1,
    minWidth: 0,
    alignItems: 'flex-start',
  },
  stageTitle: {
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 22,
    lineHeight: 25.5,
    letterSpacing: -0.4,
    textAlign: 'left',
  },
  stageTitleNarrow: { fontSize: 19.5, lineHeight: 22.5 },
  stageTitleCompact: { fontSize: 17, lineHeight: 20 },
  stageNote: {
    marginTop: 4,
    fontFamily: fonts.bodyMedium,
    color: colors.inkSoft,
    fontSize: 12.8,
    lineHeight: 17,
    textAlign: 'left',
  },
  stageNoteCompact: { marginTop: 2, fontSize: 11.5, lineHeight: 15 },

  // Dominant Warm-Gold Shutter CTA + Subordinate Neutral Secondary Actions
  monolithControls: {
    gap: 9,
    zIndex: 3,
  },
  monolithControlsCompact: {
    gap: 6,
  },
  captureCtaShadow: {
    position: 'relative',
  },
  captureCta: {
    height: 54,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: '#FFF0B0',
    backgroundColor: colors.lime,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 9,
    gap: 10,
    overflow: 'hidden',
    position: 'relative',
    zIndex: 1,
  },
  captureCtaCompact: { height: 43, paddingHorizontal: 7, gap: 8 },
  ctaSweep: {
    position: 'absolute',
    top: -10,
    bottom: -10,
    width: 48,
    backgroundColor: 'rgba(255, 255, 255, 0.48)',
    zIndex: 1,
  },
  ctaIconBadge: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    zIndex: 2,
  },
  ctaIconBadgeCompact: { width: 29, height: 29, borderRadius: 14.5 },
  captureCtaText: {
    flex: 1,
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 18,
    lineHeight: 21,
    letterSpacing: -0.25,
    zIndex: 2,
  },
  captureCtaTextCompact: { fontSize: 15.5, lineHeight: 18.5 },
  captureArrow: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    zIndex: 2,
  },
  captureArrowCompact: { width: 28, height: 28, borderRadius: 14 },

  // Quiet Subordinate Neutral Secondary Action Buttons (Galerie & Scrie)
  inputDuoRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 9,
  },
  inputDuoRowCompact: { gap: 6 },
  splitSlotWrap: {
    flex: 1,
    minWidth: 0,
    position: 'relative',
  },
  splitPill: {
    height: 50,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E5E0F3',
    backgroundColor: '#F5F3FA',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 9,
    gap: 9,
    overflow: 'hidden',
    position: 'relative',
    zIndex: 1,
  },
  splitPillCompact: {
    height: 40,
    borderRadius: 13,
    paddingHorizontal: 7,
    gap: 6,
  },
  splitPillDiscard: {
    backgroundColor: '#FFF3F5',
    borderColor: '#F6CFD8',
  },
  splitIconWrap: {
    width: 34,
    height: 34,
    borderRadius: 11,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#EAE5F5',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    flexShrink: 0,
    zIndex: 2,
  },
  splitIconWrapDiscard: {
    borderColor: '#F6CFD8',
  },
  splitIconWrapCompact: {
    width: 26,
    height: 26,
    borderRadius: 9,
  },
  splitCopy: { flex: 1, minWidth: 0, alignItems: 'stretch', zIndex: 2 },
  splitTitle: { fontFamily: fonts.displaySemi, color: colors.ink, fontSize: 14.5, lineHeight: 17.5, letterSpacing: -0.15 },
  splitTitleCompact: { fontSize: 13, lineHeight: 16 },
  discardTitle: { color: colors.berryDeep },
  splitNote: { marginTop: 1, fontFamily: fonts.bodyMedium, color: colors.inkSoft, fontSize: 10.5, lineHeight: 13 },

  // Restrained Tier-2 Secondary Action Strip
  questWrap: { flexShrink: 0, zIndex: 3 },
  questShadow: {
    position: 'relative',
  },
  questCard: {
    minHeight: 74,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: '#E4DFF2',
    backgroundColor: '#FFFFFF',
    paddingLeft: 14,
    paddingRight: 12,
    paddingVertical: 11,
    justifyContent: 'center',
    overflow: 'hidden',
    position: 'relative',
    zIndex: 1,
  },
  questCardClip: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: 21,
    overflow: 'hidden',
  },
  questCardClipCompact: {
    borderRadius: 17,
  },
  questCardCompact: {
    minHeight: 54,
    borderRadius: 18,
    paddingLeft: 12,
    paddingRight: 10,
    paddingVertical: 8,
  },
  questLeftRail: {
    position: 'absolute',
    left: 0,
    top: 12,
    bottom: 12,
    width: 4,
    borderTopRightRadius: 4,
    borderBottomRightRadius: 4,
    zIndex: 2,
  },
  questLeftRailQuiz: { backgroundColor: colors.mint },
  questLeftRailSetup: { backgroundColor: colors.goldRich },
  questLeftRailMistakes: { backgroundColor: colors.rose },
  questLeftRailExam: { backgroundColor: colors.violet },
  questEyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 1.5,
  },
  questEyebrowInline: {
    flexShrink: 1,
    fontFamily: fonts.bodyBold,
    color: colors.mintDeep,
    fontSize: 9.2,
    lineHeight: 11.5,
    letterSpacing: 0.7,
    includeFontPadding: false,
  },
  questExamMeta: {
    flexShrink: 0,
    fontFamily: fonts.bodyBold,
    color: colors.inkSoft,
    fontSize: 9.5,
    lineHeight: 11.5,
    includeFontPadding: false,
  },
  questMetaLabelSetup: { color: colors.goldDeep },
  questMetaLabelMistakes: { color: colors.berryDeep },
  questMetaLabelExam: { color: colors.violetDeep },
  questMainRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    zIndex: 2,
  },
  questIconOrb: {
    width: 42,
    height: 42,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    flexShrink: 0,
  },
  questIconOrbQuiz: { backgroundColor: '#E9FBF3', borderWidth: 1, borderColor: '#CBEFDA' },
  questIconOrbSetup: { backgroundColor: '#FFF6D8', borderWidth: 1, borderColor: '#F5E1A6' },
  questIconOrbMistakes: { backgroundColor: '#FFECF1', borderWidth: 1, borderColor: '#F7CDD8' },
  questIconOrbExam: { backgroundColor: '#F2ECFF', borderWidth: 1, borderColor: '#E2D6FA' },
  questIconOrbCompact: { width: 34, height: 34, borderRadius: 10 },
  questCopy: { flex: 1, minWidth: 0 },
  questTitle: {
    fontFamily: fonts.displaySemi,
    color: colors.ink,
    fontSize: 16.5,
    lineHeight: 20,
    letterSpacing: -0.25,
  },
  questTitleCompact: { fontSize: 14.5, lineHeight: 17.5 },
  questNote: {
    marginTop: 1,
    fontFamily: fonts.bodyMedium,
    color: colors.inkSoft,
    fontSize: 11.5,
    lineHeight: 14.5,
  },
  questActionPill: {
    height: 34,
    paddingLeft: 12,
    paddingRight: 9,
    borderRadius: radii.pill,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 0,
  },
  questActionPillQuiz: {
    backgroundColor: '#E9FBF3',
    borderColor: '#C5EED8',
  },
  questActionPillSetup: {
    backgroundColor: '#FFF5D6',
    borderColor: '#F4DFA0',
  },
  questActionPillMistakes: {
    backgroundColor: '#FFEBF0',
    borderColor: '#F6CAD6',
  },
  questActionPillExam: {
    backgroundColor: '#F1EBFF',
    borderColor: '#DFD2FA',
  },
  questActionPillCompact: {
    height: 29,
    paddingLeft: 10,
    paddingRight: 8,
  },
  questActionText: {
    fontFamily: fonts.bodyBold,
    fontSize: 11.5,
    lineHeight: 14,
    includeFontPadding: false,
  },
  questActionTextQuiz: { color: colors.mintDeep },
  questActionTextSetup: { color: colors.goldDeep },
  questActionTextMistakes: { color: colors.berryDeep },
  questActionTextExam: { color: colors.violetDeep },

  notebookGroup: { gap: 7 },
  guidePill: {
    minHeight: 34,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: '#E4D8FA',
    backgroundColor: 'rgba(255, 255, 255, 0.9)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: 14,
    paddingRight: 8,
    paddingVertical: 5,
    gap: 8,
  },
  guideText: {
    flex: 1,
    fontFamily: fonts.bodyBold,
    color: colors.violetDeep,
    fontSize: 11.5,
    lineHeight: 15,
    textAlign: 'center',
  },
  guideDismiss: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#F2EAFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
