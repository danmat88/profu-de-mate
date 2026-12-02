import { memo, useMemo } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';

/**
 * Curated flagship 3D Liquid-Glass shadow & pillow-relief tokens shared across
 * Splash, Home, TabBar, and every screen in the app so surfaces share identical
 * optical light direction (warm top specular rim + soft tinted bottom cushion).
 */
export const LIQUID_SHADOWS = {
  // Primary light porcelain cards & panels (single-pass outset shadows halve Frame-0 GPU blur cost)
  cardOutset: '0 6px 12px -2px rgba(58, 18, 168, 0.16)',
  cardInset: 'inset 0 2.5px 5px rgba(255, 255, 255, 0.98), inset 0 -5px 10px rgba(108, 66, 216, 0.12)',
  cardOutsetSoft: '0 4px 9px -2px rgba(58, 18, 168, 0.12)',
  cardInsetSoft: 'inset 0 2px 4px rgba(255, 255, 255, 0.98), inset 0 -3.5px 7px rgba(108, 66, 216, 0.10)',

  // Tinted pastel cards
  violetOutset: '0 6px 12px -2px rgba(68, 18, 192, 0.30)',
  violetInset: 'inset 0 2.5px 5px rgba(255, 255, 255, 0.42), inset 0 -5px 10px rgba(22, 4, 76, 0.34)',
  limeOutset: '0 5px 10px -2px rgba(108, 152, 0, 0.34)',
  limeInset: 'inset 0 3px 5.5px rgba(255, 255, 236, 0.86), inset 0 -5px 9px rgba(80, 116, 0, 0.32)',
  goldOutset: '0 5px 10px -2px rgba(186, 118, 0, 0.32)',
  goldInset: 'inset 0 3px 5px rgba(255, 252, 232, 0.88), inset 0 -5px 9px rgba(162, 92, 0, 0.28)',
  goldSoftOutset: '0 5px 10px -2px rgba(180, 114, 0, 0.18)',
  goldSoftInset: 'inset 0 2.5px 4.5px rgba(255, 255, 255, 0.98), inset 0 -4.5px 8px rgba(212, 144, 0, 0.18)',
  cyanOutset: '0 5px 10px -2px rgba(11, 130, 158, 0.28)',
  cyanInset: 'inset 0 2.5px 5px rgba(255, 255, 255, 0.68), inset 0 -4.5px 8px rgba(10, 122, 152, 0.26)',
  cyanSoftOutset: '0 4px 8px -2px rgba(11, 130, 158, 0.18)',
  cyanSoftInset: 'inset 0 2.5px 4px rgba(255, 255, 255, 0.98), inset 0 -4px 7px rgba(14, 146, 178, 0.17)',
  mintOutset: '0 5px 10px -2px rgba(12, 126, 96, 0.26)',
  mintSoftOutset: '0 5px 10px -2px rgba(12, 126, 96, 0.17)',
  mintSoftInset: 'inset 0 2.5px 4.5px rgba(255, 255, 255, 0.98), inset 0 -4.5px 8px rgba(14, 166, 127, 0.16)',
  peachOutset: '0 5px 10px -2px rgba(186, 62, 34, 0.28)',
  peachInset: 'inset 0 2.5px 5px rgba(255, 248, 242, 0.56), inset 0 -4.5px 8px rgba(154, 42, 18, 0.28)',
  peachSoftOutset: '0 5px 10px -2px rgba(186, 72, 46, 0.17)',
  peachSoftInset: 'inset 0 2.5px 4.5px rgba(255, 255, 255, 0.98), inset 0 -4.5px 8px rgba(212, 96, 68, 0.16)',
  roseSoftOutset: '0 5px 10px -2px rgba(192, 28, 86, 0.18)',
  roseSoftInset: 'inset 0 2.5px 4.5px rgba(255, 255, 255, 0.98), inset 0 -4.5px 8px rgba(214, 34, 92, 0.16)',
  darkOutset: '0 6px 12px -2px rgba(12, 5, 38, 0.38)',
  darkInset: 'inset 0 2px 4px rgba(255, 255, 255, 0.22), inset 0 -4px 8px rgba(6, 2, 24, 0.42)',

  // Interactive pills, icon orbs, canopy glass badges, recessed tracks
  canopyGlassOutset: '0 4px 8px -1px rgba(20, 4, 66, 0.28)',
  canopyGlassInset: 'inset 0 2px 4px rgba(255, 255, 255, 0.46), inset 0 -3px 5px rgba(22, 5, 72, 0.26)',
  canopyArchInset: 'inset 0 2px 5px rgba(255, 255, 255, 0.24), inset 0 -7px 14px rgba(14, 3, 56, 0.38)',
  canopyArchOutset: '0 10px 20px -5px rgba(38, 10, 118, 0.28)',
  canopyHeroGlassOutset: '0 6px 14px -3px rgba(16, 4, 62, 0.28)',
  canopyHeroGlassInset: 'inset 0 2px 4px rgba(255, 255, 255, 0.34), inset 0 -4px 8px rgba(18, 4, 68, 0.24)',
  mascotStageSurface: '0 6px 14px -3px rgba(18, 4, 66, 0.28), inset 0 2.5px 5px rgba(255, 255, 255, 0.42), inset 0 -4px 8px rgba(20, 4, 72, 0.28)',
  goldOrbBadge: '0 2px 5px rgba(140, 82, 0, 0.32), inset 0 1.5px 2.5px rgba(255, 255, 240, 0.94), inset 0 -2px 3.5px rgba(176, 102, 0, 0.34)',
  orbSurface: '0 3px 6px -1px rgba(58, 18, 168, 0.14), inset 0 2px 3px rgba(255, 255, 255, 1), inset 0 -3px 5px rgba(108, 66, 216, 0.13)',
  orbGoldSurface: '0 3px 6px -1px rgba(181, 116, 0, 0.16), inset 0 2px 3px rgba(255, 255, 255, 1), inset 0 -3px 5px rgba(212, 144, 0, 0.16)',
  orbCyanSurface: '0 3px 6px -1px rgba(11, 128, 156, 0.14), inset 0 2px 3px rgba(255, 255, 255, 1), inset 0 -3px 5px rgba(14, 146, 178, 0.14)',
  orbMintSurface: '0 3px 6px -1px rgba(12, 125, 96, 0.15), inset 0 2px 3px rgba(255, 255, 255, 1), inset 0 -3px 5px rgba(14, 166, 127, 0.14)',
  orbRoseSurface: '0 3px 6px -1px rgba(196, 31, 88, 0.15), inset 0 2px 3px rgba(255, 255, 255, 1), inset 0 -3px 5px rgba(214, 34, 92, 0.15)',
  chipSurface: '0 2px 5px -1px rgba(72, 26, 184, 0.11), inset 0 1.5px 2.5px rgba(255, 255, 255, 0.98), inset 0 -2px 3.5px rgba(114, 62, 232, 0.11)',
  pillActiveViolet: '0 3px 7px -1px rgba(68, 18, 192, 0.28), inset 0 1.5px 2.5px rgba(255, 255, 255, 0.36), inset 0 -2px 4px rgba(24, 4, 82, 0.26)',
  trackOutset: '0 5px 10px -2px rgba(56, 18, 160, 0.16)',
  trackRecess: 'inset 0 2.5px 6px rgba(66, 22, 178, 0.13), inset 0 -2px 4px rgba(255, 255, 255, 0.94)',
  sheetInset: 'inset 0 3px 6px rgba(255, 255, 255, 0.96), inset 0 -2px 4px rgba(82, 24, 210, 0.06)',
} as const;

