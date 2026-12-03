import { LinearGradient } from 'expo-linear-gradient';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Modal, Pressable, StyleSheet, View } from 'react-native';
import { useReducedMotion } from '../hooks/useReducedMotion';
import * as Haptics from '../services/haptics';
import { colors, fonts, radii, typography } from '../theme';
import { CachedInsetRelief, CachedOutsetShadow, CachedSurface, LIQUID_SHADOWS } from './CachedRelief';
import { Mascot } from './Mascot';
import { PlayfulLoader } from './PlayfulLoader';
import { SpotlightAura } from './SpotlightAura';
import { Text } from './Typography';

export const AI_OVERLAY_CANCEL_REVEAL_MS = 12_000;

type Props = {
  visible: boolean;
  eyebrow?: string;
  title: string;
  /** Cycling reassuring status messages while the AI request is in flight. */
  stages?: readonly string[];
  subtitle?: string;
  /**
   * Optional escape-hatch callback revealed strictly after `cancelRevealDelayMs`
   * so brief normal generations remain locked against accidental taps/Back while
   * slow networks never trap the user.
   */
  onCancel?: () => void;
  cancelRevealDelayMs?: number;
  cancelLabel?: string;
  cancelHint?: string;
};

const DEFAULT_STAGES: readonly string[] = [
  'Profu’ AI pregătește conținutul tău...',
  'Verificăm pașii matematici și formulele...',
  'Aproape gata — nu închide ecranul...',
];

/**
 * Full-screen native Modal shield that completely locks all touches, gestures,
 * and Android hardware Back while an AI request is actively running, preventing
 * duplicate calls, accidental exits, or state drift. When `onCancel` is provided,
 * an explicit recovery button appears gently after `cancelRevealDelayMs`.
 */
