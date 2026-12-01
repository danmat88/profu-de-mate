import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useMemo, useRef } from 'react';
import { Animated, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useReducedMotion } from '../hooks/useReducedMotion';
import * as Haptics from '../services/haptics';
import { colors, fonts } from '../theme';
import { CachedInsetRelief, CachedOutsetShadow, LIQUID_SHADOWS } from './CachedRelief';
import { Text } from './Typography';

type DotProps = {
  index: number;
  total: number;
  active: boolean;
  completed: boolean;
  motionActive: boolean;
  reducedMotion: boolean;
  pulseSignal: number;
  onSelect?: (index: number) => void;
};

function StepPill({ index, total, active, completed, motionActive, reducedMotion, pulseSignal, onSelect }: DotProps) {
  const pop = useRef(new Animated.Value(active ? 1 : 0)).current;
  const previousActive = useRef(active);
  const previousPulse = useRef(pulseSignal);

  useEffect(() => {
    const becameActive = active && !previousActive.current;
    const pulsedWhileActive = active && pulseSignal !== previousPulse.current;
    previousActive.current = active;
    previousPulse.current = pulseSignal;

    pop.stopAnimation();
    if (reducedMotion || !motionActive) {
      pop.setValue(active ? 1 : 0);
      return undefined;
    }

    if (becameActive || pulsedWhileActive) {
      pop.setValue(0.3);
      Animated.spring(pop, {
        toValue: 1,
        tension: 260,
        friction: 14,
        useNativeDriver: true,
      }).start();
    } else {
      Animated.spring(pop, {
        toValue: active ? 1 : 0,
        tension: 240,
        friction: 22,
        useNativeDriver: true,
      }).start();
    }

    return () => {
      pop.stopAnimation();
    };
  }, [active, motionActive, pop, pulseSignal, reducedMotion]);

  const { scaleX, scaleY } = useMemo(() => ({
    scaleY: pop.interpolate({
      inputRange: [0, 1],
      outputRange: [0.94, 1.04],
    }),
    scaleX: pop.interpolate({
      inputRange: [0, 1],
      outputRange: [0.97, 1],
    }),
  }), [pop]);

  const dense = total > 5;
  const stepNumber = index + 1;
  const label = active
    ? (dense ? `#${stepNumber}` : `Pasul ${stepNumber}`)
    : completed
      ? '✓'
      : String(stepNumber);

  const fill = active ? colors.violet : completed ? '#E4FAED' : '#FFFFFF';
  const border = active ? 'rgba(255, 255, 255, 0.36)' : completed ? 'rgba(255, 255, 255, 0.94)' : 'rgba(255, 255, 255, 0.96)';
  const activeFlex = dense ? 1.85 : 2.35;

  return (
    <Animated.View
      collapsable={false}
      style={[
        styles.pillWrap,
        {
          flex: active ? activeFlex : 1,
          transform: [{ scaleX }, { scaleY }],
        },
      ]}
    >
      {active ? (
        <CachedOutsetShadow
          borderRadius={999}
          shadow={LIQUID_SHADOWS.violetOutset}
          padTop={4}
          padX={6}
          padBottom={8}
        />
      ) : null}
      <View
        collapsable={false}
        style={[
          styles.pill,
          {
            backgroundColor: fill,
            borderColor: border,
          },
        ]}
      >
        {active ? (
          <LinearGradient
            pointerEvents="none"
            colors={['#975BFF', '#6D28F4', '#4B14C9']}
            start={{ x: 0.1, y: 0 }}
            end={{ x: 0.9, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
        ) : completed ? (
          <LinearGradient
            pointerEvents="none"
            colors={['#F4FFF8', '#D7F7E4']}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
        ) : null}
        <CachedInsetRelief
          borderRadius={999}
          shadow={active ? LIQUID_SHADOWS.violetInset : completed ? LIQUID_SHADOWS.mintSoftInset : LIQUID_SHADOWS.cardInsetSoft}
          zIndex={0}
        />
        <Text
          maxFontSizeMultiplier={1.1}
          numberOfLines={1}
          style={[
            styles.label,
            active ? styles.labelActive : completed ? styles.labelDone : styles.labelUpcoming,
          ]}
        >
          {label}
        </Text>
        {onSelect ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Mergi la pasul ${stepNumber}`}
            accessibilityState={{ selected: active }}
            hitSlop={{ top: 8, bottom: 8, left: 2, right: 2 }}
            onPress={() => {
              if (active) return;
              Haptics.selection();
              onSelect(index);
            }}
            style={StyleSheet.absoluteFill}
          />
        ) : null}
      </View>
    </Animated.View>
  );
}

type Props = {
  total: number;
  current: number;
  /** Pauses pill springs immediately when a screen transition is active. */
  active?: boolean;
  /** Increment to give the active step pill a joyful arrival spring pop. */
  pulseSignal?: number;
  onSelectStep?: (index: number) => void;
  style?: StyleProp<ViewStyle>;
};

/**
 * Interactive numbered 3D liquid-glass step journey powered by native-driver GPU
 * springs (zero Reanimated worklets and zero per-frame Yoga flex recalculations).
 */
export function ProgressDots({ total, current, active = true, pulseSignal = 0, onSelectStep, style }: Props) {
  const reducedMotion = useReducedMotion();
  if (total <= 0) return null;

  return (
    <View style={[styles.trackOuter, style]}>
      <CachedOutsetShadow
        borderRadius={999}
        shadow={LIQUID_SHADOWS.cardOutsetSoft}
        padTop={3}
        padX={6}
        padBottom={8}
      />
      <View
        accessible={!onSelectStep}
        accessibilityRole="progressbar"
        accessibilityValue={{ min: 1, max: total, now: Math.min(total, current + 1) }}
        style={styles.track}
      >
        <LinearGradient
          pointerEvents="none"
          colors={['#F4EEFF', '#FDFBFF']}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
        <CachedInsetRelief borderRadius={999} shadow={LIQUID_SHADOWS.trackRecess} zIndex={0} />
        <View style={styles.row}>
          {Array.from({ length: total }).map((_, index) => (
            <StepPill
              key={index}
              index={index}
              total={total}
              active={index === current}
              completed={index < current}
              motionActive={active}
              reducedMotion={reducedMotion}
              pulseSignal={pulseSignal}
              onSelect={onSelectStep}
            />
          ))}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  trackOuter: {
    position: 'relative',
  },
  track: {
    borderRadius: 999,
    borderWidth: 1.1,
    borderColor: 'rgba(255, 255, 255, 0.94)',
    backgroundColor: '#F6F1FF',
    padding: 4,
    position: 'relative',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    zIndex: 2,
  },
  pillWrap: {
    position: 'relative',
  },
  pill: {
    minHeight: 28,
    borderRadius: 999,
    borderWidth: 1.1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
    overflow: 'hidden',
    position: 'relative',
    zIndex: 1,
  },
  label: {
    fontFamily: fonts.bodyBold,
    fontSize: 11,
    lineHeight: 14,
    includeFontPadding: false,
    textAlignVertical: 'center',
    paddingHorizontal: 1,
    zIndex: 2,
  },
  labelActive: {
    color: colors.paper,
    letterSpacing: 0.2,
  },
  labelDone: {
    fontFamily: fonts.display,
    color: colors.mintDeep,
    fontSize: 11.5,
  },
  labelUpcoming: {
    color: colors.inkMuted,
  },
});