type OutsetProps = {
  borderRadius: number;
  shadow: string;
  topFlat?: boolean;
  padTop?: number;
  padX?: number;
  padBottom?: number;
  zIndex?: number;
};

type InsetProps = {
  borderRadius: number;
  shadow: string;
  topFlat?: boolean;
  bottomFlat?: boolean;
  zIndex?: number;
};

type SurfaceProps = {
  borderRadius: number;
  backgroundColor: string;
  shadow: string;
  padTop?: number;
  padX?: number;
  padBottom?: number;
  borderWidth?: number;
  borderColor?: string;
  zIndex?: number;
};

type ShadowBleed = { top: number; x: number; bottom: number };

const shadowBleedCache = new Map<string, ShadowBleed>();

/**
 * Computes minimum HWUI texture expansion for all non-inset CSS boxShadow
 * layers so Android Skia Gaussian BlurMaskFilter always fades cleanly to
 * alpha 0 without hard-clipping at the renderToHardwareTextureAndroid bounds.
 */
export function computeShadowBleed(shadow: string): ShadowBleed {
  const cached = shadowBleedCache.get(shadow);
  if (cached) return cached;

  let top = 0;
  let x = 0;
  let bottom = 0;

  const layers: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < shadow.length; i += 1) {
    const ch = shadow[i];
    if (ch === '(') depth += 1;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    else if (ch === ',' && depth === 0) {
      layers.push(shadow.slice(start, i));
      start = i + 1;
    }
  }
  layers.push(shadow.slice(start));

  for (const rawLayer of layers) {
    const layer = rawLayer.trim();
    if (!layer || /\binset\b/i.test(layer)) continue;
    const withoutFuncs = layer.replace(/[a-z]+\([^)]*\)/gi, ' ');
    const matches = withoutFuncs.match(/-?\d+(?:\.\d+)?(?:px)?/g);
    if (!matches || matches.length < 2) continue;
    const offsetX = Number.parseFloat(matches[0]) || 0;
    const offsetY = Number.parseFloat(matches[1]) || 0;
    const blur = matches.length >= 3 ? Math.max(0, Number.parseFloat(matches[2]) || 0) : 0;
    const spread = matches.length >= 4 ? Number.parseFloat(matches[3]) || 0 : 0;

    // Skia 3-sigma Gaussian tail reaches ~0 alpha at 1.6x blur + positive spread + 2px AA safety.
    const extent = Math.ceil(blur * 1.6) + Math.max(0, Math.ceil(spread)) + 2;
    top = Math.max(top, Math.max(0, extent - Math.floor(offsetY)));
    bottom = Math.max(bottom, Math.max(0, extent + Math.ceil(offsetY)));
    x = Math.max(x, Math.max(0, extent + Math.ceil(Math.abs(offsetX))));
  }

  const result = { top, x, bottom };
  shadowBleedCache.set(shadow, result);
  return result;
}

