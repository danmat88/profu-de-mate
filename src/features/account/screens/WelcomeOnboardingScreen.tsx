import { LinearGradient } from 'expo-linear-gradient';
import { StatusBar } from 'expo-status-bar';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Image, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaFrame, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useReducedMotion } from '../../../shared/hooks/useReducedMotion';
import { useResponsiveLayout } from '../../../shared/hooks/useResponsiveLayout';
import { computeHeroGeometry } from '../../../shared/layout/heroGeometry';
import {
  createNativeLoop,
  SILKY_EASE_OUT,
} from '../../../shared/motion/nativeMotion';
import { bundledImageSource } from '../../../shared/services/bundledImages';
import * as Haptics from '../../../shared/services/haptics';
import { colors, fonts, radii, typography } from '../../../shared/theme';
import { AppIcon, type AppIconName } from '../../../shared/ui/AppIcon';
import { CachedInsetRelief, CachedOutsetShadow, CachedSurface, LIQUID_SHADOWS } from '../../../shared/ui/CachedRelief';
import { ComicBackdrop } from '../../../shared/ui/ComicBackdrop';
import { ComicButton } from '../../../shared/ui/ComicButton';
import { Mascot, type MascotPose } from '../../../shared/ui/Mascot';
import { MiniGlyph } from '../../../shared/ui/MiniGlyph';
import { ROYAL_HERO_GRADIENT, RoyalHeroCanopyBackdrop } from '../../../shared/ui/RoyalHeroCanopyBackdrop';
import { SpeechBubble, type SpeechBubbleTone } from '../../../shared/ui/SpeechBubble';
import { SpotlightAura } from '../../../shared/ui/SpotlightAura';
import { Text } from '../../../shared/ui/Typography';
import {
  canConfirmAgeEligibility,
  type AgeEligibilityGroup,
} from '../../../shared/utils/ageEligibility';
import { STUDY_TRACKS, type StudyTrackId } from '../../study/types';

type Props = {
  active?: boolean;
  ready?: boolean;
  /** When false (coming directly from LaunchSplash), canopy starts seated so the curtain morphs flush into it. */
  animateCanopy?: boolean;
  /** When true (cold launch from LaunchSplash), owns the single counter-translated full-screen curtain behind live canopy elements. */
  splashCurtain?: boolean;
  /** Fired immediately on confirm tap to persist age/track behind Onboarding; returns whether Home is already pre-warmed. */
  onPrepareConfirm?: (group: AgeEligibilityGroup, track: StudyTrackId | null) => boolean;
  /** Fired once full-screen Royal-Violet covers Onboarding so Home starts its Splash-identical curtain lift while Onboarding dissolves invisibly. */
  onRevealHome?: () => boolean;
  /** Fired strictly after Home reveal finishes landing (or immediately under reduced motion) to unmount Onboarding silently. */
  onConfirm: (group: AgeEligibilityGroup, track: StudyTrackId | null) => void;
  onOpenLegal: () => void;
};

const ONBOARDING_SHADOWS = {
  logoOutset: '0 4px 8px -1px rgba(20, 4, 66, 0.24), 0 1px 3px rgba(20, 4, 66, 0.16)',
  logoInset: 'inset 0 2px 4px rgba(255, 255, 255, 0.96), inset 0 -3px 5px rgba(82, 24, 210, 0.16)',
} as const;

type AgeOptionConfig = {
  id: AgeEligibilityGroup;
  title: string;
  subtitle: string;
  icon: AppIconName;
  badgeBg: string;
  badgeRing: string;
};

type TrackChipConfig = {
  id: StudyTrackId;
  label: string;
  dot: string;
};

type SparkSpec = {
  symbol: string;
  dx: number;
  dy: number;
  rotate: string;
  color: string;
  size: number;
};

const AGE_OPTIONS: readonly AgeOptionConfig[] = [
  {
    id: '16_plus',
    title: '16+ ani',
    subtitle: 'Elev / student',
    icon: 'trophy',
    badgeBg: '#F1E8FF',
    badgeRing: '#DCC8FF',
  },
  {
    id: '13_15_parental',
    title: '13–15 ani',
    subtitle: 'Cu acord părinte',
    icon: 'class',
    badgeBg: '#E4FAFD',
    badgeRing: '#B2EEF6',
  },
  {
    id: 'parent',
    title: 'Părinte',
    subtitle: 'Pentru copil',
    icon: 'explain',
    badgeBg: '#F2FFCF',
    badgeRing: '#D2F287',
  },
];

const TRACK_CHIPS: readonly TrackChipConfig[] = [
  { id: 'en', label: 'EN · Clasa VIII', dot: colors.cyan },
  { id: 'bac_m1', label: 'BAC · M1', dot: colors.violet },
  { id: 'bac_m2', label: 'BAC · M2', dot: colors.peach },
  { id: 'bac_m3', label: 'BAC · M3', dot: colors.gold },
  { id: 'liceu', label: 'Liceu (IX–XI)', dot: colors.mint },
  { id: 'gimnaziu', label: 'Gimnaziu (V–VII)', dot: colors.limeDeep },
];

const CELEBRATION_SPARKS: readonly SparkSpec[] = [
  { symbol: '✦', dx: -68, dy: -46, rotate: '-26deg', color: colors.lime, size: 17 },
  { symbol: '+', dx: 66, dy: -44, rotate: '22deg', color: colors.cyan, size: 18 },
  { symbol: '★', dx: -64, dy: 28, rotate: '-18deg', color: colors.gold, size: 16 },
  { symbol: 'π', dx: 62, dy: 30, rotate: '24deg', color: colors.peach, size: 17 },
  { symbol: '✦', dx: -4, dy: -66, rotate: '14deg', color: colors.paper, size: 15 },
  { symbol: '×', dx: 16, dy: 52, rotate: '-20deg', color: colors.limeBright, size: 16 },
];

const PLAYFUL_TAPS: readonly { title: string; body: string; pose: MascotPose }[] = [
  { title: 'Abia aștept!', body: 'Alege vârsta și deschidem imediat tabla de mate.', pose: 'cheer' },
  { title: 'Pas cu pas!', body: 'Fiecare problemă devine clară — fără grabă și fără stres.', pose: 'point' },
  { title: 'Sunt aici cu tine!', body: 'O singură atingere și pornim împreună la treabă.', pose: 'wave' },
];

