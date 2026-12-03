import type {
  StackCardInterpolatedStyle,
  StackCardInterpolationProps,
  StackNavigationOptions,
} from '@react-navigation/stack';
import { Animated, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';

export type StackTransitionSpec = NonNullable<StackNavigationOptions['transitionSpec']>['open'];

/**
 * High-response critically-damped springs (damping ratio ~1.07, zero bounce)
 * calibrated for instant tap-to-motion launch on pixel-scaled stack gesture
 * distance (~320-360ms open, ~300-335ms close with crisp sub-pixel landing).
 */
export const PROFU_SPRING_OPEN: StackTransitionSpec = {
  animation: 'spring',
  config: {
    stiffness: 840,
    damping: 58,
    mass: 0.88,
    overshootClamping: true,
    restDisplacementThreshold: 1,
    restSpeedThreshold: 18,
  },
};

export const PROFU_SPRING_CLOSE: StackTransitionSpec = {
  animation: 'spring',
  config: {
    stiffness: 960,
    damping: 62,
    mass: 0.85,
    overshootClamping: true,
    restDisplacementThreshold: 1,
    restSpeedThreshold: 20,
  },
};

const { multiply } = Animated;

/**
 * Pure-GPU horizontal card transition with 24% background parallax and a warm
 * Royal-Indigo depth veil. Keeps foreground opacity unset so Android Fabric
 * never allocates a full-screen offscreen alpha texture on Frame 0.
 */
export function profuHorizontalInterpolator({
  current,
  next,
  inverted,
  layouts: { screen },
}: StackCardInterpolationProps): StackCardInterpolatedStyle {
  const translateFocused = multiply(
    current.progress.interpolate({
      inputRange: [0, 1],
      outputRange: [screen.width, 0],
      extrapolate: 'clamp',
    }),
    inverted,
  );

  const translateUnfocused = next
    ? multiply(
      next.progress.interpolate({
        inputRange: [0, 1],
        outputRange: [0, -screen.width * 0.24],
        extrapolate: 'clamp',
      }),
      inverted,
    )
    : 0;

  const overlayOpacity = current.progress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 0.18],
    extrapolate: 'clamp',
  });

  return {
    cardStyle: {
      transform: [
        { translateX: translateFocused },
        { translateX: translateUnfocused },
      ],
    },
    overlayStyle: {
      opacity: overlayOpacity,
    },
  };
}

/**
 * Pure-GPU vertical sheet transition for full-screen modal tools (Paywall,
 * Capture, MathInput). Slides cleanly full-bleed from below without unrounded
 * edge scaling while the background screen drifts gently back behind a
 * Royal-Indigo depth veil.
 */
export function profuVerticalInterpolator({
  current,
  next,
  inverted,
  layouts: { screen },
}: StackCardInterpolationProps): StackCardInterpolatedStyle {
  const translateFocused = multiply(
    current.progress.interpolate({
      inputRange: [0, 1],
      outputRange: [screen.height, 0],
      extrapolate: 'clamp',
    }),
    inverted,
  );

  const translateUnfocused = next
    ? next.progress.interpolate({
      inputRange: [0, 1],
      outputRange: [0, -14],
      extrapolate: 'clamp',
    })
    : 0;

  const overlayOpacity = current.progress.interpolate({
    inputRange: [0, 0.85, 1],
    outputRange: [0, 0.34, 0.34],
    extrapolate: 'clamp',
  });

  return {
    cardStyle: {
      transform: [
        { translateY: translateFocused },
        { translateY: translateUnfocused },
      ],
    },
    overlayStyle: {
      opacity: overlayOpacity,
    },
  };
}

/**
 * Royal-Indigo tinted depth veil shared across horizontal and vertical stack
 * transitions (strictly pointerEvents="none" so touches are never intercepted).
 */
export function renderProfuCardOverlay({
  style,
}: {
  style?: Animated.WithAnimatedValue<StyleProp<ViewStyle>>;
}) {
  if (!style) return null;
  return <Animated.View pointerEvents="none" style={[styles.royalOverlay, style]} />;
}

const styles = StyleSheet.create({
  royalOverlay: {
    flex: 1,
    backgroundColor: '#140A38',
  },
});
