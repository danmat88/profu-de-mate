import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { useReducedMotion } from '../../../shared/hooks/useReducedMotion';
import {
  cosinePulseRange,
  createNativeLoop,
  SILKY_EASE_OUT,
  WAVE_INPUT_17,
} from '../../../shared/motion/nativeMotion';
import { colors, fonts, radii } from '../../../shared/theme';
import {
  CachedInsetRelief,
  CachedOutsetShadow,
  LIQUID_SHADOWS,
} from '../../../shared/ui/CachedRelief';
import { MiniGlyph } from '../../../shared/ui/MiniGlyph';
import { Text } from '../../../shared/ui/Typography';

const PULSE_SCALE_OUTPUT = cosinePulseRange(0.95, 1.11);
const SWEEP_SMOOTHSTEP = WAVE_INPUT_17.map((t) => t * t * (3 - 2 * t));

/** The provider exposes no intermediate progress. Only a received result changes this state. */
export function AnalysisActivity({
  preparing = false,
  check = false,
  active = true,
}: {
  preparing?: boolean;
  check?: boolean;
  active?: boolean;
}) {
  const reducedMotion = useReducedMotion();
  const [trackWidth, setTrackWidth] = useState(0);
  const sweep = useRef(new Animated.Value(0)).current;
  const pulsePhase = useRef(new Animated.Value(0)).current;
  const readyFill = useRef(new Animated.Value(preparing ? 1 : 0)).current;
  const label = preparing ? 'Pregătesc lecția' : 'Analiză în curs';
  const effectiveWidth = trackWidth > 0 ? trackWidth : 280;
  const barWidth = effectiveWidth * 0.38;
  const glyphGradient: readonly [string, string, string] = preparing
    ? (check ? ['#FFE98A', '#FFD04A', '#F4AA1C'] : ['#F2FF82', '#D8FF3E', '#B5EB0A'])
    : (check ? ['#FF7B62', '#E53574', '#B5175B'] : ['#9B58FF', '#732CF4', '#5218D2']);
  const glyphIconColor = preparing ? colors.ink : colors.paper;

  useEffect(() => {
    if (preparing) {
      sweep.stopAnimation();
      pulsePhase.stopAnimation();
      pulsePhase.setValue(0);
      if (reducedMotion) {
        readyFill.setValue(1);
        return undefined;
      }
      const fillAnim = Animated.timing(readyFill, {
        toValue: 1,
        duration: 320,
        easing: SILKY_EASE_OUT,
        useNativeDriver: true,
      });
      fillAnim.start();
      return () => {
        fillAnim.stop();
        readyFill.stopAnimation();
      };
    }

    readyFill.stopAnimation();
    readyFill.setValue(0);
    if (reducedMotion || !active) {
      sweep.stopAnimation();
      pulsePhase.stopAnimation();
      sweep.setValue(reducedMotion ? 0.5 : 0);
      pulsePhase.setValue(0);
      return undefined;
    }

    const sweepLoop = createNativeLoop(sweep, 1_550);
    const pulseLoop = createNativeLoop(pulsePhase, 1_360);
    sweepLoop.start();
    pulseLoop.start();

    return () => {
      sweepLoop.stop();
      pulseLoop.stop();
      sweep.stopAnimation();
      pulsePhase.stopAnimation();
    };
  }, [active, preparing, pulsePhase, readyFill, reducedMotion, sweep]);

  const sweepStyle = useMemo(
    () => ({
      opacity: readyFill.interpolate({
        inputRange: [0, 0.5, 1],
        outputRange: [1, 0, 0],
        extrapolate: 'clamp',
      }),
      transform: [
        {
          translateX: sweep.interpolate({
            inputRange: WAVE_INPUT_17,
            outputRange: SWEEP_SMOOTHSTEP.map((p) => -barWidth + (effectiveWidth + barWidth) * p),
          }),
        },
      ],
    }),
    [barWidth, effectiveWidth, readyFill, sweep],
  );

  const readyFillStyle = useMemo(
    () => ({
      opacity: readyFill.interpolate({
        inputRange: [0, 0.02, 1],
        outputRange: [0, 1, 1],
        extrapolate: 'clamp',
      }),
      transform: [
        {
          translateX: readyFill.interpolate({
            inputRange: [0, 1],
            outputRange: [-effectiveWidth, 0],
            extrapolate: 'clamp',
          }),
        },
      ],
    }),
    [effectiveWidth, readyFill],
  );

  const glyphStyle = useMemo(
    () => ({
      transform: [
        { rotate: '-6deg' },
        {
          scale: pulsePhase.interpolate({
            inputRange: WAVE_INPUT_17,
            outputRange: PULSE_SCALE_OUTPUT,
          }),
        },
      ],
    }),
    [pulsePhase],
  );

  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityState={{ busy: true }}
      accessibilityLiveRegion="polite"
      style={styles.outer}
    >
      <CachedOutsetShadow
        borderRadius={28}
        shadow={check ? LIQUID_SHADOWS.roseSoftOutset : LIQUID_SHADOWS.cardOutset}
        padTop={10}
        padX={14}
        padBottom={20}
      />
      <View style={[styles.card, check && styles.cardCheck]}>
        <LinearGradient
          pointerEvents="none"
          colors={check ? ['#FFFFFF', '#FFFCFD', '#FFF3F7'] : ['#FFFFFF', '#FDFBFF', '#F4EEFF']}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
        <CachedInsetRelief
          borderRadius={27}
          shadow={check ? LIQUID_SHADOWS.roseSoftInset : LIQUID_SHADOWS.cardInset}
          zIndex={0}
        />
        <View style={styles.heading}>
          <Animated.View style={[styles.glyph, glyphStyle]}>
            <LinearGradient
              pointerEvents="none"
              colors={glyphGradient}
              start={{ x: 0.1, y: 0 }}
              end={{ x: 0.9, y: 1 }}
              style={StyleSheet.absoluteFill}
            />
            <CachedInsetRelief
              borderRadius={14}
              shadow={preparing
                ? (check ? LIQUID_SHADOWS.goldInset : LIQUID_SHADOWS.limeInset)
                : LIQUID_SHADOWS.violetInset}
              zIndex={0}
            />
            <View style={styles.frontLayer}>
              <MiniGlyph name={preparing ? 'check' : 'spark'} size={17} color={glyphIconColor} />
            </View>
          </Animated.View>
          <View style={styles.headingCopy}>
            <View style={styles.labelRow}>
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.84}
                style={styles.label}
              >
                {label}
              </Text>
              <View
                style={[
                  styles.livePill,
                  check && !preparing && styles.livePillCheck,
                  preparing && (check ? styles.livePillReadyCheck : styles.livePillReady),
                ]}
              >
                <View
                  style={[
                    styles.liveDot,
                    {
                      backgroundColor: preparing
                        ? colors.ink
                        : check
                          ? colors.berry
                          : colors.violet,
                    },
                  ]}
                />
                <Text
                  style={[
                    styles.livePillText,
                    check && !preparing && styles.livePillTextCheck,
                    preparing && styles.livePillTextReady,
                  ]}
                >
                  {preparing ? 'GATA' : 'LUCREZ'}
                </Text>
              </View>
            </View>
            <Text maxFontSizeMultiplier={1.25} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.82} style={styles.note}>
              {preparing
                ? 'Rezultatul este gata. Îl așez acum frumos în pagină.'
                : 'Poți reveni acasă. Analiza poate fi reluată de acolo.'}
            </Text>
          </View>
        </View>
        <View
          onLayout={(event) => setTrackWidth(event.nativeEvent.layout.width)}
          style={[styles.track, check && styles.trackCheck]}
        >
          <Animated.View style={[styles.sweep, sweepStyle]}>
            <LinearGradient
              colors={check
                ? ['#E53574', '#FF7B62', '#FFD447']
                : ['#8C4AFF', '#43D6E6', colors.lime]}
              start={{ x: 0, y: 0.5 }}
              end={{ x: 1, y: 0.5 }}
              style={styles.sweepGradient}
            />
            <View style={styles.sweepShine} />
            <View style={styles.sweepTip} />
          </Animated.View>
          <Animated.View style={[styles.readyFill, readyFillStyle]}>
            <LinearGradient
              colors={check ? ['#FF7B62', '#FFD04A', '#F4AA1C'] : ['#7C3CFF', '#43D6E6', colors.lime]}
              start={{ x: 0, y: 0.5 }}
              end={{ x: 1, y: 0.5 }}
              style={styles.sweepGradient}
            />
            <View style={styles.sweepShine} />
            <View style={styles.sweepTip} />
          </Animated.View>
        </View>
        <View style={styles.pillsRow}>
          {(check ? ['Enunț', 'Pașii tăi', 'Feedback clar'] : ['Enunț', 'Metodă', 'Pași clari']).map((item) => (
            <View
              key={item}
              style={[
                styles.phasePill,
                check && !preparing && styles.phasePillCheck,
                preparing && (check ? styles.phasePillReadyCheck : styles.phasePillReady),
              ]}
            >
              <View
                style={[
                  styles.phaseDot,
                  {
                    backgroundColor: preparing
                      ? (check ? colors.goldDeep : colors.limeDeep)
                      : check
                        ? colors.berry
                        : colors.violet,
                  },
                ]}
              />
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.78}
                style={[
                  styles.phaseText,
                  check && !preparing && styles.phaseTextCheck,
                  preparing && styles.phaseTextReady,
                ]}
              >
                {item}
              </Text>
            </View>
          ))}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  outer: { width: '100%', position: 'relative' },
  frontLayer: { zIndex: 2 },
  card: {
    borderRadius: 28,
    borderWidth: 1.4,
    borderColor: '#FFFFFF',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 16,
    paddingVertical: 15,
    overflow: 'hidden',
    position: 'relative',
  },
  cardCheck: {
    borderColor: '#FFFFFF',
  },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 12, zIndex: 2 },
  glyph: {
    width: 42,
    height: 42,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    position: 'relative',
  },
  headingCopy: { flex: 1, minWidth: 0 },
  labelRow: {
    height: 22,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  label: {
    flex: 1,
    minWidth: 0,
    fontFamily: fonts.displaySemi,
    fontSize: 16.5,
    lineHeight: 20,
    color: colors.ink,
  },
  livePill: {
    minWidth: 68,
    height: 22,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 9,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(124, 60, 255, 0.20)',
    backgroundColor: '#F3ECFF',
  },
  livePillCheck: {
    borderColor: 'rgba(214, 61, 115, 0.22)',
    backgroundColor: '#FFF0F5',
  },
  livePillReady: {
    borderColor: 'rgba(128, 174, 0, 0.36)',
    backgroundColor: colors.lime,
  },
  livePillReadyCheck: {
    borderColor: 'rgba(196, 134, 0, 0.38)',
    backgroundColor: colors.gold,
  },
  liveDot: { width: 6, height: 6, borderRadius: 3 },
  livePillText: { fontFamily: fonts.bodyBold, fontSize: 9.5, letterSpacing: 0.7, color: colors.violetDeep },
  livePillTextCheck: { color: colors.berryDeep },
  livePillTextReady: { color: colors.ink },
  note: {
    marginTop: 3,
    height: 34,
    fontFamily: fonts.body,
    fontSize: 12,
    lineHeight: 16.5,
    color: colors.inkSoft,
  },
  track: {
    height: 9,
    marginTop: 12,
    borderRadius: radii.pill,
    backgroundColor: '#EFE8FF',
    borderWidth: 1,
    borderColor: 'rgba(124, 60, 255, 0.10)',
    overflow: 'hidden',
    position: 'relative',
    zIndex: 2,
  },
  trackCheck: {
    backgroundColor: '#FCEBF1',
    borderColor: 'rgba(214, 61, 115, 0.12)',
  },
  sweep: {
    width: '38%',
    height: '100%',
    borderRadius: radii.pill,
    overflow: 'hidden',
  },
  sweepGradient: {
    width: '100%',
    height: '100%',
  },
  sweepShine: {
    position: 'absolute',
    top: 1,
    left: 6,
    right: 6,
    height: 2.5,
    borderRadius: 2,
    backgroundColor: 'rgba(255, 255, 255, 0.58)',
  },
  sweepTip: {
    position: 'absolute',
    right: 1,
    top: 1,
    bottom: 1,
    width: 7,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.76)',
  },
  readyFill: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    width: '100%',
    borderRadius: radii.pill,
    overflow: 'hidden',
  },
  pillsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 7,
    marginTop: 11,
    zIndex: 2,
  },
  phasePill: {
    flex: 1,
    height: 30,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(124, 60, 255, 0.14)',
    backgroundColor: '#F6F1FF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 6,
  },
  phasePillCheck: {
    borderColor: 'rgba(214, 61, 115, 0.16)',
    backgroundColor: '#FFF3F7',
  },
  phasePillReady: {
    borderColor: 'rgba(130, 174, 0, 0.34)',
    backgroundColor: colors.limeSoft,
  },
  phasePillReadyCheck: {
    borderColor: 'rgba(198, 134, 0, 0.34)',
    backgroundColor: colors.goldSoft,
  },
  phaseDot: { width: 5.5, height: 5.5, borderRadius: 3 },
  phaseText: { fontFamily: fonts.bodyBold, fontSize: 10.5, color: colors.violetDeep },
  phaseTextCheck: { color: colors.berryDeep },
  phaseTextReady: { color: colors.ink },
});
