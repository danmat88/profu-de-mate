import { memo } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

export type SpotlightAuraTone = 'violet' | 'lime' | 'peach' | 'rose' | 'cyan' | 'dark' | 'onViolet';

const PALETTES: Record<
  SpotlightAuraTone,
  { outer: string; mid: string; inner: string; core: string }
> = {
  violet: {
    outer: 'rgba(104, 46, 240, 0.05)',
    mid: 'rgba(104, 46, 240, 0.09)',
    inner: 'rgba(255, 255, 255, 0.34)',
    core: 'rgba(255, 255, 255, 0.54)',
  },
  lime: {
    outer: 'rgba(216, 255, 62, 0.09)',
    mid: 'rgba(216, 255, 62, 0.16)',
    inner: 'rgba(255, 255, 255, 0.36)',
    core: 'rgba(255, 255, 255, 0.58)',
  },
  peach: {
    outer: 'rgba(255, 132, 92, 0.07)',
    mid: 'rgba(255, 132, 92, 0.13)',
    inner: 'rgba(255, 255, 255, 0.34)',
    core: 'rgba(255, 255, 255, 0.56)',
  },
  rose: {
    outer: 'rgba(235, 64, 118, 0.07)',
    mid: 'rgba(235, 64, 118, 0.12)',
    inner: 'rgba(255, 255, 255, 0.34)',
    core: 'rgba(255, 255, 255, 0.54)',
  },
  cyan: {
    outer: 'rgba(54, 214, 232, 0.07)',
    mid: 'rgba(54, 214, 232, 0.13)',
    inner: 'rgba(255, 255, 255, 0.36)',
    core: 'rgba(255, 255, 255, 0.58)',
  },
  dark: {
    outer: 'rgba(54, 214, 232, 0.06)',
    mid: 'rgba(148, 92, 255, 0.12)',
    inner: 'rgba(148, 92, 255, 0.16)',
    core: 'rgba(255, 255, 255, 0.14)',
  },
  onViolet: {
    outer: 'rgba(216, 255, 62, 0.06)',
    mid: 'rgba(216, 255, 62, 0.10)',
    inner: 'rgba(255, 255, 255, 0.14)',
    core: 'rgba(255, 255, 255, 0.22)',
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
 * Pure-GPU soft concentric studio spotlight halo — zero SVG software bitmap
 * allocation on Frame 0 and zero per-frame animation overhead.
 */
export const SpotlightAura = memo(function SpotlightAura({
  size,
  tone = 'violet',
  style,
}: Props) {
  const palette = PALETTES[tone];
  const haloSize = Math.round(size * 1.42);
  const midSize = Math.round(haloSize * 0.78);
  const innerSize = Math.round(haloSize * 0.56);
  const coreSize = Math.round(haloSize * 0.36);

  return (
    <View
      pointerEvents="none"
      style={[
        styles.center,
        { width: haloSize, height: haloSize },
        style,
      ]}
    >
      <View
        style={[
          styles.disc,
          { width: haloSize, height: haloSize, backgroundColor: palette.outer },
        ]}
      />
      <View
        style={[
          styles.disc,
          { width: midSize, height: midSize, backgroundColor: palette.mid },
        ]}
      />
      <View
        style={[
          styles.disc,
          { width: innerSize, height: innerSize, backgroundColor: palette.inner },
        ]}
      />
      <View
        style={[
          styles.disc,
          { width: coreSize, height: coreSize, backgroundColor: palette.core },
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
  disc: {
    position: 'absolute',
    borderRadius: 999,
  },
});
