import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { StackNavigationProp } from '@react-navigation/stack';
import * as ImagePicker from 'expo-image-picker';
import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import { HomeSurface, type HomePausedExamBanner } from '../components/HomeSurface';
import { ReadinessScreen } from '../../../shared/ui/ReadinessScreen';
import { useCommercial } from '../../access/context/CommercialContext';
import { beginAppTransition } from '../../../shared/context/TransitionMotionContext';
import { useReducedMotion } from '../../../shared/hooks/useReducedMotion';
import { useConnectivity } from '../../../shared/hooks/useConnectivity';
import { useScreenMotionActive } from '../../../shared/hooks/useTransitionSettled';
import * as Haptics from '../../../shared/services/haptics';
import {
  discardPendingAnalysis,
  getPreparedPendingAnalysis,
  preparePendingAnalysisOnStartup,
  subscribePendingAnalysis,
  type PendingAnalysis,
} from '../../analysis/services/pendingAnalysis';
import {
  getCachedFavoriteLessons,
  subscribeFavoriteLessonsCache,
} from '../../lessons/services/lessons';
import { prewarmNotebookPresentations } from '../../lessons/utils/notebookPresentation';
import { warmMathDrafts } from '../../math/services/mathDraft';
import { assertSessionActive, captureSession, SessionChangedError } from '../../../shared/services/sessionGuard';
import { isLikelyOffline, probeConnectivity } from '../../../shared/services/connectivity';
import { emitAppToast } from '../../../shared/services/toastBus';
import { hasSeenHomeGuide, markHomeGuideSeen } from '../../../shared/storage/localPreferences';
import type { FlowMode, RootStackParamList } from '../../../shared/types';
import { allowancePresentation, offlineAllowancePresentation } from '../../access/utils/commercialPresentation';

type Navigation = StackNavigationProp<RootStackParamList>;

type NotebookPreview = {
  latestTitle: string | null;
  count: number;
};

function readNotebookPreview(): NotebookPreview {
  const lessons = getCachedFavoriteLessons();
  if (!lessons || lessons.length === 0) return { latestTitle: null, count: 0 };
  const first = lessons[0];
  return {
    latestTitle: first.title.trim() || first.topic.trim() || null,
    count: lessons.length,
  };
}

export type HomeScreenProps = {
  embedded?: boolean;
  active?: boolean;
  animateSkyDome?: boolean;
  splashCurtain?: boolean;
  fromOnboardingCurtain?: boolean;
  bottomClearance?: number;
  studyTrackLabel?: string;
  studyTrackChosen?: boolean;
  streakDays?: number;
  streakDoneToday?: boolean;
  dailyXp?: number;
  shieldsAvailable?: number;
  isEveningAtRisk?: boolean;
  wrongCount?: number;
  pausedExam?: HomePausedExamBanner | null;
  captureActionRef?: MutableRefObject<(() => void) | null>;
  onOpenStudy?: () => void;
  onChooseStudyTrack?: () => void;
  onOpenStreak?: () => void;
  onOpenNotebookTab?: () => void;
};

