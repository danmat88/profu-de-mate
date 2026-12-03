import { useFocusEffect } from '@react-navigation/native';
import type { StackScreenProps } from '@react-navigation/stack';
import { LinearGradient } from 'expo-linear-gradient';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaFrame, useSafeAreaInsets } from 'react-native-safe-area-context';
import { beginAppTransition } from '../../../shared/context/TransitionMotionContext';
import { useReducedMotion } from '../../../shared/hooks/useReducedMotion';
import { useResponsiveLayout } from '../../../shared/hooks/useResponsiveLayout';
import { useTodayDateKey } from '../../../shared/hooks/useTodayDateKey';
import { useScreenMotionActive } from '../../../shared/hooks/useTransitionSettled';
import * as Haptics from '../../../shared/services/haptics';
import { colors, fonts, radii, typography } from '../../../shared/theme';
import type { RootStackParamList } from '../../../shared/types';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { CachedInsetRelief, CachedOutsetShadow, CachedSurface, LIQUID_SHADOWS } from '../../../shared/ui/CachedRelief';
import { ComicBackdrop } from '../../../shared/ui/ComicBackdrop';
import { ComicBottomSheet } from '../../../shared/ui/ComicBottomSheet';
import { ConfettiBurst } from '../../../shared/ui/ConfettiBurst';
import { IconButton } from '../../../shared/ui/IconButton';
import { Mascot } from '../../../shared/ui/Mascot';
import { MiniGlyph } from '../../../shared/ui/MiniGlyph';
import { PressableScale } from '../../../shared/ui/PressableScale';
import { RoyalHeroCanopyBackdrop } from '../../../shared/ui/RoyalHeroCanopyBackdrop';
import { SpotlightAura } from '../../../shared/ui/SpotlightAura';
import { Text } from '../../../shared/ui/Typography';
import { StudyInlineText } from '../../study/components/StudyInlineText';
import { StudyBlocksView } from '../../study/components/StudyRichContent';
import { getFormulaCategoryMeta } from '../../study/types';
import {
  getActiveStreakDays,
  getDailyXp,
  isStreakCompletedToday,
  usePracticeState,
} from '../services/practiceStorage';
import type { PracticeQuestion } from '../types';
import { DAILY_STREAK_IGNITION_XP, DAILY_XP_GOAL, getPracticeQuestionById } from '../utils/practiceEngine';

type Props = StackScreenProps<RootStackParamList, 'PracticeSummary'>;

function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  if (mins === 0) return `${secs}s`;
  return `${mins}m ${secs}s`;
}

