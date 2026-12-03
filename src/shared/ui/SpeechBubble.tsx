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
  paper: { gradient: ['#FFFFFF', '#FBF8FF'], border: '#FFFFFF', outset: LIQUID_SHADOWS.cardOutsetSoft, inset: LIQUID_SHADOWS.cardInsetSoft, accent: colors.violet },
  limeSoft: { gradient: ['#FAFFE8', '#ECFFB9'], border: '#FFFFFF', outset: LIQUID_SHADOWS.mintSoftOutset, inset: LIQUID_SHADOWS.mintSoftInset, accent: colors.limeDeep },
  peachSoft: { gradient: ['#FFF9F6', '#FFEBE3'], border: '#FFFFFF', outset: LIQUID_SHADOWS.peachSoftOutset, inset: LIQUID_SHADOWS.peachSoftInset, accent: colors.peach },
  roseSoft: { gradient: ['#FFF6F8', '#FFE3EA'], border: '#FFFFFF', outset: LIQUID_SHADOWS.roseSoftOutset, inset: LIQUID_SHADOWS.roseSoftInset, accent: colors.rose },
  violetSoft: { gradient: ['#FAF7FF', '#EDE3FF'], border: '#FFFFFF', outset: LIQUID_SHADOWS.cardOutsetSoft, inset: LIQUID_SHADOWS.cardInset, accent: colors.violet },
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

  const skyDotColor = tone === 'peachSoft'
    ? '#FFD447'
    : tone === 'roseSoft'
      ? colors.rose
      : colors.lime;

  const skyGlassRadius = compact ? 16 : 20;

  const cardInner = isSky && !isSkyError ? (
    <View style={styles.skyCopy}>
      <View style={styles.skyTitleRow}>
        <View style={[styles.skyDotHalo, { backgroundColor: tone === 'peachSoft' ? 'rgba(255, 212, 71, 0.28)' : 'rgba(216, 255, 62, 0.26)' }]}>
          <View style={[styles.skyDot, { backgroundColor: skyDotColor }]} />
        </View>
        <Text
          maxFontSizeMultiplier={1.3}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.78}
          style={[styles.skyTitle, compact && styles.skyTitleCompact]}
        >
          {title}
        </Text>
      </View>
      {body ? (
        <Text
          maxFontSizeMultiplier={1.3}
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

  const shellStyle = !cardMode
    ? [styles.skyShell, compact && styles.skyShellCompact]
    : [
        styles.card,
        compact && styles.cardCompact,
        { borderColor: border },
      ];

  const cardSurface = cardMode ? (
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
  ) : (
    <>
      <LinearGradient
        pointerEvents="none"
        colors={['rgba(255, 255, 255, 0.28)', 'rgba(255, 255, 255, 0.10)']}
        start={{ x: 0.5, y: 0 }}
        end={{ x: 0.5, y: 1 }}
        style={styles.fill}
      />
      <CachedInsetRelief
        borderRadius={Math.max(4, skyGlassRadius - 1)}
        shadow={LIQUID_SHADOWS.canopyHeroGlassInset}
        zIndex={1}
      />
    </>
  );

  const shadowBackdrop = (
    <CachedOutsetShadow
      borderRadius={cardMode ? cardRadius : skyGlassRadius}
      shadow={cardMode ? outset : LIQUID_SHADOWS.canopyGlassOutset}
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
    borderWidth: 1.25,
    paddingHorizontal: 13,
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
  cardPressed: {
    opacity: 0.9,
    transform: [{ scale: 0.985 }],
  },
  skyShell: {
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.34)',
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
    paddingHorizontal: 12,
    paddingVertical: 7,
    overflow: 'hidden',
    position: 'relative',
    zIndex: 1,
  },
  skyShellCompact: {
    borderRadius: 16,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  skyCopy: {
    minWidth: 0,
    alignItems: 'flex-start',
    zIndex: 2,
  },
  skyTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    width: '100%',
  },
  skyDotHalo: {
    width: 15,
    height: 15,
    borderRadius: 7.5,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  skyDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    flexShrink: 0,
  },
  skyTitle: {
    flex: 1,
    minWidth: 0,
    fontFamily: fonts.display,
    color: colors.paper,
    fontSize: 21.5,
    lineHeight: 25,
    letterSpacing: -0.35,
    textShadowColor: 'rgba(20, 4, 62, 0.28)',
    textShadowOffset: { width: 0, height: 1.5 },
    textShadowRadius: 3,
  },
  skyTitleCompact: {
    fontSize: 16.5,
    lineHeight: 20,
  },
  skyBody: {
    marginTop: 2,
    minHeight: 26,
    fontFamily: fonts.bodyMedium,
    color: 'rgba(248, 243, 255, 0.94)',
    fontSize: 12.2,
    lineHeight: 15.5,
  },
  skyBodyCompact: {
    marginTop: 1.5,
    paddingLeft: 22,
    minHeight: 15,
    fontSize: 11,
    lineHeight: 14.5,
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
    fontSize: 12.5,
    lineHeight: 16,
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
