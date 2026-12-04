import { memo } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

export type SpotlightAuraTone = 'violet' | 'lime' | 'peach' | 'rose' | 'cyan' | 'dark' | 'onViolet';

const PALETTES: Record<
  SpotlightAuraTone,
  { fill: string; border: string }
> = {
  violet: {
    fill: 'rgba(98, 40, 240, 0.09)',
    border: 'rgba(98, 40, 240, 0.14)',
  },
  lime: {
    fill: 'rgba(255, 196, 46, 0.14)',
    border: 'rgba(255, 196, 46, 0.24)',
  },
  peach: {
    fill: 'rgba(240, 106, 74, 0.10)',
    border: 'rgba(240, 106, 74, 0.18)',
  },
  rose: {
    fill: 'rgba(230, 59, 90, 0.14)',
    border: 'rgba(255, 190, 204, 0.28)',
  },
  cyan: {
    fill: 'rgba(28, 168, 190, 0.10)',
    border: 'rgba(28, 168, 190, 0.18)',
  },
  dark: {
    fill: 'rgba(255, 255, 255, 0.10)',
    border: 'rgba(255, 224, 116, 0.22)',
  },
  onViolet: {
    fill: 'rgba(255, 255, 255, 0.13)',
    border: 'rgba(255, 255, 255, 0.24)',
  },
};

type Props = {
  size: number;
  tone?: SpotlightAuraTone;
  orbit?: boolean;
  active?: boolean;
  style?: StyleProp<ViewStyle>;
};

/**
 * Single clean translucent bubble behind the character artwork — zero layered
 * target rings, zero SVG bitmap cost, and crisp separation from the backdrop.
 */
export const SpotlightAura = memo(function SpotlightAura({
  size,
  tone = 'violet',
  style,
}: Props) {
  const palette = PALETTES[tone];
  const bubbleSize = Math.round(size * 0.92);

  return (
    <View
      pointerEvents="none"
      style={[
        styles.center,
        { width: bubbleSize, height: bubbleSize },
        style,
      ]}
    >
      <View
        style={[
          styles.bubble,
          {
            width: bubbleSize,
            height: bubbleSize,
            borderRadius: Math.round(bubbleSize / 2),
            backgroundColor: palette.fill,
            borderColor: palette.border,
          },
        ]}
      />
    </View>
  );
});

const styles = StyleSheet.create({
  center: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bubble: {
    borderWidth: 1,
  },
});
