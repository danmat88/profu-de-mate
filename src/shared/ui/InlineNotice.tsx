import { LinearGradient } from 'expo-linear-gradient';
import { memo, useLayoutEffect, useMemo, useRef } from 'react';
import { Animated, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { SILKY_EASE_OUT } from '../motion/nativeMotion';
import * as Haptics from '../services/haptics';
import { colors, fonts, radii } from '../theme';
import { Text } from './Typography';

export type InlineNoticeTone = 'error' | 'warning' | 'offline' | 'info';

type Props = {
  tone?: InlineNoticeTone;
  message: string;
  title?: string;
  actionLabel?: string;
  onAction?: () => void;
  compact?: boolean;
  /** Smoothly glides the notice in on mount (default true). */
  animate?: boolean;
  style?: StyleProp<ViewStyle>;
};

type VisualSpec = {
  gradient: readonly [string, string, string];
  border: string;
  badgeBg: string;
  badgeFg: string;
  badgeBorder?: string;
  titleColor: string;
  textColor: string;
  actionBg: string;
  actionFg: string;
  alertRole: boolean;
};

// Matches the exact dark royal-violet Liquid Glass visual language of ActionToast
// so inline modal/card notices look cohesive and flagship everywhere in the app.
const SPECS: Record<InlineNoticeTone, VisualSpec> = {
  error: {
    gradient: ['#4C1435', '#2E0B24', '#1B0616'],
    border: 'rgba(255, 108, 132, 0.56)',
    badgeBg: colors.rose,
    badgeFg: colors.paper,
    titleColor: colors.paper,
    textColor: 'rgba(255, 224, 232, 0.92)',
    actionBg: colors.paper,
    actionFg: colors.berryDeep,
    alertRole: true,
  },
  warning: {
    gradient: ['#472366', '#2D1347', '#1B0A2E'],
    border: 'rgba(255, 212, 71, 0.56)',
    badgeBg: colors.gold,
    badgeFg: colors.ink,
    titleColor: colors.paper,
    textColor: 'rgba(255, 242, 200, 0.92)',
    actionBg: colors.gold,
    actionFg: colors.ink,
    alertRole: true,
  },
  offline: {
    gradient: ['#1F3366', '#142047', '#0C1430'],
    border: 'rgba(67, 214, 230, 0.52)',
    badgeBg: 'rgba(67, 214, 230, 0.24)',
    badgeFg: '#7EEEF7',
    badgeBorder: 'rgba(67, 214, 230, 0.48)',
    titleColor: colors.paper,
    textColor: 'rgba(210, 246, 252, 0.92)',
    actionBg: colors.cyan,
    actionFg: colors.ink,
    alertRole: true,
  },
  info: {
    gradient: ['#3A1D7A', '#241152', '#170B38'],
    border: 'rgba(196, 172, 255, 0.42)',
    badgeBg: 'rgba(255, 196, 46, 0.22)',
    badgeFg: colors.lime,
    badgeBorder: 'rgba(255, 224, 116, 0.46)',
    titleColor: colors.paper,
    textColor: 'rgba(236, 228, 255, 0.92)',
    actionBg: colors.lime,
    actionFg: colors.ink,
    alertRole: false,
  },
};

function NoticeGlyph({ tone, color }: { tone: InlineNoticeTone; color: string }) {
  const symbol = tone === 'info' ? 'i' : tone === 'offline' ? '×' : '!';
  return <Text style={[styles.badgeText, { color }]}>{symbol}</Text>;
}

/**
 * Unified dark Liquid Glass inline notice matching ActionToast chrome for
 * modal sheets and persistent status cards, with high WCAG contrast and zero
 * flat pastel alert boxes.
 */
export const InlineNotice = memo(function InlineNotice({
  tone = 'error',
  message,
  title,
  actionLabel,
  onAction,
  compact = false,
  animate = true,
  style,
}: Props) {
  const reducedMotion = useReducedMotion();
  const shouldAnimate = animate && !reducedMotion;
  const reveal = useRef(new Animated.Value(shouldAnimate ? 0 : 1)).current;

  useLayoutEffect(() => {
    if (!shouldAnimate) {
      reveal.setValue(1);
      return undefined;
    }
    reveal.setValue(0);
    const anim = Animated.timing(reveal, {
      toValue: 1,
      duration: 210,
      easing: SILKY_EASE_OUT,
      isInteraction: false,
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [reveal, shouldAnimate]);

  const animatedStyle = useMemo(
    () => (shouldAnimate
      ? {
        opacity: reveal,
        transform: [
          {
            translateY: reveal.interpolate({
              inputRange: [0, 1],
              outputRange: [8, 0],
            }),
          },
          {
            scale: reveal.interpolate({
              inputRange: [0, 1],
              outputRange: [0.976, 1],
            }),
          },
        ],
      }
      : undefined),
    [reveal, shouldAnimate],
  );

  const spec = SPECS[tone];
  return (
    <Animated.View
      collapsable={false}
      accessibilityRole={spec.alertRole ? 'alert' : undefined}
      accessibilityLiveRegion={tone === 'error' ? 'polite' : 'none'}
      style={[
        styles.container,
        compact && styles.containerCompact,
        { borderColor: spec.border },
        style,
        animatedStyle,
      ]}
    >
      <LinearGradient
        pointerEvents="none"
        colors={spec.gradient}
        start={{ x: 0.08, y: 0 }}
        end={{ x: 0.92, y: 1 }}
        style={styles.fill}
      />

      <View
        accessible={false}
        style={[
          styles.badge,
          compact && styles.badgeCompact,
          { backgroundColor: spec.badgeBg },
          spec.badgeBorder ? { borderWidth: 1, borderColor: spec.badgeBorder } : null,
        ]}
      >
        <NoticeGlyph tone={tone} color={spec.badgeFg} />
      </View>

      <View style={styles.copy}>
        {title ? (
          <Text style={[styles.title, { color: spec.titleColor }]}>{title}</Text>
        ) : null}
        <Text style={[styles.message, compact && styles.messageCompact, { color: title ? spec.textColor : spec.titleColor }]}>
          {message}
        </Text>
      </View>

      {actionLabel && onAction ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={actionLabel}
          hitSlop={6}
          onPress={() => {
            Haptics.selection();
            onAction();
          }}
          style={({ pressed }) => [
            styles.actionBtn,
            { backgroundColor: spec.actionBg },
            pressed && styles.pressed,
          ]}
        >
          <Text style={[styles.actionText, { color: spec.actionFg }]}>{actionLabel}</Text>
        </Pressable>
      ) : null}
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  fill: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 20,
    borderWidth: 1.25,
    backgroundColor: '#231347',
    paddingHorizontal: 12,
    paddingVertical: 10,
    overflow: 'hidden',
    position: 'relative',
  },
  containerCompact: {
    borderRadius: 18,
    paddingHorizontal: 11,
    paddingVertical: 9,
    gap: 9,
  },
  badge: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    zIndex: 2,
  },
  badgeCompact: {
    width: 25,
    height: 25,
    borderRadius: 12.5,
  },
  badgeText: {
    fontFamily: fonts.display,
    fontSize: 13.5,
    lineHeight: 16,
    includeFontPadding: false,
  },
  copy: {
    flex: 1,
    minWidth: 0,
    gap: 1.5,
    zIndex: 2,
  },
  title: {
    fontFamily: fonts.display,
    fontSize: 13,
    lineHeight: 16,
  },
  message: {
    fontFamily: fonts.bodyBold,
    fontSize: 12.4,
    lineHeight: 16.5,
  },
  messageCompact: {
    fontSize: 12,
    lineHeight: 16,
  },
  actionBtn: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: radii.pill,
    flexShrink: 0,
    zIndex: 2,
  },
  actionText: {
    fontFamily: fonts.display,
    fontSize: 11.8,
    lineHeight: 14.5,
    includeFontPadding: false,
  },
  pressed: {
    opacity: 0.78,
  },
});
