import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { StackNavigationProp } from '@react-navigation/stack';
import { LinearGradient } from 'expo-linear-gradient';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { InteractionManager, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaFrame, useSafeAreaInsets } from 'react-native-safe-area-context';
import { beginAppTransition } from '../../../shared/context/TransitionMotionContext';
import { useActionToast } from '../../../shared/hooks/useActionToast';
import { useReducedMotion } from '../../../shared/hooks/useReducedMotion';
import { useResponsiveLayout } from '../../../shared/hooks/useResponsiveLayout';
import * as Haptics from '../../../shared/services/haptics';
import { colors, fonts, radii, typography } from '../../../shared/theme';
import type { RootStackParamList } from '../../../shared/types';
import { ActionToast } from '../../../shared/ui/ActionToast';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { CachedInsetRelief, CachedOutsetShadow, CachedSurface, LIQUID_SHADOWS } from '../../../shared/ui/CachedRelief';
import { ComicBackdrop } from '../../../shared/ui/ComicBackdrop';
import { IconButton } from '../../../shared/ui/IconButton';
import { LiquidProgressBar } from '../../../shared/ui/LiquidProgressBar';
import { Mascot } from '../../../shared/ui/Mascot';
import { MiniGlyph } from '../../../shared/ui/MiniGlyph';
import { PressableScale } from '../../../shared/ui/PressableScale';
import { MissionCardBackdrop, ROYAL_HERO_GRADIENT, RoyalHeroCanopyBackdrop, StudioCardBackdrop } from '../../../shared/ui/RoyalHeroCanopyBackdrop';
import { SmoothPresence, SmoothSettle } from '../../../shared/ui/SmoothReveal';
import { SpotlightAura } from '../../../shared/ui/SpotlightAura';
import { StaggerCardSlot } from '../../../shared/ui/StaggerCardSlot';
import { Text } from '../../../shared/ui/Typography';
import { formatRoCount } from '../../../shared/utils/romanianGrammar';
import { getExamGuide } from '../../exams/data/examGuidesCatalog';
import { getExamSimulationById } from '../../exams/data/examSimulationsCatalog';
import { useExamDraft } from '../../exams/services/examDraftStorage';
import { getBestGradeForExam, useExamHistory } from '../../exams/services/examStorage';
import { countDraftAnsweredItems, formatExamCountdown } from '../../exams/utils/examDraft';
import { formatRomanianGrade, getScopeItems, getScopeTitle } from '../../exams/utils/examEngine';
import { usePracticeState } from '../../practice/services/practiceStorage';
import { FormulaCard } from '../components/FormulaCard';
import { StudyTrackSheet } from '../components/StudyTrackSheet';
import { FORMULAS_CATALOG } from '../data/formulasCatalog';
import { setStudyTrack, useStudyProfile } from '../services/studyStorage';
import {
  FORMULA_CATEGORIES,
  getStudyTrackMeta,
  type FormulaCategoryId,
  type FormulaEntry,
  type StudyTrackId,
} from '../types';
import { toggleFormulaFavoriteWithToast } from '../utils/favoriteFormulaFeedback';
import { prewarmStudyMath } from '../utils/prewarmStudyMath';
import { getFormulasForTrack } from '../utils/studyDocumentBuilder';

type Navigation = StackNavigationProp<RootStackParamList>;

type Props = {
  active: boolean;
  bottomClearance: number;
};

/**
 * Tab 2 Study Hub ("Învață"): full-bleed curved Sapphire-Violet academy canopy
 * with cheering Profu mascot, live curriculum progress, pure-white 3D quick
 * quiz quest studio, glossy pastel hub cards, and curated track formulas.
 */
