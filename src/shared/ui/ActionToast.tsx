import { LinearGradient } from 'expo-linear-gradient';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Pressable,
  StyleSheet,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useReducedMotion } from '../hooks/useReducedMotion';
import * as Haptics from '../services/haptics';
import { colors, fonts, radii } from '../theme';
import { CachedInsetRelief, CachedOutsetShadow, LIQUID_SHADOWS } from './CachedRelief';
import { Text } from './Typography';

export type ActionToastTone =
  | 'gold'
  | 'lime'
  | 'rose'
  | 'neutral'
  | 'error'
  | 'warning'
  | 'offline'
  | 'cyan'
  | 'streak';

export type ActionToastIcon =
  | 'star'
  | 'star-outline'
  | 'check'
  | 'alert'
  | 'offline'
  | 'info'
  | 'flame'
  | 'shield'
  | 'dot';

export type ActionToastState = {
  id: number;
  message: string;
  subtitle?: string;
  tone?: ActionToastTone;
  icon?: ActionToastIcon;
  actionLabel?: string;
  onAction?: () => void;
  durationMs?: number;
  bottomOffset?: number;
};

type Props = {
  toast: ActionToastState | null;
  bottomOffset?: number;
  onDismiss?: () => void;
};

type ToneVisuals = {
  borderColor: string;
  pillGradient: readonly [string, string, string];
  badgeBg: string;
  badgeFg: string;
  badgeBorderColor?: string;
  defaultIcon: ActionToastIcon;
  progressColor: string;
  subtitleColor: string;
  tiltBadge: boolean;
  actionBg?: string;
  actionFg?: string;
  urgent?: boolean;
};

const TONE_VISUALS: Record<ActionToastTone, ToneVisuals> = {
  gold: {
    borderColor: 'rgba(255, 212, 71, 0.56)',
    pillGradient: ['#3E1E84', '#261157', '#170A3A'],
    badgeBg: colors.gold,
    badgeFg: colors.ink,
    defaultIcon: 'star',
    progressColor: '#FFD447',
    subtitleColor: 'rgba(255, 240, 192, 0.86)',
    tiltBadge: true,
  },
  rose: {
    borderColor: 'rgba(255, 142, 160, 0.48)',
    pillGradient: ['#3D1856', '#260E40', '#18082C'],
    badgeBg: 'rgba(255, 142, 160, 0.22)',
    badgeFg: '#FF9EB0',
    badgeBorderColor: 'rgba(255, 158, 176, 0.45)',
    defaultIcon: 'star-outline',
    progressColor: '#FF8EA0',
    subtitleColor: 'rgba(255, 216, 224, 0.82)',
    tiltBadge: false,
  },
  lime: {
    borderColor: 'rgba(216, 255, 62, 0.54)',
    pillGradient: ['#341B7A', '#201050', '#140936'],
    badgeBg: colors.lime,
    badgeFg: colors.ink,
    defaultIcon: 'check',
    progressColor: '#D8FF3E',
    subtitleColor: 'rgba(232, 255, 178, 0.86)',
    tiltBadge: true,
  },
  error: {
    borderColor: 'rgba(255, 108, 132, 0.62)',
    pillGradient: ['#4C1435', '#2E0B24', '#1B0616'],
    badgeBg: colors.rose,
    badgeFg: colors.paper,
    defaultIcon: 'alert',
    progressColor: '#FF6C84',
    subtitleColor: 'rgba(255, 216, 226, 0.88)',
    tiltBadge: false,
    actionBg: colors.paper,
    actionFg: colors.berryDeep,
    urgent: true,
  },
  warning: {
    borderColor: 'rgba(255, 212, 71, 0.58)',
    pillGradient: ['#472366', '#2D1347', '#1B0A2E'],
    badgeBg: colors.gold,
    badgeFg: colors.ink,
    defaultIcon: 'alert',
    progressColor: '#FFD447',
    subtitleColor: 'rgba(255, 240, 192, 0.88)',
    tiltBadge: false,
    urgent: true,
  },
  offline: {
    borderColor: 'rgba(67, 214, 230, 0.54)',
    pillGradient: ['#1F3366', '#142047', '#0C1430'],
    badgeBg: 'rgba(67, 214, 230, 0.22)',
    badgeFg: '#7EEEF7',
    badgeBorderColor: 'rgba(67, 214, 230, 0.48)',
    defaultIcon: 'offline',
    progressColor: '#43D6E6',
    subtitleColor: 'rgba(202, 245, 250, 0.86)',
    tiltBadge: false,
    actionBg: colors.cyan,
    actionFg: colors.ink,
    urgent: true,
  },
  cyan: {
    borderColor: 'rgba(67, 214, 230, 0.52)',
    pillGradient: ['#213670', '#16234F', '#0E1636'],
    badgeBg: colors.cyan,
    badgeFg: colors.ink,
    defaultIcon: 'info',
    progressColor: '#43D6E6',
    subtitleColor: 'rgba(206, 246, 250, 0.86)',
    tiltBadge: false,
  },
  streak: {
    borderColor: 'rgba(255, 184, 48, 0.68)',
    pillGradient: ['#4A1D7A', '#2E1054', '#1A0836'],
    badgeBg: colors.gold,
    badgeFg: colors.ink,
    defaultIcon: 'flame',
    progressColor: '#FFB830',
    subtitleColor: 'rgba(255, 238, 186, 0.90)',
    tiltBadge: true,
  },
  neutral: {
    borderColor: 'rgba(196, 172, 255, 0.34)',
    pillGradient: ['#3A1D7A', '#241152', '#170B38'],
    badgeBg: 'rgba(255, 255, 255, 0.16)',
    badgeFg: colors.paper,
    defaultIcon: 'dot',
    progressColor: 'rgba(196, 172, 255, 0.72)',
    subtitleColor: 'rgba(232, 222, 255, 0.80)',
    tiltBadge: false,
  },
};

