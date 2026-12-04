import { useNavigation } from '@react-navigation/native';
import type { StackNavigationProp } from '@react-navigation/stack';
import { LinearGradient } from 'expo-linear-gradient';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Keyboard, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { beginAppTransition } from '../../../shared/context/TransitionMotionContext';
import { useConnectivity } from '../../../shared/hooks/useConnectivity';
import { useReducedMotion } from '../../../shared/hooks/useReducedMotion';
import { isLikelyOffline, isOfflineError, probeConnectivity } from '../../../shared/services/connectivity';
import * as Haptics from '../../../shared/services/haptics';
import { colors, fonts, radii, typography } from '../../../shared/theme';
import type {
  AiPracticeExercisePayload,
  PracticeDifficultyParam,
  RootStackParamList,
  StudyFormulaCategoryParam,
} from '../../../shared/types';
import { AI_OVERLAY_CANCEL_REVEAL_MS } from '../../../shared/ui/AiBlockingOverlay';
import { AppIcon } from '../../../shared/ui/AppIcon';
import {
  CachedInsetRelief,
  CachedOutsetShadow,
  CachedSurface,
  LIQUID_SHADOWS,
} from '../../../shared/ui/CachedRelief';
import { ComicBottomSheet } from '../../../shared/ui/ComicBottomSheet';
import { InlineNotice } from '../../../shared/ui/InlineNotice';
import { Mascot } from '../../../shared/ui/Mascot';
import { MiniGlyph } from '../../../shared/ui/MiniGlyph';
import { PlayfulLoader } from '../../../shared/ui/PlayfulLoader';
import { PressableScale } from '../../../shared/ui/PressableScale';
import { SmoothReveal, SmoothSettle, SmoothSwapStage } from '../../../shared/ui/SmoothReveal';
import { SpotlightAura } from '../../../shared/ui/SpotlightAura';
import { Text } from '../../../shared/ui/Typography';
import { formatRoCount } from '../../../shared/utils/romanianGrammar';
import { useCommercial } from '../../access/context/CommercialContext';
import { commercialGateFromError, isTemporaryCommercialLimit } from '../../access/services/commercial';
import { FORMULAS_CATALOG } from '../../study/data/formulasCatalog';
import {
  FORMULA_CATEGORIES,
  getFormulaCategoryMeta,
  getStudyTrackMeta,
  type StudyTrackId,
} from '../../study/types';
import { friendlyAiPracticeError, generateAiPracticeExercise } from '../services/aiPractice';

type Navigation = StackNavigationProp<RootStackParamList>;

type Props = {
  visible: boolean;
  track: StudyTrackId;
  hasChosenTrack?: boolean;
  initialCategory?: StudyFormulaCategoryParam;
  /** Optional formula focus (e.g. launched directly from FormulaDetailScreen). */
  formulaTitle?: string;
  formulaId?: string;
  onGenerated: (exercise: AiPracticeExercisePayload) => void;
  onClose: () => void;
};

const DIFFICULTIES: readonly { id: PracticeDifficultyParam; label: string; hint: string }[] = [
  { id: 'easy', label: 'Ușor', hint: 'încălzire' },
  { id: 'medium', label: 'Mediu', hint: 'antrenament' },
  { id: 'exam', label: 'Examen', hint: 'stil EN/BAC' },
] as const;

const GENERATING_STAGES: readonly string[] = [
  'Compunem un enunț original pe programa ta...',
  'Construim variantele de răspuns și indiciul...',
  'Verificăm calculele și rezolvarea pas cu pas...',
];

