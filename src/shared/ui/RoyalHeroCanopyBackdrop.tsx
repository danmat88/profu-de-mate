import { LinearGradient } from 'expo-linear-gradient';
import { memo, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { CachedInsetRelief, LIQUID_SHADOWS } from './CachedRelief';

export const ROYAL_HERO_GRADIENT = ['#5B24E8', '#4315C0', '#2D0C90', '#1E066B'] as const;
export const CHECK_HERO_GRADIENT = ['#B81E5E', '#93144B', '#6E0D39', '#50082B'] as const;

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
 * Unified sculptural Royal-Indigo Hero Canopy backdrop shared across LaunchSplash,
 * WelcomeOnboardingScreen, HomeSurface, and hero canopies across the app.
 *
 * Uses crisp deep gradients, delicate architectural geometric arcs, and a single
 * warm ambient highlight behind the right artwork stage so white typography stays
 * razor-sharp with maximum contrast.
 */
export const RoyalHeroCanopyBackdrop = memo(function RoyalHeroCanopyBackdrop({
  width,
  height,
  colors = ROYAL_HERO_GRADIENT,
  showGradient = true,
  bottomRightAccent = '#FFC42E',
  spotlightCenterY,
  showGrid = true,
  rimRadius = 28,
  showRim = true,
}: Props) {
  const safeWidth = Math.max(1, Math.round(width ?? 360));
  const safeHeight = Math.max(1, Math.round(height ?? 220));
  const tall = safeHeight > 420;

  const bottomRightColors = useMemo(
    () => [hexToRgba(bottomRightAccent, 0.16), hexToRgba(bottomRightAccent, 0.04), hexToRgba(bottomRightAccent, 0)] as const,
    [bottomRightAccent],
  );

  const arcPrimary = Math.round(safeWidth * (tall ? 0.92 : 0.72));
  const arcSecondary = Math.round(safeWidth * (tall ? 0.62 : 0.48));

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

      {/* Focused warm ambient bloom tucked strictly on the right behind character artwork */}
      <LinearGradient
        colors={bottomRightColors}
        locations={[0, 0.44, 0.78]}
        start={{ x: 1, y: 0.92 }}
        end={{ x: 0.42, y: 0.18 }}
        style={StyleSheet.absoluteFill}
      />

      {/* Crisp subtle geometric canopy arcs for sculptural depth without contrast washout */}
      {showGrid ? (
        <>
          <View
            style={[
              styles.geoArc,
              {
                width: arcPrimary,
                height: arcPrimary,
                borderRadius: Math.round(arcPrimary / 2),
                right: -Math.round(arcPrimary * 0.36),
                top: -Math.round(arcPrimary * (tall ? 0.22 : 0.44)),
              },
            ]}
          />
          <View
            style={[
              styles.geoArcSoft,
              {
                width: arcSecondary,
                height: arcSecondary,
                borderRadius: Math.round(arcSecondary / 2),
                left: -Math.round(arcSecondary * 0.46),
                bottom: -Math.round(arcSecondary * 0.56),
              },
            ]}
          />
        </>
      ) : null}

      {/* Optional single clean spotlight for LaunchSplash */}
      {spotlightCenterY !== undefined ? (
        <>
          <View
            style={[
              styles.splashSpotCore,
              {
                width: Math.round(safeWidth * 0.64),
                height: Math.round(safeWidth * 0.64),
                left: Math.round(safeWidth * 0.18),
                top: Math.round(spotlightCenterY - safeWidth * 0.32),
              },
            ]}
          />
          <View
            style={[
              styles.splashFloorShadow,
              {
                width: Math.round(safeWidth * 0.38),
                height: 14,
                left: Math.round(safeWidth * 0.31),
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
 * Clean ceramic porcelain backdrop for Tier-1 primary hero studio cards:
 * pure crisp white surface with zero competing pastel smudges.
 */
export const StudioCardBackdrop = memo(function StudioCardBackdrop({
  checkTheme = false,
}: {
  checkTheme?: boolean;
}) {
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <LinearGradient
        colors={checkTheme ? ['#FFFFFF', '#FFFEFE', '#FFF9FB'] : ['#FFFFFF', '#FFFFFF', '#FAF9FE']}
        start={{ x: 0.5, y: 0 }}
        end={{ x: 0.5, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
});

export type MissionCardTone = 'quiz' | 'setup' | 'mistakes' | 'exam';

const MISSION_PALETTES: Record<MissionCardTone, {
  gradient: readonly [string, string];
  whisper: readonly [string, string, string];
}> = {
  quiz: {
    gradient: ['#FFFFFF', '#FBFDFE'],
    whisper: ['rgba(20, 184, 129, 0.08)', 'rgba(20, 184, 129, 0.02)', 'rgba(20, 184, 129, 0)'],
  },
  setup: {
    gradient: ['#FFFFFF', '#FFFEFA'],
    whisper: ['rgba(255, 184, 46, 0.10)', 'rgba(255, 184, 46, 0.02)', 'rgba(255, 184, 46, 0)'],
  },
  mistakes: {
    gradient: ['#FFFFFF', '#FFFBFC'],
    whisper: ['rgba(230, 59, 90, 0.08)', 'rgba(230, 59, 90, 0.02)', 'rgba(230, 59, 90, 0)'],
  },
  exam: {
    gradient: ['#FFFFFF', '#FCFBFF'],
    whisper: ['rgba(98, 40, 240, 0.08)', 'rgba(98, 40, 240, 0.02)', 'rgba(98, 40, 240, 0)'],
  },
};

/**
 * Restrained Tier-2 secondary card backdrop — clean white porcelain with a
 * subtle left edge tint so it never competes visually with Tier-1 hero cards.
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
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      <LinearGradient
        colors={palette.whisper}
        locations={[0, 0.35, 0.72]}
        start={{ x: 0, y: 0.5 }}
        end={{ x: 0.65, y: 0.5 }}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
});

const styles = StyleSheet.create({
  geoArc: {
    position: 'absolute',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.09)',
  },
  geoArcSoft: {
    position: 'absolute',
    borderWidth: 1,
    borderColor: 'rgba(255, 224, 116, 0.08)',
  },
  splashSpotCore: {
    position: 'absolute',
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(255, 224, 116, 0.16)',
  },
  splashFloorShadow: {
    position: 'absolute',
    borderRadius: 999,
    backgroundColor: 'rgba(18, 4, 58, 0.24)',
  },
});
