import type { StackScreenProps } from '@react-navigation/stack';
import { LinearGradient } from 'expo-linear-gradient';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Pressable, Share, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useSafeAreaFrame, useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { beginAppTransition } from '../../../shared/context/TransitionMotionContext';
import { useActionToast } from '../../../shared/hooks/useActionToast';
import { useReducedMotion } from '../../../shared/hooks/useReducedMotion';
import { useResponsiveLayout } from '../../../shared/hooks/useResponsiveLayout';
import { useTodayDateKey } from '../../../shared/hooks/useTodayDateKey';
import { useScreenMotionActive, useTransitionSettled } from '../../../shared/hooks/useTransitionSettled';
import * as Haptics from '../../../shared/services/haptics';
import {
  hasSeenSaveCoach,
  markSaveCoachSeen,
  mathReadingScaleBadge,
  nextMathReadingScale,
  setMathReadingScale,
  useMathReadingScale,
} from '../../../shared/storage/localPreferences';
import { colors, fonts, radii, typography } from '../../../shared/theme';
import type { RootStackParamList } from '../../../shared/types';
import { ActionToast } from '../../../shared/ui/ActionToast';
import { AppIcon } from '../../../shared/ui/AppIcon';
import {
  CachedInsetRelief,
  CachedOutsetShadow,
  CachedSurface,
  LIQUID_SHADOWS,
} from '../../../shared/ui/CachedRelief';
import { ComicBackdrop } from '../../../shared/ui/ComicBackdrop';
import { ComicButton } from '../../../shared/ui/ComicButton';
import { ComicTabBar, type ComicTabOption } from '../../../shared/ui/ComicTabBar';
import { ConfettiBurst } from '../../../shared/ui/ConfettiBurst';
import { IconButton } from '../../../shared/ui/IconButton';
import { RoyalHeroCanopyBackdrop } from '../../../shared/ui/RoyalHeroCanopyBackdrop';
import { Mascot, type MascotPose } from '../../../shared/ui/Mascot';
import { MiniGlyph } from '../../../shared/ui/MiniGlyph';
import { PressableScale } from '../../../shared/ui/PressableScale';
import { SpotlightAura } from '../../../shared/ui/SpotlightAura';
import { Text } from '../../../shared/ui/Typography';
import { FeedbackSheet } from '../../feedback/components/FeedbackSheet';
import { MathDocumentView } from '../../math/components/MathDocumentView';
import { contentToAccessibleText } from '../../math/utils/mathContent';
import type { MathDocumentDefinition, MathDocumentTone } from '../../math/utils/mathDocument';
import { getActiveStreakDays, getDailyXp, usePracticeState } from '../../practice/services/practiceStorage';
import { DAILY_XP_GOAL } from '../../practice/utils/practiceEngine';
import { RemoveFromNotebookModal } from '../components/RemoveFromNotebookModal';
import { setLessonFavorite, subscribeLessonFavoriteChanges } from '../services/lessons';
import { formatLessonShareMessage } from '../utils/lessonShare';

type Props = StackScreenProps<RootStackParamList, 'Summary'>;
type SummaryTab = 'answer' | 'ideas';

const takeawayTones: MathDocumentTone[] = ['cyan', 'peach', 'lime'];