function ToastBadgeIcon({ icon, color }: { icon: ActionToastIcon; color: string }) {
  if (icon === 'offline') {
    return (
      <Svg width={15} height={15} viewBox="0 0 24 24" fill="none">
        <Path
          d="M2.5 9.2C5.2 6.8 8.5 5.5 12 5.5c3.5 0 6.8 1.3 9.5 3.7"
          stroke={color}
          strokeWidth={2.3}
          strokeLinecap="round"
        />
        <Path
          d="M6.2 13.1C7.9 11.7 9.9 11 12 11c2.1 0 4.1.7 5.8 2.1"
          stroke={color}
          strokeWidth={2.3}
          strokeLinecap="round"
        />
        <Path
          d="M10.4 17.1c.4-.4 1-.6 1.6-.6s1.2.2 1.6.6"
          stroke={color}
          strokeWidth={2.5}
          strokeLinecap="round"
        />
        <Path
          d="M4 4l16 16"
          stroke={color}
          strokeWidth={2.4}
          strokeLinecap="round"
        />
      </Svg>
    );
  }
  if (icon === 'flame') {
    return (
      <Svg width={15} height={15} viewBox="0 0 24 24" fill="none">
        <Path
          d="M12.6 2.6c.4 3.1-1.9 4.7-3.1 6.4-1.3 1.8-2 3.3-2 5.2 0 3.2 2.4 5.8 5.5 5.8 3.3 0 5.8-2.5 5.8-5.9 0-2.6-1.3-4.9-3.2-6.5-.2 1.4-.9 2.3-1.9 2.8.5-2.6-.1-5.6-1.1-7.8Z"
          fill={color}
        />
      </Svg>
    );
  }
  if (icon === 'shield') {
    return (
      <Svg width={15} height={15} viewBox="0 0 24 24" fill="none">
        <Path
          d="M12 3L4.5 6.2V12c0 4.7 3.2 8.7 7.5 9.8 4.3-1.1 7.5-5.1 7.5-9.8V6.2L12 3Z"
          stroke={color}
          strokeWidth={2.3}
          strokeLinejoin="round"
        />
        <Path
          d="M9 12.2l2.1 2.1 4-4.2"
          stroke={color}
          strokeWidth={2.3}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Svg>
    );
  }
  const glyph = icon === 'star'
    ? '★'
    : icon === 'star-outline'
      ? '☆'
      : icon === 'check'
        ? '✓'
        : icon === 'alert'
          ? '!'
          : icon === 'info'
            ? 'i'
            : '•';
  return <Text style={[styles.badgeText, { color }]}>{glyph}</Text>;
}

