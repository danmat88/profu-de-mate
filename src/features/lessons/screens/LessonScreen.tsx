import { useIsFocused } from '@react-navigation/native';
import type { StackScreenProps } from '@react-navigation/stack';
import { LinearGradient } from 'expo-linear-gradient';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Animated, BackHandler, Easing, Image, Modal, Pressable, Share, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useSafeAreaFrame, useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { beginAppTransition } from '../../../shared/context/TransitionMotionContext';
import { useActionToast } from '../../../shared/hooks/useActionToast';
import { useReducedMotion } from '../../../shared/hooks/useReducedMotion';
import { useResponsiveLayout } from '../../../shared/hooks/useResponsiveLayout';
import { useScreenMotionActive, useTransitionSettled } from '../../../shared/hooks/useTransitionSettled';
import * as Haptics from '../../../shared/services/haptics';
import {
  getMathReadingScale,
  mathReadingScaleBadge,
  nextMathReadingScale,
  setMathReadingScale,
  type MathReadingScale,
} from '../../../shared/storage/localPreferences';
import { colors, fonts, radii, typography } from '../../../shared/theme';
import type { AnalysisVerdict, CapturedImage, RichContent, RootStackParamList } from '../../../shared/types';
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
import { FavoriteStarButton } from '../../../shared/ui/FavoriteStarButton';
import { IconButton } from '../../../shared/ui/IconButton';
import { LiquidProgressBar } from '../../../shared/ui/LiquidProgressBar';
import { RoyalHeroCanopyBackdrop } from '../../../shared/ui/RoyalHeroCanopyBackdrop';
import { Mascot } from '../../../shared/ui/Mascot';
import { MiniGlyph } from '../../../shared/ui/MiniGlyph';
import { PressableScale } from '../../../shared/ui/PressableScale';
import { ProgressDots } from '../../../shared/ui/ProgressDots';
import { Text } from '../../../shared/ui/Typography';
import { useCommercial } from '../../access/context/CommercialContext';
import { deleteTemporaryCapturedImages } from '../../capture/services/temporaryImages';
import { FeedbackSheet } from '../../feedback/components/FeedbackSheet';
import { MathDocumentView } from '../../math/components/MathDocumentView';
import { contentToAccessibleText } from '../../math/utils/mathContent';
import type { MathDocumentDefinition, MathDocumentTone } from '../../math/utils/mathDocument';
import { LessonRoadmapModal } from '../components/LessonRoadmapModal';
import { RemoveFromNotebookModal } from '../components/RemoveFromNotebookModal';
import { forgetLessonPresentation, markLessonPresentationReady } from '../services/lessonPresentation';
import { setLessonFavorite } from '../services/lessons';
import { formatLessonShareMessage } from '../utils/lessonShare';

type Props = StackScreenProps<RootStackParamList, 'Lesson'>;
type ProblemView = 'statement' | 'photo';

const documentTones: MathDocumentTone[] = ['cyan', 'peach', 'lime', 'violet'];
const ribbonColors: Record<MathDocumentTone, string> = {
  cyan: '#17A6B8',
  peach: '#EF6943',
  lime: '#86BA00',
  violet: '#7C3CFF',
  rose: '#E33E5A',
};

const ribbonGradients: Record<MathDocumentTone, readonly [string, string]> = {
  cyan: ['#67E7F5', '#17A6B8'],
  peach: ['#FFAE92', '#EB643F'],
  lime: ['#D5FA38', '#86BA00'],
  violet: ['#9D65FF', '#6824F2'],
  rose: ['#FF7A8E', '#DC2F4E'],
};

const ribbonSoftGrad: Record<MathDocumentTone, readonly [string, string]> = {
  cyan: ['#F0FCFE', '#FFFFFF'],
  peach: ['#FFF6F2', '#FFFFFF'],
  lime: ['#F8FFE6', '#FFFFFF'],
  violet: ['#F5F0FF', '#FFFFFF'],
  rose: ['#FFF2F5', '#FFFFFF'],
};

const problemViewTabs: readonly ComicTabOption<ProblemView>[] = [
  { value: 'statement', label: 'Enunț citit', activeFill: colors.violet, activeText: colors.paper },
  { value: 'photo', label: 'Fotografia ta', activeFill: colors.cyan, activeText: colors.ink },
];

function verdictChipMeta(verdict: AnalysisVerdict, isCheck: boolean): { label: string; bg: string; color: string } | null {
  if (!isCheck || verdict === 'not_applicable') return null;
  if (verdict === 'correct') return { label: '✓ Corectă', bg: colors.lime, color: colors.ink };
  if (verdict === 'partially_correct') return { label: '★ Aproape', bg: colors.gold, color: colors.ink };
  return { label: '! De corectat', bg: colors.roseSoft, color: '#991F33' };
}

