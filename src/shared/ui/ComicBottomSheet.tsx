import { LinearGradient } from 'expo-linear-gradient';
import type { ReactNode } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Modal,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
  type DimensionValue,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { colors } from '../theme';
import { CachedInsetRelief, LIQUID_SHADOWS } from './CachedRelief';

type Props = {
  visible: boolean;
  /** Whether tapping the scrim or pressing Android back closes the sheet. */
  dismissible?: boolean;
  /** Optional accessibility role for urgent/confirm alert sheets. */
  accessibilityRole?: 'alert';
  /** Surface tone matching the app warm cream canvas or crisp paper cards. */
  tone?: 'canvas' | 'paper';
  onClose: () => void;
  /** Called only after the exit glide has completely finished off-screen. */
  onAfterClose?: () => void;
  /** Optional max height constraint for scrollable sheets. */
  maxHeight?: DimensionValue;
  /** Optional override for the sheet container style. */
  sheetStyle?: StyleProp<ViewStyle>;
  /** Hide the default top drag handle pill when the child provides custom chrome. */
  showHandle?: boolean;
  children: ReactNode;
};

/**
 * Unified bottom sheet modal shared across the entire app (StudyTrack,
 * StreakInfo, Notebook removal, Feedback, Settings confirmations, Lesson
 * roadmap & modals, Exam/Practice sheets).
 *
 * Waits for the Android Modal window onShow + 1 VSync frame before launching
 * a 120fps critically-damped Animated.spring (stiffness: 680, damping: 48)
 * calibrated to the measured height of the sheet.
 */
export function ComicBottomSheet({
  visible,
  dismissible = true,
  accessibilityRole,
  tone = 'canvas',
  onClose,
  onAfterClose,
  maxHeight = '90%',
  sheetStyle,
  showHandle = true,
  children,
}: Props) {
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const [rendered, setRendered] = useState(visible);
  const [measuredHeight, setMeasuredHeight] = useState(0);
  const renderedRef = useRef(visible);
  const modalShownRef = useRef(false);
  const progress = useRef(new Animated.Value(visible && reducedMotion ? 1 : 0)).current;
  const activeAnim = useRef<Animated.CompositeAnimation | null>(null);
  const openStartedRef = useRef(false);
  const openFrameRef = useRef<number | null>(null);
  const openFallbackRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeFallbackRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const afterCloseRef = useRef(onAfterClose);
  afterCloseRef.current = onAfterClose;

  const clearTimers = useCallback(() => {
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
    clearTimers();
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
  }, [clearTimers, progress, reducedMotion]);

  const handleModalShow = useCallback(() => {
    modalShownRef.current = true;
    launchOpenSpring();
  }, [launchOpenSpring]);

  useEffect(() => () => {
    clearTimers();
    activeAnim.current?.stop();
    progress.stopAnimation();
  }, [clearTimers, progress]);

  // Track mounted/shown state via refs rather than effect deps so mounting
  // the Modal via setRendered(true) never re-runs this effect and cancels
  // the opening spring.
  useEffect(() => {
    clearTimers();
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
        // Re-opened while the Modal window is still live (mid-close): spring
        // seamlessly from the current position without jumping back to 0.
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
      afterCloseRef.current?.();
      return undefined;
    }

    let finishedOnce = false;
    const finishClose = () => {
      if (finishedOnce) return;
      finishedOnce = true;
      clearTimers();
      modalShownRef.current = false;
      renderedRef.current = false;
      setRendered(false);
      afterCloseRef.current?.();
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
    closeFallbackRef.current = setTimeout(finishClose, 260);
    return undefined;
  }, [clearTimers, launchOpenSpring, progress, reducedMotion, visible]);

  const { height: windowHeight } = useWindowDimensions();
  const maxTravel = Math.max(460, Math.round(windowHeight * 0.92));
  const sheetOffscreenY = measuredHeight > 0
    ? Math.min(Math.max(measuredHeight + 36, 260), maxTravel)
    : Math.max(420, Math.round(windowHeight * 0.68));

  const handleSheetLayout = useCallback((event: LayoutChangeEvent) => {
    const nextHeight = Math.round(event.nativeEvent.layout.height);
    if (nextHeight > 0) {
      setMeasuredHeight((current) => (Math.abs(current - nextHeight) > 8 ? nextHeight : current));
    }
  }, []);

  const scrimAnimated = useMemo(() => ({
    opacity: progress.interpolate({
      inputRange: [0, 0.72, 1],
      outputRange: [0, 1, 1],
      extrapolate: 'clamp',
    }),
  }), [progress]);

  const sheetAnimated = useMemo(() => ({
    transform: [
      {
        translateY: progress.interpolate({
          inputRange: [0, 1],
          outputRange: [sheetOffscreenY, 0],
          extrapolate: 'clamp',
        }),
      },
      {
        scale: progress.interpolate({
          inputRange: [0, 1],
          outputRange: [0.975, 1],
          extrapolate: 'clamp',
        }),
      },
    ],
  }), [progress, sheetOffscreenY]);

  if (!rendered) return null;

  return (
    <Modal
      visible
      transparent
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent
      onShow={handleModalShow}
      onRequestClose={() => {
        if (visible && dismissible) onClose();
      }}
    >
      <View pointerEvents={visible ? 'auto' : 'none'} style={styles.root}>
        <Animated.View style={[styles.scrim, scrimAnimated]}>
          <Pressable
            accessible={false}
            disabled={!visible || !dismissible}
            onPress={() => {
              if (visible && dismissible) onClose();
            }}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>

        <Animated.View
          onLayout={handleSheetLayout}
          accessibilityViewIsModal
          accessibilityRole={accessibilityRole}
          style={[
            styles.sheet,
            tone === 'paper' && styles.sheetPaper,
            { maxHeight, paddingBottom: Math.max(insets.bottom, 16) + 8 },
            sheetStyle,
            sheetAnimated,
          ]}
        >
          <LinearGradient
            pointerEvents="none"
            colors={tone === 'paper' ? ['#FFFFFF', '#FAF6FF'] : ['#FFFDF8', '#FFF7E8']}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
          <CachedInsetRelief borderRadius={32} bottomFlat shadow={LIQUID_SHADOWS.sheetInset} zIndex={0} />
          {showHandle ? <View pointerEvents="none" style={styles.handle} /> : null}
          {children}
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  scrim: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(18, 11, 48, 0.54)',
  },
  sheet: {
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
    backgroundColor: colors.canvas,
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    borderTopWidth: 1.4,
    borderLeftWidth: 1.2,
    borderRightWidth: 1.2,
    borderColor: '#FFFFFF',
    paddingHorizontal: 20,
    paddingTop: 12,
    overflow: 'hidden',
    position: 'relative',
  },
  sheetPaper: {
    backgroundColor: '#FFFFFF',
  },
  handle: {
    width: 44,
    height: 5,
    borderRadius: 999,
    backgroundColor: 'rgba(115, 78, 198, 0.28)',
    alignSelf: 'center',
    marginBottom: 14,
    zIndex: 2,
  },
});
