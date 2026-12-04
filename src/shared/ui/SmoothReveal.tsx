import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, View, type StyleProp, type ViewStyle } from 'react-native';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { SILKY_EASE_IN, SILKY_EASE_OUT } from '../motion/nativeMotion';

type SmoothRevealProps = {
  /** Delay before starting the reveal in ms (use for choreographed beats). */
  delay?: number;
  /** Vertical rise distance in logical px. Positive slides up; negative slides down. */
  distance?: number;
  /** Subtle horizontal offset in logical px (optional). */
  shiftX?: number;
  /** Initial scale value before settling to 1. */
  scaleFrom?: number;
  /** Animation duration in ms. */
  duration?: number;
  /** Animate opacity from 0 -> 1. Set false for tall Fabric cards with clipped badges. */
  fade?: boolean;
  /** Set false to render immediately at rest with zero motion. */
  animate?: boolean;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
};

/**
 * Pure-GPU entrance wrapper for newly mounted UI elements (verdict banners,
 * explanations, hints, empty states, action bars, banners). Runs 100% on the
 * native driver with critically-damped timing and respects reduced motion.
 */
export function SmoothReveal({
  delay = 0,
  distance = 12,
  shiftX = 0,
  scaleFrom = 0.978,
  duration = 230,
  fade = true,
  animate = true,
  style,
  children,
}: SmoothRevealProps) {
  const reducedMotion = useReducedMotion();
  const shouldAnimate = animate && !reducedMotion;
  const progress = useRef(new Animated.Value(shouldAnimate ? 0 : 1)).current;

  useLayoutEffect(() => {
    if (!shouldAnimate) {
      progress.setValue(1);
      return undefined;
    }
    progress.setValue(0);
    const anim = Animated.sequence([
      ...(delay > 0 ? [Animated.delay(delay)] : []),
      Animated.timing(progress, {
        toValue: 1,
        duration,
        easing: SILKY_EASE_OUT,
        isInteraction: false,
        useNativeDriver: true,
      }),
    ]);
    anim.start();
    return () => {
      anim.stop();
    };
  }, [delay, duration, progress, shouldAnimate]);

  const animatedStyle = useMemo(
    () => ({
      ...(fade ? { opacity: progress } : null),
      transform: [
        ...(shiftX !== 0
          ? [{
            translateX: progress.interpolate({
              inputRange: [0, 1],
              outputRange: [shiftX, 0],
            }),
          }]
          : []),
        {
          translateY: progress.interpolate({
            inputRange: [0, 1],
            outputRange: [distance, 0],
          }),
        },
        {
          scale: progress.interpolate({
            inputRange: [0, 1],
            outputRange: [scaleFrom, 1],
          }),
        },
      ],
    }),
    [distance, fade, progress, scaleFrom, shiftX],
  );

  if (!shouldAnimate) {
    return style ? <View style={style}>{children}</View> : <>{children}</>;
  }

  return (
    <Animated.View collapsable={false} style={[style, animatedStyle]}>
      {children}
    </Animated.View>
  );
}

type SmoothPresenceProps = {
  /** Controls visibility; exiting content stays mounted briefly to glide out cleanly. */
  visible: boolean;
  /** Vertical slide distance on enter (exits half that distance in reverse). */
  distance?: number;
  scaleFrom?: number;
  enterDuration?: number;
  exitDuration?: number;
  fade?: boolean;
  /** Keep false to avoid animating items that are already visible on Frame 0. */
  animateOnInitialVisible?: boolean;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
};

/**
 * Mount-and-unmount choreography helper so conditional hints, accordions,
 * badges, clear buttons, and banners never pop in or vanish in a single frame.
 */