/** Lazily mounted alternate explanation sheet so Frame 0 carries zero hidden sheet worklets. */
function LessonAlternateModal({
  stepNumber,
  alternative,
  readingScale,
  bottomSpace,
  reducedMotion,
  onClosed,
}: {
  stepNumber: number;
  alternative: RichContent;
  readingScale: MathReadingScale;
  bottomSpace: number;
  reducedMotion: boolean;
  onClosed: () => void;
}) {
  const reveal = useRef(new Animated.Value(reducedMotion ? 1 : 0)).current;
  const openStartedRef = useRef(false);
  const openFrameRef = useRef<number | null>(null);
  const openFallbackRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closingRef = useRef(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const alternateDocument = useMemo<MathDocumentDefinition>(() => ({
    accessibilityLabel: `O altă explicație. ${contentToAccessibleText(alternative)}`,
    variant: 'alternate',
    sections: [{ kind: 'content', content: alternative }],
  }), [alternative]);

  const launchOpen = useCallback(() => {
    if (openStartedRef.current || closingRef.current) return;
    openStartedRef.current = true;
    if (openFallbackRef.current) {
      clearTimeout(openFallbackRef.current);
      openFallbackRef.current = null;
    }
    if (reducedMotion) {
      reveal.setValue(1);
      return;
    }
    const startSpring = () => {
      if (closingRef.current) return;
      Animated.spring(reveal, {
        toValue: 1,
        stiffness: 680,
        damping: 48,
        mass: 0.9,
        overshootClamping: true,
        restDisplacementThreshold: 0.002,
        restSpeedThreshold: 0.02,
        useNativeDriver: true,
      }).start();
    };
    if (typeof requestAnimationFrame === 'function') {
      openFrameRef.current = requestAnimationFrame(() => {
        openFrameRef.current = null;
        startSpring();
      });
    } else {
      startSpring();
    }
  }, [reducedMotion, reveal]);

  useEffect(() => {
    if (reducedMotion) {
      reveal.setValue(1);
      openStartedRef.current = true;
    } else {
      openFallbackRef.current = setTimeout(() => {
        openFallbackRef.current = null;
        launchOpen();
      }, 48);
    }
    return () => {
      if (openFrameRef.current !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(openFrameRef.current);
      }
      if (openFallbackRef.current) clearTimeout(openFallbackRef.current);
      if (closeTimer.current) clearTimeout(closeTimer.current);
      reveal.stopAnimation();
    };
  }, [launchOpen, reducedMotion, reveal]);

  const requestClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    if (openFrameRef.current !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(openFrameRef.current);
      openFrameRef.current = null;
    }
    if (openFallbackRef.current) {
      clearTimeout(openFallbackRef.current);
      openFallbackRef.current = null;
    }
    if (reducedMotion) {
      reveal.setValue(0);
      onClosed();
      return;
    }
    let finishedOnce = false;
    const finish = () => {
      if (finishedOnce) return;
      finishedOnce = true;
      if (closeTimer.current) {
        clearTimeout(closeTimer.current);
        closeTimer.current = null;
      }
      onClosed();
    };
    reveal.stopAnimation();
    Animated.spring(reveal, {
      toValue: 0,
      stiffness: 820,
      damping: 54,
      mass: 0.85,
      overshootClamping: true,
      restDisplacementThreshold: 0.006,
      restSpeedThreshold: 0.04,
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished) finish();
    });
    closeTimer.current = setTimeout(finish, 260);
  }, [onClosed, reducedMotion, reveal]);

  const scrimOpacity = reveal.interpolate({ inputRange: [0, 0.72, 1], outputRange: [0, 1, 1], extrapolate: 'clamp' });
  const sheetTranslateY = reveal.interpolate({ inputRange: [0, 1], outputRange: [400, 0], extrapolate: 'clamp' });
  const sheetScale = reveal.interpolate({ inputRange: [0, 1], outputRange: [0.965, 1], extrapolate: 'clamp' });

  return (
    <Modal
      visible
      transparent
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent
      onShow={launchOpen}
      onRequestClose={requestClose}
    >
      <View style={styles.modalLayer}>
        <Animated.View pointerEvents="none" style={[styles.scrim, { opacity: scrimOpacity }]} />
        <Pressable accessible={false} onPress={requestClose} style={StyleSheet.absoluteFill} />
        <Animated.View
          accessibilityViewIsModal
          style={[
            styles.sheet,
            { paddingBottom: bottomSpace + 14, transform: [{ translateY: sheetTranslateY }, { scale: sheetScale }] },
          ]}
        >
          <LinearGradient
            colors={['#FFFFFF', '#F7F3FF']}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            style={styles.sheetGradient}
          />
          <CachedInsetRelief borderRadius={32} shadow={LIQUID_SHADOWS.sheetInset} />
          <View style={styles.sheetHandle} />
          <View style={styles.sheetBannerWrap}>
            <CachedOutsetShadow borderRadius={22} shadow={LIQUID_SHADOWS.cardOutsetSoft} padTop={4} padX={6} padBottom={10} />
            <View style={styles.sheetBanner}>
              <LinearGradient
                pointerEvents="none"
                colors={['#FFFFFF', '#FAF6FF']}
                start={{ x: 0.5, y: 0 }}
                end={{ x: 0.5, y: 1 }}
                style={styles.fill}
              />
              <CachedInsetRelief borderRadius={22} shadow={LIQUID_SHADOWS.cardInsetSoft} zIndex={1} />
              <View style={styles.sheetMascotBadge}>
                <CachedSurface
                  borderRadius={16}
                  backgroundColor="#F3ECFF"
                  shadow={LIQUID_SHADOWS.orbSurface}
                  borderWidth={1.1}
                  borderColor="#FFFFFF"
                  padTop={4}
                  padX={6}
                  padBottom={8}
                />
                <View style={styles.frontLayer}>
                  <Mascot pose="point" size={50} active />
                </View>
              </View>
              <View style={styles.sheetCopy}>
                <View style={styles.sheetTagRow}>
                  <View collapsable={false} style={styles.sheetLimeStamp}>
                    <Text style={styles.sheetLimeStampText}>PASUL {stepNumber} · ALTFEL</Text>
                  </View>
                </View>
                <Text style={styles.sheetTitle}>Profu’ explică mai simplu</Text>
              </View>
              <View style={styles.frontLayer}>
                <IconButton label="Închide explicația" onPress={requestClose} size={40}>
                  <MiniGlyph name="close" size={19} color={colors.ink} />
                </IconButton>
              </View>
            </View>
          </View>
          <View style={styles.sheetPaperWrap}>
            <CachedOutsetShadow borderRadius={24} shadow={LIQUID_SHADOWS.cardOutsetSoft} padTop={4} padX={8} padBottom={12} />
            <View style={styles.sheetPaper}>
              <CachedInsetRelief borderRadius={24} shadow={LIQUID_SHADOWS.cardInsetSoft} zIndex={2} />
              <MathDocumentView definition={alternateDocument} readingScale={readingScale} style={styles.sheetDocument} testID="alternate-math-document" />
            </View>
          </View>
          <ComicButton compact title="Am înțeles!" trailingIcon="check" tone="lime" onPress={requestClose} />
        </Animated.View>
      </View>
    </Modal>
  );
}

