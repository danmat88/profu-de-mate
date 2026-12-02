import { useFocusEffect } from '@react-navigation/native';
import type { StackScreenProps } from '@react-navigation/stack';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Haptics from '../../../shared/services/haptics';
import * as ImagePicker from 'expo-image-picker';
import { LinearGradient } from 'expo-linear-gradient';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, AppState, BackHandler, Linking, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaFrame, useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { beginAppTransition } from '../../../shared/context/TransitionMotionContext';
import { AppIcon } from '../../../shared/ui/AppIcon';
import {
  CachedInsetRelief,
  CachedOutsetShadow,
  LIQUID_SHADOWS,
} from '../../../shared/ui/CachedRelief';
import { Chip } from '../../../shared/ui/Chip';
import { ComicBackdrop } from '../../../shared/ui/ComicBackdrop';
import { ComicButton } from '../../../shared/ui/ComicButton';
import { IconButton } from '../../../shared/ui/IconButton';
import { Mascot } from '../../../shared/ui/Mascot';
import { PlayfulLoader } from '../../../shared/ui/PlayfulLoader';
import { PressableScale } from '../../../shared/ui/PressableScale';
import { CHECK_HERO_GRADIENT, ROYAL_HERO_GRADIENT, RoyalHeroCanopyBackdrop } from '../../../shared/ui/RoyalHeroCanopyBackdrop';
import { SpotlightAura } from '../../../shared/ui/SpotlightAura';
import { Text } from '../../../shared/ui/Typography';
import { useReducedMotion } from '../../../shared/hooks/useReducedMotion';
import { useResponsiveLayout } from '../../../shared/hooks/useResponsiveLayout';
import {
  cosinePingPongRange,
  cosinePulseRange,
  createNativeLoop,
  SILKY_EASE_IN,
  SILKY_EASE_OUT,
  WAVE_INPUT_17,
} from '../../../shared/motion/nativeMotion';
import { recordDiagnosticError } from '../../../shared/services/diagnostics';
import { withDeadline } from '../../../shared/utils/latestTask';
import { getCachedCameraPermission, setCachedCameraPermission } from '../services/cameraPermissionCache';
import { deleteTransientCapturedSource } from '../services/temporaryImages';
import { colors, fonts, radii } from '../../../shared/theme';
import type { CaptureSource, FlowMode, RootStackParamList } from '../../../shared/types';

type Props = StackScreenProps<RootStackParamList, 'Capture'>;

const SHUTTER_AURA_OPACITY = cosinePulseRange(0.24, 0.54);
const SHUTTER_AURA_SCALE = cosinePulseRange(0.98, 1.13);
const SHUTTER_BUTTON_SCALE = cosinePulseRange(1, 1.028);

const ZOOM_PRESETS = [
  { label: '1×', value: 0 },
  { label: '1.5×', value: 0.12 },
  { label: '2×', value: 0.25 },
] as const;

function CloseGlyph() {
  return (
    <Svg accessible={false} width={22} height={22} viewBox="0 0 24 24">
      <Path d="M6 6l12 12M18 6L6 18" stroke={colors.paper} strokeWidth={2.6} strokeLinecap="round" />
    </Svg>
  );
}

