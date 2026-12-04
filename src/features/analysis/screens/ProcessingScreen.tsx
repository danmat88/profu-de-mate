import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import type { StackScreenProps } from '@react-navigation/stack';
import { LinearGradient } from 'expo-linear-gradient';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, BackHandler, Image, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaFrame, useSafeAreaInsets } from 'react-native-safe-area-context';
import { beginAppTransition } from '../../../shared/context/TransitionMotionContext';
import { useReducedMotion } from '../../../shared/hooks/useReducedMotion';
import { useResponsiveLayout } from '../../../shared/hooks/useResponsiveLayout';
import {
  cosinePingPongRange,
  createNativeLoop,
  SILKY_EASE_OUT,
  WAVE_INPUT_17,
} from '../../../shared/motion/nativeMotion';
import { recordDiagnosticError } from '../../../shared/services/diagnostics';
import { assertSessionActive, captureSession, type ActiveSession } from '../../../shared/services/sessionGuard';
import { resetPreservingHome, returnHomePreservingStack } from '../../../shared/utils/stackReset';
import { colors, fonts } from '../../../shared/theme';
import type { CapturedImage, CommercialAccess, MathAnalysis, RootStackParamList } from '../../../shared/types';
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
import { IconButton } from '../../../shared/ui/IconButton';
import { Mascot } from '../../../shared/ui/Mascot';
import { MiniGlyph } from '../../../shared/ui/MiniGlyph';
import { PressableScale } from '../../../shared/ui/PressableScale';
import {
  CHECK_HERO_GRADIENT,
  ROYAL_HERO_GRADIENT,
  RoyalHeroCanopyBackdrop,
  StudioCardBackdrop,
} from '../../../shared/ui/RoyalHeroCanopyBackdrop';
import { SmoothPop, SmoothSettle } from '../../../shared/ui/SmoothReveal';
import { SpotlightAura } from '../../../shared/ui/SpotlightAura';
import { Text } from '../../../shared/ui/Typography';
import { QuotaResetTimer } from '../../access/components/QuotaResetTimer';
import { useCommercial } from '../../access/context/CommercialContext';
import { commercialGateFromError, isTemporaryCommercialLimit } from '../../access/services/commercial';
import { deleteTemporaryCapturedImages } from '../../capture/services/temporaryImages';
import { FeedbackSheet } from '../../feedback/components/FeedbackSheet';
import { beginLessonPresentation, waitForLessonPresentation } from '../../lessons/services/lessonPresentation';
import { contentToAccessibleText } from '../../math/utils/mathContent';
import { AnalysisActivity } from '../components/AnalysisActivity';
import { analyzeOrResumeMathImage, friendlyAnalysisError } from '../services/mathAnalysis';
import { clearPendingAnalysis, savePendingAnalysis } from '../services/pendingAnalysis';

type Props = StackScreenProps<RootStackParamList, 'Processing'>;
type ScreenState =
  | { kind: 'analyzing' }
  | { kind: 'rejected'; result: MathAnalysis }
  | { kind: 'commercial'; message: string; reason: string; access: CommercialAccess | null }
  | { kind: 'error'; message: string };

type Rect = { x: number; y: number; width: number; height: number };

function containedImageRect(frameWidth: number, frameHeight: number, image: CapturedImage): Rect {
  const inset = 10;
  const availableWidth = Math.max(1, frameWidth - inset * 2);
  const availableHeight = Math.max(1, frameHeight - inset * 2);
  if (image.width <= 0 || image.height <= 0) {
    return { x: inset, y: inset, width: availableWidth, height: availableHeight };
  }
  const scale = Math.min(availableWidth / image.width, availableHeight / image.height);
  const width = image.width * scale;
  const height = image.height * scale;
  return {
    x: inset + (availableWidth - width) / 2,
    y: inset + (availableHeight - height) / 2,
    width,
    height,
  };
}