export const AiBlockingOverlay = memo(function AiBlockingOverlay({
  visible,
  eyebrow = 'PROFU’ AI LUCREAZĂ',
  title,
  stages = DEFAULT_STAGES,
  subtitle = 'Așteaptă câteva secunde — te ducem direct la rezultat.',
  onCancel,
  cancelRevealDelayMs = AI_OVERLAY_CANCEL_REVEAL_MS,
  cancelLabel = 'Anulează și revino',
  cancelHint = 'Durează mai mult decât de obicei. Dacă serverul a procesat deja cererea, acțiunea AI poate rămâne consumată.',
}: Props) {
  const reducedMotion = useReducedMotion();
  const [stageIndex, setStageIndex] = useState(0);
  const [cancelReady, setCancelReady] = useState(false);
  const [rendered, setRendered] = useState(visible);
  const renderedRef = useRef(visible);
  const modalShownRef = useRef(false);
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const progress = useRef(new Animated.Value(visible && reducedMotion ? 1 : 0)).current;
  const activeAnim = useRef<Animated.CompositeAnimation | null>(null);
  const openStartedRef = useRef(false);
  const openFrameRef = useRef<number | null>(null);
  const openFallbackRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeFallbackRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearMotionTimers = useCallback(() => {
    if (openFrameRef.current !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(openFrameRef.current);
      openFrameRef.current = null;
    }
    if (openFallbackRef.current) {
      clearTimeout(openFallbackRef.current);
      openFallbackRef.current = null;
    }
    if (closeFallbackRef.current) {
      clearTimeout(closeFallbackRef.current);
      closeFallbackRef.current = null;
    }
  }, []);

  const launchOpenSpring = useCallback(() => {
    if (openStartedRef.current || !visibleRef.current) return;
    openStartedRef.current = true;
    clearMotionTimers();
    if (reducedMotion) {
      progress.setValue(1);
      return;
    }
    const startNow = () => {
      if (!visibleRef.current) return;
      activeAnim.current?.stop();
      const anim = Animated.spring(progress, {
        toValue: 1,
        stiffness: 680,
        damping: 48,
        mass: 0.9,
        overshootClamping: true,
        restDisplacementThreshold: 0.002,
        restSpeedThreshold: 0.02,
        useNativeDriver: true,
      });
      activeAnim.current = anim;
      anim.start();
    };
    if (typeof requestAnimationFrame === 'function') {
      openFrameRef.current = requestAnimationFrame(() => {
        openFrameRef.current = null;
        startNow();
      });
    } else {
      startNow();
    }
  }, [clearMotionTimers, progress, reducedMotion]);

  const handleModalShow = useCallback(() => {
    modalShownRef.current = true;
    launchOpenSpring();
  }, [launchOpenSpring]);

  useEffect(() => () => {
    clearMotionTimers();
    activeAnim.current?.stop();
    progress.stopAnimation();
  }, [clearMotionTimers, progress]);

  useEffect(() => {
    clearMotionTimers();
    activeAnim.current?.stop();
    activeAnim.current = null;

    if (visible) {
      openStartedRef.current = false;
      if (!renderedRef.current) {
        renderedRef.current = true;
        setRendered(true);
      }
      if (reducedMotion) {
        progress.setValue(1);
        openStartedRef.current = true;
        return undefined;
      }
      if (modalShownRef.current) {
        launchOpenSpring();
        return undefined;
      }
      progress.setValue(0);
      openFallbackRef.current = setTimeout(() => {
        openFallbackRef.current = null;
        modalShownRef.current = true;
        launchOpenSpring();
      }, 180);
      return undefined;
    }

    openStartedRef.current = false;
    if (!renderedRef.current) return undefined;

    if (reducedMotion) {
      progress.setValue(0);
      modalShownRef.current = false;
      renderedRef.current = false;
      setRendered(false);
      return undefined;
    }

    let finishedOnce = false;
    const finishClose = () => {
      if (finishedOnce) return;
      finishedOnce = true;
      clearMotionTimers();
      modalShownRef.current = false;
      renderedRef.current = false;
      setRendered(false);
    };

    const anim = Animated.spring(progress, {
      toValue: 0,
      stiffness: 820,
      damping: 54,
      mass: 0.85,
      overshootClamping: true,
      restDisplacementThreshold: 0.006,
      restSpeedThreshold: 0.04,
      useNativeDriver: true,
    });
    activeAnim.current = anim;
    anim.start(({ finished }) => {
      if (finished) finishClose();
    });
    closeFallbackRef.current = setTimeout(finishClose, 250);
    return undefined;
  }, [clearMotionTimers, launchOpenSpring, progress, reducedMotion, visible]);

  useEffect(() => {
    if (!visible) {
      setStageIndex(0);
      return undefined;
    }
    if (stages.length <= 1) return undefined;
    const timer = setInterval(() => {
      setStageIndex((prev) => (prev + 1) % stages.length);
    }, 2_600);
    return () => clearInterval(timer);
  }, [stages.length, visible]);

  useEffect(() => {
    if (!visible || !onCancel) {
      setCancelReady(false);
      return undefined;
    }
    setCancelReady(false);
    const delay = Math.max(0, Math.floor(cancelRevealDelayMs));
    const timer = setTimeout(() => {
      setCancelReady(true);
    }, delay);
    return () => clearTimeout(timer);
  }, [cancelRevealDelayMs, onCancel, visible]);

  const scrimAnimated = useMemo(() => ({
    opacity: progress.interpolate({
      inputRange: [0, 0.72, 1],
      outputRange: [0, 1, 1],
      extrapolate: 'clamp',
    }),
  }), [progress]);

  const cardAnimated = useMemo(() => ({
    opacity: progress.interpolate({
      inputRange: [0, 0.45, 1],
      outputRange: [0, 1, 1],
      extrapolate: 'clamp',
    }),
    transform: [
      {
        translateY: progress.interpolate({
          inputRange: [0, 1],
          outputRange: [22, 0],
          extrapolate: 'clamp',
        }),
      },
      {
        scale: progress.interpolate({
          inputRange: [0, 1],
          outputRange: [0.91, 1],
          extrapolate: 'clamp',
        }),
      },
    ],
  }), [progress]);

  if (!rendered) return null;

  const activeStage = stages[stageIndex % Math.max(1, stages.length)] ?? subtitle;

  return (
    <Modal
      visible
      transparent
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent
      onShow={handleModalShow}
      onRequestClose={() => {
        if (visible && cancelReady && onCancel) onCancel();
      }}
    >
      <Animated.View
        pointerEvents={visible ? 'auto' : 'none'}
        accessible
        accessibilityViewIsModal
        accessibilityLiveRegion="polite"
        accessibilityLabel={`${title}. ${activeStage}`}
        style={[styles.scrim, scrimAnimated]}
      >
        <Animated.View style={[styles.cardShadow, cardAnimated]}>
          <CachedOutsetShadow
            borderRadius={30}
            shadow={LIQUID_SHADOWS.darkOutset}
            padTop={16}
            padX={22}
            padBottom={28}
          />
          <View style={styles.card}>
            <LinearGradient
              pointerEvents="none"
              colors={['#FFFFFF', '#FDFBFF', '#F4EEFF']}
              start={{ x: 0.5, y: 0 }}
              end={{ x: 0.5, y: 1 }}
              style={StyleSheet.absoluteFill}
            />
            <CachedInsetRelief borderRadius={29} shadow={LIQUID_SHADOWS.cardInset} zIndex={1} />

            <View style={styles.mascotStage}>
              <SpotlightAura size={118} tone="violet" active={!reducedMotion} />
              <Mascot pose="thinking" size={102} active={!reducedMotion} />
            </View>

            <View style={styles.eyebrowPill}>
              <CachedSurface
                borderRadius={radii.pill}
                backgroundColor={colors.violetSoft}
                shadow={LIQUID_SHADOWS.chipSurface}
                padTop={8}
                padX={10}
                padBottom={12}
              />
              <Text style={styles.eyebrowText}>{eyebrow}</Text>
            </View>

            <Text style={styles.title}>{title}</Text>
            <Text style={styles.stageText}>{activeStage}</Text>

            <View style={styles.loaderWrap}>
              <PlayfulLoader compact />
            </View>

            {cancelReady && onCancel ? (
              <View style={styles.cancelWrap}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={cancelLabel}
                  onPress={() => {
                    Haptics.selection();
                    onCancel();
                  }}
                  style={({ pressed }) => [styles.cancelBtn, pressed && styles.pressed]}
                >
                  <CachedSurface
                    borderRadius={radii.pill}
                    backgroundColor="#FFFFFF"
                    shadow={LIQUID_SHADOWS.cardOutsetSoft}
                    borderWidth={1.1}
                    borderColor="#DFD3FA"
                    padTop={6}
                    padX={10}
                    padBottom={14}
                  />
                  <Text style={styles.cancelBtnText}>{cancelLabel}</Text>
                </Pressable>
                <Text style={styles.cancelHint}>{cancelHint}</Text>
              </View>
            ) : (
              <Text style={styles.footerNote}>{subtitle}</Text>
            )}
          </View>
        </Animated.View>
      </Animated.View>
    </Modal>
  );
});