/** Lazily mounted full problem sheet so Frame 0 avoids hidden document and tab worklets. */
function LessonProblemModal({
  title,
  topic,
  isCheck,
  stepCount,
  problem,
  problemAccessible,
  readingScale,
  sourceImage,
  bottomSpace,
  reducedMotion,
  onShare,
  onClosed,
}: {
  title: string;
  topic: string;
  isCheck: boolean;
  stepCount: number;
  problem: RichContent;
  problemAccessible: string;
  readingScale: MathReadingScale;
  sourceImage?: CapturedImage;
  bottomSpace: number;
  reducedMotion: boolean;
  onShare: () => void;
  onClosed: () => void;
}) {
  const [problemView, setProblemView] = useState<ProblemView>('statement');
  const reveal = useRef(new Animated.Value(reducedMotion ? 1 : 0)).current;
  const tabProgress = useRef(new Animated.Value(0)).current;
  const openStartedRef = useRef(false);
  const openFrameRef = useRef<number | null>(null);
  const openFallbackRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closingRef = useRef(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const problemDocument = useMemo<MathDocumentDefinition>(() => ({
    accessibilityLabel: `Enunțul complet. ${problemAccessible}`,
    variant: 'problem',
    sections: [{ kind: 'content', content: problem }],
  }), [problem, problemAccessible]);

  const launchOpen = useCallback(() => {
    if (openStartedRef.current || closingRef.current) return;
    openStartedRef.current = true;
    if (openFallbackRef.current) {
      clearTimeout(openFallbackRef.current);
      openFallbackRef.current = null;
    }
    if (reducedMotion) {
      reveal.setValue(1);
      return;
    }
    const startSpring = () => {
      if (closingRef.current) return;
      Animated.spring(reveal, {
        toValue: 1,
        stiffness: 680,
        damping: 48,
        mass: 0.9,
        overshootClamping: true,
        restDisplacementThreshold: 0.002,
        restSpeedThreshold: 0.02,
        useNativeDriver: true,
      }).start();
    };
    if (typeof requestAnimationFrame === 'function') {
      openFrameRef.current = requestAnimationFrame(() => {
        openFrameRef.current = null;
        startSpring();
      });
    } else {
      startSpring();
    }
  }, [reducedMotion, reveal]);

  useEffect(() => {
    if (reducedMotion) {
      reveal.setValue(1);
      openStartedRef.current = true;
    } else {
      openFallbackRef.current = setTimeout(() => {
        openFallbackRef.current = null;
        launchOpen();
      }, 48);
    }
    return () => {
      if (openFrameRef.current !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(openFrameRef.current);
      }
      if (openFallbackRef.current) clearTimeout(openFallbackRef.current);
      if (closeTimer.current) clearTimeout(closeTimer.current);
      reveal.stopAnimation();
      tabProgress.stopAnimation();
    };
  }, [launchOpen, reducedMotion, reveal, tabProgress]);

  const requestClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    if (openFrameRef.current !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(openFrameRef.current);
      openFrameRef.current = null;
    }
    if (openFallbackRef.current) {
      clearTimeout(openFallbackRef.current);
      openFallbackRef.current = null;
    }
    if (reducedMotion) {
      reveal.setValue(0);
      onClosed();
      return;
    }
    let finishedOnce = false;
    const finish = () => {
      if (finishedOnce) return;
      finishedOnce = true;
      if (closeTimer.current) {
        clearTimeout(closeTimer.current);
        closeTimer.current = null;
      }
      onClosed();
    };
    reveal.stopAnimation();
    Animated.spring(reveal, {
      toValue: 0,
      stiffness: 820,
      damping: 54,
      mass: 0.85,
      overshootClamping: true,
      restDisplacementThreshold: 0.006,
      restSpeedThreshold: 0.04,
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished) finish();
    });
    closeTimer.current = setTimeout(finish, 260);
  }, [onClosed, reducedMotion, reveal]);

  const chooseProblemView = (next: ProblemView) => {
    if (next === problemView) return;
    setProblemView(next);
    const target = next === 'photo' ? 1 : 0;
    tabProgress.stopAnimation();
    if (reducedMotion) {
      tabProgress.setValue(target);
      return;
    }
    Animated.spring(tabProgress, {
      toValue: target,
      tension: 255,
      friction: 23,
      useNativeDriver: true,
    }).start();
  };

  const scrimOpacity = reveal.interpolate({ inputRange: [0, 0.72, 1], outputRange: [0, 1, 1], extrapolate: 'clamp' });
  const sheetTranslateY = reveal.interpolate({ inputRange: [0, 1], outputRange: [400, 0], extrapolate: 'clamp' });
  const sheetScale = reveal.interpolate({ inputRange: [0, 1], outputRange: [0.965, 1], extrapolate: 'clamp' });
  const statementOpacity = tabProgress.interpolate({ inputRange: [0, 1], outputRange: [1, 0] });
  const statementShift = tabProgress.interpolate({ inputRange: [0, 1], outputRange: [0, -18] });
  const photoOpacity = tabProgress.interpolate({ inputRange: [0, 1], outputRange: [0, 1] });
  const photoShift = tabProgress.interpolate({ inputRange: [0, 1], outputRange: [18, 0] });

  return (
    <Modal
      visible
      transparent
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent
      onShow={launchOpen}
      onRequestClose={requestClose}
    >
      <View style={styles.modalLayer}>
        <Animated.View pointerEvents="none" style={[styles.scrim, { opacity: scrimOpacity }]} />
        <Pressable accessible={false} onPress={requestClose} style={StyleSheet.absoluteFill} />
        <Animated.View
          accessibilityViewIsModal
          style={[
            styles.problemSheet,
            { paddingBottom: bottomSpace + 14, transform: [{ translateY: sheetTranslateY }, { scale: sheetScale }] },
          ]}
        >
          <LinearGradient
            colors={['#FFFFFF', '#F7F3FF']}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            style={styles.sheetGradient}
          />
          <CachedInsetRelief borderRadius={32} shadow={LIQUID_SHADOWS.sheetInset} />
          <View style={styles.sheetHandle} />
          <View style={styles.sheetBannerWrap}>
            <CachedOutsetShadow borderRadius={22} shadow={LIQUID_SHADOWS.cardOutsetSoft} padTop={4} padX={6} padBottom={10} />
            <View style={styles.sheetBanner}>
              <LinearGradient
                pointerEvents="none"
                colors={['#FFFFFF', '#FAF6FF']}
                start={{ x: 0.5, y: 0 }}
                end={{ x: 0.5, y: 1 }}
                style={styles.fill}
              />
              <CachedInsetRelief borderRadius={22} shadow={LIQUID_SHADOWS.cardInsetSoft} zIndex={1} />
              <View style={[styles.sheetIcon, styles.problemSheetIcon]}>
                <CachedSurface
                  borderRadius={15}
                  backgroundColor="#F1FFCC"
                  shadow={LIQUID_SHADOWS.orbMintSurface}
                  borderWidth={1.1}
                  borderColor="#FFFFFF"
                  padTop={4}
                  padX={6}
                  padBottom={8}
                />
                <View style={styles.frontLayer}>
                  <AppIcon name="notebook" size={30} />
                </View>
              </View>
              <View style={styles.sheetCopy}>
                <View style={styles.sheetTagRow}>
                  <View collapsable={false} style={[styles.sheetModePill, isCheck && styles.sheetModePillCheck]}>
                    <Text style={styles.sheetModePillText}>{isCheck ? 'VERIFICARE' : 'ENUNȚ COMPLET'}</Text>
                  </View>
                  <View collapsable={false} style={styles.sheetTopicPill}>
                    <Text numberOfLines={1} style={styles.sheetTopicPillText}>{topic} · {stepCount} {stepCount === 1 ? 'pas' : 'pași'}</Text>
                  </View>
                </View>
                <Text numberOfLines={2} style={styles.sheetTitle}>{title}</Text>
              </View>
              <View style={styles.frontLayer}>
                <IconButton label="Închide enunțul" onPress={requestClose} size={40}>
                  <MiniGlyph name="close" size={19} color={colors.ink} />
                </IconButton>
              </View>
            </View>
          </View>
          {sourceImage ? (
            <ComicTabBar
              compact
              options={problemViewTabs}
              value={problemView}
              onChange={chooseProblemView}
              style={styles.problemTabs}
            />
          ) : null}
          <View style={styles.problemContentWrap}>
            <CachedOutsetShadow borderRadius={24} shadow={LIQUID_SHADOWS.cardOutsetSoft} padTop={4} padX={8} padBottom={12} />
            <View style={styles.problemContent}>
              <CachedInsetRelief borderRadius={24} shadow={LIQUID_SHADOWS.cardInsetSoft} zIndex={2} />
              <Animated.View
                pointerEvents={problemView === 'statement' ? 'auto' : 'none'}
                accessibilityElementsHidden={problemView !== 'statement'}
                importantForAccessibility={problemView === 'statement' ? 'yes' : 'no-hide-descendants'}
                style={[styles.problemPane, { opacity: statementOpacity, transform: [{ translateX: statementShift }] }]}
              >
                <MathDocumentView definition={problemDocument} readingScale={readingScale} testID="problem-math-document" />
              </Animated.View>
              {sourceImage ? (
                <Animated.View
                  pointerEvents={problemView === 'photo' ? 'auto' : 'none'}
                  accessibilityElementsHidden={problemView !== 'photo'}
                  importantForAccessibility={problemView === 'photo' ? 'yes' : 'no-hide-descendants'}
                  style={[styles.problemPaneOverlay, { opacity: photoOpacity, transform: [{ translateX: photoShift }] }]}
                >
                  <View accessible accessibilityRole="image" accessibilityLabel="Fotografia originală a problemei" style={styles.sourceImageCard}>
                    <Image accessible={false} source={{ uri: sourceImage.uri }} resizeMode="contain" style={styles.sourceImage} />
                  </View>
                </Animated.View>
              ) : null}
            </View>
          </View>
          <View style={styles.problemSheetFooter}>
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel="Distribuie problema și rezolvarea"
              pressedScale={0.965}
              haptic="selection"
              onPress={onShare}
              style={styles.sheetShareWrap}
              backdrop={(
                <CachedOutsetShadow
                  borderRadius={radii.pill}
                  shadow={LIQUID_SHADOWS.cardOutsetSoft}
                  padTop={3}
                  padX={6}
                  padBottom={9}
                />
              )}
              contentStyle={styles.sheetShareButton}
            >
              <LinearGradient
                pointerEvents="none"
                colors={['#FFFFFF', '#F3ECFF']}
                start={{ x: 0.5, y: 0 }}
                end={{ x: 0.5, y: 1 }}
                style={styles.fill}
              />
              <CachedInsetRelief borderRadius={radii.pill} shadow={LIQUID_SHADOWS.cardInsetSoft} zIndex={1} />
              <Text style={styles.sheetShareText}>↗ Trimite lecția</Text>
            </PressableScale>
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel="Înapoi la rezolvare"
              pressedScale={0.965}
              haptic="light"
              onPress={requestClose}
              style={styles.sheetDoneWrap}
              backdrop={(
                <CachedOutsetShadow
                  borderRadius={radii.pill}
                  shadow={LIQUID_SHADOWS.limeOutset}
                  padTop={4}
                  padX={8}
                  padBottom={11}
                />
              )}
              contentStyle={styles.sheetDoneButton}
            >
              <LinearGradient
                colors={['#F0FF88', '#D8FF3E', '#B8EB0E']}
                start={{ x: 0.08, y: 0 }}
                end={{ x: 0.92, y: 1 }}
                style={styles.fill}
              />
              <CachedInsetRelief borderRadius={radii.pill} shadow={LIQUID_SHADOWS.limeInset} zIndex={1} />
              <Text style={styles.sheetDoneText}>Înapoi la pași</Text>
            </PressableScale>
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

export function LessonScreen({ navigation, route }: Props) {
  const frame = useSafeAreaFrame();
  const { gutter, isNarrow, isShort } = useResponsiveLayout(frame);
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const screenFocused = useIsFocused();
  const transitionSettled = useTransitionSettled(navigation, reducedMotion);
  const motionActive = useScreenMotionActive(navigation, reducedMotion);
  const { refresh: refreshCommercialAccess } = useCommercial();
  const lesson = route.params.lesson;
  const sourceImage = route.params.sourceImage;
  const isCheck = lesson.mode === 'check';
  const isFromNotebook = route.params.source === 'notebook';
  const mountMathDocument = !isFromNotebook || transitionSettled;
  const [stepState, setStepState] = useState<{ step: number; direction: -1 | 0 | 1 }>({
    step: 0,
    direction: 0,
  });
  const step = stepState.step;
  const [alternate, setAlternate] = useState(false);
  const [problemOpen, setProblemOpen] = useState(false);
  const [roadmapOpen, setRoadmapOpen] = useState(false);
  const [readingScale, setReadingScale] = useState<MathReadingScale>(() => getMathReadingScale());
  const [saved, setSaved] = useState(route.params.isFavorite ?? false);
  const { toast, showToast, hideToast } = useActionToast();
  const [removeConfirmOpen, setRemoveConfirmOpen] = useState(false);
  const [removeEverOpened, setRemoveEverOpened] = useState(false);
  const [removingFromNotebook, setRemovingFromNotebook] = useState(false);
  const [removeError, setRemoveError] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [feedbackEverOpened, setFeedbackEverOpened] = useState(false);
  const [arrivalPulse, setArrivalPulse] = useState(0);

  if (removeConfirmOpen && !removeEverOpened) {
    setRemoveEverOpened(true);
  }

  const cardShiftX = useRef(new Animated.Value(0)).current;
  const ribbonSweep = useRef(new Animated.Value(0)).current;

  const saveLocked = useRef(false);
  const removedToastPending = useRef(false);
  const pagingLocked = useRef(false);
  const pagingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const arrivalPlayed = useRef(false);
  const previousStep = useRef(0);

  const current = lesson.steps[step];
  const nextStep = lesson.steps[step + 1];
  const tone = documentTones[step % documentTones.length];
  const verdictChip = verdictChipMeta(lesson.verdict, isCheck);
  const bottomSpace = Math.max(insets.bottom, 8);
  const problemAccessible = useMemo(() => contentToAccessibleText(lesson.problem), [lesson.problem]);
  const isLastStep = step === lesson.steps.length - 1;
  const nextTitle = isLastStep ? 'Vezi rezultatul' : 'Pasul următor';
  const nextSubtitle = isShort
    ? undefined
    : isLastStep
      ? (lesson.takeaways.length > 0 ? 'Răspuns final și idei cheie' : 'Răspunsul final și concluzia')
      : nextStep?.title
        ? `Urmează: ${nextStep.title}`
        : undefined;
  const stepStamp = `PASUL ${String(step + 1).padStart(2, '0')} / ${String(lesson.steps.length).padStart(2, '0')}`;

  const lessonDocument = useMemo<MathDocumentDefinition>(() => ({
    accessibilityLabel: `${current.title}. ${contentToAccessibleText(current.explanation)}. ${contentToAccessibleText(current.note)}`,
    variant: 'lesson',
    sections: [
      { kind: 'heading', eyebrow: current.kicker, title: current.title, tone },
      { kind: 'content', content: current.explanation },
      ...(current.note.length > 0
        ? [{ kind: 'note' as const, label: 'DE ȚINUT MINTE', content: current.note, tone: 'lime' as const }]
        : []),
    ],
  }), [current, tone]);

  const playRibbonSweep = useCallback(() => {
    if (reducedMotion || !motionActive) return;
    ribbonSweep.stopAnimation();
    ribbonSweep.setValue(0);
    Animated.timing(ribbonSweep, {
      toValue: 1,
      duration: 540,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [motionActive, reducedMotion, ribbonSweep]);

  // Immediately halt all animations whenever a transition begins out of LessonScreen.
  useEffect(() => {
    if (motionActive) return;
    cardShiftX.stopAnimation();
    ribbonSweep.stopAnimation();
    cardShiftX.setValue(0);
    ribbonSweep.setValue(0);
  }, [cardShiftX, motionActive, ribbonSweep]);

  // Choreographed arrival flourish strictly AFTER the native slide transition finishes.
  useEffect(() => {
    if (!motionActive || arrivalPlayed.current) return;
    arrivalPlayed.current = true;
    if (reducedMotion) return;
    setArrivalPulse((value) => value + 1);
    playRibbonSweep();
  }, [motionActive, playRibbonSweep, reducedMotion]);

  // Immediate single-phase arrival spring synchronized with MathDocumentView swap.
  useLayoutEffect(() => {
    if (previousStep.current === step) return;
    previousStep.current = step;
    setAlternate(false);
    if (reducedMotion || !motionActive || stepState.direction === 0) return;

    const direction = stepState.direction;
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
  }, [cardShiftX, motionActive, playRibbonSweep, reducedMotion, step, stepState.direction]);

  useEffect(() => () => {
    if (pagingTimer.current) clearTimeout(pagingTimer.current);
    cardShiftX.stopAnimation();
    ribbonSweep.stopAnimation();
  }, [cardShiftX, ribbonSweep]);

  useEffect(() => navigation.addListener('beforeRemove', () => {
    forgetLessonPresentation(route.params.lessonId);
    deleteTemporaryCapturedImages([sourceImage?.uri]);
  }), [navigation, route.params.lessonId, sourceImage?.uri]);

  useEffect(() => {
    if (route.params.source !== 'flow') return undefined;
    let refreshed = false;
    return navigation.addListener('transitionEnd', (event) => {
      if (event.data.closing || refreshed) return;
      refreshed = true;
      void refreshCommercialAccess();
    });
  }, [navigation, refreshCommercialAccess, route.params.source]);

  const lockPaging = useCallback(() => {
    if (pagingLocked.current) return false;
    pagingLocked.current = true;
    pagingTimer.current = setTimeout(() => { pagingLocked.current = false; }, 210);
    return true;
  }, []);

  const openSummary = useCallback(() => {
    beginAppTransition();
    const lessonSource = isFromNotebook ? 'notebook' as const : 'flow' as const;
    if (isFromNotebook) {
      navigation.replace('Summary', { lesson, lessonId: route.params.lessonId, isFavorite: saved, source: lessonSource });
      return;
    }
    navigation.reset({
      index: 1,
      routes: [
        { name: 'Home' },
        { name: 'Summary', params: { lesson, lessonId: route.params.lessonId, isFavorite: saved, source: lessonSource } },
      ],
    });
  }, [isFromNotebook, lesson, navigation, route.params.lessonId, saved]);

  const jumpToStep = useCallback((target: number) => {
    if (target < 0 || target >= lesson.steps.length || target === step) return;
    if (!lockPaging()) return;
    setStepState({ step: target, direction: target > step ? 1 : -1 });
  }, [lesson.steps.length, lockPaging, step]);

  const next = useCallback(() => {
    if (!lockPaging()) return;
    Haptics.impact(Haptics.ImpactFeedbackStyle.Light);
    if (step < lesson.steps.length - 1) {
      setStepState((current) => ({ step: current.step + 1, direction: 1 }));
      return;
    }
    openSummary();
  }, [lesson.steps.length, lockPaging, openSummary, step]);

  const back = useCallback(() => {
    if (!lockPaging()) return;
    Haptics.selection();
    if (step > 0) {
      setStepState((current) => ({ step: current.step - 1, direction: -1 }));
      return;
    }
    beginAppTransition();
    if (isFromNotebook) navigation.goBack();
    else if (navigation.canGoBack()) navigation.popToTop();
    else navigation.reset({ index: 0, routes: [{ name: 'Home' }] });
  }, [isFromNotebook, lockPaging, navigation, step]);

  useEffect(() => {
    if (!screenFocused || alternate || problemOpen || roadmapOpen || feedbackOpen || removeConfirmOpen) return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      back();
      return true;
    });
    return () => subscription.remove();
  }, [alternate, back, feedbackOpen, problemOpen, removeConfirmOpen, roadmapOpen, screenFocused]);

  const swipePrev = useCallback(() => {
    if (step > 0) back();
  }, [back, step]);

  const swipeGesture = useMemo(
    () => Gesture.Pan()
      .activeOffsetX([-28, 28])
      .failOffsetY([-14, 14])
      .onEnd((event) => {
        if (event.translationX < -54 || event.velocityX < -480) {
          scheduleOnRN(next);
        } else if (event.translationX > 54 || event.velocityX > 480) {
          scheduleOnRN(swipePrev);
        }
      }),
    [next, swipePrev],
  );

  const openAlternate = () => {
    Haptics.selection();
    setAlternate(true);
  };

  const openProblem = () => {
    Haptics.selection();
    setProblemOpen(true);
  };

  const openFeedback = () => {
    setFeedbackEverOpened(true);
    setFeedbackOpen(true);
  };

  const jumpToResult = () => {
    if (!lockPaging()) return;
    Haptics.selection();
    openSummary();
  };

  const openRoadmap = () => {
    Haptics.selection();
    setRoadmapOpen(true);
  };

  const cycleReadingScale = () => {
    Haptics.selection();
    setReadingScale((currentScale) => {
      const nextScale = nextMathReadingScale(currentScale);
      setMathReadingScale(nextScale);
      return nextScale;
    });
    playRibbonSweep();
  };

  const shareLesson = () => {
    Haptics.selection();
    void Share.share({
      title: lesson.title,
      message: formatLessonShareMessage(lesson),
    }).catch(() => undefined);
  };

  const showNotebookToast = useCallback((kind: 'saved' | 'removed') => {
    if (kind === 'saved') {
      showToast({
        message: 'Lecție salvată în Caiet',
        subtitle: lesson.title,
        tone: 'gold',
        durationMs: 2400,
      });
      return;
    }
    showToast({
      message: 'Scoasă din Caiet',
      subtitle: lesson.title,
      tone: 'rose',
      durationMs: 2400,
    });
  }, [lesson.title, showToast]);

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
    showNotebookToast('saved');
    try {
      await setLessonFavorite(route.params.lessonId, true);
    } catch {
      setSaved(false);
      hideToast();
      Haptics.notification(Haptics.NotificationFeedbackType.Error);
    } finally {
      saveLocked.current = false;
    }
  };

  const confirmRemoveFromNotebook = async () => {
    if (removingFromNotebook || saveLocked.current) return;
    setRemovingFromNotebook(true);
    setRemoveError(false);
    try {
      await setLessonFavorite(route.params.lessonId, false);
      Haptics.notification(Haptics.NotificationFeedbackType.Success);
      setSaved(false);
      removedToastPending.current = true;
      setRemovingFromNotebook(false);
      setRemoveConfirmOpen(false);
    } catch {
      setRemoveError(true);
      setRemovingFromNotebook(false);
      Haptics.notification(Haptics.NotificationFeedbackType.Error);
    }
  };

  const handleRemoveModalClosed = useCallback(() => {
    setRemoveError(false);
    if (removedToastPending.current) {
      removedToastPending.current = false;
      showNotebookToast('removed');
    }
  }, [showNotebookToast]);

  const ribbonSweepStyle = useMemo(
    () => ({
      opacity: ribbonSweep.interpolate({
        inputRange: [0, 0.15, 0.85, 1],
        outputRange: [0, 0.78, 0.78, 0],
      }),
      transform: [
        {
          translateX: ribbonSweep.interpolate({
            inputRange: [0, 1],
            outputRange: [-90, 420],
          }),
        },
        { skewX: '-24deg' },
      ],
    }),
    [ribbonSweep],
  );

  return (
    <View style={styles.safe}>
      <ComicBackdrop />

      {/* Compact curved 3D Liquid-Glass Lesson Canopy */}
      <View style={styles.canopyWrap}>
        <CachedOutsetShadow
          borderRadius={26}
          topFlat
          shadow={LIQUID_SHADOWS.canopyArchOutset}
          padTop={0}
          padX={10}
          padBottom={18}
        />
        <View style={[styles.canopy, { paddingTop: insets.top ?? 0 }]}>
          <LinearGradient
            colors={isCheck
              ? ['#C83B67', '#7F23A8', '#44138F']
              : ['#7A38FF', '#581EE0', '#380E9F']}
            start={{ x: 0.06, y: 0 }}
            end={{ x: 0.94, y: 1 }}
            style={styles.fill}
          />
          <RoyalHeroCanopyBackdrop
            showGradient={false}
            bottomRightAccent={isCheck ? '#FFD447' : '#D8FF3E'}
          />
          <CachedInsetRelief borderRadius={26} topFlat shadow={LIQUID_SHADOWS.canopyArchInset} zIndex={2} />

          <View style={[styles.canopyInner, { paddingHorizontal: gutter }]}>
            <View style={styles.canopyRow}>
              <IconButton
                label="Înapoi"
                onPress={back}
                size={42}
                backdrop={
                  <CachedOutsetShadow
                    borderRadius={21}
                    shadow={LIQUID_SHADOWS.canopyGlassOutset}
                    padTop={4}
                    padX={6}
                    padBottom={10}
                  />
                }
                style={styles.canopyActionBtn}
              >
                <MiniGlyph name="back" size={18} color={colors.violetDeep} />
              </IconButton>

              <View style={styles.canopyCopy}>
                <Text maxFontSizeMultiplier={1.25} numberOfLines={1} style={styles.canopyTitle}>
                  {isCheck ? 'Verificarea rezolvării' : 'Rezolvarea pas cu pas'}
                </Text>
                <View style={styles.canopyEyebrowRow}>
                  <View style={styles.canopyEyebrowDot} />
                  <Text maxFontSizeMultiplier={1.15} numberOfLines={1} style={styles.canopyEyebrow}>
                    {isFromNotebook ? 'DIN CAIETUL TĂU' : `PASUL ${step + 1} DIN ${lesson.steps.length}`}
                  </Text>
                </View>
              </View>

              <FavoriteStarButton
                active={saved}
                variant="canopy"
                icon="bookmark"
                accessibilityLabel={saved ? 'Scoate din Caiet' : 'Salvează în Caiet'}
                onPress={toggleSaved}
              />
            </View>

            <LiquidProgressBar
              progress={(step + 1) / Math.max(1, lesson.steps.length)}
              height={6}
              tone={isCheck ? 'warm' : 'dark'}
              active={motionActive}
            />
          </View>
        </View>
      </View>

      <View style={[styles.progressBlock, { marginHorizontal: gutter }]}>
        <ProgressDots
          total={lesson.steps.length}
          current={step}
          active={motionActive}
          pulseSignal={arrivalPulse}
          onSelectStep={jumpToStep}
        />
      </View>

      <View style={[styles.stage, { paddingHorizontal: gutter }]}>
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel={`Deschide enunțul: ${problemAccessible}`}
          pressedScale={0.98}
          haptic="selection"
          onPress={openProblem}
          style={styles.problemWrap}
          backdrop={
            <CachedOutsetShadow
              borderRadius={20}
              shadow={LIQUID_SHADOWS.cardOutsetSoft}
              padTop={3}
              padX={6}
              padBottom={10}
            />
          }
          contentStyle={styles.problemRow}
        >
          <LinearGradient
            colors={['#FFFFFF', '#FBF8FF']}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            style={styles.fill}
          />
          <CachedInsetRelief borderRadius={20} shadow={LIQUID_SHADOWS.cardInsetSoft} zIndex={1} />
          <View style={styles.problemIcon}>
            <LinearGradient
              pointerEvents="none"
              colors={isCheck ? ['#FFF099', '#FFD447', '#F2AE14'] : ['#F0FF88', '#D8FF3E', '#B7E80A']}
              start={{ x: 0.1, y: 0 }}
              end={{ x: 0.9, y: 1 }}
              style={styles.fill}
            />
            <CachedInsetRelief
              borderRadius={12}
              shadow={isCheck ? LIQUID_SHADOWS.goldInset : LIQUID_SHADOWS.limeInset}
              zIndex={1}
            />
            <Text style={styles.problemIconText}>{isCheck ? '✓' : 'ƒ'}</Text>
          </View>
          <View style={styles.problemCopy}>
            <View style={styles.problemMetaRow}>
              <Text numberOfLines={1} style={styles.problemTopic}>{lesson.topic}</Text>
              {verdictChip ? (
                <View collapsable={false} style={[styles.verdictMicroChip, { backgroundColor: verdictChip.bg }]}>
                  <Text style={[styles.verdictMicroText, { color: verdictChip.color }]}>{verdictChip.label}</Text>
                </View>
              ) : null}
            </View>
            <Text numberOfLines={1} style={styles.problem}>{lesson.title}</Text>
          </View>
          <View collapsable={false} style={styles.problemActionPill}>
            <LinearGradient
              pointerEvents="none"
              colors={['#9456FF', '#6D28F4', '#5018CC']}
              start={{ x: 0.1, y: 0 }}
              end={{ x: 0.9, y: 1 }}
              style={styles.fill}
            />
            <CachedInsetRelief borderRadius={999} shadow={LIQUID_SHADOWS.violetInset} zIndex={1} />
            <Text style={styles.problemAction}>Enunț</Text>
            <View style={styles.frontLayer}>
              <MiniGlyph name="next" size={11} color={colors.paper} />
            </View>
          </View>
        </PressableScale>

        <GestureDetector gesture={swipeGesture}>
          <Animated.View
            collapsable={false}
            style={[
              styles.cardWrap,
              { transform: [{ translateX: cardShiftX }] },
            ]}
          >
            <CachedOutsetShadow borderRadius={26} shadow={LIQUID_SHADOWS.cardOutset} />
            <View collapsable={false} style={styles.cardFace}>
              <View style={styles.cardRibbon}>
                <LinearGradient
                  pointerEvents="none"
                  colors={ribbonGradients[tone]}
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
                  colors={ribbonSoftGrad[tone]}
                  start={{ x: 0.5, y: 0 }}
                  end={{ x: 0.5, y: 1 }}
                  style={styles.fill}
                />
                <PressableScale
                  accessibilityRole="button"
                  accessibilityLabel={`Deschide harta pașilor: ${stepStamp}`}
                  hitSlop={6}
                  pressedScale={0.95}
                  haptic="selection"
                  onPress={openRoadmap}
                  style={styles.stepStampWrap}
                  contentStyle={styles.stepStampPill}
                >
                  <CachedSurface
                    borderRadius={999}
                    backgroundColor="#FFFFFF"
                    borderWidth={1.1}
                    borderColor="#FFFFFF"
                    shadow={LIQUID_SHADOWS.chipSurface}
                    padTop={2}
                    padX={4}
                    padBottom={5}
                  />
                  <View collapsable={false} style={styles.stepStampInner}>
                    <View style={[styles.stepStampDot, { backgroundColor: ribbonColors[tone] }]} />
                    <Text style={styles.stepStampText}>{stepStamp}</Text>
                    <Text style={styles.stepStampCaret}>▾</Text>
                  </View>
                </PressableScale>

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
                      padTop={2}
                      padX={4}
                      padBottom={5}
                    />
                    <View collapsable={false} style={styles.pillInner}>
                      <Text style={[styles.scalePillText, readingScale > 1 && styles.scalePillTextActive]}>
                        {mathReadingScaleBadge(readingScale)}
                      </Text>
                    </View>
                  </PressableScale>

                  {isFromNotebook && !isLastStep ? (
                    <PressableScale
                      accessibilityRole="button"
                      accessibilityLabel="Sari direct la rezultatul final"
                      hitSlop={6}
                      pressedScale={0.94}
                      haptic="selection"
                      onPress={jumpToResult}
                      contentStyle={styles.quickResultPill}
                    >
                      <CachedSurface
                        borderRadius={999}
                        backgroundColor="#FFE478"
                        borderWidth={1.1}
                        borderColor="#FFF5BE"
                        shadow={LIQUID_SHADOWS.orbGoldSurface}
                        padTop={2}
                        padX={4}
                        padBottom={5}
                      />
                      <View collapsable={false} style={styles.pillRow}>
                        <Text style={styles.quickResultStar}>★</Text>
                        <Text style={styles.quickResultText}>Rezultat</Text>
                      </View>
                    </PressableScale>
                  ) : (
                    <View collapsable={false} style={styles.cardCuePill}>
                      <CachedSurface
                        borderRadius={999}
                        backgroundColor={isLastStep ? '#E8FF7A' : '#FFFFFF'}
                        borderWidth={1.1}
                        borderColor={isLastStep ? '#F5FFB8' : '#FFFFFF'}
                        shadow={isLastStep ? LIQUID_SHADOWS.orbMintSurface : LIQUID_SHADOWS.chipSurface}
                        padTop={2}
                        padX={4}
                        padBottom={5}
                      />
                      <View collapsable={false} style={styles.pillRowCompact}>
                        {isLastStep ? (
                          <>
                            <Text style={styles.quickResultStar}>★</Text>
                            <Text style={[styles.cardCueText, styles.cardCueTextFinal]}>Final</Text>
                          </>
                        ) : (
                          <Text style={styles.cardCueText}>
                            {lesson.steps.length > 1 ? (step === 0 ? 'Glisează →' : '← Glisează →') : 'Explicație'}
                          </Text>
                        )}
                      </View>
                    </View>
                  )}
                </View>
              </View>

              <View style={styles.documentFrame}>
                {mountMathDocument ? (
                  <MathDocumentView definition={lessonDocument}
                    transitionDirection={stepState.direction}
                    readingScale={readingScale}
                    animateInitialReveal={screenFocused}
                    testID="lesson-math-document"
                    onReady={() => markLessonPresentationReady(route.params.lessonId)}
                  />
                ) : null}
              </View>
            </View>
          </Animated.View>
        </GestureDetector>
      </View>

      <View style={[styles.actionDock, { paddingHorizontal: gutter, paddingBottom: bottomSpace }]}>
        <View style={styles.secondaryRow}>
          {step > 0 ? (
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel="Pasul anterior"
              pressedScale={0.94}
              haptic="selection"
              onPress={back}
              backdrop={
                <CachedOutsetShadow
                  borderRadius={radii.pill}
                  shadow={LIQUID_SHADOWS.cardOutsetSoft}
                  padTop={3}
                  padX={5}
                  padBottom={9}
                />
              }
              contentStyle={styles.prevStepAction}
            >
              <CachedInsetRelief borderRadius={radii.pill} shadow={LIQUID_SHADOWS.cardInsetSoft} />
              <MiniGlyph name="back" size={18} color={colors.ink} />
            </PressableScale>
          ) : null}

          <PressableScale
            accessibilityRole="button"
            accessibilityLabel="Explică-mi altfel"
            pressedScale={0.97}
            haptic="selection"
            onPress={openAlternate}
            style={styles.secondaryActionWrap}
            backdrop={
              <CachedOutsetShadow
                borderRadius={radii.pill}
                shadow={LIQUID_SHADOWS.cardOutsetSoft}
                padTop={3}
                padX={6}
                padBottom={9}
              />
            }
            contentStyle={styles.secondaryAction}
          >
            <LinearGradient
              colors={['#FFFFFF', '#F3ECFF']}
              start={{ x: 0.5, y: 0 }}
              end={{ x: 0.5, y: 1 }}
              style={styles.fill}
            />
            <CachedInsetRelief borderRadius={radii.pill} shadow={LIQUID_SHADOWS.cardInsetSoft} zIndex={1} />
            <View style={styles.hintIconBadge}>
              <LinearGradient
                pointerEvents="none"
                colors={['#FFF099', '#FFD447', '#F2AE14']}
                start={{ x: 0.1, y: 0 }}
                end={{ x: 0.9, y: 1 }}
                style={styles.fill}
              />
              <CachedInsetRelief borderRadius={14} shadow={LIQUID_SHADOWS.goldInset} zIndex={1} />
              <View style={styles.frontLayer}>
                <AppIcon name="hint" size={19} />
              </View>
            </View>
            <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85} style={styles.secondaryTitle}>
              Explică-mi altfel
            </Text>
            {!isNarrow ? (
              <View collapsable={false} style={styles.secondaryTag}>
                <Text style={styles.secondaryTagText}>Mai simplu</Text>
              </View>
            ) : (
              <View style={styles.frontLayer}>
                <MiniGlyph name="next" size={14} color={colors.violetDeep} />
              </View>
            )}
          </PressableScale>

          <PressableScale
            accessibilityRole="button"
            accessibilityLabel="Raportează o problemă în explicație"
            pressedScale={0.94}
            haptic="selection"
            onPress={openFeedback}
            backdrop={
              <CachedOutsetShadow
                borderRadius={radii.pill}
                shadow={LIQUID_SHADOWS.cardOutsetSoft}
                padTop={3}
                padX={5}
                padBottom={9}
              />
            }
            contentStyle={styles.reportAction}
          >
            <CachedInsetRelief borderRadius={radii.pill} shadow={LIQUID_SHADOWS.cardInsetSoft} />
            <MiniGlyph name="flag" size={16} color={colors.inkSoft} />
          </PressableScale>
        </View>

        <ComicButton
          compact
          title={nextTitle}
          subtitle={nextSubtitle}
          icon={isLastStep ? 'trophy' : undefined}
          trailingIcon={isLastStep ? 'check' : 'next'}
          tone={isLastStep ? 'gold' : 'lime'}
          onPress={next}
        />
      </View>

      <ActionToast toast={toast} bottomOffset={bottomSpace + 114} />

      {alternate ? (
        <LessonAlternateModal
          stepNumber={step + 1}
          alternative={current.alternative}
          readingScale={readingScale}
          bottomSpace={bottomSpace}
          reducedMotion={reducedMotion}
          onClosed={() => setAlternate(false)}
        />
      ) : null}

      {problemOpen ? (
        <LessonProblemModal
          title={lesson.title}
          topic={lesson.topic}
          isCheck={isCheck}
          stepCount={lesson.steps.length}
          problem={lesson.problem}
          problemAccessible={problemAccessible}
          readingScale={readingScale}
          sourceImage={sourceImage}
          bottomSpace={bottomSpace}
          reducedMotion={reducedMotion}
          onShare={shareLesson}
          onClosed={() => setProblemOpen(false)}
        />
      ) : null}

      {roadmapOpen ? (
        <LessonRoadmapModal
          lesson={lesson}
          currentStep={step}
          bottomSpace={bottomSpace}
          reducedMotion={reducedMotion}
          onSelectStep={jumpToStep}
          onOpenSummary={openSummary}
          onClosed={() => setRoadmapOpen(false)}
        />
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
          onAfterClose={handleRemoveModalClosed}
        />
      ) : null}

      {feedbackEverOpened ? (
        <FeedbackSheet visible={feedbackOpen} lessonId={route.params.lessonId} onClose={() => setFeedbackOpen(false)} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.canvas },
  fill: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  frontLayer: { zIndex: 2, alignItems: 'center', justifyContent: 'center' },

  canopyWrap: {
    width: '100%',
    position: 'relative',
    zIndex: 4,
  },
  canopy: {
    width: '100%',
    borderBottomLeftRadius: 26,
    borderBottomRightRadius: 26,
    overflow: 'hidden',
    paddingBottom: 12,
    position: 'relative',
    zIndex: 1,
  },
  canopyInner: {
    width: '100%',
    paddingTop: 5,
    gap: 8,
    zIndex: 3,
  },
  canopyRow: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  canopyActionBtn: {
    borderRadius: 21,
    borderWidth: 1.1,
    borderColor: 'rgba(255, 255, 255, 0.92)',
    backgroundColor: '#FFFFFF',
  },
  canopyCopy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  canopyTitle: {
    fontFamily: fonts.display,
    color: colors.paper,
    fontSize: 20,
    lineHeight: 24,
    letterSpacing: -0.2,
    textShadowColor: 'rgba(18, 6, 62, 0.28)',
    textShadowOffset: { width: 0, height: 1.5 },
    textShadowRadius: 3,
  },
  canopyEyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  canopyEyebrowDot: {
    width: 6.5,
    height: 6.5,
    borderRadius: 3.5,
    backgroundColor: colors.lime,
  },
  canopyEyebrow: {
    flexShrink: 1,
    fontFamily: fonts.bodyBold,
    color: 'rgba(242, 240, 255, 0.92)',
    fontSize: 10,
    letterSpacing: 0.85,
    includeFontPadding: false,
  },

  progressBlock: { marginTop: 9, marginBottom: 8 },
  stage: { flex: 1, minHeight: 0, gap: 9, paddingBottom: 2 },

  // Pure-white 3D Liquid-Glass statement header bar
  problemWrap: {},
  problemRow: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 20,
    borderWidth: 1.1,
    borderColor: 'rgba(255, 255, 255, 0.94)',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 10,
    paddingVertical: 7,
    overflow: 'hidden',
    position: 'relative',
  },
  problemIcon: {
    width: 34,
    height: 34,
    borderRadius: 12,
    borderWidth: 1.1,
    borderColor: 'rgba(255, 255, 255, 0.84)',
    backgroundColor: colors.lime,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    position: 'relative',
    zIndex: 2,
  },
  problemIconText: {
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 15,
    lineHeight: 18,
    includeFontPadding: false,
    zIndex: 2,
  },
  problemCopy: {
    flex: 1,
    minWidth: 0,
    gap: 1.5,
    zIndex: 2,
  },
  problemMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  problemTopic: {
    flexShrink: 1,
    fontFamily: fonts.bodyBold,
    color: colors.violetDeep,
    fontSize: 10,
    lineHeight: 13,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    includeFontPadding: false,
  },
  verdictMicroChip: {
    flexShrink: 0,
    minHeight: 20,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  verdictMicroText: {
    fontFamily: fonts.bodyBold,
    fontSize: 9.5,
    lineHeight: 13,
    paddingHorizontal: 1,
    includeFontPadding: false,
  },
  problem: {
    fontFamily: fonts.displaySemi,
    color: colors.ink,
    fontSize: 13.5,
    lineHeight: 17,
    includeFontPadding: false,
  },
  problemActionPill: {
    flexShrink: 0,
    minHeight: 30,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.34)',
    backgroundColor: colors.violet,
    overflow: 'hidden',
    position: 'relative',
    zIndex: 2,
  },
  problemAction: {
    fontFamily: fonts.bodyBold,
    color: colors.paper,
    fontSize: 11,
    lineHeight: 14,
    includeFontPadding: false,
    zIndex: 2,
  },

  // Pure floating 3D porcelain paper canvas
  cardWrap: {
    flex: 1,
    minHeight: 0,
    position: 'relative',
  },
  cardFace: {
    flex: 1,
    minHeight: 0,
    borderRadius: 26,
    borderWidth: 1.15,
    borderColor: 'rgba(255, 255, 255, 0.96)',
    backgroundColor: '#FFFFFF',
    overflow: 'hidden',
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
  pillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    zIndex: 2,
  },
  pillRowCompact: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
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
  stepStampWrap: {
    flexShrink: 1,
    zIndex: 2,
  },
  stepStampPill: {
    flexShrink: 1,
    minHeight: 28,
    borderRadius: 999,
    justifyContent: 'center',
    position: 'relative',
  },
  stepStampInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    zIndex: 2,
  },
  stepStampDot: {
    flexShrink: 0,
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  stepStampText: {
    flexShrink: 1,
    fontFamily: fonts.bodyBold,
    color: colors.ink,
    fontSize: 10.5,
    lineHeight: 15,
    letterSpacing: 0.3,
    paddingHorizontal: 1,
    includeFontPadding: false,
  },
  stepStampCaret: {
    fontFamily: fonts.bodyBold,
    color: colors.inkSoft,
    fontSize: 10.5,
    lineHeight: 15,
    includeFontPadding: false,
  },
  quickResultPill: {
    flexShrink: 0,
    minHeight: 28,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  quickResultStar: {
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 11.5,
    lineHeight: 15,
    includeFontPadding: false,
  },
  quickResultText: {
    fontFamily: fonts.bodyBold,
    color: colors.ink,
    fontSize: 11,
    lineHeight: 15,
    paddingHorizontal: 1,
    includeFontPadding: false,
  },
  cardCuePill: {
    flexShrink: 0,
    minHeight: 28,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  cardCueText: {
    fontFamily: fonts.bodyBold,
    color: colors.inkSoft,
    fontSize: 10.5,
    lineHeight: 15,
    paddingHorizontal: 1,
    includeFontPadding: false,
  },
  cardCueTextFinal: {
    color: colors.ink,
  },
  documentFrame: { flex: 1, minHeight: 0, overflow: 'hidden', backgroundColor: '#FFFFFF' },

  // Action dock
  actionDock: { backgroundColor: colors.canvas, paddingTop: 7, gap: 7 },
  secondaryRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  prevStepAction: {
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
  secondaryActionWrap: { flex: 1 },
  secondaryAction: {
    height: 46,
    borderRadius: radii.pill,
    borderWidth: 1.1,
    borderColor: 'rgba(255, 255, 255, 0.94)',
    backgroundColor: '#F6F1FF',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    overflow: 'hidden',
    position: 'relative',
  },
  hintIconBadge: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 240, 0.85)',
    backgroundColor: colors.gold,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    position: 'relative',
    zIndex: 2,
  },
  secondaryTitle: { flex: 1, fontFamily: fonts.bodyBold, color: colors.ink, fontSize: 12.5, zIndex: 2 },
  secondaryTag: {
    flexShrink: 0,
    paddingHorizontal: 9,
    paddingVertical: 3.5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(124, 60, 255, 0.14)',
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
    zIndex: 2,
  },
  secondaryTagText: {
    fontFamily: fonts.bodyBold,
    color: colors.violetDeep,
    fontSize: 10,
    lineHeight: 13,
    includeFontPadding: false,
  },
  reportAction: {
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

  // Bottom sheets
  modalLayer: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, zIndex: 30, justifyContent: 'flex-end' },
  scrim: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: 'rgba(20, 15, 46, 0.48)' },
  sheetGradient: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
  },
  sheet: {
    width: '100%',
    maxWidth: 640,
    height: '82%',
    alignSelf: 'center',
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    borderTopWidth: 1.25,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.94)',
    backgroundColor: colors.canvas,
    paddingHorizontal: 16,
    paddingTop: 12,
    overflow: 'hidden',
  },
  problemSheet: {
    width: '100%',
    maxWidth: 640,
    height: '86%',
    alignSelf: 'center',
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    borderTopWidth: 1.25,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.94)',
    backgroundColor: colors.canvas,
    paddingHorizontal: 16,
    paddingTop: 12,
    overflow: 'hidden',
  },
  sheetHandle: { width: 40, height: 4.5, borderRadius: 999, backgroundColor: '#DBD1F0', alignSelf: 'center', marginBottom: 12 },
  sheetBannerWrap: {
    position: 'relative',
    marginBottom: 12,
  },
  sheetBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    padding: 12,
    borderRadius: 22,
    borderWidth: 1.15,
    borderColor: 'rgba(255, 255, 255, 0.96)',
    backgroundColor: '#FFFFFF',
    overflow: 'hidden',
    position: 'relative',
    zIndex: 1,
  },
  sheetMascotBadge: {
    width: 52,
    height: 52,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    zIndex: 2,
  },
  sheetIcon: {
    width: 44,
    height: 44,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    zIndex: 2,
  },
  problemSheetIcon: {},
  sheetCopy: { flex: 1, minWidth: 0, gap: 3, zIndex: 2 },
  sheetTagRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 5 },
  sheetLimeStamp: {
    paddingHorizontal: 9,
    paddingVertical: 2.5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(138, 188, 16, 0.24)',
    backgroundColor: '#F0FFBF',
  },
  sheetLimeStampText: {
    ...typography.kicker,
    fontSize: 9.5,
    color: colors.limeDeep,
    includeFontPadding: false,
  },
  sheetModePill: {
    paddingHorizontal: 9,
    paddingVertical: 2.5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(24, 166, 184, 0.22)',
    backgroundColor: '#E4F9FC',
  },
  sheetModePillCheck: {
    borderColor: 'rgba(240, 106, 67, 0.22)',
    backgroundColor: '#FFEBE3',
  },
  sheetModePillText: {
    ...typography.kicker,
    fontSize: 9.5,
    color: colors.cyanDeep,
    includeFontPadding: false,
  },
  sheetTopicPill: {
    flexShrink: 1,
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(124, 60, 255, 0.14)',
    backgroundColor: '#F2EAFF',
  },
  sheetTopicPillText: {
    fontFamily: fonts.bodyBold,
    fontSize: 10,
    lineHeight: 13,
    color: colors.violetDeep,
    includeFontPadding: false,
  },
  sheetTitle: { fontFamily: fonts.displaySemi, color: colors.ink, fontSize: 17.5, lineHeight: 21 },
  sheetPaperWrap: {
    flex: 1,
    minHeight: 0,
    marginBottom: 11,
    position: 'relative',
  },
  sheetPaper: {
    flex: 1,
    minHeight: 0,
    borderRadius: 24,
    borderWidth: 1.15,
    borderColor: 'rgba(255, 255, 255, 0.96)',
    backgroundColor: '#FFFFFF',
    overflow: 'hidden',
    paddingHorizontal: 6,
    position: 'relative',
    zIndex: 1,
  },
  sheetDocument: { flex: 1 },
  problemTabs: { marginBottom: 10 },
  problemContentWrap: {
    flex: 1,
    minHeight: 0,
    position: 'relative',
  },
  problemContent: {
    flex: 1,
    minHeight: 0,
    borderRadius: 24,
    borderWidth: 1.15,
    borderColor: 'rgba(255, 255, 255, 0.96)',
    overflow: 'hidden',
    backgroundColor: '#FFFFFF',
    position: 'relative',
    paddingHorizontal: 6,
    zIndex: 1,
  },
  problemPane: { flex: 1 },
  problemPaneOverlay: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, padding: 8 },
  problemSheetFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    marginTop: 11,
  },
  sheetShareWrap: {
    flex: 1,
  },
  sheetShareButton: {
    minHeight: 48,
    borderRadius: radii.pill,
    borderWidth: 1.15,
    borderColor: 'rgba(255, 255, 255, 0.94)',
    backgroundColor: '#F3ECFF',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
    overflow: 'hidden',
    position: 'relative',
  },
  sheetShareText: {
    fontFamily: fonts.bodyBold,
    color: colors.violetDeep,
    fontSize: 13,
    lineHeight: 16,
    includeFontPadding: false,
    zIndex: 2,
  },
  sheetDoneWrap: {
    flex: 1.2,
  },
  sheetDoneButton: {
    minHeight: 48,
    borderRadius: radii.pill,
    borderWidth: 1.15,
    borderColor: '#F4FFA6',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
    overflow: 'hidden',
    position: 'relative',
  },
  sheetDoneText: {
    fontFamily: fonts.displaySemi,
    color: colors.ink,
    fontSize: 14,
    lineHeight: 17,
    includeFontPadding: false,
    zIndex: 2,
  },
  sourceImageCard: { flex: 1, padding: 8, borderRadius: 18, borderWidth: 1.15, borderColor: colors.borderHairline, backgroundColor: '#FAF7FF' },
  sourceImage: { width: '100%', height: '100%', borderRadius: 12 },
});