export function CaptureScreen({ navigation, route }: Props) {
  const frame = useSafeAreaFrame();
  const responsiveLayout = useResponsiveLayout(frame);
  const liveInsets = useSafeAreaInsets();
  const { gutter, isVeryShort, isShort, isCompact } = responsiveLayout;
  const reducedMotion = useReducedMotion();
  const [permission, requestPermission, getPermission] = useCameraPermissions();
  const [transitionSettled, setTransitionSettled] = useState(reducedMotion);
  const [activeMode, setActiveMode] = useState<FlowMode>(route.params.mode);
  const [torch, setTorch] = useState(false);
  const [zoomIndex, setZoomIndex] = useState(0);
  const [showHelp, setShowHelp] = useState(false);
  const [screenSize, setScreenSize] = useState({ width: frame.width, height: frame.height });
  const [finderHeight, setFinderHeight] = useState(isShort ? 236 : 268);
  const [isFocused, setIsFocused] = useState(true);
  const [cameraTeardownHeld, setCameraTeardownHeld] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraFailed, setCameraFailed] = useState(false);
  const [cameraSessionKey, setCameraSessionKey] = useState(0);
  const [pictureSize, setPictureSize] = useState<string | undefined>(undefined);
  const [appActive, setAppActive] = useState(() => AppState.currentState === 'active');
  const [galleryPickerOpen, setGalleryPickerOpen] = useState(false);
  const [working, setWorking] = useState(false);
  const [captureError, setCaptureError] = useState<string | null>(null);
  const scan = useRef(new Animated.Value(0)).current;
  const shutterPulse = useRef(new Animated.Value(0)).current;
  const shutterBlink = useRef(new Animated.Value(0)).current;
  const helpPop = useRef(new Animated.Value(0)).current;
  const cameraPreviewEntrance = useRef(new Animated.Value(0)).current;
  const scanOpacity = useRef(new Animated.Value(0)).current;
  const cameraRef = useRef<CameraView | null>(null);
  const teardownTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasEnteredOnce = useRef(false);
  const capturing = useRef(false);
  const galleryPickerLocked = useRef(false);
  const focusedRef = useRef(true);
  const isCheck = activeMode === 'check';
  const scanTravel = Math.max(48, (finderHeight - 52) / 2);
  const topSpace = Math.max(liveInsets.top, 0);
  const bottomSpace = Math.max(liveInsets.bottom, 12);
  const zoomValue = ZOOM_PRESETS[zoomIndex]?.value ?? 0;
  const effectivePermission = permission ?? getCachedCameraPermission();
  const showPermissionPrompt = effectivePermission !== null && !effectivePermission.granted;
  const showScannerChrome = effectivePermission?.granted === true;

  useEffect(() => {
    if (permission) setCachedCameraPermission(permission);
  }, [permission]);

  useEffect(() => {
    setActiveMode(route.params.mode);
  }, [route.params.mode]);

  useEffect(() => {
    if (!isFocused || transitionSettled) return undefined;
    if (reducedMotion) {
      setTransitionSettled(true);
      return undefined;
    }
    let active = true;
    let raf1 = 0;
    let raf2 = 0;
    let settleTimer: ReturnType<typeof setTimeout> | null = null;
    const settleAfterTransition = () => {
      if (!active) return;
      raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => {
          settleTimer = setTimeout(() => {
            if (active) setTransitionSettled(true);
          }, 80);
        });
      });
    };
    const unsubscribe = navigation.addListener('transitionEnd', (event) => {
      if (!event.data.closing) settleAfterTransition();
    });
    // Returning via back-pop from Review does not fire an opening transitionEnd,
    // so use a snappy 180ms settle on re-entry instead of waiting 620ms.
    const fallbackMs = hasEnteredOnce.current ? 180 : 620;
    const fallback = setTimeout(() => {
      if (active) {
        hasEnteredOnce.current = true;
        setTransitionSettled(true);
      }
    }, fallbackMs);
    return () => {
      active = false;
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
      if (settleTimer) clearTimeout(settleTimer);
      clearTimeout(fallback);
      unsubscribe();
    };
  }, [isFocused, navigation, reducedMotion, transitionSettled]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => {
      setAppActive(next === 'active');
    });
    return () => subscription.remove();
  }, []);

  const cameraMounted = Boolean(
    permission?.granted && (isFocused || cameraTeardownHeld) && transitionSettled && appActive && !galleryPickerOpen,
  );

  // Reset cameraReady whenever CameraView unmounts (including gallery picker or
  // app backgrounding) so returning remounts cleanly with the startup watchdog armed.
  useEffect(() => {
    if (cameraMounted) return;
    setCameraReady(false);
    cameraPreviewEntrance.stopAnimation();
    cameraPreviewEntrance.setValue(0);
  }, [cameraMounted, cameraPreviewEntrance]);

  // Watchdog: if Android CameraX silently fails to emit onCameraReady within
  // 5 seconds, surface the retry button instead of leaving the shutter stuck.
  useEffect(() => {
    if (!cameraMounted || cameraReady || cameraFailed) return undefined;
    const watchdog = setTimeout(() => {
      setCameraFailed(true);
      setCaptureError('Camera nu a pornit la timp. Apasă butonul de mai jos ca să încerci din nou.');
    }, 5_000);
    return () => clearTimeout(watchdog);
  }, [cameraFailed, cameraMounted, cameraReady, cameraSessionKey]);

  useFocusEffect(useCallback(() => {
    if (teardownTimer.current) {
      clearTimeout(teardownTimer.current);
      teardownTimer.current = null;
    }
    setCameraTeardownHeld(false);
    capturing.current = false;
    galleryPickerLocked.current = false;
    setWorking(false);
    setCaptureError(null);
    setCameraFailed(false);
    setIsFocused(true);
    focusedRef.current = true;
    shutterBlink.setValue(0);
    return () => {
      focusedRef.current = false;
      setCameraTeardownHeld(true);
      setIsFocused(false);
      scanOpacity.stopAnimation();
      scan.stopAnimation();
      shutterPulse.stopAnimation();
      shutterBlink.stopAnimation();
      scanOpacity.setValue(0);
      shutterBlink.setValue(0);
      // Defer CameraX unbind until the outgoing slide/fade transition finishes
      // so Android never freezes the UI thread inside cameraProvider.unbindAll().
      teardownTimer.current = setTimeout(() => {
        teardownTimer.current = null;
        if (!focusedRef.current) {
          setCameraTeardownHeld(false);
          setCameraReady(false);
          if (!reducedMotion) setTransitionSettled(false);
          cameraPreviewEntrance.stopAnimation();
          cameraPreviewEntrance.setValue(0);
        }
      }, 460);
    };
  }, [cameraPreviewEntrance, reducedMotion, scan, scanOpacity, shutterBlink, shutterPulse]));

  useEffect(() => () => {
    if (teardownTimer.current) {
      clearTimeout(teardownTimer.current);
      teardownTimer.current = null;
    }
  }, []);

  useEffect(() => {
    if (!isFocused || permission?.granted) return undefined;
    let previous = AppState.currentState;
    const subscription = AppState.addEventListener('change', (next) => {
      const returning = (previous === 'background' || previous === 'inactive') && next === 'active';
      previous = next;
      if (returning) void getPermission().catch(() => undefined);
    });
    return () => subscription.remove();
  }, [getPermission, isFocused, permission?.granted]);

  useEffect(() => {
    if (reducedMotion || !isFocused || !cameraReady) {
      shutterPulse.stopAnimation();
      shutterPulse.setValue(0);
      return;
    }
    const breathing = createNativeLoop(shutterPulse, 2_600);
    breathing.start();
    return () => {
      breathing.stop();
      shutterPulse.stopAnimation();
    };
  }, [cameraReady, isFocused, reducedMotion, shutterPulse]);

  useEffect(() => {
    if (!isFocused || !transitionSettled || showPermissionPrompt) {
      scan.stopAnimation();
      scan.setValue(0);
      scanOpacity.setValue(0);
      return;
    }
    if (reducedMotion) {
      scan.setValue(0.25);
      scanOpacity.setValue(0.92);
      return;
    }
    const fadeIn = Animated.timing(scanOpacity, {
      toValue: 0.96,
      duration: 240,
      easing: SILKY_EASE_OUT,
      useNativeDriver: true,
    });
    const scanning = createNativeLoop(scan, 3_200);
    fadeIn.start();
    scanning.start();
    return () => {
      fadeIn.stop();
      scanning.stop();
      scan.stopAnimation();
    };
  }, [isFocused, reducedMotion, scan, scanOpacity, showPermissionPrompt, transitionSettled]);

  const revealCamera = useCallback(() => {
    hasEnteredOnce.current = true;
    setCameraReady(true);
    setCameraFailed(false);
    setCaptureError(null);
    if (!pictureSize && cameraRef.current?.getAvailablePictureSizesAsync) {
      void cameraRef.current.getAvailablePictureSizesAsync()
        .then((sizes) => {
          // Pick a crisp 2000-2600px longest-edge capture size when available
          // so 50MP+ sensors do not allocate massive multi-hundred-MB bitmaps.
          const parsed = sizes
            .map((raw) => {
              const match = raw.match(/^(\d+)x(\d+)$/i);
              if (!match) return null;
              const w = Number(match[1]);
              const h = Number(match[2]);
              return { raw, max: Math.max(w, h) };
            })
            .filter((item): item is { raw: string; max: number } => item !== null && item.max >= 1600)
            .sort((a, b) => a.max - b.max);
          const optimal = parsed.find((item) => item.max >= 2000 && item.max <= 2800) ?? parsed[0];
          if (optimal && focusedRef.current) setPictureSize(optimal.raw);
        })
        .catch(() => undefined);
    }
    if (reducedMotion) {
      cameraPreviewEntrance.setValue(1);
      return;
    }
    Animated.timing(cameraPreviewEntrance, {
      toValue: 1,
      duration: 220,
      easing: SILKY_EASE_OUT,
      useNativeDriver: true,
    }).start();
  }, [cameraPreviewEntrance, pictureSize, reducedMotion]);

  const triggerShutterBlink = useCallback(() => {
    if (reducedMotion) return;
    shutterBlink.stopAnimation();
    shutterBlink.setValue(0.75);
    Animated.timing(shutterBlink, {
      toValue: 0,
      duration: 180,
      easing: SILKY_EASE_OUT,
      useNativeDriver: true,
    }).start();
  }, [reducedMotion, shutterBlink]);

  const acceptImage = useCallback((raw: { uri: string; width: number; height: number }, source: CaptureSource) => {
    if (capturing.current) return;
    capturing.current = true;
    setWorking(true);
    setCaptureError(null);
    const image = { ...raw, source };
    Haptics.notification(Haptics.NotificationFeedbackType.Success);
    beginAppTransition();
    navigation.navigate('Review', { mode: activeMode, image });
  }, [activeMode, navigation]);

  const takePhoto = async () => {
    if (capturing.current || galleryPickerLocked.current || working) return;
    if (!permission?.granted) {
      await requestPermission();
      return;
    }
    if (cameraFailed) {
      cameraRef.current = null;
      setCameraReady(false);
      setCameraFailed(false);
      setCaptureError(null);
      setCameraSessionKey((value) => value + 1);
      return;
    }
    if (!cameraReady || !cameraRef.current) {
      setCaptureError('Camera încă pornește. Așteaptă o clipă și încearcă din nou.');
      return;
    }

    try {
      capturing.current = true;
      setWorking(true);
      setCaptureError(null);
      Haptics.impact(Haptics.ImpactFeedbackStyle.Medium);
      triggerShutterBlink();
      const photo = await withDeadline(
        cameraRef.current.takePictureAsync({ quality: 0.86, skipProcessing: false, shutterSound: true }),
        10_000,
        'Camera nu a răspuns la timp.',
      );
      if (!focusedRef.current) {
        if (photo?.uri) deleteTransientCapturedSource(photo.uri);
        capturing.current = false;
        setWorking(false);
        return;
      }
      if (
        !photo?.uri
        || !Number.isFinite(photo.width)
        || photo.width <= 0
        || !Number.isFinite(photo.height)
        || photo.height <= 0
      ) {
        if (photo?.uri) deleteTransientCapturedSource(photo.uri);
        throw new Error('Fotografia capturată nu are dimensiuni valide.');
      }
      capturing.current = false;
      acceptImage(photo, 'camera');
    } catch {
      capturing.current = false;
      setWorking(false);
      setCaptureError('Nu am putut face fotografia. Ține telefonul nemișcat și încearcă din nou.');
      Haptics.notification(Haptics.NotificationFeedbackType.Error);
    }
  };

  const pickFromGallery = useCallback(async () => {
    if (capturing.current || galleryPickerLocked.current || working) return;
    galleryPickerLocked.current = true;
    setGalleryPickerOpen(true);
    setWorking(true);
    setCaptureError(null);
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        allowsMultipleSelection: false,
        quality: 1,
        exif: false,
      });
      if (!focusedRef.current || result.canceled) {
        const unusedUri = result.assets?.[0]?.uri;
        if (unusedUri) deleteTransientCapturedSource(unusedUri);
        return;
      }
      const asset = result.assets?.[0];
      if (!asset?.uri || asset.width <= 0 || asset.height <= 0) {
        if (asset?.uri) deleteTransientCapturedSource(asset.uri);
        setCaptureError('Fotografia aleasă nu poate fi citită. Alege altă imagine.');
        return;
      }
      acceptImage(asset, 'gallery');
    } catch {
      if (focusedRef.current) {
        setCaptureError('Galeria nu a putut fi deschisă. Încearcă din nou.');
        Haptics.notification(Haptics.NotificationFeedbackType.Error);
      }
    } finally {
      galleryPickerLocked.current = false;
      setGalleryPickerOpen(false);
      if (!capturing.current) setWorking(false);
    }
  }, [acceptImage, working]);

  const closeHelp = useCallback(() => {
    if (reducedMotion) { setShowHelp(false); return; }
    Animated.timing(helpPop, { toValue: 0, duration: 150, easing: SILKY_EASE_IN, useNativeDriver: true }).start(() => setShowHelp(false));
  }, [helpPop, reducedMotion]);

  useEffect(() => {
    if (!isFocused) return;
    if (!showHelp && !working) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (working) return true;
      closeHelp();
      return true;
    });
    return () => subscription.remove();
  }, [closeHelp, isFocused, showHelp, working]);

  const toggleHelp = () => {
    Haptics.selection();
    if (showHelp) { closeHelp(); return; }
    setCaptureError(null);
    setShowHelp(true);
    if (reducedMotion) {
      helpPop.setValue(1);
      return;
    }
    helpPop.setValue(0);
    Animated.timing(helpPop, { toValue: 1, duration: 220, easing: SILKY_EASE_OUT, useNativeDriver: true }).start();
  };

  const handleModeSwitch = (nextMode: FlowMode) => {
    if (nextMode === activeMode || working) return;
    Haptics.selection();
    setActiveMode(nextMode);
  };

  const scanBeamStyle = useMemo(
    () => ({
      opacity: scanOpacity,
      transform: [
        {
          translateY: scan.interpolate({
            inputRange: WAVE_INPUT_17,
            outputRange: cosinePingPongRange(-scanTravel, scanTravel),
          }),
        },
      ],
    }),
    [scan, scanOpacity, scanTravel],
  );

  const shutterAuraStyle = useMemo(
    () => ({
      opacity: shutterPulse.interpolate({
        inputRange: WAVE_INPUT_17,
        outputRange: SHUTTER_AURA_OPACITY,
      }),
      transform: [
        {
          scale: shutterPulse.interpolate({
            inputRange: WAVE_INPUT_17,
            outputRange: SHUTTER_AURA_SCALE,
          }),
        },
      ],
    }),
    [shutterPulse],
  );

  const shutterScaleStyle = useMemo(
    () => ({
      transform: [
        {
          scale: shutterPulse.interpolate({
            inputRange: WAVE_INPUT_17,
            outputRange: SHUTTER_BUTTON_SCALE,
          }),
        },
      ],
    }),
    [shutterPulse],
  );

  const helpBubbleStyle = useMemo(
    () => ({
      opacity: helpPop,
      transform: [
        {
          translateY: helpPop.interpolate({
            inputRange: [0, 1],
            outputRange: [12, 0],
          }),
        },
      ],
    }),
    [helpPop],
  );

  // Compute exact viewfinder cutout rectangle for the 4-panel dimmed surround
  const finderRect = useMemo(() => {
    const W = screenSize.width;
    const H = screenSize.height;
    if (W <= 0 || H <= 0) return null;
    const areaTop = topSpace + (isVeryShort ? 74 : 88);
    const areaBottom = bottomSpace + (isCompact ? 196 : 218);
    const availW = Math.max(0, W - (gutter + 4) * 2);
    const availH = Math.max(0, H - areaTop - areaBottom);
    if (availW <= 0 || availH <= 0) return null;
    const ratio = isCheck ? 1.06 : 1.42;
    const width = Math.min(availW, availH * ratio);
    const height = width / ratio;
    const x = (W - width) / 2;
    const y = areaTop + (availH - height) / 2;
    return { x, y, width, height };
  }, [bottomSpace, gutter, isCheck, isCompact, isVeryShort, screenSize.height, screenSize.width, topSpace]);

  return (
    <View
      style={[styles.safe, isCheck && styles.safeCheck]}
      onLayout={(event) => {
        const { width, height } = event.nativeEvent.layout;
        setScreenSize((current) => (
          Math.abs(current.width - width) < 0.5 && Math.abs(current.height - height) < 0.5
            ? current
            : { width, height }
        ));
      }}
    >
      {/* Warm Royal-Violet / Berry placeholder gradient visible for ~120ms while CameraX initializes */}
      <LinearGradient
        pointerEvents="none"
        colors={isCheck ? ['#3A0B28', '#22071A', '#170512'] : ['#240C5E', '#150838', '#0E0626']}
        start={{ x: 0.2, y: 0 }}
        end={{ x: 0.8, y: 1 }}
        style={StyleSheet.absoluteFill}
      />

      {cameraMounted ? (
        <Animated.View style={[styles.cameraLayer, { opacity: cameraPreviewEntrance }]}>
          <CameraView
            key={cameraSessionKey}
            ref={cameraRef}
            style={StyleSheet.absoluteFill}
            facing="back"
            flash="off"
            enableTorch={torch}
            zoom={zoomValue}
            pictureSize={pictureSize}
            mode="picture"
            animateShutter={false}
            onCameraReady={revealCamera}
            onMountError={(event) => {
              setCameraReady(false);
              setCameraFailed(true);
              setCaptureError('Camera nu a putut porni. Apasă butonul de mai jos ca să încerci din nou.');
              recordDiagnosticError('camera_mount', event);
            }}
          />
        </Animated.View>
      ) : null}

      {/* Pure-GPU 4-region viewfinder surround — zero full-screen CPU SVG bitmap */}
      {showScannerChrome && finderRect && screenSize.width > 0 && screenSize.height > 0 ? (
        <View pointerEvents="none" style={styles.scrimHost}>
          <View
            style={[
              styles.scrimBand,
              isCheck && styles.scrimBandCheck,
              { top: 0, left: 0, right: 0, height: finderRect.y },
            ]}
          />
          <View
            style={[
              styles.scrimBand,
              isCheck && styles.scrimBandCheck,
              { top: finderRect.y + finderRect.height, left: 0, right: 0, bottom: 0 },
            ]}
          />
          <View
            style={[
              styles.scrimBand,
              isCheck && styles.scrimBandCheck,
              { top: finderRect.y, left: 0, width: finderRect.x, height: finderRect.height },
            ]}
          />
          <View
            style={[
              styles.scrimBand,
              isCheck && styles.scrimBandCheck,
              { top: finderRect.y, left: finderRect.x + finderRect.width, right: 0, height: finderRect.height },
            ]}
          />
          <LinearGradient
            colors={isCheck
              ? ['rgba(72, 10, 42, 0.80)', 'rgba(72, 10, 42, 0)']
              : ['rgba(36, 10, 106, 0.80)', 'rgba(36, 10, 106, 0)']}
            style={[styles.topGradient, { height: topSpace + 116 }]}
          />
          <LinearGradient
            colors={isCheck
              ? ['rgba(58, 9, 36, 0)', 'rgba(58, 9, 36, 0.72)', '#2D071F']
              : ['rgba(28, 9, 86, 0)', 'rgba(34, 10, 104, 0.72)', '#1A0752']}
            style={[styles.bottomGradient, { height: bottomSpace + (isCompact ? 228 : 250) }]}
          />
        </View>
      ) : null}

      {/* Top Chrome: Close · Live Mode Toggle (Rezolvă / Verifică) · Torch */}
      <View style={[styles.topBar, { top: topSpace + 4, paddingHorizontal: gutter }]}>
        <IconButton
          label="Închide camera"
          disabled={working}
          dimWhenDisabled={false}
          onPress={() => {
            beginAppTransition();
            navigation.goBack();
          }}
          dark
          size={44}
          backdrop={
            <CachedOutsetShadow
              borderRadius={22}
              shadow={LIQUID_SHADOWS.canopyGlassOutset}
              padTop={5}
              padX={7}
              padBottom={12}
            />
          }
        >
          <CloseGlyph />
        </IconButton>

        <View style={styles.modeSwitchWrap}>
          <CachedOutsetShadow borderRadius={radii.pill} shadow={LIQUID_SHADOWS.canopyGlassOutset} padTop={4} padX={7} padBottom={12} />
          <View style={[styles.modeSwitch, isCheck && styles.modeSwitchCheck]}>
            <LinearGradient
              pointerEvents="none"
              colors={isCheck
                ? ['rgba(181, 23, 91, 0.62)', 'rgba(116, 14, 58, 0.82)']
                : ['rgba(104, 40, 240, 0.62)', 'rgba(54, 14, 152, 0.82)']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={StyleSheet.absoluteFill}
            />
            <CachedInsetRelief borderRadius={radii.pill} shadow={LIQUID_SHADOWS.canopyGlassInset} zIndex={0} />
            <Pressable
              accessibilityRole="tab"
              accessibilityState={{ selected: !isCheck }}
              accessibilityLabel="Mod Rezolvă problema"
              onPress={() => handleModeSwitch('solve')}
              style={[styles.modeTab, !isCheck && styles.modeTabActive]}
            >
              <View style={[styles.modeTabDot, !isCheck ? styles.modeTabDotSolve : styles.modeTabDotIdle]} />
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78} maxFontSizeMultiplier={1.15} style={[styles.modeTabText, !isCheck && styles.modeTabTextActive]}>
                Rezolvă
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="tab"
              accessibilityState={{ selected: isCheck }}
              accessibilityLabel="Mod Verifică rezolvarea"
              onPress={() => handleModeSwitch('check')}
              style={[styles.modeTab, isCheck && styles.modeTabActive]}
            >
              <View style={[styles.modeTabDot, isCheck ? styles.modeTabDotCheck : styles.modeTabDotIdle]} />
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78} maxFontSizeMultiplier={1.15} style={[styles.modeTabText, isCheck && styles.modeTabTextActive]}>
                Verifică
              </Text>
            </Pressable>
          </View>
        </View>

        {showScannerChrome ? (
          <IconButton
            label={torch ? 'Oprește lanterna' : 'Pornește lanterna'}
            disabled={working || !permission?.granted}
            dimWhenDisabled={false}
            active={torch}
            dark={!torch}
            onPress={() => { Haptics.selection(); setTorch((value) => !value); }}
            size={44}
            backdrop={
              <CachedOutsetShadow
                borderRadius={22}
                shadow={torch ? LIQUID_SHADOWS.limeOutset : LIQUID_SHADOWS.canopyGlassOutset}
                padTop={5}
                padX={7}
                padBottom={12}
              />
            }
          >
            <AppIcon name="flash" size={26} />
          </IconButton>
        ) : <View style={{ width: 44, height: 44 }} />}
      </View>

      {/* Precision Viewfinder Cutout + Optical Scan Beam + Shutter Blink */}
      {showScannerChrome ? (
        finderRect ? (
          <View
            pointerEvents="none"
            onLayout={(event) => setFinderHeight(event.nativeEvent.layout.height)}
            style={[
              styles.finder,
              isCheck && styles.finderCheck,
              {
                left: finderRect.x,
                top: finderRect.y,
                width: finderRect.width,
                height: finderRect.height,
              },
            ]}
          >
            <Animated.View
              pointerEvents="none"
              style={[styles.scanBeamWrap, scanBeamStyle]}
            >
              <LinearGradient
                colors={isCheck
                  ? ['rgba(255,212,71,0)', 'rgba(255,212,71,0.38)', 'rgba(255,212,71,0)']
                  : ['rgba(216,255,62,0)', 'rgba(216,255,62,0.34)', 'rgba(216,255,62,0)']}
                style={styles.scanAura}
              />
              <View style={[styles.scanLine, isCheck && styles.scanLineCheck]} />
            </Animated.View>

            <Animated.View
              pointerEvents="none"
              style={[styles.shutterBlinkOverlay, { opacity: shutterBlink }]}
            />

            <View style={[styles.corner, styles.cornerTL, isCheck && styles.cornerCheck]} />
            <View style={[styles.corner, styles.cornerTR, isCheck && styles.cornerCheck]} />
            <View style={[styles.corner, styles.cornerBL, isCheck && styles.cornerCheck]} />
            <View style={[styles.corner, styles.cornerBR, isCheck && styles.cornerCheck]} />
          </View>
        ) : null
      ) : showPermissionPrompt ? (
        <View style={styles.permissionScreen}>
          <ComicBackdrop />
          <View style={styles.permissionCanopyOuter}>
            <CachedOutsetShadow
              topFlat
              borderRadius={34}
              shadow={LIQUID_SHADOWS.canopyArchOutset}
              padTop={0}
              padX={0}
              padBottom={32}
            />
            <View style={[styles.permissionCanopy, { paddingTop: topSpace + (isVeryShort ? 66 : 78) }]}>
              <RoyalHeroCanopyBackdrop
                colors={isCheck ? CHECK_HERO_GRADIENT : ROYAL_HERO_GRADIENT}
                topLeftAccent={isCheck ? '#FFD84D' : '#43D6E6'}
                bottomRightAccent={isCheck ? '#FF9E68' : '#D8FF3E'}
                rimRadius={34}
              />
              <View style={[styles.permissionMascot, isVeryShort && styles.permissionMascotShort]}>
                <SpotlightAura size={isVeryShort ? 114 : 138} tone="onViolet" active />
                <Mascot pose="point" size={isVeryShort ? 104 : 124} active />
              </View>
            </View>
          </View>

          <ScrollView
            style={styles.permissionScroll}
            bounces={false}
            overScrollMode="never"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={[styles.permissionBody, { paddingBottom: bottomSpace + 16, paddingHorizontal: gutter + 6 }]}
          >
            <View style={styles.permissionCardWrap}>
              <CachedOutsetShadow
                borderRadius={28}
                shadow={LIQUID_SHADOWS.cardOutset}
                padTop={12}
                padX={16}
                padBottom={22}
              />
              <View style={styles.permissionCard}>
                <LinearGradient
                  pointerEvents="none"
                  colors={['#FFFFFF', '#FBF8FF']}
                  start={{ x: 0.5, y: 0 }}
                  end={{ x: 0.5, y: 1 }}
                  style={StyleSheet.absoluteFill}
                />
                <CachedInsetRelief borderRadius={27} shadow={LIQUID_SHADOWS.cardInset} zIndex={0} />
                <Chip
                  label="ACCES CAMERĂ"
                  tone={isCheck ? 'gold' : 'lime'}
                  style={styles.frontLayer}
                />
                <Text style={styles.permissionTitle}>Activează camera</Text>
                <Text style={styles.permissionText}>
                  Avem nevoie de ea numai când fotografiezi un exercițiu.
                </Text>
              </View>
            </View>

            <View style={styles.permissionActions}>
              <ComicButton
                compact
                title={effectivePermission?.canAskAgain !== false ? 'Permite accesul' : 'Deschide setările'}
                trailingIcon="next"
                tone={isCheck ? 'gold' : 'lime'}
                onPress={() => {
                  if (effectivePermission?.canAskAgain !== false) void requestPermission();
                  else void Linking.openSettings();
                }}
              />
              <PressableScale
                accessibilityRole="button"
                accessibilityLabel="Alege o fotografie din galerie"
                disabled={working}
                dimWhenDisabled={false}
                haptic="selection"
                onPress={() => void pickFromGallery()}
                backdrop={
                  <CachedOutsetShadow
                    borderRadius={radii.pill}
                    shadow={LIQUID_SHADOWS.cardOutsetSoft}
                    padTop={8}
                    padX={12}
                    padBottom={16}
                  />
                }
                style={styles.permissionGalleryWrap}
                contentStyle={styles.permissionGallery}
              >
                <LinearGradient
                  pointerEvents="none"
                  colors={['#FFFFFF', '#F5EEFF']}
                  start={{ x: 0.5, y: 0 }}
                  end={{ x: 0.5, y: 1 }}
                  style={StyleSheet.absoluteFill}
                />
                <CachedInsetRelief borderRadius={radii.pill} shadow={LIQUID_SHADOWS.cardInsetSoft} zIndex={0} />
                <View style={styles.frontLayer}>
                  <AppIcon name="gallery" size={26} />
                </View>
                <Text style={styles.permissionGalleryText}>Alege din galerie</Text>
              </PressableScale>
            </View>
          </ScrollView>
        </View>
      ) : null}

      {/* Bottom Studio Dock: Zoom (1× / 1.5× / 2×) + Hint + Galerie · Shutter · Ajutor */}
      {showScannerChrome ? (
        <View style={[styles.bottomChrome, { bottom: bottomSpace + 10, paddingHorizontal: gutter + 10 }]}>
          <View style={styles.utilityRow}>
            <View style={styles.zoomBar}>
              {ZOOM_PRESETS.map((preset, idx) => {
                const active = idx === zoomIndex;
                return (
                  <Pressable
                    key={preset.label}
                    accessibilityRole="button"
                    accessibilityLabel={`Mărire ${preset.label}`}
                    accessibilityState={{ selected: active }}
                    disabled={working}
                    onPress={() => {
                      if (idx === zoomIndex) return;
                      Haptics.selection();
                      setZoomIndex(idx);
                    }}
                    style={[styles.zoomChip, active && (isCheck ? styles.zoomChipActiveCheck : styles.zoomChipActive)]}
                  >
                    <Text style={[styles.zoomText, active && styles.zoomTextActive]}>
                      {preset.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View style={styles.captureGuideRow}>
            <View style={[styles.captureGuideDot, isCheck && styles.captureGuideDotCheck]} />
            <Text maxFontSizeMultiplier={1.15} style={styles.captureHint}>
              {isCheck ? 'Prinde enunțul și rezolvarea ta' : 'Încadrează exercițiul în fereastră'}
            </Text>
          </View>

          <View style={styles.controls}>
            <View style={styles.sideControl}>
              <PressableScale
                accessibilityRole="button"
                accessibilityLabel="Alege din galerie"
                disabled={working}
                dimWhenDisabled={false}
                pressedScale={0.94}
                haptic="selection"
                onPress={() => void pickFromGallery()}
                backdrop={
                  <CachedOutsetShadow
                    borderRadius={20}
                    shadow={LIQUID_SHADOWS.canopyGlassOutset}
                    padTop={4}
                    padX={6}
                    padBottom={12}
                  />
                }
                contentStyle={styles.sideIcon}
              >
                <LinearGradient
                  pointerEvents="none"
                  colors={['rgba(255, 255, 255, 0.28)', 'rgba(255, 255, 255, 0.12)']}
                  start={{ x: 0.5, y: 0 }}
                  end={{ x: 0.5, y: 1 }}
                  style={StyleSheet.absoluteFill}
                />
                <CachedInsetRelief borderRadius={20} shadow={LIQUID_SHADOWS.canopyGlassInset} zIndex={0} />
                <View style={styles.frontLayer}>
                  <AppIcon name="gallery" size={30} />
                </View>
              </PressableScale>
              <Text style={styles.sideLabel}>Galerie</Text>
            </View>

            <View style={styles.shutterStage}>
              <SpotlightAura size={isCompact ? 86 : 96} tone={isCheck ? 'peach' : 'lime'} />
              <Animated.View
                pointerEvents="none"
                style={[
                  styles.shutterAura,
                  isCheck && styles.shutterAuraCheck,
                  shutterAuraStyle,
                ]}
              />
              <Animated.View style={shutterScaleStyle}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={cameraFailed ? 'Repornește camera' : 'Fă fotografia'}
                  disabled={working}
                  onPress={() => void takePhoto()}
                  style={({ pressed }) => [
                    styles.shutterOuter,
                    isCheck && styles.shutterOuterCheck,
                    isCompact && styles.shutterOuterCompact,
                    pressed && styles.shutterPressed,
                  ]}
                >
                  <View style={[styles.shutterInner, isCheck && styles.shutterInnerCheck, isCompact && styles.shutterInnerCompact]}>
                    <LinearGradient
                      colors={isCheck
                        ? ['#FFE98A', '#FFD04A', '#F4AA1C']
                        : ['#F2FF82', '#D8FF3E', '#B5EB0A']}
                      start={{ x: 0.12, y: 0 }}
                      end={{ x: 0.88, y: 1 }}
                      style={StyleSheet.absoluteFill}
                    />
                    <CachedInsetRelief
                      borderRadius={isCompact ? 30 : 34}
                      shadow={isCheck ? LIQUID_SHADOWS.goldInset : LIQUID_SHADOWS.limeInset}
                      zIndex={0}
                    />
                    <View style={styles.frontLayer}>
                      {working
                        ? <PlayfulLoader micro />
                        : cameraFailed
                          ? <AppIcon name="retake" size={38} />
                          : <View style={styles.shutterLensRing} />}
                    </View>
                  </View>
                </Pressable>
              </Animated.View>
            </View>

            <View style={styles.sideControl}>
              <PressableScale
                accessibilityRole="button"
                accessibilityLabel="Ajutor pentru fotografie"
                accessibilityState={{ expanded: showHelp }}
                pressedScale={0.94}
                haptic="selection"
                onPress={toggleHelp}
                backdrop={
                  <CachedOutsetShadow
                    borderRadius={20}
                    shadow={showHelp
                      ? (isCheck ? LIQUID_SHADOWS.goldOutset : LIQUID_SHADOWS.limeOutset)
                      : LIQUID_SHADOWS.canopyGlassOutset}
                    padTop={4}
                    padX={6}
                    padBottom={12}
                  />
                }
                contentStyle={[styles.sideIcon, showHelp && (isCheck ? styles.sideIconActiveCheck : styles.sideIconActive)]}
              >
                <LinearGradient
                  pointerEvents="none"
                  colors={showHelp
                    ? (isCheck ? ['#FFE98A', '#FFD04A', '#F4AA1C'] : ['#F2FF82', '#D8FF3E', '#B5EB0A'])
                    : ['rgba(255, 255, 255, 0.28)', 'rgba(255, 255, 255, 0.12)']}
                  start={{ x: 0.5, y: 0 }}
                  end={{ x: 0.5, y: 1 }}
                  style={StyleSheet.absoluteFill}
                />
                <CachedInsetRelief
                  borderRadius={20}
                  shadow={showHelp
                    ? (isCheck ? LIQUID_SHADOWS.goldInset : LIQUID_SHADOWS.limeInset)
                    : LIQUID_SHADOWS.canopyGlassInset}
                  zIndex={0}
                />
                <View style={styles.frontLayer}>
                  <AppIcon name="help" size={30} />
                </View>
              </PressableScale>
              <Text style={styles.sideLabel}>Ajutor</Text>
            </View>
          </View>
        </View>
      ) : null}

      {captureError ? (
        <View
          accessibilityRole="alert"
          style={[
            styles.errorBannerWrap,
            showScannerChrome
              ? { bottom: bottomSpace + (isCompact ? 204 : 224), left: gutter, right: gutter }
              : { top: topSpace + 74, left: gutter, right: gutter },
          ]}
        >
          <CachedOutsetShadow borderRadius={18} shadow={LIQUID_SHADOWS.roseSoftOutset} padTop={4} padX={8} padBottom={12} />
          <View style={styles.errorBanner}>
            <LinearGradient
              pointerEvents="none"
              colors={['#FF6C84', '#E13458']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={StyleSheet.absoluteFill}
            />
            <CachedInsetRelief borderRadius={18} shadow={LIQUID_SHADOWS.canopyGlassInset} zIndex={0} />
            <Text style={styles.errorText}>{captureError}</Text>
          </View>
        </View>
      ) : null}

      {showHelp ? (
        <Animated.View style={[styles.helpBubbleWrap, { left: gutter, right: gutter, bottom: bottomSpace + (isCompact ? 200 : 222) }, helpBubbleStyle]}>
          <CachedOutsetShadow borderRadius={26} shadow={LIQUID_SHADOWS.cardOutset} padTop={10} padX={14} padBottom={20} />
          <View style={styles.helpBubble}>
            <LinearGradient
              pointerEvents="none"
              colors={['#FFFFFF', '#FBF8FF']}
              start={{ x: 0.5, y: 0 }}
              end={{ x: 0.5, y: 1 }}
              style={StyleSheet.absoluteFill}
            />
            <CachedInsetRelief borderRadius={25} shadow={LIQUID_SHADOWS.cardInset} zIndex={0} />
            <View style={[styles.helpIcon, isCheck && styles.helpIconCheck]}>
              <AppIcon name="hint" size={32} />
            </View>
            <View style={styles.helpCopy}>
              <Text style={styles.helpTitle}>Pentru o fotografie clară</Text>
              <Text style={styles.helpText}>
                {isCheck
                  ? 'Ține telefonul paralel cu foaia, folosește 1.5× pentru scris mic și include atât enunțul, cât și pașii tăi.'
                  : 'Ține telefonul paralel cu foaia, aprinde lanterna dacă e umbră și prinde tot enunțul în cadru.'}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Închide ajutorul"
              hitSlop={9}
              onPress={toggleHelp}
              style={styles.helpClose}
            >
              <CloseGlyph />
            </Pressable>
          </View>
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, width: '100%', backgroundColor: '#140933', overflow: 'hidden' },
  safeCheck: { backgroundColor: '#24081B' },
  cameraLayer: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  scrimHost: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, zIndex: 3 },
  scrimBand: { position: 'absolute', backgroundColor: 'rgba(18, 7, 52, 0.52)' },
  scrimBandCheck: { backgroundColor: 'rgba(46, 8, 30, 0.52)' },
  topGradient: { position: 'absolute', top: 0, left: 0, right: 0 },
  bottomGradient: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  frontLayer: { zIndex: 2 },
  topBar: {
    position: 'absolute',
    zIndex: 20,
    left: 0,
    right: 0,
    height: 60,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  modeSwitchWrap: { flex: 1, maxWidth: 224, position: 'relative' },
  modeSwitch: {
    height: 42,
    borderRadius: radii.pill,
    borderWidth: 1.15,
    borderColor: 'rgba(255, 255, 255, 0.34)',
    padding: 3,
    flexDirection: 'row',
    alignItems: 'center',
    overflow: 'hidden',
    position: 'relative',
  },
  modeSwitchCheck: { borderColor: 'rgba(255, 232, 168, 0.44)' },
  modeTab: {
    flex: 1,
    height: '100%',
    borderRadius: radii.pill,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 8,
    zIndex: 2,
  },
  modeTabActive: { backgroundColor: '#FFFFFF' },
  modeTabDot: { width: 7, height: 7, borderRadius: 4 },
  modeTabDotSolve: { backgroundColor: colors.violet },
  modeTabDotCheck: { backgroundColor: colors.berry },
  modeTabDotIdle: { backgroundColor: 'rgba(255, 255, 255, 0.5)' },
  modeTabText: { fontFamily: fonts.bodyBold, fontSize: 12.5, color: 'rgba(255, 255, 255, 0.90)' },
  modeTabTextActive: { color: colors.ink },
  finder: {
    position: 'absolute',
    zIndex: 5,
    borderRadius: 4,
    borderWidth: 1.2,
    borderColor: 'rgba(255, 255, 255, 0.28)',
    overflow: 'hidden',
  },
  finderCheck: { borderColor: 'rgba(255, 224, 130, 0.38)' },
  scanBeamWrap: {
    position: 'absolute',
    top: '50%',
    left: 16,
    right: 16,
    height: 22,
    marginTop: -11,
    justifyContent: 'center',
  },
  scanAura: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: 11,
  },
  scanLine: { height: 2.8, borderRadius: 2, backgroundColor: colors.lime },
  scanLineCheck: { backgroundColor: colors.gold },
  shutterBlinkOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: '#FFFFFF',
  },
  corner: { position: 'absolute', width: 34, height: 34, borderColor: colors.lime },
  cornerCheck: { borderColor: colors.gold },
  cornerTL: { left: 0, top: 0, borderLeftWidth: 4.5, borderTopWidth: 4.5, borderTopLeftRadius: 6 },
  cornerTR: { right: 0, top: 0, borderRightWidth: 4.5, borderTopWidth: 4.5, borderTopRightRadius: 6 },
  cornerBL: { left: 0, bottom: 0, borderLeftWidth: 4.5, borderBottomWidth: 4.5, borderBottomLeftRadius: 6 },
  cornerBR: { right: 0, bottom: 0, borderRightWidth: 4.5, borderBottomWidth: 4.5, borderBottomRightRadius: 6 },
  bottomChrome: { position: 'absolute', zIndex: 20, left: 0, right: 0, alignItems: 'center', gap: 7 },
  utilityRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  zoomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    padding: 3.5,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.28)',
    backgroundColor: 'rgba(18, 7, 52, 0.56)',
  },
  zoomChip: {
    minWidth: 44,
    height: 28,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
  zoomChipActive: { backgroundColor: colors.lime },
  zoomChipActiveCheck: { backgroundColor: colors.gold },
  zoomText: { fontFamily: fonts.bodyBold, fontSize: 11.5, color: 'rgba(255, 255, 255, 0.88)' },
  zoomTextActive: { color: colors.ink },
  captureGuideRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  captureGuideDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.lime },
  captureGuideDotCheck: { backgroundColor: colors.gold },
  captureHint: { fontFamily: fonts.bodyBold, color: '#F5F0FF', fontSize: 12, lineHeight: 16, textAlign: 'center' },
  controls: { width: '100%', height: 100, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sideControl: { width: 74, minHeight: 76, alignItems: 'center', justifyContent: 'center', gap: 5 },
  sideIcon: {
    width: 56,
    height: 52,
    borderRadius: 20,
    borderWidth: 1.2,
    borderColor: 'rgba(255, 255, 255, 0.34)',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    position: 'relative',
  },
  sideIconActive: { borderColor: '#F4FFA6' },
  sideIconActiveCheck: { borderColor: '#FFF4B8' },
  sideLabel: { fontFamily: fonts.bodyBold, color: '#F5F0FF', fontSize: 11.5, letterSpacing: 0.15 },
  shutterStage: { width: 106, height: 100, alignItems: 'center', justifyContent: 'center' },
  shutterAura: {
    position: 'absolute',
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: 'rgba(216, 255, 62, 0.24)',
  },
  shutterAuraCheck: {
    backgroundColor: 'rgba(255, 212, 71, 0.28)',
  },
  shutterOuter: {
    width: 84,
    height: 84,
    borderRadius: 42,
    borderWidth: 3.5,
    borderColor: 'rgba(255, 255, 255, 0.96)',
    backgroundColor: 'rgba(42, 14, 126, 0.42)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  shutterOuterCheck: {
    backgroundColor: 'rgba(116, 14, 62, 0.42)',
  },
  shutterOuterCompact: { width: 76, height: 76, borderRadius: 38 },
  shutterInner: {
    width: 68,
    height: 68,
    borderRadius: 34,
    borderWidth: 1.2,
    borderColor: 'rgba(255, 255, 255, 0.78)',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    position: 'relative',
  },
  shutterInnerCheck: { borderColor: 'rgba(255, 248, 220, 0.82)' },
  shutterInnerCompact: { width: 60, height: 60, borderRadius: 30 },
  shutterLensRing: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2.25,
    borderColor: 'rgba(23, 19, 55, 0.26)',
  },
  shutterPressed: { transform: [{ scale: 0.91 }] },
  permissionScreen: { flex: 1, zIndex: 10, backgroundColor: colors.canvas },
  permissionCanopyOuter: { position: 'relative', zIndex: 1 },
  permissionCanopy: {
    borderBottomLeftRadius: 34,
    borderBottomRightRadius: 34,
    paddingBottom: 22,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    position: 'relative',
  },
  permissionMascot: { width: 146, height: 138, alignItems: 'center', justifyContent: 'center', position: 'relative' },
  permissionMascotShort: { width: 122, height: 112 },
  permissionScroll: { flex: 1, zIndex: 2 },
  permissionBody: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: 18, paddingTop: 14 },
  permissionCardWrap: { width: '100%', maxWidth: 356, position: 'relative' },
  permissionCard: {
    borderRadius: 28,
    borderWidth: 1.4,
    borderColor: '#FFFFFF',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    paddingHorizontal: 22,
    paddingVertical: 22,
    overflow: 'hidden',
    position: 'relative',
    zIndex: 1,
  },
  permissionTitle: { fontFamily: fonts.display, color: colors.ink, fontSize: 25, lineHeight: 30, textAlign: 'center', marginTop: 10, zIndex: 2 },
  permissionText: { maxWidth: 300, marginTop: 6, fontFamily: fonts.body, color: colors.inkSoft, fontSize: 13.5, lineHeight: 20, textAlign: 'center', zIndex: 2 },
  permissionActions: { width: '100%', maxWidth: 336, gap: 10 },
  permissionGalleryWrap: { alignSelf: 'stretch', position: 'relative' },
  permissionGallery: {
    minHeight: 50,
    borderRadius: radii.pill,
    borderWidth: 1.25,
    borderColor: '#FFFFFF',
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 18,
    overflow: 'hidden',
    position: 'relative',
    zIndex: 1,
  },
  permissionGalleryText: { fontFamily: fonts.bodyBold, color: colors.violetDeep, fontSize: 14, zIndex: 2 },
  errorBannerWrap: { position: 'absolute', zIndex: 35 },
  errorBanner: {
    minHeight: 46,
    borderRadius: 18,
    borderWidth: 1.15,
    borderColor: 'rgba(255, 255, 255, 0.34)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 15,
    paddingVertical: 9,
    overflow: 'hidden',
    position: 'relative',
  },
  errorText: { fontFamily: fonts.bodyBold, color: colors.paper, fontSize: 12.5, lineHeight: 16.5, textAlign: 'center', zIndex: 2 },
  helpBubbleWrap: { position: 'absolute', zIndex: 40 },
  helpBubble: {
    minHeight: 86,
    borderRadius: 26,
    borderWidth: 1.4,
    borderColor: '#FFFFFF',
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 15,
    paddingVertical: 13,
    overflow: 'hidden',
    position: 'relative',
  },
  helpIcon: {
    width: 44,
    height: 44,
    borderRadius: 15,
    backgroundColor: colors.limeSoft,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
  helpIconCheck: { backgroundColor: colors.goldSoft },
  helpCopy: { flex: 1, minWidth: 0, zIndex: 2 },
  helpTitle: { fontFamily: fonts.display, color: colors.ink, fontSize: 15.5, lineHeight: 19 },
  helpText: { marginTop: 2, fontFamily: fonts.body, color: colors.inkSoft, fontSize: 12.5, lineHeight: 16.5 },
  helpClose: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.violetDeep,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
});