function ToastPillVisual({
  item,
  interactive,
  reducedMotion,
  badgeAnimStyle,
  onDismiss,
}: {
  item: ActionToastState;
  interactive: boolean;
  reducedMotion: boolean;
  badgeAnimStyle?: {
    transform: (
      | { scale: Animated.AnimatedInterpolation<number> }
      | { rotate: Animated.AnimatedInterpolation<string> }
    )[];
  };
  onDismiss?: () => void;
}) {
  const tone = item.tone ?? 'gold';
  const visuals = TONE_VISUALS[tone];
  const icon = item.icon ?? visuals.defaultIcon;
  const [barWidth, setBarWidth] = useState(0);
  const drain = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (!interactive || reducedMotion || barWidth <= 0) return undefined;
    const defaultDuration = item.actionLabel
      ? 3600
      : visuals.urgent
        ? 3400
        : tone === 'streak'
          ? 3000
          : 2200;
    const duration = Math.max(400, item.durationMs ?? defaultDuration);
    drain.stopAnimation();
    drain.setValue(1);
    const anim = Animated.timing(drain, {
      toValue: 0,
      duration,
      easing: Easing.linear,
      useNativeDriver: true,
    });
    anim.start();
    return () => {
      anim.stop();
    };
  }, [barWidth, drain, interactive, item.actionLabel, item.durationMs, item.id, reducedMotion, tone, visuals.urgent]);

  const handlePillLayout = (event: LayoutChangeEvent) => {
    // Subtract outer border (2.5px) + progressTrack horizontal inset (32px) so countdown reaches 0% on exact dismiss.
    const nextW = Math.max(1, Math.round(event.nativeEvent.layout.width - 35));
    if (nextW > 0 && Math.abs(nextW - barWidth) > 1) {
      setBarWidth(nextW);
    }
  };

  const barStyle = useMemo(
    () => ({
      backgroundColor: visuals.progressColor,
      transform: [
        {
          translateX: drain.interpolate({
            inputRange: [0, 1],
            outputRange: [-Math.max(1, barWidth), 0],
            extrapolate: 'clamp',
          }),
        },
      ],
    }),
    [barWidth, drain, visuals.progressColor],
  );

  const canTapDismiss = Boolean(interactive && onDismiss && !item.actionLabel);

  const pillInner = (
    <>
      <LinearGradient
        pointerEvents="none"
        colors={visuals.pillGradient}
        start={{ x: 0.08, y: 0 }}
        end={{ x: 0.92, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      <CachedInsetRelief borderRadius={24} shadow={LIQUID_SHADOWS.darkInset} zIndex={1} />

      <Animated.View
        style={[
          styles.badge,
          { backgroundColor: visuals.badgeBg },
          visuals.badgeBorderColor
            ? { borderWidth: 1, borderColor: visuals.badgeBorderColor }
            : null,
          badgeAnimStyle,
        ]}
      >
        <ToastBadgeIcon icon={icon} color={visuals.badgeFg} />
      </Animated.View>

      <View style={styles.copy}>
        <Text style={styles.message}>
          {item.message}
        </Text>
        {item.subtitle ? (
          <Text style={[styles.subtitle, { color: visuals.subtitleColor }]}>
            {item.subtitle}
          </Text>
        ) : null}
      </View>

      {item.actionLabel && item.onAction ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={item.actionLabel}
          disabled={!interactive}
          hitSlop={8}
          onPress={() => {
            Haptics.selection();
            item.onAction?.();
          }}
          style={({ pressed }) => [
            styles.actionBtn,
            visuals.actionBg ? { backgroundColor: visuals.actionBg } : null,
            pressed && styles.pressed,
          ]}
        >
          <Text style={[styles.actionText, visuals.actionFg ? { color: visuals.actionFg } : null]}>
            {item.actionLabel}
          </Text>
        </Pressable>
      ) : null}

      {interactive && !reducedMotion && barWidth > 0 ? (
        <View pointerEvents="none" style={styles.progressTrack}>
          <Animated.View style={[styles.progressFill, barStyle]} />
        </View>
      ) : null}
    </>
  );

  return (
    <View style={styles.pillWrap}>
      <CachedOutsetShadow
        borderRadius={24}
        shadow={LIQUID_SHADOWS.darkOutset}
        padTop={10}
        padX={16}
        padBottom={20}
      />
      {canTapDismiss ? (
        <Pressable
          accessibilityRole="button"
          accessibilityHint="Apasă pentru a închide notificarea"
          onLayout={interactive ? handlePillLayout : undefined}
          onPress={onDismiss}
          style={({ pressed }) => [
            styles.pill,
            { borderColor: visuals.borderColor },
            pressed && styles.pressed,
          ]}
        >
          {pillInner}
        </Pressable>
      ) : (
        <View
          onLayout={interactive ? handlePillLayout : undefined}
          style={[styles.pill, { borderColor: visuals.borderColor }]}
        >
          {pillInner}
        </View>
      )}
    </View>
  );
}