export const AiPracticeSheet = memo(function AiPracticeSheet({
  visible,
  track,
  hasChosenTrack = true,
  initialCategory,
  formulaTitle,
  formulaId,
  onGenerated,
  onClose,
}: Props) {
  const navigation = useNavigation<Navigation>();
  const reducedMotion = useReducedMotion();
  const { access, refresh: refreshAccess, applyServerAccess } = useCommercial();
  const trackMeta = getStudyTrackMeta(track);
  const availableCategories = useMemo(() => {
    if (!hasChosenTrack) return FORMULA_CATEGORIES;
    const present = new Set(
      FORMULAS_CATALOG.filter((item) => item.tracks.includes(track)).map((item) => item.category),
    );
    const filtered = FORMULA_CATEGORIES.filter((cat) => present.has(cat.id));
    return filtered.length > 0 ? filtered : FORMULA_CATEGORIES;
  }, [hasChosenTrack, track]);
  const [category, setCategory] = useState<StudyFormulaCategoryParam>(initialCategory ?? 'algebra');
  const [difficulty, setDifficulty] = useState<PracticeDifficultyParam>('medium');
  const [busy, setBusy] = useState(false);
  const [stageIndex, setStageIndex] = useState(0);
  const [errorText, setErrorText] = useState<string | null>(null);

  useEffect(() => {
    if (!formulaTitle && !availableCategories.some((cat) => cat.id === category)) {
      setCategory(availableCategories[0].id);
    }
  }, [availableCategories, category, formulaTitle]);

  const effectiveTrack: StudyTrackId = hasChosenTrack
    ? track
    : category === 'matrices' || category === 'analysis'
      ? 'bac_m1'
      : category === 'trigonometry' || category === 'combinatorics'
        ? 'liceu'
        : 'en';

  const busyRef = useRef(false);
  const visibleRef = useRef(visible);
  const requestSeqRef = useRef(0);
  const mountedRef = useRef(true);
  const [cancelReady, setCancelReady] = useState(false);

  visibleRef.current = visible;

  useEffect(() => () => {
    mountedRef.current = false;
  }, []);

  useEffect(() => {
    if (initialCategory) setCategory(initialCategory);
  }, [initialCategory]);

  useEffect(() => {
    if (visible) {
      Keyboard.dismiss();
      setErrorText(null);
    } else if (busyRef.current) {
      requestSeqRef.current += 1;
      busyRef.current = false;
      setBusy(false);
      setCancelReady(false);
    }
  }, [visible]);

  useEffect(() => {
    if (!busy) {
      setStageIndex(0);
      setCancelReady(false);
      return undefined;
    }
    const timer = setInterval(() => {
      setStageIndex((prev) => (prev + 1) % GENERATING_STAGES.length);
    }, 2_600);
    const cancelTimer = setTimeout(() => {
      setCancelReady(true);
    }, AI_OVERLAY_CANCEL_REVEAL_MS);
    return () => {
      clearInterval(timer);
      clearTimeout(cancelTimer);
    };
  }, [busy]);

  const handleCancelGenerate = () => {
    if (!busyRef.current && !busy) return;
    Haptics.selection();
    requestSeqRef.current += 1;
    busyRef.current = false;
    setBusy(false);
    setCancelReady(false);
    setErrorText('Generarea a fost anulată. Dacă serverul a procesat deja cererea, acțiunea AI poate rămâne consumată.');
    void refreshAccess();
  };

  const pendingAfterCloseRef = useRef<(() => void) | null>(null);

  const { online } = useConnectivity();
  const [errorTone, setErrorTone] = useState<'error' | 'offline' | 'warning'>('error');

  const handleGenerate = async () => {
    if (busyRef.current || busy) return;
    Keyboard.dismiss();
    if (isLikelyOffline() && !(await probeConnectivity({ force: true, timeoutMs: 1_800 }))) {
      if (!mountedRef.current || !visibleRef.current) return;
      setErrorTone('offline');
      setErrorText('Nu există conexiune la internet. Verifică conexiunea și încearcă din nou.');
      Haptics.notification(Haptics.NotificationFeedbackType.Warning);
      return;
    }
    if (access && !access.canAnalyze) {
      pendingAfterCloseRef.current = () => {
        beginAppTransition();
        navigation.navigate('Paywall', { source: 'quota', access });
      };
      onClose();
      return;
    }
    const requestSeq = ++requestSeqRef.current;
    busyRef.current = true;
    setBusy(true);
    setCancelReady(false);
    setErrorText(null);
    Haptics.impact(Haptics.ImpactFeedbackStyle.Light);
    try {
      const exercise = await generateAiPracticeExercise({
        track: effectiveTrack,
        category,
        difficulty,
        ...(formulaTitle ? { formulaTitle } : {}),
      });
      if (!mountedRef.current || !visibleRef.current || requestSeqRef.current !== requestSeq) {
        void refreshAccess();
        return;
      }
      void refreshAccess();
      const enriched: AiPracticeExercisePayload = formulaId && !exercise.formulaId
        ? { ...exercise, formulaId }
        : exercise;
      busyRef.current = false;
      pendingAfterCloseRef.current = () => {
        setBusy(false);
        onGenerated(enriched);
      };
      onClose();
    } catch (error) {
      if (!mountedRef.current || !visibleRef.current || requestSeqRef.current !== requestSeq) return;
      busyRef.current = false;
      setBusy(false);
      const gate = commercialGateFromError(error);
      if (gate) {
        if (gate.access) applyServerAccess(gate.access);
        if (isTemporaryCommercialLimit(gate.reason)) {
          setErrorTone('warning');
          setErrorText(gate.message);
          Haptics.notification(Haptics.NotificationFeedbackType.Warning);
          return;
        }
        const gateAccess = gate.access ?? access;
        pendingAfterCloseRef.current = () => {
          beginAppTransition();
          navigation.navigate('Paywall', { source: 'quota', ...(gateAccess ? { access: gateAccess } : {}) });
        };
        onClose();
        return;
      }
      setErrorTone(isOfflineError(error) || isLikelyOffline() ? 'offline' : 'error');
      setErrorText(friendlyAiPracticeError(error));
      Haptics.notification(Haptics.NotificationFeedbackType.Error);
    }
  };

  const categoryMeta = getFormulaCategoryMeta(category);
  const diffMeta = DIFFICULTIES.find((item) => item.id === difficulty) ?? DIFFICULTIES[1];
  const quotaExhausted = Boolean(access && !access.canAnalyze);

  return (
    <ComicBottomSheet
      visible={visible}
      dismissible={!busy}
      onClose={() => {
        if (!busyRef.current && !busy) {
          setErrorText(null);
          onClose();
        }
      }}
      onAfterClose={() => {
        const action = pendingAfterCloseRef.current;
        pendingAfterCloseRef.current = null;
        if (busyRef.current === false) {
          setBusy(false);
        }
        action?.();
      }}
      maxHeight="88%"
    >
      <SmoothSwapStage
        phase={busy ? 'busy' : 'form'}
        distance={14}
        exitDuration={145}
        enterDuration={260}
        renderPhase={(phase) => (phase === 'busy' ? (
          <View
            accessible
            accessibilityLiveRegion="polite"
            style={styles.busyStage}
          >
            <View style={styles.busyMascotStage}>
              <SpotlightAura size={116} tone="violet" active={!reducedMotion} />
              <Mascot pose="thinking" size={100} active={!reducedMotion} />
            </View>

            <View style={styles.busyMetaPill}>
              <Text style={styles.busyMetaPillText}>
                {formulaTitle || !hasChosenTrack
                  ? `${categoryMeta.shortLabel.toUpperCase()} · ${diffMeta.label.toUpperCase()}`
                  : `${trackMeta.shortLabel.toUpperCase()} · ${categoryMeta.shortLabel.toUpperCase()} · ${diffMeta.label.toUpperCase()}`}
              </Text>
            </View>

            <Text style={styles.busyTitle}>Profu’ AI compune exercițiul</Text>
            <SmoothSettle changeKey={stageIndex} distance={6}>
              <Text style={styles.busyStageText}>
                {GENERATING_STAGES[stageIndex % GENERATING_STAGES.length]}
              </Text>
            </SmoothSettle>

            <View style={styles.loaderBox}>
              <PlayfulLoader compact />
            </View>

            {cancelReady ? (
              <SmoothReveal distance={8} style={styles.busyCancelWrap}>
                <PressableScale
                  accessibilityRole="button"
                  accessibilityLabel="Anulează și revino"
                  pressedScale={0.96}
                  haptic="none"
                  onPress={handleCancelGenerate}
                  contentStyle={styles.busyCancelBtn}
                >
                  <CachedSurface
                    borderRadius={radii.pill}
                    backgroundColor="#FFFFFF"
                    shadow={LIQUID_SHADOWS.cardOutsetSoft}
                    borderWidth={1.1}
                    borderColor="#DFD3FA"
                    padTop={6}
                    padX={10}
                    padBottom={10}
                  />
                  <Text style={styles.busyCancelBtnText}>Anulează și revino</Text>
                </PressableScale>
                <Text style={styles.busyLockNote}>
                  Durează mai mult decât de obicei. Dacă serverul a procesat deja cererea, acțiunea AI poate rămâne consumată.
                </Text>
              </SmoothReveal>
            ) : (
              <Text style={styles.busyLockNote}>
                Nu închide fereastra — exercițiul se deschide automat în câteva secunde.
              </Text>
            )}
          </View>
        ) : (
          <View>
          <View style={styles.header}>
            <View style={styles.headerIcon}>
              <CachedSurface
                borderRadius={15}
                backgroundColor={colors.limeSoft}
                shadow={LIQUID_SHADOWS.orbSurface}
                borderWidth={1}
                borderColor="rgba(255, 255, 255, 0.94)"
                padTop={3}
                padX={4}
                padBottom={6}
              />
              <AppIcon name="hint" size={28} />
            </View>
            <View style={styles.headerCopy}>
              <Text style={styles.eyebrow}>
                {hasChosenTrack ? `PROFU’ AI · ${trackMeta.shortLabel.toUpperCase()}` : 'PROFU’ AI · ADAPTAT PE CAPITOL'}
              </Text>
              <Text style={styles.title}>
                {formulaTitle ? 'Exercițiu AI pe formulă' : 'Generează exercițiu nou'}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Închide generatorul AI"
              hitSlop={8}
              onPress={() => {
                Haptics.selection();
                setErrorText(null);
                onClose();
              }}
              style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}
            >
              <CachedSurface
                borderRadius={18}
                backgroundColor="#FFFFFF"
                shadow={LIQUID_SHADOWS.orbSurface}
                borderWidth={1}
                borderColor="rgba(255, 255, 255, 0.94)"
                padTop={3}
                padX={4}
                padBottom={6}
              />
              <MiniGlyph name="close" size={16} color={colors.ink} />
            </Pressable>
          </View>

          <Text style={styles.subtitle}>
            {formulaTitle
              ? `Profu’ AI compune un exercițiu original care aplică direct „${formulaTitle}”, cu 4 variante, indiciu și rezolvare pas cu pas. Folosește 1 acțiune AI din limita zilnică.`
              : 'Profu’ AI compune pe loc un exercițiu original cu 4 variante, indiciu și rezolvare pas cu pas. Folosește 1 acțiune AI din limita zilnică.'}
          </Text>

          <ScrollView
            showsVerticalScrollIndicator={false}
            style={styles.bodyScroll}
            contentContainerStyle={styles.body}
          >
            {!formulaTitle ? (
              <>
                <Text style={styles.sectionLabel}>1. Alege capitolul</Text>
                <View style={styles.chipsWrap}>
                  {availableCategories.map((item) => {
                    const active = item.id === category;
                    return (
                      <Pressable
                        key={item.id}
                        accessibilityRole="radio"
                        accessibilityState={{ checked: active }}
                        onPress={() => {
                          Haptics.selection();
                          setCategory(item.id);
                        }}
                        style={({ pressed }) => [
                          styles.chip,
                          active && styles.chipActive,
                          pressed && styles.pressed,
                        ]}
                      >
                        <View style={[styles.chipDot, { backgroundColor: active ? colors.lime : item.accent }]} />
                        <Text style={[styles.chipText, active && styles.chipTextActive]}>
                          {item.shortLabel}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </>
            ) : null}

            <Text style={styles.sectionLabel}>
              {formulaTitle ? 'Alege dificultatea' : '2. Alege dificultatea'}
            </Text>
            <View style={styles.diffRow}>
              {DIFFICULTIES.map((level) => {
                const active = level.id === difficulty;
                return (
                  <Pressable
                    key={level.id}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: active }}
                    onPress={() => {
                      Haptics.selection();
                      setDifficulty(level.id);
                    }}
                    style={({ pressed }) => [
                      styles.diffPill,
                      pressed && styles.pressed,
                    ]}
                  >
                    <CachedSurface
                      borderRadius={18}
                      backgroundColor={active ? colors.violetSoft : '#FFFFFF'}
                      shadow={active ? LIQUID_SHADOWS.chipSurface : LIQUID_SHADOWS.orbSurface}
                      borderWidth={1.2}
                      borderColor={active ? 'rgba(124, 60, 255, 0.45)' : 'rgba(229, 220, 255, 0.9)'}
                      padTop={3}
                      padX={4}
                      padBottom={7}
                    />
                    <Text
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.85}
                      style={[styles.diffPillText, active && styles.diffPillTextActive]}
                    >
                      {level.label}
                    </Text>
                    <Text
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.8}
                      style={[styles.diffHintText, active && styles.diffHintTextActive]}
                    >
                      {level.hint}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {errorText ? (
              <InlineNotice
                tone={errorTone}
                compact
                title={errorTone === 'offline' ? 'Necesită conexiune la internet' : undefined}
                message={errorText}
              />
            ) : null}

            <PressableScale
              accessibilityRole="button"
              accessibilityLabel={quotaExhausted ? 'Vezi planurile Profu’ Pro și Max' : 'Generează exercițiul cu Profu’ AI'}
              pressedScale={0.97}
              haptic="medium"
              onPress={() => void handleGenerate()}
              backdrop={
                <CachedOutsetShadow
                  borderRadius={radii.pill}
                  shadow={LIQUID_SHADOWS.limeOutset}
                  padTop={4}
                  padX={8}
                  padBottom={12}
                />
              }
              contentStyle={styles.generateBtn}
            >
              <LinearGradient
                colors={['#FFE278', '#FFC02E', '#EA940A']}
                start={{ x: 0.08, y: 0 }}
                end={{ x: 0.92, y: 1 }}
                style={styles.fill}
              />
              <CachedInsetRelief borderRadius={radii.pill} shadow={LIQUID_SHADOWS.limeInset} />
              <MiniGlyph name="spark" size={16} color={colors.ink} />
              <Text style={styles.generateBtnText}>
                {quotaExhausted ? 'Vezi Profu’ Pro & Max' : 'Generează exercițiul acum'}
              </Text>
              <View style={styles.generateArrow}>
                <MiniGlyph name="next" size={15} color={colors.paper} />
              </View>
            </PressableScale>

            {!online ? (
              <Text style={styles.quotaNote}>
                Mod offline · Generarea AI necesită conexiune la internet
              </Text>
            ) : access ? (
              <Text style={styles.quotaNote}>
                Rămase azi: {access.remaining} din {formatRoCount(access.limit, 'acțiune AI', 'acțiuni AI')}
              </Text>
            ) : null}
          </ScrollView>
        </View>
      ))}
      />
    </ComicBottomSheet>
  );
});

const styles = StyleSheet.create({
  fill: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  headerIcon: {
    width: 44,
    height: 44,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    position: 'relative',
  },
  headerCopy: { flex: 1, minWidth: 0 },
  eyebrow: {
    ...typography.kicker,
    fontSize: 10,
    color: colors.violetDeep,
  },
  title: {
    marginTop: 1,
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 20,
    lineHeight: 24,
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    position: 'relative',
  },
  subtitle: {
    marginTop: 8,
    marginBottom: 14,
    fontFamily: fonts.body,
    color: colors.inkSoft,
    fontSize: 13,
    lineHeight: 18.5,
  },
  bodyScroll: {
    marginHorizontal: -20,
  },
  body: {
    gap: 12,
    paddingHorizontal: 20,
    paddingTop: 6,
    paddingBottom: 20,
  },
  sectionLabel: {
    fontFamily: fonts.bodyBold,
    color: colors.ink,
    fontSize: 12.5,
  },
  chipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    minHeight: 38,
    borderRadius: radii.pill,
    borderWidth: 1.2,
    borderColor: 'rgba(124, 60, 255, 0.16)',
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 6,
  },
  chipActive: {
    borderColor: 'rgba(124, 60, 255, 0.72)',
    backgroundColor: colors.violet,
  },
  chipDot: { width: 7, height: 7, borderRadius: 4 },
  chipText: {
    fontFamily: fonts.bodyBold,
    color: colors.inkSoft,
    fontSize: 12.5,
    includeFontPadding: false,
  },
  chipTextActive: {
    color: colors.paper,
  },
  diffRow: {
    flexDirection: 'row',
    gap: 9,
  },
  diffPill: {
    flex: 1,
    minWidth: 0,
    minHeight: 54,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
    paddingVertical: 8,
    gap: 2,
    position: 'relative',
  },
  diffPillText: {
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 14,
    includeFontPadding: false,
  },
  diffPillTextActive: {
    color: colors.violetDeep,
  },
  diffHintText: {
    fontFamily: fonts.bodyMedium,
    color: colors.inkMuted,
    fontSize: 10.5,
    includeFontPadding: false,
  },
  diffHintTextActive: {
    color: colors.violetDeep,
  },
  busyStage: {
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 8,
  },
  busyMascotStage: {
    width: 124,
    height: 110,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  busyMetaPill: {
    marginTop: 6,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: radii.pill,
    backgroundColor: colors.violetSoft,
  },
  busyMetaPillText: {
    ...typography.kicker,
    fontSize: 10,
    color: colors.violetDeep,
    textAlign: 'center',
  },
  busyTitle: {
    marginTop: 10,
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 21,
    lineHeight: 26,
    textAlign: 'center',
  },
  busyStageText: {
    marginTop: 6,
    fontFamily: fonts.bodyMedium,
    color: colors.inkSoft,
    fontSize: 13.5,
    lineHeight: 19,
    textAlign: 'center',
  },
  loaderBox: {
    marginTop: 14,
    minHeight: 42,
    alignItems: 'center',
    justifyContent: 'center',
  },
  busyLockNote: {
    marginTop: 10,
    fontFamily: fonts.bodyMedium,
    color: colors.inkMuted,
    fontSize: 11.5,
    lineHeight: 16,
    textAlign: 'center',
  },
  generateBtn: {
    marginTop: 4,
    minHeight: 54,
    borderRadius: radii.pill,
    borderWidth: 1.1,
    borderColor: 'rgba(255, 255, 255, 0.72)',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 9,
    gap: 10,
    overflow: 'hidden',
    position: 'relative',
  },
  generateBtnText: {
    flex: 1,
    flexShrink: 1,
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 16.5,
    lineHeight: 20,
  },
  generateArrow: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  quotaNote: {
    textAlign: 'center',
    fontFamily: fonts.bodyMedium,
    color: colors.inkMuted,
    fontSize: 11.5,
  },
  busyCancelWrap: {
    marginTop: 10,
    width: '100%',
    alignItems: 'center',
    gap: 8,
  },
  busyCancelBtn: {
    minHeight: 40,
    paddingHorizontal: 18,
    paddingVertical: 9,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  busyCancelBtnText: {
    fontFamily: fonts.bodyBold,
    color: colors.violetDeep,
    fontSize: 13,
    lineHeight: 16,
    zIndex: 2,
  },
  pressed: { opacity: 0.78 },
});
