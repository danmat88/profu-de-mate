import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useMemo, useRef } from 'react';
import { Animated, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { SILKY_EASE_OUT } from '../motion/nativeMotion';
import { colors, fonts, radii } from '../theme';
import { CachedInsetRelief, CachedOutsetShadow, LIQUID_SHADOWS } from './CachedRelief';
import { PressableScale } from './PressableScale';
import { Text } from './Typography';

export type SpeechBubbleTone = 'paper' | 'limeSoft' | 'peachSoft' | 'roseSoft' | 'violetSoft';

const palettes: Record<SpeechBubbleTone, {
  gradient: readonly [string, string];
  border: string;
  outset: string;
  inset: string;
  accent: string;
}> = {
  paper: { gradient: ['#FFFFFF', '#FAF9FD'], border: '#E6E1F4', outset: LIQUID_SHADOWS.cardOutsetSoft, inset: LIQUID_SHADOWS.cardInsetSoft, accent: colors.violet },
  limeSoft: { gradient: ['#FFFDF6', '#FFF6DA'], border: '#F5E4B2', outset: LIQUID_SHADOWS.goldSoftOutset, inset: LIQUID_SHADOWS.goldSoftInset, accent: colors.goldRich },
  peachSoft: { gradient: ['#FFFBF9', '#FFF1EB'], border: '#F6DBD0', outset: LIQUID_SHADOWS.peachSoftOutset, inset: LIQUID_SHADOWS.peachSoftInset, accent: colors.peach },
  roseSoft: { gradient: ['#FFF8FA', '#FFE9EE'], border: '#F7CED8', outset: LIQUID_SHADOWS.roseSoftOutset, inset: LIQUID_SHADOWS.roseSoftInset, accent: colors.rose },
  violetSoft: { gradient: ['#FAF8FF', '#F0EAFF'], border: '#E1D7FA', outset: LIQUID_SHADOWS.cardOutsetSoft, inset: LIQUID_SHADOWS.cardInsetSoft, accent: colors.violet },
};

type Props = {
  title: string;
  body?: string;
  tone?: SpeechBubbleTone;
  tail?: 'left' | 'none';
  variant?: 'card' | 'sky';
  compact?: boolean;
  /** Change this key to trigger a subtle editorial settle when the copy updates. */
  messageKey?: string;
  /** Optional tap handler to cycle or dismiss messages directly from the card. */
  onPress?: () => void;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
};

/**
 * Companion copy component. In default card mode renders a tactile 3D studio
 * dialog card; in sky mode renders borderless high-contrast white editorial
 * typography over Home curved color canopy, surfacing a crisp alert pill only
 * on errors.
 */
export function SpeechBubble({
  title,
  body,
  tone = 'paper',
  variant = 'card',
  compact = false,
  messageKey,
  onPress,
  accessibilityLabel,
  style,
}: Props) {
  const reducedMotion = useReducedMotion();
  const copyOpacity = useRef(new Animated.Value(1)).current;
  const previousKey = useRef(messageKey);
  const { gradient, border, outset, inset, accent } = palettes[tone];
  const isSky = variant === 'sky';
  const isSkyError = isSky && tone === 'roseSoft';
  const cardMode = !isSky || isSkyError;
  const cardRadius = compact ? radii.md : 20;

  useEffect(() => {
    if (!messageKey || previousKey.current === messageKey) return undefined;
    previousKey.current = messageKey;
    if (reducedMotion) {
      copyOpacity.setValue(1);
      return undefined;
    }
    copyOpacity.stopAnimation();
    copyOpacity.setValue(0.72);
    const anim = Animated.timing(copyOpacity, {
      toValue: 1,
      duration: 170,
      easing: SILKY_EASE_OUT,
      useNativeDriver: true,
    });
    anim.start();
    return () => {
      anim.stop();
      copyOpacity.stopAnimation();
    };
  }, [copyOpacity, messageKey, reducedMotion]);

  const copyAnimatedStyle = useMemo(() => ({ opacity: copyOpacity }), [copyOpacity]);

  const cardInner = isSky && !isSkyError ? (
    <View style={[styles.skyCopy, compact && styles.skyCopyCompact]}>
      <Text
        maxFontSizeMultiplier={1.3}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.78}
        style={[styles.skyTitle, compact && styles.skyTitleCompact]}
      >
        {title}
      </Text>
      {body ? (
        <Text
          maxFontSizeMultiplier={1.3}
          numberOfLines={2}
          style={[styles.skyBody, compact && styles.skyBodyCompact]}
        >
          {body}
        </Text>
      ) : null}
    </View>
  ) : (
    <View style={styles.innerRow}>
      <View style={[styles.accentBar, { backgroundColor: accent }]} />
      <View style={styles.copy}>
        <Text
          maxFontSizeMultiplier={1.3}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.8}
          style={[styles.title, compact && styles.titleCompact, tone === 'roseSoft' && styles.titleError]}
        >
          {title}
        </Text>
        {body ? (
          <Text
            maxFontSizeMultiplier={1.3}
            style={[styles.body, compact && styles.bodyCompact, tone === 'roseSoft' && styles.bodyError]}
          >
            {body}
          </Text>
        ) : null}
      </View>
    </View>
  );

  // Borderless high-contrast typography directly over the dark Royal Hero canopy.
  if (!cardMode) {
    return (
      <View style={[styles.outer, style]}>
        {onPress ? (
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel={accessibilityLabel ?? (body ? `${title}. ${body}` : title)}
            pressedScale={0.985}
            onPress={onPress}
            contentStyle={styles.skyBarePress}
          >
            <Animated.View style={[styles.copyFade, copyAnimatedStyle]}>
              {cardInner}
            </Animated.View>
          </PressableScale>
        ) : (
          <Animated.View style={[styles.copyFade, copyAnimatedStyle]}>
            {cardInner}
          </Animated.View>
        )}
      </View>
    );
  }

  const shellStyle = [
    styles.card,
    compact && styles.cardCompact,
    { borderColor: border },
  ];

  const cardSurface = (
    <>
      <LinearGradient
        pointerEvents="none"
        colors={gradient}
        start={{ x: 0.5, y: 0 }}
        end={{ x: 0.5, y: 1 }}
        style={styles.fill}
      />
      <CachedInsetRelief borderRadius={Math.max(4, cardRadius - 1)} shadow={inset} zIndex={1} />
    </>
  );

  const shadowBackdrop = (
    <CachedOutsetShadow
      borderRadius={cardRadius}
      shadow={outset}
      padTop={8}
      padX={14}
      padBottom={18}
    />
  );

  return (
    <View style={[styles.outer, style]}>
      {onPress ? (
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel={accessibilityLabel ?? (body ? `${title}. ${body}` : title)}
          pressedScale={0.982}
          onPress={onPress}
          backdrop={shadowBackdrop}
          contentStyle={shellStyle}
        >
          {cardSurface}
          <Animated.View style={[styles.copyFade, copyAnimatedStyle]}>
            {cardInner}
          </Animated.View>
        </PressableScale>
      ) : (
        <>
          {shadowBackdrop}
          <View style={shellStyle}>
            {cardSurface}
            <Animated.View style={[styles.copyFade, copyAnimatedStyle]}>
              {cardInner}
            </Animated.View>
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  outer: { width: '100%', minWidth: 0, position: 'relative' },
  copyFade: { width: '100%', minWidth: 0, zIndex: 2 },
  fill: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  card: {
    borderRadius: 20,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
    overflow: 'hidden',
    position: 'relative',
    zIndex: 1,
  },
  cardCompact: {
    borderRadius: radii.md,
    paddingHorizontal: 11,
    paddingVertical: 7,
  },
  skyBarePress: {
    width: '100%',
    minWidth: 0,
  },
  skyCopy: {
    minWidth: 0,
    alignItems: 'flex-start',
    paddingVertical: 2,
    paddingRight: 4,
    zIndex: 2,
  },
  skyCopyCompact: {
    paddingVertical: 0,
  },
  skyTitle: {
    fontFamily: fonts.display,
    color: '#FFFFFF',
    fontSize: 25,
    lineHeight: 29,
    letterSpacing: -0.45,
    textShadowColor: 'rgba(14, 4, 48, 0.34)',
    textShadowOffset: { width: 0, height: 1.5 },
    textShadowRadius: 4,
  },
  skyTitleCompact: {
    fontSize: 19,
    lineHeight: 22.5,
  },
  skyBody: {
    marginTop: 4,
    minHeight: 34,
    fontFamily: fonts.bodyMedium,
    color: 'rgba(242, 236, 255, 0.94)',
    fontSize: 13.5,
    lineHeight: 18,
    letterSpacing: -0.05,
  },
  skyBodyCompact: {
    marginTop: 2,
    minHeight: 16,
    fontSize: 12,
    lineHeight: 15.5,
  },
  innerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    zIndex: 2,
  },
  accentBar: {
    width: 3.5,
    alignSelf: 'stretch',
    minHeight: 28,
    borderRadius: radii.pill,
  },
  copy: {
    flex: 1,
    minWidth: 0,
  },
  title: {
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 17.5,
    lineHeight: 21,
  },
  titleCompact: {
    fontSize: 15,
    lineHeight: 19,
  },
  titleError: {
    color: colors.berryDeep,
  },
  body: {
    marginTop: 2,
    minHeight: 32,
    fontFamily: fonts.bodyMedium,
    color: colors.inkSoft,
    fontSize: 12.8,
    lineHeight: 16.5,
  },
  bodyCompact: {
    marginTop: 1,
    minHeight: 15,
    fontSize: 11.5,
    lineHeight: 15,
  },
  bodyError: {
    color: colors.ink,
  },
});