export function SmoothPresence({
  visible,
  distance = 10,
  scaleFrom = 0.976,
  enterDuration = 220,
  exitDuration = 140,
  fade = true,
  animateOnInitialVisible = false,
  style,
  children,
}: SmoothPresenceProps) {
  const reducedMotion = useReducedMotion();
  const [rendered, setRendered] = useState(visible);
  const renderedRef = useRef(visible);
  const progress = useRef(
    new Animated.Value(visible && (reducedMotion || !animateOnInitialVisible) ? 1 : 0),
  ).current;
  const didInitialMount = useRef(false);
  const activeAnimRef = useRef<Animated.CompositeAnimation | null>(null);
  const frameRef = useRef<number | null>(null);

  useEffect(() => () => {
    if (frameRef.current !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    }
    activeAnimRef.current?.stop();
  }, []);

  useEffect(() => {
    if (frameRef.current !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    }
    activeAnimRef.current?.stop();
    activeAnimRef.current = null;

    if (!didInitialMount.current) {
      didInitialMount.current = true;
      if (!visible) return undefined;
      if (reducedMotion || !animateOnInitialVisible) {
        progress.setValue(1);
        return undefined;
      }
      progress.setValue(0);
      const anim = Animated.timing(progress, {
        toValue: 1,
        duration: enterDuration,
        easing: SILKY_EASE_OUT,
        isInteraction: false,
        useNativeDriver: true,
      });
      activeAnimRef.current = anim;
      anim.start();
      return undefined;
    }

    if (visible) {
      const wasHidden = !renderedRef.current;
      if (wasHidden) {
        renderedRef.current = true;
        setRendered(true);
      }
      if (reducedMotion) {
        progress.setValue(1);
        return undefined;
      }
      progress.stopAnimation();
      if (wasHidden) progress.setValue(0);
      const launchEnter = () => {
        const anim = Animated.timing(progress, {
          toValue: 1,
          duration: enterDuration,
          easing: SILKY_EASE_OUT,
          isInteraction: false,
          useNativeDriver: true,
        });
        activeAnimRef.current = anim;
        anim.start();
      };
      if (wasHidden && typeof requestAnimationFrame === 'function') {
        frameRef.current = requestAnimationFrame(() => {
          frameRef.current = null;
          launchEnter();
        });
      } else {
        launchEnter();
      }
      return undefined;
    }

    if (!renderedRef.current) return undefined;
    if (reducedMotion) {
      progress.setValue(0);
      renderedRef.current = false;
      setRendered(false);
      return undefined;
    }
    progress.stopAnimation();
    const anim = Animated.timing(progress, {
      toValue: 0,
      duration: exitDuration,
      easing: SILKY_EASE_IN,
      isInteraction: false,
      useNativeDriver: true,
    });
    activeAnimRef.current = anim;
    anim.start(({ finished }) => {
      if (finished) {
        renderedRef.current = false;
        setRendered(false);
      }
    });
    return undefined;
  }, [animateOnInitialVisible, enterDuration, exitDuration, progress, reducedMotion, visible]);

  const animatedStyle = useMemo(
    () => ({
      ...(fade ? { opacity: progress } : null),
      transform: [
        {
          translateY: progress.interpolate({
            inputRange: [0, 1],
            outputRange: [distance, 0],
          }),
        },
        {
          scale: progress.interpolate({
            inputRange: [0, 1],
            outputRange: [scaleFrom, 1],
          }),
        },
      ],
    }),
    [distance, fade, progress, scaleFrom],
  );

  if (!rendered) return null;
  if (reducedMotion) {
    return style ? <View style={style}>{children}</View> : <>{children}</>;
  }

  return (
    <Animated.View
      collapsable={false}
      pointerEvents={visible ? 'auto' : 'none'}
      style={[style, animatedStyle]}
    >
      {children}
    </Animated.View>
  );
}

type SmoothPopProps = {
  /** Re-runs a crisp micro-spring whenever this key changes. */
  trigger?: string | number | boolean;
  animateOnMount?: boolean;
  fromScale?: number;
  fadeOnMount?: boolean;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
};

/**
 * Tactile spring pop for compact indicators: score pills, verdict checkmarks,
 * favorite stars, rubric ticks, and selection badges.
 */
