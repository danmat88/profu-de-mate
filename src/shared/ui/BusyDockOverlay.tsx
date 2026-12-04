import { LinearGradient } from 'expo-linear-gradient';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { SILKY_EASE_IN } from '../motion/nativeMotion';
import { colors, fonts } from '../theme';
import { CachedInsetRelief, CachedOutsetShadow, LIQUID_SHADOWS } from './CachedRelief';
import { PlayfulLoader } from './PlayfulLoader';
import { Text } from './Typography';

type Props = {
  visible: boolean;
  label: string;
  bottomOffset: number;
};

/**
 * Full-screen touch-blocking overlay with a flagship dark royal-violet glass
 * busy pill matching ActionToast. Used during sensitive account/billing flows
 * (Google connect/disconnect, subscription purchase/restore, account deletion).
 */
export const BusyDockOverlay = memo(function BusyDockOverlay({ visible, label, bottomOffset }: Props) {
  const reducedMotion = useReducedMotion();
  const [rendered, setRendered] = useState(visible);
  const renderedRef = useRef(visible);
  const [displayLabel, setDisplayLabel] = useState(label);
  const enter = useRef(new Animated.Value(visible && reducedMotion ? 1 : 0)).current;
  const activeAnimRef = useRef<Animated.CompositeAnimation | null>(null);

  useEffect(() => {
    if (visible && label) setDisplayLabel(label);
  }, [label, visible]);

  useEffect(() => () => {
    activeAnimRef.current?.stop();
  }, []);

  useEffect(() => {
    activeAnimRef.current?.stop();
    activeAnimRef.current = null;

    if (visible) {
      const wasHidden = !renderedRef.current;
      if (wasHidden) {
        renderedRef.current = true;
        setRendered(true);
      }
      if (reducedMotion) {
        enter.setValue(1);
        return undefined;
      }
      enter.stopAnimation();
      if (wasHidden) enter.setValue(0);
      const anim = Animated.spring(enter, {
        toValue: 1,
        stiffness: 620,
        damping: 42,
        mass: 0.85,
        overshootClamping: true,
        useNativeDriver: true,
      });
      activeAnimRef.current = anim;
      anim.start();
      return undefined;
    }

    if (!renderedRef.current) return undefined;
    if (reducedMotion) {
      enter.setValue(0);
      renderedRef.current = false;
      setRendered(false);
      return undefined;
    }
    enter.stopAnimation();
    const anim = Animated.timing(enter, {
      toValue: 0,
      duration: 150,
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
  }, [enter, reducedMotion, visible]);

  const backdropStyle = useMemo(
    () => ({
      opacity: enter,
    }),
    [enter],
  );

  const pillAnimStyle = useMemo(
    () => ({
      opacity: enter.interpolate({
        inputRange: [0, 0.5, 1],
        outputRange: [0, 1, 1],
        extrapolate: 'clamp',
      }),
      transform: [
        {
          translateY: enter.interpolate({
            inputRange: [0, 1],
            outputRange: [18, 0],
            extrapolate: 'clamp',
          }),
        },
        {
          scale: enter.interpolate({
            inputRange: [0, 1],
            outputRange: [0.94, 1],
            extrapolate: 'clamp',
          }),
        },
      ],
    }),
    [enter],
  );

  if (!rendered) return null;

  // Lift above Android's 48dp 3-button system navigation bar when Credential
  // Manager or Play Billing temporarily reveals system chrome over edge-to-edge screens.
  const safeBottom = Math.max(bottomOffset, 68);

  return (
    <Animated.View
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      pointerEvents={visible ? 'auto' : 'none'}
      style={[styles.lockOverlay, backdropStyle]}
    >
      <Animated.View style={[styles.pillAnchor, { bottom: safeBottom }, pillAnimStyle]}>
        <View style={styles.pillWrap}>
          <CachedOutsetShadow
            borderRadius={24}
            shadow={LIQUID_SHADOWS.darkOutset}
            padTop={10}
            padX={16}
            padBottom={20}
          />
          <View style={styles.busyPill}>
            <LinearGradient
              pointerEvents="none"
              colors={['#3A1D7A', '#241152', '#170B38']}
              start={{ x: 0.08, y: 0 }}
              end={{ x: 0.92, y: 1 }}
              style={StyleSheet.absoluteFill}
            />
            <CachedInsetRelief borderRadius={24} shadow={LIQUID_SHADOWS.darkInset} zIndex={1} />
            <PlayfulLoader micro inverse style={styles.loader} />
            <Text style={styles.busyText}>{displayLabel}</Text>
          </View>
        </View>
      </Animated.View>
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  lockOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(23, 19, 55, 0.14)',
    zIndex: 55,
  },
  pillAnchor: {
    position: 'absolute',
    left: 20,
    right: 20,
    alignItems: 'center',
  },
  pillWrap: {
    maxWidth: 400,
    position: 'relative',
  },
  busyPill: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: 24,
    backgroundColor: '#231347',
    borderWidth: 1.25,
    borderColor: 'rgba(255, 196, 46, 0.44)',
    overflow: 'hidden',
    position: 'relative',
    zIndex: 1,
  },
  loader: {
    zIndex: 2,
  },
  busyText: {
    fontFamily: fonts.display,
    fontSize: 13.5,
    lineHeight: 17,
    color: colors.paper,
    zIndex: 2,
    includeFontPadding: false,
  },
});
