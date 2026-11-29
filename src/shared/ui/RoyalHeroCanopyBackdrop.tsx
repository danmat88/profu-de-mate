import { LinearGradient } from 'expo-linear-gradient';
import { memo, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { CachedInsetRelief, LIQUID_SHADOWS } from './CachedRelief';

export const ROYAL_HERO_GRADIENT = ['#9B58FF', '#732CF4', '#5218D2', '#3B0EA4'] as const;
export const CHECK_HERO_GRADIENT = ['#FF7B62', '#E53574', '#B5175B', '#7C0E46'] as const;

function hexToRgba(hex: string, alpha: number): string {
  const cleaned = hex.replace('#', '').trim();
  if (cleaned.length !== 6) return `rgba(255, 255, 255, ${alpha})`;
  const r = Number.parseInt(cleaned.slice(0, 2), 16);
  const g = Number.parseInt(cleaned.slice(2, 4), 16);
  const b = Number.parseInt(cleaned.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) {
    return `rgba(255, 255, 255, ${alpha})`;
  }
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

type Props = {
  /** Optional explicit width/height for pixel-locked canopies (Splash, Onboarding, Home). Omit to auto-fill any dynamic canopy. */
  width?: number;
  height?: number;
  /** Optional custom gradient stops when a screen has its own signature mood (StudyHub, Notebook, Paywall Max, etc.). */
  colors?: readonly [string, string, ...string[]];
  /** Render the gradient layer (set false when parent animates its own cross-fading gradients). */
  showGradient?: boolean;
  /** Subtle corner atmospheric light tint matching the studio lighting palette. */
  topLeftAccent?: string;
  bottomRightAccent?: string;
  /** Optional center spotlight coordinates (used by LaunchSplash behind the owl). */
  spotlightCenterY?: number;
  /** Render subtle optical star glints across the canopy. */
  showGrid?: boolean;
  /** Bottom corner radius of the curved canopy arch for the sculpted 3D Liquid-Glass rim. */
  rimRadius?: number;
  /** Render the 3D Liquid-Glass inner arch bevel along the curved bottom edge (set false on inner layers of a retracting full-screen curtain). */
  showRim?: boolean;
};

/**
 * Unified 3D Liquid-Glass Royal-Violet Hero Canopy backdrop shared identically
 * across LaunchSplash's retracting curtain, WelcomeOnboardingScreen, HomeSurface,
 * and every hero canopy across the app.
 *
 * Rendered with pure GPU LinearGradient shaders + native Views (zero full-canopy
 * SVG software bitmap allocation on Android Frame 0) for instant, jank-free
 * screen transitions.
 */
export const RoyalHeroCanopyBackdrop = memo(function RoyalHeroCanopyBackdrop({
  width,
  height,
  colors = ROYAL_HERO_GRADIENT,
  showGradient = true,
  topLeftAccent = '#43D6E6',
  bottomRightAccent = '#D8FF3E',
  spotlightCenterY,
  showGrid = true,
  rimRadius = 28,
  showRim = true,
}: Props) {
  const safeWidth = Math.max(1, Math.round(width ?? 360));
  const safeHeight = Math.max(1, Math.round(height ?? 220));
  const tall = safeHeight > 420;

  const topLeftColors = useMemo(
    () => [hexToRgba(topLeftAccent, 0.30), hexToRgba(topLeftAccent, 0.08), hexToRgba(topLeftAccent, 0)] as const,
    [topLeftAccent],
  );
  const bottomRightColors = useMemo(
    () => [hexToRgba(bottomRightAccent, 0.25), hexToRgba(bottomRightAccent, 0.06), hexToRgba(bottomRightAccent, 0)] as const,
    [bottomRightAccent],
  );

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {showGradient ? (
        <LinearGradient
          colors={colors}
          start={{ x: 0.08, y: 0 }}
          end={{ x: 0.92, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
      ) : null}

      {/* Top skylight bloom */}
      <LinearGradient
        colors={['rgba(244, 235, 255, 0.24)', 'rgba(184, 140, 255, 0.08)', 'rgba(115, 44, 244, 0)']}
        locations={[0, 0.44, 0.85]}
        start={{ x: 0.5, y: 0 }}
        end={{ x: 0.5, y: 0.88 }}
        style={StyleSheet.absoluteFill}
      />

      {/* Top-left atmospheric accent */}
      <LinearGradient
        colors={topLeftColors}
        locations={[0, 0.45, 0.82]}
        start={{ x: 0, y: 0 }}
        end={{ x: 0.72, y: 0.78 }}
        style={StyleSheet.absoluteFill}
      />

      {/* Bottom-right atmospheric accent */}
      <LinearGradient
        colors={bottomRightColors}
        locations={[0, 0.45, 0.82]}
        start={{ x: 1, y: 1 }}
        end={{ x: 0.32, y: 0.28 }}
        style={StyleSheet.absoluteFill}
      />

      {/* Diagonal crystalline glass sheen */}
      <LinearGradient
        colors={['rgba(255, 255, 255, 0.14)', 'rgba(255, 255, 255, 0.025)', 'rgba(255, 255, 255, 0)', 'rgba(216, 255, 62, 0.05)']}
        locations={[0, 0.34, 0.66, 1]}
        start={{ x: 0, y: 0 }}
        end={{ x: 0.88, y: 1 }}
        style={StyleSheet.absoluteFill}
      />

      {/* Whisper-soft optical diamond star glints (pure native Views, zero SVG bitmap) */}
      {showGrid ? (
        <>
          <View
            style={[
              styles.glint,
              tall
                ? { left: '22%', top: '28%', width: 6, height: 6 }
                : { left: '52%', top: '42%', width: 5, height: 5 },
            ]}
          />
          <View
            style={[
              styles.glint,
              tall
                ? { left: '79%', top: '32%', width: 7, height: 7 }
                : { left: '90%', top: '56%', width: 4.5, height: 4.5 },
            ]}
          />
          <View
            style={[
              styles.glint,
              tall
                ? { left: '72%', top: '66%', width: 5, height: 5 }
                : { left: '14%', top: '74%', width: 4, height: 4 },
            ]}
          />
        </>
      ) : null}

      {/* Optional center owl spotlight for LaunchSplash (pure GPU layered circles) */}
      {spotlightCenterY !== undefined ? (
        <>
          <View
            style={[
              styles.splashSpotOuter,
              {
                width: Math.round(safeWidth * 0.92),
                height: Math.round(safeWidth * 0.92),
                left: Math.round(safeWidth * 0.04),
                top: Math.round(spotlightCenterY - safeWidth * 0.46),
              },
            ]}
          />
          <View
            style={[
              styles.splashSpotCore,
              {
                width: Math.round(safeWidth * 0.56),
                height: Math.round(safeWidth * 0.56),
                left: Math.round(safeWidth * 0.22),
                top: Math.round(spotlightCenterY - safeWidth * 0.28),
              },
            ]}
          />
          <View
            style={[
              styles.splashFloorShadow,
              {
                width: Math.round(safeWidth * 0.42),
                height: 16,
                left: Math.round(safeWidth * 0.29),
                top: Math.round(spotlightCenterY + 86),
              },
            ]}
          />
        </>
      ) : null}

      {showRim ? (
        <CachedInsetRelief
          topFlat
          borderRadius={rimRadius}
          shadow={LIQUID_SHADOWS.canopyArchInset}
          zIndex={1}
        />
      ) : null}
    </View>
  );
});

/**
 * Pure velvety Ceramic Studio backdrop for Home's Photo Studio card:
 * porcelain-white depth kissed by soft multi-tone Cyan + Violet + Electric-Lime
 * GPU gradient washes — zero SVG software bitmaps.
 */
export const StudioCardBackdrop = memo(function StudioCardBackdrop({
  checkTheme = false,
}: {
  checkTheme?: boolean;
}) {
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <LinearGradient
        colors={checkTheme ? ['#FFFFFF', '#FFFCFD', '#FFF4F7'] : ['#FFFFFF', '#FDFDFF', '#F5F0FF']}
        start={{ x: 0.5, y: 0 }}
        end={{ x: 0.5, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      <LinearGradient
        colors={checkTheme
          ? ['rgba(255, 184, 77, 0.20)', 'rgba(255, 184, 77, 0.05)', 'rgba(255, 184, 77, 0)']
          : ['rgba(46, 214, 234, 0.18)', 'rgba(46, 214, 234, 0.045)', 'rgba(46, 214, 234, 0)']}
        locations={[0, 0.48, 0.85]}
        start={{ x: 0, y: 0.06 }}
        end={{ x: 0.62, y: 0.62 }}
        style={StyleSheet.absoluteFill}
      />
      <LinearGradient
        colors={checkTheme
          ? ['rgba(255, 92, 141, 0.13)', 'rgba(255, 92, 141, 0.035)', 'rgba(255, 92, 141, 0)']
          : ['rgba(124, 60, 255, 0.12)', 'rgba(124, 60, 255, 0.03)', 'rgba(124, 60, 255, 0)']}
        locations={[0, 0.45, 0.82]}
        start={{ x: 0.48, y: 0 }}
        end={{ x: 0.48, y: 0.72 }}
        style={StyleSheet.absoluteFill}
      />
      <LinearGradient
        colors={checkTheme
          ? ['rgba(255, 216, 77, 0.18)', 'rgba(255, 216, 77, 0.045)', 'rgba(255, 216, 77, 0)']
          : ['rgba(200, 255, 46, 0.22)', 'rgba(200, 255, 46, 0.05)', 'rgba(200, 255, 46, 0)']}
        locations={[0, 0.48, 0.85]}
        start={{ x: 1, y: 0.06 }}
        end={{ x: 0.38, y: 0.62 }}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
});

export type MissionCardTone = 'quiz' | 'setup' | 'mistakes' | 'exam';

const MISSION_PALETTES: Record<MissionCardTone, {
  gradient: readonly [string, string, string];
  leftGlow: readonly [string, string, string];
  rightGlow: readonly [string, string, string];
}> = {
  quiz: {
    gradient: ['#FFFFFF', '#EFFCF7', '#D6F6EB'],
    leftGlow: ['rgba(46, 229, 178, 0.22)', 'rgba(46, 229, 178, 0.05)', 'rgba(46, 229, 178, 0)'],
    rightGlow: ['rgba(216, 255, 62, 0.24)', 'rgba(216, 255, 62, 0.05)', 'rgba(216, 255, 62, 0)'],
  },
  setup: {
    gradient: ['#FFFFFF', '#FFFAF0', '#FFEBB0'],
    leftGlow: ['rgba(255, 213, 90, 0.22)', 'rgba(255, 213, 90, 0.05)', 'rgba(255, 213, 90, 0)'],
    rightGlow: ['rgba(255, 158, 104, 0.22)', 'rgba(255, 158, 104, 0.05)', 'rgba(255, 158, 104, 0)'],
  },
  mistakes: {
    gradient: ['#FFFFFF', '#FFF3F6', '#FFDDE8'],
    leftGlow: ['rgba(255, 117, 152, 0.22)', 'rgba(255, 117, 152, 0.05)', 'rgba(255, 117, 152, 0)'],
    rightGlow: ['rgba(255, 180, 110, 0.22)', 'rgba(255, 180, 110, 0.05)', 'rgba(255, 180, 110, 0)'],
  },
  exam: {
    gradient: ['#FFFFFF', '#F3EEFF', '#E3D5FF'],
    leftGlow: ['rgba(141, 82, 255, 0.20)', 'rgba(141, 82, 255, 0.05)', 'rgba(141, 82, 255, 0)'],
    rightGlow: ['rgba(50, 210, 232, 0.22)', 'rgba(50, 210, 232, 0.05)', 'rgba(50, 210, 232, 0)'],
  },
};

/**
 * Velvety luminous pastel Quest backdrop for Home's featured Antrenament /
 * Alege clasa / Repetă greșelile card — pure GPU LinearGradient washes.
 */
export const MissionCardBackdrop = memo(function MissionCardBackdrop({
  tone = 'quiz',
}: {
  tone?: MissionCardTone;
}) {
  const palette = MISSION_PALETTES[tone];

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <LinearGradient
        colors={palette.gradient}
        start={{ x: 0.04, y: 0 }}
        end={{ x: 0.96, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      <LinearGradient
        colors={palette.leftGlow}
        locations={[0, 0.5, 0.85]}
        start={{ x: 0, y: 0 }}
        end={{ x: 0.6, y: 0.85 }}
        style={StyleSheet.absoluteFill}
      />
      <LinearGradient
        colors={palette.rightGlow}
        locations={[0, 0.5, 0.85]}
        start={{ x: 1, y: 1 }}
        end={{ x: 0.4, y: 0.15 }}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
});

const styles = StyleSheet.create({
  glint: {
    position: 'absolute',
    backgroundColor: 'rgba(255, 255, 255, 0.42)',
    borderRadius: 1.5,
    transform: [{ rotate: '45deg' }],
  },
  splashSpotOuter: {
    position: 'absolute',
    borderRadius: 999,
    backgroundColor: 'rgba(216, 255, 62, 0.10)',
  },
  splashSpotCore: {
    position: 'absolute',
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
  },
  splashFloorShadow: {
    position: 'absolute',
    borderRadius: 999,
    backgroundColor: 'rgba(27, 6, 79, 0.24)',
  },
});
