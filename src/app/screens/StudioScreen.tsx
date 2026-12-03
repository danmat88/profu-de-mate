import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { StackNavigationProp } from '@react-navigation/stack';
import { LinearGradient } from 'expo-linear-gradient';
import { StatusBar } from 'expo-status-bar';
import { memo, useCallback, useContext, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { Animated, AppState, BackHandler, Easing, Keyboard, StyleSheet, View } from 'react-native';
import { useSafeAreaFrame, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useCommercial } from '../../features/access/context/CommercialContext';
import { WelcomeOnboardingScreen } from '../../features/account/screens/WelcomeOnboardingScreen';
import { getPreparedPendingAnalysis } from '../../features/analysis/services/pendingAnalysis';
import { warmCameraPermissionCache } from '../../features/capture/services/cameraPermissionCache';
import { getExamGuide } from '../../features/exams/data/examGuidesCatalog';
import { getExamSimulationById } from '../../features/exams/data/examSimulationsCatalog';
import { useExamDraft } from '../../features/exams/services/examDraftStorage';
import { countDraftAnsweredItems, formatExamCountdown } from '../../features/exams/utils/examDraft';
import { getScopeItems, getScopeTitle } from '../../features/exams/utils/examEngine';
import type { HomePausedExamBanner } from '../../features/home/components/HomeSurface';
import { HomeMotionReadyContext } from '../../features/home/context/HomeMotionContext';
import { HomeScreen } from '../../features/home/screens/HomeScreen';
import { NotebookScreen } from '../../features/lessons/screens/NotebookScreen';
import {
  getCachedFavoriteLessons,
  subscribeFavoriteLessonsCache,
} from '../../features/lessons/services/lessons';
import { StreakInfoSheet } from '../../features/practice/components/StreakInfoSheet';
import {
  checkAndApplyStreakShield,
  getActiveStreakDays,
  getDailyXp,
  isStreakCompletedToday,
  usePracticeState,
} from '../../features/practice/services/practiceStorage';
import { StudyTrackSheet } from '../../features/study/components/StudyTrackSheet';
import { StudyHubScreen } from '../../features/study/screens/StudyHubScreen';
import { setStudyTrack, useStudyProfile } from '../../features/study/services/studyStorage';
import { getStudyTrackMeta, type StudyTrackId } from '../../features/study/types';
import { beginAppTransition } from '../../shared/context/TransitionMotionContext';
import { useActionToast } from '../../shared/hooks/useActionToast';
import { useConnectivity } from '../../shared/hooks/useConnectivity';
import { useKeyboardHeight } from '../../shared/hooks/useKeyboardHeight';
import { useReducedMotion } from '../../shared/hooks/useReducedMotion';
import { useResponsiveLayout } from '../../shared/hooks/useResponsiveLayout';
import { useTodayDateKey } from '../../shared/hooks/useTodayDateKey';
import { computeHeroGeometry } from '../../shared/layout/heroGeometry';
import * as Haptics from '../../shared/services/haptics';
import { setToastDefaultBottomOffset } from '../../shared/services/toastBus';
import {
  hasConfirmedAgeEligibility,
  saveAgeEligibilityConfirmation,
} from '../../shared/storage/localPreferences';
import { colors } from '../../shared/theme';
import type { RootStackParamList } from '../../shared/types';
import { ActionToast } from '../../shared/ui/ActionToast';
import { CachedInsetRelief, LIQUID_SHADOWS } from '../../shared/ui/CachedRelief';
import { ComicBackdrop } from '../../shared/ui/ComicBackdrop';
import { ROYAL_HERO_GRADIENT, RoyalHeroCanopyBackdrop } from '../../shared/ui/RoyalHeroCanopyBackdrop';
import type { AgeEligibilityGroup } from '../../shared/utils/ageEligibility';
import { StudioTabBar, type StudioTabId } from '../components/StudioTabBar';

// Spatial rail order matching the Split-Island dock: Rezolvă (0) -> Învață (1) -> Caiet (2)
const TAB_ORDER: Record<StudioTabId, 0 | 1 | 2> = {
  solve: 0,
  study: 1,
  notebook: 2,
};

// Tracks whether the one-shot LaunchSplash curtain handoff already completed in
// this JS process so post-deletion or navigation.reset remounts never replay a
// fake 920ms full-screen Splash curtain without the flying owl.
let coldLaunchHandoffCompleted = false;
let coldHomeRevealPlayed = false;

const MemoHomePane = memo(function MemoHomePane({
  active,
  animateSkyDome,
  splashCurtain,
  fromOnboardingCurtain,
  bottomClearance,
  studyTrackLabel,
  studyTrackChosen,
  streakDays,
  streakDoneToday,
  dailyXp,
  shieldsAvailable,
  isEveningAtRisk,
  wrongCount,
  pausedExam,
  captureActionRef,
  onOpenStudy,
  onChooseStudyTrack,
  onOpenStreak,
  onOpenNotebookTab,
}: {
  active: boolean;
  animateSkyDome: boolean;
  splashCurtain: boolean;
  fromOnboardingCurtain: boolean;
  bottomClearance: number;
  studyTrackLabel: string;
  studyTrackChosen: boolean;
  streakDays: number;
  streakDoneToday: boolean;
  dailyXp: number;
  shieldsAvailable: number;
  isEveningAtRisk: boolean;
  wrongCount: number;
  pausedExam: HomePausedExamBanner | null;
  captureActionRef: MutableRefObject<(() => void) | null>;
  onOpenStudy: () => void;
  onChooseStudyTrack: () => void;
  onOpenStreak: () => void;
  onOpenNotebookTab: () => void;
}) {
  return (
    <HomeScreen
      embedded
      active={active}
      animateSkyDome={animateSkyDome}
      splashCurtain={splashCurtain}
      fromOnboardingCurtain={fromOnboardingCurtain}
      bottomClearance={bottomClearance}
      studyTrackLabel={studyTrackLabel}
      studyTrackChosen={studyTrackChosen}
      streakDays={streakDays}
      streakDoneToday={streakDoneToday}
      dailyXp={dailyXp}
      shieldsAvailable={shieldsAvailable}
      isEveningAtRisk={isEveningAtRisk}
      wrongCount={wrongCount}
      pausedExam={pausedExam}
      captureActionRef={captureActionRef}
      onOpenStudy={onOpenStudy}
      onChooseStudyTrack={onChooseStudyTrack}
      onOpenStreak={onOpenStreak}
      onOpenNotebookTab={onOpenNotebookTab}
    />
  );
});

const MemoStudyPane = memo(function MemoStudyPane({ active, bottomClearance }: { active: boolean; bottomClearance: number }) {
  return <StudyHubScreen active={active} bottomClearance={bottomClearance} />;
});

const MemoNotebookPane = memo(function MemoNotebookPane({ active, bottomClearance }: { active: boolean; bottomClearance: number }) {
  return <NotebookScreen embedded active={active} bottomClearance={bottomClearance} />;
});

/**
 * Root 3-tab Profu studio shell hosted at route "Home".
 *
 * Frame 0 mounts ONLY HomeScreen ("Rezolvă") so cold startup stays instant.
 * Once the launch splash settles, Învață and Caiet pre-warm quietly offscreen
 * in staggered idle slices so tapping any tab glides smoothly at 60fps on the
 * Android RenderThread with zero first-tap freeze and zero display:none layout
 * thrash. StudioTabBar lives in its own bottom flex slot so scrolling content
 * can never bleed underneath the navigator.
 */
export function StudioScreen() {
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>();
  const frame = useSafeAreaFrame();
  const insets = useSafeAreaInsets();
  const { fontScale } = useResponsiveLayout(frame);
  const hero = computeHeroGeometry({
    width: frame.width,
    height: frame.height,
    topInset: insets.top,
    fontScale,
  });
  const stageWidth = Math.max(1, Math.round(frame.width));
  const fullCurtainHeight = Math.round(hero.height + hero.canopyRadius + 6);
  const dockClearance = 86 + Math.max(insets.bottom, 16);
  const reducedMotion = useReducedMotion();
  const motionReady = useContext(HomeMotionReadyContext);
  const { authSessionKey, access, status: commercialStatus, refresh: refreshAccess } = useCommercial();
  const { online } = useConnectivity();
  const homeSurfaceEverReadyRef = useRef(Boolean(access) || commercialStatus === 'unavailable' || !online);
  if (Boolean(access) || commercialStatus === 'unavailable' || !online) {
    homeSurfaceEverReadyRef.current = true;
  }
  const homeSurfaceReady = homeSurfaceEverReadyRef.current;
  const hasAccessRef = useRef(homeSurfaceReady);
  hasAccessRef.current = homeSurfaceReady;
  const [screenFocused, setScreenFocused] = useState(true);
  const screenFocusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const screenFocusedRef = useRef(true);
  const { keyboardVisible } = useKeyboardHeight(screenFocused);
  const profile = useStudyProfile();
  const practiceState = usePracticeState();
  const examDraft = useExamDraft();

  const [activeTab, setActiveTab] = useState<StudioTabId>('solve');
  const [settledTab, setSettledTab] = useState<StudioTabId>('solve');
  const [mountedTabs, setMountedTabs] = useState<{ study: boolean; notebook: boolean }>({
    study: false,
    notebook: false,
  });
  const [savedLessonsCount, setSavedLessonsCount] = useState<number>(
    () => getCachedFavoriteLessons()?.length ?? 0,
  );
  const [statusBarReady, setStatusBarReady] = useState(reducedMotion);
  const [homeTrackSheetOpen, setHomeTrackSheetOpen] = useState(false);
  const [homeTrackSheetEverOpened, setHomeTrackSheetEverOpened] = useState(false);
  const [homeStreakSheetOpen, setHomeStreakSheetOpen] = useState(false);
  const [homeStreakSheetEverOpened, setHomeStreakSheetEverOpened] = useState(false);
  const { todayKey, isEvening } = useTodayDateKey();
  const [ageConsentConfirmed, setAgeConsentConfirmed] = useState<boolean>(
    () => hasConfirmedAgeEligibility(),
  );
  const [startedOnOnboarding, setStartedOnOnboarding] = useState<boolean>(
    () => !hasConfirmedAgeEligibility(),
  );
  const [homePrewarmed, setHomePrewarmed] = useState<boolean>(
    () => hasConfirmedAgeEligibility(),
  );
  const homePrewarmedRef = useRef(homePrewarmed);
  homePrewarmedRef.current = homePrewarmed;
  const [postOnboardingReveal, setPostOnboardingReveal] = useState<boolean>(
    () => hasConfirmedAgeEligibility(),
  );
  const [openedFromOnboarding, setOpenedFromOnboarding] = useState(false);
  const [offlineCurtainVisible, setOfflineCurtainVisible] = useState(false);
  const [onboardingFromReset, setOnboardingFromReset] = useState(
    () => !hasConfirmedAgeEligibility() && coldLaunchHandoffCompleted,
  );
  const [playColdHomeSplashCurtain] = useState(
    () => hasConfirmedAgeEligibility() && !coldHomeRevealPlayed,
  );
  const initialAgeConfirmedRef = useRef(ageConsentConfirmed);

  useEffect(() => {
    if (ageConsentConfirmed || motionReady) {
      coldLaunchHandoffCompleted = true;
    }
    if (ageConsentConfirmed && motionReady) {
      coldHomeRevealPlayed = true;
    }
  }, [ageConsentConfirmed, motionReady]);
  const { toast, showToast } = useActionToast();
  const captureActionRef = useRef<(() => void) | null>(null);
  const railPosition = useRef(new Animated.Value(TAB_ORDER.solve)).current;
  const curtainDissolve = useRef(new Animated.Value(0)).current;
  const curtainTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const curtainFramesRef = useRef<number[]>([]);
  const curtainAnimsRef = useRef<Animated.CompositeAnimation[]>([]);
  const activeTabRef = useRef<StudioTabId>('solve');
  const effectiveHomeMotionReady = motionReady && postOnboardingReveal;

  const clearCurtainHandoff = useCallback(() => {
    curtainTimersRef.current.forEach((timer) => clearTimeout(timer));
    curtainTimersRef.current = [];
    curtainFramesRef.current.forEach((frameId) => cancelAnimationFrame(frameId));
    curtainFramesRef.current = [];
    curtainAnimsRef.current.forEach((anim) => anim.stop());
    curtainAnimsRef.current = [];
    curtainDissolve.stopAnimation();
  }, [curtainDissolve]);

  useEffect(() => () => {
    clearCurtainHandoff();
  }, [clearCurtainHandoff]);

  // Keep the Caiet dock badge synchronized live whenever lessons finish
  // prewarming, arrive after Google sign-in, are saved/removed, or clear on
  // Google sign-out.
  useEffect(() => {
    const syncCount = () => {
      const next = getCachedFavoriteLessons()?.length ?? 0;
      setSavedLessonsCount((current) => (current === next ? current : next));
    };
    syncCount();
    return subscribeFavoriteLessonsCache(syncCount);
  }, [authSessionKey]);

  // Flip StatusBar icons strictly after Home entrance finishes landing so Android
  // WindowInsetsController never triggers a mid-animation window relayout hitch.
  useEffect(() => {
    if (reducedMotion) {
      setStatusBarReady(true);
      return undefined;
    }
    if (!effectiveHomeMotionReady) {
      setStatusBarReady(false);
      return undefined;
    }
    const timer = setTimeout(() => setStatusBarReady(true), 1_380);
    return () => clearTimeout(timer);
  }, [effectiveHomeMotionReady, reducedMotion]);

  // Pre-warm Home quietly underneath WelcomeOnboardingScreen right after
  // onboarding entrance settles so confirming age unveils an already-mounted
  // Home identically to Splash -> Home with zero cold-mount freeze.
  useEffect(() => {
    if (ageConsentConfirmed || homePrewarmed || !motionReady) return undefined;
    if (reducedMotion) {
      setHomePrewarmed(true);
      return undefined;
    }
    const delayMs = onboardingFromReset ? 760 : 1_340;
    const timer = setTimeout(() => {
      setHomePrewarmed(true);
    }, delayMs);
    return () => {
      clearTimeout(timer);
    };
  }, [ageConsentConfirmed, homePrewarmed, motionReady, onboardingFromReset, reducedMotion]);

  // Pre-warm camera permission status and offscreen tabs strictly AFTER Home
  // reveal settles so zero native bridge IPC or tab mounts contend with the curtain.
  useEffect(() => {
    if (!effectiveHomeMotionReady || !ageConsentConfirmed) return undefined;
    const permissionTimer = setTimeout(() => {
      void warmCameraPermissionCache();
    }, 1_550);
    const appStateSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void warmCameraPermissionCache();
    });
    const studyTimer = setTimeout(() => {
      setMountedTabs((current) => (current.study ? current : { ...current, study: true }));
    }, 1_900);
    const notebookTimer = setTimeout(() => {
      setMountedTabs((current) => (current.notebook ? current : { ...current, notebook: true }));
    }, 2_600);
    return () => {
      appStateSub.remove();
      clearTimeout(permissionTimer);
      clearTimeout(studyTimer);
      clearTimeout(notebookTimer);
    };
  }, [ageConsentConfirmed, effectiveHomeMotionReady]);

  useFocusEffect(useCallback(() => {
    setToastDefaultBottomOffset(dockClearance + 12);
    screenFocusedRef.current = true;
    if (screenFocusTimerRef.current) {
      clearTimeout(screenFocusTimerRef.current);
      screenFocusTimerRef.current = null;
    }
    const nextSavedCount = getCachedFavoriteLessons()?.length ?? 0;
    setSavedLessonsCount((prev) => (prev === nextSavedCount ? prev : nextSavedCount));
    // Defer idle motion focus/blur flips past the ~340-390ms stack spring so
    // leaving or returning to Home never wakes looping animations mid-slide.
    screenFocusTimerRef.current = setTimeout(() => {
      screenFocusTimerRef.current = null;
      if (!screenFocusedRef.current) return;
      setScreenFocused(true);
    }, 370);

    const confirmed = hasConfirmedAgeEligibility();
    setAgeConsentConfirmed((prev) => (prev === confirmed ? prev : confirmed));
    if (!confirmed) {
      clearCurtainHandoff();
      if (initialAgeConfirmedRef.current) setOnboardingFromReset(true);
      setStartedOnOnboarding(true);
      setOpenedFromOnboarding(false);
      setHomePrewarmed(false);
      setOfflineCurtainVisible(false);
      setPostOnboardingReveal(false);
      curtainDissolve.setValue(0);
      activeTabRef.current = 'solve';
      setActiveTab('solve');
      setSettledTab('solve');
      railPosition.setValue(TAB_ORDER.solve);
      setMountedTabs({ study: false, notebook: false });
      setHomeTrackSheetOpen(false);
    }
    return () => {
      setToastDefaultBottomOffset(null);
      screenFocusedRef.current = false;
      if (screenFocusTimerRef.current) {
        clearTimeout(screenFocusTimerRef.current);
        screenFocusTimerRef.current = null;
      }
      screenFocusTimerRef.current = setTimeout(() => {
        screenFocusTimerRef.current = null;
        if (!screenFocusedRef.current) setScreenFocused(false);
      }, 390);
    };
  }, [clearCurtainHandoff, curtainDissolve, dockClearance, railPosition]));

  useEffect(() => () => {
    if (screenFocusTimerRef.current) {
      clearTimeout(screenFocusTimerRef.current);
      screenFocusTimerRef.current = null;
    }
  }, []);

  // Smooth pure-GPU horizontal slide aligned with Split-Island tab order.
  useEffect(() => {
    const target = TAB_ORDER[activeTab];
    railPosition.stopAnimation();
    if (reducedMotion) {
      railPosition.setValue(target);
      setSettledTab(activeTab);
      return undefined;
    }

    let cancelled = false;
    const anim = Animated.spring(railPosition, {
      toValue: target,
      stiffness: 760,
      damping: 52,
      mass: 0.9,
      overshootClamping: true,
      restDisplacementThreshold: 0.002,
      restSpeedThreshold: 0.02,
      useNativeDriver: true,
    });
    anim.start(({ finished }) => {
      if (!cancelled && finished) {
        setSettledTab(activeTab);
      }
    });

    const settleGuard = setTimeout(() => {
      if (!cancelled) setSettledTab(activeTab);
    }, 340);

    return () => {
      cancelled = true;
      clearTimeout(settleGuard);
      anim.stop();
    };
  }, [activeTab, railPosition, reducedMotion]);

  const selectTab = useCallback((next: StudioTabId) => {
    if (activeTabRef.current === next) return;
    if (Keyboard.isVisible()) Keyboard.dismiss();
    activeTabRef.current = next;
    setActiveTab(next);
    if (next === 'study') {
      setMountedTabs((current) => (current.study ? current : { ...current, study: true }));
    } else if (next === 'notebook') {
      setMountedTabs((current) => (current.notebook ? current : { ...current, notebook: true }));
    }
  }, []);

  useEffect(() => {
    if (activeTab === 'solve') return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!screenFocusedRef.current || activeTabRef.current === 'solve') return false;
      selectTab('solve');
      return true;
    });
    return () => subscription.remove();
  }, [activeTab, selectTab]);

  const openStudyTab = useCallback(() => selectTab('study'), [selectTab]);
  const openNotebookTab = useCallback(() => selectTab('notebook'), [selectTab]);
  const openHomeTrackPicker = useCallback(() => {
    Haptics.selection();
    setHomeTrackSheetEverOpened(true);
    setHomeTrackSheetOpen(true);
  }, []);
  const openHomeStreakSheet = useCallback(() => {
    Haptics.selection();
    setHomeStreakSheetEverOpened(true);
    setHomeStreakSheetOpen(true);
  }, []);
  const startPracticeFromStreak = useCallback(() => {
    beginAppTransition();
    navigation.navigate('PracticeSession', { mode: practiceState.wrongQuestionIds.length > 0 ? 'mistakes' : 'quick' });
  }, [navigation, practiceState.wrongQuestionIds.length]);

  // Auto-protect active streak with an earned Streak Shield on startup or midnight rollover.
  useEffect(() => {
    if (!ageConsentConfirmed) return;
    checkAndApplyStreakShield(todayKey);
  }, [ageConsentConfirmed, todayKey]);
  const handleSelectHomeTrack = useCallback((next: StudyTrackId) => {
    setStudyTrack(next);
    const meta = getStudyTrackMeta(next);
    showToast({ message: `Nivel activ: ${meta.label}`, tone: 'lime' });
  }, [showToast]);
  const handleQuickCapture = useCallback(() => {
    if (Keyboard.isVisible()) Keyboard.dismiss();
    if (captureActionRef.current) {
      captureActionRef.current();
      return;
    }
    const pending = getPreparedPendingAnalysis();
    if (pending) {
      beginAppTransition();
      if (pending.schemaVersion === 3) navigation.navigate('MathProcessing', { ...pending, origin: 'home' });
      else navigation.navigate('Processing', { ...pending, origin: 'home' });
      return;
    }
    selectTab('solve');
    void refreshAccess();
    showToast({
      message: 'Verificăm accesul înainte să deschidem camera.',
      tone: 'neutral',
    });
  }, [navigation, refreshAccess, selectTab, showToast]);
  // Persist age confirmation & optional track right on CTA tap so Home updates
  // quietly behind Onboarding solid purple curtain before the reveal starts.
  const handlePrepareAgeConfirm = useCallback((group: AgeEligibilityGroup, track: StudyTrackId | null): boolean => {
    saveAgeEligibilityConfirmation(group);
    if (track) {
      setStudyTrack(track);
    }
    checkAndApplyStreakShield(todayKey);
    initialAgeConfirmedRef.current = true;
    coldLaunchHandoffCompleted = true;
    setOpenedFromOnboarding(true);
    clearCurtainHandoff();
    const alreadyWarm = homePrewarmedRef.current;
    if (!alreadyWarm) {
      // Mount Home once Onboarding curtain finishes covering the screen so
      // zero native view inflation contends with the 420ms curtain sweep down.
      const mountTimer = setTimeout(() => {
        setHomePrewarmed(true);
      }, 420);
      curtainTimersRef.current.push(mountTimer);
    }
    return alreadyWarm;
  }, [clearCurtainHandoff, todayKey]);

  // Arm Home full-screen curtain lift while Onboarding stays mounted and
  // dissolves its static purple backdrop invisibly (identical to LaunchSplash).
  const handleRevealHomeFromOnboarding = useCallback((): boolean => {
    if (!hasAccessRef.current) {
      return false;
    }
    setPostOnboardingReveal(true);
    return true;
  }, []);

  // Finalize handoff strictly after Home reveal lands (or immediately under
  // reduced motion / ReadinessScreen fallback), unmounting Onboarding cleanly.
  const handleConfirmAgeEligibility = useCallback((group: AgeEligibilityGroup, track: StudyTrackId | null) => {
    saveAgeEligibilityConfirmation(group);
    if (track) {
      setStudyTrack(track);
    }
    initialAgeConfirmedRef.current = true;
    coldLaunchHandoffCompleted = true;
    setOpenedFromOnboarding(true);
    clearCurtainHandoff();

    if (reducedMotion) {
      setHomePrewarmed(true);
      setOfflineCurtainVisible(false);
      setPostOnboardingReveal(true);
      setAgeConsentConfirmed(true);
      return;
    }

    if (!hasAccessRef.current) {
      // Online access-resolving fallback: Home renders cream ReadinessScreen
      // instead of HomeSurface curtain, so dissolve a solid Royal-Violet veil smoothly.
      curtainDissolve.setValue(0);
      setOfflineCurtainVisible(true);
      setAgeConsentConfirmed(true);
      setPostOnboardingReveal(true);
      const frameId = requestAnimationFrame(() => {
        const dissolveAnim = Animated.timing(curtainDissolve, {
          toValue: 1,
          duration: 220,
          easing: Easing.linear,
          useNativeDriver: true,
        });
        curtainAnimsRef.current.push(dissolveAnim);
        dissolveAnim.start();
        const finishTimer = setTimeout(() => {
          setOfflineCurtainVisible(false);
        }, 250);
        curtainTimersRef.current.push(finishTimer);
      });
      curtainFramesRef.current.push(frameId);
      return;
    }

    setHomePrewarmed(true);
    setPostOnboardingReveal(true);
    setAgeConsentConfirmed(true);
  }, [clearCurtainHandoff, curtainDissolve, reducedMotion]);
  const handleOpenLegalFromConsent = useCallback(() => {
    beginAppTransition();
    navigation.navigate('Legal');
  }, [navigation]);

  const railAnimatedStyle = useMemo(
    () => ({
      width: stageWidth * 3,
      transform: [
        {
          translateX: railPosition.interpolate({
            inputRange: [0, 1, 2],
            outputRange: [0, -stageWidth, -stageWidth * 2],
          }),
        },
      ],
    }),
    [railPosition, stageWidth],
  );

  const offlineCurtainStyle = useMemo(
    () => ({
      opacity: curtainDissolve.interpolate({
        inputRange: [0, 1],
        outputRange: [1, 0],
        extrapolate: 'clamp',
      }),
    }),
    [curtainDissolve],
  );

  const pausedExam = useMemo<HomePausedExamBanner | null>(() => {
    if (!examDraft) return null;
    const draftVariant = getExamSimulationById(examDraft.variantId);
    if (!draftVariant) return null;
    const draftGuide = getExamGuide(examDraft.examId);
    const draftItems = getScopeItems(draftVariant, examDraft.scope);
    return {
      variantId: examDraft.variantId,
      scope: examDraft.scope,
      guideTitle: draftGuide.shortTitle,
      scopeTitle: getScopeTitle(examDraft.scope),
      answered: countDraftAnsweredItems(examDraft, draftItems),
      total: draftItems.length,
      remaining: formatExamCountdown(examDraft.secondsLeft),
    };
  }, [examDraft]);

  const notebookBadgeCount = savedLessonsCount
    + profile.favoriteFormulaIds.length
    + practiceState.wrongQuestionIds.length;
  const streakDays = getActiveStreakDays(practiceState, todayKey);
  const streakDoneToday = isStreakCompletedToday(practiceState, todayKey);
  const dailyXp = getDailyXp(practiceState, todayKey);
  const shieldsAvailable = practiceState.shieldsAvailable;
  const isEveningAtRisk = isEvening && streakDays > 0 && !streakDoneToday;
  const wrongCount = practiceState.wrongQuestionIds.length;
  const trackShortLabel = getStudyTrackMeta(profile.track).shortLabel;
  const hasStudyAlerts = wrongCount > 0 || Boolean(pausedExam);

  const showHomeLayer = ageConsentConfirmed || homePrewarmed;
  const fromOnboardingFlow = startedOnOnboarding || onboardingFromReset || openedFromOnboarding;
  const useHomeSplashCurtain = (playColdHomeSplashCurtain || fromOnboardingFlow) && homeSurfaceReady;

  return (
    <View style={styles.stageRoot}>
      {showHomeLayer ? (
        <View
          pointerEvents={ageConsentConfirmed ? 'auto' : 'none'}
          importantForAccessibility={ageConsentConfirmed ? 'yes' : 'no-hide-descendants'}
          accessibilityElementsHidden={!ageConsentConfirmed}
          style={styles.homeLayer}
        >
          <HomeMotionReadyContext.Provider value={effectiveHomeMotionReady}>
            <View style={styles.root}>
              <ComicBackdrop />
              {ageConsentConfirmed && statusBarReady && screenFocused && activeTab === 'solve' && !homeSurfaceReady ? (
                <StatusBar style="dark" />
              ) : null}
              <View style={styles.contentStage}>
                <Animated.View
                  collapsable={false}
                  style={[styles.rail, railAnimatedStyle]}
                >
                  {/* Pane 0: Rezolvă (Home) */}
                  <View
                    pointerEvents={activeTab === 'solve' ? 'auto' : 'none'}
                    importantForAccessibility={activeTab === 'solve' ? 'yes' : 'no-hide-descendants'}
                    style={[styles.pane, { width: stageWidth }]}
                  >
                    <MemoHomePane
                      active={ageConsentConfirmed && screenFocused && settledTab === 'solve' && activeTab === 'solve'}
                      animateSkyDome={false}
                      splashCurtain={useHomeSplashCurtain}
                      fromOnboardingCurtain={fromOnboardingFlow}
                      bottomClearance={dockClearance + 8}
                      studyTrackLabel={trackShortLabel}
                      studyTrackChosen={profile.hasChosenTrack}
                      streakDays={streakDays}
                      streakDoneToday={streakDoneToday}
                      dailyXp={dailyXp}
                      shieldsAvailable={shieldsAvailable}
                      isEveningAtRisk={isEveningAtRisk}
                      wrongCount={wrongCount}
                      pausedExam={pausedExam}
                      captureActionRef={captureActionRef}
                      onOpenStudy={openStudyTab}
                      onChooseStudyTrack={openHomeTrackPicker}
                      onOpenStreak={openHomeStreakSheet}
                      onOpenNotebookTab={openNotebookTab}
                    />
                  </View>

                  {/* Pane 1: Învață */}
                  <View
                    pointerEvents={activeTab === 'study' ? 'auto' : 'none'}
                    importantForAccessibility={activeTab === 'study' ? 'yes' : 'no-hide-descendants'}
                    style={[styles.pane, { width: stageWidth }]}
                  >
                    {mountedTabs.study ? (
                      <MemoStudyPane
                        active={ageConsentConfirmed && screenFocused && settledTab === 'study' && activeTab === 'study'}
                        bottomClearance={dockClearance + 22}
                      />
                    ) : null}
                  </View>

                  {/* Pane 2: Caiet */}
                  <View
                    pointerEvents={activeTab === 'notebook' ? 'auto' : 'none'}
                    importantForAccessibility={activeTab === 'notebook' ? 'yes' : 'no-hide-descendants'}
                    style={[styles.pane, { width: stageWidth }]}
                  >
                    {mountedTabs.notebook ? (
                      <MemoNotebookPane
                        active={ageConsentConfirmed && screenFocused && settledTab === 'notebook' && activeTab === 'notebook'}
                        bottomClearance={keyboardVisible ? 16 : dockClearance + 22}
                      />
                    ) : null}
                  </View>
                </Animated.View>
              </View>

              {!keyboardVisible ? (
                <StudioTabBar
                  activeTab={activeTab}
                  ready={effectiveHomeMotionReady}
                  active={ageConsentConfirmed && screenFocused}
                  enterDelay={useHomeSplashCurtain ? 440 : 0}
                  enterDuration={useHomeSplashCurtain ? 520 : 0}
                  notebookBadgeCount={notebookBadgeCount}
                  studyDot={hasStudyAlerts}
                  onSelect={selectTab}
                  onQuickCapture={handleQuickCapture}
                />
              ) : null}

              {homeTrackSheetEverOpened ? (
                <StudyTrackSheet
                  visible={homeTrackSheetOpen}
                  selectedTrack={profile.hasChosenTrack ? profile.track : null}
                  onSelect={handleSelectHomeTrack}
                  onClose={() => setHomeTrackSheetOpen(false)}
                />
              ) : null}

              {homeStreakSheetEverOpened ? (
                <StreakInfoSheet
                  visible={homeStreakSheetOpen}
                  practiceState={practiceState}
                  onClose={() => setHomeStreakSheetOpen(false)}
                  onStartQuickPractice={startPracticeFromStreak}
                />
              ) : null}

              <ActionToast toast={toast} bottomOffset={dockClearance + 14} />
            </View>
          </HomeMotionReadyContext.Provider>
        </View>
      ) : null}

      {!ageConsentConfirmed ? (
        <WelcomeOnboardingScreen
          active={screenFocused && motionReady}
          ready={motionReady}
          animateCanopy={onboardingFromReset}
          splashCurtain={!onboardingFromReset}
          onPrepareConfirm={handlePrepareAgeConfirm}
          onRevealHome={handleRevealHomeFromOnboarding}
          onConfirm={handleConfirmAgeEligibility}
          onOpenLegal={handleOpenLegalFromConsent}
        />
      ) : null}

      {/* Fallback dissolve veil used strictly when access is absent (ReadinessScreen) */}
      {offlineCurtainVisible ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.handoffCurtainOuter,
            {
              height: fullCurtainHeight,
              borderBottomLeftRadius: hero.canopyRadius,
              borderBottomRightRadius: hero.canopyRadius,
            },
            offlineCurtainStyle,
          ]}
        >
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
}

const styles = StyleSheet.create({
  stageRoot: {
    flex: 1,
    backgroundColor: colors.canvas,
    overflow: 'hidden',
  },
  homeLayer: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 0,
  },
  fill: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  handoffCurtainOuter: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 20,
    overflow: 'hidden',
    backgroundColor: colors.splashRoyal,
  },
  root: {
    flex: 1,
    backgroundColor: colors.canvas,
  },
  contentStage: {
    flex: 1,
    minHeight: 0,
    overflow: 'hidden',
  },
  rail: {
    flex: 1,
    minHeight: 0,
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  pane: {
    height: '100%',
    minHeight: 0,
    overflow: 'hidden',
  },
});