export function ProcessingScreen({ navigation, route }: Props) {
  const frame = useSafeAreaFrame();
  const { height, gutter, contentWidth, isNarrow, isVeryShort } = useResponsiveLayout(frame);
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const focused = useIsFocused();
  const { access: commercialAccess } = useCommercial();
  const [preparingLesson, setPreparingLesson] = useState(false);
  const [requestKey, setRequestKey] = useState(0);
  const [takingLong, setTakingLong] = useState(false);
  const [feedbackVisible, setFeedbackVisible] = useState(false);
  const [screenState, setScreenState] = useState<ScreenState>({ kind: 'analyzing' });
  const [sceneReady, setSceneReady] = useState(reducedMotion);
  const orbit = useRef(new Animated.Value(0)).current;
  const scanVisibility = useRef(new Animated.Value(1)).current;
  const reducedMotionRef = useRef(reducedMotion);
  reducedMotionRef.current = reducedMotion;
  const resumeAfterPaywall = useRef(false);
  const isCheck = route.params.mode === 'check';
  const stageHeight = Math.max(isVeryShort ? 174 : 210, Math.min(276, height * (isVeryShort ? 0.28 : 0.33)));
  const analysisFrameHeight = Math.max(isVeryShort ? 164 : 198, Math.min(258, stageHeight - 10));
  const analysisFrameWidth = Math.min(440, Math.max(220, contentWidth - 4));
  const analysisImageRect = containedImageRect(analysisFrameWidth, analysisFrameHeight, route.params.image);
  const analysisImageStyle = {
    left: analysisImageRect.x,
    top: analysisImageRect.y,
    width: analysisImageRect.width,
    height: analysisImageRect.height,
  };
  const scanStart = analysisImageRect.y + 8;
  const scanEnd = analysisImageRect.y + Math.max(8, analysisImageRect.height - 8);
  const scanStyle = useMemo(
    () => ({
      opacity: Animated.multiply(
        scanVisibility,
        orbit.interpolate({ inputRange: [0, 0.06, 0.9, 1], outputRange: [0, 0.92, 0.92, 0] }),
      ),
      transform: [
        {
          translateY: orbit.interpolate({
            inputRange: WAVE_INPUT_17,
            outputRange: cosinePingPongRange(scanStart, scanEnd),
          }),
        },
      ],
    }),
    [orbit, scanEnd, scanStart, scanVisibility],
  );
  const topSpace = Math.max(insets.top ?? 0, 0);
  const bottomSpace = Math.max(insets.bottom, 12);
  const canReturnToPhoto = route.params.origin === 'review' && navigation.canGoBack();
  const returnToPhotoOrHome = () => {
    clearPendingAnalysis();
    beginAppTransition();
    if (canReturnToPhoto) navigation.goBack();
    else {
      deleteTemporaryCapturedImages([route.params.image.uri]);
      returnHomePreservingStack(navigation);
    }
  };
  const retakePhoto = () => {
    clearPendingAnalysis();
    deleteTemporaryCapturedImages([route.params.image.uri]);
    beginAppTransition();
    resetPreservingHome(navigation, [
      { name: 'Capture', params: { mode: route.params.mode } },
    ]);
  };
  const continueInBackground = () => {
    beginAppTransition();
    returnHomePreservingStack(navigation);
  };

  const hardwareBackRef = useRef(() => {
    if (screenState.kind === 'analyzing') continueInBackground();
    else returnToPhotoOrHome();
  });
  hardwareBackRef.current = () => {
    if (screenState.kind === 'analyzing') continueInBackground();
    else returnToPhotoOrHome();
  };

  useFocusEffect(useCallback(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (feedbackVisible) return false;
      hardwareBackRef.current();
      return true;
    });
    return () => subscription.remove();
  }, [feedbackVisible]));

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
          settleTimer = setTimeout(() => {
            setSceneReady(true);
          }, 80);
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

  useEffect(() => {
    if (!focused || !sceneReady || screenState.kind !== 'analyzing') {
      orbit.stopAnimation();
      return undefined;
    }
    if (reducedMotion) {
      orbit.setValue(0.25);
      return undefined;
    }
    const orbiting = createNativeLoop(orbit, 3_900);
    orbiting.start();
    return () => {
      orbiting.stop();
      orbit.stopAnimation();
    };
  }, [focused, orbit, reducedMotion, sceneReady, screenState.kind]);

  useFocusEffect(useCallback(() => {
    if (resumeAfterPaywall.current && commercialAccess?.canAnalyze) {
      resumeAfterPaywall.current = false;
      setRequestKey((value) => value + 1);
    }
    return () => undefined;
  }, [commercialAccess?.canAnalyze]));

  useEffect(() => {
    let mounted = true;
    let session: ActiveSession;
    try {
      session = captureSession(route.params.userId);
    } catch {
      clearPendingAnalysis(route.params.requestId);
      beginAppTransition();
      returnHomePreservingStack(navigation);
      return undefined;
    }
    const isActive = () => {
      if (!mounted) return false;
      try { assertSessionActive(session); return true; } catch { return false; }
    };
    savePendingAnalysis(route.params.mode, route.params.image, route.params.requestId, route.params.userId);
    setScreenState({ kind: 'analyzing' });
    setTakingLong(false);
    setPreparingLesson(false);
    scanVisibility.stopAnimation();
    scanVisibility.setValue(1);

    const slowStage = setTimeout(() => {
      if (mounted) setTakingLong(true);
    }, 20_000);

    analyzeOrResumeMathImage(
      route.params.mode,
      route.params.image,
      route.params.requestId,
      route.params.origin === 'home' || requestKey > 0,
      () => !isActive(),
      route.params.userId,
    )
      .then(async ({ lessonId, result }) => {
        if (!isActive()) return;
        let lessonParams: RootStackParamList['Lesson'] | undefined;
        let lessonPresentation: Promise<boolean> | undefined;
        if (result.status === 'ready' && lessonId) {
          setPreparingLesson(true);
          orbit.stopAnimation();
          Animated.timing(scanVisibility, {
            toValue: 0,
            duration: reducedMotionRef.current ? 0 : 220,
            easing: SILKY_EASE_OUT,
            useNativeDriver: true,
          }).start();
          lessonParams = {
            lesson: result,
            lessonId,
            source: 'flow',
            sourceImage: route.params.image,
          };
          beginLessonPresentation(lessonId);
          navigation.preload('Lesson', lessonParams);
          lessonPresentation = waitForLessonPresentation(lessonId);
        }
        const finish = async () => {
          if (!isActive()) return;
          if (result.status === 'ready' && lessonId && lessonParams && lessonPresentation) {
            const celebrationBeat = reducedMotionRef.current
              ? Promise.resolve()
              : new Promise<void>((resolve) => { setTimeout(resolve, 520); });
            await lessonPresentation;
            await celebrationBeat;
            if (!isActive()) return;
            clearPendingAnalysis(route.params.requestId);
            beginAppTransition();
            navigation.replace('Lesson', lessonParams);
          } else if (result.status !== 'ready') {
            clearPendingAnalysis(route.params.requestId);
            setScreenState({ kind: 'rejected', result });
          } else {
            clearPendingAnalysis(route.params.requestId);
            setScreenState({ kind: 'error', message: 'Nu am putut salva lecția. Încearcă din nou.' });
          }
        };
        await finish();
      })
      .catch((error) => {
        if (!isActive()) return;
        recordDiagnosticError('analysis_request', error);
        // Preserve the request id after transport failures so retry first
        // looks up the server result instead of charging for a second request.
        const commercial = commercialGateFromError(error);
        if (commercial && !isTemporaryCommercialLimit(commercial.reason)) {
          clearPendingAnalysis(route.params.requestId);
          setScreenState({ kind: 'commercial', message: commercial.message, reason: commercial.reason, access: commercial.access });
        } else if (commercial) {
          setScreenState({ kind: 'error', message: commercial.message });
        } else {
          setScreenState({ kind: 'error', message: friendlyAnalysisError(error) });
        }
      });

    return () => {
      mounted = false;
      clearTimeout(slowStage);
      scanVisibility.stopAnimation();
    };
  }, [navigation, orbit, requestKey, route.params.image, route.params.mode, route.params.origin, route.params.requestId, route.params.userId, scanVisibility]);

  if (screenState.kind !== 'analyzing') {
    const rejected = screenState.kind === 'rejected';
    const commercialBlocked = screenState.kind === 'commercial';
    const title = rejected
      ? screenState.result.status === 'not_math' ? 'În fotografie nu apare matematică.' : 'Fotografia nu este suficient de clară.'
      : commercialBlocked ? 'Ai ajuns la limita de azi.' : 'Analiza nu a reușit.';
    const message = rejected ? contentToAccessibleText(screenState.result.summary) : screenState.message;

    return (
      <View style={styles.safe}>
        <ComicBackdrop />
        <View style={styles.canopyOuter}>
          <CachedOutsetShadow
            topFlat
            borderRadius={28}
            shadow={LIQUID_SHADOWS.canopyArchOutset}
            padTop={0}
            padX={0}
            padBottom={32}
          />
          <View style={[styles.compactCanopy, { paddingTop: topSpace + 4, paddingHorizontal: gutter }]}>
            <RoyalHeroCanopyBackdrop
              colors={isCheck ? CHECK_HERO_GRADIENT : ROYAL_HERO_GRADIENT}
              topLeftAccent={isCheck ? '#FFD84D' : '#43D6E6'}
              bottomRightAccent={isCheck ? '#FF947A' : '#FFC42E'}
              rimRadius={28}
            />
            <View style={styles.top}>
              <Text style={styles.brand}>Profu’ de mate</Text>
              <IconButton
                label={canReturnToPhoto ? 'Înapoi la fotografie' : 'Înapoi acasă'}
                onPress={returnToPhotoOrHome}
                dark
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
              >
                <MiniGlyph name="close" size={19} color={colors.paper} />
              </IconButton>
            </View>
          </View>
        </View>

        <ScrollView
          style={styles.messageScroll}
          bounces={false}
          overScrollMode="never"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[
            styles.messageArea,
            isVeryShort && styles.messageAreaShort,
            { paddingHorizontal: gutter },
          ]}
        >
          <Enter delay={40} distance={14} style={styles.messageMascotWrap}>
            <SpotlightAura size={156} tone={commercialBlocked ? 'peach' : rejected ? 'peach' : 'rose'} active />
            <Mascot pose={commercialBlocked ? 'point' : 'oops'} size={146} active />
            <View style={styles.messageGlyph}>
              <CachedOutsetShadow
                borderRadius={999}
                shadow={commercialBlocked ? LIQUID_SHADOWS.goldOutset : LIQUID_SHADOWS.limeOutset}
                padTop={3}
                padX={5}
                padBottom={8}
              />
              <View style={[styles.messageGlyphFace, commercialBlocked && styles.messageGlyphGold]}>
                <CachedInsetRelief
                  borderRadius={999}
                  shadow={commercialBlocked ? LIQUID_SHADOWS.goldInset : LIQUID_SHADOWS.limeInset}
                  zIndex={0}
                />
                <View style={styles.frontLayer}>
                  {rejected ? <AppIcon name="camera" size={28} /> : <MiniGlyph name="spark" size={22} color={colors.ink} />}
                </View>
              </View>
            </View>
          </Enter>

          <Enter delay={90} distance={14} style={styles.messageCardWrap}>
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
                  label={rejected ? 'HAI SĂ MAI ÎNCERCĂM' : commercialBlocked ? 'ACCESUL TĂU' : 'A APĂRUT O EROARE'}
                  tone={rejected ? 'peach' : commercialBlocked ? 'gold' : 'roseSoft'}
                />
                <Text style={[styles.messageTitle, isNarrow && styles.messageTitleNarrow]}>{title}</Text>
                <Text style={styles.messageText}>{message}</Text>
              </View>
            </View>
          </Enter>

          {commercialBlocked && (screenState.access?.resetAt ?? commercialAccess?.resetAt) ? (
            <Enter delay={115} distance={14}>
              <QuotaResetTimer
                resetAt={screenState.access?.resetAt ?? commercialAccess?.resetAt}
                remaining={screenState.access?.remaining ?? commercialAccess?.remaining ?? 0}
                limit={screenState.access?.limit ?? commercialAccess?.limit ?? 5}
                premium={Boolean(screenState.access?.premium.active ?? commercialAccess?.premium.active)}
                planName={
                  (screenState.access?.premium.active ?? commercialAccess?.premium.active)
                    ? ((screenState.access?.premium.tier ?? commercialAccess?.premium.tier) === 'max' ? 'Max' : 'Pro')
                    : null
                }
                variant="hero"
                active={focused}
                style={styles.commercialTimer}
              />
            </Enter>
          ) : null}
        </ScrollView>

        <Enter delay={130} distance={12} style={[styles.messageActions, { paddingHorizontal: gutter, paddingBottom: bottomSpace }]}>
          {commercialBlocked ? (
            <ComicButton
              compact
              title="Vezi opțiunile"
              subtitle="Descoperă Profu’ Pro sau Profu’ Max."
              icon="trophy"
              tone="lime"
              onPress={() => {
                resumeAfterPaywall.current = true;
                beginAppTransition();
                navigation.navigate('Paywall', { source: 'quota', ...(screenState.access ? { access: screenState.access } : {}) });
              }}
            />
          ) : null}
          {!rejected && !commercialBlocked ? (
            <ComicButton
              compact
              title="Încearcă din nou"
              trailingIcon="retry"
              tone="lime"
              onPress={() => setRequestKey((value) => value + 1)}
            />
          ) : null}
          {!commercialBlocked ? (
            <ComicButton
              compact
              title="Fotografiază din nou"
              icon="camera"
              tone={rejected ? 'lime' : 'violet'}
              onPress={retakePhoto}
            />
          ) : null}
          {rejected ? (
            <Pressable accessibilityRole="button" onPress={() => setFeedbackVisible(true)} style={styles.backLink}>
              <Text style={styles.backLinkText}>Raportează răspunsul</Text>
            </Pressable>
          ) : null}
          <Pressable accessibilityRole="button" onPress={returnToPhotoOrHome} style={styles.backLink}>
            <Text style={styles.backLinkText}>{canReturnToPhoto ? 'Înapoi la fotografia aleasă' : 'Înapoi acasă'}</Text>
          </Pressable>
        </Enter>
        <FeedbackSheet visible={feedbackVisible} requestId={route.params.requestId} onClose={() => setFeedbackVisible(false)} />
      </View>
    );
  }

  return (
    <View style={styles.safe}>
      <ComicBackdrop />
      <View style={styles.sceneContent}>
        <View style={styles.canopyOuter}>
          <CachedOutsetShadow
            topFlat
            borderRadius={30}
            shadow={LIQUID_SHADOWS.canopyArchOutset}
            padTop={0}
            padX={0}
            padBottom={32}
          />
          <View style={[styles.heroCanopy, isVeryShort && styles.heroCanopyShort, { paddingTop: topSpace + 4, paddingHorizontal: gutter }]}>
            <RoyalHeroCanopyBackdrop
              colors={isCheck ? CHECK_HERO_GRADIENT : ROYAL_HERO_GRADIENT}
              topLeftAccent={isCheck ? '#FFD84D' : '#43D6E6'}
              bottomRightAccent={isCheck ? '#FF947A' : '#FFC42E'}
              rimRadius={30}
            />
            <View style={styles.top}>
              <View style={styles.brandRow}>
                <View style={[styles.brandDotHalo, isCheck && styles.brandDotHaloCheck]}>
                  <View style={[styles.brandDot, isCheck && styles.brandDotCheck]} />
                </View>
                <Text style={styles.brand}>Profu’ lucrează</Text>
              </View>
              <PressableScale
                accessibilityRole="button"
                accessibilityLabel="Continuă analiza în fundal și revino acasă"
                pressedScale={0.95}
                haptic="selection"
                onPress={continueInBackground}
                backdrop={
                  <CachedOutsetShadow
                    borderRadius={999}
                    shadow={LIQUID_SHADOWS.canopyGlassOutset}
                    padTop={4}
                    padX={6}
                    padBottom={10}
                  />
                }
                contentStyle={styles.stopButton}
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
                <Text style={styles.stopText}>ACASĂ</Text>
              </PressableScale>
            </View>

            <View style={[styles.tutorBanner, isVeryShort && styles.tutorBannerShort]}>
              <View style={[styles.tutorMascotStage, isVeryShort && styles.tutorMascotStageShort]}>
                <SpotlightAura size={isVeryShort ? 72 : 88} tone="onViolet" active={focused && sceneReady} />
                <Mascot pose={preparingLesson ? 'cheer' : 'thinking'} size={isVeryShort ? 72 : 86} active={focused && sceneReady} />
              </View>
              <View style={styles.tutorCopy}>
                <SmoothPop
                  trigger={preparingLesson}
                  animateOnMount={false}
                  fromScale={0.88}
                  fadeOnMount={false}
                  style={[styles.guideBubble, isCheck && styles.guideBubbleCheck, preparingLesson && styles.guideBubbleReady]}
                >
                  <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={styles.guideText}>
                    {preparingLesson ? 'Gata! O așez…' : isCheck ? 'Verific atent…' : 'Citesc atent…'}
                  </Text>
                </SmoothPop>
                <SmoothSettle changeKey={`${preparingLesson}-${takingLong}`} distance={5}>
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.76}
                    style={[styles.title, isNarrow && styles.titleNarrow]}
                  >
                    {preparingLesson ? 'Lecția ta e gata!' : isCheck ? 'Verific fiecare pas.' : 'Pregătesc rezolvarea.'}
                  </Text>
                  <Text
                    accessibilityLiveRegion="polite"
                    numberOfLines={2}
                    adjustsFontSizeToFit
                    minimumFontScale={0.78}
                    style={styles.subtitle}
                  >
                    {preparingLesson
                      ? 'Așez pașii și formulele frumos în pagină.'
                      : takingLong
                        ? 'Încă lucrez. Problemele mai lungi pot avea nevoie de puțin timp.'
                        : 'Poate dura puțin, în funcție de problemă și de conexiune.'}
                  </Text>
                </SmoothSettle>
              </View>
            </View>
          </View>
        </View>

        <View style={[styles.analysisBody, { paddingHorizontal: gutter, paddingBottom: bottomSpace }]}>
          <View style={[styles.stage, { height: stageHeight }]}>
            <View style={styles.analysisFrameShadow}>
              <CachedOutsetShadow
                borderRadius={28}
                shadow={isCheck ? LIQUID_SHADOWS.roseSoftOutset : LIQUID_SHADOWS.cardOutset}
                padTop={12}
                padX={16}
                padBottom={22}
              />
              <View pointerEvents="none" style={[styles.analysisFrame, { width: analysisFrameWidth, height: analysisFrameHeight }]}>
                <StudioCardBackdrop checkTheme={isCheck} />
                <CachedInsetRelief
                  borderRadius={27}
                  shadow={isCheck ? LIQUID_SHADOWS.roseSoftInset : LIQUID_SHADOWS.cardInset}
                  zIndex={0}
                />
                <Image
                  accessible={false}
                  source={{ uri: route.params.image.uri }}
                  resizeMode="contain"
                  resizeMethod="resize"
                  fadeDuration={0}
                  style={[styles.analysisPhoto, analysisImageStyle]}
                />
                <View style={[styles.analysisVeil, analysisImageStyle]} />
                <Animated.View style={[styles.analysisScan, {
                  left: analysisImageRect.x + 12,
                  width: Math.max(24, analysisImageRect.width - 24),
                }, scanStyle]}>
                  <LinearGradient
                    colors={isCheck
                      ? ['rgba(255,212,71,0)', 'rgba(255,212,71,0.42)', 'rgba(255,212,71,0)']
                      : ['rgba(255,196,46,0)', 'rgba(255,196,46,0.40)', 'rgba(255,196,46,0)']}
                    style={styles.analysisScanHalo}
                  />
                  <View style={[styles.analysisScanCore, isCheck && styles.analysisScanCoreCheck]} />
                </Animated.View>
                <View style={[styles.corner, styles.cornerTL, { left: analysisImageRect.x, top: analysisImageRect.y }, isCheck && styles.cornerCheck]} />
                <View style={[styles.corner, styles.cornerTR, { right: analysisFrameWidth - analysisImageRect.x - analysisImageRect.width, top: analysisImageRect.y }, isCheck && styles.cornerCheck]} />
                <View style={[styles.corner, styles.cornerBL, { left: analysisImageRect.x, bottom: analysisFrameHeight - analysisImageRect.y - analysisImageRect.height }, isCheck && styles.cornerCheck]} />
                <View style={[styles.corner, styles.cornerBR, { right: analysisFrameWidth - analysisImageRect.x - analysisImageRect.width, bottom: analysisFrameHeight - analysisImageRect.y - analysisImageRect.height }, isCheck && styles.cornerCheck]} />
              </View>
            </View>
          </View>

          <AnalysisActivity preparing={preparingLesson} check={isCheck} active={focused && sceneReady} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.canvas, overflow: 'hidden' },
  sceneContent: { flex: 1 },
  frontLayer: { zIndex: 2, alignItems: 'flex-start' },
  canopyOuter: { position: 'relative', zIndex: 1 },
  compactCanopy: {
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
    paddingBottom: 8,
    overflow: 'hidden',
    position: 'relative',
  },
  heroCanopy: {
    borderBottomLeftRadius: 30,
    borderBottomRightRadius: 30,
    paddingBottom: 14,
    overflow: 'hidden',
    position: 'relative',
  },
  heroCanopyShort: { paddingBottom: 10 },
  analysisBody: { flex: 1, justifyContent: 'space-between', paddingTop: 12, zIndex: 2 },
  top: { height: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', zIndex: 2 },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 9 },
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
  stopButton: {
    minWidth: 94,
    height: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    borderWidth: 1.15,
    borderColor: 'rgba(255, 255, 255, 0.34)',
    borderRadius: 999,
    paddingHorizontal: 14,
    overflow: 'hidden',
    position: 'relative',
  },
  stopText: { fontFamily: fonts.bodyBold, color: colors.paper, fontSize: 12, letterSpacing: 0.8, zIndex: 2 },
  stage: { alignItems: 'center', justifyContent: 'center', position: 'relative' },
  analysisFrameShadow: {
    borderRadius: 28,
    position: 'relative',
  },
  analysisFrame: {
    width: '100%',
    maxWidth: 440,
    borderRadius: 28,
    borderWidth: 1.4,
    borderColor: '#FFFFFF',
    backgroundColor: '#FFFFFF',
    overflow: 'hidden',
    position: 'relative',
  },
  analysisPhoto: { position: 'absolute', borderRadius: 18, borderWidth: 1, borderColor: 'rgba(92, 48, 210, 0.14)', zIndex: 1 },
  analysisVeil: { position: 'absolute', borderRadius: 18, backgroundColor: 'rgba(32, 12, 92, 0.08)', zIndex: 2 },
  analysisScan: { position: 'absolute', top: -9, height: 22, justifyContent: 'center', zIndex: 3 },
  analysisScanHalo: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, borderRadius: 11 },
  analysisScanCore: { width: '100%', height: 3, borderRadius: 2, backgroundColor: colors.lime },
  analysisScanCoreCheck: { backgroundColor: colors.gold },
  corner: { position: 'absolute', width: 32, height: 32, borderColor: colors.lime, zIndex: 4 },
  cornerCheck: { borderColor: colors.gold },
  cornerTL: { left: 13, top: 13, borderLeftWidth: 5, borderTopWidth: 5, borderTopLeftRadius: 10 },
  cornerTR: { right: 13, top: 13, borderRightWidth: 5, borderTopWidth: 5, borderTopRightRadius: 10 },
  cornerBL: { left: 13, bottom: 13, borderLeftWidth: 5, borderBottomWidth: 5, borderBottomLeftRadius: 10 },
  cornerBR: { right: 13, bottom: 13, borderRightWidth: 5, borderBottomWidth: 5, borderBottomRightRadius: 10 },
  tutorBanner: {
    height: 108,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 2,
    zIndex: 2,
  },
  tutorBannerShort: {
    height: 94,
  },
  tutorMascotStage: {
    width: 92,
    height: 92,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    position: 'relative',
  },
  tutorMascotStageShort: {
    width: 78,
    height: 78,
  },
  tutorCopy: { flex: 1, minWidth: 0, alignItems: 'flex-start', justifyContent: 'center' },
  guideBubble: {
    height: 24,
    justifyContent: 'center',
    borderRadius: 999,
    backgroundColor: colors.lime,
    paddingHorizontal: 11,
    marginBottom: 5,
  },
  guideBubbleCheck: { backgroundColor: colors.gold },
  guideBubbleReady: { backgroundColor: colors.lime },
  guideText: { fontFamily: fonts.bodyBold, color: colors.ink, fontSize: 11, lineHeight: 14 },
  title: { fontFamily: fonts.display, color: colors.paper, fontSize: 22, lineHeight: 28, height: 28 },
  titleNarrow: { fontSize: 20, lineHeight: 25, height: 25 },
  subtitle: { fontFamily: fonts.body, color: '#EFEAFF', fontSize: 12.5, lineHeight: 17.5, height: 36, marginTop: 3 },
  messageScroll: { flex: 1 },
  messageArea: { flexGrow: 1, justifyContent: 'center', paddingTop: 10, paddingBottom: 14, gap: 10 },
  messageAreaShort: { paddingTop: 6 },
  messageMascotWrap: { height: 172, alignItems: 'center', justifyContent: 'center', position: 'relative' },
  messageGlyph: {
    position: 'absolute',
    right: '21%',
    bottom: 8,
    width: 46,
    height: 46,
    borderRadius: 999,
  },
  messageGlyphFace: {
    width: 46,
    height: 46,
    borderRadius: 999,
    backgroundColor: colors.lime,
    borderWidth: 1.25,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    position: 'relative',
  },
  messageGlyphGold: { backgroundColor: colors.gold },
  messageCardWrap: { width: '100%', position: 'relative' },
  messageCard: {
    minHeight: 158,
    borderRadius: 28,
    borderWidth: 1.4,
    borderColor: '#FFFFFF',
    backgroundColor: '#FFFFFF',
    padding: 20,
    overflow: 'hidden',
    position: 'relative',
  },
  messageTitle: { fontFamily: fonts.display, color: colors.ink, fontSize: 24, lineHeight: 29, marginTop: 10 },
  messageTitleNarrow: { fontSize: 22, lineHeight: 26 },
  messageText: { fontFamily: fonts.body, color: colors.inkSoft, fontSize: 14, lineHeight: 21, marginTop: 8 },
  commercialTimer: { marginTop: 4 },
  messageActions: { gap: 8, paddingTop: 8 },
  backLink: { minHeight: 46, alignItems: 'center', justifyContent: 'center' },
  backLinkText: { fontFamily: fonts.bodyBold, color: colors.violetDeep, fontSize: 13.5 },
});
