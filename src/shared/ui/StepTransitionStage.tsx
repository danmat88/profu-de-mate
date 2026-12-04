import { useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import { Animated, type StyleProp, type ViewStyle } from 'react-native';
import { useReducedMotion } from '../hooks/useReducedMotion';

type Props = {
  /** Slide direction for the newly mounted step (`1` = forward from right, `-1` = back from left). */
  direction?: -1 | 0 | 1;
  /** Set false on initial screen paint so Frame 0 appears instantly with zero motion. */
  animate?: boolean;
  /** Optional token that re-runs a calm vertical settle without remounting (e.g. question retry). */
  settleKey?: string | number;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
};

/**
 * Atomic GPU-transform stage wrapper for step-by-step screens (Tests, Exam
 * Simulations, Formula Sheets, Exam Guides).
 *
 * Always pair with a unique `key={stepId}`: React unmounts the outgoing step
 * and mounts the incoming step in one atomic Fabric commit, so the previous
 * step can never flash, dim, or animate as if it were the next step. Animates
 * strictly pure GPU transforms (never `opacity: 0`) to prevent Android Fabric
 * offscreen-alpha text culling.
 */
export function StepTransitionStage({
  direction = 0,
  animate = false,
  settleKey,
  style,
  children,
}: Props) {
  const reducedMotion = useReducedMotion();
  const shouldSlide = animate && !reducedMotion && direction !== 0;
  const shouldSettle = animate && !reducedMotion && direction === 0;
  const shiftX = useRef(new Animated.Value(shouldSlide ? direction * 26 : 0)).current;
  const shiftY = useRef(new Animated.Value(shouldSettle ? 12 : 0)).current;
  const scale = useRef(new Animated.Value(shouldSlide ? 0.988 : shouldSettle ? 0.982 : 1)).current;
  const lastSettleKeyRef = useRef(settleKey);

  useLayoutEffect(() => {
    const settleRetriggered = settleKey !== undefined && lastSettleKeyRef.current !== settleKey;
    lastSettleKeyRef.current = settleKey;

    if (!shouldSlide && !shouldSettle && !settleRetriggered) {
      shiftX.setValue(0);
      shiftY.setValue(0);
      scale.setValue(1);
      return undefined;
    }
    if (reducedMotion) {
      shiftX.setValue(0);
      shiftY.setValue(0);
      scale.setValue(1);
      return undefined;
    }

    if (settleRetriggered && !shouldSlide) {
      shiftX.setValue(0);
      shiftY.setValue(12);
      scale.setValue(0.982);
    }

    const springConfig = {
      toValue: 0,
      stiffness: 420,
      damping: 36,
      mass: 0.92,
      overshootClamping: true,
      restDisplacementThreshold: 0.4,
      restSpeedThreshold: 6,
      useNativeDriver: true,
    };
    const anim = Animated.parallel([
      ...(shouldSlide ? [Animated.spring(shiftX, springConfig)] : []),
      ...(shouldSettle || settleRetriggered ? [Animated.spring(shiftY, springConfig)] : []),
      Animated.spring(scale, {
        toValue: 1,
        stiffness: 420,
        damping: 36,
        mass: 0.92,
        overshootClamping: true,
        restDisplacementThreshold: 0.002,
        restSpeedThreshold: 0.02,
        useNativeDriver: true,
      }),
    ]);
    anim.start();
    return () => {
      anim.stop();
    };
  }, [reducedMotion, scale, settleKey, shiftX, shiftY, shouldSettle, shouldSlide]);

  const animatedStyle = useMemo(
    () => ({
      transform: [
        { translateX: shiftX },
        { translateY: shiftY },
        { scale },
      ],
    }),
    [scale, shiftX, shiftY],
  );

  return (
    <Animated.View collapsable={false} style={[style, animatedStyle]}>
      {children}
    </Animated.View>
  );
}
