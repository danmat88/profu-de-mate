import { useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import { Animated, type StyleProp, type ViewStyle } from 'react-native';

type Props = {
  /** Position in the visible card list (items beyond maxAnimatedIndex skip animation). */
  index: number;
  /** Incrementing token triggered whenever the user switches a tab or filter. */
  generation: number;
  /** Directional glide: 1 = from right, -1 = from left, 0 = vertical lift only. */
  direction: -1 | 0 | 1;
  /** Keep false while a screen transition is still running to avoid double motion. */
  motionActive?: boolean;
  reducedMotion: boolean;
  /** Maximum card index to cascade (default 4, keeping offscreen items free). */
  maxAnimatedIndex?: number;
  /** Per-card wave stagger in ms (default 36ms). */
  staggerMs?: number;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
};

/**
 * Shared zero-remount directional card cascade matching the beloved
 * `Lecții -> Toate / Rezolvate / Verificate` tab motion.
 *
 * Animates ONLY pure GPU transforms (translateX, translateY, scale) with
 * opacity locked at 1 so Android Fabric never drops badge text or allocates
 * offscreen alpha layers, and child cards never destroy/rebake CachedRelief
 * GPU textures on tab switch.
 */
export function StaggerCardSlot({
  index,
  generation,
  direction,
  motionActive = true,
  reducedMotion,
  maxAnimatedIndex = 4,
  staggerMs = 36,
  style,
  children,
}: Props) {
  const animateOnMount = generation > 0 && motionActive && !reducedMotion && index < maxAnimatedIndex;
  const progress = useRef(new Animated.Value(animateOnMount ? 0 : 1)).current;
  const lastGeneration = useRef(animateOnMount ? -1 : generation);

  useLayoutEffect(() => {
    if (!motionActive) {
      progress.stopAnimation();
      progress.setValue(1);
      lastGeneration.current = generation;
      return undefined;
    }
    if (generation === 0 || reducedMotion || index >= maxAnimatedIndex || lastGeneration.current === generation) {
      lastGeneration.current = generation;
      progress.setValue(1);
      return undefined;
    }
    lastGeneration.current = generation;
    progress.stopAnimation();
    progress.setValue(0);
    const delay = index * staggerMs;
    const anim = Animated.sequence([
      ...(delay > 0 ? [Animated.delay(delay)] : []),
      Animated.spring(progress, {
        toValue: 1,
        tension: 270,
        friction: 23,
        useNativeDriver: true,
      }),
    ]);
    anim.start();
    return () => {
      anim.stop();
    };
  }, [generation, index, maxAnimatedIndex, motionActive, progress, reducedMotion, staggerMs]);

  const slotStyle = useMemo(
    () => ({
      transform: [
        {
          translateX: progress.interpolate({
            inputRange: [0, 1],
            outputRange: [direction * 26, 0],
          }),
        },
        {
          translateY: progress.interpolate({
            inputRange: [0, 1],
            outputRange: [8, 0],
          }),
        },
        {
          scale: progress.interpolate({
            inputRange: [0, 1],
            outputRange: [0.968, 1],
          }),
        },
      ],
    }),
    [direction, progress],
  );

  if (reducedMotion || index >= maxAnimatedIndex) {
    return style ? <Animated.View style={style}>{children}</Animated.View> : <>{children}</>;
  }

  return (
    <Animated.View
      collapsable={false}
      style={[style, slotStyle]}
    >
      {children}
    </Animated.View>
  );
}
