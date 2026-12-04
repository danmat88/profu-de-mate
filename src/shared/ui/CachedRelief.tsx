import { memo, useMemo } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';

/**
 * Curated flagship 3D Liquid-Glass shadow & pillow-relief tokens shared across
 * Splash, Home, TabBar, and every screen in the app so surfaces share identical
 * optical light direction (warm top specular rim + soft tinted bottom cushion).
 */
export const LIQUID_SHADOWS = {
  // Primary porcelain cards & panels (crisp neutral-indigo elevation without muddy purple haze)
  cardOutset: '0 7px 14px -3px rgba(20, 12, 58, 0.12)',
  cardInset: 'inset 0 1.5px 3px rgba(255, 255, 255, 0.96), inset 0 -3px 6px rgba(34, 18, 92, 0.05)',
  cardOutsetSoft: '0 4px 10px -2px rgba(20, 12, 58, 0.08)',
  cardInsetSoft: 'inset 0 1.5px 2.5px rgba(255, 255, 255, 0.96), inset 0 -2px 4px rgba(34, 18, 92, 0.04)',

  // Accent & tinted cards
  violetOutset: '0 6px 13px -2px rgba(56, 16, 172, 0.28)',
  violetInset: 'inset 0 2px 4px rgba(255, 255, 255, 0.36), inset 0 -4px 8px rgba(18, 4, 64, 0.30)',
  limeOutset: '0 6px 11px -2px rgba(178, 108, 0, 0.30)',
  limeInset: 'inset 0 2.5px 4.5px rgba(255, 252, 232, 0.84), inset 0 -4px 8px rgba(168, 92, 0, 0.28)',
  goldOutset: '0 6px 11px -2px rgba(178, 108, 0, 0.30)',
  goldInset: 'inset 0 2.5px 4.5px rgba(255, 252, 232, 0.84), inset 0 -4px 8px rgba(168, 92, 0, 0.28)',
  goldSoftOutset: '0 4px 10px -2px rgba(164, 100, 0, 0.12)',
  goldSoftInset: 'inset 0 1.5px 3px rgba(255, 255, 255, 0.98), inset 0 -3px 6px rgba(196, 130, 0, 0.09)',
  cyanOutset: '0 5px 10px -2px rgba(11, 114, 138, 0.24)',
  cyanInset: 'inset 0 2px 4px rgba(255, 255, 255, 0.60), inset 0 -4px 7px rgba(10, 104, 130, 0.22)',
  cyanSoftOutset: '0 4px 9px -2px rgba(14, 112, 136, 0.11)',
  cyanSoftInset: 'inset 0 1.5px 3px rgba(255, 255, 255, 0.98), inset 0 -3px 6px rgba(14, 128, 152, 0.08)',
  mintOutset: '0 5px 10px -2px rgba(11, 122, 84, 0.24)',
  mintSoftOutset: '0 4px 9px -2px rgba(11, 122, 84, 0.11)',
  mintSoftInset: 'inset 0 1.5px 3px rgba(255, 255, 255, 0.98), inset 0 -3px 6px rgba(14, 148, 104, 0.08)',
  peachOutset: '0 5px 10px -2px rgba(168, 50, 27, 0.24)',
  peachInset: 'inset 0 2px 4px rgba(255, 248, 242, 0.50), inset 0 -4px 7px rgba(140, 36, 16, 0.24)',
  peachSoftOutset: '0 4px 9px -2px rgba(168, 56, 36, 0.11)',
  peachSoftInset: 'inset 0 1.5px 3px rgba(255, 255, 255, 0.98), inset 0 -3px 6px rgba(196, 84, 56, 0.08)',
  roseSoftOutset: '0 4px 9px -2px rgba(176, 26, 76, 0.12)',
  roseSoftInset: 'inset 0 1.5px 3px rgba(255, 255, 255, 0.98), inset 0 -3px 6px rgba(196, 30, 84, 0.08)',
  darkOutset: '0 7px 14px -2px rgba(12, 6, 36, 0.34)',
  darkInset: 'inset 0 1.5px 3px rgba(255, 255, 255, 0.18), inset 0 -3px 7px rgba(6, 2, 22, 0.36)',

  // Interactive pills, icon orbs, canopy glass badges, recessed tracks
  canopyGlassOutset: '0 4px 8px -1px rgba(14, 4, 52, 0.24)',
  canopyGlassInset: 'inset 0 1.5px 3px rgba(255, 255, 255, 0.36), inset 0 -2px 4px rgba(16, 4, 58, 0.22)',
  canopyArchInset: 'inset 0 1.5px 3px rgba(255, 255, 255, 0.16), inset 0 -6px 12px rgba(12, 3, 48, 0.30)',
  canopyArchOutset: '0 10px 22px -6px rgba(26, 8, 92, 0.26)',
  canopyHeroGlassOutset: '0 6px 14px -3px rgba(14, 4, 54, 0.24)',
  canopyHeroGlassInset: 'inset 0 1.5px 3px rgba(255, 255, 255, 0.28), inset 0 -3px 6px rgba(14, 4, 54, 0.20)',
  mascotStageSurface: '0 6px 14px -3px rgba(14, 4, 54, 0.22), inset 0 2px 4px rgba(255, 255, 255, 0.34), inset 0 -3px 6px rgba(16, 4, 58, 0.22)',
  goldOrbBadge: '0 2px 5px rgba(140, 82, 0, 0.28), inset 0 1.5px 2.5px rgba(255, 255, 240, 0.90), inset 0 -2px 3.5px rgba(176, 102, 0, 0.28)',
  orbSurface: '0 3px 6px -1px rgba(20, 12, 58, 0.10), inset 0 1.5px 2.5px rgba(255, 255, 255, 1), inset 0 -2px 4px rgba(48, 28, 120, 0.06)',
  orbGoldSurface: '0 3px 6px -1px rgba(168, 104, 0, 0.12), inset 0 1.5px 2.5px rgba(255, 255, 255, 1), inset 0 -2px 4px rgba(196, 130, 0, 0.08)',
  orbCyanSurface: '0 3px 6px -1px rgba(11, 114, 138, 0.11), inset 0 1.5px 2.5px rgba(255, 255, 255, 1), inset 0 -2px 4px rgba(14, 132, 158, 0.08)',
  orbMintSurface: '0 3px 6px -1px rgba(11, 122, 84, 0.11), inset 0 1.5px 2.5px rgba(255, 255, 255, 1), inset 0 -2px 4px rgba(14, 148, 104, 0.08)',
  orbRoseSurface: '0 3px 6px -1px rgba(176, 26, 76, 0.11), inset 0 1.5px 2.5px rgba(255, 255, 255, 1), inset 0 -2px 4px rgba(196, 30, 84, 0.08)',
  chipSurface: '0 2px 5px -1px rgba(24, 14, 68, 0.08), inset 0 1.5px 2px rgba(255, 255, 255, 0.98), inset 0 -1.5px 3px rgba(56, 32, 140, 0.06)',
  pillActiveViolet: '0 3px 7px -1px rgba(56, 16, 172, 0.24), inset 0 1.5px 2.5px rgba(255, 255, 255, 0.32), inset 0 -2px 4px rgba(22, 4, 72, 0.22)',
  trackOutset: '0 5px 10px -2px rgba(20, 12, 58, 0.10)',
  trackRecess: 'inset 0 2px 5px rgba(34, 18, 92, 0.08), inset 0 -1.5px 3px rgba(255, 255, 255, 0.94)',
  sheetInset: 'inset 0 2px 5px rgba(255, 255, 255, 0.96), inset 0 -2px 4px rgba(34, 18, 92, 0.04)',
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
