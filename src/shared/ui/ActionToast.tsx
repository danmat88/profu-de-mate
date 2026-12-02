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
import { useReducedMotion } from '../hooks/useReducedMotion';
import * as Haptics from '../services/haptics';
import { colors, fonts, radii } from '../theme';
import { CachedInsetRelief, CachedOutsetShadow, LIQUID_SHADOWS } from './CachedRelief';
import { Text } from './Typography';

export type ActionToastTone = 'gold' | 'lime' | 'rose' | 'neutral';

export type ActionToastState = {
  id: number;
  message: string;
  subtitle?: string;
  tone?: ActionToastTone;
  actionLabel?: string;
  onAction?: () => void;
  durationMs?: number;
};

type Props = {
  toast: ActionToastState | null;
  bottomOffset?: number;
};

type ToneVisuals = {
  borderColor: string;
  pillGradient: readonly [string, string, string];
  badgeBg: string;
  badgeFg: string;
  badgeGlyph: string;
  progressColor: string;
  subtitleColor: string;
  tiltBadge: boolean;
};

const TONE_VISUALS: Record<ActionToastTone, ToneVisuals> = {
  gold: {
    borderColor: 'rgba(255, 212, 71, 0.56)',
    pillGradient: ['#3E1E84', '#261157', '#170A3A'],
    badgeBg: colors.gold,
    badgeFg: colors.ink,
    badgeGlyph: '★',
    progressColor: '#FFD447',
    subtitleColor: 'rgba(255, 240, 192, 0.86)',
    tiltBadge: true,
  },
  rose: {
    borderColor: 'rgba(255, 142, 160, 0.48)',
    pillGradient: ['#3D1856', '#260E40', '#18082C'],
    badgeBg: 'rgba(255, 142, 160, 0.22)',
    badgeFg: '#FF9EB0',
    badgeGlyph: '☆',
    progressColor: '#FF8EA0',
    subtitleColor: 'rgba(255, 216, 224, 0.82)',
    tiltBadge: false,
  },
  lime: {
    borderColor: 'rgba(216, 255, 62, 0.54)',
    pillGradient: ['#341B7A', '#201050', '#140936'],
    badgeBg: colors.lime,
    badgeFg: colors.ink,
    badgeGlyph: '✓',
    progressColor: '#D8FF3E',
    subtitleColor: 'rgba(232, 255, 178, 0.86)',
    tiltBadge: true,
  },
  neutral: {
    borderColor: 'rgba(196, 172, 255, 0.34)',
    pillGradient: ['#3A1D7A', '#241152', '#170B38'],
    badgeBg: 'rgba(255, 255, 255, 0.16)',
    badgeFg: colors.paper,
    badgeGlyph: '•',
    progressColor: 'rgba(196, 172, 255, 0.72)',
    subtitleColor: 'rgba(232, 222, 255, 0.80)',
    tiltBadge: false,
  },
};

function ToastPillVisual({
  item,
  interactive,
  reducedMotion,
  badgeAnimStyle,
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
}) {
  const tone = item.tone ?? 'gold';
  const visuals = TONE_VISUALS[tone];
  const [barWidth, setBarWidth] = useState(0);
  const drain = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (!interactive || reducedMotion || barWidth <= 0) return undefined;
    const duration = Math.max(400, item.durationMs ?? (item.actionLabel ? 3400 : 2200));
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
  }, [barWidth, drain, interactive, item.actionLabel, item.durationMs, item.id, reducedMotion]);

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

  return (
    <View style={styles.pillWrap}>
      <CachedOutsetShadow
        borderRadius={24}
        shadow={LIQUID_SHADOWS.darkOutset}
        padTop={10}
        padX={16}
        padBottom={20}
      />
      <View
        onLayout={interactive ? handlePillLayout : undefined}
        style={[styles.pill, { borderColor: visuals.borderColor }]}
      >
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
            tone === 'rose' && styles.badgeRoseBorder,
            badgeAnimStyle,
          ]}
        >
          <Text style={[styles.badgeText, { color: visuals.badgeFg }]}>{visuals.badgeGlyph}</Text>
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
            style={({ pressed }) => [styles.actionBtn, pressed && styles.pressed]}
          >
            <Text style={styles.actionText}>{item.actionLabel}</Text>
          </Pressable>
        ) : null}

        {interactive && !reducedMotion && barWidth > 0 ? (
          <View pointerEvents="none" style={styles.progressTrack}>
            <Animated.View style={[styles.progressFill, barStyle]} />
          </View>
        ) : null}
      </View>
    </View>
  );
}

function EnteringToastLayer({
  item,
  reducedMotion,
}: {
  item: ActionToastState;
  reducedMotion: boolean;
}) {
  const enter = useRef(new Animated.Value(reducedMotion ? 1 : 0)).current;
  const badgePop = useRef(new Animated.Value(reducedMotion ? 1 : 0)).current;
  const tiltBadge = TONE_VISUALS[item.tone ?? 'gold'].tiltBadge;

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
      accessibilityLiveRegion="polite"
      style={[styles.layer, styles.frontLayer, cardStyle]}
    >
      <ToastPillVisual
        item={item}
        interactive
        reducedMotion={reducedMotion}
        badgeAnimStyle={badgeAnimStyle}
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
 * Stacked depth-swap floating toast:
 * - First toast glides cleanly up with a popping tone medallion and GPU countdown bar.
 * - When a new toast arrives while another is visible (e.g. rapid Favorite <-> Remove
 *   or tapping Undo), the old toast tucks smoothly upward & into depth while the new
 *   toast springs freshly from below — zero flicker, zero width jump, zero backlog queue.
 * - Natural auto-dismiss tucks gracefully downward and unmounts cleanly.
 */
export const ActionToast = memo(function ActionToast({ toast, bottomOffset = 20 }: Props) {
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

  return (
    <View
      pointerEvents="box-none"
      style={[styles.overlay, { bottom: bottomOffset }]}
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
          />
        ) : null}
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    left: 16,
    right: 16,
    alignItems: 'center',
    zIndex: 60,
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
    alignItems: 'center',
    justifyContent: 'center',
    maxWidth: '100%',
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
    maxWidth: 420,
    position: 'relative',
  },
  pill: {
    minHeight: 50,
    borderRadius: 24,
    borderWidth: 1.25,
    backgroundColor: '#231347',
    paddingLeft: 10,
    paddingRight: 14,
    paddingTop: 8,
    paddingBottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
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
  badgeRoseBorder: {
    borderWidth: 1,
    borderColor: 'rgba(255, 158, 176, 0.45)',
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