export function PracticeSummaryScreen({ navigation, route }: Props) {
  const frame = useSafeAreaFrame();
  const { gutter, contentWidth } = useResponsiveLayout(frame);
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const motionActive = useScreenMotionActive(navigation, reducedMotion);
  const [confettiReady, setConfettiReady] = useState(reducedMotion);
  useEffect(() => {
    if (motionActive && !confettiReady) setConfettiReady(true);
  }, [confettiReady, motionActive]);
  const pendingSheetActionRef = useRef<(() => void) | null>(null);
  const practiceState = usePracticeState();
  const { mode, category, formulaId, correctCount, totalCount, elapsedSeconds, answers } = route.params;

  const [inspectQuestion, setInspectQuestion] = useState<PracticeQuestion | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);

  const percent = totalCount > 0 ? Math.round((correctCount / totalCount) * 100) : 0;
  const celebrate = percent >= 60;
  const savedMissedCount = answers.filter(
    (item) => !item.correct && Boolean(getPracticeQuestionById(item.questionId)),
  ).length;
  const { todayKey } = useTodayDateKey();
  const streakDays = getActiveStreakDays(practiceState, todayKey);
  const streakDoneToday = isStreakCompletedToday(practiceState, todayKey);
  const dailyXp = getDailyXp(practiceState, todayKey);
  const repeatSessionLabel = mode === 'category'
    ? 'Încă un test pe capitol'
    : mode === 'formula'
      ? 'Exersează din nou formula'
      : 'Încă un test fulger';

  const headline = percent === 100
    ? 'Scor perfect!'
    : percent >= 80
      ? 'Super treabă!'
      : percent >= 60
        ? 'Ești pe drumul cel bun!'
        : 'Bun antrenament — continuă!';

  const navLockRef = useRef(false);
  useFocusEffect(useCallback(() => {
    navLockRef.current = false;
  }, []));

  const startAnotherSession = () => {
    if (navLockRef.current) return;
    navLockRef.current = true;
    Haptics.impact(Haptics.ImpactFeedbackStyle.Light);
    beginAppTransition();
    navigation.replace('PracticeSession', {
      mode: mode === 'ai' || mode === 'mistakes' ? 'quick' : mode,
      category: mode === 'mistakes' ? undefined : category,
      formulaId: mode === 'mistakes' ? undefined : formulaId,
    });
  };

  const startMistakesNow = () => {
    if (navLockRef.current) return;
    navLockRef.current = true;
    Haptics.impact(Haptics.ImpactFeedbackStyle.Light);
    beginAppTransition();
    navigation.replace('PracticeSession', { mode: 'mistakes' });
  };

  return (
    <View style={styles.safe}>
      <ComicBackdrop />

      {/* Full-bleed curved Celebration Canopy */}
      <View style={[styles.canopy, { paddingTop: insets.top ?? 0 }]}>
        <LinearGradient
          colors={celebrate
            ? ['#823EFF', '#5A1EE0', '#380E9F']
            : ['#5B37E8', '#411EC2', '#2A1084']}
          start={{ x: 0.06, y: 0 }}
          end={{ x: 0.94, y: 1 }}
          style={styles.fill}
        />
        <RoyalHeroCanopyBackdrop rimRadius={30} showGradient={false} />

        <View style={[styles.canopyInner, { width: contentWidth }]}>
          <View style={styles.canopyRow}>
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

            <View style={styles.canopyCopy}>
              <Text maxFontSizeMultiplier={1.25} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78} style={styles.canopyTitle}>
                Rezultatul <Text style={styles.canopyTitleAccent}>testului</Text>
              </Text>
              <View style={styles.canopyEyebrowRow}>
                <View style={styles.canopyEyebrowDot} />
                <Text maxFontSizeMultiplier={1.15} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.76} style={styles.canopyEyebrow}>
                  {correctCount} DIN {totalCount} CORECTE · {formatDuration(elapsedSeconds)}
                </Text>
              </View>
            </View>

            <View accessible={false} style={styles.canopyTrophyBadge}>
              <CachedSurface
                borderRadius={21}
                backgroundColor="#FFFFFF"
                borderWidth={1.8}
                borderColor={colors.lime}
                shadow={LIQUID_SHADOWS.canopyGlassOutset}
                padTop={6}
                padX={8}
                padBottom={10}
              />
              <View style={styles.frontLayer}>
                <AppIcon name="trophy" size={24} />
              </View>
            </View>
          </View>

          <View style={styles.canopyHeroRow}>
            <View style={styles.canopyHeroCopy}>
              <View style={styles.scorePercentPill}>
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
                <Text maxFontSizeMultiplier={1.15} style={styles.scorePercentText}>
                  {celebrate ? '★' : '✦'} {percent}% acuratețe
                </Text>
              </View>
              <Text maxFontSizeMultiplier={1.2} style={styles.headline}>
                {headline}
              </Text>
            </View>

            <View style={styles.mascotStage}>
              <SpotlightAura size={92} tone="onViolet" active={motionActive} />
              <View pointerEvents="none" style={styles.mascotGlassDisc}>
                <CachedSurface
                  borderRadius={38}
                  backgroundColor="rgba(255, 255, 255, 0.14)"
                  borderWidth={1.15}
                  borderColor="rgba(255, 255, 255, 0.30)"
                  shadow={LIQUID_SHADOWS.mascotStageSurface}
                  padTop={10}
                  padX={12}
                  padBottom={16}
                />
              </View>
              {celebrate && confettiReady ? <ConfettiBurst /> : null}
              <Mascot pose={celebrate ? 'cheer' : 'wave'} size={86} active={motionActive} interactive />
            </View>
          </View>
        </View>
      </View>

      {/* Straddling 3D Liquid-Glass porcelain stats strip */}
      <View style={[styles.statsWrap, { paddingHorizontal: gutter }]}>
        <View style={[styles.statsRow, { maxWidth: contentWidth }]}>
          <View style={styles.statChipWrap}>
            <CachedOutsetShadow borderRadius={20} shadow={LIQUID_SHADOWS.cardOutsetSoft} padTop={8} padX={12} padBottom={16} />
            <View style={styles.statChip}>
              <LinearGradient pointerEvents="none" colors={['#FFFFFF', '#FBF8FF']} start={{ x: 0.5, y: 0 }} end={{ x: 0.5, y: 1 }} style={styles.fill} />
              <CachedInsetRelief borderRadius={19} shadow={LIQUID_SHADOWS.cardInsetSoft} zIndex={1} />
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={styles.statValue}>
                {correctCount}/{totalCount}
              </Text>
              <Text style={styles.statLabel}>Corecte ({percent}%)</Text>
            </View>
          </View>
          <View style={styles.statChipWrap}>
            <CachedOutsetShadow borderRadius={20} shadow={LIQUID_SHADOWS.cardOutsetSoft} padTop={8} padX={12} padBottom={16} />
            <View style={styles.statChip}>
              <LinearGradient pointerEvents="none" colors={['#FFFFFF', '#FBF8FF']} start={{ x: 0.5, y: 0 }} end={{ x: 0.5, y: 1 }} style={styles.fill} />
              <CachedInsetRelief borderRadius={19} shadow={LIQUID_SHADOWS.cardInsetSoft} zIndex={1} />
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={styles.statValue}>
                {formatDuration(elapsedSeconds)}
              </Text>
              <Text style={styles.statLabel}>Timp</Text>
            </View>
          </View>
          <View style={styles.statChipWrap}>
            <CachedOutsetShadow borderRadius={20} shadow={LIQUID_SHADOWS.mintSoftOutset} padTop={8} padX={12} padBottom={16} />
            <View style={[styles.statChip, styles.statChipLime]}>
              <LinearGradient pointerEvents="none" colors={['#FAFFE6', '#ECFFB9']} start={{ x: 0.5, y: 0 }} end={{ x: 0.5, y: 1 }} style={styles.fill} />
              <CachedInsetRelief borderRadius={19} shadow={LIQUID_SHADOWS.mintSoftInset} zIndex={1} />
              <View style={styles.statStreakRow}>
                <AppIcon name="streak" size={18} />
                <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={styles.statValue}>
                  {streakDays > 0 ? streakDays : `${dailyXp}/${DAILY_STREAK_IGNITION_XP}`}
                </Text>
              </View>
              <Text style={styles.statLabel}>
                {streakDoneToday
                  ? `${streakDays === 1 ? 'Zi' : 'Zile'} · ${Math.min(dailyXp, DAILY_XP_GOAL)}/${DAILY_XP_GOAL} XP`
                  : `${dailyXp}/${DAILY_STREAK_IGNITION_XP} XP azi`}
              </Text>
            </View>
          </View>
        </View>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingHorizontal: gutter, paddingBottom: Math.max(insets.bottom, 18) + 22 },
        ]}
      >
        <View style={[styles.page, { maxWidth: contentWidth }]}>
          {savedMissedCount > 0 ? (
            <View style={styles.mistakesNotePill}>
              <CachedSurface
                borderRadius={18}
                backgroundColor="#FFF2F5"
                borderWidth={1.1}
                borderColor="#FFFFFF"
                shadow={LIQUID_SHADOWS.roseSoftOutset}
                padTop={6}
                padX={10}
                padBottom={12}
              />
              <Text style={styles.mistakesNoteText}>
                {savedMissedCount} {savedMissedCount === 1 ? 'întrebare a intrat' : 'întrebări au intrat'} în Caiet → De repetat
              </Text>
            </View>
          ) : null}

          <View style={styles.reviewSection}>
            <Text style={styles.sectionKicker}>SUMARUL ÎNTREBĂRILOR</Text>
            <View style={styles.reviewList}>
              {answers.map((item, idx) => {
                const cat = getFormulaCategoryMeta(item.category);
                const curated = getPracticeQuestionById(item.questionId);
                const canOpenFormula = !curated && Boolean(item.formulaId);
                const tappable = Boolean(curated || canOpenFormula);
                return (
                  <View key={`${item.questionId}-${idx}`} style={styles.reviewCardWrap}>
                    <CachedOutsetShadow borderRadius={22} shadow={LIQUID_SHADOWS.cardOutsetSoft} padTop={8} padX={12} padBottom={16} />
                    <Pressable
                      accessibilityRole="button"
                      disabled={!tappable}
                      onPress={() => {
                        if (curated) {
                          Haptics.selection();
                          setInspectQuestion(curated);
                          setSheetOpen(true);
                          return;
                        }
                        if (item.formulaId) {
                          if (navLockRef.current) return;
                          navLockRef.current = true;
                          Haptics.selection();
                          beginAppTransition();
                          navigation.navigate('FormulaDetail', { formulaId: item.formulaId });
                        }
                      }}
                      style={({ pressed }) => [styles.reviewCard, pressed && tappable && styles.pressed]}
                    >
                      <LinearGradient pointerEvents="none" colors={['#FFFFFF', '#FBF8FF']} start={{ x: 0.5, y: 0 }} end={{ x: 0.5, y: 1 }} style={styles.fill} />
                      <CachedInsetRelief borderRadius={21} shadow={LIQUID_SHADOWS.cardInsetSoft} zIndex={1} />
                      <View style={[styles.reviewMark, item.correct ? styles.reviewMarkOk : styles.reviewMarkBad]}>
                        <MiniGlyph
                          name={item.correct ? 'check' : 'wrong'}
                          size={13}
                          color={item.correct ? colors.ink : colors.paper}
                        />
                      </View>
                      <View style={styles.reviewCopy}>
                        <Text style={styles.reviewTitle}>
                          {idx + 1}. {item.title}
                        </Text>
                        <StudyInlineText
                          text={item.correct
                            ? `${!curated ? '✦ AI · ' : ''}${cat.shortLabel} · Răspuns: ${item.correctAnswerLabel}`
                            : `${!curated ? '✦ AI · ' : ''}${cat.shortLabel} · Ai ales ${item.userAnswerLabel} · Corect: ${item.correctAnswerLabel}`}
                          scale={0.86}
                          color={colors.inkSoft}
                          textStyle={styles.reviewMeta}
                          maxMathWidth={180}
                        />
                      </View>
                      {tappable ? (
                        <View style={styles.reviewOpenBtn}>
                          <CachedSurface borderRadius={15} backgroundColor={colors.violetSoft} shadow={LIQUID_SHADOWS.orbSurface} padTop={4} padX={6} padBottom={8} />
                          <View style={styles.frontLayer}>
                            <MiniGlyph name="next" size={14} color={colors.violetDeep} />
                          </View>
                        </View>
                      ) : null}
                    </Pressable>
                  </View>
                );
              })}
            </View>
          </View>

          <View style={styles.actionsStack}>
            {savedMissedCount > 0 && practiceState.wrongQuestionIds.length > 0 ? (
              <PressableScale
                accessibilityRole="button"
                accessibilityLabel="Repetă acum întrebările greșite"
                pressedScale={0.97}
                haptic="medium"
                onPress={startMistakesNow}
                backdrop={(
                  <CachedOutsetShadow
                    borderRadius={radii.pill}
                    shadow={LIQUID_SHADOWS.roseSoftOutset}
                    padTop={8}
                    padX={14}
                    padBottom={16}
                  />
                )}
                contentStyle={styles.repeatMistakesBtn}
              >
                <LinearGradient pointerEvents="none" colors={['#FFF7F9', '#FFE3EA']} start={{ x: 0.5, y: 0 }} end={{ x: 0.5, y: 1 }} style={styles.fill} />
                <CachedInsetRelief borderRadius={radii.pill} shadow={LIQUID_SHADOWS.roseSoftInset} zIndex={1} />
                <View style={styles.frontLayer}>
                  <AppIcon name="retake" size={22} />
                </View>
                <Text style={styles.repeatMistakesText}>Repetă greșelile acum</Text>
              </PressableScale>
            ) : null}

            <PressableScale
              accessibilityRole="button"
              accessibilityLabel={repeatSessionLabel}
              pressedScale={0.97}
              haptic="medium"
              onPress={startAnotherSession}
              backdrop={(
                <CachedOutsetShadow
                  borderRadius={radii.pill}
                  shadow={LIQUID_SHADOWS.limeOutset}
                  padTop={10}
                  padX={16}
                  padBottom={20}
                />
              )}
              contentStyle={styles.primaryBtn}
            >
              <LinearGradient
                pointerEvents="none"
                colors={['#F2FF82', '#D8FF3E', '#B4EC0C']}
                start={{ x: 0.08, y: 0 }}
                end={{ x: 0.92, y: 1 }}
                style={styles.fill}
              />
              <CachedInsetRelief borderRadius={radii.pill} shadow={LIQUID_SHADOWS.limeInset} zIndex={1} />
              <View style={styles.primaryCtaBadge}>
                <AppIcon name="practice" size={22} />
              </View>
              <Text style={styles.primaryBtnText}>{repeatSessionLabel}</Text>
              <View style={styles.primaryArrow}>
                <MiniGlyph name="next" size={16} color={colors.paper} />
              </View>
            </PressableScale>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Înapoi"
              onPress={() => {
                Haptics.selection();
                beginAppTransition();
                navigation.goBack();
              }}
              style={({ pressed }) => [styles.backLink, pressed && styles.pressed]}
            >
              <Text style={styles.backLinkText}>
                {mode === 'mistakes' ? 'Înapoi la Caiet' : mode === 'formula' ? 'Înapoi la formulă' : 'Înapoi'}
              </Text>
            </Pressable>
          </View>
        </View>
      </ScrollView>

      {inspectQuestion ? (
        <ComicBottomSheet
          visible={sheetOpen}
          onClose={() => setSheetOpen(false)}
          onAfterClose={() => {
            setInspectQuestion(null);
            const action = pendingSheetActionRef.current;
            pendingSheetActionRef.current = null;
            action?.();
          }}
          maxHeight="86%"
          sheetStyle={styles.sheetContainer}
        >
          <View style={styles.sheetHeader}>
            <View style={styles.sheetHeaderCopy}>
              <Text style={styles.sectionKicker}>EXPLICAȚIE PAS CU PAS</Text>
              <Text style={styles.sheetTitle}>{inspectQuestion.title}</Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Închide explicația"
              hitSlop={8}
              onPress={() => {
                Haptics.selection();
                setSheetOpen(false);
              }}
              style={({ pressed }) => [styles.sheetCloseBtn, pressed && styles.pressed]}
            >
              <MiniGlyph name="close" size={16} color={colors.ink} />
            </Pressable>
          </View>
          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.sheetScrollBody}
          >
            <View style={styles.sheetAnswerCard}>
              <Text style={styles.sheetAnswerEyebrow}>RĂSPUNS CORECT</Text>
              <StudyInlineText
                text={inspectQuestion.answerDisplay}
                scale={1.08}
                textStyle={styles.sheetAnswerText}
                maxMathWidth={Math.max(220, contentWidth - 68)}
              />
            </View>

            <Text style={styles.sectionKicker}>ENUNȚ</Text>
            <StudyBlocksView
              blocks={inspectQuestion.prompt}
              maxWidth={Math.max(230, contentWidth - 52)}
            />

            <Text style={styles.sectionKicker}>REZOLVARE</Text>
            <StudyBlocksView
              blocks={inspectQuestion.explanation}
              maxWidth={Math.max(230, contentWidth - 52)}
            />
          </ScrollView>
          {practiceState.wrongQuestionIds.includes(inspectQuestion.id) ? (
            <View style={styles.sheetFooter}>
              <PressableScale
                accessibilityRole="button"
                accessibilityLabel={`Reia exercițiul ${inspectQuestion.title}`}
                pressedScale={0.97}
                haptic="medium"
                onPress={() => {
                  const targetId = inspectQuestion.id;
                  pendingSheetActionRef.current = () => {
                    beginAppTransition();
                    navigation.replace('PracticeSession', { mode: 'mistakes', questionId: targetId });
                  };
                  setSheetOpen(false);
                }}
                backdrop={<CachedOutsetShadow borderRadius={radii.pill} shadow={LIQUID_SHADOWS.limeOutset} />}
                contentStyle={styles.sheetRetryBtn}
              >
                <LinearGradient
                  colors={['#EDFF7A', '#D8FF3E', '#BCEF12']}
                  start={{ x: 0.08, y: 0 }}
                  end={{ x: 0.92, y: 1 }}
                  style={styles.fill}
                />
                <CachedInsetRelief borderRadius={radii.pill} shadow={LIQUID_SHADOWS.limeInset} zIndex={0} />
                <AppIcon name="retake" size={20} />
                <Text style={styles.sheetRetryText}>Reia acest exercițiu acum</Text>
              </PressableScale>
            </View>
          ) : null}
        </ComicBottomSheet>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.canvas },
  fill: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },

  canopy: {
    width: '100%',
    borderBottomLeftRadius: 30,
    borderBottomRightRadius: 30,
    overflow: 'hidden',
    paddingBottom: 38,
    position: 'relative',
    zIndex: 4,
  },
  canopyGlowTop: {
    position: 'absolute',
    width: 220,
    height: 220,
    borderRadius: 110,
    top: -80,
    right: -45,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
  },
  canopyGlowLime: {
    position: 'absolute',
    width: 190,
    height: 190,
    borderRadius: 95,
    bottom: -70,
    left: -35,
    backgroundColor: 'rgba(216, 255, 62, 0.16)',
  },
  canopyOrbitArc: {
    position: 'absolute',
    width: 270,
    height: 270,
    borderRadius: 135,
    borderWidth: 1.2,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    top: -120,
    right: -85,
  },
  canopyGlyphStar: {
    position: 'absolute',
    left: 24,
    bottom: 16,
    fontFamily: fonts.display,
    fontSize: 18,
    color: 'rgba(216, 255, 62, 0.28)',
  },
  canopyGlyphPi: {
    position: 'absolute',
    right: 112,
    bottom: 18,
    fontFamily: fonts.display,
    fontSize: 28,
    color: 'rgba(255, 255, 255, 0.12)',
    transform: [{ rotate: '-10deg' }],
  },
  canopyInner: {
    maxWidth: 560,
    alignSelf: 'center',
    paddingTop: 6,
    gap: 8,
  },
  canopyRow: {
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  canopyCopy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  canopyTitle: {
    fontFamily: fonts.display,
    color: colors.paper,
    fontSize: 22,
    lineHeight: 26,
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
  frontLayer: {
    zIndex: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  canopyTrophyBadge: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    flexShrink: 0,
  },
  canopyHeroRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  canopyHeroCopy: {
    flex: 1,
    minWidth: 0,
    alignItems: 'flex-start',
    gap: 7,
  },
  scorePercentPill: {
    paddingHorizontal: 11,
    paddingVertical: 4.5,
    borderRadius: radii.pill,
    position: 'relative',
  },
  scorePercentText: {
    fontFamily: fonts.bodyBold,
    color: colors.ink,
    fontSize: 11.5,
    includeFontPadding: false,
    zIndex: 2,
  },
  mascotStage: {
    width: 96,
    height: 92,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    flexShrink: 0,
  },
  mascotGlassDisc: {
    position: 'absolute',
    width: 76,
    height: 76,
    borderRadius: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headline: {
    fontFamily: fonts.display,
    color: colors.paper,
    fontSize: 22,
    lineHeight: 26,
    textShadowColor: 'rgba(18, 6, 62, 0.28)',
    textShadowOffset: { width: 0, height: 1.5 },
    textShadowRadius: 3,
  },

  statsWrap: {
    marginTop: -24,
    paddingBottom: 8,
    zIndex: 8,
    alignItems: 'center',
  },
  statsRow: {
    width: '100%',
    flexDirection: 'row',
    gap: 8,
  },
  statChipWrap: {
    flex: 1,
    minWidth: 0,
    position: 'relative',
  },
  statChip: {
    flexGrow: 1,
    borderRadius: 20,
    borderWidth: 1.25,
    borderColor: '#FFFFFF',
    backgroundColor: '#FFFFFF',
    paddingVertical: 10,
    paddingHorizontal: 8,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    overflow: 'hidden',
    position: 'relative',
    zIndex: 1,
  },
  statChipLime: {
    backgroundColor: '#F6FFD4',
    borderColor: '#E5FA9E',
  },
  statStreakRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    zIndex: 2,
  },
  statValue: {
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 18,
    lineHeight: 22,
    zIndex: 2,
  },
  statLabel: {
    fontFamily: fonts.bodyBold,
    color: colors.inkSoft,
    fontSize: 10.5,
    textAlign: 'center',
    zIndex: 2,
  },

  scrollContent: { flexGrow: 1, paddingTop: 4 },
  page: { width: '100%', alignSelf: 'center', gap: 15 },

  mistakesNotePill: {
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 9,
    position: 'relative',
  },
  mistakesNoteText: {
    fontFamily: fonts.bodyBold,
    color: colors.berryDeep,
    fontSize: 12.5,
    textAlign: 'center',
    zIndex: 2,
  },

  reviewSection: { gap: 9 },
  sectionKicker: {
    ...typography.kicker,
    fontSize: 10.5,
    color: colors.violetDeep,
  },
  reviewList: { gap: 9 },
  reviewCardWrap: {
    position: 'relative',
  },
  reviewCard: {
    borderRadius: 22,
    borderWidth: 1.25,
    borderColor: '#FFFFFF',
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 13,
    paddingVertical: 12,
    gap: 10,
    overflow: 'hidden',
    position: 'relative',
    zIndex: 1,
  },
  reviewMark: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
  reviewMarkOk: { backgroundColor: colors.lime },
  reviewMarkBad: { backgroundColor: colors.rose },
  reviewCopy: { flex: 1, minWidth: 0, zIndex: 2 },
  reviewTitle: {
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 15.5,
    lineHeight: 19,
  },
  reviewMeta: {
    marginTop: 2,
    fontFamily: fonts.bodyMedium,
    color: colors.inkSoft,
    fontSize: 12,
  },
  reviewOpenBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    zIndex: 2,
  },

  actionsStack: { gap: 10 },
  repeatMistakesBtn: {
    minHeight: 52,
    borderRadius: radii.pill,
    borderWidth: 1.25,
    borderColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 9,
    gap: 8,
    overflow: 'hidden',
    position: 'relative',
    zIndex: 1,
  },
  repeatMistakesText: {
    flexShrink: 1,
    fontFamily: fonts.display,
    color: colors.berryDeep,
    fontSize: 16,
    textAlign: 'center',
    zIndex: 2,
  },
  primaryBtn: {
    minHeight: 54,
    borderRadius: radii.pill,
    borderWidth: 1.25,
    borderColor: '#F4FFA6',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 9,
    gap: 10,
    overflow: 'hidden',
    position: 'relative',
    zIndex: 1,
  },
  primaryCtaBadge: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255, 255, 255, 0.85)',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    zIndex: 2,
  },
  primaryBtnText: {
    flex: 1,
    flexShrink: 1,
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 17,
    lineHeight: 21,
    zIndex: 2,
  },
  primaryArrow: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    zIndex: 2,
  },
  backLink: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backLinkText: {
    fontFamily: fonts.bodyBold,
    color: colors.violetDeep,
    fontSize: 13.5,
  },

  sheetContainer: {
    height: '82%',
    paddingHorizontal: 20,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 10,
  },
  sheetHeaderCopy: { flex: 1, minWidth: 0 },
  sheetTitle: {
    marginTop: 1,
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 18,
    lineHeight: 22,
  },
  sheetCloseBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1.25,
    borderColor: '#E5DCFF',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetScrollBody: {
    paddingTop: 4,
    paddingBottom: 22,
    gap: 14,
  },
  sheetAnswerCard: {
    borderRadius: 18,
    borderWidth: 1.25,
    borderColor: '#D6F08A',
    backgroundColor: '#F5FFD6',
    padding: 13,
    gap: 4,
  },
  sheetAnswerEyebrow: {
    fontFamily: fonts.bodyBold,
    fontSize: 10.5,
    letterSpacing: 0.8,
    color: colors.limeDeep,
  },
  sheetAnswerText: {
    fontFamily: fonts.bodyBold,
    fontSize: 16,
    lineHeight: 22,
    color: colors.ink,
  },
  sheetFooter: {
    paddingTop: 10,
  },
  sheetRetryBtn: {
    minHeight: 50,
    borderRadius: radii.pill,
    borderWidth: 1.25,
    borderColor: '#F4FFA6',
    paddingHorizontal: 18,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
    overflow: 'hidden',
    position: 'relative',
    zIndex: 1,
  },
  sheetRetryText: {
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 16,
    zIndex: 2,
  },
  pressed: { opacity: 0.78 },
});