export const StudyHubScreen = memo(function StudyHubScreen({
  active,
  bottomClearance,
}: Props) {
  const navigation = useNavigation<Navigation>();
  const frame = useSafeAreaFrame();
  const { gutter, contentWidth } = useResponsiveLayout(frame);
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const profile = useStudyProfile();
  const practiceState = usePracticeState();
  const examHistory = useExamHistory();
  const examDraft = useExamDraft();
  const wrongCount = practiceState.wrongQuestionIds.length;

  const [trackSheetOpen, setTrackSheetOpen] = useState(false);
  const [trackSheetEverOpened, setTrackSheetEverOpened] = useState(false);
  const [trackMotionGen, setTrackMotionGen] = useState(0);
  const lastTrackSignatureRef = useRef(`${profile.hasChosenTrack}-${profile.track}`);
  const { toast, showToast } = useActionToast();
  const navLockRef = useRef(false);

  useEffect(() => {
    const nextSignature = `${profile.hasChosenTrack}-${profile.track}`;
    if (lastTrackSignatureRef.current === nextSignature) return;
    lastTrackSignatureRef.current = nextSignature;
    setTrackMotionGen((current) => current + 1);
  }, [profile.hasChosenTrack, profile.track]);

  useFocusEffect(useCallback(() => {
    navLockRef.current = false;
  }, []));

  const trackMeta = getStudyTrackMeta(profile.track);
  const examGuide = useMemo(() => getExamGuide(trackMeta.examGuideId), [trackMeta.examGuideId]);
  const draftBanner = useMemo(() => {
    if (!examDraft) return null;
    const draftVariant = getExamSimulationById(examDraft.variantId);
    if (!draftVariant) return null;
    const draftGuide = getExamGuide(examDraft.examId);
    const draftItems = getScopeItems(draftVariant, examDraft.scope);
    return {
      variantId: examDraft.variantId,
      scope: examDraft.scope,
      guideTitle: draftGuide.shortTitle,
      scopeTitle: getScopeTitle(examDraft.scope),
      answered: countDraftAnsweredItems(examDraft, draftItems),
      total: draftItems.length,
      remaining: formatExamCountdown(examDraft.secondsLeft),
    };
  }, [examDraft]);
  const bestExamGrade = useMemo(
    () => (profile.hasChosenTrack ? getBestGradeForExam(examHistory, trackMeta.examGuideId) : null),
    [examHistory, profile.hasChosenTrack, trackMeta.examGuideId],
  );
  const trackFormulas = useMemo(
    () => (profile.hasChosenTrack ? getFormulasForTrack(profile.track) : FORMULAS_CATALOG),
    [profile.hasChosenTrack, profile.track],
  );
  const favoriteSet = useMemo(() => new Set(profile.favoriteFormulaIds), [profile.favoriteFormulaIds]);
  const exploredSet = useMemo(() => new Set(profile.exploredFormulaIds), [profile.exploredFormulaIds]);

  const exploredCount = useMemo(
    () => trackFormulas.filter((item) => exploredSet.has(item.id)).length,
    [exploredSet, trackFormulas],
  );
  const trackFavoritesCount = useMemo(
    () => trackFormulas.filter((item) => favoriteSet.has(item.id)).length,
    [favoriteSet, trackFormulas],
  );
  const exploredRatio = trackFormulas.length > 0 ? exploredCount / trackFormulas.length : 0;

  const trackCategories = useMemo(() => {
    const present = new Set(trackFormulas.map((item) => item.category));
    return FORMULA_CATEGORIES.filter((cat) => present.has(cat.id));
  }, [trackFormulas]);

  const featuredFormulas = useMemo(() => {
    const prioritized = [
      ...trackFormulas.filter((item) => Boolean(item.examTag)),
      ...trackFormulas.filter((item) => !item.examTag),
    ];
    return prioritized.slice(0, 4);
  }, [trackFormulas]);

  const openTrackPicker = useCallback(() => {
    Haptics.selection();
    setTrackSheetEverOpened(true);
    setTrackSheetOpen(true);
  }, []);

  const handleSelectTrack = useCallback((next: StudyTrackId) => {
    setStudyTrack(next);
    const chosenMeta = getStudyTrackMeta(next);
    showToast({
      message: `Nivel activ: ${chosenMeta.label}`,
      tone: 'lime',
    });
  }, [showToast]);

  // Quietly pre-flatten the first visible track cards & featured formula sheets
  // while idle so Formulas and FormulaDetail open in 0ms JS math time.
  useEffect(() => {
    if (!active) return undefined;
    const task = InteractionManager.runAfterInteractions(() => {
      const topTrack = trackFormulas.slice(0, 6);
      prewarmStudyMath({
        displayLatex: topTrack.map((item) => item.formulas?.[0]?.latex ?? item.formulaLatex),
      });
      for (const entry of featuredFormulas) {
        prewarmStudyMath({
          displayLatex: [
            entry.formulaLatex,
            ...(entry.formulas?.map((item) => item.latex) ?? []),
          ],
          inlineTexts: [
            entry.whenToUse,
            entry.pitfall,
            ...(entry.formulas?.map((item) => item.label) ?? []),
          ],
          blocks: entry.example,
        });
      }
    });
    return () => task.cancel();
  }, [active, featuredFormulas, trackFormulas]);

  const openSettings = useCallback(() => {
    if (navLockRef.current) return;
    navLockRef.current = true;
    beginAppTransition();
    navigation.navigate('Settings');
  }, [navigation]);

  const openFormulas = useCallback((category?: FormulaCategoryId) => {
    if (navLockRef.current) return;
    navLockRef.current = true;
    beginAppTransition();
    navigation.navigate('Formulas', category ? { initialCategory: category } : undefined);
  }, [navigation]);

  const openExamsHub = useCallback(() => {
    if (navLockRef.current) return;
    navLockRef.current = true;
    beginAppTransition();
    navigation.navigate('ExamsHub', { examId: trackMeta.examGuideId });
  }, [navigation, trackMeta.examGuideId]);

  const resumeExamDraft = () => {
    if (!draftBanner || navLockRef.current) return;
    navLockRef.current = true;
    beginAppTransition();
    navigation.navigate('ExamSimulation', {
      variantId: draftBanner.variantId,
      scope: draftBanner.scope,
    });
  };

  const openPracticeHub = useCallback(() => {
    if (navLockRef.current) return;
    navLockRef.current = true;
    beginAppTransition();
    navigation.navigate('PracticeHub');
  }, [navigation]);

  const startQuickQuiz = useCallback(() => {
    if (navLockRef.current) return;
    navLockRef.current = true;
    beginAppTransition();
    navigation.navigate('PracticeSession', { mode: 'quick' });
  }, [navigation]);

  const openFormulaDetail = useCallback((formula: FormulaEntry) => {
    if (navLockRef.current) return;
    navLockRef.current = true;
    beginAppTransition();
    navigation.navigate('FormulaDetail', {
      formulaId: formula.id,
      formulaIds: trackFormulas.map((item) => item.id),
    });
  }, [navigation, trackFormulas]);

  const handleToggleFavorite = useCallback((formulaId: string) => {
    toggleFormulaFavoriteWithToast(formulaId, showToast);
  }, [showToast]);

  const motionActive = active && !reducedMotion;

  return (
    <View style={styles.safe}>
      <ComicBackdrop />

      {/* Full-bleed curved Royal-Indigo academy canopy matching Home architectural language */}
      <View style={[styles.canopy, { paddingTop: (insets.top ?? 0) + 4 }]}>
        <LinearGradient
          colors={ROYAL_HERO_GRADIENT}
          start={{ x: 0.08, y: 0 }}
          end={{ x: 0.92, y: 1 }}
          style={styles.fill}
        />
        <RoyalHeroCanopyBackdrop showGradient={false} />

        <View style={[styles.canopyInner, { width: contentWidth }]}>
          <View style={styles.header}>
            <View style={styles.brandRow}>
              <View style={styles.brandBadgeWrap}>
                <CachedOutsetShadow
                  borderRadius={21}
                  shadow={LIQUID_SHADOWS.canopyGlassOutset}
                  padTop={10}
                  padX={14}
                  padBottom={18}
                />
                <View style={styles.brandBadge}>
                  <CachedInsetRelief borderRadius={21} shadow={LIQUID_SHADOWS.cardInsetSoft} zIndex={1} />
                  <View style={styles.frontLayer}>
                    <AppIcon name="class" size={28} />
                  </View>
                </View>
              </View>
              <Text maxFontSizeMultiplier={1.25} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={styles.headerTitle}>
                Învață
              </Text>
            </View>

            <View style={styles.headerActions}>
              <IconButton
                label="Deschide setările"
                onPress={openSettings}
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
                <AppIcon name="settings" size={27} />
              </IconButton>
            </View>
          </View>

          <View style={styles.heroRow}>
            <SmoothSettle
              changeKey={`${profile.hasChosenTrack}-${profile.track}`}
              distance={6}
              style={styles.heroCopy}
            >
              <View style={styles.heroEyebrowRow}>
                <View style={styles.heroEyebrowPill}>
                  <View style={styles.heroEyebrowDot} />
                  <Text maxFontSizeMultiplier={1.1} style={styles.heroEyebrowText}>
                    {profile.hasChosenTrack ? trackMeta.eyebrow : 'EN & BAC · RECAPITULARE V–XII'}
                  </Text>
                </View>
                {profile.hasChosenTrack ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Nivel activ: ${trackMeta.label}. Apasă pentru a schimba`}
                    hitSlop={6}
                    onPress={openTrackPicker}
                    style={({ pressed }) => [styles.heroSwitchPill, pressed && styles.pressed]}
                  >
                    <Text maxFontSizeMultiplier={1.1} style={styles.heroSwitchText}>
                      Schimbă ▾
                    </Text>
                  </Pressable>
                ) : null}
              </View>
              <Text maxFontSizeMultiplier={1.2} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.82} style={styles.heroTitle}>
                {profile.hasChosenTrack ? trackMeta.label : 'Toată programa'}
              </Text>
              <View style={styles.heroProgressWrap}>
                <View style={styles.progressHeader}>
                  <Text maxFontSizeMultiplier={1.15} style={styles.progressLabel}>
                    {profile.hasChosenTrack
                      ? `${exploredCount} / ${trackFormulas.length} fișe`
                      : `${trackFormulas.length} fișe disponibile`}
                  </Text>
                  <Text maxFontSizeMultiplier={1.15} style={styles.progressFavs}>
                    ★ {trackFavoritesCount} favorite
                  </Text>
                </View>
                <LiquidProgressBar
                  progress={Math.max(exploredRatio, exploredCount > 0 ? 0.1 : 0.06)}
                  height={7}
                  tone="dark"
                  shimmer={motionActive}
                  active={motionActive}
                />
              </View>
            </SmoothSettle>

            <View style={styles.heroMascotStage}>
              <SpotlightAura size={84} tone="onViolet" active={motionActive} />
              <Mascot pose="cheer" size={86} active={motionActive} interactive />
            </View>
          </View>
        </View>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: bottomClearance },
        ]}
      >
        <View style={[styles.page, { width: contentWidth }]}>
          <SmoothPresence visible={!profile.hasChosenTrack} distance={10} enterDuration={220} exitDuration={150}>
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel="Alege clasa sau examenul pentru a personaliza formulele, testele și simulările"
              pressedScale={0.975}
              haptic="selection"
              onPress={openTrackPicker}
              backdrop={(
                <CachedOutsetShadow
                  borderRadius={24}
                  shadow={LIQUID_SHADOWS.goldSoftOutset}
                  padTop={12}
                  padX={16}
                  padBottom={22}
                />
              )}
              contentStyle={styles.trackBannerCard}
            >
              <MissionCardBackdrop tone="setup" />
              <CachedInsetRelief borderRadius={23} shadow={LIQUID_SHADOWS.goldSoftInset} zIndex={1} />
              <View style={styles.trackBannerRail} />
              <View style={styles.trackBannerIcon}>
                <CachedSurface
                  borderRadius={16}
                  backgroundColor="#FFFFFF"
                  shadow={LIQUID_SHADOWS.orbGoldSurface}
                  padTop={8}
                  padX={10}
                  padBottom={14}
                />
                <View style={styles.frontLayer}>
                  <AppIcon name="class" size={30} />
                </View>
              </View>
              <View style={styles.trackBannerCopy}>
                <Text maxFontSizeMultiplier={1.1} style={styles.trackBannerKicker}>
                  PERSONALIZEAZĂ NIVELUL
                </Text>
                <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.82} style={styles.trackBannerTitle}>
                  Alege clasa sau examenul
                </Text>
                <Text style={styles.trackBannerNote}>
                  Adaptăm formulele, testele și simulările pentru tine.
                </Text>
              </View>
              <View style={styles.trackBannerArrow}>
                <CachedSurface
                  borderRadius={17}
                  backgroundColor="#FFFFFF"
                  shadow={LIQUID_SHADOWS.orbGoldSurface}
                  padTop={6}
                  padX={8}
                  padBottom={10}
                />
                <View style={styles.frontLayer}>
                  <MiniGlyph name="next" size={16} color={colors.goldDeep} />
                </View>
              </View>
            </PressableScale>
          </SmoothPresence>

          <SmoothPresence visible={Boolean(draftBanner)} distance={10} enterDuration={220} exitDuration={150}>
            {draftBanner ? (
              <PressableScale
                accessibilityRole="button"
                accessibilityLabel={`Continuă simularea în pauză ${draftBanner.guideTitle}, ${draftBanner.answered} din ${draftBanner.total} itemi`}
                pressedScale={0.975}
                haptic="medium"
                onPress={resumeExamDraft}
                backdrop={(
                  <CachedOutsetShadow
                    borderRadius={24}
                    shadow={LIQUID_SHADOWS.mintSoftOutset}
                    padTop={12}
                    padX={16}
                    padBottom={22}
                  />
                )}
                contentStyle={[styles.trackBannerCard, styles.draftBannerCard]}
              >
                <MissionCardBackdrop tone="quiz" />
                <CachedInsetRelief borderRadius={23} shadow={LIQUID_SHADOWS.mintSoftInset} zIndex={1} />
                <View style={[styles.trackBannerRail, { backgroundColor: colors.mint }]} />
                <View style={styles.trackBannerIcon}>
                  <CachedSurface
                    borderRadius={16}
                    backgroundColor="#FFFFFF"
                    shadow={LIQUID_SHADOWS.orbMintSurface}
                    padTop={8}
                    padX={10}
                    padBottom={14}
                  />
                  <View style={styles.frontLayer}>
                    <AppIcon name="trophy" size={30} />
                  </View>
                </View>
                <View style={styles.trackBannerCopy}>
                  <Text maxFontSizeMultiplier={1.1} style={[styles.trackBannerKicker, { color: colors.mintDeep }]}>
                    ⏸ SIMULARE ÎN PAUZĂ · {draftBanner.guideTitle.toUpperCase()}
                  </Text>
                  <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.82} style={[styles.trackBannerTitle, { color: colors.ink }]}>
                    Continuă simularea
                  </Text>
                  <Text style={styles.trackBannerNote}>
                    {draftBanner.answered}/{draftBanner.total} itemi · ⏱ {draftBanner.remaining} rămas
                  </Text>
                </View>
                <View style={styles.trackBannerArrow}>
                  <CachedSurface
                    borderRadius={17}
                    backgroundColor="#FFFFFF"
                    shadow={LIQUID_SHADOWS.orbMintSurface}
                    padTop={6}
                    padX={8}
                    padBottom={10}
                  />
                  <View style={styles.frontLayer}>
                    <MiniGlyph name="next" size={16} color={colors.ink} />
                  </View>
                </View>
              </PressableScale>
            ) : null}
          </SmoothPresence>

          {/* Tier-1 Primary Ceramic-White Quick-Start Quest Card */}
          <StaggerCardSlot
            index={0}
            generation={trackMotionGen}
            direction={0}
            motionActive={active}
            reducedMotion={reducedMotion}
          >
          <View style={styles.questCardShadow}>
            <CachedOutsetShadow
              borderRadius={26}
              shadow={LIQUID_SHADOWS.cardOutset}
              padTop={14}
              padX={18}
              padBottom={24}
            />
            <View style={styles.questCard}>
              <StudioCardBackdrop />
              <CachedInsetRelief borderRadius={25} shadow={LIQUID_SHADOWS.cardInset} zIndex={1} />

              <View style={styles.questTopRow}>
                <View style={styles.questStatusPill}>
                  <Text accessible={false} style={styles.questSpark}>✦</Text>
                  <Text maxFontSizeMultiplier={1.15} style={styles.questStatusLabel}>
                    ANTRENAMENT RAPID
                  </Text>
                </View>
                {wrongCount > 0 ? (
                  <View style={styles.questWrongPill}>
                    <Text maxFontSizeMultiplier={1.1} style={styles.questWrongText}>
                      {wrongCount} de repetat
                    </Text>
                  </View>
                ) : bestExamGrade !== null ? (
                  <View style={styles.questRecordPill}>
                    <Text maxFontSizeMultiplier={1.1} style={styles.questRecordText}>
                      ★ {formatRomanianGrade(bestExamGrade)}
                    </Text>
                  </View>
                ) : null}
              </View>

              <Text style={styles.questDesc}>
                {profile.hasChosenTrack
                  ? trackMeta.description
                  : 'Test rapid de 5 întrebări cu explicații pas cu pas. Alege nivelul tău mai sus pentru programă personalizată.'}
              </Text>

              <PressableScale
                accessibilityRole="button"
                accessibilityLabel={`Începe un test fulger de 5 întrebări pentru ${trackMeta.label}`}
                pressedScale={0.97}
                haptic="medium"
                onPress={startQuickQuiz}
                backdrop={(
                  <CachedOutsetShadow
                    borderRadius={radii.pill}
                    shadow={LIQUID_SHADOWS.goldOutset}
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
                <CachedInsetRelief borderRadius={radii.pill} shadow={LIQUID_SHADOWS.goldInset} zIndex={1} />
                <View style={styles.heroCtaBadge}>
                  <AppIcon name="test" size={24} />
                </View>
                <Text style={styles.heroCtaText}>
                  Test fulger · 5 întrebări
                </Text>
                <View style={styles.heroCtaArrow}>
                  <MiniGlyph name="next" size={16} color={colors.paper} />
                </View>
              </PressableScale>
            </View>
          </View>
          </StaggerCardSlot>

          {/* Tier-2 Clean Architectural AI Practice Row */}
          <StaggerCardSlot
            index={1}
            generation={trackMotionGen}
            direction={0}
            motionActive={active}
            reducedMotion={reducedMotion}
          >
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel="Deschide secțiunea Teste și Practică"
            pressedScale={0.975}
            haptic="light"
            onPress={openPracticeHub}
            backdrop={(
              <CachedOutsetShadow
                borderRadius={22}
                shadow={LIQUID_SHADOWS.cardOutsetSoft}
                padTop={10}
                padX={14}
                padBottom={18}
              />
            )}
            contentStyle={styles.practiceCard}
          >
            <View style={styles.practiceRail} />
            <View style={styles.practiceIcon}>
              <AppIcon name="practice" size={30} />
            </View>
            <View style={styles.practiceCopy}>
              <View style={styles.practiceTitleRow}>
                <Text style={styles.practiceTitle}>Teste & Practică AI</Text>
                {wrongCount > 0 ? (
                  <View style={styles.practiceWrongBadge}>
                    <Text style={styles.practiceWrongText}>{wrongCount} de repetat</Text>
                  </View>
                ) : null}
              </View>
              <Text style={styles.practiceNote}>
                Capitole, grilă + răspuns scurt și exerciții noi cu Profu’ AI
              </Text>
            </View>
            <View style={styles.practiceArrow}>
              <MiniGlyph name="next" size={15} color={colors.violetDeep} />
            </View>
          </PressableScale>
          </StaggerCardSlot>

          {/* Tier-2 Clean 2-Column Hub Cards (pure white surfaces + crisp semantic icon wells) */}
          <StaggerCardSlot
            index={2}
            generation={trackMotionGen}
            direction={0}
            motionActive={active}
            reducedMotion={reducedMotion}
          >
          <View style={styles.cardsGrid}>
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel={`Deschide biblioteca de Formule și Fișe, ${trackFormulas.length} fișe disponibile`}
              pressedScale={0.965}
              haptic="light"
              onPress={() => openFormulas()}
              backdrop={(
                <CachedOutsetShadow
                  borderRadius={22}
                  shadow={LIQUID_SHADOWS.cardOutsetSoft}
                  padTop={10}
                  padX={14}
                  padBottom={18}
                />
              )}
              style={styles.gridTileWrap}
              contentStyle={[styles.gridTile, styles.formulasTile]}
            >
              <View style={[styles.tileIcon, styles.tileIconFormulas]}>
                <AppIcon name="formulas" size={30} />
              </View>
              <Text style={styles.tileTitle}>Formule & Fișe</Text>
              <Text style={styles.tileNote}>
                {trackFormulas.length} fișe offline · exemple & capcane
              </Text>
              <View style={styles.tileFooterPill}>
                <Text style={styles.tileLinkText}>Deschide</Text>
                <MiniGlyph name="next" size={12} color={colors.cyanDeep} />
              </View>
            </PressableScale>

            <PressableScale
              accessibilityRole="button"
              accessibilityLabel={`Deschide simulările și ghidul pentru ${examGuide.title}`}
              pressedScale={0.965}
              haptic="light"
              onPress={openExamsHub}
              backdrop={(
                <CachedOutsetShadow
                  borderRadius={22}
                  shadow={LIQUID_SHADOWS.cardOutsetSoft}
                  padTop={10}
                  padX={14}
                  padBottom={18}
                />
              )}
              style={styles.gridTileWrap}
              contentStyle={[styles.gridTile, styles.examTile]}
            >
              <View style={[styles.tileIcon, styles.tileIconExam]}>
                <AppIcon name="trophy" size={30} />
              </View>
              <Text style={styles.tileTitle}>EN & BAC</Text>
              <Text style={styles.tileNote}>
                {draftBanner
                  ? `⏸ În pauză: ${draftBanner.answered}/${draftBanner.total} itemi · ${draftBanner.remaining}`
                  : bestExamGrade !== null
                    ? `Record ${examGuide.shortTitle}: ${formatRomanianGrade(bestExamGrade)}`
                    : 'Simulări cronometrate, barem & ghid'}
              </Text>
              <View style={styles.tileFooterPillGold}>
                <Text style={styles.tileLinkTextGold}>{draftBanner ? 'Continuă' : 'Simulări'}</Text>
                <MiniGlyph name="next" size={12} color={colors.goldDeep} />
              </View>
            </PressableScale>
          </View>
          </StaggerCardSlot>

          <View style={styles.sectionBlock}>
            <Text style={styles.sectionKicker}>CAPITOLE RAPIDE</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={{ marginHorizontal: -gutter }}
              contentContainerStyle={[styles.categoriesRow, { paddingHorizontal: gutter }]}
            >
              {trackCategories.map((category) => (
                <PressableScale
                  key={category.id}
                  accessibilityRole="button"
                  accessibilityLabel={`Formule pentru ${category.label}`}
                  pressedScale={0.95}
                  haptic="selection"
                  onPress={() => openFormulas(category.id)}
                  contentStyle={styles.categoryPill}
                >
                  <CachedSurface
                    borderRadius={radii.pill}
                    backgroundColor="#FFFFFF"
                    borderWidth={1.15}
                    borderColor="#FFFFFF"
                    shadow={LIQUID_SHADOWS.chipSurface}
                    padTop={5}
                    padX={7}
                    padBottom={9}
                  />
                  <View style={[styles.categoryDot, { backgroundColor: category.accent }]} />
                  <Text style={styles.categoryLabel}>{category.shortLabel}</Text>
                </PressableScale>
              ))}
            </ScrollView>
          </View>

          <View style={styles.sectionBlock}>
            <View style={styles.sectionHeaderRow}>
              <SmoothSettle
                changeKey={`${profile.hasChosenTrack}-${profile.track}`}
                distance={5}
                style={styles.sectionHeaderCopy}
              >
                <Text style={styles.sectionKicker}>ESENȚIALE PENTRU TINE</Text>
                <Text style={styles.sectionTitle}>
                  {profile.hasChosenTrack ? `Formule cheie · ${trackMeta.shortLabel}` : 'Formule cheie · EN, BAC & baze'}
                </Text>
              </SmoothSettle>
              <PressableScale
                accessibilityRole="button"
                accessibilityLabel="Vezi toate formulele"
                pressedScale={0.95}
                haptic="selection"
                onPress={() => openFormulas()}
                contentStyle={styles.seeAllPill}
              >
                <CachedSurface
                  borderRadius={radii.pill}
                  backgroundColor="#FFFFFF"
                  borderWidth={1.15}
                  borderColor="#FFFFFF"
                  shadow={LIQUID_SHADOWS.chipSurface}
                  padTop={5}
                  padX={7}
                  padBottom={9}
                />
                <Text style={styles.seeAllText}>Toate ({trackFormulas.length})</Text>
              </PressableScale>
            </View>

            <View style={styles.featuredStack}>
              {featuredFormulas.map((formula, idx) => (
                <StaggerCardSlot
                  key={formula.id}
                  index={idx}
                  generation={trackMotionGen}
                  direction={0}
                  motionActive={active}
                  reducedMotion={reducedMotion}
                >
                  <FormulaCard
                    formula={formula}
                    compact
                    isFavorite={favoriteSet.has(formula.id)}
                    onOpen={openFormulaDetail}
                    onToggleFavorite={handleToggleFavorite}
                  />
                </StaggerCardSlot>
              ))}
            </View>

            <PressableScale
              accessibilityRole="button"
              accessibilityLabel={`Vezi toate cele ${formatRoCount(trackFormulas.length, 'formulă', 'formule')}${profile.hasChosenTrack ? ` pentru ${trackMeta.label}` : ''}`}
              pressedScale={0.975}
              haptic="selection"
              onPress={() => openFormulas()}
              backdrop={(
                <CachedOutsetShadow
                  borderRadius={radii.pill}
                  shadow={LIQUID_SHADOWS.cardOutsetSoft}
                  padTop={10}
                  padX={14}
                  padBottom={18}
                />
              )}
              contentStyle={styles.allFormulasCta}
            >
              <LinearGradient
                pointerEvents="none"
                colors={['#FFFFFF', '#F6F0FF']}
                start={{ x: 0.5, y: 0 }}
                end={{ x: 0.5, y: 1 }}
                style={styles.fill}
              />
              <CachedInsetRelief borderRadius={radii.pill} shadow={LIQUID_SHADOWS.cardInsetSoft} zIndex={1} />
              <Text style={styles.allFormulasCtaText}>
                Deschide toate cele {formatRoCount(trackFormulas.length, 'fișă', 'fișe')} de formule
              </Text>
              <View style={styles.frontLayer}>
                <MiniGlyph name="next" size={16} color={colors.violetDeep} />
              </View>
            </PressableScale>
          </View>
        </View>
      </ScrollView>

      {trackSheetEverOpened ? (
        <StudyTrackSheet
          visible={trackSheetOpen}
          selectedTrack={profile.hasChosenTrack ? profile.track : null}
          onSelect={handleSelectTrack}
          onClose={() => setTrackSheetOpen(false)}
        />
      ) : null}

      <ActionToast toast={toast} bottomOffset={bottomClearance + 14} />
    </View>
  );
});

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.canvas },
  fill: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },

  // Full-bleed curved Royal-Indigo academy canopy
  canopy: {
    width: '100%',
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
    overflow: 'hidden',
    paddingBottom: 14,
    position: 'relative',
    zIndex: 4,
  },
  canopyInner: {
    maxWidth: 560,
    alignSelf: 'center',
    gap: 8,
  },

  header: {
    height: 54,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    flexShrink: 1,
    minWidth: 0,
  },
  brandBadgeWrap: {
    position: 'relative',
    flexShrink: 0,
  },
  frontLayer: {
    zIndex: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandBadge: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#FFFFFF',
    borderWidth: 2.2,
    borderColor: colors.lime,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    position: 'relative',
    zIndex: 1,
  },
  headerTitle: {
    fontFamily: fonts.display,
    color: colors.paper,
    fontSize: 24,
    lineHeight: 28,
    letterSpacing: -0.35,
    textShadowColor: 'rgba(20, 6, 68, 0.28)',
    textShadowOffset: { width: 0, height: 1.5 },
    textShadowRadius: 3,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 0,
  },

  heroRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  heroCopy: {
    flex: 1,
    minWidth: 0,
    gap: 5,
  },
  heroEyebrowRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 7,
  },
  heroEyebrowPill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5.5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.24)',
  },
  heroSwitchPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.22)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.34)',
  },
  heroSwitchText: {
    fontFamily: fonts.bodyBold,
    color: colors.paper,
    fontSize: 10.5,
    lineHeight: 13,
    includeFontPadding: false,
    zIndex: 2,
  },
  heroEyebrowDot: {
    width: 6.5,
    height: 6.5,
    borderRadius: 3.5,
    backgroundColor: colors.lime,
    zIndex: 2,
  },
  heroEyebrowText: {
    fontFamily: fonts.bodyBold,
    color: colors.paper,
    fontSize: 9.5,
    letterSpacing: 0.9,
    includeFontPadding: false,
    zIndex: 2,
  },
  heroTitle: {
    fontFamily: fonts.display,
    color: colors.paper,
    fontSize: 22,
    lineHeight: 25.5,
    letterSpacing: -0.3,
    textShadowColor: 'rgba(20, 6, 68, 0.24)',
    textShadowOffset: { width: 0, height: 1.5 },
    textShadowRadius: 3,
  },
  heroProgressWrap: {
    marginTop: 2,
    gap: 5,
  },
  progressHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  progressLabel: {
    fontFamily: fonts.bodyBold,
    color: 'rgba(244, 240, 255, 0.92)',
    fontSize: 11,
  },
  progressFavs: {
    fontFamily: fonts.bodyBold,
    color: colors.lime,
    fontSize: 11,
  },
  heroMascotStage: {
    width: 88,
    height: 86,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    flexShrink: 0,
  },

  scrollContent: {
    flexGrow: 1,
    paddingTop: 14,
  },
  page: {
    maxWidth: 560,
    alignSelf: 'center',
    gap: 12,
  },

  // Tier-1 Primary Ceramic-White Quick-Start Quest Card
  questCardShadow: {
    position: 'relative',
  },
  questCard: {
    borderRadius: 26,
    borderWidth: 1,
    borderColor: '#E4DFF2',
    backgroundColor: '#FFFFFF',
    padding: 16,
    paddingBottom: 18,
    gap: 11,
    overflow: 'hidden',
    position: 'relative',
    zIndex: 1,
  },
  questTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    zIndex: 2,
  },
  questStatusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4.5,
    borderRadius: radii.pill,
    backgroundColor: '#F3EEFF',
    borderWidth: 1,
    borderColor: '#E4D9FA',
  },
  questSpark: {
    fontFamily: fonts.display,
    fontSize: 11,
    lineHeight: 13,
    color: colors.violet,
    zIndex: 2,
  },
  questStatusLabel: {
    fontFamily: fonts.bodyBold,
    fontSize: 9.5,
    letterSpacing: 0.85,
    color: colors.violetDeep,
    includeFontPadding: false,
    zIndex: 2,
  },
  questWrongPill: {
    paddingHorizontal: 9,
    paddingVertical: 3.5,
    borderRadius: radii.pill,
    backgroundColor: colors.roseSoft,
    borderWidth: 1,
    borderColor: '#F6CAD6',
  },
  questWrongText: {
    fontFamily: fonts.bodyBold,
    color: colors.berryDeep,
    fontSize: 10,
    includeFontPadding: false,
  },
  questRecordPill: {
    paddingHorizontal: 9,
    paddingVertical: 3.5,
    borderRadius: radii.pill,
    backgroundColor: colors.goldSoft,
    borderWidth: 1,
    borderColor: '#F4DFA0',
  },
  questRecordText: {
    fontFamily: fonts.bodyBold,
    color: colors.ink,
    fontSize: 10.5,
    includeFontPadding: false,
  },
  questDesc: {
    fontFamily: fonts.bodyMedium,
    color: colors.inkSoft,
    fontSize: 13,
    lineHeight: 18,
    zIndex: 2,
  },
  heroCta: {
    minHeight: 54,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: '#FFF0B0',
    backgroundColor: colors.lime,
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
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    position: 'relative',
    zIndex: 2,
  },
  heroCtaText: {
    flex: 1,
    flexShrink: 1,
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 17.5,
    lineHeight: 21,
    letterSpacing: -0.25,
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

  // Tier-2 Clean White AI Practice Row
  practiceCard: {
    borderRadius: 22,
    borderWidth: 1,
    borderColor: '#E4DFF2',
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingLeft: 14,
    paddingRight: 12,
    gap: 11,
    overflow: 'hidden',
    position: 'relative',
    zIndex: 1,
  },
  practiceRail: {
    position: 'absolute',
    left: 0,
    top: 12,
    bottom: 12,
    width: 4,
    borderTopRightRadius: 4,
    borderBottomRightRadius: 4,
    backgroundColor: colors.violet,
    zIndex: 2,
  },
  practiceIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: '#F3EEFF',
    borderWidth: 1,
    borderColor: '#E3D9FA',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    zIndex: 2,
  },
  practiceCopy: {
    flex: 1,
    minWidth: 0,
    zIndex: 2,
  },
  practiceTitleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 7,
  },
  practiceTitle: {
    fontFamily: fonts.displaySemi,
    color: colors.ink,
    fontSize: 17,
    lineHeight: 20.5,
    letterSpacing: -0.2,
  },
  practiceWrongBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radii.pill,
    backgroundColor: colors.rose,
  },
  practiceWrongText: {
    fontFamily: fonts.bodyBold,
    color: colors.paper,
    fontSize: 10,
    includeFontPadding: false,
  },
  practiceNote: {
    marginTop: 2,
    fontFamily: fonts.bodyMedium,
    color: colors.inkSoft,
    fontSize: 12,
    lineHeight: 16,
  },
  practiceArrow: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#F4F1FA',
    borderWidth: 1,
    borderColor: '#E5E0F3',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },

  // Tier-2 Clean 2-Column Hub Cards
  cardsGrid: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 10,
  },
  gridTileWrap: {
    flex: 1,
    minWidth: 0,
  },
  gridTile: {
    flex: 1,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: '#E4DFF2',
    backgroundColor: '#FFFFFF',
    padding: 14,
    gap: 6,
    overflow: 'hidden',
    position: 'relative',
    zIndex: 1,
  },
  formulasTile: {
    backgroundColor: '#FFFFFF',
  },
  examTile: {
    backgroundColor: '#FFFFFF',
  },
  tileIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
    zIndex: 2,
  },
  tileIconFormulas: {
    backgroundColor: '#E9F7FA',
    borderWidth: 1,
    borderColor: '#CBEBF2',
  },
  tileIconExam: {
    backgroundColor: '#FFF6D8',
    borderWidth: 1,
    borderColor: '#F5E1A6',
  },
  tileTitle: {
    fontFamily: fonts.displaySemi,
    color: colors.ink,
    fontSize: 17,
    lineHeight: 20.5,
    letterSpacing: -0.2,
    zIndex: 2,
  },
  tileNote: {
    fontFamily: fonts.bodyMedium,
    color: colors.inkSoft,
    fontSize: 12,
    lineHeight: 16,
    zIndex: 2,
  },
  tileFooterPill: {
    marginTop: 'auto',
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radii.pill,
    backgroundColor: '#EDF9FC',
    borderWidth: 1,
    borderColor: '#CDECF2',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    zIndex: 2,
  },
  tileFooterPillGold: {
    marginTop: 'auto',
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radii.pill,
    backgroundColor: '#FFF6D8',
    borderWidth: 1,
    borderColor: '#F4DFA0',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    zIndex: 2,
  },
  tileLinkText: {
    fontFamily: fonts.bodyBold,
    color: colors.cyanDeep,
    fontSize: 11.5,
    includeFontPadding: false,
    zIndex: 2,
  },
  tileLinkTextGold: {
    fontFamily: fonts.bodyBold,
    color: colors.goldDeep,
    fontSize: 11.5,
    includeFontPadding: false,
    zIndex: 2,
  },

  sectionBlock: {
    gap: 9,
  },
  sectionKicker: {
    ...typography.kicker,
    fontSize: 10.5,
    color: colors.violetDeep,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 8,
  },
  sectionHeaderCopy: {
    flex: 1,
    minWidth: 0,
  },
  sectionTitle: {
    marginTop: 1,
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 19.5,
    lineHeight: 23.5,
  },
  seeAllPill: {
    minHeight: 30,
    paddingHorizontal: 12,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  seeAllText: {
    fontFamily: fonts.bodyBold,
    color: colors.violetDeep,
    fontSize: 11.5,
    includeFontPadding: false,
    zIndex: 2,
  },
  categoriesRow: {
    gap: 8,
    paddingTop: 8,
    paddingBottom: 14,
  },
  categoryPill: {
    minHeight: 38,
    borderRadius: radii.pill,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 13,
    position: 'relative',
  },
  categoryDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    zIndex: 2,
  },
  categoryLabel: {
    fontFamily: fonts.bodyBold,
    color: colors.ink,
    fontSize: 12.5,
    includeFontPadding: false,
    zIndex: 2,
  },

  featuredStack: {
    gap: 10,
  },
  allFormulasCta: {
    minHeight: 50,
    borderRadius: radii.pill,
    borderWidth: 1.3,
    borderColor: '#FFFFFF',
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
    overflow: 'hidden',
    position: 'relative',
    zIndex: 1,
  },
  allFormulasCtaText: {
    flexShrink: 1,
    fontFamily: fonts.bodyBold,
    color: colors.violetDeep,
    fontSize: 13.5,
    textAlign: 'center',
    zIndex: 2,
  },

  trackBannerCard: {
    borderRadius: 24,
    borderWidth: 1.3,
    borderColor: '#FFFFFF',
    backgroundColor: '#FFF9DC',
    paddingVertical: 13,
    paddingLeft: 15,
    paddingRight: 13,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    overflow: 'hidden',
    position: 'relative',
    zIndex: 1,
  },
  draftBannerCard: {
    borderColor: '#FFFFFF',
    backgroundColor: '#F3FFD1',
  },
  trackBannerRail: {
    position: 'absolute',
    left: 0,
    top: 14,
    bottom: 14,
    width: 4.5,
    borderTopRightRadius: 4,
    borderBottomRightRadius: 4,
    backgroundColor: '#D49600',
    zIndex: 2,
  },
  trackBannerIcon: {
    width: 48,
    height: 48,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    position: 'relative',
    zIndex: 2,
  },
  trackBannerCopy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
    zIndex: 2,
  },
  trackBannerKicker: {
    fontFamily: fonts.bodyBold,
    fontSize: 9.5,
    letterSpacing: 0.85,
    color: colors.goldDeep,
    includeFontPadding: false,
  },
  trackBannerTitle: {
    fontFamily: fonts.display,
    fontSize: 17.5,
    lineHeight: 21,
    color: '#5F3B00',
  },
  trackBannerNote: {
    fontFamily: fonts.bodyMedium,
    fontSize: 12,
    lineHeight: 16.5,
    color: colors.inkSoft,
  },
  trackBannerArrow: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    position: 'relative',
    zIndex: 2,
  },
  pressed: { opacity: 0.78 },
});
