import { LinearGradient } from 'expo-linear-gradient';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import { Animated, Easing, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { WebView } from 'react-native-webview';
import type { WebView as WebViewHandle } from 'react-native-webview';
import { useDelayedBusy } from '../../../shared/hooks/useDelayedBusy';
import { useReducedMotion } from '../../../shared/hooks/useReducedMotion';
import * as Haptics from '../../../shared/services/haptics';
import { colors, fonts } from '../../../shared/theme';
import { CachedSurface, LIQUID_SHADOWS } from '../../../shared/ui/CachedRelief';
import { PlayfulLoader } from '../../../shared/ui/PlayfulLoader';
import { PressableScale } from '../../../shared/ui/PressableScale';
import { Text } from '../../../shared/ui/Typography';
import { getCachedDocumentFonts, preloadDocumentFonts } from '../services/documentFonts';
import type { MathDocumentDefinition, MathDocumentFonts } from '../utils/mathDocument';
import {
  buildMathDocumentHtml,
  buildMathDocumentMarkup,
  buildMathDocumentScaleScript,
  buildMathDocumentUpdateScript,
  deriveMathDocumentBaseUrl,
} from '../utils/mathDocument';
import { mathDocumentFallbackText } from '../utils/mathDocumentFallback';

type Props = {
  definition: MathDocumentDefinition;
  /** Optional slide direction when swapping document content (-1 = from left, 1 = from right). */
  transitionDirection?: -1 | 0 | 1;
  /** Live user reading zoom multiplier (1, 1.14, 1.28) applied without reloading WebView. */
  readingScale?: number;
  /**
   * True when the host screen is already visible on screen. Keeps preloaded
   * off-screen paints instant so the slide-in arrives fully painted on Frame 0,
   * while late post-slide arrivals glide in smoothly instead of snapping.
   */
  animateInitialReveal?: boolean;
  style?: StyleProp<ViewStyle>;
  scrollEnabled?: boolean;
  testID?: string;
  onReady?: () => void;
  /** Fires once the WebView has painted its initial document or fallback. */
  onPainted?: () => void;
  /** Reports whether the active document currently contains horizontally scrollable formulas or tables. */
  onHorizontalScrollChange?: (hasHorizontalScroll: boolean) => void;
};

/**
 * Local math WebView powered by native-driver Animated transforms (zero
 * Reanimated worklet mount cost) for crisp step turns and smooth lesson opens.
 */
export function MathDocumentView({
  definition,
  transitionDirection = 0,
  readingScale = 1,
  animateInitialReveal = true,
  style,
  scrollEnabled = true,
  testID,
  onReady,
  onPainted,
  onHorizontalScrollChange,
}: Props) {
  const { fontScale } = useWindowDimensions();
  const reducedMotion = useReducedMotion();
  const webViewRef = useRef<WebViewHandle>(null);
  const latestDefinition = useRef(definition);
  const animateInitialRef = useRef(animateInitialReveal);
  const onReadyRef = useRef(onReady);
  const onPaintedRef = useRef(onPainted);
  const onHorizontalScrollChangeRef = useRef(onHorizontalScrollChange);
  const loaded = useRef(false);
  const initialMarkup = useRef<string | undefined>(undefined);
  const lastInjectedMarkup = useRef<string | undefined>(undefined);
  const revision = useRef(0);
  const revealedRevision = useRef<string | null>(null);
  const revealTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const readyRaf = useRef(0);
  const [fontsReady, setFontsReady] = useState<MathDocumentFonts | undefined>(getCachedDocumentFonts);
  const [documentReady, setDocumentReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [webViewKey, setWebViewKey] = useState(0);
  const [hasMoreBelow, setHasMoreBelow] = useState(false);
  const showProgress = useDelayedBusy(!documentReady && !failed, 220);

  const stageOpacity = useRef(new Animated.Value(0)).current;
  const stageShiftX = useRef(new Animated.Value(0)).current;
  const stageShiftY = useRef(new Animated.Value(0)).current;
  const scrollCueReveal = useRef(new Animated.Value(0)).current;

  useLayoutEffect(() => {
    latestDefinition.current = definition;
    animateInitialRef.current = animateInitialReveal;
    onReadyRef.current = onReady;
    onPaintedRef.current = onPainted;
    onHorizontalScrollChangeRef.current = onHorizontalScrollChange;
  }, [animateInitialReveal, definition, onHorizontalScrollChange, onPainted, onReady]);

  useEffect(() => {
    scrollCueReveal.stopAnimation();
    const target = hasMoreBelow && documentReady && scrollEnabled ? 1 : 0;
    if (reducedMotion) {
      scrollCueReveal.setValue(target);
      return;
    }
    Animated.timing(scrollCueReveal, {
      toValue: target,
      duration: target === 1 ? 190 : 140,
      easing: target === 1 ? Easing.out(Easing.cubic) : Easing.in(Easing.quad),
      useNativeDriver: true,
    }).start();
  }, [documentReady, hasMoreBelow, reducedMotion, scrollCueReveal, scrollEnabled]);

  const scrollCueStyle = useMemo(() => ({
    opacity: scrollCueReveal,
    transform: [
      {
        translateY: scrollCueReveal.interpolate({
          inputRange: [0, 1],
          outputRange: [10, 0],
        }),
      },
    ],
  }), [scrollCueReveal]);

  const scrollDownStep = useCallback(() => {
    Haptics.selection();
    webViewRef.current?.injectJavaScript('window.__scrollStepDown&&window.__scrollStepDown();true;');
  }, []);

  const stopStageMotion = useCallback(() => {
    stageOpacity.stopAnimation();
    stageShiftX.stopAnimation();
    stageShiftY.stopAnimation();
  }, [stageOpacity, stageShiftX, stageShiftY]);

  const revealDocument = useCallback((initialGlide = false, targetRevision?: string) => {
    const revKey = targetRevision ?? (revision.current === 0 ? 'initial' : String(revision.current));
    if (revealedRevision.current === revKey) return;
    revealedRevision.current = revKey;
    if (revealTimer.current) {
      clearTimeout(revealTimer.current);
      revealTimer.current = null;
    }
    stopStageMotion();
    if (reducedMotion) {
      stageOpacity.setValue(1);
      stageShiftX.setValue(0);
      stageShiftY.setValue(0);
      return;
    }
    if (initialGlide) {
      stageShiftX.setValue(0);
      stageShiftY.setValue(8);
      Animated.parallel([
        Animated.timing(stageOpacity, {
          toValue: 1,
          duration: 160,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.spring(stageShiftY, {
          toValue: 0,
          stiffness: 580,
          damping: 42,
          mass: 0.85,
          overshootClamping: true,
          restDisplacementThreshold: 0.25,
          restSpeedThreshold: 1,
          useNativeDriver: true,
        }),
      ]).start();
      return;
    }
    stageShiftY.setValue(0);
    Animated.parallel([
      Animated.timing(stageOpacity, {
        toValue: 1,
        duration: 135,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.spring(stageShiftX, {
        toValue: 0,
        stiffness: 620,
        damping: 44,
        mass: 0.85,
        overshootClamping: true,
        restDisplacementThreshold: 0.25,
        restSpeedThreshold: 1,
        useNativeDriver: true,
      }),
    ]).start();
  }, [reducedMotion, stageOpacity, stageShiftX, stageShiftY, stopStageMotion]);

  useEffect(() => () => {
    if (revealTimer.current) clearTimeout(revealTimer.current);
    cancelAnimationFrame(readyRaf.current);
    stopStageMotion();
    scrollCueReveal.stopAnimation();
  }, [scrollCueReveal, stopStageMotion]);

  useEffect(() => {
    if (!fontsReady || documentReady || failed) return;
    const timeout = setTimeout(() => setFailed(true), 12_000);
    return () => clearTimeout(timeout);
  }, [fontsReady, documentReady, failed, webViewKey]);

  useEffect(() => {
    // The native fallback is readable even if WebView never sends its bridge event.
    if (failed) {
      onPaintedRef.current?.();
      onReadyRef.current?.();
    }
  }, [failed]);

  useEffect(() => {
    if (fontsReady) return undefined;
    let active = true;
    preloadDocumentFonts()
      .then((resolved) => { if (active) setFontsReady(resolved); })
      .catch(() => { if (active) setFontsReady({}); });
    return () => { active = false; };
  }, [fontsReady]);

  const markup = useMemo(() => buildMathDocumentMarkup(definition), [definition]);
  const documentBaseUrl = useMemo(
    () => deriveMathDocumentBaseUrl(fontsReady),
    [fontsReady],
  );

  const latestReadingScale = useRef(readingScale);
  latestReadingScale.current = readingScale;
  const initialReadingScale = useRef(readingScale);

  const source = useMemo(() => {
    if (!fontsReady) return undefined;
    if (initialMarkup.current === undefined) initialMarkup.current = markup;
    initialReadingScale.current = latestReadingScale.current;
    return {
      html: buildMathDocumentHtml(definition, fontsReady, initialMarkup.current, latestReadingScale.current),
      baseUrl: documentBaseUrl,
    };
  // The first document becomes the immutable WebView shell. Later definitions
  // and reading-scale adjustments are injected into the existing DOM so the
  // native WebView never remounts.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [documentBaseUrl, fontsReady, webViewKey]);

  useEffect(() => {
    if (!loaded.current || !fontsReady || failed) return;
    webViewRef.current?.injectJavaScript(buildMathDocumentScaleScript(readingScale));
  }, [failed, fontsReady, readingScale]);

  useLayoutEffect(() => {
    if (!loaded.current || !fontsReady || failed) return;
    if (lastInjectedMarkup.current === markup) return;
    lastInjectedMarkup.current = markup;
    revision.current += 1;
    const targetRevision = String(revision.current);
    if (revealTimer.current) {
      clearTimeout(revealTimer.current);
      revealTimer.current = null;
    }
    stopStageMotion();

    // Hide the outgoing WebView frame and inject the next step immediately
    // so the previous step never lingers beneath the updated host header.
    setHasMoreBelow(false);
    onHorizontalScrollChangeRef.current?.(false);
    stageOpacity.setValue(0);
    stageShiftY.setValue(0);
    stageShiftX.setValue(reducedMotion ? 0 : transitionDirection * 18);
    webViewRef.current?.injectJavaScript(
      buildMathDocumentUpdateScript(definition, targetRevision),
    );
    revealTimer.current = setTimeout(() => revealDocument(false, targetRevision), 160);
  }, [definition, failed, fontsReady, markup, reducedMotion, revealDocument, stageOpacity, stageShiftX, stageShiftY, stopStageMotion, transitionDirection]);

  const retry = () => {
    if (revealTimer.current) {
      clearTimeout(revealTimer.current);
      revealTimer.current = null;
    }
    loaded.current = false;
    initialMarkup.current = undefined;
    lastInjectedMarkup.current = undefined;
    revision.current = 0;
    revealedRevision.current = null;
    stopStageMotion();
    stageOpacity.setValue(0);
    stageShiftX.setValue(0);
    stageShiftY.setValue(0);
    setHasMoreBelow(false);
    onHorizontalScrollChangeRef.current?.(false);
    setFailed(false);
    setDocumentReady(false);
    setWebViewKey((value) => value + 1);
  };

  if (!fontsReady || !source) {
    return (
      <View style={[styles.frame, styles.loading, style]}>
        {showProgress ? <PlayfulLoader compact label="Deschid explicația" /> : null}
      </View>
    );
  }

  if (failed) {
    return (
      <ScrollView style={[styles.frame, style]} contentContainerStyle={styles.error} testID={testID}>
        <Text accessibilityRole="alert" style={styles.errorTitle}>Afișare simplificată</Text>
        <Text style={styles.errorText}>Poți citi explicațiile și formulele mai jos. Pentru aspectul complet și desene, reîncarcă pagina.</Text>
        <Pressable accessibilityRole="button" onPress={retry} style={styles.retryButton}>
          <Text style={styles.retryText}>Reîncarcă</Text>
        </Pressable>
        <Text selectable style={styles.fallbackText}>{mathDocumentFallbackText(definition)}</Text>
      </ScrollView>
    );
  }

  return (
    <View style={[styles.frame, style]} testID={testID}>
      <Animated.View
        style={[
          styles.webViewStage,
          {
            opacity: stageOpacity,
            transform: [
              { translateX: stageShiftX },
              { translateY: stageShiftY },
            ],
          },
        ]}
      >
        <WebView
          key={webViewKey}
          ref={webViewRef}
          source={source}
          originWhitelist={['about:blank', 'file://*', 'data:*']}
          javaScriptEnabled
          javaScriptCanOpenWindowsAutomatically={false}
          domStorageEnabled={false}
          sharedCookiesEnabled={false}
          thirdPartyCookiesEnabled={false}
          cacheEnabled
          allowFileAccess
          allowFileAccessFromFileURLs
          allowUniversalAccessFromFileURLs={false}
          mixedContentMode="never"
          setSupportMultipleWindows={false}
          bounces={false}
          overScrollMode="never"
          nestedScrollEnabled={false}
          scrollEnabled={scrollEnabled}
          showsVerticalScrollIndicator={false}
          showsHorizontalScrollIndicator={false}
          textZoom={Math.round(Math.min(2, Math.max(1, fontScale)) * 100)}
          onShouldStartLoadWithRequest={(request) => (
            request.url === documentBaseUrl
            || request.url === 'about:blank'
            || request.url.startsWith('data:text/html')
          )}
          onLoadEnd={() => {
            loaded.current = true;
            if (lastInjectedMarkup.current === undefined) {
              lastInjectedMarkup.current = initialMarkup.current;
            }
            if (latestReadingScale.current !== initialReadingScale.current) {
              initialReadingScale.current = latestReadingScale.current;
              webViewRef.current?.injectJavaScript(
                buildMathDocumentScaleScript(latestReadingScale.current),
              );
            }
            const currentMarkup = buildMathDocumentMarkup(latestDefinition.current);
            if (lastInjectedMarkup.current !== currentMarkup) {
              lastInjectedMarkup.current = currentMarkup;
              revision.current += 1;
              stopStageMotion();
              stageOpacity.setValue(0);
              stageShiftX.setValue(0);
              stageShiftY.setValue(0);
              const targetRev = String(revision.current);
              webViewRef.current?.injectJavaScript(
                buildMathDocumentUpdateScript(latestDefinition.current, targetRev),
              );
              if (revealTimer.current) clearTimeout(revealTimer.current);
              revealTimer.current = setTimeout(() => revealDocument(false, targetRev), 260);
            }
          }}
          onMessage={(event) => {
            try {
              const message = JSON.parse(event.nativeEvent.data) as {
                type?: unknown;
                revision?: unknown;
                hasMoreBelow?: unknown;
                hasHorizontalScroll?: unknown;
              };
              if (message.type === 'scroll-state') {
                if (typeof message.hasMoreBelow === 'boolean') {
                  setHasMoreBelow(message.hasMoreBelow);
                }
                if (typeof message.hasHorizontalScroll === 'boolean') {
                  onHorizontalScrollChangeRef.current?.(message.hasHorizontalScroll);
                }
                return;
              }
              if (message.type === 'document-ready') {
                loaded.current = true;
                const expected = revision.current === 0 ? 'initial' : String(revision.current);
                if (message.revision !== undefined && String(message.revision) !== expected) {
                  return;
                }
                if (typeof message.hasMoreBelow === 'boolean') {
                  setHasMoreBelow(message.hasMoreBelow);
                }
                if (typeof message.hasHorizontalScroll === 'boolean') {
                  onHorizontalScrollChangeRef.current?.(message.hasHorizontalScroll);
                }
                if (revealedRevision.current === expected) {
                  return;
                }
                if (lastInjectedMarkup.current === undefined) {
                  lastInjectedMarkup.current = initialMarkup.current;
                }
                setDocumentReady(true);
                onPaintedRef.current?.();
                if (revision.current === 0 && onReadyRef.current && !animateInitialRef.current) {
                  revealedRevision.current = expected;
                  stopStageMotion();
                  stageOpacity.setValue(1);
                  stageShiftX.setValue(0);
                  stageShiftY.setValue(0);
                  // Give Chromium one frame to upload GPU tiles before the screen slide starts.
                  cancelAnimationFrame(readyRaf.current);
                  readyRaf.current = requestAnimationFrame(() => onReadyRef.current?.());
                } else {
                  revealDocument(revision.current === 0, expected);
                  onReadyRef.current?.();
                }
              }
            } catch {
              // The document bridge accepts only the tiny JSON readiness and scroll messages.
            }
          }}
          onError={() => setFailed(true)}
          onRenderProcessGone={() => {
            setFailed(true);
            return true;
          }}
          style={styles.webView}
          containerStyle={styles.webViewContainer}
        />
      </Animated.View>
      {scrollEnabled ? (
        <Animated.View
          pointerEvents={hasMoreBelow ? 'box-none' : 'none'}
          style={[styles.scrollCueWrap, scrollCueStyle]}
        >
          <LinearGradient
            pointerEvents="none"
            colors={['rgba(255, 255, 255, 0)', 'rgba(255, 255, 255, 0.88)', '#FFFFFF']}
            locations={[0, 0.56, 1]}
            style={styles.scrollFade}
          />
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel="Derulează mai jos pentru continuarea explicației"
            pressedScale={0.94}
            haptic="selection"
            onPress={scrollDownStep}
            style={styles.scrollCueBtnWrap}
            contentStyle={styles.scrollCuePill}
          >
            <CachedSurface
              borderRadius={999}
              backgroundColor="#F3ECFF"
              borderWidth={1.1}
              borderColor="#FFFFFF"
              shadow={LIQUID_SHADOWS.chipSurface}
              padTop={3}
              padX={5}
              padBottom={6}
            />
            <Text style={styles.scrollCueText}>Mai jos ↓</Text>
          </PressableScale>
        </Animated.View>
      ) : null}
      {showProgress ? (
        <View pointerEvents="none" style={styles.loadingOverlay}>
          <PlayfulLoader compact label="Deschid explicația" />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { flex: 1, minHeight: 120, overflow: 'hidden', backgroundColor: 'transparent', position: 'relative' },
  webViewStage: { flex: 1 },
  webViewContainer: { backgroundColor: 'transparent' },
  webView: { flex: 1, backgroundColor: 'transparent' },
  scrollCueWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 38,
    alignItems: 'flex-end',
    justifyContent: 'flex-end',
    paddingRight: 12,
    paddingBottom: 7,
  },
  scrollFade: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 36,
  },
  scrollCueBtnWrap: {
    zIndex: 2,
  },
  scrollCuePill: {
    minHeight: 26,
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 4,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  scrollCueText: {
    fontFamily: fonts.bodyBold,
    fontSize: 10.5,
    lineHeight: 14,
    color: colors.violetDeep,
    includeFontPadding: false,
    zIndex: 2,
  },
  loading: { alignItems: 'center', justifyContent: 'center', padding: 18 },
  loadingOverlay: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: 'transparent', alignItems: 'center', justifyContent: 'center', padding: 18 },
  error: { alignItems: 'center', justifyContent: 'center', padding: 24 },
  errorTitle: { fontFamily: fonts.display, color: colors.ink, fontSize: 19, textAlign: 'center' },
  errorText: { marginTop: 4, fontFamily: fonts.body, color: colors.inkSoft, fontSize: 13, lineHeight: 18, textAlign: 'center' },
  fallbackText: { alignSelf: 'stretch', marginTop: 20, fontFamily: fonts.body, fontSize: 15, lineHeight: 23, color: colors.ink },
  retryButton: { minHeight: 48, marginTop: 14, borderRadius: 14, backgroundColor: colors.violet, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center' },
  retryText: { fontFamily: fonts.bodyBold, color: colors.paper, fontSize: 13 },
});