const AgeOptionCard = memo(function AgeOptionCard({
  option,
  selected,
  disabled,
  compact,
  reducedMotion,
  enterProgress,
  onSelect,
}: {
  option: AgeOptionConfig;
  selected: boolean;
  disabled: boolean;
  compact: boolean;
  reducedMotion: boolean;
  enterProgress: Animated.Value;
  onSelect: (group: AgeEligibilityGroup) => void;
}) {
  const pressScale = useRef(new Animated.Value(1)).current;
  const selectAnim = useRef(new Animated.Value(selected ? 1 : 0)).current;

  useEffect(() => {
    selectAnim.stopAnimation();
    if (reducedMotion) {
      selectAnim.setValue(selected ? 1 : 0);
      return undefined;
    }
    const anim = Animated.timing(selectAnim, {
      toValue: selected ? 1 : 0,
      duration: 180,
      easing: SILKY_EASE_OUT,
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [reducedMotion, selectAnim, selected]);

  const handlePressIn = () => {
    if (disabled || reducedMotion) return;
    pressScale.stopAnimation();
    Animated.timing(pressScale, {
      toValue: 0.962,
      duration: 70,
      useNativeDriver: true,
    }).start();
  };

  const handlePressOut = () => {
    if (reducedMotion) return;
    pressScale.stopAnimation();
    Animated.spring(pressScale, {
      toValue: 1,
      tension: 340,
      friction: 20,
      useNativeDriver: true,
    }).start();
  };

  const handlePress = () => {
    onSelect(option.id);
  };

  const enterStyle = useMemo(() => ({
    opacity: enterProgress.interpolate({
      inputRange: [0, 0.55, 1],
      outputRange: [0, 1, 1],
      extrapolate: 'clamp',
    }),
    transform: [
      {
        translateY: enterProgress.interpolate({
          inputRange: [0, 1],
          outputRange: [22, 0],
          extrapolate: 'clamp',
        }),
      },
      {
        scale: enterProgress.interpolate({
          inputRange: [0, 1],
          outputRange: [0.93, 1],
          extrapolate: 'clamp',
        }),
      },
    ],
  }), [enterProgress]);

  const interactiveScale = useMemo(() => ({
    transform: [{ scale: pressScale }],
  }), [pressScale]);

  const selectedOpacityStyle = useMemo(() => ({
    opacity: selectAnim,
  }), [selectAnim]);

  const unselectedOpacityStyle = useMemo(() => ({
    opacity: selectAnim.interpolate({
      inputRange: [0, 1],
      outputRange: [1, 0],
      extrapolate: 'clamp',
    }),
  }), [selectAnim]);

  const selectedCheckStyle = useMemo(() => ({
    opacity: selectAnim,
    transform: [
      {
        scale: selectAnim.interpolate({
          inputRange: [0, 1],
          outputRange: [0.72, 1],
          extrapolate: 'clamp',
        }),
      },
    ],
  }), [selectAnim]);

  const cardRadius = compact ? 19 : 22;

  return (
    <Animated.View style={[styles.ageCardCol, enterStyle]}>
      <Animated.View style={[styles.ageCardScaleWrap, interactiveScale]}>
        <CachedOutsetShadow
          borderRadius={cardRadius}
          shadow={LIQUID_SHADOWS.cardOutset}
          padTop={12}
          padX={16}
          padBottom={22}
        />
        <Animated.View pointerEvents="none" style={[styles.fill, selectedOpacityStyle]}>
          <CachedOutsetShadow
            borderRadius={cardRadius}
            shadow={LIQUID_SHADOWS.violetOutset}
            padTop={12}
            padX={16}
            padBottom={22}
          />
        </Animated.View>
        <Pressable
          accessibilityRole="radio"
          accessibilityLabel={`${option.title}, ${option.subtitle}`}
          accessibilityState={{ checked: selected, disabled }}
          disabled={disabled}
          onPressIn={handlePressIn}
          onPressOut={handlePressOut}
          onPress={handlePress}
          style={[
            styles.ageCard,
            compact && styles.ageCardCompact,
          ]}
        >
          <LinearGradient
            pointerEvents="none"
            colors={['#FFFFFF', '#FBF8FF']}
            start={{ x: 0.08, y: 0 }}
            end={{ x: 0.92, y: 1 }}
            style={styles.fill}
          />
          <CachedInsetRelief
            borderRadius={cardRadius - 1}
            shadow={LIQUID_SHADOWS.cardInset}
            zIndex={1}
          />

          <Animated.View pointerEvents="none" style={[styles.fill, styles.selectedOverlayLayer, selectedOpacityStyle]}>
            <LinearGradient
              pointerEvents="none"
              colors={['#9456FF', '#6D28F4', '#4B14C9']}
              start={{ x: 0.08, y: 0 }}
              end={{ x: 0.92, y: 1 }}
              style={styles.fill}
            />
            <View pointerEvents="none" style={styles.ageCardGlowLime} />
            <CachedInsetRelief
              borderRadius={cardRadius - 1}
              shadow={LIQUID_SHADOWS.violetInset}
              zIndex={1}
            />
          </Animated.View>

          <View style={styles.ageCardTop}>
            <View
              style={[
                styles.ageIconMedallion,
                compact && styles.ageIconMedallionCompact,
              ]}
            >
              <CachedSurface
                borderRadius={compact ? 12 : 14}
                backgroundColor="#FFFFFF"
                borderWidth={1}
                borderColor="#FFFFFF"
                shadow={LIQUID_SHADOWS.orbSurface}
                padTop={7}
                padX={9}
                padBottom={12}
              />
              <Animated.View
                pointerEvents="none"
                style={[
                  styles.ageIconTint,
                  { borderRadius: compact ? 11 : 13, backgroundColor: option.badgeBg },
                  unselectedOpacityStyle,
                ]}
              />
              <Animated.View
                pointerEvents="none"
                style={[
                  styles.ageIconSelectedRing,
                  { borderRadius: compact ? 12 : 14 },
                  selectedOpacityStyle,
                ]}
              />
              <View style={styles.frontLayer}>
                <AppIcon name={option.icon} size={compact ? 24 : 28} />
              </View>
            </View>

            <View style={styles.ageRadioSlot}>
              <Animated.View style={[styles.ageRadioEmpty, unselectedOpacityStyle]} />
              <Animated.View pointerEvents="none" style={[styles.ageCheck, styles.ageCheckOverlay, selectedCheckStyle]}>
                <MiniGlyph name="check" size={11} color={colors.ink} />
              </Animated.View>
            </View>
          </View>

          <View style={styles.ageCopy}>
            <Animated.View style={[styles.ageCopyLayer, unselectedOpacityStyle]}>
              <Text
                maxFontSizeMultiplier={1.15}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.78}
                style={[styles.ageTitle, compact && styles.ageTitleCompact]}
              >
                {option.title}
              </Text>
              <Text
                maxFontSizeMultiplier={1.1}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.8}
                style={styles.ageSubtitle}
              >
                {option.subtitle}
              </Text>
            </Animated.View>
            <Animated.View pointerEvents="none" style={[styles.ageCopyLayer, styles.ageCopySelectedOverlay, selectedOpacityStyle]}>
              <Text
                accessible={false}
                maxFontSizeMultiplier={1.15}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.78}
                style={[styles.ageTitle, compact && styles.ageTitleCompact, styles.ageTitleSelected]}
              >
                {option.title}
              </Text>
              <Text
                accessible={false}
                maxFontSizeMultiplier={1.1}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.8}
                style={[styles.ageSubtitle, styles.ageSubtitleSelected]}
              >
                {option.subtitle}
              </Text>
            </Animated.View>
          </View>
        </Pressable>
      </Animated.View>
    </Animated.View>
  );
});

/**
 * Full-screen first-launch studio onboarding shown strictly BEFORE Home mounts
 * so the user can never interact with underlying tabs before confirming age
 * eligibility (Romania GDPR 16+ / 13–15 parental consent / Play 13+).
 *
 * Choreographs a silky spatial baton-pass from LaunchSplash (curved canopy
 * unfurl + owl perch landing + cascading 3D age cards + rising CTA) and a
 * celebratory spatial handoff onto the shared warm cream canvas before Home
 * unfurls — 100% pure native driver (zero Reanimated).
 */