function EnteringToastLayer({
  item,
  reducedMotion,
  onDismiss,
}: {
  item: ActionToastState;
  reducedMotion: boolean;
  onDismiss?: () => void;
}) {
  const enter = useRef(new Animated.Value(reducedMotion ? 1 : 0)).current;
  const badgePop = useRef(new Animated.Value(reducedMotion ? 1 : 0)).current;
  const tone = item.tone ?? 'gold';
  const visuals = TONE_VISUALS[tone];
  const tiltBadge = visuals.tiltBadge;

  useEffect(() => {
    if (reducedMotion) {
      enter.setValue(1);
      badgePop.setValue(1);
      return undefined;
    }
    const anim = Animated.parallel([
      Animated.spring(enter, {
        toValue: 1,
        stiffness: 620,
        damping: 40,
        mass: 0.88,
        overshootClamping: true,
        useNativeDriver: true,
      }),
      Animated.spring(badgePop, {
        toValue: 1,
        stiffness: 420,
        damping: 20,
        mass: 0.85,
        useNativeDriver: true,
      }),
    ]);
    anim.start();
    return () => {
      anim.stop();
    };
  }, [badgePop, enter, reducedMotion]);

  const cardStyle = useMemo(
    () => ({
      opacity: enter.interpolate({
        inputRange: [0, 0.48, 1],
        outputRange: [0, 1, 1],
        extrapolate: 'clamp',
      }),
      transform: [
        {
          translateY: enter.interpolate({
            inputRange: [0, 1],
            outputRange: [26, 0],
            extrapolate: 'clamp',
          }),
        },
        {
          scale: enter.interpolate({
            inputRange: [0, 1],
            outputRange: [0.9, 1],
            extrapolate: 'clamp',
          }),
        },
      ],
    }),
    [enter],
  );

  const badgeAnimStyle = useMemo(
    () => ({
      transform: tiltBadge
        ? [
          {
            scale: badgePop.interpolate({
              inputRange: [0, 1],
              outputRange: [0.52, 1],
            }),
          },
          {
            rotate: badgePop.interpolate({
              inputRange: [0, 1],
              outputRange: ['-22deg', '0deg'],
            }),
          },
        ]
        : [
          {
            scale: badgePop.interpolate({
              inputRange: [0, 1],
              outputRange: [0.68, 1],
            }),
          },
        ],
    }),
    [badgePop, tiltBadge],
  );

  return (
    <Animated.View
      accessibilityRole={visuals.urgent ? 'alert' : undefined}
      accessibilityLiveRegion={tone === 'error' ? 'assertive' : 'polite'}
      style={[styles.layer, styles.frontLayer, cardStyle]}
    >
      <ToastPillVisual
        item={item}
        interactive
        reducedMotion={reducedMotion}
        badgeAnimStyle={badgeAnimStyle}
        onDismiss={onDismiss}
      />
    </Animated.View>
  );
}

