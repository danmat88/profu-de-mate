import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { colors, radii, typography } from '../theme';
import { CachedSurface, LIQUID_SHADOWS } from './CachedRelief';
import { Text } from './Typography';

export type ChipTone = 'lime' | 'peach' | 'gold' | 'violet' | 'violetSoft' | 'cyanSoft' | 'paper' | 'roseSoft';

const palettes: Record<ChipTone, { bg: string; fg: string; border: string; shadow: string }> = {
  lime: { bg: colors.lime, fg: colors.ink, border: 'rgba(255, 255, 255, 0.72)', shadow: LIQUID_SHADOWS.orbMintSurface },
  peach: { bg: colors.peach, fg: colors.ink, border: 'rgba(255, 255, 255, 0.64)', shadow: LIQUID_SHADOWS.orbRoseSurface },
  gold: { bg: colors.gold, fg: colors.ink, border: 'rgba(255, 255, 255, 0.74)', shadow: LIQUID_SHADOWS.orbGoldSurface },
  violet: { bg: colors.violet, fg: colors.paper, border: 'rgba(255, 255, 255, 0.32)', shadow: LIQUID_SHADOWS.pillActiveViolet },
  violetSoft: { bg: colors.violetSoft, fg: colors.violetDeep, border: 'rgba(255, 255, 255, 0.92)', shadow: LIQUID_SHADOWS.chipSurface },
  cyanSoft: { bg: colors.cyanSoft, fg: colors.cyanDeep, border: 'rgba(255, 255, 255, 0.92)', shadow: LIQUID_SHADOWS.orbCyanSurface },
  paper: { bg: colors.paper, fg: colors.ink, border: '#FFFFFF', shadow: LIQUID_SHADOWS.chipSurface },
  roseSoft: { bg: colors.roseSoft, fg: colors.berryDeep, border: 'rgba(255, 255, 255, 0.92)', shadow: LIQUID_SHADOWS.orbRoseSurface },
};

type Props = {
  label: string;
  tone?: ChipTone;
  leading?: ReactNode;
  tilt?: number;
  outlined?: boolean;
  style?: StyleProp<ViewStyle>;
};

/** Sculpted 3D Liquid-Glass studio pill badge matching LaunchSplash & Home pills (always >= 11sp). */
export function Chip({
  label,
  tone = 'lime',
  leading,
  outlined = true,
  style,
}: Props) {
  const palette = palettes[tone];
  return (
    <View
      collapsable={false}
      style={[styles.chip, style]}
    >
      <CachedSurface
        borderRadius={radii.pill}
        backgroundColor={palette.bg}
        shadow={palette.shadow}
        borderWidth={outlined ? 1.1 : 0}
        borderColor={palette.border}
        padTop={6}
        padX={9}
        padBottom={11}
      />
      {leading ? <View style={styles.frontLayer}>{leading}</View> : null}
      <Text
        maxFontSizeMultiplier={1.3}
        textBreakStrategy="simple"
        style={[styles.label, { color: palette.fg }]}
      >
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: radii.pill,
    position: 'relative',
  },
  frontLayer: {
    zIndex: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    ...typography.kicker,
    lineHeight: 15,
    paddingHorizontal: 1,
    includeFontPadding: false,
    zIndex: 2,
  },
});