export const WelcomeOnboardingScreen = memo(function WelcomeOnboardingScreen({
  active = true,
  ready = true,
  animateCanopy = false,
  splashCurtain = false,
  onPrepareConfirm,
  onRevealHome,
  onConfirm,
  onOpenLegal,
}: Props) {
  const frame = useSafeAreaFrame();
  const { gutter, contentWidth, fontScale } = useResponsiveLayout(frame);
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const hero = computeHeroGeometry({
    width: frame.width,
    height: frame.height,
    topInset: insets.top,
    fontScale,
  });
  const compact = hero.compact;

  const useFullSplashCurtain = splashCurtain && !reducedMotion && !animateCanopy;
  const [selectedGroup, setSelectedGroup] = useState<AgeEligibilityGroup | null>(null);
  const [parentalConfirmed, setParentalConfirmed] = useState(false);
  const [selectedTrack, setSelectedTrack] = useState<StudyTrackId | null>(null);
  const [mascotNudge, setMascotNudge] = useState(0);
  const [tapChatIndex, setTapChatIndex] = useState<number | null>(null);
  const [curtainSettled, setCurtainSettled] = useState(!useFullSplashCurtain);
  const [exitCurtainArmed, setExitCurtainArmed] = useState(false);
  const [exitCurtainActive, setExitCurtainActive] = useState(false);
  const [entranceSettled, setEntranceSettled] = useState(reducedMotion);
  const [statusBarReady, setStatusBarReady] = useState(reducedMotion);
  const [exiting, setExiting] = useState(false);

  const canProceed = canConfirmAgeEligibility(selectedGroup, parentalConfirmed);
  const splashCurtainPlayed = useRef(!useFullSplashCurtain);
  const entrancePlayed = useRef(reducedMotion);
  const exitLock = useRef(false);
  const tapChatTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const exitFrameRef = useRef<number | null>(null);
  const exitTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const exitAnimsRef = useRef<Animated.CompositeAnimation[]>([]);

  // Pure native-driver Animated values (100% Android RenderThread).
  const canopyEnter = useRef(new Animated.Value(reducedMotion || !animateCanopy ? 1 : 0)).current;
  const splashCurtainProgress = useRef(new Animated.Value(useFullSplashCurtain ? 0 : 1)).current;
  const curtainLayerOpacity = useRef(new Animated.Value(useFullSplashCurtain ? 1 : 0.006)).current;
  const underCurtainOpacity = useRef(new Animated.Value(1)).current;
  const brandMarkEnter = useRef(new Animated.Value(reducedMotion ? 1 : 0)).current;
  const mascotEnter = useRef(new Animated.Value(reducedMotion ? 1 : 0)).current;
  const heroCopyEnter = useRef(new Animated.Value(reducedMotion ? 1 : 0)).current;
  const sectionOneTitleEnter = useRef(new Animated.Value(reducedMotion ? 1 : 0)).current;
  const cardEnter0 = useRef(new Animated.Value(reducedMotion ? 1 : 0)).current;
  const cardEnter1 = useRef(new Animated.Value(reducedMotion ? 1 : 0)).current;
  const cardEnter2 = useRef(new Animated.Value(reducedMotion ? 1 : 0)).current;
  const tracksEnter = useRef(new Animated.Value(reducedMotion ? 1 : 0)).current;
  const footerEnter = useRef(new Animated.Value(reducedMotion ? 1 : 0)).current;

  const parentalReveal = useRef(new Animated.Value(0)).current;
  const ctaReady = useRef(new Animated.Value(0)).current;
  const ctaSheen = useRef(new Animated.Value(0)).current;
  const celebrateBurst = useRef(new Animated.Value(0)).current;

  const footerExit = useRef(new Animated.Value(0)).current;
  const bodyExit = useRef(new Animated.Value(0)).current;
  const canopyExit = useRef(new Animated.Value(0)).current;

  const cardEnters = useMemo(
    () => [cardEnter0, cardEnter1, cardEnter2] as const,
    [cardEnter0, cardEnter1, cardEnter2],
  );

  // Clean up any pending timers or exit animations on unmount.
  useEffect(() => () => {
    if (tapChatTimer.current) clearTimeout(tapChatTimer.current);
    if (exitFrameRef.current !== null) cancelAnimationFrame(exitFrameRef.current);
    exitTimersRef.current.forEach((timer) => clearTimeout(timer));
    exitTimersRef.current = [];
    exitAnimsRef.current.forEach((anim) => anim.stop());
    exitAnimsRef.current = [];
  }, []);

  // Quietly pre-mount and GPU-bake the exit curtain the moment the user selects
  // an eligible age option so tapping the green CTA button incurs 0ms mount cost.
  useEffect(() => {
    if (reducedMotion || !canProceed || !curtainSettled || exitLock.current || exitCurtainArmed) return;
    splashCurtainProgress.setValue(1);
    curtainLayerOpacity.setValue(0.006);
    setExitCurtainArmed(true);
  }, [canProceed, curtainLayerOpacity, curtainSettled, exitCurtainArmed, reducedMotion, splashCurtainProgress]);

  // Retract the single continuous full-screen Royal-Violet curtain smoothly into onboardingCanopyHeight
  // right behind live header & Mascot (matching HomeSurface zero-seam cinema handoff 1:1).
  useEffect(() => {
    if (exitLock.current) return undefined;
    if (!useFullSplashCurtain) {
      splashCurtainProgress.stopAnimation();
      splashCurtainProgress.setValue(1);
      splashCurtainPlayed.current = true;
      setCurtainSettled(true);
      return undefined;
    }
    if (!ready) {
      if (!splashCurtainPlayed.current) splashCurtainProgress.setValue(0);
      return undefined;
    }
    if (splashCurtainPlayed.current) {
      splashCurtainProgress.setValue(1);
      setCurtainSettled(true);
      return undefined;
    }
    splashCurtainPlayed.current = true;

    let anim: Animated.CompositeAnimation | undefined;
    const frameId = requestAnimationFrame(() => {
      if (exitLock.current) return;
      anim = Animated.timing(splashCurtainProgress, {
        toValue: 1,
        duration: 920,
        delay: 160,
        easing: Easing.bezier(0.42, 0, 0.22, 1),
        useNativeDriver: true,
      });
      anim.start();
    });
    const settleTimer = setTimeout(() => {
      if (exitLock.current) return;
      splashCurtainProgress.stopAnimation();
      splashCurtainProgress.setValue(1);
      setCurtainSettled(true);
    }, 1_240);

    return () => {
      cancelAnimationFrame(frameId);
      clearTimeout(settleTimer);
      anim?.stop();
      if (!exitLock.current) splashCurtainProgress.stopAnimation();
    };
  }, [ready, splashCurtainProgress, useFullSplashCurtain]);

  // Choreographed entrance synchronized with the retracting Royal-Violet curtain & flying Splash owl.
  useEffect(() => {
    if (reducedMotion) {
      for (const val of [
        canopyEnter,
        brandMarkEnter,
        mascotEnter,
        heroCopyEnter,
        sectionOneTitleEnter,
        cardEnter0,
        cardEnter1,
        cardEnter2,
        tracksEnter,
        footerEnter,
      ]) {
        val.stopAnimation();
        val.setValue(1);
      }
      entrancePlayed.current = true;
      setEntranceSettled(true);
      setStatusBarReady(true);
      return undefined;
    }

    if (!ready) {
      if (!entrancePlayed.current) {
        if (animateCanopy) canopyEnter.setValue(0);
        for (const val of [
          brandMarkEnter,
          mascotEnter,
          heroCopyEnter,
          sectionOneTitleEnter,
          cardEnter0,
          cardEnter1,
          cardEnter2,
          tracksEnter,
          footerEnter,
        ]) {
          val.setValue(0);
        }
      }
      return undefined;
    }

    if (entrancePlayed.current) {
      for (const val of [
        canopyEnter,
        brandMarkEnter,
        mascotEnter,
        heroCopyEnter,
        sectionOneTitleEnter,
        cardEnter0,
        cardEnter1,
        cardEnter2,
        tracksEnter,
        footerEnter,
      ]) {
        val.stopAnimation();
        val.setValue(1);
      }
      setEntranceSettled(true);
      setStatusBarReady(true);
      return undefined;
    }
    entrancePlayed.current = true;

    const anims: Animated.CompositeAnimation[] = [];
    const run = (
      value: Animated.Value,
      duration: number,
      delay: number,
      easing: (v: number) => number = SILKY_EASE_OUT,
    ) => {
      const anim = Animated.timing(value, {
        toValue: 1,
        duration,
        delay,
        easing,
        useNativeDriver: true,
      });
      anims.push(anim);
      anim.start();
    };

    const frameId = requestAnimationFrame(() => {
      if (useFullSplashCurtain) {
        // Live canopy title, dialogue & Mascot bloom over the rising 920ms curtain while Profu soars across the sky;
        // top-left brandMark fades silently under the docked Splash owl at 980ms for a pixel-exact invisible handoff.
        run(heroCopyEnter, 500, 340);
        run(mascotEnter, 540, 400);
        run(sectionOneTitleEnter, 460, 460);
        run(cardEnter0, 480, 500);
        run(cardEnter1, 480, 565);
        run(cardEnter2, 480, 630);
        run(tracksEnter, 500, 680);
        run(footerEnter, 500, 720);
        run(brandMarkEnter, 100, 980, Easing.linear);
      } else {
        if (animateCanopy) run(canopyEnter, 540, 0);
        run(mascotEnter, 460, 60);
        run(brandMarkEnter, 440, 115);
        run(heroCopyEnter, 440, 115);
        run(sectionOneTitleEnter, 380, 155);
        run(cardEnter0, 440, 175);
        run(cardEnter1, 440, 230);
        run(cardEnter2, 440, 285);
        run(tracksEnter, 450, 295);
        run(footerEnter, 450, 345);
      }
    });

    const statusBarTimer = setTimeout(() => setStatusBarReady(true), useFullSplashCurtain ? 1_380 : 560);
    const settleTimer = setTimeout(() => {
      for (const val of [
        canopyEnter,
        brandMarkEnter,
        mascotEnter,
        heroCopyEnter,
        sectionOneTitleEnter,
        cardEnter0,
        cardEnter1,
        cardEnter2,
        tracksEnter,
        footerEnter,
      ]) {
        val.stopAnimation();
        val.setValue(1);
      }
      setEntranceSettled(true);
    }, useFullSplashCurtain ? 1_300 : 920);

    return () => {
      cancelAnimationFrame(frameId);
      clearTimeout(statusBarTimer);
      clearTimeout(settleTimer);
      anims.forEach((anim) => anim.stop());
    };
  }, [
    animateCanopy,
    brandMarkEnter,
    canopyEnter,
    cardEnter0,
    cardEnter1,
    cardEnter2,
    footerEnter,
    heroCopyEnter,
    mascotEnter,
    ready,
    reducedMotion,
    sectionOneTitleEnter,
    tracksEnter,
    useFullSplashCurtain,
  ]);

  // Smooth glide-in for the 13–15 parental consent card.
  useEffect(() => {
    if (selectedGroup !== '13_15_parental') {
      parentalReveal.setValue(0);
      return undefined;
    }
    if (reducedMotion) {
      parentalReveal.setValue(1);
      return undefined;
    }
    parentalReveal.setValue(0);
    const anim = Animated.timing(parentalReveal, {
      toValue: 1,
      duration: 280,
      easing: SILKY_EASE_OUT,
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [parentalReveal, reducedMotion, selectedGroup]);

  // Smooth native-driver opacity unlock on the Electric-Lime CTA without hard snap or shrink.
  useEffect(() => {
    ctaReady.stopAnimation();
    if (reducedMotion) {
      ctaReady.setValue(canProceed ? 1 : 0);
      return undefined;
    }
    const anim = Animated.timing(ctaReady, {
      toValue: canProceed ? 1 : 0,
      duration: 180,
      easing: SILKY_EASE_OUT,
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [canProceed, ctaReady, reducedMotion]);

  // Gentle RenderThread light sheen sweeping across the unlocked Electric-Lime CTA.
  useEffect(() => {
    if (reducedMotion || !canProceed || !entranceSettled || !active || exiting) {
      ctaSheen.stopAnimation();
      ctaSheen.setValue(0);
      return undefined;
    }
    const loop = createNativeLoop(ctaSheen, 3_400);
    loop.start();
    return () => {
      loop.stop();
      ctaSheen.stopAnimation();
    };
  }, [active, canProceed, ctaSheen, entranceSettled, exiting, reducedMotion]);

  const fireMicroSpark = useCallback(() => {
    if (reducedMotion) return;
    celebrateBurst.stopAnimation();
    celebrateBurst.setValue(0);
    Animated.timing(celebrateBurst, {
      toValue: 1,
      duration: 540,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [celebrateBurst, reducedMotion]);

  const clearTapChat = useCallback(() => {
    if (tapChatTimer.current) {
      clearTimeout(tapChatTimer.current);
      tapChatTimer.current = null;
    }
    setTapChatIndex(null);
  }, []);

  const handleMascotTap = useCallback(() => {
    if (exitLock.current) return;
    fireMicroSpark();
    if (tapChatTimer.current) clearTimeout(tapChatTimer.current);
    setTapChatIndex((current) => (current === null ? 0 : (current + 1) % PLAYFUL_TAPS.length));
    tapChatTimer.current = setTimeout(() => setTapChatIndex(null), 3_400);
  }, [fireMicroSpark]);

  const handleSelectAge = useCallback((group: AgeEligibilityGroup) => {
    if (exitLock.current) return;
    Haptics.selection();
    clearTapChat();
    setSelectedGroup(group);
    setMascotNudge((n) => n + 1);
    if (group !== '13_15_parental') {
      setParentalConfirmed(false);
    }
  }, [clearTapChat]);

  const handleToggleParental = () => {
    if (exitLock.current) return;
    Haptics.selection();
    clearTapChat();
    setParentalConfirmed((value) => {
      const next = !value;
      if (next) {
        setMascotNudge((n) => n + 1);
        fireMicroSpark();
      }
      return next;
    });
  };

  const handleToggleTrack = (track: StudyTrackId) => {
    if (exitLock.current) return;
    Haptics.selection();
    clearTapChat();
    setSelectedTrack((current) => {
      const next = current === track ? null : track;
      if (next) setMascotNudge((n) => n + 1);
      return next;
    });
  };

  // Sweep the Royal-Violet curved canopy smoothly down to full screen with
  // ZERO React re-renders on the tap frame, commit age/track during the brief
  // motionless solid-purple pause, then execute the exact same 110ms dissolve
  // and 920ms rising curtain as LaunchSplash -> Home while keeping Onboarding
  // mounted until Home finishes landing.
  const handleSubmit = () => {
    if (!selectedGroup || !canProceed || exitLock.current) return;
    exitLock.current = true;
    if (tapChatTimer.current) {
      clearTimeout(tapChatTimer.current);
      tapChatTimer.current = null;
    }
    Haptics.notification(Haptics.NotificationFeedbackType.Success);

    const group = selectedGroup;
    const track = selectedTrack;

    if (reducedMotion) {
      onPrepareConfirm?.(group, track);
      onConfirm(group, track);
      return;
    }

    ctaSheen.stopAnimation();
    ctaSheen.setValue(0);
    splashCurtainProgress.stopAnimation();
    splashCurtainProgress.setValue(1);
    curtainLayerOpacity.stopAnimation();
    curtainLayerOpacity.setValue(1);
    underCurtainOpacity.setValue(1);
    canopyExit.setValue(0);
    bodyExit.setValue(0);
    footerExit.setValue(0);
    if (!exitCurtainArmed) {
      setExitCurtainActive(true);
    }

    const scheduleExitTimer = (fn: () => void, ms: number) => {
      const id = setTimeout(fn, ms);
      exitTimersRef.current.push(id);
    };

    exitFrameRef.current = requestAnimationFrame(() => {
      exitFrameRef.current = null;
      const canopyOut = Animated.timing(canopyExit, {
        toValue: 1,
        duration: 210,
        easing: SILKY_EASE_OUT,
        useNativeDriver: true,
      });
      const bodyOut = Animated.timing(bodyExit, {
        toValue: 1,
        duration: 230,
        easing: SILKY_EASE_OUT,
        useNativeDriver: true,
      });
      const footerOut = Animated.timing(footerExit, {
        toValue: 1,
        duration: 200,
        easing: SILKY_EASE_OUT,
        useNativeDriver: true,
      });
      const curtainDown = Animated.timing(splashCurtainProgress, {
        toValue: 0,
        duration: 420,
        easing: Easing.bezier(0.36, 0, 0.18, 1),
        useNativeDriver: true,
      });
      exitAnimsRef.current = [canopyOut, bodyOut, footerOut, curtainDown];
      canopyOut.start();
      bodyOut.start();
      footerOut.start();
      curtainDown.start();
    });

    // Wait until the curtain completely fills the screen in calm solid purple,
    // THEN commit persistence + track updates + exiting state while nothing moves.
    scheduleExitTimer(() => {
      splashCurtainProgress.stopAnimation();
      splashCurtainProgress.setValue(0);
      setExiting(true);
      const homeAlreadyWarm = onPrepareConfirm ? onPrepareConfirm(group, track) : true;

      // Calm motionless breath on solid Royal-Violet so studyTrack commit and
      // Onboarding idle loop teardown finish completely before Home lifts.
      const settleMs = homeAlreadyWarm ? 140 : 320;
      scheduleExitTimer(() => {
        const homeCurtainReady = onRevealHome ? onRevealHome() : false;
        if (!homeCurtainReady) {
          onConfirm(group, track);
          return;
        }

        // Clear Onboarding cream backdrop & permanent dome behind the 100%-opaque
        // purple curtain (zero React re-render) so dissolving curtainLayerOpacity
        // melts cleanly onto HomeSurface identical full-screen purple with zero ghosting.
        underCurtainOpacity.setValue(0);

        // Identical 70..180ms static-backdrop dissolve as LaunchSplash -> Home.
        scheduleExitTimer(() => {
          const dissolve = Animated.timing(curtainLayerOpacity, {
            toValue: 0,
            duration: 110,
            easing: Easing.linear,
            useNativeDriver: true,
          });
          exitAnimsRef.current.push(dissolve);
          dissolve.start();
        }, 70);

        // Unmount Onboarding strictly after Home 920ms curtain lift and every
        // staggered Enter element have finished landing.
        scheduleExitTimer(() => {
          onConfirm(group, track);
        }, 1_320);
      }, settleMs);
    }, 430);
  };

  const chosenTrackMeta = selectedTrack
    ? STUDY_TRACKS.find((item) => item.id === selectedTrack) ?? null
    : null;

  // Dynamic Profu companion state reacting cleanly to every selection (steady during exit).
  const companion = useMemo((): { title: string; body: string; pose: MascotPose; tone: SpeechBubbleTone } => {
    if (tapChatIndex !== null) {
      const chat = PLAYFUL_TAPS[tapChatIndex];
      return { title: chat.title, body: chat.body, pose: chat.pose, tone: 'limeSoft' };
    }
    if (selectedGroup === '13_15_parental' && !parentalConfirmed) {
      return {
        title: 'Încă un mic pas!',
        body: 'Bifează acordul părintelui ca să pornim în siguranță.',
        pose: 'point',
        tone: 'peachSoft',
      };
    }
    if (canProceed && chosenTrackMeta) {
      return {
        title: `Profil: ${chosenTrackMeta.shortLabel}!`,
        body: 'Adaptez formulele, testele și simulările pe stilul tău.',
        pose: 'cheer',
        tone: 'limeSoft',
      };
    }
    if (selectedGroup === '16_plus') {
      return {
        title: 'Super! Ești gata.',
        body: 'Poți alege și profilul tău mai jos sau intrăm direct!',
        pose: 'cheer',
        tone: 'limeSoft',
      };
    }
    if (selectedGroup === '13_15_parental' && parentalConfirmed) {
      return {
        title: 'Perfect! Acord confirmat.',
        body: 'Apasă butonul verde și intrăm la rezolvat!',
        pose: 'cheer',
        tone: 'limeSoft',
      };
    }
    if (selectedGroup === 'parent') {
      return {
        title: 'Bine ai venit!',
        body: 'Explicăm clar pas cu pas, fără reclame și fără stres.',
        pose: 'cheer',
        tone: 'limeSoft',
      };
    }
    return {
      title: 'Salut! Ne cunoaștem?',
      body: 'Alege categoria de vârstă și intrăm direct la tablă.',
      pose: 'wave',
      tone: 'paper',
    };
  }, [canProceed, chosenTrackMeta, parentalConfirmed, selectedGroup, tapChatIndex]);

  const canopyHeight = hero.onboardingCanopyHeight;
  const fullCurtainHeight = Math.round(hero.height + hero.canopyRadius + 6);
  const fullCurtainRetractY = -Math.max(100, fullCurtainHeight - canopyHeight);
  const skyGradientEndY = Math.max(0.15, Math.min(1, canopyHeight / Math.max(1, fullCurtainHeight)));
  const isFullCurtainActive = (useFullSplashCurtain && !curtainSettled) || exitCurtainArmed || exitCurtainActive;

  // Strictly memoized Fabric-safe native transform interpolations.
  const canopyEnterStyle = useMemo(() => ({
    opacity: canopyEnter.interpolate({
      inputRange: [0, 0.45, 1],
      outputRange: [0, 1, 1],
      extrapolate: 'clamp',
    }),
    transform: [
      {
        translateY: canopyEnter.interpolate({
          inputRange: [0, 1],
          outputRange: [-62, 0],
          extrapolate: 'clamp',
        }),
      },
    ],
  }), [canopyEnter]);

  const fullCurtainOuterStyle = useMemo(() => ({
    opacity: curtainLayerOpacity,
    transform: [
      {
        translateY: splashCurtainProgress.interpolate({
          inputRange: [0, 1],
          outputRange: [0, fullCurtainRetractY],
          extrapolate: 'clamp',
        }),
      },
    ],
  }), [curtainLayerOpacity, fullCurtainRetractY, splashCurtainProgress]);

  const underCurtainStyle = useMemo(() => ({
    opacity: underCurtainOpacity,
  }), [underCurtainOpacity]);

  const fullCurtainInnerStyle = useMemo(() => ({
    transform: [
      {
        translateY: splashCurtainProgress.interpolate({
          inputRange: [0, 1],
          outputRange: [0, -fullCurtainRetractY],
          extrapolate: 'clamp',
        }),
      },
    ],
  }), [fullCurtainRetractY, splashCurtainProgress]);

  const curtainSplashBlendStyle = useMemo(() => ({
    opacity: splashCurtainProgress.interpolate({
      inputRange: [0, 0.82, 1],
      outputRange: [1, 0, 0],
      extrapolate: 'clamp',
    }),
  }), [splashCurtainProgress]);

  const curtainSettledGridStyle = useMemo(() => ({
    opacity: splashCurtainProgress.interpolate({
      inputRange: [0, 0.84, 1],
      outputRange: [0, 0, 1],
      extrapolate: 'clamp',
    }),
  }), [splashCurtainProgress]);

  const brandMarkEnterStyle = useMemo(() => ({
    opacity: brandMarkEnter,
  }), [brandMarkEnter]);

  const canopyExitStyle = useMemo(() => ({
    opacity: canopyExit.interpolate({
      inputRange: [0, 0.72, 1],
      outputRange: [1, 0, 0],
      extrapolate: 'clamp',
    }),
    transform: [
      {
        translateY: canopyExit.interpolate({
          inputRange: [0, 1],
          outputRange: [0, -16],
          extrapolate: 'clamp',
        }),
      },
      {
        scale: canopyExit.interpolate({
          inputRange: [0, 1],
          outputRange: [1, 0.96],
          extrapolate: 'clamp',
        }),
      },
    ],
  }), [canopyExit]);

  const mascotEnterStyle = useMemo(() => ({
    opacity: mascotEnter.interpolate({
      inputRange: [0, 0.5, 1],
      outputRange: [0, 1, 1],
      extrapolate: 'clamp',
    }),
    transform: [
      {
        translateY: mascotEnter.interpolate({
          inputRange: [0, 1],
          outputRange: [14, 0],
          extrapolate: 'clamp',
        }),
      },
      {
        scale: mascotEnter.interpolate({
          inputRange: [0, 1],
          outputRange: [0.8, 1],
          extrapolate: 'clamp',
        }),
      },
      {
        rotate: mascotEnter.interpolate({
          inputRange: [0, 1],
          outputRange: ['-6deg', '0deg'],
          extrapolate: 'clamp',
        }),
      },
    ],
  }), [mascotEnter]);

  const heroCopyEnterStyle = useMemo(() => ({
    opacity: heroCopyEnter.interpolate({
      inputRange: [0, 0.55, 1],
      outputRange: [0, 1, 1],
      extrapolate: 'clamp',
    }),
    transform: [
      {
        translateY: heroCopyEnter.interpolate({
          inputRange: [0, 1],
          outputRange: [14, 0],
          extrapolate: 'clamp',
        }),
      },
    ],
  }), [heroCopyEnter]);

  const sectionOneTitleStyle = useMemo(() => ({
    opacity: sectionOneTitleEnter.interpolate({
      inputRange: [0, 0.6, 1],
      outputRange: [0, 1, 1],
      extrapolate: 'clamp',
    }),
    transform: [
      {
        translateY: sectionOneTitleEnter.interpolate({
          inputRange: [0, 1],
          outputRange: [12, 0],
          extrapolate: 'clamp',
        }),
      },
    ],
  }), [sectionOneTitleEnter]);

  const tracksEnterStyle = useMemo(() => ({
    opacity: tracksEnter.interpolate({
      inputRange: [0, 0.55, 1],
      outputRange: [0, 1, 1],
      extrapolate: 'clamp',
    }),
    transform: [
      {
        translateY: tracksEnter.interpolate({
          inputRange: [0, 1],
          outputRange: [18, 0],
          extrapolate: 'clamp',
        }),
      },
    ],
  }), [tracksEnter]);

  const bodyExitStyle = useMemo(() => ({
    opacity: bodyExit.interpolate({
      inputRange: [0, 0.85, 1],
      outputRange: [1, 0, 0],
      extrapolate: 'clamp',
    }),
    transform: [
      {
        scale: bodyExit.interpolate({
          inputRange: [0, 1],
          outputRange: [1, 0.985],
          extrapolate: 'clamp',
        }),
      },
    ],
  }), [bodyExit]);

  const footerEnterStyle = useMemo(() => ({
    opacity: footerEnter.interpolate({
      inputRange: [0, 0.5, 1],
      outputRange: [0, 1, 1],
      extrapolate: 'clamp',
    }),
    transform: [
      {
        translateY: footerEnter.interpolate({
          inputRange: [0, 1],
          outputRange: [36, 0],
          extrapolate: 'clamp',
        }),
      },
    ],
  }), [footerEnter]);

  const footerExitStyle = useMemo(() => ({
    opacity: footerExit.interpolate({
      inputRange: [0, 0.85, 1],
      outputRange: [1, 0, 0],
      extrapolate: 'clamp',
    }),
    transform: [
      {
        translateY: footerExit.interpolate({
          inputRange: [0, 1],
          outputRange: [0, 10],
          extrapolate: 'clamp',
        }),
      },
    ],
  }), [footerExit]);

  const parentalRevealStyle = useMemo(() => ({
    opacity: parentalReveal.interpolate({
      inputRange: [0, 1],
      outputRange: [0, 1],
      extrapolate: 'clamp',
    }),
    transform: [
      {
        translateY: parentalReveal.interpolate({
          inputRange: [0, 1],
          outputRange: [-10, 0],
          extrapolate: 'clamp',
        }),
      },
      {
        scale: parentalReveal.interpolate({
          inputRange: [0, 1],
          outputRange: [0.96, 1],
          extrapolate: 'clamp',
        }),
      },
    ],
  }), [parentalReveal]);

  const ctaReadyStyle = useMemo(() => ({
    opacity: ctaReady.interpolate({
      inputRange: [0, 1],
      outputRange: [0.48, 1],
      extrapolate: 'clamp',
    }),
  }), [ctaReady]);

  const sheenEndX = Math.round(contentWidth + 90);
  const ctaSheenStyle = useMemo(() => ({
    opacity: ctaSheen.interpolate({
      inputRange: [0, 0.08, 0.14, 0.3, 0.36, 1],
      outputRange: [0, 0, 0.5, 0.5, 0, 0],
      extrapolate: 'clamp',
    }),
    transform: [
      {
        translateX: ctaSheen.interpolate({
          inputRange: [0, 0.08, 0.36, 1],
          outputRange: [-90, -90, sheenEndX, sheenEndX],
        }),
      },
      { skewX: '-22deg' },
    ],
  }), [ctaSheen, sheenEndX]);

  const celebrateRippleStyle = useMemo(() => ({
    opacity: celebrateBurst.interpolate({
      inputRange: [0, 0.16, 0.78, 1],
      outputRange: [0, 0.85, 0.2, 0],
      extrapolate: 'clamp',
    }),
    transform: [
      {
        scale: celebrateBurst.interpolate({
          inputRange: [0, 1],
          outputRange: [0.68, 1.48],
          extrapolate: 'clamp',
        }),
      },
    ],
  }), [celebrateBurst]);

  const sparkStyles = useMemo(() => CELEBRATION_SPARKS.map((spark) => ({
    opacity: celebrateBurst.interpolate({
      inputRange: [0, 0.16, 0.68, 1],
      outputRange: [0, 1, 0.88, 0],
      extrapolate: 'clamp',
    }),
    transform: [
      {
        translateX: celebrateBurst.interpolate({
          inputRange: [0, 1],
          outputRange: [0, spark.dx],
          extrapolate: 'clamp',
        }),
      },
      {
        translateY: celebrateBurst.interpolate({
          inputRange: [0, 1],
          outputRange: [0, spark.dy],
          extrapolate: 'clamp',
        }),
      },
      {
        scale: celebrateBurst.interpolate({
          inputRange: [0, 0.3, 1],
          outputRange: [0.3, 1.18, 0.72],
          extrapolate: 'clamp',
        }),
      },
      {
        rotate: celebrateBurst.interpolate({
          inputRange: [0, 1],
          outputRange: ['0deg', spark.rotate],
          extrapolate: 'clamp',
        }),
      },
    ],
  })), [celebrateBurst]);

  const mascotSize = hero.onboardingMascotSize;
  const spotlightSize = hero.onboardingSpotlightSize;

  return (
    <View
      pointerEvents={exiting ? 'none' : 'auto'}
      style={styles.safe}
    >
      {statusBarReady ? <StatusBar style="light" /> : null}
      <Animated.View pointerEvents="none" style={[styles.canvasLayer, underCurtainStyle]}>
        <ComicBackdrop />
      </Animated.View>

      {/* Permanent, rock-solid curved Royal-Violet 3D Liquid-Glass canopy backdrop (cleared behind opaque full-screen curtain before dissolve) */}
      <Animated.View
        pointerEvents="none"
        style={[styles.canopyBackdropWrap, underCurtainStyle]}
      >
        <Animated.View
          style={[
            styles.canopyBackdropShadow,
            { height: canopyHeight },
            canopyEnterStyle,
          ]}
        >
          <CachedOutsetShadow
            topFlat
            borderRadius={hero.canopyRadius}
            shadow={LIQUID_SHADOWS.canopyArchOutset}
            padTop={0}
            padX={0}
            padBottom={32}
          />
          <View
            style={[
              styles.canopyBackdrop,
              {
                height: canopyHeight,
                borderBottomLeftRadius: hero.canopyRadius,
                borderBottomRightRadius: hero.canopyRadius,
              },
            ]}
          >
            <RoyalHeroCanopyBackdrop
              width={hero.width}
              height={canopyHeight}
              rimRadius={hero.canopyRadius}
            />
          </View>
        </Animated.View>
      </Animated.View>

      {/* Temporary full-screen counter-translated Splash curtain (zIndex: 3, strictly behind live header & in front of lower canvas).
          Unmounts cleanly once docked onto the pixel-identical permanent canopy underneath! */}
      {isFullCurtainActive ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.splashCurtainOuter,
            {
              height: fullCurtainHeight,
              borderBottomLeftRadius: hero.canopyRadius,
              borderBottomRightRadius: hero.canopyRadius,
            },
            fullCurtainOuterStyle,
          ]}
        >
          <Animated.View
            style={[
              styles.curtainPinnedStage,
              { height: fullCurtainHeight },
              fullCurtainInnerStyle,
            ]}
          >
            <LinearGradient
              colors={ROYAL_HERO_GRADIENT}
              start={{ x: 0.08, y: 0 }}
              end={{ x: 0.92, y: skyGradientEndY }}
              style={styles.fill}
            />
            <Animated.View
              style={[
                styles.curtainPinnedCanopyGrid,
                { height: canopyHeight },
                curtainSettledGridStyle,
              ]}
            >
              <RoyalHeroCanopyBackdrop
                width={hero.width}
                height={canopyHeight}
                showGradient={false}
                showRim={false}
              />
            </Animated.View>
            <Animated.View style={[styles.fill, curtainSplashBlendStyle]}>
              <LinearGradient
                colors={ROYAL_HERO_GRADIENT}
                start={{ x: 0.08, y: 0 }}
                end={{ x: 0.92, y: 1 }}
                style={styles.fill}
              />
              <RoyalHeroCanopyBackdrop
                width={hero.width}
                height={fullCurtainHeight}
                showGradient={false}
                showRim={false}
              />
            </Animated.View>
          </Animated.View>
          <CachedInsetRelief
            topFlat
            borderRadius={hero.canopyRadius}
            shadow={LIQUID_SHADOWS.canopyArchInset}
            zIndex={2}
          />
        </Animated.View>
      ) : null}

      {/* Live hero header & Profu companion (zIndex: 4) */}
      <View style={styles.canopyExitWrap}>
        <Animated.View
          style={[
            styles.canopy,
            {
              height: canopyHeight,
              paddingTop: hero.topInset,
            },
            canopyEnterStyle,
          ]}
        >
          <View style={[styles.canopyInner, { width: hero.contentWidth, paddingTop: hero.headerTopPad }]}>
            {/* Top brand strip sharing exact circular Electric-Lime logo badge geometry with Home & Splash docking */}
            <View style={[styles.brandBar, { height: hero.headerHeight }]}>
              <View style={[styles.brandIdentity, hero.isVeryNarrow && styles.brandIdentityNarrow]}>
                <Animated.View style={[styles.brandMarkShadow, brandMarkEnterStyle]}>
                  <Animated.View style={canopyExitStyle}>
                    <CachedOutsetShadow
                      borderRadius={hero.logoBadgeSize / 2}
                      shadow={ONBOARDING_SHADOWS.logoOutset}
                      padTop={12}
                      padX={16}
                      padBottom={20}
                    />
                    <View
                      style={[
                        styles.brandMark,
                        {
                          width: hero.logoBadgeSize,
                          height: hero.logoBadgeSize,
                          borderRadius: hero.logoBadgeSize / 2,
                        },
                        (hero.compact || hero.isVeryNarrow) && styles.brandMarkCompact,
                      ]}
                    >
                      <CachedInsetRelief
                        borderRadius={hero.logoBadgeSize / 2}
                        shadow={ONBOARDING_SHADOWS.logoInset}
                        zIndex={1}
                      />
                      <Image
                        accessible={false}
                        source={bundledImageSource(require('../../../../assets/brand/profu_mark_v2.png'))}
                        resizeMode="contain"
                        fadeDuration={0}
                        style={{ width: hero.logoImageSize, height: hero.logoImageSize }}
                      />
                    </View>
                  </Animated.View>
                </Animated.View>
                <Animated.View style={[styles.brandTitleWrap, heroCopyEnterStyle]}>
                  <Animated.View style={[styles.brandTitleWrap, canopyExitStyle]}>
                    <Text
                      maxFontSizeMultiplier={1.25}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.72}
                      style={[styles.brandTitle, (hero.compact || hero.isVeryNarrow) && styles.brandTitleCompact]}
                    >
                      Profu’ <Text style={styles.brandTitleAccent}>de mate</Text>
                    </Text>
                  </Animated.View>
                </Animated.View>
              </View>

              <Animated.View style={heroCopyEnterStyle}>
                <Animated.View style={canopyExitStyle}>
                  <View
                    style={[
                      styles.statusBadge,
                      canProceed && styles.statusBadgeReady,
                    ]}
                  >
                    <Text
                      maxFontSizeMultiplier={1.08}
                      style={[styles.statusBadgeText, canProceed && styles.statusBadgeTextReady]}
                    >
                      {canProceed ? '✦ GATA DE START' : '✦ BUN VENIT'}
                    </Text>
                  </View>
                </Animated.View>
              </Animated.View>
            </View>

            {/* Live Profu companion row mirroring Home sky dialogue & spotlight mascot */}
            <Animated.View style={[styles.heroRow, compact && styles.heroRowCompact, canopyExitStyle]}>
              <Animated.View style={[styles.heroBubbleWrap, heroCopyEnterStyle]}>
                <SpeechBubble
                  variant="sky"
                  title={companion.title}
                  body={companion.body}
                  tone={companion.tone}
                  tail="none"
                  compact={compact}
                  messageKey={`${companion.title}:${companion.body}`}
                  onPress={handleMascotTap}
                />
              </Animated.View>

              <Animated.View
                style={[
                  styles.mascotWrap,
                  { width: mascotSize + 8, height: mascotSize + 6 },
                  mascotEnterStyle,
                ]}
              >
                <SpotlightAura size={spotlightSize} tone="onViolet" active={active && entranceSettled && !exiting} />
                <View
                  pointerEvents="none"
                  style={[
                    styles.mascotGlassDisc,
                    {
                      width: Math.round(mascotSize * 0.84),
                      height: Math.round(mascotSize * 0.84),
                      borderRadius: Math.round(mascotSize * 0.42),
                    },
                  ]}
                >
                  <CachedSurface
                    borderRadius={Math.round(mascotSize * 0.42)}
                    backgroundColor="rgba(255, 255, 255, 0.14)"
                    borderWidth={1.15}
                    borderColor="rgba(255, 255, 255, 0.30)"
                    shadow={LIQUID_SHADOWS.mascotStageSurface}
                    padTop={10}
                    padX={14}
                    padBottom={20}
                  />
                </View>
                <View pointerEvents="none" style={styles.mascotFloorGlow} />
                <Animated.View
                  pointerEvents="none"
                  style={[
                    styles.celebrateRipple,
                    { width: spotlightSize, height: spotlightSize, borderRadius: spotlightSize / 2 },
                    celebrateRippleStyle,
                  ]}
                />
                {CELEBRATION_SPARKS.map((spark, index) => (
                  <Animated.View
                    key={`${spark.symbol}-${index}`}
                    pointerEvents="none"
                    style={[styles.celebrateSparkAnchor, sparkStyles[index]]}
                  >
                    <Text
                      accessible={false}
                      style={[
                        styles.celebrateSparkGlyph,
                        { color: spark.color, fontSize: spark.size, lineHeight: spark.size + 3 },
                      ]}
                    >
                      {spark.symbol}
                    </Text>
                  </Animated.View>
                ))}
                <Mascot
                  pose={companion.pose}
                  size={mascotSize}
                  active={active && entranceSettled}
                  interactive={!exiting}
                  nudgeSignal={mascotNudge}
                  onPress={handleMascotTap}
                />
              </Animated.View>
            </Animated.View>
          </View>
        </Animated.View>
      </View>

      {/* Main setup workspace */}
      <Animated.View style={[styles.scrollExitWrap, bodyExitStyle]}>
        <ScrollView
          showsVerticalScrollIndicator={false}
          scrollEnabled={!exiting}
          style={styles.scroll}
          contentContainerStyle={[
            styles.scrollContent,
            compact && styles.scrollContentCompact,
            { paddingHorizontal: gutter },
          ]}
        >
          <View style={[styles.page, compact && styles.pageCompact, { maxWidth: contentWidth }]}>
            {/* Step 1: Age eligibility (privacy-minimized — never asks for date of birth) */}
            <View style={styles.section}>
              <Animated.View style={[styles.sectionHeader, sectionOneTitleStyle]}>
                <View style={styles.sectionTitleGroup}>
                  <View style={[styles.stepNumberPill, canProceed && styles.stepNumberPillDone]}>
                    {canProceed ? (
                      <MiniGlyph name="check" size={10} color={colors.ink} />
                    ) : (
                      <Text maxFontSizeMultiplier={1.05} style={styles.stepNumberText}>1</Text>
                    )}
                  </View>
                  <Text maxFontSizeMultiplier={1.15} style={styles.sectionKicker}>
                    CINE FOLOSEȘTE APLICAȚIA?
                  </Text>
                </View>
                <View style={[styles.requiredPill, canProceed && styles.requiredPillDone]}>
                  <Text
                    maxFontSizeMultiplier={1.05}
                    style={[styles.requiredPillText, canProceed && styles.requiredPillTextDone]}
                  >
                    {canProceed ? 'CONFIRMAT' : 'NECESAR'}
                  </Text>
                </View>
              </Animated.View>

              <View
                accessibilityRole="radiogroup"
                accessibilityLabel="Alege categoria de vârstă"
                style={styles.ageGrid}
              >
                {AGE_OPTIONS.map((option, index) => (
                  <AgeOptionCard
                    key={option.id}
                    option={option}
                    selected={selectedGroup === option.id}
                    disabled={exiting}
                    compact={compact}
                    reducedMotion={reducedMotion}
                    enterProgress={cardEnters[index]}
                    onSelect={handleSelectAge}
                  />
                ))}
              </View>

              {selectedGroup === '13_15_parental' ? (
                <Animated.View style={[styles.parentalBoxWrap, parentalRevealStyle]}>
                  <CachedOutsetShadow
                    borderRadius={20}
                    shadow={LIQUID_SHADOWS.cardOutsetSoft}
                    padTop={10}
                    padX={14}
                    padBottom={18}
                  />
                  <Pressable
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: parentalConfirmed, disabled: exiting }}
                    disabled={exiting}
                    onPress={handleToggleParental}
                    style={({ pressed }) => [
                      styles.parentalBox,
                      parentalConfirmed && styles.parentalBoxChecked,
                      pressed && styles.pressed,
                    ]}
                  >
                    <LinearGradient
                      pointerEvents="none"
                      colors={parentalConfirmed ? ['#FAFFE6', '#EAFFB5'] : ['#F5FEFF', '#E2F8FE']}
                      start={{ x: 0.5, y: 0 }}
                      end={{ x: 0.5, y: 1 }}
                      style={styles.fill}
                    />
                    <CachedInsetRelief
                      borderRadius={19}
                      shadow={LIQUID_SHADOWS.cardInsetSoft}
                      zIndex={1}
                    />
                    <View style={[styles.checkbox, parentalConfirmed && styles.checkboxChecked]}>
                      {parentalConfirmed ? <MiniGlyph name="check" size={13} color={colors.ink} /> : null}
                    </View>
                    <Text maxFontSizeMultiplier={1.2} style={styles.parentalText}>
                      Confirm că am acordul părintelui sau tutorelui legal pentru a folosi Profu’ de mate, inclusiv analiza AI.
                    </Text>
                  </Pressable>
                </Animated.View>
              ) : null}

              <Animated.View style={sectionOneTitleStyle}>
                <Text maxFontSizeMultiplier={1.15} style={styles.ageNote}>
                  Pentru elevi de cel puțin 13 ani și părinți · sub 13 ani doar împreună cu un părinte.
                </Text>
              </Animated.View>
            </View>

            {/* Step 2: Optional curriculum personalization + privacy assurance */}
            <Animated.View style={[styles.lowerCluster, tracksEnterStyle]}>
              <View style={styles.section}>
                <View style={styles.sectionHeader}>
                  <View style={styles.sectionTitleGroup}>
                    <View style={[styles.stepNumberPill, styles.stepNumberPillSoft, selectedTrack && styles.stepNumberPillDone]}>
                      {selectedTrack ? (
                        <MiniGlyph name="check" size={10} color={colors.ink} />
                      ) : (
                        <Text maxFontSizeMultiplier={1.05} style={styles.stepNumberTextSoft}>2</Text>
                      )}
                    </View>
                    <Text maxFontSizeMultiplier={1.15} style={styles.sectionKicker}>
                      PENTRU CE TE PREGĂTEȘTI?
                    </Text>
                  </View>
                  <View style={styles.optionalPill}>
                    <Text maxFontSizeMultiplier={1.05} style={styles.optionalPillText}>OPȚIONAL</Text>
                  </View>
                </View>

                <View style={styles.tracksWrap}>
                  {TRACK_CHIPS.map((item) => {
                    const activeTrack = selectedTrack === item.id;
                    return (
                      <View key={item.id} style={styles.trackChipWrap}>
                        <CachedOutsetShadow
                          borderRadius={radii.pill}
                          shadow={LIQUID_SHADOWS.cardOutsetSoft}
                          padTop={8}
                          padX={10}
                          padBottom={14}
                        />
                        <Pressable
                          accessibilityRole="button"
                          accessibilityState={{ selected: activeTrack, disabled: exiting }}
                          disabled={exiting}
                          onPress={() => handleToggleTrack(item.id)}
                          style={({ pressed }) => [
                            styles.trackChip,
                            activeTrack && styles.trackChipActive,
                            pressed && styles.pressed,
                          ]}
                        >
                          {activeTrack ? (
                            <LinearGradient
                              pointerEvents="none"
                              colors={['#8E49FF', '#6520EC', '#4812BE']}
                              start={{ x: 0.08, y: 0 }}
                              end={{ x: 0.92, y: 1 }}
                              style={styles.fill}
                            />
                          ) : (
                            <LinearGradient
                              pointerEvents="none"
                              colors={['#FFFFFF', '#F8F4FF']}
                              start={{ x: 0.5, y: 0 }}
                              end={{ x: 0.5, y: 1 }}
                              style={styles.fill}
                            />
                          )}
                          <CachedInsetRelief
                            borderRadius={radii.pill}
                            shadow={LIQUID_SHADOWS.cardInsetSoft}
                            zIndex={1}
                          />
                          {activeTrack ? (
                            <View style={styles.trackCheckDot}>
                              <MiniGlyph name="check" size={10} color={colors.ink} />
                            </View>
                          ) : (
                            <View style={[styles.trackAccentDot, { backgroundColor: item.dot }]} />
                          )}
                          <Text
                            maxFontSizeMultiplier={1.15}
                            numberOfLines={1}
                            adjustsFontSizeToFit
                            minimumFontScale={0.78}
                            style={[styles.trackChipText, activeTrack && styles.trackChipTextActive]}
                          >
                            {item.label}
                          </Text>
                        </Pressable>
                      </View>
                    );
                  })}
                </View>

                <Text maxFontSizeMultiplier={1.15} style={styles.trackHint}>
                  {chosenTrackMeta
                    ? `Adaptăm formulele, testele și simulările pentru ${chosenTrackMeta.shortLabel}.`
                    : 'Poți alege acum sau mai târziu din aplicație — formulele și simulările se adaptează instant.'}
                </Text>
              </View>

              {/* Compact 3D Liquid-Glass privacy & safety reassurance */}
              <View style={styles.safetyBarWrap}>
                <CachedOutsetShadow
                  borderRadius={20}
                  shadow={LIQUID_SHADOWS.cardOutsetSoft}
                  padTop={10}
                  padX={14}
                  padBottom={18}
                />
                <View style={styles.safetyBar}>
                  <LinearGradient
                    pointerEvents="none"
                    colors={['#FFFFFF', '#FBF8FF']}
                    start={{ x: 0.5, y: 0 }}
                    end={{ x: 0.5, y: 1 }}
                    style={styles.fill}
                  />
                  <CachedInsetRelief borderRadius={19} shadow={LIQUID_SHADOWS.cardInsetSoft} zIndex={1} />
                  <View style={styles.safetyIcon}>
                    <CachedSurface
                      borderRadius={13}
                      backgroundColor={colors.limeSoft}
                      shadow={LIQUID_SHADOWS.orbMintSurface}
                      padTop={6}
                      padX={8}
                      padBottom={10}
                    />
                    <View style={styles.frontLayer}>
                      <AppIcon name="privacy" size={22} />
                    </View>
                  </View>
                  <Text maxFontSizeMultiplier={1.15} style={styles.safetyText}>
                    Nu cerem data nașterii. Fotografiază doar probleme de matematică, fără fețe sau date personale.
                  </Text>
                </View>
              </View>
            </Animated.View>
          </View>
        </ScrollView>
      </Animated.View>

      {/* Elevated CTA footer rising smoothly on entrance and gliding out on confirm */}
      <Animated.View style={[styles.footerExitWrap, footerExitStyle]}>
        <Animated.View
          style={[
            styles.footer,
            { paddingHorizontal: gutter, paddingBottom: Math.max(insets.bottom, 12) },
            footerEnterStyle,
          ]}
        >
          <View style={[styles.footerInner, { maxWidth: contentWidth }]}>
            <Animated.View style={[styles.ctaWrap, ctaReadyStyle]}>
              <ComicButton
                title="Începe să rezolvi"
                tone="lime"
                trailingIcon="next"
                compact
                disabled={!canProceed}
                dimWhenDisabled={false}
                accessibilityHint="Confirmă selecția și intră în aplicație"
                onPress={handleSubmit}
              />
              {canProceed && !exiting && !reducedMotion ? (
                <View pointerEvents="none" style={styles.ctaSheenClip}>
                  <Animated.View style={[styles.ctaSheenBar, ctaSheenStyle]} />
                </View>
              ) : null}
            </Animated.View>

            <Pressable
              accessibilityRole="link"
              accessibilityLabel="Citește Termenii și Politica de confidențialitate"
              disabled={exiting}
              onPress={() => {
                if (exitLock.current) return;
                Haptics.selection();
                onOpenLegal();
              }}
              style={({ pressed }) => [styles.legalBtn, pressed && styles.pressed]}
            >
              <Text maxFontSizeMultiplier={1.15} style={styles.legalText}>
                Continuând, accepți <Text style={styles.legalLink}>Termenii și Confidențialitatea</Text>.
              </Text>
            </Pressable>
          </View>
        </Animated.View>
      </Animated.View>
    </View>
  );
});

const styles = StyleSheet.create({
  safe: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'transparent',
    zIndex: 5,
  },
  canvasLayer: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: colors.canvas,
    zIndex: 0,
  },
  fill: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  scrollExitWrap: { flex: 1, minHeight: 0, zIndex: 1 },
  scroll: { flex: 1 },
  footerExitWrap: { zIndex: 2 },
  canopyBackdropWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 3,
  },
  canopyBackdropShadow: {
    width: '100%',
    position: 'relative',
  },
  canopyBackdrop: {
    width: '100%',
    overflow: 'hidden',
    position: 'relative',
    zIndex: 1,
  },
  splashCurtainOuter: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 3,
    overflow: 'hidden',
    backgroundColor: colors.splashRoyal,
  },
  curtainPinnedStage: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    overflow: 'hidden',
  },
  curtainPinnedCanopyGrid: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    overflow: 'hidden',
  },
  canopyExitWrap: { zIndex: 4 },

  canopy: {
    width: '100%',
    position: 'relative',
  },
  canopyInner: {
    alignSelf: 'center',
  },
  brandBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  brandIdentity: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    flexShrink: 1,
    minWidth: 0,
  },
  brandIdentityNarrow: {
    gap: 6,
  },
  brandMarkShadow: {
    position: 'relative',
    flexShrink: 0,
  },
  brandMark: {
    backgroundColor: '#FFFFFF',
    borderWidth: 2.5,
    borderColor: colors.lime,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    position: 'relative',
    zIndex: 1,
  },
  brandMarkCompact: {
    borderWidth: 2,
  },
  brandTitleWrap: {
    flexShrink: 1,
    minWidth: 0,
  },
  brandTitle: {
    fontFamily: fonts.display,
    fontSize: 23,
    lineHeight: 27,
    color: colors.paper,
    letterSpacing: -0.35,
    textShadowColor: 'rgba(24, 6, 68, 0.28)',
    textShadowOffset: { width: 0, height: 1.5 },
    textShadowRadius: 3,
  },
  brandTitleCompact: {
    fontSize: 18,
    lineHeight: 22,
  },
  brandTitleAccent: {
    color: colors.lime,
  },
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4.5,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    borderWidth: 1.1,
    borderColor: 'rgba(216, 255, 62, 0.56)',
    position: 'relative',
    flexShrink: 0,
  },
  statusBadgeReady: {
    backgroundColor: colors.lime,
    borderColor: '#FFFFFF',
  },
  statusBadgeText: {
    ...typography.kicker,
    fontSize: 9.5,
    lineHeight: 12,
    color: colors.lime,
    includeFontPadding: false,
    zIndex: 2,
  },
  statusBadgeTextReady: {
    color: colors.ink,
  },
  heroRow: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  heroRowCompact: {
    marginTop: 4,
    gap: 8,
  },
  heroBubbleWrap: {
    flex: 1,
    minWidth: 0,
  },
  mascotWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    flexShrink: 0,
  },
  mascotGlassDisc: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mascotFloorGlow: {
    position: 'absolute',
    bottom: 2,
    width: 58,
    height: 12,
    borderRadius: 999,
    backgroundColor: 'rgba(20, 6, 66, 0.28)',
  },
  celebrateRipple: {
    position: 'absolute',
    borderWidth: 3,
    borderColor: colors.lime,
  },
  celebrateSparkAnchor: {
    position: 'absolute',
  },
  celebrateSparkGlyph: {
    fontFamily: fonts.display,
    includeFontPadding: false,
  },

  scrollContent: {
    paddingTop: 18,
    paddingBottom: 20,
  },
  scrollContentCompact: {
    paddingTop: 13,
    paddingBottom: 18,
  },
  page: {
    width: '100%',
    alignSelf: 'center',
    gap: 18,
  },
  pageCompact: {
    gap: 13,
  },
  lowerCluster: {
    gap: 14,
  },

  section: {
    gap: 10,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  sectionTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    flexShrink: 1,
    minWidth: 0,
  },
  stepNumberPill: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: colors.violet,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  stepNumberPillSoft: {
    backgroundColor: colors.violetSoft,
  },
  stepNumberPillDone: {
    backgroundColor: colors.lime,
    borderWidth: 1.2,
    borderColor: '#8BB509',
  },
  stepNumberText: {
    fontFamily: fonts.display,
    fontSize: 11,
    lineHeight: 13,
    color: colors.paper,
    includeFontPadding: false,
  },
  stepNumberTextSoft: {
    fontFamily: fonts.display,
    fontSize: 11,
    lineHeight: 13,
    color: colors.violetDeep,
    includeFontPadding: false,
  },
  sectionKicker: {
    ...typography.kicker,
    fontSize: 10.8,
    color: colors.violetDeep,
  },
  requiredPill: {
    paddingHorizontal: 8.5,
    paddingVertical: 2.5,
    borderRadius: radii.pill,
    backgroundColor: colors.violetSoft,
  },
  requiredPillDone: {
    backgroundColor: colors.limeSoft,
  },
  requiredPillText: {
    ...typography.kicker,
    fontSize: 8.5,
    lineHeight: 11,
    color: colors.violetDeep,
  },
  requiredPillTextDone: {
    color: colors.limeDeep,
  },
  optionalPill: {
    paddingHorizontal: 8.5,
    paddingVertical: 2.5,
    borderRadius: radii.pill,
    backgroundColor: '#F3EEFF',
  },
  optionalPillText: {
    ...typography.kicker,
    fontSize: 8.5,
    lineHeight: 11,
    color: colors.inkMuted,
  },

  ageGrid: {
    flexDirection: 'row',
    gap: 9,
  },
  ageCardCol: {
    flex: 1,
    minWidth: 0,
  },
  ageCardScaleWrap: {
    position: 'relative',
  },
  frontLayer: {
    zIndex: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ageCard: {
    minHeight: 114,
    borderRadius: 22,
    borderWidth: 1.3,
    borderColor: '#FFFFFF',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 10,
    paddingVertical: 11,
    justifyContent: 'space-between',
    gap: 8,
    overflow: 'hidden',
    position: 'relative',
    zIndex: 1,
  },
  ageCardCompact: {
    minHeight: 100,
    borderRadius: 19,
    paddingHorizontal: 9,
    paddingVertical: 9,
    gap: 6,
  },
  selectedOverlayLayer: {
    zIndex: 1,
  },
  ageCardGlowLime: {
    position: 'absolute',
    width: 96,
    height: 96,
    borderRadius: 48,
    bottom: -48,
    right: -28,
    backgroundColor: 'rgba(216, 255, 62, 0.2)',
  },
  ageCardTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    zIndex: 2,
  },
  ageIconMedallion: {
    width: 40,
    height: 40,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  ageIconMedallionCompact: {
    width: 34,
    height: 34,
    borderRadius: 12,
  },
  ageIconTint: {
    position: 'absolute',
    top: 1,
    right: 1,
    bottom: 1,
    left: 1,
    zIndex: 1,
  },
  ageIconSelectedRing: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderWidth: 1.4,
    borderColor: 'rgba(216, 255, 62, 0.92)',
    zIndex: 1,
  },
  ageRadioSlot: {
    width: 21,
    height: 21,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  ageCheck: {
    width: 21,
    height: 21,
    borderRadius: 11,
    backgroundColor: colors.lime,
    borderWidth: 1.4,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ageCheckOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
  },
  ageRadioEmpty: {
    width: 19,
    height: 19,
    borderRadius: 10,
    borderWidth: 1.6,
    borderColor: '#D4C5F5',
    backgroundColor: '#FAF7FF',
  },
  ageCopy: {
    position: 'relative',
    zIndex: 2,
  },
  ageCopyLayer: {
    gap: 1.5,
  },
  ageCopySelectedOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
  ageTitle: {
    fontFamily: fonts.display,
    fontSize: 16.5,
    lineHeight: 20,
    color: colors.ink,
  },
  ageTitleCompact: {
    fontSize: 15,
    lineHeight: 18.5,
  },
  ageTitleSelected: {
    color: colors.paper,
  },
  ageSubtitle: {
    fontFamily: fonts.bodyMedium,
    fontSize: 11,
    lineHeight: 14,
    color: colors.inkSoft,
  },
  ageSubtitleSelected: {
    color: 'rgba(244, 238, 255, 0.92)',
  },

  parentalBoxWrap: {
    position: 'relative',
  },
  parentalBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 13,
    borderRadius: 20,
    borderWidth: 1.3,
    borderColor: '#FFFFFF',
    backgroundColor: '#EFFDFE',
    overflow: 'hidden',
    position: 'relative',
    zIndex: 1,
  },
  parentalBoxChecked: {
    borderColor: '#E9FF9E',
    backgroundColor: '#F4FFCC',
  },
  checkbox: {
    width: 23,
    height: 23,
    borderRadius: 8,
    borderWidth: 1.8,
    borderColor: colors.cyanDeep,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
    flexShrink: 0,
    zIndex: 2,
  },
  checkboxChecked: {
    borderColor: '#7EA508',
    backgroundColor: colors.lime,
  },
  parentalText: {
    flex: 1,
    fontFamily: fonts.bodyMedium,
    color: colors.ink,
    fontSize: 12.5,
    lineHeight: 17.5,
    zIndex: 2,
  },
  ageNote: {
    fontFamily: fonts.body,
    fontSize: 11.5,
    lineHeight: 15.5,
    color: colors.inkMuted,
  },

  tracksWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  trackChipWrap: {
    position: 'relative',
  },
  trackChip: {
    minHeight: 38,
    borderRadius: radii.pill,
    borderWidth: 1.2,
    borderColor: '#FFFFFF',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 13,
    paddingVertical: 7,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6.5,
    overflow: 'hidden',
    position: 'relative',
    zIndex: 1,
  },
  trackChipActive: {
    borderColor: 'rgba(255, 255, 255, 0.34)',
    backgroundColor: colors.violet,
  },
  trackAccentDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    zIndex: 2,
  },
  trackCheckDot: {
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: colors.lime,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
  trackChipText: {
    fontFamily: fonts.bodyBold,
    fontSize: 12.5,
    lineHeight: 16,
    color: colors.ink,
    includeFontPadding: false,
    zIndex: 2,
  },
  trackChipTextActive: {
    color: colors.paper,
  },
  trackHint: {
    fontFamily: fonts.body,
    fontSize: 11.5,
    lineHeight: 16,
    color: colors.inkSoft,
  },

  safetyBarWrap: {
    position: 'relative',
  },
  safetyBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 20,
    borderWidth: 1.25,
    borderColor: '#FFFFFF',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 12,
    paddingVertical: 10,
    overflow: 'hidden',
    position: 'relative',
    zIndex: 1,
  },
  safetyIcon: {
    width: 36,
    height: 36,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    position: 'relative',
    zIndex: 2,
  },
  safetyText: {
    flex: 1,
    fontFamily: fonts.body,
    fontSize: 11.8,
    lineHeight: 16.2,
    color: colors.inkSoft,
    zIndex: 2,
  },

  footer: {
    paddingTop: 10,
    backgroundColor: colors.canvas,
    borderTopWidth: 1,
    borderTopColor: 'rgba(124, 60, 255, 0.09)',
  },
  footerInner: {
    width: '100%',
    alignSelf: 'center',
    gap: 6,
  },
  ctaWrap: {
    position: 'relative',
  },
  ctaSheenClip: {
    position: 'absolute',
    top: 2,
    right: 2,
    bottom: 2,
    left: 2,
    borderRadius: radii.pill,
    overflow: 'hidden',
  },
  ctaSheenBar: {
    position: 'absolute',
    top: -10,
    bottom: -10,
    width: 56,
    backgroundColor: 'rgba(255, 255, 255, 0.56)',
  },
  legalBtn: {
    minHeight: 34,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  legalText: {
    fontFamily: fonts.body,
    fontSize: 11.8,
    lineHeight: 16,
    color: colors.inkSoft,
    textAlign: 'center',
  },
  legalLink: {
    fontFamily: fonts.bodyBold,
    color: colors.violetDeep,
  },
  pressed: { opacity: 0.88, transform: [{ scale: 0.985 }] },
});