function ExitingToastLayer({
  item,
  direction,
  reducedMotion,
  onFinished,
}: {
  item: ActionToastState;
  direction: 'up' | 'down';
  reducedMotion: boolean;
  onFinished: (id: number) => void;
}) {
  const exit = useRef(new Animated.Value(0)).current;
  const finishRef = useRef(onFinished);
  finishRef.current = onFinished;

  useEffect(() => {
    if (reducedMotion) {
      finishRef.current(item.id);
      return undefined;
    }
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      finishRef.current(item.id);
    };
    const anim = Animated.timing(exit, {
      toValue: 1,
      duration: direction === 'up' ? 165 : 175,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    anim.start(({ finished }) => {
      if (finished) finish();
    });
    const guard = setTimeout(finish, 210);
    return () => {
      done = true;
      clearTimeout(guard);
      anim.stop();
    };
  }, [direction, exit, item.id, reducedMotion]);

  const cardStyle = useMemo(
    () => ({
      opacity: exit.interpolate({
        inputRange: [0, 0.85, 1],
        outputRange: [1, 0.12, 0],
        extrapolate: 'clamp',
      }),
      transform: [
        {
          translateY: exit.interpolate({
            inputRange: [0, 1],
            outputRange: [0, direction === 'up' ? -18 : 22],
            extrapolate: 'clamp',
          }),
        },
        {
          scale: exit.interpolate({
            inputRange: [0, 1],
            outputRange: [1, direction === 'up' ? 0.89 : 0.92],
            extrapolate: 'clamp',
          }),
        },
      ],
    }),
    [direction, exit],
  );

  return (
    <Animated.View
      pointerEvents="none"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={[styles.layer, styles.backLayer, cardStyle]}
    >
      <ToastPillVisual item={item} interactive={false} reducedMotion />
    </Animated.View>
  );
}

/**
 * Stacked depth-swap floating toast shared across the entire application:
 * - First toast glides cleanly up with a popping tone medallion and GPU countdown bar.
 * - When a new toast arrives while another is visible (e.g. rapid Favorite <-> Remove
 *   or tapping Undo), the old toast tucks smoothly upward & into depth while the new
 *   toast springs freshly from below — zero flicker, zero width jump, zero backlog queue.
 * - Natural auto-dismiss tucks gracefully downward and unmounts cleanly.
 */
export const ActionToast = memo(function ActionToast({ toast, bottomOffset = 20, onDismiss }: Props) {
  const reducedMotion = useReducedMotion();
  const [activeToast, setActiveToast] = useState<ActionToastState | null>(toast);
  const [exiting, setExiting] = useState<{ item: ActionToastState; direction: 'up' | 'down' } | null>(null);
  const activeRef = useRef<ActionToastState | null>(toast);

  useEffect(() => {
    const previous = activeRef.current;
    if (toast?.id === previous?.id && Boolean(toast) === Boolean(previous)) {
      return;
    }
    if (previous && !reducedMotion) {
      setExiting({
        item: previous,
        direction: toast ? 'up' : 'down',
      });
    } else if (reducedMotion) {
      setExiting(null);
    }
    activeRef.current = toast;
    setActiveToast(toast);
  }, [reducedMotion, toast]);

  const handleExitFinished = useMemo(
    () => (finishedId: number) => {
      setExiting((current) => (current?.item.id === finishedId ? null : current));
    },
    [],
  );

  if (!activeToast && !exiting) return null;

  const resolvedBottom = activeToast?.bottomOffset ?? exiting?.item.bottomOffset ?? bottomOffset;

  return (
    <View
      pointerEvents="box-none"
      style={[styles.overlay, { bottom: resolvedBottom }]}
    >
      <View pointerEvents="box-none" style={styles.stage}>
        {exiting ? (
          <ExitingToastLayer
            key={`exit-${exiting.item.id}`}
            item={exiting.item}
            direction={exiting.direction}
            reducedMotion={reducedMotion}
            onFinished={handleExitFinished}
          />
        ) : null}
        {activeToast ? (
          <EnteringToastLayer
            key={`enter-${activeToast.id}`}
            item={activeToast}
            reducedMotion={reducedMotion}
            onDismiss={onDismiss}
          />
        ) : null}
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    left: 14,
    right: 14,
    alignItems: 'center',
    zIndex: 80,
  },
  stage: {
    width: '100%',
    maxWidth: 420,
    minHeight: 54,
    alignItems: 'center',
    justifyContent: 'flex-end',
    position: 'relative',
  },
  layer: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  backLayer: {
    position: 'absolute',
    bottom: 0,
    zIndex: 1,
  },
  frontLayer: {
    zIndex: 2,
  },
  pillWrap: {
    maxWidth: '100%',
    position: 'relative',
  },
  pill: {
    maxWidth: '100%',
    minHeight: 50,
    borderRadius: 24,
    borderWidth: 1.25,
    backgroundColor: '#231347',
    paddingLeft: 10,
    paddingRight: 12,
    paddingTop: 9,
    paddingBottom: 11,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    overflow: 'hidden',
    position: 'relative',
    zIndex: 1,
  },
  badge: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    zIndex: 2,
  },
  badgeText: {
    fontFamily: fonts.display,
    fontSize: 14.5,
    lineHeight: 17,
    includeFontPadding: false,
  },
  copy: {
    flexShrink: 1,
    minWidth: 0,
    gap: 1,
    zIndex: 2,
  },
  message: {
    fontFamily: fonts.display,
    fontSize: 13.5,
    lineHeight: 16.5,
    color: colors.paper,
    includeFontPadding: false,
  },
  subtitle: {
    fontFamily: fonts.bodyMedium,
    fontSize: 11.2,
    lineHeight: 14,
    includeFontPadding: false,
  },
  actionBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radii.pill,
    backgroundColor: colors.lime,
    flexShrink: 0,
    zIndex: 2,
  },
  actionText: {
    fontFamily: fonts.display,
    fontSize: 12,
    lineHeight: 15,
    color: colors.ink,
    includeFontPadding: false,
  },
  progressTrack: {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: 2.5,
    height: 2.5,
    borderRadius: 2,
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
    overflow: 'hidden',
    zIndex: 3,
  },
  progressFill: {
    width: '100%',
    height: '100%',
    borderRadius: 2,
  },
  pressed: { opacity: 0.78 },
});