export function SmoothPop({
  trigger,
  animateOnMount = true,
  fromScale = 0.78,
  fadeOnMount = true,
  style,
  children,
}: SmoothPopProps) {
  const reducedMotion = useReducedMotion();
  const scale = useRef(new Animated.Value(animateOnMount && !reducedMotion ? fromScale : 1)).current;
  const opacity = useRef(new Animated.Value(animateOnMount && fadeOnMount && !reducedMotion ? 0 : 1)).current;
  const prevTrigger = useRef(trigger);
  const mountedRef = useRef(false);

  useLayoutEffect(() => {
    if (reducedMotion) {
      scale.setValue(1);
      opacity.setValue(1);
      prevTrigger.current = trigger;
      mountedRef.current = true;
      return undefined;
    }

    const isFirst = !mountedRef.current;
    mountedRef.current = true;
    const triggerChanged = !isFirst && prevTrigger.current !== trigger;
    prevTrigger.current = trigger;

    if ((isFirst && !animateOnMount) || (!isFirst && !triggerChanged)) {
      return undefined;
    }

    scale.stopAnimation();
    opacity.stopAnimation();
    scale.setValue(isFirst ? fromScale : Math.max(fromScale, 0.86));
    if (isFirst && fadeOnMount) {
      opacity.setValue(0);
    } else {
      opacity.setValue(1);
    }

    const anim = Animated.parallel([
      Animated.spring(scale, {
        toValue: 1,
        stiffness: 520,
        damping: 26,
        mass: 0.78,
        useNativeDriver: true,
      }),
      ...(isFirst && fadeOnMount
        ? [
          Animated.timing(opacity, {
            toValue: 1,
            duration: 160,
            easing: SILKY_EASE_OUT,
            isInteraction: false,
            useNativeDriver: true,
          }),
        ]
        : []),
    ]);
    anim.start();
    return () => anim.stop();
  }, [animateOnMount, fadeOnMount, fromScale, opacity, reducedMotion, scale, trigger]);

  const animatedStyle = useMemo(
    () => ({
      opacity,
      transform: [{ scale }],
    }),
    [opacity, scale],
  );

  if (reducedMotion) {
    return style ? <View style={style}>{children}</View> : <>{children}</>;
  }

  return (
    <Animated.View collapsable={false} style={[style, animatedStyle]}>
      {children}
    </Animated.View>
  );
}

type SmoothSwapStageProps<T extends string | number> = {
  /** Active phase identifier. Changing this triggers a 2-beat out-then-in swap. */
  phase: T;
  /** Renders the currently displayed phase (kept stable while exiting). */
  renderPhase: (renderedPhase: T) => ReactNode;
  /** Vertical travel distance in logical px. */
  distance?: number;
  exitDuration?: number;
  enterDuration?: number;
  style?: StyleProp<ViewStyle>;
};

/**
 * Choreographed two-beat swap for state transitions inside sheets, heroes,
 * and cards (e.g. Delete confirm -> Delete complete, Form -> Busy, Paused -> Active).
 * Smoothly exits the outgoing view before committing and revealing the incoming one.
 */