export function SummaryScreen({ navigation, route }: Props) {
  const frame = useSafeAreaFrame();
  const { gutter, isNarrow, isShort, isLargeText } = useResponsiveLayout(frame);
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const transitionSettled = useTransitionSettled(navigation, reducedMotion);
  const motionActive = useScreenMotionActive(navigation, reducedMotion);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [feedbackEverOpened, setFeedbackEverOpened] = useState(false);
  const [saved, setSaved] = useState(route.params.isFavorite ?? false);
  const { toast, showToast } = useActionToast();
  const [saveBusy, setSaveBusy] = useState(false);
  const [removeConfirmOpen, setRemoveConfirmOpen] = useState(false);
  const [removeEverOpened, setRemoveEverOpened] = useState(false);
  const [removingFromNotebook, setRemovingFromNotebook] = useState(false);
  const [removeError, setRemoveError] = useState(false);
  const [showSaveCoach, setShowSaveCoach] = useState(false);
  const { todayKey } = useTodayDateKey();
  const practiceState = usePracticeState();
  const streakDays = getActiveStreakDays(practiceState, todayKey);
  const dailyXp = getDailyXp(practiceState, todayKey);
  const readingScale = useMathReadingScale();
  const [celebrationReady, setCelebrationReady] = useState(reducedMotion);
  const [hasWideHorizontalScroll, setHasWideHorizontalScroll] = useState(false);
  const [tabState, setTabState] = useState<{ tab: SummaryTab; direction: -1 | 0 | 1 }>({
    tab: 'answer',
    direction: 0,
  });
  const activeTab = tabState.tab;

  const heroPop = useRef(new Animated.Value(reducedMotion ? 1 : 0.88)).current;
  const saveStamp = useRef(new Animated.Value(1)).current;
  const coachReveal = useRef(new Animated.Value(0)).current;
  const cardShiftX = useRef(new Animated.Value(0)).current;
  const ribbonSweep = useRef(new Animated.Value(0)).current;

  const mountedRef = useRef(true);
  const celebrationPlayedRef = useRef(false);
  const coachCloseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveLocked = useRef(false);
  const removedToastPending = useRef(false);
  const previousTab = useRef<SummaryTab>('answer');
  const lesson = route.params.lesson;
  const isCheck = lesson.mode === 'check';
  const isPositive = !isCheck || lesson.verdict === 'correct';
  const isPartial = lesson.verdict === 'partially_correct';
  const hasTakeaways = lesson.takeaways.length > 0;
  const bottomSpace = Math.max(insets.bottom, 8);
  const stepCountLabel = `${lesson.steps.length} ${lesson.steps.length === 1 ? 'pas' : 'pași'}`;

  const mascotPose: MascotPose = isPositive ? 'cheer' : isPartial ? 'point' : 'oops';
  const verdictEyebrow = !isCheck
    ? 'REZOLVARE ÎNCHEIATĂ'
    : lesson.verdict === 'correct'
      ? 'REZOLVARE CORECTĂ'
      : isPartial
        ? 'EȘTI FOARTE APROAPE'
        : 'ȘTIM CE TREBUIE CORECTAT';
  const sticker = !isCheck ? 'GATA!' : lesson.verdict === 'correct' ? 'BRAVO!' : isPartial ? 'APROAPE!' : 'DE CORECTAT';

  const summaryTabs = useMemo<readonly ComicTabOption<SummaryTab>[]>(() => [
    {
      value: 'answer',
      label: '★ Răspuns',
      activeFill: colors.violet,
      activeText: colors.paper,
    },
    {
      value: 'ideas',
      label: 'Idei cheie',
      badge: lesson.takeaways.length,
      activeFill: colors.cyan,
      activeText: colors.ink,
      badgeFill: colors.lime,
      badgeText: colors.ink,
    },
  ], [lesson.takeaways.length]);

  const playRibbonSweep = useCallback(() => {
    if (reducedMotion || !motionActive) return;
    ribbonSweep.stopAnimation();
    ribbonSweep.setValue(0);
    Animated.timing(ribbonSweep, {
      toValue: 1,
      duration: 560,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [motionActive, reducedMotion, ribbonSweep]);

  const switchTab = useCallback((next: SummaryTab) => {
    setTabState((current) => (current.tab === next
      ? current
      : { tab: next, direction: next === 'ideas' ? 1 : -1 }));
  }, []);

  const swipeToIdeas = useCallback(() => {
    if (!hasTakeaways || activeTab === 'ideas') return;
    Haptics.selection();
    switchTab('ideas');
  }, [activeTab, hasTakeaways, switchTab]);

  const swipeToAnswer = useCallback(() => {
    if (!hasTakeaways || activeTab === 'answer') return;
    Haptics.selection();
    switchTab('answer');
  }, [activeTab, hasTakeaways, switchTab]);

  const swipeGesture = useMemo(
    () => Gesture.Pan()
      .enabled(!hasWideHorizontalScroll)
      .activeOffsetX([-34, 34])
      .failOffsetY([-12, 12])
      .onEnd((event) => {
        if (event.translationX < -60 || event.velocityX < -520) {
          scheduleOnRN(swipeToIdeas);
        } else if (event.translationX > 60 || event.velocityX > 520) {
          scheduleOnRN(swipeToAnswer);
        }
      }),
    [hasWideHorizontalScroll, swipeToAnswer, swipeToIdeas],
  );

  const summaryDocument = useMemo<MathDocumentDefinition>(() => {
    if (activeTab === 'ideas' && hasTakeaways) {
      return {
        accessibilityLabel: [
          'Ideile importante',
          ...lesson.takeaways.map((item) => contentToAccessibleText(item.content)),
        ].join('. '),
        variant: 'summary',
        sections: lesson.takeaways.map((item, index) => ({
          kind: 'takeaway' as const,
          index: index + 1,
          content: item.content,
          tone: takeawayTones[index % takeawayTones.length],
        })),
      };
    }

    return {
      accessibilityLabel: [
        contentToAccessibleText(lesson.finalAnswer),
        contentToAccessibleText(lesson.summary),
      ].join('. '),
      variant: 'summary',
      sections: [
        {
          kind: 'answer',
          label: isCheck ? '★ REZULTATUL CORECT' : '★ RĂSPUNS FINAL',
          caption: isCheck ? 'Compară acest rezultat cu rezolvarea ta.' : 'Rezultatul obținut după toți pașii.',
          content: lesson.finalAnswer,
        },
        { kind: 'section_title', eyebrow: 'PE SCURT', title: 'Cum am ajuns la rezultat' },
        { kind: 'content', content: lesson.summary },
      ],
    };
  }, [activeTab, hasTakeaways, isCheck, lesson.finalAnswer, lesson.summary, lesson.takeaways]);

  // Immediately stop all Summary animations whenever a screen transition begins.
  useEffect(() => {
    if (motionActive) return;
    heroPop.stopAnimation();
    saveStamp.stopAnimation();
    cardShiftX.stopAnimation();
    ribbonSweep.stopAnimation();
    cardShiftX.setValue(0);
    ribbonSweep.setValue(0);
  }, [cardShiftX, heroPop, motionActive, ribbonSweep, saveStamp]);

  useEffect(() => {
    if (reducedMotion || motionActive) {
      setCelebrationReady(true);
    }
  }, [motionActive, reducedMotion]);

  useEffect(() => {
    celebrationPlayedRef.current = false;
  }, [route.params.lessonId]);

  useEffect(() => {
    if (!celebrationReady || !motionActive || celebrationPlayedRef.current) return;
    celebrationPlayedRef.current = true;
    Haptics.notification(isPositive
      ? Haptics.NotificationFeedbackType.Success
      : Haptics.NotificationFeedbackType.Warning);
    if (reducedMotion) {
      heroPop.setValue(1);
      return;
    }
    Animated.spring(heroPop, {
      toValue: 1,
      tension: 220,
      friction: 14,
      useNativeDriver: true,
    }).start();
    playRibbonSweep();
  }, [celebrationReady, heroPop, isPositive, motionActive, playRibbonSweep, reducedMotion]);

  useLayoutEffect(() => {
    if (previousTab.current === activeTab) return;
    previousTab.current = activeTab;
    if (reducedMotion || !motionActive || tabState.direction === 0) return;

    const direction = tabState.direction;
    cardShiftX.stopAnimation();
    cardShiftX.setValue(direction * 11);
    Animated.spring(cardShiftX, {
      toValue: 0,
      stiffness: 620,
      damping: 44,
      mass: 0.85,
      overshootClamping: true,
      restDisplacementThreshold: 0.25,
      restSpeedThreshold: 1,
      useNativeDriver: true,
    }).start();
    playRibbonSweep();
  }, [activeTab, cardShiftX, motionActive, playRibbonSweep, reducedMotion, tabState.direction]);

  useEffect(() => {
    if (!celebrationReady || saved || hasSeenSaveCoach()) return;
    const timer = setTimeout(() => {
      setShowSaveCoach(true);
      if (reducedMotion) {
        coachReveal.setValue(1);
      } else {
        Animated.spring(coachReveal, {
          toValue: 1,
          tension: 240,
          friction: 16,
          useNativeDriver: true,
        }).start();
      }
    }, 700);
    return () => clearTimeout(timer);
  }, [celebrationReady, coachReveal, reducedMotion, saved]);

  useEffect(() => () => {
    mountedRef.current = false;
    if (coachCloseTimer.current) clearTimeout(coachCloseTimer.current);
    heroPop.stopAnimation();
    saveStamp.stopAnimation();
    coachReveal.stopAnimation();
    cardShiftX.stopAnimation();
    ribbonSweep.stopAnimation();
  }, [cardShiftX, coachReveal, heroPop, ribbonSweep, saveStamp]);

  const dismissSaveCoach = () => {
    markSaveCoachSeen();
    if (coachCloseTimer.current) clearTimeout(coachCloseTimer.current);
    if (reducedMotion) {
      coachReveal.setValue(0);
      setShowSaveCoach(false);
      return;
    }
    Animated.timing(coachReveal, {
      toValue: 0,
      duration: 130,
      easing: Easing.in(Easing.quad),
      useNativeDriver: true,
    }).start();
    coachCloseTimer.current = setTimeout(() => setShowSaveCoach(false), 135);
  };

  const closeSummary = () => {
    beginAppTransition();
    if (navigation.canGoBack()) navigation.goBack();
    else navigation.popToTop();
  };

  const reviewSteps = () => {
    Haptics.selection();
    beginAppTransition();
    navigation.replace('Lesson', {
      lesson,
      lessonId: route.params.lessonId,
      isFavorite: saved,
      source: route.params.source ?? (saved ? 'notebook' : 'flow'),
    });
  };

  const cycleReadingScale = () => {
    Haptics.selection();
    setMathReadingScale(nextMathReadingScale(readingScale));
    playRibbonSweep();
  };

  const shareLesson = () => {
    Haptics.selection();
    void Share.share({
      title: lesson.title,
      message: formatLessonShareMessage(lesson),
    }).catch(() => undefined);
  };

  useEffect(() => {
    if (removeConfirmOpen) setRemoveEverOpened(true);
  }, [removeConfirmOpen]);

  useEffect(() => subscribeLessonFavoriteChanges((changedLessonId, nextFavorite) => {
    if (changedLessonId === route.params.lessonId) {
      setSaved(nextFavorite);
    }
  }), [route.params.lessonId]);

  const toggleSaved = async () => {
    if (saveLocked.current || removingFromNotebook) return;
    if (saved) {
      Haptics.selection();
      setRemoveError(false);
      setRemoveConfirmOpen(true);
      return;
    }
    saveLocked.current = true;
    setSaved(true);
    setSaveBusy(true);
    if (!reducedMotion) {
      saveStamp.stopAnimation();
      Animated.sequence([
        Animated.timing(saveStamp, {
          toValue: 1.06,
          duration: 90,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.spring(saveStamp, {
          toValue: 1,
          tension: 250,
          friction: 15,
          useNativeDriver: true,
        }),
      ]).start();
    }
    if (showSaveCoach) dismissSaveCoach();
    markSaveCoachSeen();
    showToast({
      message: 'Lecție salvată în Caiet',
      subtitle: lesson.title,
      tone: 'gold',
      durationMs: 2400,
    });
    try {
      await setLessonFavorite(route.params.lessonId, true);
      if (mountedRef.current) {
        Haptics.notification(Haptics.NotificationFeedbackType.Success);
      }
    } catch {
      if (!mountedRef.current) return;
      setSaved(false);
      showToast({
        message: 'Nu am putut salva în Caiet',
        subtitle: 'Verifică conexiunea la internet și încearcă din nou.',
        tone: 'error',
        durationMs: 3000,
      });
      Haptics.notification(Haptics.NotificationFeedbackType.Error);
    } finally {
      saveLocked.current = false;
      if (mountedRef.current) {
        setSaveBusy(false);
      }
    }
  };

  const confirmRemoveFromNotebook = async () => {
    if (removingFromNotebook || saveLocked.current) return;
    setRemovingFromNotebook(true);
    setRemoveError(false);
    try {
      await setLessonFavorite(route.params.lessonId, false);
      if (!mountedRef.current) return;
      Haptics.notification(Haptics.NotificationFeedbackType.Success);
      setSaved(false);
      removedToastPending.current = true;
      setRemovingFromNotebook(false);
      setRemoveConfirmOpen(false);
    } catch {
      if (!mountedRef.current) return;
      setRemoveError(true);
      setRemovingFromNotebook(false);
      Haptics.notification(Haptics.NotificationFeedbackType.Error);
    }
  };

  const ribbonGradient: readonly [string, string] = activeTab === 'ideas'
    ? ['#67E7F5', '#17A6B8']
    : isPositive
      ? ['#D5FA38', '#86BA00']
      : ['#FFAE92', '#EB643F'];
  const ribbonBgGrad: readonly [string, string] = activeTab === 'ideas'
    ? ['#F0FCFE', '#FFFFFF']
    : isPositive
      ? ['#F8FFE6', '#FFFFFF']
      : ['#FFF6F2', '#FFFFFF'];
  const coachAnimatedStyle = useMemo(
    () => ({
      opacity: coachReveal.interpolate({ inputRange: [0, 0.8, 1], outputRange: [0, 1, 1] }),
      transform: [
        { translateY: coachReveal.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) },
        { scale: coachReveal.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] }) },
      ],
    }),
    [coachReveal],
  );
  const ribbonSweepStyle = useMemo(
    () => ({
      opacity: ribbonSweep.interpolate({ inputRange: [0, 0.15, 0.85, 1], outputRange: [0, 0.78, 0.78, 0] }),
      transform: [
        { translateX: ribbonSweep.interpolate({ inputRange: [0, 1], outputRange: [-90, 420] }) },
        { skewX: '-24deg' },
      ],
    }),
    [ribbonSweep],
  );

  return (
    <View style={styles.safe}>
      <ComicBackdrop />

      {/* Full-bleed curved 3D Liquid-Glass Celebration Summary Canopy */}
      <View style={styles.canopyWrap}>
        <CachedOutsetShadow
          borderRadius={28}
          topFlat
          shadow={LIQUID_SHADOWS.canopyArchOutset}
          padTop={0}
          padX={0}
          padBottom={32}
        />
        <View
          style={[
            styles.canopy,
            isShort && styles.canopyShort,
            hasTakeaways && styles.canopyWithTabs,
            { paddingTop: insets.top ?? 0 },
          ]}
        >
          <LinearGradient
            colors={isPositive
              ? ['#823EFF', '#5A1EE0', '#380E9F']
              : ['#C83B67', '#8622A2', '#44138F']}
            start={{ x: 0.06, y: 0 }}
            end={{ x: 0.94, y: 1 }}
            style={styles.fill}
          />
          <RoyalHeroCanopyBackdrop
            rimRadius={28}
            showGradient={false}
            bottomRightAccent={isPositive ? '#D8FF3E' : '#FFD447'}
          />

          <View style={[styles.heroRow, { paddingHorizontal: gutter }, isShort && styles.heroRowShort]}>
          <Animated.View style={[styles.celebration, isShort && styles.celebrationShort, { transform: [{ scale: heroPop }] }]}>
            <SpotlightAura size={isShort ? 74 : 86} tone="onViolet" active={motionActive} />
            <View pointerEvents="none" style={[styles.mascotGlassDisc, isShort && styles.mascotGlassDiscShort]}>
              <CachedSurface
                borderRadius={isShort ? 31 : 35}
                backgroundColor="rgba(255, 255, 255, 0.14)"
                borderWidth={1.1}
                borderColor="rgba(255, 255, 255, 0.28)"
                shadow={LIQUID_SHADOWS.mascotStageSurface}
                padTop={8}
                padX={14}
                padBottom={20}
              />
            </View>
            <Mascot pose={mascotPose} size={isShort ? 68 : 78} active={motionActive} interactive style={styles.mascot} />
          </Animated.View>

          <View style={styles.heroCopy}>
            <View style={styles.heroBadgeRow}>
              <View style={styles.verdictPill}>
                <CachedSurface
                  borderRadius={radii.pill}
                  backgroundColor={isPositive ? colors.lime : colors.gold}
                  borderWidth={1.1}
                  borderColor={isPositive ? '#F4FFA6' : '#FFF1A6'}
                  shadow={isPositive ? LIQUID_SHADOWS.limeOutset : LIQUID_SHADOWS.goldSoftOutset}
                  padTop={6}
                  padX={10}
                  padBottom={16}
                />
                <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={styles.verdictPillText}>{sticker}</Text>
              </View>
              <Text style={styles.eyebrow}>{verdictEyebrow}</Text>
            </View>
            <Text style={[styles.title, isNarrow && styles.titleNarrow, isShort && styles.titleShort]}>
              {lesson.headline}
            </Text>
            <View style={styles.heroMetaRow}>
              <Text numberOfLines={1} style={styles.heroMetaSummary}>
                {lesson.topic} · {stepCountLabel}
              </Text>
              {streakDays > 0 ? (
                <View style={styles.heroStreakBadge}>
                  <AppIcon name="streak" size={12} />
                  <Text style={styles.heroStreakText}>
                    {streakDays}z · {Math.min(dailyXp, DAILY_XP_GOAL)}/{DAILY_XP_GOAL} XP
                  </Text>
                </View>
              ) : null}
            </View>
          </View>

          <IconButton
            label="Închide recapitularea"
            onPress={closeSummary}
            size={40}
            backdrop={
              <CachedOutsetShadow
                borderRadius={20}
                shadow={LIQUID_SHADOWS.canopyGlassOutset}
                padTop={10}
                padX={14}
                padBottom={18}
              />
            }
          >
            <MiniGlyph name="close" size={18} color={colors.violetDeep} />
          </IconButton>
        </View>
        </View>
        {isPositive && celebrationReady && motionActive ? (
          <View
            pointerEvents="none"
            style={[
              styles.confettiOverlay,
              {
                left: gutter + (isShort ? 37 : 42),
                top: (insets.top ?? 0) + (isShort ? 42 : 50),
              },
            ]}
          >
            <ConfettiBurst />
          </View>
        ) : null}
      </View>

      {hasTakeaways ? (
        <View style={[styles.tabsWrap, { paddingHorizontal: gutter }]}>
          <ComicTabBar
            compact
            options={summaryTabs}
            value={activeTab}
            onChange={switchTab}
          />
        </View>
      ) : null}

      <View style={[styles.main, { paddingHorizontal: gutter }, !hasTakeaways && styles.mainNoTabs]}>
        <View style={styles.documentCardWrap}>
          <GestureDetector gesture={swipeGesture}>
            <Animated.View
              collapsable={false}
              style={[
                styles.cardMotion,
                { transform: [{ translateX: cardShiftX }] },
              ]}
            >
              <CachedOutsetShadow borderRadius={26} shadow={LIQUID_SHADOWS.cardOutset} />
              <View collapsable={false} style={styles.documentFrame}>
                <View style={styles.cardRibbon}>
                  <LinearGradient
                    pointerEvents="none"
                    colors={ribbonGradient}
                    start={{ x: 0, y: 0.5 }}
                    end={{ x: 1, y: 0.5 }}
                    style={styles.fill}
                  />
                  <Animated.View
                    pointerEvents="none"
                    style={[styles.cardRibbonSweep, ribbonSweepStyle]}
                  />
                </View>

                <View collapsable={false} style={styles.cardMetaBar}>
                  <LinearGradient
                    pointerEvents="none"
                    colors={ribbonBgGrad}
                    start={{ x: 0.5, y: 0 }}
                    end={{ x: 0.5, y: 1 }}
                    style={styles.fill}
                  />
                  <View collapsable={false} style={styles.pageStampPill}>
                    <CachedSurface
                      borderRadius={999}
                      backgroundColor="#FFFFFF"
                      borderWidth={1.1}
                      borderColor="#FFFFFF"
                      shadow={LIQUID_SHADOWS.chipSurface}
                      padTop={4}
                      padX={6}
                      padBottom={8}
                    />
                    <View style={styles.pageStampInner}>
                      <Text style={styles.pageStampGlyph}>{activeTab === 'ideas' ? '✦' : '★'}</Text>
                      <Text style={styles.pageStampText}>
                        {activeTab === 'ideas' ? 'IDEI DE REȚINUT' : 'REZULTAT FINAL'}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.cardMetaRight}>
                    <PressableScale
                      accessibilityRole="button"
                      accessibilityLabel={`Mărime text ${mathReadingScaleBadge(readingScale)}. Apasă pentru a mări sau reseta`}
                      hitSlop={6}
                      pressedScale={0.94}
                      haptic="selection"
                      onPress={cycleReadingScale}
                      contentStyle={styles.scalePill}
                    >
                      <CachedSurface
                        borderRadius={999}
                        backgroundColor={readingScale > 1 ? colors.violetSoft : '#FFFFFF'}
                        borderWidth={1.1}
                        borderColor={readingScale > 1 ? '#D3BFFC' : '#FFFFFF'}
                        shadow={LIQUID_SHADOWS.chipSurface}
                        padTop={4}
                        padX={6}
                        padBottom={8}
                      />
                      <View collapsable={false} style={styles.pillInner}>
                        <Text style={[styles.scalePillText, readingScale > 1 && styles.scalePillTextActive]}>
                          {mathReadingScaleBadge(readingScale)}
                        </Text>
                      </View>
                    </PressableScale>

                    <PressableScale
                      accessibilityRole="button"
                      accessibilityLabel="Revezi pașii rezolvării"
                      hitSlop={6}
                      pressedScale={0.94}
                      haptic="selection"
                      onPress={reviewSteps}
                      contentStyle={styles.reviewStepsPill}
                    >
                      <CachedSurface
                        borderRadius={999}
                        backgroundColor={colors.violetSoft}
                        borderWidth={1.1}
                        borderColor="#FFFFFF"
                        shadow={LIQUID_SHADOWS.chipSurface}
                        padTop={4}
                        padX={6}
                        padBottom={8}
                      />
                      <View collapsable={false} style={styles.pillInner}>
                        <Text style={styles.reviewStepsText}>← Pași</Text>
                      </View>
                    </PressableScale>
                  </View>
                </View>

                <View style={styles.documentInner}>
                  {transitionSettled ? (
                    <MathDocumentView definition={summaryDocument}
                      readingScale={readingScale}
                      transitionDirection={tabState.direction}
                      testID="summary-math-document"
                      onHorizontalScrollChange={setHasWideHorizontalScroll}
                    />
                  ) : null}
                </View>
              </View>
            </Animated.View>
          </GestureDetector>
        </View>
      </View>

      <View style={[styles.actionDock, { paddingHorizontal: gutter, paddingBottom: bottomSpace }]}>
        <View style={styles.secondaryActions}>
          <Animated.View style={[styles.saveActionWrap, { transform: [{ scale: saveStamp }] }]}>
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel={saved ? 'Scoate lecția din Caiet' : 'Salvează lecția în Caiet'}
              disabled={saveBusy || removingFromNotebook}
              dimWhenDisabled={false}
              pressedScale={0.965}
              haptic="selection"
              onPress={() => void toggleSaved()}
              backdrop={
                <CachedOutsetShadow
                  borderRadius={radii.pill}
                  shadow={saved ? LIQUID_SHADOWS.mintSoftOutset : LIQUID_SHADOWS.cardOutsetSoft}
                  padTop={6}
                  padX={11}
                  padBottom={15}
                />
              }
              contentStyle={[
                styles.saveAction,
                isLargeText && styles.secondaryActionLargeText,
                saved && styles.saveActionActive,
              ]}
            >
              <CachedInsetRelief
                borderRadius={radii.pill}
                shadow={saved ? LIQUID_SHADOWS.mintSoftInset : LIQUID_SHADOWS.cardInsetSoft}
              />
              <AppIcon name="bookmark" size={22} />
              <Text numberOfLines={isLargeText ? 2 : 1} adjustsFontSizeToFit={!isLargeText} minimumFontScale={0.85} style={styles.secondaryText}>
                {saved ? 'Salvată în Caiet' : 'Salvează în Caiet'}
              </Text>
              <View style={[styles.saveBadge, saved && styles.saveBadgeActive]}>
                <MiniGlyph name={saved ? 'check' : 'next'} size={13} color={saved ? colors.ink : colors.violetDeep} />
              </View>
            </PressableScale>
          </Animated.View>

          <PressableScale
            accessibilityRole="button"
            accessibilityLabel="Distribuie rezolvarea"
            pressedScale={0.96}
            haptic="selection"
            onPress={shareLesson}
            style={styles.homeActionWrap}
            backdrop={
              <CachedOutsetShadow
                borderRadius={radii.pill}
                shadow={LIQUID_SHADOWS.cardOutsetSoft}
                padTop={6}
                padX={11}
                padBottom={15}
              />
            }
            contentStyle={[styles.shareAction, isLargeText && styles.secondaryActionLargeText]}
          >
            <CachedInsetRelief borderRadius={radii.pill} shadow={LIQUID_SHADOWS.cardInsetSoft} />
            <Text style={styles.shareGlyph}>↗</Text>
            <Text numberOfLines={isLargeText ? 2 : 1} adjustsFontSizeToFit={!isLargeText} minimumFontScale={0.8} style={styles.shareLinkText}>Trimite</Text>
          </PressableScale>

          <PressableScale
            accessibilityRole="button"
            accessibilityLabel="Semnalează o greșeală în recapitulare"
            pressedScale={0.94}
            haptic="selection"
            onPress={() => {
              setFeedbackEverOpened(true);
              setFeedbackOpen(true);
            }}
            backdrop={
              <CachedOutsetShadow
                borderRadius={radii.pill}
                shadow={LIQUID_SHADOWS.cardOutsetSoft}
                padTop={6}
                padX={11}
                padBottom={15}
              />
            }
            contentStyle={[styles.reportButton, isLargeText && styles.secondaryActionLargeText]}
          >
            <CachedInsetRelief borderRadius={radii.pill} shadow={LIQUID_SHADOWS.cardInsetSoft} />
            <MiniGlyph name="flag" size={16} color={colors.inkSoft} />
          </PressableScale>
        </View>

        <ComicButton
          compact
          title={isCheck ? 'Verifică altă rezolvare' : 'Rezolvă altă problemă'}
          icon={isCheck ? 'verify' : 'camera'}
          tone="violet"
          onPress={() => {
            beginAppTransition();
            navigation.replace('Capture', { mode: lesson.mode });
          }}
        />
      </View>

      {showSaveCoach && !saved ? (
        <Animated.View
          accessibilityLiveRegion="polite"
          style={[
            styles.saveCoach,
            {
              left: gutter,
              right: gutter,
              bottom: bottomSpace + (isLargeText ? 168 : 134),
            },
            coachAnimatedStyle,
          ]}
        >
          <CachedOutsetShadow borderRadius={22} shadow={LIQUID_SHADOWS.cardOutset} />
          <View style={styles.saveCoachPointer} />
          <View style={styles.saveCoachIcon}>
            <AppIcon name="notebook" size={34} />
          </View>
          <View style={styles.saveCoachCopy}>
            <Text style={styles.saveCoachEyebrow}>MIC TRUC</Text>
            <Text style={styles.saveCoachTitle}>Păstrează lecția în Caiet</Text>
            <Text style={styles.saveCoachText}>O vei găsi acolo când vrei să repeți.</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Am înțeles"
            hitSlop={8}
            onPress={dismissSaveCoach}
            style={styles.saveCoachClose}
          >
            <MiniGlyph name="close" size={17} color={colors.ink} />
          </Pressable>
        </Animated.View>
      ) : null}
      {removeEverOpened ? (
        <RemoveFromNotebookModal
          visible={removeConfirmOpen}
          lessonTitle={lesson.title}
          description="Lecția va dispărea din Caietul tău. O poți salva din nou oricând cât ești aici."
          removing={removingFromNotebook}
          error={removeError}
          onConfirm={() => void confirmRemoveFromNotebook()}
          onCancel={() => {
            if (removingFromNotebook) return;
            setRemoveConfirmOpen(false);
          }}
          onAfterClose={() => {
            setRemoveError(false);
            if (removedToastPending.current) {
              removedToastPending.current = false;
              showToast({
                message: 'Scoasă din Caiet',
                subtitle: lesson.title,
                tone: 'rose',
                durationMs: 2400,
              });
            }
          }}
        />
      ) : null}
      {feedbackEverOpened ? (
        <FeedbackSheet visible={feedbackOpen} lessonId={route.params.lessonId} onClose={() => setFeedbackOpen(false)} />
      ) : null}
      <ActionToast toast={toast} bottomOffset={bottomSpace + 114} />
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.canvas },
  fill: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },

  canopyWrap: {
    width: '100%',
    position: 'relative',
    zIndex: 5,
  },
  confettiOverlay: {
    position: 'absolute',
    width: 0,
    height: 0,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 20,
  },
  canopy: {
    width: '100%',
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
    overflow: 'hidden',
    paddingBottom: 14,
    position: 'relative',
    zIndex: 1,
  },
  canopyShort: {
    paddingBottom: 10,
  },
  canopyWithTabs: {
    paddingBottom: 30,
  },
  heroMetaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  heroStreakBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(216, 255, 62, 0.2)',
    borderWidth: 1,
    borderColor: 'rgba(216, 255, 62, 0.45)',
  },
  heroStreakText: {
    fontFamily: fonts.bodyBold,
    fontSize: 10,
    lineHeight: 13,
    color: '#F6FFD2',
    includeFontPadding: false,
  },
  heroRow: {
    minHeight: 88,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingTop: 6,
    zIndex: 3,
  },
  heroRowShort: {
    minHeight: 76,
    gap: 8,
    paddingTop: 4,
  },
  canopyActionBtn: {
    borderRadius: 20,
    borderWidth: 1.1,
    borderColor: 'rgba(255, 255, 255, 0.92)',
    backgroundColor: '#FFFFFF',
  },
  celebration: { width: 84, height: 84, alignItems: 'center', justifyContent: 'center', position: 'relative', zIndex: 2 },
  celebrationShort: { width: 74, height: 74 },
  mascotGlassDisc: {
    position: 'absolute',
    width: 70,
    height: 70,
    borderRadius: 35,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mascotGlassDiscShort: {
    width: 62,
    height: 62,
    borderRadius: 31,
  },
  mascot: { zIndex: 6 },
  heroCopy: { flex: 1, minWidth: 0, gap: 3, zIndex: 8 },
  heroBadgeRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  verdictPill: {
    paddingHorizontal: 9,
    paddingVertical: 2.5,
    borderRadius: radii.pill,
    position: 'relative',
  },
  verdictPillText: {
    fontFamily: fonts.bodyBold,
    fontSize: 9.5,
    lineHeight: 13,
    letterSpacing: 0.4,
    color: colors.ink,
    includeFontPadding: false,
    zIndex: 2,
  },
  eyebrow: { flexShrink: 1, ...typography.kicker, fontSize: 10, color: 'rgba(242, 240, 255, 0.92)', includeFontPadding: false },
  title: {
    fontFamily: fonts.display,
    color: colors.paper,
    fontSize: 19,
    lineHeight: 22.5,
    textShadowColor: 'rgba(18, 6, 62, 0.28)',
    textShadowOffset: { width: 0, height: 1.5 },
    textShadowRadius: 3,
  },
  titleNarrow: { fontSize: 17.5, lineHeight: 21 },
  titleShort: { fontSize: 16.5, lineHeight: 19.5 },
  heroMetaSummary: {
    fontFamily: fonts.bodyMedium,
    color: 'rgba(240, 236, 255, 0.88)',
    fontSize: 11.5,
    lineHeight: 15,
    marginTop: 1,
  },

  tabsWrap: { marginTop: -20, marginBottom: 6, zIndex: 8 },
  main: { flex: 1, minHeight: 0, paddingTop: 2, zIndex: 2 },
  mainNoTabs: { paddingTop: 10 },

  // Pure-white 3D porcelain paper canvas
  documentCardWrap: {
    flex: 1,
    minHeight: 0,
    marginTop: 2,
    paddingBottom: 2,
  },
  cardMotion: {
    flex: 1,
    minHeight: 0,
    position: 'relative',
  },
  documentFrame: {
    flex: 1,
    minHeight: 0,
    overflow: 'hidden',
    borderRadius: 26,
    borderWidth: 1.15,
    borderColor: 'rgba(255, 255, 255, 0.96)',
    backgroundColor: '#FFFFFF',
  },
  cardRibbon: {
    height: 4.5,
    position: 'relative',
    overflow: 'hidden',
  },
  cardRibbonSweep: {
    position: 'absolute',
    top: -2,
    bottom: -2,
    left: 0,
    width: 72,
    backgroundColor: 'rgba(255, 255, 255, 0.72)',
  },
  cardMetaBar: {
    minHeight: 42,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(124, 60, 255, 0.08)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    position: 'relative',
  },
  cardMetaRight: {
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    zIndex: 2,
  },
  pillInner: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
  scalePill: {
    flexShrink: 0,
    minWidth: 38,
    minHeight: 28,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  scalePillText: {
    fontFamily: fonts.bodyBold,
    color: colors.ink,
    fontSize: 11,
    lineHeight: 15,
    paddingHorizontal: 1,
    includeFontPadding: false,
  },
  scalePillTextActive: {
    color: colors.violetDeep,
  },
  pageStampPill: {
    flexShrink: 1,
    minHeight: 28,
    borderRadius: 999,
    justifyContent: 'center',
    position: 'relative',
    zIndex: 2,
  },
  pageStampInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    zIndex: 2,
  },
  pageStampGlyph: {
    fontFamily: fonts.display,
    color: colors.violet,
    fontSize: 11,
    lineHeight: 15,
    includeFontPadding: false,
  },
  pageStampText: {
    fontFamily: fonts.bodyBold,
    color: colors.ink,
    fontSize: 10.5,
    lineHeight: 15,
    letterSpacing: 0.3,
    paddingHorizontal: 1,
    includeFontPadding: false,
  },
  reviewStepsPill: {
    flexShrink: 0,
    minHeight: 28,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  reviewStepsText: {
    fontFamily: fonts.bodyBold,
    color: colors.violetDeep,
    fontSize: 11,
    lineHeight: 15,
    paddingHorizontal: 1,
    includeFontPadding: false,
  },
  documentInner: { flex: 1, minHeight: 0, overflow: 'hidden', backgroundColor: '#FFFFFF' },

  actionDock: { backgroundColor: 'transparent', paddingTop: 6, gap: 7, zIndex: 3 },
  secondaryActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  saveActionWrap: { flex: 1.5 },
  saveAction: {
    height: 46,
    borderRadius: radii.pill,
    borderWidth: 1.1,
    borderColor: 'rgba(255, 255, 255, 0.94)',
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 11,
    overflow: 'hidden',
    position: 'relative',
  },
  saveActionActive: { backgroundColor: '#F3FFE0', borderColor: 'rgba(154, 206, 26, 0.55)' },
  saveBadge: {
    width: 22,
    height: 22,
    borderRadius: 999,
    backgroundColor: colors.violetSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveBadgeActive: {
    backgroundColor: colors.lime,
  },
  homeActionWrap: { flex: 0.85 },
  shareAction: {
    height: 46,
    borderRadius: radii.pill,
    borderWidth: 1.1,
    borderColor: 'rgba(255, 255, 255, 0.92)',
    backgroundColor: colors.violetSoft,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 10,
    overflow: 'hidden',
    position: 'relative',
  },
  shareGlyph: { fontFamily: fonts.display, color: colors.violetDeep, fontSize: 14, lineHeight: 16, includeFontPadding: false },
  shareLinkText: { fontFamily: fonts.bodyBold, color: colors.violetDeep, fontSize: 12.5 },
  reportButton: {
    width: 46,
    height: 46,
    borderRadius: radii.pill,
    borderWidth: 1.1,
    borderColor: 'rgba(255, 255, 255, 0.94)',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    position: 'relative',
  },
  secondaryActionLargeText: { height: 54 },
  secondaryText: { flexShrink: 1, fontFamily: fonts.bodyBold, color: colors.ink, fontSize: 12.5 },

  // Save coach tooltip
  saveCoach: {
    position: 'absolute',
    zIndex: 25,
    minHeight: 80,
    borderRadius: 22,
    borderWidth: 1.2,
    borderColor: 'rgba(164, 214, 34, 0.62)',
    backgroundColor: '#F5FFD6',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingHorizontal: 13,
    paddingVertical: 11,
  },
  saveCoachPointer: {
    position: 'absolute',
    left: '22%',
    bottom: -7,
    width: 14,
    height: 14,
    borderRightWidth: 1.25,
    borderBottomWidth: 1.25,
    borderColor: '#C9EB46',
    backgroundColor: '#F5FFD6',
    transform: [{ rotate: '45deg' }],
  },
  saveCoachIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: colors.paper,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveCoachCopy: { flex: 1, minWidth: 0 },
  saveCoachEyebrow: { ...typography.kicker, color: colors.violetDeep },
  saveCoachTitle: { fontFamily: fonts.displaySemi, color: colors.ink, fontSize: 16, lineHeight: 19, marginTop: 1 },
  saveCoachText: { fontFamily: fonts.bodyMedium, color: '#3F375D', fontSize: 12, lineHeight: 16, marginTop: 2 },
  saveCoachClose: {
    width: 30,
    height: 30,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(23, 19, 55, 0.12)',
    backgroundColor: colors.paper,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