export function HomeScreen(props?: HomeScreenProps) {
  const {
    embedded = false,
    active = true,
    animateSkyDome = true,
    splashCurtain = false,
    fromOnboardingCurtain = false,
    bottomClearance = 8,
    studyTrackLabel,
    studyTrackChosen = true,
    streakDays = 0,
    streakDoneToday = false,
    dailyXp = 0,
    shieldsAvailable = 0,
    isEveningAtRisk = false,
    wrongCount = 0,
    pausedExam = null,
    captureActionRef,
    onOpenStudy,
    onChooseStudyTrack,
    onOpenStreak,
    onOpenNotebookTab,
  } = props ?? {};
  const navigation = useNavigation<Navigation>();
  const {
    authSessionKey,
    access,
    refresh: refreshCommercialAccess,
    status: commercialStatus,
    refreshIfStale: refreshCommercialAccessIfStale,
  } = useCommercial();
  const { online } = useConnectivity();
  const [mode, setMode] = useState<FlowMode>('solve');
  const [galleryBusy, setGalleryBusy] = useState(false);
  const [galleryError, setGalleryError] = useState<string | null>(null);
  const [pendingAnalysis, setPendingAnalysis] = useState<PendingAnalysis | null>(() => getPreparedPendingAnalysis() ?? null);
  const [notebookPreview, setNotebookPreview] = useState<NotebookPreview>(() => readNotebookPreview());
  const [guideDismissed, setGuideDismissed] = useState<boolean>(() => hasSeenHomeGuide());
  const reducedMotion = useReducedMotion();
  const screenFocused = useScreenMotionActive(navigation, reducedMotion, { initiallySettled: true });
  const homeFocused = screenFocused && active;
  const homeSurfaceShownOnce = useRef(Boolean(access) || commercialStatus === 'unavailable' || !online);
  const navigationLocked = useRef(false);
  const galleryLocked = useRef(false);
  const coldStartSettled = useRef(false);
  const warmTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mounted = useRef(true);
  const focused = useRef(true);

  const cancelPendingWarmup = useCallback(() => {
    if (warmTimerRef.current) {
      clearTimeout(warmTimerRef.current);
      warmTimerRef.current = null;
    }
  }, []);

  useEffect(() => () => {
    mounted.current = false;
    cancelPendingWarmup();
  }, [cancelPendingWarmup]);

  useEffect(() => {
    const syncPreview = () => {
      setNotebookPreview((previous) => {
        const next = readNotebookPreview();
        return previous.latestTitle === next.latestTitle && previous.count === next.count ? previous : next;
      });
    };
    const syncPending = () => {
      setPendingAnalysis((previous) => {
        const next = getPreparedPendingAnalysis() ?? null;
        return previous?.requestId === next?.requestId && previous?.mode === next?.mode ? previous : next;
      });
    };
    syncPreview();
    syncPending();
    setGalleryError(null);
    const unsubLessons = subscribeFavoriteLessonsCache?.(syncPreview);
    const unsubPending = subscribePendingAnalysis?.(syncPending);
    return () => {
      unsubLessons?.();
      unsubPending?.();
    };
  }, [authSessionKey]);

  useFocusEffect(useCallback(() => {
    focused.current = true;
    navigationLocked.current = false;
    galleryLocked.current = false;
    setGalleryBusy((prev) => (prev ? false : prev));
    // Immediately synchronize in-memory pending banner and Caiet preview on
    // focus so returning from an analysis never flashes stale state.
    setNotebookPreview((previous) => {
      const next = readNotebookPreview();
      return previous.latestTitle === next.latestTitle && previous.count === next.count ? previous : next;
    });
    setPendingAnalysis((previous) => {
      const next = getPreparedPendingAnalysis() ?? null;
      return previous?.requestId === next?.requestId && previous?.mode === next?.mode ? previous : next;
    });
    return () => {
      focused.current = false;
      cancelPendingWarmup();
    };
  }, [cancelPendingWarmup]));

  const animateSkyDomeRef = useRef(animateSkyDome);
  animateSkyDomeRef.current = animateSkyDome;
  const splashCurtainRef = useRef(splashCurtain);
  splashCurtainRef.current = splashCurtain;

  // Keep background warmups paused while Home is pre-warmed behind WelcomeOnboardingScreen
  // so age selection never contends with disk/cache work on the JS thread.
  useEffect(() => {
    if (!homeFocused) {
      cancelPendingWarmup();
      return undefined;
    }
    let alive = true;
    const warmDelayMs = !coldStartSettled.current && (animateSkyDomeRef.current || splashCurtainRef.current) ? 1_550 : 120;
    cancelPendingWarmup();
    warmTimerRef.current = setTimeout(() => {
      warmTimerRef.current = null;
      coldStartSettled.current = true;
      if (!alive || !focused.current || galleryLocked.current || navigationLocked.current) return;
      try { warmMathDrafts(captureSession()); } catch { /* Ignore when session is not yet ready. */ }
      try { prewarmNotebookPresentations(getCachedFavoriteLessons()); } catch { /* Ignore cache prewarm errors. */ }
      void preparePendingAnalysisOnStartup().then((pending) => {
        if (alive && focused.current && !galleryLocked.current) setPendingAnalysis(pending);
      });
      if (!isLikelyOffline()) {
        void refreshCommercialAccessIfStale();
      }
    }, warmDelayMs);
    return () => {
      alive = false;
      cancelPendingWarmup();
    };
  }, [cancelPendingWarmup, homeFocused, refreshCommercialAccessIfStale]);

  const activeMode = pendingAnalysis?.mode ?? mode;

  const chooseMode = useCallback((next: FlowMode) => {
    if (next === activeMode || pendingAnalysis || galleryLocked.current) return;
    Haptics.selection();
    setGalleryError(null);
    setMode(next);
  }, [activeMode, pendingAnalysis]);

  const dismissGuide = useCallback(() => {
    Haptics.selection();
    markHomeGuideSeen();
    setGuideDismissed(true);
  }, []);

  const clearGalleryError = useCallback(() => setGalleryError(null), []);

  const discardPending = useCallback(() => {
    if (navigationLocked.current || galleryLocked.current) return;
    Haptics.selection();
    discardPendingAnalysis();
    setPendingAnalysis(null);
    setGalleryError(null);
  }, []);

  const resume = useCallback(() => {
    const pending = getPreparedPendingAnalysis();
    if (!pending) {
      setPendingAnalysis(null);
      return false;
    }
    if (pending.schemaVersion === 3) navigation.navigate('MathProcessing', { ...pending, origin: 'home' });
    else navigation.navigate('Processing', { ...pending, origin: 'home' });
    return true;
  }, [navigation]);

  const isOfflineHome = !online || (!access && commercialStatus === 'unavailable');

  const reconnectNow = useCallback(() => {
    void probeConnectivity({ force: true, timeoutMs: 2_200 }).then((onlineNow) => {
      if (onlineNow) {
        void refreshCommercialAccess();
      } else {
        emitAppToast({
          message: 'Încă nu există conexiune',
          subtitle: 'Formulele, exersarea, simulările și calculatorul merg offline.',
          tone: 'offline',
          durationMs: 3_200,
        });
      }
    });
  }, [refreshCommercialAccess]);

  const notifyOfflinePhotoTool = useCallback(() => {
    Haptics.notification(Haptics.NotificationFeedbackType.Warning);
    emitAppToast({
      message: 'Rezolvarea foto necesită internet',
      subtitle: 'Formulele, exersarea, simulările și calculatorul merg offline.',
      tone: 'offline',
      actionLabel: 'Reîncearcă',
      onAction: reconnectNow,
      durationMs: 3_800,
    });
  }, [reconnectNow]);

  const openCapture = useCallback(() => {
    if (navigationLocked.current || galleryLocked.current) return;
    if (isOfflineHome || isLikelyOffline()) {
      notifyOfflinePhotoTool();
      return;
    }
    cancelPendingWarmup();
    navigationLocked.current = true;
    beginAppTransition();
    if (!resume()) navigation.navigate('Capture', { mode });
  }, [cancelPendingWarmup, isOfflineHome, mode, navigation, notifyOfflinePhotoTool, resume]);

  useEffect(() => {
    if (!captureActionRef) return undefined;
    if (!access && !isOfflineHome) {
      captureActionRef.current = null;
      return undefined;
    }
    captureActionRef.current = openCapture;
    return () => {
      if (captureActionRef.current === openCapture) {
        captureActionRef.current = null;
      }
    };
  }, [access, captureActionRef, isOfflineHome, openCapture]);

  const openMath = useCallback(() => {
    if (navigationLocked.current || galleryLocked.current) return;
    cancelPendingWarmup();
    navigationLocked.current = true;
    beginAppTransition();
    if (!resume()) navigation.navigate('MathInput', { mode });
  }, [cancelPendingWarmup, mode, navigation, resume]);

  const openNotebook = useCallback(() => {
    if (navigationLocked.current || galleryLocked.current) return;
    if (onOpenNotebookTab) {
      onOpenNotebookTab();
      return;
    }
    cancelPendingWarmup();
    navigationLocked.current = true;
    beginAppTransition();
    navigation.navigate('Notebook');
  }, [cancelPendingWarmup, navigation, onOpenNotebookTab]);

  const openGallery = useCallback(async () => {
    if (galleryLocked.current || navigationLocked.current) return;
    if (isOfflineHome || isLikelyOffline()) {
      notifyOfflinePhotoTool();
      return;
    }
    cancelPendingWarmup();
    if (getPreparedPendingAnalysis()) {
      navigationLocked.current = true;
      if (resume()) {
        beginAppTransition();
        return;
      }
      navigationLocked.current = false;
    }
    galleryLocked.current = true;
    setGalleryError(null);
    setGalleryBusy(true);
    let pickedUri: string | null = null;
    try {
      const session = captureSession();
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        allowsMultipleSelection: false,
        quality: 1,
        exif: false,
      });
      const asset = result.assets?.[0];
      pickedUri = asset?.uri ?? null;
      assertSessionActive(session);
      if (!focused.current || result.canceled) {
        if (pickedUri) {
          void import('../../capture/services/temporaryImages')
            .then(({ deleteTransientCapturedSource }) => deleteTransientCapturedSource(pickedUri!))
            .catch(() => undefined);
        }
        return;
      }
      if (!asset?.uri || asset.width <= 0 || asset.height <= 0) {
        if (pickedUri) {
          void import('../../capture/services/temporaryImages')
            .then(({ deleteTransientCapturedSource }) => deleteTransientCapturedSource(pickedUri!))
            .catch(() => undefined);
        }
        throw new Error('invalid-image');
      }
      const image = { uri: asset.uri, width: asset.width, height: asset.height, source: 'gallery' as const };
      navigationLocked.current = true;
      Haptics.notification(Haptics.NotificationFeedbackType.Success);
      beginAppTransition();
      navigation.navigate('Review', { mode, image });
    } catch (error) {
      if (error instanceof SessionChangedError) {
        if (pickedUri) {
          void import('../../capture/services/temporaryImages')
            .then(({ deleteTransientCapturedSource }) => deleteTransientCapturedSource(pickedUri!))
            .catch(() => undefined);
        }
        return;
      }
      if (mounted.current && focused.current) {
        setGalleryError('Fotografia nu s-a deschis. Încearcă alta.');
        Haptics.notification(Haptics.NotificationFeedbackType.Error);
      }
    } finally {
      galleryLocked.current = false;
      if (mounted.current) setGalleryBusy(false);
    }
  }, [cancelPendingWarmup, isOfflineHome, mode, navigation, notifyOfflinePhotoTool, resume]);

  const handleOpenGallery = useCallback(() => {
    void openGallery();
  }, [openGallery]);

  const openAllowance = useCallback(() => {
    if (navigationLocked.current || galleryLocked.current) return;
    if (isOfflineHome) {
      reconnectNow();
      return;
    }
    navigationLocked.current = true;
    beginAppTransition();
    navigation.navigate('Paywall', { source: 'home', ...(access ? { access } : {}) });
  }, [access, isOfflineHome, navigation, reconnectNow]);

  const openSettings = useCallback(() => {
    if (navigationLocked.current || galleryLocked.current) return;
    navigationLocked.current = true;
    beginAppTransition();
    navigation.navigate('Settings');
  }, [navigation]);

  const openQuickPractice = useCallback(() => {
    if (navigationLocked.current || galleryLocked.current) return;
    navigationLocked.current = true;
    beginAppTransition();
    navigation.navigate('PracticeSession', { mode: wrongCount > 0 ? 'mistakes' : 'quick' });
  }, [navigation, wrongCount]);

  const openPausedExam = useCallback(() => {
    if (!pausedExam || navigationLocked.current || galleryLocked.current) return;
    navigationLocked.current = true;
    beginAppTransition();
    navigation.navigate('ExamSimulation', {
      variantId: pausedExam.variantId,
      scope: pausedExam.scope,
    });
  }, [navigation, pausedExam]);

  if (!access && !isOfflineHome && !homeSurfaceShownOnce.current) {
    return <ReadinessScreen
      busy={commercialStatus === 'resolving'}
      manageStatusBar={!embedded}
      bottomClearance={embedded ? bottomClearance : 0}
      title={commercialStatus === 'resolving' ? 'Actualizăm accesul' : 'Nu putem verifica accesul'}
      message="Ecranul principal se deschide după confirmarea contului și a limitei de azi. Caietul poate fi citit separat, inclusiv offline."
      onRetry={() => void refreshCommercialAccess()}
      onNotebook={openNotebook}
    />;
  }

  homeSurfaceShownOnce.current = true;
  const effectiveAccess = isOfflineHome ? null : access;
  const allowance = effectiveAccess ? allowancePresentation(effectiveAccess) : offlineAllowancePresentation();
  const pendingKind = pendingAnalysis
    ? (pendingAnalysis.schemaVersion === 3 ? 'written' : 'photo')
    : null;

  return (
    <HomeSurface
      mode={activeMode}
      focused={homeFocused}
      pending={Boolean(pendingAnalysis)}
      pendingKind={pendingKind}
      galleryBusy={galleryBusy}
      galleryError={galleryError}
      allowance={allowance}
      resetAt={effectiveAccess?.resetAt ?? null}
      remaining={effectiveAccess ? effectiveAccess.remaining : undefined}
      limit={effectiveAccess ? effectiveAccess.limit : undefined}
      premiumActive={Boolean(effectiveAccess?.premium.active)}
      latestLessonTitle={notebookPreview.latestTitle}
      savedLessonsCount={notebookPreview.count}
      studyTrackLabel={studyTrackLabel}
      studyTrackChosen={studyTrackChosen}
      streakDays={streakDays}
      streakDoneToday={streakDoneToday}
      dailyXp={dailyXp}
      shieldsAvailable={shieldsAvailable}
      isEveningAtRisk={isEveningAtRisk}
      wrongCount={wrongCount}
      pausedExam={pausedExam}
      showGuide={!guideDismissed}
      embedded={embedded}
      animateSkyDome={animateSkyDome}
      splashCurtain={splashCurtain}
      fromOnboardingCurtain={fromOnboardingCurtain}
      bottomClearance={bottomClearance}
      onDismissGuide={dismissGuide}
      onClearGalleryError={clearGalleryError}
      onDiscardPending={discardPending}
      onMode={chooseMode}
      onCapture={openCapture}
      onGallery={handleOpenGallery}
      onMath={openMath}
      onNotebook={openNotebook}
      onStudy={onOpenStudy}
      onChooseStudyTrack={onChooseStudyTrack}
      onOpenStreak={onOpenStreak}
      onQuickPractice={openQuickPractice}
      onResumeExam={pausedExam ? openPausedExam : undefined}
      onSettings={openSettings}
      onAllowance={openAllowance}
    />
  );
}
