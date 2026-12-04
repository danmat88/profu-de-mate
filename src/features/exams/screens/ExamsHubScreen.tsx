import { useFocusEffect } from '@react-navigation/native';
import type { StackScreenProps } from '@react-navigation/stack';
import { LinearGradient } from 'expo-linear-gradient';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Pressable, ScrollView, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { useSafeAreaFrame, useSafeAreaInsets } from 'react-native-safe-area-context';
import { beginAppTransition } from '../../../shared/context/TransitionMotionContext';
import { useReducedMotion } from '../../../shared/hooks/useReducedMotion';
import { useResponsiveLayout } from '../../../shared/hooks/useResponsiveLayout';
import { useScreenMotionActive, useTransitionSettled } from '../../../shared/hooks/useTransitionSettled';
import * as Haptics from '../../../shared/services/haptics';
import { colors, fonts, radii, typography } from '../../../shared/theme';
import type {
  ExamGuideRouteId,
  ExamSimulationScopeParam,
  RootStackParamList,
} from '../../../shared/types';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { CachedInsetRelief, CachedOutsetShadow, CachedSurface, LIQUID_SHADOWS } from '../../../shared/ui/CachedRelief';
import { ComicBackdrop } from '../../../shared/ui/ComicBackdrop';
import { ComicBottomSheet } from '../../../shared/ui/ComicBottomSheet';
import { DeferredReveal } from '../../../shared/ui/DeferredReveal';
import { IconButton } from '../../../shared/ui/IconButton';
import { Mascot } from '../../../shared/ui/Mascot';
import { MiniGlyph } from '../../../shared/ui/MiniGlyph';
import { PressableScale } from '../../../shared/ui/PressableScale';
import { MissionCardBackdrop, RoyalHeroCanopyBackdrop, StudioCardBackdrop } from '../../../shared/ui/RoyalHeroCanopyBackdrop';
import { SmoothPresence, SmoothSettle } from '../../../shared/ui/SmoothReveal';
import { SpotlightAura } from '../../../shared/ui/SpotlightAura';
import { StaggerCardSlot } from '../../../shared/ui/StaggerCardSlot';
import { Text } from '../../../shared/ui/Typography';
import { useStudyProfile } from '../../study/services/studyStorage';
import { getStudyTrackMeta } from '../../study/types';
import { EXAM_GUIDES, getExamGuide } from '../data/examGuidesCatalog';
import { getExamSimulationById, getExamSimulationsForExam } from '../data/examSimulationsCatalog';
import { clearExamDraft, useExamDraft } from '../services/examDraftStorage';
import { getBestGradeForExam, getBestGradeForVariant, useExamHistory } from '../services/examStorage';
import {
  countDraftAnsweredItems,
  formatExamCountdown,
  isDraftForSimulation,
} from '../utils/examDraft';
import {
  formatRomanianGrade,
  getScopeDurationMinutes,
  getScopeItems,
  getScopeTitle,
} from '../utils/examEngine';

type Props = StackScreenProps<RootStackParamList, 'ExamsHub'>;

const HERO_GRADIENTS: Record<ExamGuideRouteId, readonly [string, string, string, string]> = {
  en: ['#1B94C8', '#2F55E2', '#421CC6', '#2B1096'],
  bac_m1: ['#8D4BFF', '#6522EA', '#4814BE', '#310C90'],
  bac_m2: ['#7C3EF8', '#561FD4', '#3D13A6', '#290B78'],
  bac_m3: ['#DE4876', '#9D229E', '#5F15A8', '#3B0D82'],
};

const SUBJECT_ACCENTS = {
  s1: colors.violet,
  s2: colors.cyan,
  s3: colors.peach,
} as const;

const VARIANT_TRACK_PADDING = 4;
const VARIANT_TRACK_BORDER = 1.2;
const VARIANT_TRACK_GAP = 6;

