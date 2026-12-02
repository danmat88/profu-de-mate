import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Pressable,
  StyleSheet,
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useReducedMotion } from '../hooks/useReducedMotion';
import * as Haptics from '../services/haptics';
import { colors, fonts, radii } from '../theme';
import { CachedInsetRelief, CachedOutsetShadow, LIQUID_SHADOWS } from './CachedRelief';
import { Text } from './Typography';

const TRACK_PADDING = 4;
const TRACK_BORDER = 1.25;
const PILL_OUTSET_SHADOW = '0 2px 5px -1px rgba(60, 16, 176, 0.26), 0 1px 2px rgba(28, 6, 98, 0.15)';
const PILL_INSET_SHADOW = 'inset 0 2.5px 4.5px rgba(255, 255, 255, 0.42), inset 0 -3.5px 6px rgba(18, 4, 68, 0.30)';
const PRESS_RETENTION = { top: 18, bottom: 18, left: 12, right: 12 };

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
 * Interactive liquid-glass sliding step bar matching ComicTabBar pixel-for-pixel.
 * Uses one GPU-translated active pill inside a cleanly clipped frosted track
 * (zero Reanimated worklets, zero double-nested white boxes, zero corner bleed).
 */
export function ProgressDots({ total, current, active = true, pulseSignal = 0, onSelectStep, style }: Props) {
  const reducedMotion = useReducedMotion();
  const [trackWidth, setTrackWidth] = useState(0);
  const clampedCurrent = Math.max(0, Math.min(Math.max(0, total - 1), current));
  const count = Math.max(1, total);
  const innerWidth = trackWidth - TRACK_BORDER * 2 - TRACK_PADDING * 2;
  const slotWidth = innerWidth > 0 ? innerWidth / count : 0;

  const slideX = useRef(new Animated.Value(0)).current;
  const pillScale = useRef(new Animated.Value(1)).current;
  const measuredWidthRef = useRef(0);
  const lastIndexRef = useRef(clampedCurrent);
  const lastPulseRef = useRef(pulseSignal);

  useEffect(() => {
    if (slotWidth <= 0) return undefined;
    const target = clampedCurrent * slotWidth;
    const widthChanged = Math.abs(measuredWidthRef.current - slotWidth) > 0.5;
    const indexChanged = lastIndexRef.current !== clampedCurrent;
    measuredWidthRef.current = slotWidth;
    lastIndexRef.current = clampedCurrent;

    slideX.stopAnimation();
    if (reducedMotion || !active || (widthChanged && !indexChanged)) {
      slideX.setValue(target);
      return undefined;
    }
    Animated.spring(slideX, {
      toValue: target,
      stiffness: 520,
      damping: 38,
      mass: 0.85,
      overshootClamping: true,
      restDisplacementThreshold: 0.4,
      restSpeedThreshold: 2,
      useNativeDriver: true,
    }).start();

    return () => {
      slideX.stopAnimation();
    };
  }, [active, clampedCurrent, reducedMotion, slideX, slotWidth]);

  useEffect(() => {
    if (pulseSignal === lastPulseRef.current) return undefined;
    lastPulseRef.current = pulseSignal;
    if (reducedMotion || !active) return undefined;
    pillScale.stopAnimation();
    pillScale.setValue(0.95);
    Animated.spring(pillScale, {
      toValue: 1,
      tension: 280,
      friction: 16,
      useNativeDriver: true,
    }).start();
    return () => {
      pillScale.stopAnimation();
    };
  }, [active, pillScale, pulseSignal, reducedMotion]);

  if (total <= 0) return null;

  const handleLayout = (event: LayoutChangeEvent) => {
    const nextWidth = event.nativeEvent.layout.width;
    if (nextWidth > 0 && Math.abs(nextWidth - trackWidth) > 0.5) {
      setTrackWidth(nextWidth);
    }
  };

  const dense = total > 5;

  return (
    <View
      collapsable={false}
      accessible={!onSelectStep}
      accessibilityRole={onSelectStep ? 'tablist' : 'progressbar'}
      accessibilityValue={{ min: 1, max: total, now: Math.min(total, clampedCurrent + 1) }}
      style={[styles.outer, style]}
    >
      <CachedOutsetShadow
        borderRadius={radii.pill}
        shadow={LIQUID_SHADOWS.trackOutset}
        padTop={12}
        padX={16}
        padBottom={20}
      />
      <View collapsable={false} onLayout={handleLayout} style={styles.track}>
        <View pointerEvents="none" style={styles.trackClip}>
          <LinearGradient
            pointerEvents="none"
            colors={['#EFE7FF', '#F7F3FF', '#FFFFFF']}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
          <CachedInsetRelief
            borderRadius={radii.pill}
            shadow={LIQUID_SHADOWS.trackRecess}
            zIndex={0}
          />
        </View>
        {slotWidth > 0 ? (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.pillWrap,
              {
                width: slotWidth,
                transform: [{ translateX: slideX }, { scale: pillScale }],
              },
            ]}
          >
            <CachedOutsetShadow
              borderRadius={radii.pill}
              shadow={PILL_OUTSET_SHADOW}
              padTop={8}
              padX={10}
              padBottom={12}
            />
            <View style={styles.pill}>
              <LinearGradient
                colors={['#8E49FF', '#6520EC', '#4410B4']}
                start={{ x: 0.06, y: 0 }}
                end={{ x: 0.94, y: 1 }}
                style={StyleSheet.absoluteFill}
              />
              <CachedInsetRelief
                borderRadius={radii.pill}
                shadow={PILL_INSET_SHADOW}
              />
            </View>
          </Animated.View>
        ) : null}

        <View collapsable={false} style={styles.tabsRow}>
          {Array.from({ length: total }).map((_, index) => {
            const isSelected = index === clampedCurrent;
            const isCompleted = index < clampedCurrent;
            const stepNumber = index + 1;
            const label = isSelected
              ? (dense ? `#${stepNumber}` : `Pasul ${stepNumber}`)
              : isCompleted
                ? '✓'
                : String(stepNumber);

            return (
              <Pressable
                key={index}
                collapsable={false}
                disabled={!onSelectStep}
                accessibilityRole="tab"
                accessibilityLabel={`Mergi la pasul ${stepNumber}`}
                accessibilityState={{ selected: isSelected }}
                pressRetentionOffset={PRESS_RETENTION}
                onPress={() => {
                  if (!onSelectStep || isSelected) return;
                  Haptics.selection();
                  onSelectStep(index);
                }}
                style={[
                  styles.tab,
                  slotWidth <= 0 && isSelected && styles.tabFallbackActive,
                ]}
              >
                <View pointerEvents="none" style={styles.tabContent}>
                  {isCompleted ? (
                    <View style={styles.doneBadge}>
                      <Text maxFontSizeMultiplier={1.1} style={styles.doneBadgeText}>✓</Text>
                    </View>
                  ) : (
                    <Text
                      maxFontSizeMultiplier={1.1}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.82}
                      style={[
                        styles.label,
                        isSelected ? styles.labelActive : styles.labelUpcoming,
                      ]}
                    >
                      {label}
                    </Text>
                  )}
                </View>
              </Pressable>
            );
          })}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  outer: {
    height: 40,
    position: 'relative',
    flexShrink: 0,
  },
  track: {
    flex: 1,
    padding: TRACK_PADDING,
    borderRadius: radii.pill,
    borderWidth: TRACK_BORDER,
    borderColor: '#FFFFFF',
    backgroundColor: '#F6F1FF',
    position: 'relative',
    zIndex: 1,
  },
  trackClip: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: radii.pill,
    overflow: 'hidden',
  },
  pillWrap: {
    position: 'absolute',
    top: TRACK_PADDING,
    bottom: TRACK_PADDING,
    left: TRACK_PADDING,
    zIndex: 1,
  },
  pill: {
    flex: 1,
    borderRadius: radii.pill,
    backgroundColor: colors.violet,
    overflow: 'hidden',
  },
  tabsRow: {
    flex: 1,
    zIndex: 2,
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  tab: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabFallbackActive: {
    backgroundColor: colors.violet,
    borderRadius: radii.pill,
  },
  tabContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  label: {
    flexShrink: 1,
    fontFamily: fonts.bodyBold,
    fontSize: 12,
    lineHeight: 15,
    includeFontPadding: false,
  },
  labelActive: {
    color: colors.paper,
    letterSpacing: 0.15,
  },
  labelUpcoming: {
    color: colors.inkSoft,
  },
  doneBadge: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(23, 122, 67, 0.11)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  doneBadgeText: {
    fontFamily: fonts.display,
    color: colors.mintDeep,
    fontSize: 11.5,
    lineHeight: 14,
    includeFontPadding: false,
  },
});
