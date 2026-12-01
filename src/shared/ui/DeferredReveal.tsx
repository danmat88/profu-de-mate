import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { Animated, View, type StyleProp, type ViewStyle } from 'react-native';
import { useReducedMotion } from '../hooks/useReducedMotion';

type Props = {
  /** Mounts children only once true (typically transitionSettled). */
  visible: boolean;
  /** Vertical rise distance in logical px when revealing after settle. */
  distance?: number;
  /** Optional vertical flex gap to mirror the parent stack seamlessly. */
  gap?: number;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
};

function DeferredRevealStage({
  distance,
  gap,
  style,
  children,
}: {
  distance: number;
  gap?: number;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const shiftY = useRef(new Animated.Value(distance)).current;
  const scale = useRef(new Animated.Value(0.988)).current;

  useLayoutEffect(() => {
    const anim = Animated.parallel([
      Animated.spring(shiftY, {
        toValue: 0,
        stiffness: 460,
        damping: 42,
        mass: 1,
        overshootClamping: true,
        restDisplacementThreshold: 0.4,
        restSpeedThreshold: 6,
        useNativeDriver: true,
      }),
      Animated.spring(scale, {
        toValue: 1,
        stiffness: 460,
        damping: 42,
        mass: 1,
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
  }, [scale, shiftY]);

  return (
    <Animated.View
      collapsable={false}
      style={[
        gap !== undefined ? { gap } : undefined,
        style,
        {
          transform: [
            { translateY: shiftY },
            { scale },
          ],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}

/**
 * Mount-deferred below-the-fold container powered by pure GPU transforms
 * (translateY + subtle scale, opacity locked at 1 so Android Fabric never
 * allocates tall offscreen alpha textures). Keeps Frame 0 lightweight during
 * stack transitions and glides newly revealed sections smoothly into rest.
 */
export function DeferredReveal({
  visible,
  distance = 14,
  gap,
  style,
  children,
}: Props) {
  const reducedMotion = useReducedMotion();
  const wasInitiallyVisible = useRef(visible).current;

  if (!visible) return null;
  if (reducedMotion || wasInitiallyVisible) {
    return style || gap !== undefined
      ? <View style={[gap !== undefined ? { gap } : undefined, style]}>{children}</View>
      : <>{children}</>;
  }
  return (
    <DeferredRevealStage distance={distance} gap={gap} style={style}>
      {children}
    </DeferredRevealStage>
  );
}