export function SmoothSwapStage<T extends string | number>({
  phase,
  renderPhase,
  distance = 14,
  exitDuration = 145,
  enterDuration = 260,
  style,
}: SmoothSwapStageProps<T>) {
  const reducedMotion = useReducedMotion();
  const [renderedPhase, setRenderedPhase] = useState<T>(phase);
  const renderedPhaseRef = useRef<T>(phase);
  const opacity = useRef(new Animated.Value(1)).current;
  const translateY = useRef(new Animated.Value(0)).current;
  const scale = useRef(new Animated.Value(1)).current;
  const activeAnim = useRef<Animated.CompositeAnimation | null>(null);
  const enterFrameRef = useRef<number | null>(null);
  const latestPhaseRef = useRef<T>(phase);
  latestPhaseRef.current = phase;

  useEffect(() => () => {
    if (enterFrameRef.current !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(enterFrameRef.current);
      enterFrameRef.current = null;
    }
    activeAnim.current?.stop();
  }, []);

  useEffect(() => {
    if (phase === renderedPhaseRef.current) return undefined;
    if (enterFrameRef.current !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(enterFrameRef.current);
      enterFrameRef.current = null;
    }
    activeAnim.current?.stop();
    activeAnim.current = null;

    if (reducedMotion) {
      renderedPhaseRef.current = phase;
      setRenderedPhase(phase);
      opacity.setValue(1);
      translateY.setValue(0);
      scale.setValue(1);
      return undefined;
    }

    const exitAnim = Animated.parallel([
      Animated.timing(opacity, {
        toValue: 0,
        duration: exitDuration,
        easing: SILKY_EASE_IN,
        isInteraction: false,
        useNativeDriver: true,
      }),
      Animated.timing(translateY, {
        toValue: -Math.round(distance * 0.6),
        duration: exitDuration,
        easing: SILKY_EASE_IN,
        isInteraction: false,
        useNativeDriver: true,
      }),
      Animated.timing(scale, {
        toValue: 0.975,
        duration: exitDuration,
        easing: SILKY_EASE_IN,
        isInteraction: false,
        useNativeDriver: true,
      }),
    ]);

    activeAnim.current = exitAnim;
    exitAnim.start(({ finished }) => {
      if (!finished) return;
      const nextPhase = latestPhaseRef.current;
      renderedPhaseRef.current = nextPhase;
      translateY.setValue(distance);
      scale.setValue(0.968);
      opacity.setValue(0);
      setRenderedPhase(nextPhase);

      const launchEnter = () => {
        const enterAnim = Animated.parallel([
          Animated.timing(opacity, {
            toValue: 1,
            duration: enterDuration,
            easing: SILKY_EASE_OUT,
            isInteraction: false,
            useNativeDriver: true,
          }),
          Animated.spring(translateY, {
            toValue: 0,
            stiffness: 420,
            damping: 34,
            mass: 0.9,
            overshootClamping: true,
            useNativeDriver: true,
          }),
          Animated.spring(scale, {
            toValue: 1,
            stiffness: 420,
            damping: 34,
            mass: 0.9,
            overshootClamping: true,
            useNativeDriver: true,
          }),
        ]);
        activeAnim.current = enterAnim;
        enterAnim.start();
      };

      if (typeof requestAnimationFrame === 'function') {
        enterFrameRef.current = requestAnimationFrame(() => {
          enterFrameRef.current = null;
          launchEnter();
        });
      } else {
        launchEnter();
      }
    });

    return undefined;
  }, [distance, enterDuration, exitDuration, opacity, phase, reducedMotion, scale, translateY]);

  const animatedStyle = useMemo(
    () => ({
      opacity,
      transform: [{ translateY }, { scale }],
    }),
    [opacity, scale, translateY],
  );

  if (reducedMotion) {
    return <View style={style}>{renderPhase(phase)}</View>;
  }

  return (
    <Animated.View collapsable={false} style={[style, animatedStyle]}>
      {renderPhase(renderedPhase)}
    </Animated.View>
  );
}

type SmoothSettleProps = {
  /** Triggers a calm GPU settle whenever this token changes after mount. */
  changeKey: string | number;
  distance?: number;
  scaleFrom?: number;
  fade?: boolean;
  duration?: number;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
};

/**
 * Calm in-place settle animation for headers, track labels, and summaries
 * whose copy updates after a user selection (never flashes on initial mount).
 */
export function SmoothSettle({
  changeKey,
  distance = 6,
  scaleFrom = 0.986,
  fade = true,
  duration = 220,
  style,
  children,
}: SmoothSettleProps) {
  const reducedMotion = useReducedMotion();
  const progress = useRef(new Animated.Value(1)).current;
  const lastKeyRef = useRef(changeKey);

  useLayoutEffect(() => {
    if (lastKeyRef.current === changeKey) return undefined;
    lastKeyRef.current = changeKey;
    if (reducedMotion) {
      progress.setValue(1);
      return undefined;
    }
    progress.stopAnimation();
    progress.setValue(0);
    const anim = Animated.timing(progress, {
      toValue: 1,
      duration,
      easing: SILKY_EASE_OUT,
      isInteraction: false,
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [changeKey, duration, progress, reducedMotion]);

  const animatedStyle = useMemo(
    () => ({
      ...(fade
        ? {
          opacity: progress.interpolate({
            inputRange: [0, 1],
            outputRange: [0.35, 1],
          }),
        }
        : null),
      transform: [
        {
          translateY: progress.interpolate({
            inputRange: [0, 1],
            outputRange: [distance, 0],
          }),
        },
        {
          scale: progress.interpolate({
            inputRange: [0, 1],
            outputRange: [scaleFrom, 1],
          }),
        },
      ],
    }),
    [distance, fade, progress, scaleFrom],
  );

  if (reducedMotion) {
    return style ? <View style={style}>{children}</View> : <>{children}</>;
  }

  return (
    <Animated.View collapsable={false} style={[style, animatedStyle]}>
      {children}
    </Animated.View>
  );
}