export function ExamsHubScreen({ navigation, route }: Props) {
  const frame = useSafeAreaFrame();
  const { gutter, contentWidth } = useResponsiveLayout(frame);
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const transitionSettled = useTransitionSettled(navigation, reducedMotion);
  const motionActive = useScreenMotionActive(navigation, reducedMotion);
  const studyProfile = useStudyProfile();
  const history = useExamHistory();
  const savedDraft = useExamDraft();

  const defaultExamId = route.params?.examId ?? getStudyTrackMeta(studyProfile.track).examGuideId;
  const [examId, setExamId] = useState<ExamGuideRouteId>(defaultExamId);
  const [selectedVariantByExam, setSelectedVariantByExam] = useState<Partial<Record<ExamGuideRouteId, string>>>({});
  const [examMotion, setExamMotion] = useState<{ direction: -1 | 0 | 1; generation: number }>({
    direction: 0,
    generation: 0,
  });
  const [subjectMotion, setSubjectMotion] = useState<{ direction: -1 | 0 | 1; generation: number }>({
    direction: 0,
    generation: 0,
  });
  const [variantTrackWidth, setVariantTrackWidth] = useState(0);
  const variantSlideX = useRef(new Animated.Value(0)).current;
  const measuredVariantWidthRef = useRef(0);
  const lastVariantKeyRef = useRef('');
  const [pendingStart, setPendingStart] = useState<{ variantId: string; scope: ExamSimulationScopeParam } | null>(null);
  const [discardSheetOpen, setDiscardSheetOpen] = useState(false);
  const navLockRef = useRef(false);

  useFocusEffect(useCallback(() => {
    navLockRef.current = false;
  }, []));

  const guide = useMemo(() => getExamGuide(examId), [examId]);
  const variants = useMemo(() => getExamSimulationsForExam(examId), [examId]);
  const activeVariant = useMemo(
    () => variants.find((item) => item.id === selectedVariantByExam[examId]) ?? variants[0],
    [examId, selectedVariantByExam, variants],
  );
  const activeVariantIndex = useMemo(() => {
    const idx = variants.findIndex((item) => item.id === activeVariant?.id);
    return idx >= 0 ? idx : 0;
  }, [activeVariant?.id, variants]);
  const variantCount = Math.max(1, variants.length);
  const variantInnerWidth = variantTrackWidth - VARIANT_TRACK_BORDER * 2 - VARIANT_TRACK_PADDING * 2;
  const variantPillWidth = variantCount > 1 && variantInnerWidth > VARIANT_TRACK_GAP * (variantCount - 1)
    ? (variantInnerWidth - VARIANT_TRACK_GAP * (variantCount - 1)) / variantCount
    : 0;

  useEffect(() => {
    if (variantPillWidth <= 0) return undefined;
    const target = activeVariantIndex * (variantPillWidth + VARIANT_TRACK_GAP);
    const key = `${examId}:${activeVariantIndex}`;
    const widthChanged = Math.abs(measuredVariantWidthRef.current - variantPillWidth) > 0.5;
    const examChanged = lastVariantKeyRef.current !== '' && !lastVariantKeyRef.current.startsWith(`${examId}:`);
    const sameKey = lastVariantKeyRef.current === key;
    measuredVariantWidthRef.current = variantPillWidth;
    lastVariantKeyRef.current = key;

    variantSlideX.stopAnimation();
    if (reducedMotion || examChanged || (widthChanged && sameKey)) {
      variantSlideX.setValue(target);
      return undefined;
    }
    Animated.spring(variantSlideX, {
      toValue: target,
      tension: 255,
      friction: 23,
      useNativeDriver: true,
    }).start();

    return () => {
      variantSlideX.stopAnimation();
    };
  }, [activeVariantIndex, examId, reducedMotion, variantPillWidth, variantSlideX]);

  const handleVariantTrackLayout = useCallback((event: LayoutChangeEvent) => {
    const nextWidth = event.nativeEvent.layout.width;
    if (nextWidth > 0 && Math.abs(nextWidth - variantTrackWidth) > 0.5) {
      setVariantTrackWidth(nextWidth);
    }
  }, [variantTrackWidth]);

  const selectExamTab = useCallback((nextId: ExamGuideRouteId) => {
    if (nextId === examId) return;
    Haptics.selection();
    const prevIdx = EXAM_GUIDES.findIndex((item) => item.id === examId);
    const nextIdx = EXAM_GUIDES.findIndex((item) => item.id === nextId);
    const nextDirection: -1 | 1 = nextIdx > prevIdx ? 1 : -1;
    setExamId(nextId);
    setExamMotion((current) => ({ direction: nextDirection, generation: current.generation + 1 }));
    setSubjectMotion((current) => ({ direction: nextDirection, generation: current.generation + 1 }));
  }, [examId]);

  const selectVariantTab = useCallback((variantId: string, nextIndex: number) => {
    if (variantId === activeVariant?.id) return;
    Haptics.selection();
    const nextDirection: -1 | 1 = nextIndex > activeVariantIndex ? 1 : -1;
    setSelectedVariantByExam((prev) => ({ ...prev, [examId]: variantId }));
    setSubjectMotion((current) => ({ direction: nextDirection, generation: current.generation + 1 }));
  }, [activeVariant?.id, activeVariantIndex, examId]);
  const bestGrade = useMemo(() => getBestGradeForExam(history, examId), [examId, history]);
  const recentExamRecords = useMemo(
    () => history.records.filter((record) => record.examId === examId).slice(0, 4),
    [examId, history.records],
  );

  const draftSummary = useMemo(() => {
    if (!savedDraft) return null;
    const draftVariant = getExamSimulationById(savedDraft.variantId);
    if (!draftVariant) return null;
    const draftGuide = getExamGuide(savedDraft.examId);
    const examVariants = getExamSimulationsForExam(savedDraft.examId);
    const variantIdx = examVariants.findIndex((item) => item.id === draftVariant.id);
    const draftItems = getScopeItems(draftVariant, savedDraft.scope);
    const answered = countDraftAnsweredItems(savedDraft, draftItems);
    return {
      draft: savedDraft,
      guideShortTitle: draftGuide.shortTitle,
      variantLabel: variantIdx >= 0 ? `Varianta ${variantIdx + 1}` : draftVariant.title,
      scopeTitle: getScopeTitle(savedDraft.scope),
      answered,
      total: draftItems.length,
      remainingLabel: formatExamCountdown(savedDraft.secondsLeft),
    };
  }, [savedDraft]);

  const activeFullDraftMatches = Boolean(
    activeVariant && isDraftForSimulation(savedDraft, activeVariant.id, 'full'),
  );

  const pendingSheetActionRef = useRef<(() => void) | null>(null);

  const resumeSavedDraft = () => {
    if (!savedDraft || navLockRef.current) return;
    const target = { variantId: savedDraft.variantId, scope: savedDraft.scope };
    navLockRef.current = true;
    const go = () => {
      beginAppTransition();
      navigation.navigate('ExamSimulation', target);
    };
    if (pendingStart !== null) {
      pendingSheetActionRef.current = go;
      setPendingStart(null);
    } else {
      go();
    }
  };

  const launchSimulation = (scope: ExamSimulationScopeParam) => {
    if (!activeVariant || navLockRef.current) return;
    if (savedDraft && !isDraftForSimulation(savedDraft, activeVariant.id, scope)) {
      Haptics.selection();
      setPendingStart({ variantId: activeVariant.id, scope });
      return;
    }
    navLockRef.current = true;
    beginAppTransition();
    navigation.navigate('ExamSimulation', {
      variantId: activeVariant.id,
      scope,
    });
  };

  const confirmStartFreshSimulation = () => {
    if (!pendingStart || navLockRef.current) return;
    const target = pendingStart;
    navLockRef.current = true;
    Haptics.impact(Haptics.ImpactFeedbackStyle.Light);
    pendingSheetActionRef.current = () => {
      clearExamDraft();
      beginAppTransition();
      navigation.navigate('ExamSimulation', {
        variantId: target.variantId,
        scope: target.scope,
        fresh: true,
      });
    };
    setPendingStart(null);
  };

  const openGuide = useCallback(() => {
    if (navLockRef.current) return;
    navLockRef.current = true;
    beginAppTransition();
    navigation.navigate('ExamGuide', { examId });
  }, [examId, navigation]);

  return (
    <View style={styles.safe}>
      <ComicBackdrop />

      {/* Full-bleed curved dynamic jewel canopy tuned to the selected exam */}
      <View style={[styles.canopy, { paddingTop: insets.top ?? 0 }]}>
        <LinearGradient
          colors={HERO_GRADIENTS[examId]}
          start={{ x: 0.06, y: 0 }}
          end={{ x: 0.94, y: 1 }}
          style={styles.fill}
        />
        <RoyalHeroCanopyBackdrop showGradient={false} />

        <View style={[styles.canopyInner, { width: contentWidth }]}>
          <View style={styles.canopyHeaderRow}>
            <IconButton
              label="Înapoi"
              onPress={() => {
                beginAppTransition();
                navigation.goBack();
              }}
              size={42}
              backdrop={(
                <CachedOutsetShadow
                  borderRadius={21}
                  shadow={LIQUID_SHADOWS.canopyGlassOutset}
                  padTop={10}
                  padX={14}
                  padBottom={18}
                />
              )}
            >
              <MiniGlyph name="back" size={18} color={colors.violetDeep} />
            </IconButton>

            <View style={styles.canopyTitleCopy}>
              <Text maxFontSizeMultiplier={1.25} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78} style={styles.canopyTitle}>
                Examene <Text style={styles.canopyTitleAccent}>EN &amp; BAC</Text>
              </Text>
              <View style={styles.canopyEyebrowRow}>
                <View style={styles.canopyEyebrowDot} />
                <Text maxFontSizeMultiplier={1.15} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.76} style={styles.canopyEyebrow}>
                  {guide.eyebrow}
                </Text>
              </View>
            </View>

            <View style={styles.canopyTrophyWrap}>
              <CachedOutsetShadow
                borderRadius={21}
                shadow={LIQUID_SHADOWS.canopyGlassOutset}
                padTop={10}
                padX={14}
                padBottom={18}
              />
              <View style={styles.canopyTrophyBadge}>
                <CachedInsetRelief borderRadius={21} shadow={LIQUID_SHADOWS.cardInsetSoft} zIndex={1} />
                <View style={styles.frontLayer}>
                  <AppIcon name="trophy" size={26} />
                </View>
              </View>
            </View>
          </View>

          <View style={styles.canopyHeroRow}>
            <View style={styles.canopyHeroCopy}>
              <View style={styles.heroBadgeRow}>
                <View style={styles.heroBadge}>
                  <CachedSurface
                    borderRadius={radii.pill}
                    backgroundColor="rgba(18, 12, 46, 0.32)"
                    borderWidth={1}
                    borderColor="rgba(255, 255, 255, 0.28)"
                    shadow={LIQUID_SHADOWS.canopyGlassOutset}
                    padTop={5}
                    padX={7}
                    padBottom={9}
                  />
                  <Text maxFontSizeMultiplier={1.1} style={styles.heroBadgeText}>
                    ⏱ {guide.durationMinutes} min · 100p
                  </Text>
                </View>
                {bestGrade !== null ? (
                  <View style={styles.bestGradeBadge}>
                    <CachedSurface
                      borderRadius={radii.pill}
                      backgroundColor={colors.lime}
                      borderWidth={1.1}
                      borderColor="#FFFFFF"
                      shadow={LIQUID_SHADOWS.limeOutset}
                      padTop={5}
                      padX={7}
                      padBottom={9}
                    />
                    <Text maxFontSizeMultiplier={1.1} style={styles.bestGradeText}>
                      ★ Record: {formatRomanianGrade(bestGrade)}
                    </Text>
                  </View>
                ) : null}
              </View>
              <SmoothSettle changeKey={`${examId}-${activeVariant?.id ?? ''}`} distance={5}>
                <Text maxFontSizeMultiplier={1.2} style={styles.canopyHeroTitle}>
                  {activeVariant?.title ?? guide.title}
                </Text>
              </SmoothSettle>
            </View>

            <View style={styles.heroMascotWrap}>
              <SpotlightAura size={76} tone="onViolet" active={motionActive} />
              <Mascot pose="cheer" size={78} active={motionActive} />
            </View>
          </View>
        </View>
      </View>

      {/* Straddling 3D Liquid-Glass tactile exam switcher */}
      <View style={styles.examPickerWrap}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={[styles.examPickerRow, { paddingHorizontal: gutter }]}
        >
          {EXAM_GUIDES.map((item) => {
            const active = item.id === examId;
            return (
              <PressableScale
                key={item.id}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                pressedScale={0.95}
                haptic="none"
                onPress={() => selectExamTab(item.id)}
                contentStyle={styles.examPill}
              >
                <CachedSurface
                  borderRadius={radii.pill}
                  backgroundColor={active ? colors.violet : '#FFFFFF'}
                  shadow={active ? LIQUID_SHADOWS.pillActiveViolet : LIQUID_SHADOWS.chipSurface}
                  borderWidth={1.15}
                  borderColor={active ? 'rgba(255, 255, 255, 0.36)' : '#FFFFFF'}
                  padTop={6}
                  padX={9}
                  padBottom={11}
                />
                <Text style={[styles.examPillText, active && styles.examPillTextActive]}>
                  {item.shortTitle}
                </Text>
              </PressableScale>
            );
          })}
        </ScrollView>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingHorizontal: gutter, paddingBottom: Math.max(insets.bottom, 18) + 24 },
        ]}
      >
        <View style={[styles.page, { maxWidth: contentWidth }]}>
          <SmoothPresence visible={Boolean(draftSummary)} distance={10} enterDuration={230} exitDuration={150}>
            {draftSummary ? (
              <View style={styles.cardShadow}>
                <CachedOutsetShadow
                  borderRadius={26}
                  shadow={LIQUID_SHADOWS.goldSoftOutset}
                  padTop={12}
                  padX={16}
                  padBottom={22}
                />
                <View style={styles.resumeCard}>
                  <MissionCardBackdrop tone="setup" />
                  <CachedInsetRelief borderRadius={25} shadow={LIQUID_SHADOWS.goldSoftInset} zIndex={1} />
                  <View style={styles.resumeRail} />
                  <View style={styles.resumeTopRow}>
                    <View style={styles.resumeBadge}>
                      <Text style={styles.resumeBadgeText}>
                        ⏸ SIMULARE ÎN PAUZĂ · {draftSummary.guideShortTitle.toUpperCase()}
                      </Text>
                    </View>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Șterge simularea salvată"
                      hitSlop={8}
                      onPress={() => {
                        Haptics.selection();
                        setDiscardSheetOpen(true);
                      }}
                      style={({ pressed }) => [styles.resumeDiscardBtn, pressed && styles.pressed]}
                    >
                      <Text style={styles.resumeDiscardText}>Șterge</Text>
                    </Pressable>
                  </View>
                  <Text style={styles.resumeTitle}>
                    {draftSummary.variantLabel} · {draftSummary.scopeTitle}
                  </Text>
                  <Text style={styles.resumeMeta}>
                    {draftSummary.answered}/{draftSummary.total} itemi completați · ⏱ {draftSummary.remainingLabel} timp rămas
                  </Text>
                  <PressableScale
                    accessibilityRole="button"
                    accessibilityLabel={`Continuă simularea salvată ${draftSummary.guideShortTitle} ${draftSummary.variantLabel}`}
                    pressedScale={0.97}
                    haptic="medium"
                    onPress={resumeSavedDraft}
                    backdrop={(
                      <CachedOutsetShadow
                        borderRadius={radii.pill}
                        shadow={LIQUID_SHADOWS.limeOutset}
                        padTop={10}
                        padX={16}
                        padBottom={20}
                      />
                    )}
                    contentStyle={styles.resumeCta}
                  >
                    <LinearGradient
                      pointerEvents="none"
                      colors={['#FFE278', '#FFC02E', '#EA940A']}
                      start={{ x: 0.08, y: 0 }}
                      end={{ x: 0.92, y: 1 }}
                      style={styles.fill}
                    />
                    <CachedInsetRelief borderRadius={radii.pill} shadow={LIQUID_SHADOWS.limeInset} zIndex={1} />
                    <Text style={styles.resumeCtaText}>Continuă de unde ai rămas</Text>
                    <View style={styles.heroCtaArrow}>
                      <MiniGlyph name="next" size={16} color={colors.paper} />
                    </View>
                  </PressableScale>
                </View>
              </View>
            ) : null}
          </SmoothPresence>

          {/* Flagship 3D Liquid-Glass Simulation Launch Studio Card */}
          <StaggerCardSlot
            index={0}
            generation={examMotion.generation}
            direction={examMotion.direction}
            motionActive={transitionSettled}
            reducedMotion={reducedMotion}
          >
          <View style={styles.cardShadow}>
            <CachedOutsetShadow
              borderRadius={28}
              shadow={LIQUID_SHADOWS.cardOutset}
              padTop={14}
              padX={18}
              padBottom={24}
            />
            <View style={styles.simStudioCard}>
              <StudioCardBackdrop />
              <CachedInsetRelief borderRadius={27} shadow={LIQUID_SHADOWS.cardInset} zIndex={1} />
              <View style={styles.studioHeaderRow}>
                <View style={styles.studioKickerPill}>
                  <Text accessible={false} style={styles.studioKickerSpark}>✦</Text>
                  <Text maxFontSizeMultiplier={1.15} style={styles.studioKickerText}>
                    SIMULARE TIP EXAMEN · 1–10
                  </Text>
                </View>
                <Text style={styles.studioOfficeText}>
                  {variants.length > 1 ? `${variants.length} variante · 10p oficiu` : '10p oficiu'}
                </Text>
              </View>

              {variants.length > 1 ? (
                <View
                  collapsable={false}
                  onLayout={handleVariantTrackLayout}
                  accessibilityRole="tablist"
                  style={styles.variantGrid}
                >
                  <CachedInsetRelief borderRadius={18} shadow={LIQUID_SHADOWS.trackRecess} zIndex={0} />
                  {variantPillWidth > 0 ? (
                    <Animated.View
                      pointerEvents="none"
                      style={[
                        styles.variantSlider,
                        {
                          width: variantPillWidth,
                          transform: [{ translateX: variantSlideX }],
                        },
                      ]}
                    >
                      <LinearGradient
                        pointerEvents="none"
                        colors={['#8E49FF', '#6520EC', '#4812BE']}
                        start={{ x: 0.08, y: 0 }}
                        end={{ x: 0.92, y: 1 }}
                        style={styles.fill}
                      />
                      <CachedInsetRelief borderRadius={14} shadow={LIQUID_SHADOWS.violetInset} />
                    </Animated.View>
                  ) : null}
                  {variants.map((variant, index) => {
                    const selected = variant.id === activeVariant?.id;
                    const variantBest = getBestGradeForVariant(history, variant.id);
                    return (
                      <Pressable
                        key={variant.id}
                        accessibilityRole="tab"
                        accessibilityState={{ selected }}
                        accessibilityLabel={`Alege Varianta ${index + 1} pentru ${guide.shortTitle}`}
                        onPress={() => selectVariantTab(variant.id, index)}
                        style={({ pressed }) => [
                          styles.variantPill,
                          variantPillWidth <= 0 && selected && styles.variantPillActive,
                          pressed && styles.pressed,
                        ]}
                      >
                        <Text
                          numberOfLines={1}
                          adjustsFontSizeToFit
                          minimumFontScale={0.82}
                          maxFontSizeMultiplier={1.15}
                          style={[styles.variantPillTitle, selected && styles.variantPillTitleActive]}
                        >
                          Varianta {index + 1}
                        </Text>
                        <Text
                          numberOfLines={1}
                          adjustsFontSizeToFit
                          minimumFontScale={0.78}
                          maxFontSizeMultiplier={1.1}
                          style={[
                            styles.variantPillMeta,
                            variantBest !== null && styles.variantPillMetaScored,
                            selected && styles.variantPillMetaActive,
                          ]}
                        >
                          {variantBest !== null ? `★ ${formatRomanianGrade(variantBest)}` : '100p · nouă'}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              ) : null}

              <Text style={styles.studioSubtitle}>
                {examId === 'en'
                  ? 'Cronometru real, barem model pas cu pas, corectare foto AI la Subiectul III și notă estimată.'
                  : 'Cronometru real, barem model pas cu pas, corectare foto AI la Subiectele II și III și notă estimată.'}
              </Text>

              <PressableScale
                accessibilityRole="button"
                accessibilityLabel={`Începe simularea completă ${activeVariant?.title ?? guide.title}`}
                pressedScale={0.97}
                haptic="medium"
                onPress={() => launchSimulation('full')}
                backdrop={(
                  <CachedOutsetShadow
                    borderRadius={radii.pill}
                    shadow={LIQUID_SHADOWS.limeOutset}
                    padTop={10}
                    padX={16}
                    padBottom={20}
                  />
                )}
                contentStyle={styles.heroCta}
              >
                <LinearGradient
                  pointerEvents="none"
                  colors={['#FFE278', '#FFC02E', '#EA940A']}
                  start={{ x: 0.08, y: 0 }}
                  end={{ x: 0.92, y: 1 }}
                  style={styles.fill}
                />
                <CachedInsetRelief borderRadius={radii.pill} shadow={LIQUID_SHADOWS.limeInset} zIndex={1} />
                <View style={styles.heroCtaBadge}>
                  <CachedSurface
                    borderRadius={19}
                    backgroundColor="#FFFFFF"
                    shadow={LIQUID_SHADOWS.orbMintSurface}
                    padTop={6}
                    padX={8}
                    padBottom={10}
                  />
                  <View style={styles.frontLayer}>
                    <AppIcon name="simulation" size={24} />
                  </View>
                </View>
                <Text style={styles.heroCtaText}>
                  {activeFullDraftMatches && draftSummary
                    ? `Continuă Varianta ${activeVariantIndex + 1} (${draftSummary.answered}/${draftSummary.total})`
                    : variants.length > 1
                      ? `Începe Varianta ${activeVariantIndex + 1} completă`
                      : 'Începe simularea completă'}
                </Text>
                <View style={styles.heroCtaArrow}>
                  <MiniGlyph name="next" size={16} color={colors.paper} />
                </View>
              </PressableScale>
            </View>
          </View>
          </StaggerCardSlot>

          <StaggerCardSlot
            index={1}
            generation={examMotion.generation}
            direction={examMotion.direction}
            motionActive={transitionSettled}
            reducedMotion={reducedMotion}
          >
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel={`Vezi structura vizuală și modelele rezolvate pentru ${guide.title}`}
            pressedScale={0.975}
            haptic="light"
            onPress={openGuide}
            backdrop={(
              <CachedOutsetShadow
                borderRadius={24}
                shadow={LIQUID_SHADOWS.cyanSoftOutset}
                padTop={12}
                padX={16}
                padBottom={22}
              />
            )}
            contentStyle={styles.guideCard}
          >
            <LinearGradient
              pointerEvents="none"
              colors={['#FFFFFF', '#F3FDFF', '#DCF7FE']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.fill}
            />
            <CachedInsetRelief borderRadius={23} shadow={LIQUID_SHADOWS.cyanSoftInset} zIndex={1} />
            <View style={styles.guideRail} />
            <View style={styles.guideIcon}>
              <CachedSurface
                borderRadius={16}
                backgroundColor="#FFFFFF"
                shadow={LIQUID_SHADOWS.orbCyanSurface}
                padTop={7}
                padX={9}
                padBottom={12}
              />
              <View style={styles.frontLayer}>
                <AppIcon name="examPapers" size={28} />
              </View>
            </View>
            <View style={styles.guideCopy}>
              <Text style={styles.cardKicker}>STRUCTURĂ &amp; MODELE PE BAREM</Text>
              <Text style={styles.guideTitle}>Cum arată examenul ({guide.shortTitle})</Text>
              <Text style={styles.guideNote}>
                10p oficiu + 30p S.I + 30p S.II + 30p S.III, strategia pe minute și modele rezolvate.
              </Text>
            </View>
            <View style={styles.guideArrow}>
              <MiniGlyph name="next" size={16} color={colors.cyanDeep} />
            </View>
          </PressableScale>
          </StaggerCardSlot>

          <DeferredReveal visible={transitionSettled} gap={13}>
              <View style={styles.subjectsBlock}>
                <Text style={styles.sectionKicker}>
                  ANTRENAMENT PE UN SINGUR SUBIECT · VARIANTA {activeVariantIndex + 1}
                </Text>
            <View style={styles.subjectsList}>
              {guide.subjects.map((subject, subjectIdx) => {
                const mins = activeVariant ? getScopeDurationMinutes(activeVariant, subject.id) : subject.recommendedMinutes;
                const isRubric = subject.id === 's3' || (examId !== 'en' && subject.id === 's2');
                const subjectPaused = Boolean(
                  activeVariant && isDraftForSimulation(savedDraft, activeVariant.id, subject.id),
                );
                return (
                  <StaggerCardSlot
                    key={subject.id}
                    index={subjectIdx}
                    generation={subjectMotion.generation}
                    direction={subjectMotion.direction}
                    motionActive={transitionSettled}
                    reducedMotion={reducedMotion}
                  >
                  <View style={styles.cardShadow}>
                    <PressableScale
                      accessibilityRole="button"
                      accessibilityLabel={`Antrenament ${subject.label}, ${subject.points} puncte`}
                      pressedScale={0.975}
                      haptic="selection"
                      onPress={() => launchSimulation(subject.id)}
                      backdrop={(
                        <CachedOutsetShadow
                          borderRadius={22}
                          shadow={LIQUID_SHADOWS.cardOutsetSoft}
                          padTop={10}
                          padX={14}
                          padBottom={18}
                        />
                      )}
                      contentStyle={styles.subjectCard}
                    >
                      <LinearGradient
                        pointerEvents="none"
                        colors={['#FFFFFF', '#FBF8FF']}
                        start={{ x: 0.5, y: 0 }}
                        end={{ x: 0.5, y: 1 }}
                        style={styles.fill}
                      />
                      <CachedInsetRelief borderRadius={21} shadow={LIQUID_SHADOWS.cardInsetSoft} zIndex={1} />
                      <View style={[styles.subjectRail, { backgroundColor: SUBJECT_ACCENTS[subject.id] }]} />
                      <View style={styles.subjectBody}>
                        <View style={styles.subjectMetaRow}>
                          <View style={styles.subjectPtsPill}>
                            <Text style={styles.subjectPtsText}>{subject.points}p</Text>
                          </View>
                          <Text style={styles.subjectTimeText}>⏱ ~{mins} min</Text>
                          {subjectPaused ? (
                            <View style={styles.pausedSubjectTag}>
                              <Text style={styles.pausedSubjectTagText}>⏸ În pauză</Text>
                            </View>
                          ) : isRubric ? (
                            <View style={styles.aiPhotoTag}>
                              <Text style={styles.aiPhotoTagText}>📷 Corectare foto AI</Text>
                            </View>
                          ) : (
                            <View style={styles.autoTag}>
                              <Text style={styles.autoTagText}>⚡ Corectare automată</Text>
                            </View>
                          )}
                        </View>
                        <Text style={styles.subjectTitle}>{subject.label}</Text>
                        <Text style={styles.subjectFormat}>
                          {subject.formatLabel} · {subject.summary}
                        </Text>
                      </View>
                      <View style={styles.subjectArrow}>
                        <CachedSurface
                          borderRadius={15}
                          backgroundColor={colors.violetSoft}
                          borderWidth={1}
                          borderColor="#FFFFFF"
                          shadow={LIQUID_SHADOWS.orbSurface}
                          padTop={4}
                          padX={4}
                          padBottom={6}
                        />
                        <View style={styles.frontLayer}>
                          <MiniGlyph name="next" size={15} color={colors.violetDeep} />
                        </View>
                      </View>
                    </PressableScale>
                  </View>
                  </StaggerCardSlot>
                );
              })}
            </View>
          </View>

          {recentExamRecords.length > 0 ? (
            <View style={styles.historyBlock}>
              <Text style={styles.sectionKicker}>ULTIMELE TALE SIMULĂRI · {guide.shortTitle}</Text>
              <View style={styles.historyList}>
                {recentExamRecords.map((record, recIndex) => {
                  const recVariantIdx = variants.findIndex((item) => item.id === record.variantId);
                  const variantPrefix = recVariantIdx >= 0 ? `Varianta ${recVariantIdx + 1} · ` : '';
                  return (
                    <StaggerCardSlot
                      key={record.id}
                      index={recIndex}
                      generation={examMotion.generation}
                      direction={examMotion.direction}
                      motionActive={transitionSettled}
                      reducedMotion={reducedMotion}
                    >
                    <View style={styles.cardShadow}>
                      <CachedOutsetShadow
                        borderRadius={20}
                        shadow={LIQUID_SHADOWS.cardOutsetSoft}
                        padTop={8}
                        padX={12}
                        padBottom={16}
                      />
                      <View style={styles.historyRow}>
                        <LinearGradient
                          pointerEvents="none"
                          colors={['#FFFFFF', '#FBF8FF']}
                          start={{ x: 0.5, y: 0 }}
                          end={{ x: 0.5, y: 1 }}
                          style={styles.fill}
                        />
                        <CachedInsetRelief borderRadius={19} shadow={LIQUID_SHADOWS.cardInsetSoft} zIndex={1} />
                        <View style={styles.historyGradeBadge}>
                          <Text style={styles.historyGradeText}>
                            {record.grade !== null
                              ? formatRomanianGrade(record.grade)
                              : `${record.awardedPoints}p`}
                          </Text>
                        </View>
                        <View style={styles.historyCopy}>
                          <Text style={styles.historyTitle}>
                            {variantPrefix}{getScopeTitle(record.scope)}
                          </Text>
                          <Text style={styles.historyMeta}>
                            {record.awardedPoints} din {record.maxPoints} puncte · {Math.max(1, Math.round(record.elapsedSeconds / 60))} min
                          </Text>
                          {typeof record.pauseCount === 'number' ? (
                            <View
                              style={[
                                styles.historyConditionTag,
                                record.pauseCount === 0 ? styles.historyConditionReal : styles.historyConditionPaused,
                              ]}
                            >
                              <Text
                                style={[
                                  styles.historyConditionText,
                                  record.pauseCount === 0 ? styles.historyConditionTextReal : styles.historyConditionTextPaused,
                                ]}
                              >
                                {record.pauseCount === 0
                                  ? '✓ Condiții reale de examen'
                                  : record.pauseCount === 1
                                    ? '⏸ Cu 1 pauză'
                                    : `⏸ Cu ${record.pauseCount} pauze`}
                              </Text>
                            </View>
                          ) : null}
                        </View>
                      </View>
                    </View>
                    </StaggerCardSlot>
                  );
                })}
              </View>
            </View>
          ) : null}
          </DeferredReveal>
        </View>
      </ScrollView>

      <ComicBottomSheet
        visible={pendingStart !== null}
        onClose={() => setPendingStart(null)}
        onAfterClose={() => {
          const action = pendingSheetActionRef.current;
          pendingSheetActionRef.current = null;
          action?.();
        }}
        maxHeight="72%"
      >
        <ScrollView
          bounces={false}
          showsVerticalScrollIndicator={false}
          style={{ marginHorizontal: -20 }}
          contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 4, paddingBottom: 14 }}
        >
          <Text style={styles.sheetTitle}>Ai o simulare în pauză</Text>
          <Text style={styles.sheetBody}>
            {draftSummary
              ? `Ai progres salvat la ${draftSummary.guideShortTitle} · ${draftSummary.variantLabel} (${draftSummary.answered}/${draftSummary.total} itemi, ${draftSummary.remainingLabel} timp rămas). Vrei să o continui sau să începi simularea nouă?`
              : 'Ai deja o simulare salvată. Vrei să o continui sau să începi una nouă?'}
          </Text>
          <View style={styles.sheetActions}>
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel="Continuă simularea salvată"
              pressedScale={0.97}
              haptic="medium"
              onPress={resumeSavedDraft}
              backdrop={(
                <CachedOutsetShadow
                  borderRadius={radii.pill}
                  shadow={LIQUID_SHADOWS.limeOutset}
                  padTop={8}
                  padX={12}
                  padBottom={16}
                />
              )}
              contentStyle={styles.sheetPrimaryBtn}
            >
              <LinearGradient
                pointerEvents="none"
                colors={['#FFE278', '#FFC02E', '#EA940A']}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.fill}
              />
              <CachedInsetRelief borderRadius={radii.pill} shadow={LIQUID_SHADOWS.limeInset} zIndex={1} />
              <Text style={styles.sheetPrimaryText}>Continuă simularea salvată</Text>
            </PressableScale>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Începe simularea nouă și înlocuiește progresul salvat"
              onPress={confirmStartFreshSimulation}
              style={({ pressed }) => [styles.sheetDangerBtn, pressed && styles.pressed]}
            >
              <Text style={styles.sheetDangerText}>Începe simularea nouă (înlocuiește progresul)</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Anulează"
              onPress={() => setPendingStart(null)}
              style={({ pressed }) => [styles.sheetCancelBtn, pressed && styles.pressed]}
            >
              <Text style={styles.sheetCancelText}>Anulează</Text>
            </Pressable>
          </View>
        </ScrollView>
      </ComicBottomSheet>

      <ComicBottomSheet
        visible={discardSheetOpen}
        onClose={() => setDiscardSheetOpen(false)}
        onAfterClose={() => {
          const action = pendingSheetActionRef.current;
          pendingSheetActionRef.current = null;
          action?.();
        }}
        maxHeight="62%"
      >
        <ScrollView
          bounces={false}
          showsVerticalScrollIndicator={false}
          style={{ marginHorizontal: -20 }}
          contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 4, paddingBottom: 14 }}
        >
          <Text style={styles.sheetTitle}>Ștergi simularea salvată?</Text>
          <Text style={styles.sheetBody}>
            {draftSummary
              ? `Progresul salvat pentru ${draftSummary.guideShortTitle} · ${draftSummary.variantLabel} (${draftSummary.answered}/${draftSummary.total} itemi) va fi șters definitiv.`
              : 'Progresul simulării în pauză va fi șters.'}
          </Text>
          <View style={styles.sheetActions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Șterge definitiv simularea salvată"
              onPress={() => {
                Haptics.selection();
                pendingSheetActionRef.current = () => {
                  clearExamDraft();
                };
                setDiscardSheetOpen(false);
              }}
              style={({ pressed }) => [styles.sheetDangerBtn, pressed && styles.pressed]}
            >
              <Text style={styles.sheetDangerText}>Da, șterge progresul salvat</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Păstrează simularea salvată"
              onPress={() => setDiscardSheetOpen(false)}
              style={({ pressed }) => [styles.sheetCancelBtn, pressed && styles.pressed]}
            >
              <Text style={styles.sheetCancelText}>Păstrează</Text>
            </Pressable>
          </View>
        </ScrollView>
      </ComicBottomSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.canvas },
  fill: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },

  canopy: {
    width: '100%',
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
    overflow: 'hidden',
    paddingBottom: 28,
    position: 'relative',
    zIndex: 4,
  },
  canopyGlowLeft: {
    position: 'absolute',
    width: 220,
    height: 220,
    borderRadius: 110,
    top: -80,
    left: -50,
    backgroundColor: 'rgba(67, 214, 230, 0.2)',
  },
  canopyGlowRight: {
    position: 'absolute',
    width: 190,
    height: 190,
    borderRadius: 95,
    bottom: -75,
    right: 20,
    backgroundColor: 'rgba(255, 196, 46, 0.16)',
  },
  canopyOrbitArc: {
    position: 'absolute',
    width: 280,
    height: 280,
    borderRadius: 140,
    borderWidth: 1.2,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    top: -120,
    right: -85,
  },
  canopyGlyphSum: {
    position: 'absolute',
    right: 112,
    top: 56,
    fontFamily: fonts.display,
    fontSize: 26,
    color: 'rgba(255, 255, 255, 0.12)',
    transform: [{ rotate: '-10deg' }],
  },
  canopyStar: {
    position: 'absolute',
    left: 24,
    bottom: 24,
    fontFamily: fonts.display,
    fontSize: 13,
    color: 'rgba(255, 196, 46, 0.34)',
  },
  canopyInner: {
    maxWidth: 560,
    alignSelf: 'center',
    paddingTop: 6,
    gap: 10,
  },
  canopyHeaderRow: {
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  canopyTitleCopy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  canopyTitle: {
    fontFamily: fonts.display,
    color: colors.paper,
    fontSize: 23,
    lineHeight: 27,
    letterSpacing: -0.3,
    textShadowColor: 'rgba(18, 6, 62, 0.28)',
    textShadowOffset: { width: 0, height: 1.5 },
    textShadowRadius: 3,
  },
  canopyTitleAccent: {
    color: colors.lime,
  },
  canopyEyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  canopyEyebrowDot: {
    width: 6.5,
    height: 6.5,
    borderRadius: 3.5,
    backgroundColor: colors.lime,
  },
  canopyEyebrow: {
    flexShrink: 1,
    fontFamily: fonts.bodyBold,
    color: 'rgba(242, 240, 255, 0.92)',
    fontSize: 10,
    letterSpacing: 0.85,
    includeFontPadding: false,
  },
  canopyTrophyWrap: {
    position: 'relative',
    flexShrink: 0,
  },
  frontLayer: {
    zIndex: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardShadow: {
    position: 'relative',
  },
  canopyTrophyBadge: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#FFFFFF',
    borderWidth: 2,
    borderColor: colors.lime,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    position: 'relative',
    zIndex: 1,
  },
  canopyHeroRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  canopyHeroCopy: {
    flex: 1,
    minWidth: 0,
    gap: 6,
  },
  heroBadgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 7,
  },
  heroBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4.5,
    borderRadius: radii.pill,
    position: 'relative',
  },
  heroBadgeText: {
    fontFamily: fonts.bodyBold,
    color: colors.paper,
    fontSize: 11,
    includeFontPadding: false,
    zIndex: 2,
  },
  bestGradeBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4.5,
    borderRadius: radii.pill,
    position: 'relative',
  },
  bestGradeText: {
    fontFamily: fonts.bodyBold,
    color: colors.ink,
    fontSize: 11,
    includeFontPadding: false,
    zIndex: 2,
  },
  canopyHeroTitle: {
    fontFamily: fonts.display,
    color: colors.paper,
    fontSize: 19,
    lineHeight: 23,
    textShadowColor: 'rgba(18, 6, 62, 0.24)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2,
  },
  heroMascotWrap: {
    width: 82,
    height: 80,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    flexShrink: 0,
  },

  examPickerWrap: { marginTop: -20, paddingBottom: 6, zIndex: 8 },
  examPickerRow: { gap: 8, alignItems: 'center', paddingTop: 6, paddingBottom: 12 },
  examPill: {
    minHeight: 38,
    paddingHorizontal: 15,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  examPillText: {
    fontFamily: fonts.bodyBold,
    color: colors.inkSoft,
    fontSize: 12.5,
    includeFontPadding: false,
    zIndex: 2,
  },
  examPillTextActive: { color: colors.paper },

  scrollContent: { flexGrow: 1, paddingTop: 10 },
  page: { width: '100%', alignSelf: 'center', gap: 13 },

  simStudioCard: {
    borderRadius: 26,
    borderWidth: 1,
    borderColor: '#E4DFF2',
    backgroundColor: '#FFFFFF',
    padding: 16,
    paddingBottom: 20,
    gap: 10,
    overflow: 'hidden',
    position: 'relative',
    zIndex: 1,
  },
  studioHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    zIndex: 2,
  },
  studioKickerPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radii.pill,
    backgroundColor: colors.goldSoft,
  },
  studioKickerSpark: {
    fontFamily: fonts.display,
    color: '#A56A00',
    fontSize: 11,
  },
  studioKickerText: {
    fontFamily: fonts.bodyBold,
    color: '#7D4E00',
    fontSize: 10,
    letterSpacing: 0.7,
    includeFontPadding: false,
  },
  studioOfficeText: {
    fontFamily: fonts.bodyBold,
    color: colors.violetDeep,
    fontSize: 11,
  },
  variantGrid: {
    flexDirection: 'row',
    gap: VARIANT_TRACK_GAP,
    padding: VARIANT_TRACK_PADDING,
    borderRadius: 19,
    borderWidth: VARIANT_TRACK_BORDER,
    borderColor: 'rgba(255, 255, 255, 0.9)',
    backgroundColor: '#EFE8FF',
    position: 'relative',
    overflow: 'hidden',
    zIndex: 2,
  },
  variantSlider: {
    position: 'absolute',
    top: VARIANT_TRACK_PADDING,
    bottom: VARIANT_TRACK_PADDING,
    left: VARIANT_TRACK_PADDING,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.36)',
    overflow: 'hidden',
    zIndex: 1,
  },
  variantPill: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 8,
    paddingVertical: 8,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    position: 'relative',
    zIndex: 2,
  },
  variantPillActive: {
    backgroundColor: colors.violet,
  },
  variantPillTitle: {
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 13.5,
    includeFontPadding: false,
    zIndex: 2,
  },
  variantPillTitleActive: {
    color: colors.paper,
  },
  variantPillMeta: {
    fontFamily: fonts.bodyBold,
    color: colors.inkMuted,
    fontSize: 10.5,
    includeFontPadding: false,
    zIndex: 2,
  },
  variantPillMetaScored: {
    color: '#2A7A16',
  },
  variantPillMetaActive: {
    color: colors.lime,
  },
  studioSubtitle: {
    fontFamily: fonts.bodyMedium,
    color: colors.inkSoft,
    fontSize: 13,
    lineHeight: 18,
    zIndex: 2,
  },
  heroCta: {
    marginTop: 2,
    minHeight: 54,
    borderRadius: radii.pill,
    borderWidth: 1.25,
    borderColor: '#FFF0B0',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 10,
    overflow: 'hidden',
    position: 'relative',
    zIndex: 1,
  },
  heroCtaBadge: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    zIndex: 2,
    flexShrink: 0,
  },
  heroCtaText: {
    flex: 1,
    flexShrink: 1,
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 16.5,
    lineHeight: 20.5,
    zIndex: 2,
  },
  heroCtaArrow: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    zIndex: 2,
  },

  guideCard: {
    borderRadius: 24,
    borderWidth: 1.3,
    borderColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    paddingRight: 13,
    gap: 11,
    overflow: 'hidden',
    position: 'relative',
    zIndex: 1,
  },
  guideRail: {
    width: 5,
    alignSelf: 'stretch',
    backgroundColor: colors.cyan,
    zIndex: 2,
  },
  guideIcon: {
    width: 46,
    height: 46,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    zIndex: 2,
    flexShrink: 0,
  },
  guideCopy: { flex: 1, minWidth: 0, paddingVertical: 13, zIndex: 2 },
  cardKicker: {
    ...typography.kicker,
    fontSize: 9.5,
    color: colors.cyanDeep,
  },
  guideTitle: {
    marginTop: 2,
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 17,
    lineHeight: 20.5,
  },
  guideNote: {
    marginTop: 2,
    fontFamily: fonts.body,
    color: colors.inkSoft,
    fontSize: 12,
    lineHeight: 16.5,
  },
  guideArrow: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },

  subjectsBlock: { gap: 9, marginTop: 2 },
  sectionKicker: {
    ...typography.kicker,
    fontSize: 10.5,
    color: colors.violetDeep,
    paddingHorizontal: 2,
  },
  subjectsList: { gap: 10 },
  subjectCard: {
    borderRadius: 22,
    borderWidth: 1.25,
    borderColor: '#FFFFFF',
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    paddingRight: 12,
    gap: 10,
    overflow: 'hidden',
    position: 'relative',
    zIndex: 1,
  },
  subjectRail: {
    width: 5,
    alignSelf: 'stretch',
    zIndex: 2,
  },
  subjectBody: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 12,
    paddingLeft: 2,
    gap: 4,
    zIndex: 2,
  },
  subjectMetaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  subjectPtsPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radii.pill,
    backgroundColor: colors.violetSoft,
  },
  subjectPtsText: {
    fontFamily: fonts.bodyBold,
    color: colors.violetDeep,
    fontSize: 10.5,
    includeFontPadding: false,
  },
  subjectTimeText: {
    fontFamily: fonts.bodyBold,
    color: colors.inkMuted,
    fontSize: 11,
  },
  aiPhotoTag: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radii.pill,
    backgroundColor: colors.limeSoft,
  },
  aiPhotoTagText: {
    fontFamily: fonts.bodyBold,
    color: colors.limeDeep,
    fontSize: 10,
    includeFontPadding: false,
  },
  autoTag: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radii.pill,
    backgroundColor: colors.cyanSoft,
  },
  autoTagText: {
    fontFamily: fonts.bodyBold,
    color: colors.cyanDeep,
    fontSize: 10,
    includeFontPadding: false,
  },
  subjectTitle: {
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 16.5,
    lineHeight: 20,
  },
  subjectFormat: {
    fontFamily: fonts.body,
    color: colors.inkSoft,
    fontSize: 12,
    lineHeight: 16.5,
  },
  subjectArrow: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    zIndex: 2,
  },

  historyBlock: { gap: 9, marginTop: 2 },
  historyList: { gap: 9 },
  historyRow: {
    borderRadius: 20,
    borderWidth: 1.25,
    borderColor: '#FFFFFF',
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    padding: 11,
    gap: 11,
    overflow: 'hidden',
    position: 'relative',
    zIndex: 1,
  },
  historyGradeBadge: {
    minWidth: 54,
    height: 42,
    borderRadius: 14,
    borderWidth: 1.2,
    borderColor: '#C5E67A',
    backgroundColor: colors.limeSoft,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
    zIndex: 2,
  },
  historyGradeText: {
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 17,
  },
  historyCopy: { flex: 1, minWidth: 0, zIndex: 2 },
  historyTitle: {
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 15.5,
  },
  historyMeta: {
    marginTop: 2,
    fontFamily: fonts.bodyMedium,
    color: colors.inkSoft,
    fontSize: 12,
  },
  historyConditionTag: {
    alignSelf: 'flex-start',
    marginTop: 5,
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: radii.pill,
    borderWidth: 1,
  },
  historyConditionReal: {
    backgroundColor: colors.limeSoft,
    borderColor: '#C5E67A',
  },
  historyConditionPaused: {
    backgroundColor: '#FAF6FF',
    borderColor: '#E5DCFF',
  },
  historyConditionText: {
    fontFamily: fonts.bodyBold,
    fontSize: 10.5,
    includeFontPadding: false,
  },
  historyConditionTextReal: {
    color: colors.limeDeep,
  },
  historyConditionTextPaused: {
    color: colors.inkSoft,
  },
  resumeCard: {
    borderRadius: 26,
    borderWidth: 1.3,
    borderColor: '#FFFFFF',
    backgroundColor: '#FFF9DC',
    paddingTop: 15,
    paddingBottom: 20,
    paddingLeft: 18,
    paddingRight: 16,
    gap: 8,
    overflow: 'hidden',
    position: 'relative',
    zIndex: 1,
  },
  resumeRail: {
    position: 'absolute',
    left: 0,
    top: 16,
    bottom: 16,
    width: 4.5,
    borderTopRightRadius: 4,
    borderBottomRightRadius: 4,
    backgroundColor: '#D49600',
    zIndex: 2,
  },
  resumeTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    zIndex: 2,
  },
  resumeBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radii.pill,
    backgroundColor: '#FFF2B2',
    borderWidth: 1,
    borderColor: '#E5BF3A',
    flexShrink: 1,
  },
  resumeBadgeText: {
    fontFamily: fonts.bodyBold,
    fontSize: 10,
    letterSpacing: 0.7,
    color: '#6E4600',
    includeFontPadding: false,
  },
  resumeDiscardBtn: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.72)',
    borderWidth: 1,
    borderColor: '#E8D08A',
  },
  resumeDiscardText: {
    fontFamily: fonts.bodyBold,
    fontSize: 11,
    color: '#8C5800',
    includeFontPadding: false,
  },
  resumeTitle: {
    fontFamily: fonts.display,
    fontSize: 18.5,
    lineHeight: 22.5,
    color: '#5A3600',
    zIndex: 2,
  },
  resumeMeta: {
    fontFamily: fonts.bodyBold,
    fontSize: 12.5,
    lineHeight: 17,
    color: colors.inkSoft,
    zIndex: 2,
  },
  resumeCta: {
    marginTop: 4,
    minHeight: 50,
    borderRadius: radii.pill,
    borderWidth: 1.25,
    borderColor: '#FFF0B0',
    backgroundColor: colors.lime,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: 18,
    paddingRight: 10,
    paddingVertical: 8,
    gap: 10,
    overflow: 'hidden',
    position: 'relative',
    zIndex: 2,
  },
  resumeCtaText: {
    flex: 1,
    fontFamily: fonts.display,
    fontSize: 15.5,
    color: colors.ink,
    zIndex: 2,
  },
  pausedSubjectTag: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radii.pill,
    backgroundColor: '#FFF3BF',
    borderWidth: 1,
    borderColor: '#E5BE3A',
  },
  pausedSubjectTagText: {
    fontFamily: fonts.bodyBold,
    color: '#6E4600',
    fontSize: 10,
    includeFontPadding: false,
  },
  sheetTitle: {
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 21,
    textAlign: 'center',
  },
  sheetBody: {
    marginTop: 6,
    fontFamily: fonts.body,
    color: colors.inkSoft,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
  sheetActions: {
    marginTop: 14,
    gap: 9,
  },
  sheetPrimaryBtn: {
    minHeight: 50,
    borderRadius: radii.pill,
    borderWidth: 1.25,
    borderColor: '#FFF0B0',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    overflow: 'hidden',
    position: 'relative',
    zIndex: 1,
  },
  sheetPrimaryText: {
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 15.5,
    textAlign: 'center',
    zIndex: 2,
  },
  sheetDangerBtn: {
    minHeight: 46,
    borderRadius: radii.pill,
    borderWidth: 1.2,
    borderColor: '#F8B9C7',
    backgroundColor: '#FFF1F4',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  sheetDangerText: {
    fontFamily: fonts.bodyBold,
    color: '#A51D36',
    fontSize: 13,
    textAlign: 'center',
  },
  sheetCancelBtn: {
    minHeight: 42,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
  },
  sheetCancelText: {
    fontFamily: fonts.bodyBold,
    color: colors.violetDeep,
    fontSize: 13.5,
  },
  pressed: { opacity: 0.82 },
});