const styles = StyleSheet.create({
  scrim: {
    flex: 1,
    backgroundColor: 'rgba(18, 11, 48, 0.58)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  cardShadow: {
    width: '100%',
    maxWidth: 360,
    position: 'relative',
  },
  card: {
    borderRadius: 30,
    borderWidth: 1.4,
    borderColor: '#FFFFFF',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 22,
    paddingTop: 22,
    paddingBottom: 22,
    alignItems: 'center',
    overflow: 'hidden',
    position: 'relative',
    zIndex: 1,
  },
  mascotStage: {
    width: 126,
    height: 112,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    zIndex: 2,
  },
  eyebrowPill: {
    marginTop: 4,
    paddingHorizontal: 13,
    paddingVertical: 5,
    borderRadius: radii.pill,
    position: 'relative',
    zIndex: 2,
  },
  eyebrowText: {
    ...typography.kicker,
    fontSize: 10,
    color: colors.violetDeep,
    textAlign: 'center',
    zIndex: 2,
  },
  title: {
    marginTop: 10,
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 21,
    lineHeight: 26,
    textAlign: 'center',
    zIndex: 2,
  },
  stageText: {
    marginTop: 6,
    fontFamily: fonts.bodyMedium,
    color: colors.inkSoft,
    fontSize: 13.5,
    lineHeight: 19,
    textAlign: 'center',
    zIndex: 2,
  },
  loaderWrap: {
    marginTop: 14,
    minHeight: 38,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
  footerNote: {
    marginTop: 10,
    fontFamily: fonts.bodyMedium,
    color: colors.inkMuted,
    fontSize: 11.5,
    lineHeight: 16,
    textAlign: 'center',
    zIndex: 2,
  },
  cancelWrap: {
    marginTop: 14,
    width: '100%',
    alignItems: 'center',
    gap: 8,
    zIndex: 2,
  },
  cancelBtn: {
    minHeight: 40,
    paddingHorizontal: 18,
    paddingVertical: 9,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  cancelBtnText: {
    fontFamily: fonts.bodyBold,
    color: colors.violetDeep,
    fontSize: 13,
    lineHeight: 16,
    zIndex: 2,
  },
  cancelHint: {
    fontFamily: fonts.bodyMedium,
    color: colors.inkMuted,
    fontSize: 11,
    lineHeight: 15.5,
    textAlign: 'center',
    paddingHorizontal: 6,
  },
  pressed: { opacity: 0.78 },
});