/**
 * Static, zero-child GPU-cached outset boxShadow layer.
 *
 * On Android HWUI, OutsetBoxShadowDrawable runs a Gaussian BlurMaskFilter on
 * every composite frame unless rasterized into a hardware texture layer. Because
 * this leaf expands outside the target bounds by at least the full Gaussian blur
 * bleed and holds zero animated children, Android bakes the soft blur ONCE on
 * mount and draws a single 0.01ms textured quad at 60/120fps thereafter.
 */
export const CachedOutsetShadow = memo(function CachedOutsetShadow({
  borderRadius,
  shadow,
  topFlat = false,
  padTop = 12,
  padX = 16,
  padBottom = 22,
  zIndex = 0,
}: OutsetProps) {
  const bleed = computeShadowBleed(shadow);
  const safeTop = topFlat ? padTop : Math.max(padTop, bleed.top);
  const safeX = topFlat && padX === 0 ? 0 : Math.max(padX, bleed.x);
  const safeBottom = Math.max(padBottom, bleed.bottom);

  const outerStyle = useMemo<ViewStyle>(() => ({
    position: 'absolute',
    top: -safeTop,
    left: -safeX,
    right: -safeX,
    bottom: -safeBottom,
    paddingTop: safeTop,
    paddingHorizontal: safeX,
    paddingBottom: safeBottom,
    zIndex,
  }), [safeBottom, safeTop, safeX, zIndex]);

  const innerStyle = useMemo<ViewStyle>(() => ({
    flex: 1,
    ...(topFlat
      ? {
          borderTopLeftRadius: 0,
          borderTopRightRadius: 0,
          borderBottomLeftRadius: borderRadius,
          borderBottomRightRadius: borderRadius,
        }
      : { borderRadius }),
    boxShadow: shadow,
  }), [borderRadius, shadow, topFlat]);

  return (
    <View
      pointerEvents="none"
      collapsable={false}
      renderToHardwareTextureAndroid
      style={outerStyle}
    >
      <View style={innerStyle} />
    </View>
  );
});

/**
 * Static, zero-child GPU-cached inset boxShadow overlay for curved 3D pillow
 * dome lighting and cushion shading over LinearGradient or backdrop cards.
 */
export const CachedInsetRelief = memo(function CachedInsetRelief({
  borderRadius,
  shadow,
  topFlat = false,
  bottomFlat = false,
  zIndex = 0,
}: InsetProps) {
  const style = useMemo<ViewStyle>(() => ({
    ...(topFlat
      ? {
          borderTopLeftRadius: 0,
          borderTopRightRadius: 0,
          borderBottomLeftRadius: borderRadius,
          borderBottomRightRadius: borderRadius,
        }
      : bottomFlat
        ? {
            borderTopLeftRadius: borderRadius,
            borderTopRightRadius: borderRadius,
            borderBottomLeftRadius: 0,
            borderBottomRightRadius: 0,
          }
        : { borderRadius }),
    boxShadow: shadow,
    zIndex,
  }), [borderRadius, bottomFlat, shadow, topFlat, zIndex]);

  return (
    <View
      pointerEvents="none"
      collapsable={false}
      renderToHardwareTextureAndroid
      style={[StyleSheet.absoluteFill, style]}
    />
  );
});

/**
 * Static, zero-child GPU-cached 3D sculpted surface combining solid background,
 * soft outset drop shadow, and curved inset pillow relief in a single texture
 * baked once on mount — ideal for chips, micro-pills, and icon plates.
 */
export const CachedSurface = memo(function CachedSurface({
  borderRadius,
  backgroundColor,
  shadow,
  padTop = 8,
  padX = 10,
  padBottom = 14,
  borderWidth,
  borderColor,
  zIndex = 0,
}: SurfaceProps) {
  const bleed = computeShadowBleed(shadow);
  const safeTop = Math.max(padTop, bleed.top);
  const safeX = Math.max(padX, bleed.x);
  const safeBottom = Math.max(padBottom, bleed.bottom);

  const outerStyle = useMemo<ViewStyle>(() => ({
    position: 'absolute',
    top: -safeTop,
    left: -safeX,
    right: -safeX,
    bottom: -safeBottom,
    paddingTop: safeTop,
    paddingHorizontal: safeX,
    paddingBottom: safeBottom,
    zIndex,
  }), [safeBottom, safeTop, safeX, zIndex]);

  const innerStyle = useMemo<ViewStyle>(() => ({
    flex: 1,
    borderRadius,
    backgroundColor,
    borderWidth,
    borderColor,
    boxShadow: shadow,
  }), [backgroundColor, borderColor, borderRadius, borderWidth, shadow]);

  return (
    <View
      pointerEvents="none"
      collapsable={false}
      renderToHardwareTextureAndroid
      style={outerStyle}
    >
      <View style={innerStyle} />
    </View>
  );
});
