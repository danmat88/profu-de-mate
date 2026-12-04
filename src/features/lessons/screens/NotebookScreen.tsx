import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { StackNavigationProp, StackScreenProps } from '@react-navigation/stack';
import { LinearGradient } from 'expo-linear-gradient';
import { memo, useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Animated,
  FlatList,
  Image,
  Keyboard,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  View,
  type ListRenderItem,
} from 'react-native';
import { useSafeAreaFrame, useSafeAreaInsets } from 'react-native-safe-area-context';
import { beginAppTransition } from '../../../shared/context/TransitionMotionContext';
import { useActionToast } from '../../../shared/hooks/useActionToast';
import { useDelayedBusy } from '../../../shared/hooks/useDelayedBusy';
import { useKeyboardHeight } from '../../../shared/hooks/useKeyboardHeight';
import { useReducedMotion } from '../../../shared/hooks/useReducedMotion';
import { useResponsiveLayout } from '../../../shared/hooks/useResponsiveLayout';
import { useScreenMotionActive, useTransitionSettled } from '../../../shared/hooks/useTransitionSettled';
import { bundledImageSource } from '../../../shared/services/bundledImages';
import { recordDiagnosticError } from '../../../shared/services/diagnostics';
import * as Haptics from '../../../shared/services/haptics';
import { colors, fonts, radii, typography } from '../../../shared/theme';
import type { FlowMode, MathContentBlock, RichContent, RootStackParamList, StoredLesson } from '../../../shared/types';
import { ActionToast } from '../../../shared/ui/ActionToast';
import { AppIcon, type AppIconName } from '../../../shared/ui/AppIcon';
import { CachedInsetRelief, CachedOutsetShadow, CachedSurface, LIQUID_SHADOWS } from '../../../shared/ui/CachedRelief';
import { Chip } from '../../../shared/ui/Chip';
import { ComicBackdrop } from '../../../shared/ui/ComicBackdrop';
import { ComicButton } from '../../../shared/ui/ComicButton';
import { RoyalHeroCanopyBackdrop } from '../../../shared/ui/RoyalHeroCanopyBackdrop';
import { ComicTabBar, type ComicTabOption } from '../../../shared/ui/ComicTabBar';
import { IconButton } from '../../../shared/ui/IconButton';
import { InlineNotice } from '../../../shared/ui/InlineNotice';
import { Mascot, mascotAssets } from '../../../shared/ui/Mascot';
import { MiniGlyph } from '../../../shared/ui/MiniGlyph';
import { PlayfulLoader } from '../../../shared/ui/PlayfulLoader';
import { PressableScale } from '../../../shared/ui/PressableScale';
import { SmoothPop, SmoothReveal } from '../../../shared/ui/SmoothReveal';
import { SpotlightAura } from '../../../shared/ui/SpotlightAura';
import { Text, TextInput } from '../../../shared/ui/Typography';
import { useCommercial } from '../../access/context/CommercialContext';
import { getPreparedPendingAnalysis } from '../../analysis/services/pendingAnalysis';
import { MistakeCard, MistakeExplanationSheet } from '../../practice/components/MistakeCard';
import { removeWrongQuestion, usePracticeState } from '../../practice/services/practiceStorage';
import type { PracticeQuestion } from '../../practice/types';
import { getPracticeQuestionById } from '../../practice/utils/practiceEngine';
import { FormulaCard } from '../../study/components/FormulaCard';
import { useStudyProfile } from '../../study/services/studyStorage';
import { type FormulaEntry } from '../../study/types';
import { toggleFormulaFavoriteWithToast } from '../../study/utils/favoriteFormulaFeedback';
import { getFormulaById } from '../../study/utils/studyDocumentBuilder';
import { LessonCardMathPreview } from '../components/LessonCardMathPreview';
import { RemoveFromNotebookModal } from '../components/RemoveFromNotebookModal';
import { getCachedFavoriteLessons, setLessonFavorite, subscribeFavoriteLessonsCache, subscribeToFavoriteLessons } from '../services/lessons';
import { formatLessonShareMessage } from '../utils/lessonShare';
import {
  filterNotebookLessons,
  notebookFilterCounts,
  notebookProblemPresentation,
  notebookTopicCounts,
  notebookVerdictPresentation,
  type NotebookFilter,
} from '../utils/notebookPresentation';

type Props = Partial<StackScreenProps<RootStackParamList, 'Notebook'>> & {
  embedded?: boolean;
  active?: boolean;
  bottomClearance?: number;
};

type NotebookSection = 'lessons' | 'formulas' | 'mistakes';

const FILTER_ORDER: Record<NotebookFilter, number> = { all: 0, solve: 1, check: 2 };

const TOPIC_DOT_TONES = [
  colors.violet,
  colors.cyan,
  colors.peach,
  colors.limeDeep,
  colors.gold,
  colors.mintDeep,
] as const;

const verdictTones = {
  correct: { bg: colors.mintSoft, color: colors.mintDeep, mark: '✓' },
  partial: { bg: colors.goldSoft, color: colors.goldDeep, mark: '◐' },
  incorrect: { bg: colors.roseSoft, color: colors.berryDeep, mark: '!' },
} as const;

const answerPreviewTones = {
  default: { bg: '#F4F1FF', border: '#DDD3F8', badgeBg: colors.gold, text: colors.ink },
  partial: { bg: '#FFF9E6', border: '#F0D992', badgeBg: colors.gold, text: colors.ink },
  incorrect: { bg: '#FFF2EE', border: '#F2C5B8', badgeBg: colors.peach, text: colors.peachDeep },
} as const;

const SHORT_MONTHS_RO = ['ian', 'feb', 'mar', 'apr', 'mai', 'iun', 'iul', 'aug', 'sep', 'oct', 'nov', 'dec'] as const;

function padTwo(value: number): string {
  return value < 10 ? `0${value}` : `${value}`;
}

function lessonTime(lesson: StoredLesson): string {
  const date = lesson.createdAt?.toDate?.();
  if (!date) return 'Recent';
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startLesson = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  if (startLesson === startToday) return `Astăzi · ${padTwo(date.getHours())}:${padTwo(date.getMinutes())}`;
  if (startLesson === startToday - 24 * 60 * 60 * 1000) return 'Ieri';
  return `${date.getDate()} ${SHORT_MONTHS_RO[date.getMonth()]}`;
}

function sameLessonList(previous: StoredLesson[], next: StoredLesson[]): boolean {
  if (previous === next) return true;
  if (previous.length !== next.length) return false;
  for (let index = 0; index < previous.length; index += 1) {
    const a = previous[index];
    const b = next[index];
    if (
      a.id !== b.id
      || a.title !== b.title
      || a.topic !== b.topic
      || a.mode !== b.mode
      || a.verdict !== b.verdict
      || a.steps.length !== b.steps.length
      || a.takeaways.length !== b.takeaways.length
      || a.createdAt?.toDate?.().getTime() !== b.createdAt?.toDate?.().getTime()
    ) {
      return false;
    }
  }
  return true;
}

const TOPIC_ACTIVE_SHADOW = '0 3px 7px -1px rgba(68, 18, 192, 0.28), inset 0 1.5px 2.5px rgba(255, 255, 255, 0.36), inset 0 -2px 4px rgba(24, 4, 82, 0.26)';

function pickCardProblemMath(problem: RichContent): MathContentBlock | undefined {
  const maths = problem.filter(
    (block): block is MathContentBlock => block.type === 'math' && Boolean(block.rendered?.svg),
  );
  if (maths.length === 0) return undefined;
  const substantial = maths.find((block) => block.rendered.widthEx >= 4.2 || block.latex.trim().length >= 4);
  if (substantial) return substantial;
  if (maths.length === 1) {
    const nonMathLen = problem
      .filter((block) => block.type === 'text')
      .map((block) => block.text.trim())
      .join(' ')
      .length;
    if (nonMathLen <= 28) return maths[0];
  }
  return undefined;
}

function pickCardAnswerMath(
  finalAnswer: RichContent,
): { block: MathContentBlock; extraCount: number } | undefined {
  const maths = finalAnswer.filter(
    (block): block is MathContentBlock => block.type === 'math' && Boolean(block.rendered?.svg),
  );
  if (maths.length === 0) return undefined;
  const substantial = maths.find((block) => block.rendered.widthEx >= 3.2 || block.latex.trim().length >= 3);
  if (substantial) {
    return { block: substantial, extraCount: maths.length - 1 };
  }
  const nonMathLen = finalAnswer
    .filter((block) => block.type === 'text')
    .map((block) => block.text.replace(/^[a-d]\)\s*/i, '').trim())
    .join(' ')
    .replace(/[.,:;!?·•-]+/g, '')
    .trim().length;
  if (nonMathLen > 16) return undefined;
  return { block: maths[0], extraCount: maths.length - 1 };
}

function footerMetaLabel(
  topic: string,
  title: string,
  stepLabel: string,
  requestCount: number,
  takeawayCount: number,
): string {
  if (requestCount >= 2) {
    return `${requestCount} cerințe · ${stepLabel}`;
  }
  const cleanTopic = topic.trim();
  const normTopic = cleanTopic.toLocaleLowerCase('ro-RO');
  const normTitle = title.trim().toLocaleLowerCase('ro-RO');
  const prefixLen = Math.min(10, normTopic.length, normTitle.length);
  const duplicatesTitle =
    normTopic.length === 0
    || (prefixLen >= 6 && (
      normTitle.startsWith(normTopic.slice(0, prefixLen))
      || normTopic.startsWith(normTitle.slice(0, prefixLen))
    ));
  if (duplicatesTitle) {
    return takeawayCount > 0
      ? `${stepLabel} · ${takeawayCount} ${takeawayCount === 1 ? 'idee' : 'idei'}`
      : stepLabel;
  }
  return `${stepLabel} · ${cleanTopic}`;
}

function sameProblemPreview(previous: StoredLesson, next: StoredLesson) {
  const previousPreview = notebookProblemPresentation(previous);
  const nextPreview = notebookProblemPresentation(next);
  return previousPreview.identity === nextPreview.identity
    && previousPreview.title === nextPreview.title
    && previousPreview.prettySnippet === nextPreview.prettySnippet
    && previousPreview.answerPreview === nextPreview.answerPreview
    && previousPreview.requestCount === nextPreview.requestCount
    && previousPreview.takeawayCount === nextPreview.takeawayCount
    && pickCardProblemMath(previous.problem)?.rendered.svg === pickCardProblemMath(next.problem)?.rendered.svg
    && pickCardAnswerMath(previous.finalAnswer)?.block.rendered.svg === pickCardAnswerMath(next.finalAnswer)?.block.rendered.svg;
}

/**
 * Pure GPU-transform staggered card entrance used on tab switches for the
 * first 4 visible rows. Always keeps a stable Animated.View wrapper for
 * `index < 4` (so LessonRow never remounts on tab change) and animates ONLY
 * transform (translateX, translateY, scale) — never opacity: 0 — eliminating
 * Android Fabric offscreen-alpha text culling inside badges.
 */
function StaggerCardSlot({
  index,
  generation,
  direction,
  motionActive,
  reducedMotion,
  children,
}: {
  index: number;
  generation: number;
  direction: -1 | 0 | 1;
  motionActive: boolean;
  reducedMotion: boolean;
  children: ReactNode;
}) {
  const animateOnMount = generation > 0 && motionActive && !reducedMotion && index < 4;
  const progress = useRef(new Animated.Value(animateOnMount ? 0 : 1)).current;
  const lastGeneration = useRef(animateOnMount ? -1 : generation);

  useLayoutEffect(() => {
    if (!motionActive) {
      progress.stopAnimation();
      progress.setValue(1);
      lastGeneration.current = generation;
      return undefined;
    }
    if (generation === 0 || reducedMotion || index >= 4 || lastGeneration.current === generation) {
      lastGeneration.current = generation;
      progress.setValue(1);
      return undefined;
    }
    lastGeneration.current = generation;
    progress.stopAnimation();
    progress.setValue(0);
    const delay = index * 44;
    const anim = Animated.sequence([
      ...(delay > 0 ? [Animated.delay(delay)] : []),
      Animated.spring(progress, {
        toValue: 1,
        tension: 245,
        friction: 21,
        useNativeDriver: true,
      }),
    ]);
    anim.start();
    return () => {
      anim.stop();
    };
  }, [generation, index, motionActive, progress, reducedMotion]);

  const slotStyle = useMemo(
    () => ({
      transform: [
        {
          translateX: progress.interpolate({
            inputRange: [0, 1],
            outputRange: [direction * 26, 0],
          }),
        },
        {
          translateY: progress.interpolate({
            inputRange: [0, 1],
            outputRange: [8, 0],
          }),
        },
        {
          scale: progress.interpolate({
            inputRange: [0, 1],
            outputRange: [0.968, 1],
          }),
        },
      ],
    }),
    [direction, progress],
  );

  if (reducedMotion || index >= 4) {
    return <>{children}</>;
  }

  return (
    <Animated.View
      collapsable={false}
      style={slotStyle}
    >
      {children}
    </Animated.View>
  );
}

type LessonRowProps = {
  lesson: StoredLesson;
  cardNumber: number;
  newest: boolean;
  motionActive: boolean;
  isNarrow: boolean;
  mathWidth: number;
  onOpen: (lesson: StoredLesson) => void;
  onOpenSummary: (lesson: StoredLesson) => void;
  onShare: (lesson: StoredLesson) => void;
  onRemove: (lesson: StoredLesson) => void;
};

/**
 * Flagship editorial study card: slim color-coded accent bar, single crisp
 * meta line, bold title, native vector Fira Math formula stage, highlighted
 * SVG final answer strip, compact metadata footer, and locked 120fps scrolling.
 */
const LessonRow = memo(function LessonRow({
  lesson,
  newest,
  motionActive,
  isNarrow,
  mathWidth,
  onOpen,
  onOpenSummary,
  onShare,
  onRemove,
}: LessonRowProps) {
  const presentation = notebookProblemPresentation(lesson);
  const verdict = notebookVerdictPresentation(lesson);
  const checked = lesson.mode === 'check';
  const spineTone = verdict?.tone === 'correct'
    ? colors.limeDeep
    : verdict?.tone === 'incorrect'
      ? colors.rose
      : verdict?.tone === 'partial'
        ? colors.gold
        : checked ? colors.peach : colors.violet;
  const answerTone = verdict?.tone === 'incorrect'
    ? answerPreviewTones.incorrect
    : verdict?.tone === 'partial'
      ? answerPreviewTones.partial
      : answerPreviewTones.default;
  const modeLabel = checked ? 'Verificată' : 'Rezolvată';
  const actionLabel = checked ? 'Vezi verificarea' : 'Vezi rezolvarea';
  const stepLabel = `${lesson.steps.length} ${lesson.steps.length === 1 ? 'pas' : 'pași'}`;
  const snippetDisplay = presentation.prettySnippet ?? presentation.snippet;
  const problemMath = pickCardProblemMath(lesson.problem);
  const answerMath = pickCardAnswerMath(lesson.finalAnswer);
  const footerMeta = footerMetaLabel(
    lesson.topic,
    presentation.title,
    stepLabel,
    presentation.requestCount,
    presentation.takeawayCount,
  );
  const pressAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!motionActive) {
      pressAnim.stopAnimation();
      pressAnim.setValue(0);
    }
    return () => {
      pressAnim.stopAnimation();
    };
  }, [motionActive, pressAnim]);

  const animatePress = (pressed: boolean) => {
    if (!motionActive) return;
    pressAnim.stopAnimation();
    Animated.timing(pressAnim, {
      toValue: pressed ? 1 : 0,
      duration: pressed ? 90 : 180,
      useNativeDriver: true,
    }).start();
  };

  const cardPressStyle = useMemo(
    () => ({
      transform: [
        {
          scale: pressAnim.interpolate({
            inputRange: [0, 1],
            outputRange: [1, 0.982],
          }),
        },
      ],
    }),
    [pressAnim],
  );

  return (
    <Animated.View style={[styles.lessonRowWrap, cardPressStyle]}>
      <CachedOutsetShadow
        borderRadius={24}
        shadow={LIQUID_SHADOWS.cardOutsetSoft}
        padTop={10}
        padX={14}
        padBottom={18}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${modeLabel}: ${presentation.identity}. ${lesson.topic}. ${verdict ? `${verdict.label}. ` : ''}${stepLabel}.`}
        accessibilityHint={actionLabel}
        onPressIn={() => animatePress(true)}
        onPressOut={() => animatePress(false)}
        onPress={() => {
          pressAnim.stopAnimation();
          pressAnim.setValue(0);
          Haptics.impact(Haptics.ImpactFeedbackStyle.Light);
          onOpen(lesson);
        }}
        style={styles.lessonCard}
      >
        <LinearGradient
          pointerEvents="none"
          colors={['#FFFFFF', '#FBF8FF']}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
          style={styles.fill}
        />
        <CachedInsetRelief borderRadius={23} shadow={LIQUID_SHADOWS.cardInsetSoft} zIndex={1} />
        <View style={[styles.lessonRail, { backgroundColor: spineTone }]} />

        <View style={styles.lessonBody}>
          <View style={styles.lessonMeta}>
            <View style={styles.metaLeft}>
              <View style={[styles.metaDot, { backgroundColor: spineTone }]} />
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={styles.metaKindText}>
                {modeLabel}
              </Text>
              {verdict ? (
                <View collapsable={false} style={[styles.verdictBadge, { backgroundColor: verdictTones[verdict.tone].bg }]}>
                  <Text style={[styles.verdictText, { color: verdictTones[verdict.tone].color }]}>
                    {verdictTones[verdict.tone].mark} {verdict.label}
                  </Text>
                </View>
              ) : null}
              {newest ? (
                <View collapsable={false} style={styles.newDot}>
                  <Text style={styles.newDotText}>NOUĂ</Text>
                </View>
              ) : null}
            </View>
            <Text style={styles.timeText}>{lessonTime(lesson)}</Text>
          </View>

          <Text style={styles.problemIdentity}>{presentation.title}</Text>

          {problemMath ? (
            <View style={styles.formulaStage}>
              <LessonCardMathPreview
                rendered={problemMath.rendered}
                color={colors.ink}
                maxWidth={mathWidth}
                maxHeight={52}
                unitPx={8.4}
              />
            </View>
          ) : snippetDisplay ? (
            <View style={styles.snippetBox}>
              <Text style={styles.snippetText}>{snippetDisplay}</Text>
            </View>
          ) : null}

          {answerMath ? (
            <View
              collapsable={false}
              style={[
                styles.answerStrip,
                styles.answerStripMath,
                { backgroundColor: answerTone.bg, borderColor: answerTone.border },
              ]}
            >
              <View style={[styles.answerStarBadge, { backgroundColor: answerTone.badgeBg }]}>
                <Text style={styles.answerStarBadgeText}>★</Text>
              </View>
              <View style={styles.answerMathInner}>
                <LessonCardMathPreview
                  rendered={answerMath.block.rendered}
                  color={answerTone.text}
                  maxWidth={mathWidth - 36 - (answerMath.extraCount > 0 ? 44 : 0)}
                  maxHeight={42}
                  unitPx={7.4}
                />
              </View>
              {answerMath.extraCount > 0 ? (
                <View collapsable={false} style={[styles.answerMorePill, { borderColor: answerTone.border }]}>
                  <Text style={[styles.answerMoreText, { color: answerTone.text }]}>
                    +{answerMath.extraCount}
                  </Text>
                </View>
              ) : null}
            </View>
          ) : presentation.answerPreview ? (
            <View
              collapsable={false}
              style={[
                styles.answerStrip,
                { backgroundColor: answerTone.bg, borderColor: answerTone.border },
              ]}
            >
              <View style={[styles.answerStarBadge, { backgroundColor: answerTone.badgeBg }]}>
                <Text style={styles.answerStarBadgeText}>★</Text>
              </View>
              <Text style={[styles.answerPreviewText, { color: answerTone.text }]}>
                {presentation.answerPreview}
              </Text>
            </View>
          ) : null}

          <View style={styles.lessonFooter}>
            <Text style={styles.footerMetaText}>
              {footerMeta}
            </Text>

            <View style={styles.quickActions}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Vezi rezultatul pentru ${presentation.title}`}
                hitSlop={6}
                onPress={(event) => {
                  event.stopPropagation();
                  onOpenSummary(lesson);
                }}
                style={({ pressed }) => [
                  styles.summaryAction,
                  isNarrow && styles.summaryActionNarrow,
                  pressed && styles.actionPressed,
                ]}
              >
                <CachedSurface
                  borderRadius={radii.pill}
                  backgroundColor="#FFF4C8"
                  borderWidth={1}
                  borderColor="#FFE48E"
                  shadow={LIQUID_SHADOWS.orbGoldSurface}
                  padTop={4}
                  padX={8}
                  padBottom={10}
                />
                <Text style={styles.summaryActionText}>★ Rezultat</Text>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Trimite ${presentation.title}`}
                hitSlop={6}
                onPress={(event) => {
                  event.stopPropagation();
                  onShare(lesson);
                }}
                style={({ pressed }) => [
                  styles.shareIconAction,
                  pressed && styles.actionPressed,
                ]}
              >
                <CachedSurface
                  borderRadius={16}
                  backgroundColor={colors.violetSoft}
                  borderWidth={1}
                  borderColor="#FFFFFF"
                  shadow={LIQUID_SHADOWS.orbSurface}
                  padTop={4}
                  padX={8}
                  padBottom={10}
                />
                <Text style={styles.shareIconGlyph}>↗</Text>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Scoate ${presentation.title} din Caiet`}
                hitSlop={6}
                onPress={(event) => {
                  event.stopPropagation();
                  onRemove(lesson);
                }}
                style={({ pressed }) => [
                  styles.removeIconAction,
                  pressed && styles.actionPressed,
                ]}
              >
                <CachedSurface
                  borderRadius={16}
                  backgroundColor="#FFF0F3"
                  borderWidth={1}
                  borderColor="#FFFFFF"
                  shadow={LIQUID_SHADOWS.orbRoseSurface}
                  padTop={4}
                  padX={8}
                  padBottom={10}
                />
                <View style={styles.frontLayer}>
                  <MiniGlyph name="close" size={12} color={colors.berryDeep} />
                </View>
              </Pressable>
            </View>
          </View>
        </View>
      </Pressable>
    </Animated.View>
  );
}, (previous, next) => (
  previous.lesson.id === next.lesson.id
  && previous.cardNumber === next.cardNumber
  && previous.lesson.topic === next.lesson.topic
  && previous.lesson.mode === next.lesson.mode
  && previous.lesson.verdict === next.lesson.verdict
  && previous.lesson.steps.length === next.lesson.steps.length
  && previous.lesson.takeaways.length === next.lesson.takeaways.length
  && previous.lesson.createdAt?.toDate?.().getTime() === next.lesson.createdAt?.toDate?.().getTime()
  && previous.newest === next.newest
  && previous.motionActive === next.motionActive
  && previous.isNarrow === next.isNarrow
  && previous.mathWidth === next.mathWidth
  && previous.onOpen === next.onOpen
  && previous.onOpenSummary === next.onOpenSummary
  && previous.onShare === next.onShare
  && previous.onRemove === next.onRemove
  && sameProblemPreview(previous.lesson, next.lesson)
));

function LessonSeparator() {
  return <View style={styles.lessonSeparator} />;
}

function NotebookLoading({ active }: { active: boolean }) {
  const showProgress = useDelayedBusy(active, 300);
  return (
    <View style={styles.loadingState}>
      <View style={styles.emptyMascotStage}>
        <SpotlightAura size={146} tone="violet" active={active} />
        <Mascot pose="thinking" size={132} active={active} />
      </View>
      <Chip label="CAIETUL TĂU" tone="violetSoft" outlined={false} style={styles.stateChip} />
      <Text style={styles.loadingTitle}>Lecțiile tale, la un loc.</Text>
      <View style={styles.notebookProgress}>
        {showProgress ? <PlayfulLoader compact label="Sincronizez lecțiile" style={styles.notebookLoader} /> : null}
      </View>
    </View>
  );
}

type FullStateProps = {
  kind: 'empty' | 'error';
  active: boolean;
  bottomPadding: number;
  onPrimary: () => void;
  onSecondary?: () => void;
};

function FullNotebookState({ kind, active, bottomPadding, onPrimary, onSecondary }: FullStateProps) {
  const error = kind === 'error';
  return (
    <ScrollView
      alwaysBounceVertical={false}
      contentContainerStyle={[styles.fullState, { paddingBottom: bottomPadding }]}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.emptyMascotStage}>
        <SpotlightAura size={156} tone={error ? 'peach' : 'violet'} active={active} />
        <Mascot pose={error ? 'oops' : 'wave'} size={140} active={active} interactive />
      </View>
      <Chip
        label={error ? 'CONEXIUNE ÎNTRERUPTĂ' : 'PRIMA PAGINĂ E LIBERĂ'}
        tone={error ? 'peach' : 'lime'}
      />
      <View style={styles.emptyCopyWrap}>
        <Text style={styles.fullStateTitle}>
          {error ? 'Caietul e încă pe raft' : 'Prima lecție merită un loc bun'}
        </Text>
        <Text style={styles.fullStateText}>
          {error
            ? 'Lecțiile tale rămân în siguranță. Verifică internetul și încearcă din nou.'
            : 'Rezolvă ori verifică o problemă, apoi salveaz-o. Revii oricând la enunț și la pașii explicați.'}
        </Text>
      </View>
      <View style={styles.emptyActions}>
        <ComicButton
          compact
          title={error ? 'Reîncearcă' : 'Rezolvă prima problemă'}
          icon={error ? undefined : 'camera'}
          trailingIcon={error ? 'retry' : undefined}
          tone="lime"
          onPress={onPrimary}
        />
        {!error && onSecondary ? (
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel="Sau verifică o rezolvare"
            haptic="selection"
            onPress={onSecondary}
            style={styles.secondaryEmptyWrap}
            contentStyle={styles.secondaryEmptyAction}
          >
            <Text style={styles.secondaryEmptyText}>Sau verifică o rezolvare →</Text>
          </PressableScale>
        ) : null}
      </View>
    </ScrollView>
  );
}

type FilterEmptyProps = {
  filter: NotebookFilter;
  query: string;
  topic: string | null;
  onReset: () => void;
  onStart: (mode: FlowMode) => void;
};

/** Zero-worklet empty state so switching to an empty filter tab stays instant. */
const FilterEmpty = memo(function FilterEmpty({ filter, query, topic, onReset, onStart }: FilterEmptyProps) {
  const searching = Boolean(query);
  const filteredByTopic = Boolean(topic);
  const check = filter === 'check';
  const title = searching
    ? `Nicio problemă pentru „${query}”`
    : filteredByTopic
      ? check
        ? `Nicio verificare la „${topic}”`
        : filter === 'solve'
          ? `Nicio rezolvare la „${topic}”`
          : `Nicio problemă la „${topic}”`
      : check ? 'Nicio verificare salvată' : 'Nicio problemă rezolvată';
  const description = searching
    ? 'Încearcă un capitol, o formulă sau un alt cuvânt din enunț.'
    : filteredByTopic
      ? 'Încearcă un alt capitol sau revino la toate problemele din Caiet.'
      : check ? 'Verifică o rezolvare, apoi păstreaz-o aici pentru recapitulare.' : 'Rezolvă o problemă, apoi salveaz-o în Caiet.';
  const shouldReset = searching || filteredByTopic;

  return (
    <Pressable accessible={false} onPress={Keyboard.dismiss} style={styles.filterEmpty}>
      <View style={styles.filterEmptyBadge}>
        <Image
          accessible={false}
          fadeDuration={0}
          source={bundledImageSource(mascotAssets.thinking)}
          resizeMode="contain"
          style={styles.filterEmptyOwl}
        />
      </View>
      <Text style={styles.filterEmptyTitle}>{title}</Text>
      <Text style={styles.filterEmptyText}>{description}</Text>
      <View style={styles.filterEmptyActionWrap}>
        <View pointerEvents="none" style={styles.filterEmptyActionShadow} />
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            Keyboard.dismiss();
            Haptics.selection();
            if (shouldReset) onReset();
            else onStart(check ? 'check' : 'solve');
          }}
          style={({ pressed }) => [styles.filterEmptyAction, pressed && styles.filterEmptyActionPressed]}
        >
          <Text style={styles.filterEmptyActionText}>
            {searching ? 'Șterge căutarea' : filteredByTopic ? 'Arată toate problemele' : check ? 'Verifică o rezolvare' : 'Rezolvă o problemă'}
          </Text>
        </Pressable>
      </View>
    </Pressable>
  );
});

const SECTION_ORDER: Record<NotebookSection, 0 | 1 | 2> = {
  lessons: 0,
  formulas: 1,
  mistakes: 2,
};

export function NotebookScreen({
  navigation: propNavigation,
  embedded = false,
  active = true,
  bottomClearance = 0,
}: Props = {}) {
  const hookNavigation = useNavigation<StackNavigationProp<RootStackParamList>>();
  const navigation = propNavigation ?? hookNavigation;
  const frame = useSafeAreaFrame();
  const { gutter, contentWidth, isNarrow } = useResponsiveLayout(frame);
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const { keyboardInset, keyboardVisible } = useKeyboardHeight(active);
  const transitionSettled = useTransitionSettled(navigation, reducedMotion || embedded);
  const screenMotionActive = useScreenMotionActive(navigation, reducedMotion, { initiallySettled: embedded });
  const motionActive = screenMotionActive && active;
  const { authSessionKey } = useCommercial();
  const studyProfile = useStudyProfile();
  const practiceState = usePracticeState();
  const [syncedSessionKey, setSyncedSessionKey] = useState(authSessionKey);
  const [sectionState, setSectionState] = useState<{
    section: NotebookSection;
    direction: -1 | 0 | 1;
    generation: number;
  }>({ section: 'lessons', direction: 0, generation: 0 });
  const { section, direction: sectionDirection, generation: sectionGeneration } = sectionState;
  const [tabState, setTabState] = useState<{
    filter: NotebookFilter;
    direction: -1 | 0 | 1;
    generation: number;
  }>({ filter: 'all', direction: 0, generation: 0 });
  const [queryText, setQueryText] = useState('');
  const [selectedTopic, setSelectedTopic] = useState<string | null>(null);
  const [searchFocused, setSearchFocused] = useState(false);
  const [searchActivated, setSearchActivated] = useState(false);
  const deferredQueryText = useDeferredValue(queryText);
  const [initialWarmCache] = useState(() => getCachedFavoriteLessons() !== undefined);
  const [notes, setNotes] = useState<StoredLesson[]>(() => getCachedFavoriteLessons() ?? []);
  const [loading, setLoading] = useState(() => Boolean(authSessionKey) && !initialWarmCache);
  const [loadError, setLoadError] = useState(false);
  const [subscriptionAttempt, setSubscriptionAttempt] = useState(0);
  const [pendingRemoval, setPendingRemoval] = useState<StoredLesson>();
  const [removeVisible, setRemoveVisible] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [removeError, setRemoveError] = useState(false);
  const [inspectMistake, setInspectMistake] = useState<PracticeQuestion | null>(null);
  const [mistakeSheetOpen, setMistakeSheetOpen] = useState(false);

  const listRef = useRef<FlatList<StoredLesson>>(null);
  const mountedRef = useRef(true);
  const openingNoteRef = useRef(false);
  const activeSessionKeyRef = useRef(authSessionKey);
  const filterRef = useRef<NotebookFilter>(tabState.filter);
  const sectionRef = useRef<NotebookSection>(section);
  const inspectMistakeIdRef = useRef<string | null>(inspectMistake?.id ?? null);

  useEffect(() => () => {
    mountedRef.current = false;
  }, []);

  filterRef.current = tabState.filter;
  sectionRef.current = section;
  inspectMistakeIdRef.current = inspectMistake?.id ?? null;

  // Reset account-owned lesson state synchronously on the exact render that
  // authSessionKey changes so old account lessons never flash on screen and
  // already-prewarmed lessons appear on Frame 0 after connecting Google.
  if (syncedSessionKey !== authSessionKey) {
    const cachedForSession = authSessionKey ? getCachedFavoriteLessons() : undefined;
    setSyncedSessionKey(authSessionKey);
    setNotes(cachedForSession ?? []);
    setLoading(Boolean(authSessionKey) && cachedForSession === undefined);
    setLoadError(false);
    setQueryText('');
    setSelectedTopic(null);
    setTabState({ filter: 'all', direction: 0, generation: 0 });
    setPendingRemoval(undefined);
    setRemoveVisible(false);
    setRemoving(false);
    setRemoveError(false);
  }

  useEffect(() => {
    activeSessionKeyRef.current = authSessionKey;
  }, [authSessionKey]);

  useEffect(() => {
    if (!authSessionKey) return undefined;
    const syncFromCache = () => {
      const cached = getCachedFavoriteLessons();
      if (cached === undefined) return;
      setNotes((current) => (sameLessonList(current, cached) ? current : cached));
      setLoading(false);
      setLoadError(false);
    };
    syncFromCache();
    return subscribeFavoriteLessonsCache?.(syncFromCache);
  }, [authSessionKey]);

  useFocusEffect(useCallback(() => {
    openingNoteRef.current = false;
  }, []));

  useEffect(() => {
    // When cached lessons are already ready, wait for the slide transition to
    // finish before attaching the live screen-scoped Firestore subscription.
    if (initialWarmCache && !transitionSettled) return undefined;
    if (!authSessionKey) {
      setLoading(false);
      setLoadError(false);
      return undefined;
    }
    const cachedForSession = getCachedFavoriteLessons();
    if (cachedForSession !== undefined) {
      setNotes((current) => (sameLessonList(current, cachedForSession) ? current : cachedForSession));
      setLoading(false);
      setLoadError(false);
    }
    let mounted = true;
    let unsubscribe: (() => void) | undefined;
    subscribeToFavoriteLessons(
      (lessons) => {
        if (!mounted) return;
        setNotes((current) => (sameLessonList(current, lessons) ? current : lessons));
        setLoading(false);
        setLoadError(false);
      },
      (error) => {
        if (!mounted) return;
        recordDiagnosticError('notebook_subscription', error);
        setLoading(false);
        setLoadError(true);
      },
    ).then((stop) => {
      if (mounted) unsubscribe = stop;
      else stop();
    }).catch((error) => {
      if (!mounted) return;
      recordDiagnosticError('notebook_subscription', error);
      setLoading(false);
      setLoadError(true);
    });
    return () => { mounted = false; unsubscribe?.(); };
  }, [authSessionKey, initialWarmCache, subscriptionAttempt, transitionSettled]);

  const { filter, direction, generation } = tabState;
  const normalizedQuery = deferredQueryText.trim();
  const topicCounts = useMemo(() => notebookTopicCounts(notes), [notes]);
  const effectiveTopic = useMemo(() => {
    if (!selectedTopic) return null;
    const needle = selectedTopic.toLocaleLowerCase('ro-RO');
    return topicCounts.some((item) => item.topic.toLocaleLowerCase('ro-RO') === needle)
      ? selectedTopic
      : null;
  }, [selectedTopic, topicCounts]);
  const visibleNotes = useMemo(
    () => filterNotebookLessons(notes, filter, normalizedQuery, effectiveTopic),
    [effectiveTopic, filter, normalizedQuery, notes],
  );
  // Keep 100% of the visible viewport filled on Frame 0 while preventing
  // off-screen list items from inflating mid-transition.
  const renderedNotes = useMemo(
    () => (transitionSettled || visibleNotes.length <= 3 ? visibleNotes : visibleNotes.slice(0, 3)),
    [transitionSettled, visibleNotes],
  );
  const counts = useMemo(() => notebookFilterCounts(notes), [notes]);

  const tabOptions = useMemo<readonly ComicTabOption<NotebookFilter>[]>(() => [
    {
      value: 'all',
      label: 'Toate',
      badge: counts.all,
      activeFill: colors.violet,
      activeText: colors.paper,
      badgeFill: colors.lime,
      badgeText: colors.ink,
    },
    {
      value: 'solve',
      label: 'Rezolvate',
      badge: counts.solve,
      activeFill: colors.cyan,
      activeText: colors.ink,
      badgeFill: colors.paper,
      badgeText: colors.ink,
    },
    {
      value: 'check',
      label: 'Verificate',
      badge: counts.check,
      activeFill: colors.peach,
      activeText: colors.ink,
      badgeFill: colors.paper,
      badgeText: colors.ink,
    },
  ], [counts.all, counts.check, counts.solve]);

  const chooseFilter = useCallback((next: NotebookFilter) => {
    if (Keyboard.isVisible()) Keyboard.dismiss();
    const prevFilter = filterRef.current;
    if (prevFilter === next) return;
    const nextDirection: -1 | 1 = FILTER_ORDER[next] > FILTER_ORDER[prevFilter] ? 1 : -1;
    listRef.current?.scrollToOffset({ offset: 0, animated: false });
    setTabState((current) => {
      if (current.filter === next) return current;
      return {
        filter: next,
        direction: nextDirection,
        generation: current.generation + 1,
      };
    });
  }, []);

  const chooseTopic = useCallback((nextTopic: string | null) => {
    if (Keyboard.isVisible()) Keyboard.dismiss();
    Haptics.selection();
    setSelectedTopic((current) => {
      if (
        current
        && nextTopic
        && current.toLocaleLowerCase('ro-RO') === nextTopic.toLocaleLowerCase('ro-RO')
      ) {
        return null;
      }
      return nextTopic;
    });
    listRef.current?.scrollToOffset({ offset: 0, animated: false });
    setTabState((current) => ({
      ...current,
      direction: 0,
      generation: current.generation + 1,
    }));
  }, []);

  const openNote = useCallback((lesson: StoredLesson) => {
    if (openingNoteRef.current) return;
    Keyboard.dismiss();
    openingNoteRef.current = true;
    // Pause all animations on Caiet immediately and launch the native slide
    // without blocking the main thread on WebView preloading.
    beginAppTransition();
    navigation.navigate('Lesson', {
      lesson,
      lessonId: lesson.id,
      isFavorite: true,
      source: 'notebook',
    });
  }, [navigation]);

  const openSummary = useCallback((lesson: StoredLesson) => {
    if (openingNoteRef.current) return;
    Keyboard.dismiss();
    openingNoteRef.current = true;
    Haptics.impact(Haptics.ImpactFeedbackStyle.Light);
    beginAppTransition();
    navigation.navigate('Summary', {
      lesson,
      lessonId: lesson.id,
      isFavorite: true,
      source: 'notebook',
    });
  }, [navigation]);

  const shareNote = useCallback((lesson: StoredLesson) => {
    Keyboard.dismiss();
    Haptics.selection();
    void Share.share({
      title: lesson.title,
      message: formatLessonShareMessage(lesson),
    }).catch(() => undefined);
  }, []);

  const requestRemove = useCallback((lesson: StoredLesson) => {
    Keyboard.dismiss();
    Haptics.selection();
    setRemoveError(false);
    setPendingRemoval(lesson);
    setRemoveVisible(true);
  }, []);

  const closeRemoval = useCallback((force = false) => {
    if (removing && !force) return;
    setRemoveVisible(false);
  }, [removing]);

  const handleRemovalClosed = useCallback(() => {
    setPendingRemoval(undefined);
    setRemoveError(false);
  }, []);

  const { toast: formulaToast, showToast: showFormulaToast, hideToast: hideFormulaToast } = useActionToast();

  const confirmRemoval = useCallback(async () => {
    const lesson = pendingRemoval;
    if (!lesson || removing) return;
    const sessionAtStart = activeSessionKeyRef.current;
    setRemoving(true);
    setRemoveError(false);
    try {
      await setLessonFavorite(lesson.id, false);
      if (!mountedRef.current || activeSessionKeyRef.current !== sessionAtStart) return;
      setNotes((current) => current.filter((note) => note.id !== lesson.id));
      Haptics.notification(Haptics.NotificationFeedbackType.Success);
      setRemoving(false);
      setRemoveVisible(false);
      showFormulaToast({
        message: 'Scoasă din Caiet',
        subtitle: lesson.title,
        tone: 'rose',
        durationMs: 2400,
      });
    } catch (error) {
      if (!mountedRef.current || activeSessionKeyRef.current !== sessionAtStart) return;
      recordDiagnosticError('notebook_update', error);
      setRemoveError(true);
      setRemoving(false);
      Haptics.notification(Haptics.NotificationFeedbackType.Error);
    }
  }, [pendingRemoval, removing, showFormulaToast]);

  const startMode = useCallback((mode: FlowMode) => {
    if (openingNoteRef.current) return;
    Keyboard.dismiss();
    openingNoteRef.current = true;
    beginAppTransition();
    const pending = getPreparedPendingAnalysis();
    if (pending) {
      if (pending.schemaVersion === 3) navigation.navigate('MathProcessing', { ...pending, origin: 'home' });
      else navigation.navigate('Processing', { ...pending, origin: 'home' });
      return;
    }
    navigation.navigate('Capture', { mode });
  }, [navigation]);
  const clearSearch = useCallback(() => setQueryText(''), []);
  const resetFilters = useCallback(() => {
    Keyboard.dismiss();
    setQueryText('');
    setSelectedTopic(null);
    chooseFilter('all');
  }, [chooseFilter]);
  const retrySubscription = useCallback(() => {
    Keyboard.dismiss();
    setLoadError(false);
    setLoading(notes.length === 0);
    setSubscriptionAttempt((attempt) => attempt + 1);
  }, [notes.length]);

  const lessonMathWidth = Math.max(170, Math.min(contentWidth, frame.width - gutter * 2) - 64);
  const newestNoteId = filter === 'all' && !normalizedQuery && !effectiveTopic ? notes[0]?.id : undefined;
  const renderLesson = useCallback<ListRenderItem<StoredLesson>>(({ item, index }) => (
    <StaggerCardSlot
      index={index}
      generation={generation}
      direction={direction}
      motionActive={motionActive}
      reducedMotion={reducedMotion}
    >
      <LessonRow
        lesson={item}
        cardNumber={index + 1}
        newest={item.id === newestNoteId}
        motionActive={motionActive}
        isNarrow={isNarrow}
        mathWidth={lessonMathWidth}
        onOpen={openNote}
        onOpenSummary={openSummary}
        onShare={shareNote}
        onRemove={requestRemove}
      />
    </StaggerCardSlot>
  ), [direction, generation, isNarrow, lessonMathWidth, motionActive, newestNoteId, openNote, openSummary, reducedMotion, requestRemove, shareNote]);
  const keyExtractor = useCallback((item: StoredLesson) => item.id, []);
  const activeTabLabel = tabOptions.find((tab) => tab.value === filter)?.label ?? 'Toate';
  const resultLabel = normalizedQuery
    ? `„${normalizedQuery}”`
    : effectiveTopic
      ? effectiveTopic
      : filter === 'all'
        ? 'Probleme salvate'
        : activeTabLabel;
  const shelfEyebrow = normalizedQuery
    ? 'CĂUTARE ACTIVĂ'
    : effectiveTopic
      ? 'CAPITOL SELECTAT'
      : 'CAIETUL TĂU';
  const hasResettableFilter = Boolean(normalizedQuery || effectiveTopic);
  const favoriteFormulas = useMemo(
    () => studyProfile.favoriteFormulaIds
      .map((id) => getFormulaById(id))
      .filter((item): item is FormulaEntry => Boolean(item)),
    [studyProfile.favoriteFormulaIds],
  );
  const favoriteFormulaIds = useMemo(
    () => favoriteFormulas.map((item) => item.id),
    [favoriteFormulas],
  );
  const openFavoriteFormula = useCallback((formula: FormulaEntry) => {
    if (openingNoteRef.current) return;
    Keyboard.dismiss();
    openingNoteRef.current = true;
    beginAppTransition();
    navigation.navigate('FormulaDetail', {
      formulaId: formula.id,
      formulaIds: favoriteFormulaIds,
    });
  }, [favoriteFormulaIds, navigation]);
  const openFormulasCatalog = useCallback(() => {
    if (openingNoteRef.current) return;
    Keyboard.dismiss();
    openingNoteRef.current = true;
    beginAppTransition();
    navigation.navigate('Formulas');
  }, [navigation]);
  const toggleStarFormula = useCallback((formulaId: string) => {
    if (Keyboard.isVisible()) Keyboard.dismiss();
    toggleFormulaFavoriteWithToast(formulaId, showFormulaToast);
  }, [showFormulaToast]);
  const renderFormulaItem = useCallback<ListRenderItem<FormulaEntry>>(({ item, index }) => (
    <StaggerCardSlot
      index={index}
      generation={sectionGeneration}
      direction={sectionDirection}
      motionActive={motionActive}
      reducedMotion={reducedMotion}
    >
      <FormulaCard
        formula={item}
        isFavorite
        onOpen={openFavoriteFormula}
        onToggleFavorite={toggleStarFormula}
      />
    </StaggerCardSlot>
  ), [motionActive, openFavoriteFormula, reducedMotion, sectionDirection, sectionGeneration, toggleStarFormula]);
  const formulaKeyExtractor = useCallback((item: FormulaEntry) => item.id, []);

  const wrongQuestions = useMemo(
    () => practiceState.wrongQuestionIds
      .map((id) => getPracticeQuestionById(id))
      .filter((item): item is PracticeQuestion => Boolean(item)),
    [practiceState.wrongQuestionIds],
  );
  const mistakeMathWidth = Math.max(190, Math.min(contentWidth, frame.width - gutter * 2) - 54);
  const mistakeSheetMathWidth = Math.max(200, Math.min(contentWidth, frame.width - 32) - 24);
  const startMistakesPractice = useCallback(() => {
    if (openingNoteRef.current) return;
    Keyboard.dismiss();
    openingNoteRef.current = true;
    beginAppTransition();
    navigation.navigate('PracticeSession', { mode: 'mistakes' });
  }, [navigation]);
  const pendingMistakeNavRef = useRef<(() => void) | null>(null);
  const openSingleMistake = useCallback((item: PracticeQuestion) => {
    if (openingNoteRef.current) return;
    Keyboard.dismiss();
    Haptics.impact(Haptics.ImpactFeedbackStyle.Light);
    openingNoteRef.current = true;
    const go = () => {
      beginAppTransition();
      navigation.navigate('PracticeSession', { mode: 'mistakes', questionId: item.id });
    };
    if (mistakeSheetOpen) {
      pendingMistakeNavRef.current = go;
      setMistakeSheetOpen(false);
    } else {
      go();
    }
  }, [mistakeSheetOpen, navigation]);
  const openMistakeFormula = useCallback((formulaId: string) => {
    if (openingNoteRef.current) return;
    Keyboard.dismiss();
    Haptics.selection();
    openingNoteRef.current = true;
    const go = () => {
      beginAppTransition();
      navigation.navigate('FormulaDetail', { formulaId });
    };
    if (mistakeSheetOpen) {
      pendingMistakeNavRef.current = go;
      setMistakeSheetOpen(false);
    } else {
      go();
    }
  }, [mistakeSheetOpen, navigation]);
  const handleDismissMistake = useCallback((questionId: string) => {
    Keyboard.dismiss();
    Haptics.selection();
    removeWrongQuestion(questionId);
    if (inspectMistakeIdRef.current === questionId) {
      setMistakeSheetOpen(false);
    }
  }, []);
  const openMistakeExplanation = useCallback((item: PracticeQuestion) => {
    Keyboard.dismiss();
    Haptics.selection();
    setInspectMistake(item);
    setMistakeSheetOpen(true);
  }, []);
  const startQuickPractice = useCallback(() => {
    if (openingNoteRef.current) return;
    Keyboard.dismiss();
    openingNoteRef.current = true;
    beginAppTransition();
    navigation.navigate('PracticeSession', { mode: 'quick' });
  }, [navigation]);
  const renderMistakeItem = useCallback<ListRenderItem<PracticeQuestion>>(({ item, index }) => (
    <StaggerCardSlot
      index={index}
      generation={sectionGeneration}
      direction={sectionDirection}
      motionActive={motionActive}
      reducedMotion={reducedMotion}
    >
      <MistakeCard
        item={item}
        isNarrow={isNarrow}
        previewMathWidth={mistakeMathWidth}
        onRetry={openSingleMistake}
        onExplain={openMistakeExplanation}
        onOpenFormula={openMistakeFormula}
        onRemove={handleDismissMistake}
      />
    </StaggerCardSlot>
  ), [handleDismissMistake, isNarrow, mistakeMathWidth, motionActive, openMistakeExplanation, openMistakeFormula, openSingleMistake, reducedMotion, sectionDirection, sectionGeneration]);
  const mistakeKeyExtractor = useCallback((item: PracticeQuestion) => item.id, []);

  const sectionTabs = useMemo<readonly ComicTabOption<NotebookSection>[]>(() => [
    {
      value: 'lessons',
      label: 'Lecții',
      badge: notes.length,
      activeFill: colors.violet,
      activeText: colors.paper,
      badgeFill: colors.lime,
      badgeText: colors.ink,
    },
    {
      value: 'formulas',
      label: 'Formule',
      badge: favoriteFormulas.length,
      activeFill: colors.gold,
      activeText: colors.ink,
      badgeFill: colors.paper,
      badgeText: colors.ink,
    },
    {
      value: 'mistakes',
      label: isNarrow ? 'Repetă' : 'De repetat',
      badge: wrongQuestions.length,
      activeFill: colors.peach,
      activeText: colors.ink,
      badgeFill: colors.paper,
      badgeText: colors.ink,
    },
  ], [favoriteFormulas.length, isNarrow, notes.length, wrongQuestions.length]);

  const headerBack = embedded ? undefined : () => {
    Keyboard.dismiss();
    beginAppTransition();
    navigation.goBack();
  };
  const listBottomPadding = keyboardVisible
    ? 18
    : embedded
      ? bottomClearance + 10
      : Math.max(insets.bottom, 16) + 18;
  const headerCount = section === 'formulas'
    ? `${favoriteFormulas.length} ${favoriteFormulas.length === 1 ? 'FORMULĂ FAVORITĂ' : 'FORMULE FAVORITE'} · OFFLINE`
    : section === 'mistakes'
      ? `${wrongQuestions.length} ${wrongQuestions.length === 1 ? 'EXERCIȚIU DE REPETAT' : 'EXERCIȚII DE REPETAT'}`
      : loading && notes.length === 0
        ? 'LECȚII SALVATE'
        : topicCounts.length > 1
          ? `${notes.length} ${notes.length === 1 ? 'PROBLEMĂ' : 'PROBLEME'} · ${topicCounts.length} CAPITOLE`
          : `${notes.length} ${notes.length === 1 ? 'PROBLEMĂ SALVATĂ' : 'PROBLEME SALVATE'}`;
  const pendingRemovalTitle = pendingRemoval ? notebookProblemPresentation(pendingRemoval).title : '';
  const searchPlaceholder = isNarrow ? 'Caută în enunțuri' : 'Caută în enunțuri, formule sau capitole';
  const mountSearchInput = transitionSettled || searchActivated;

  const handleChangeSection = useCallback((next: NotebookSection) => {
    if (Keyboard.isVisible()) Keyboard.dismiss();
    const prevSection = sectionRef.current;
    if (prevSection === next) return;
    const nextDirection: -1 | 1 = SECTION_ORDER[next] > SECTION_ORDER[prevSection] ? 1 : -1;
    setSectionState((current) => ({
      section: next,
      direction: nextDirection,
      generation: current.generation + 1,
    }));
    if (next === 'lessons') {
      setTabState((prev) => ({
        ...prev,
        direction: nextDirection,
        generation: prev.generation + 1,
      }));
    }
  }, []);

  const canopyColors: readonly [string, string, string, string] = section === 'mistakes'
    ? ['#B81E5E', '#93144B', '#6E0D39', '#50082B']
    : section === 'formulas'
      ? ['#4F22DC', '#3A15B2', '#260C84', '#1A0662']
      : ['#5B24E8', '#4315C0', '#2D0C90', '#1E066B'];

  const renderCanopyHeader = (
    rightIcon: AppIconName,
    rightLabel: string,
    onRight: () => void,
  ) => (
    <>
      <View style={[styles.canopy, { paddingTop: insets.top ?? 0 }]}>
        <LinearGradient
          colors={canopyColors}
          start={{ x: 0.08, y: 0 }}
          end={{ x: 0.92, y: 1 }}
          style={styles.fill}
        />
        <RoyalHeroCanopyBackdrop
          showGradient={false}
          bottomRightAccent={section === 'mistakes' ? '#FF947A' : '#FFC42E'}
        />

        <View style={[styles.canopyInner, { width: contentWidth }]}>
          <View style={styles.canopyRow}>
            {headerBack ? (
              <IconButton
                label="Înapoi"
                onPress={headerBack}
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
            ) : (
              <View style={styles.canopyBadgeWrap}>
                <CachedOutsetShadow
                  borderRadius={21}
                  shadow={LIQUID_SHADOWS.canopyGlassOutset}
                  padTop={10}
                  padX={14}
                  padBottom={18}
                />
                <View style={styles.canopyBadge}>
                  <CachedInsetRelief borderRadius={21} shadow={LIQUID_SHADOWS.cardInsetSoft} zIndex={1} />
                  <View style={styles.frontLayer}>
                    <AppIcon name="notebook" size={28} />
                  </View>
                </View>
              </View>
            )}

            <View style={styles.canopyCopy}>
              <Text maxFontSizeMultiplier={1.25} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78} style={styles.canopyTitle}>
                Caietul <Text style={styles.canopyTitleAccent}>meu</Text>
              </Text>
              <View style={styles.canopyEyebrowRow}>
                <View
                  style={[
                    styles.canopyEyebrowDot,
                    section === 'formulas' && { backgroundColor: colors.gold },
                    section === 'mistakes' && { backgroundColor: '#FFD066' },
                  ]}
                />
                <Text maxFontSizeMultiplier={1.15} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.76} style={styles.canopyEyebrow}>
                  {headerCount}
                </Text>
              </View>
            </View>

            <IconButton
              label={rightLabel}
              onPress={onRight}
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
              <AppIcon name={rightIcon} size={25} />
            </IconButton>
          </View>
        </View>
      </View>

      <View style={[styles.sectionSwitchRow, { paddingHorizontal: gutter }]}>
        <View style={[styles.sectionSwitchInner, { width: contentWidth }]}>
          <ComicTabBar
            compact
            options={sectionTabs}
            value={section}
            onChange={handleChangeSection}
          />
        </View>
      </View>
    </>
  );

  let sectionContent: ReactNode;

  if (section === 'mistakes') {
    sectionContent = (
      <>
        {renderCanopyHeader('practice', 'Începe un test fulger', startQuickPractice)}

        {wrongQuestions.length === 0 ? (
          <ScrollView
            alwaysBounceVertical={false}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={[styles.fullState, { paddingBottom: listBottomPadding }]}
          >
            <SmoothReveal distance={14} duration={240} style={{ alignItems: 'center', width: '100%' }}>
              <View style={styles.emptyMascotStage}>
                <SpotlightAura size={146} tone="lime" active={motionActive} />
                <Mascot pose="cheer" size={132} active={motionActive} interactive />
              </View>
              <Chip label="ZERO GREȘELI RĂMASE" tone="lime" />
              <View style={styles.emptyCopyWrap}>
                <Text style={styles.fullStateTitle}>Lista „De repetat” e curată!</Text>
                <Text style={styles.fullStateText}>
                  Orice întrebare greșită în Teste &amp; Practică AI se salvează automat aici și dispare imediat ce o rezolvi corect.
                </Text>
              </View>
              <View style={styles.emptyActions}>
                <ComicButton
                  compact
                  title="Începe un test fulger"
                  icon="practice"
                  tone="lime"
                  onPress={startQuickPractice}
                />
              </View>
            </SmoothReveal>
          </ScrollView>
        ) : (
          <FlatList
            data={wrongQuestions}
            renderItem={renderMistakeItem}
            keyExtractor={mistakeKeyExtractor}
            ItemSeparatorComponent={LessonSeparator}
            ListHeaderComponent={wrongQuestions.length >= 2 ? (
              <View style={styles.mistakesHeaderCtaWrap}>
                <ComicButton
                  compact
                  title={`Reia toate cele ${wrongQuestions.length} exerciții`}
                  icon="retake"
                  tone="lime"
                  onPress={startMistakesPractice}
                />
                <Text style={styles.mistakesHeaderSub}>
                  Sau atinge orice exercițiu de mai jos ca să îl lucrezi separat
                </Text>
              </View>
            ) : (
              <View style={styles.mistakesSingleHintBar}>
                <View style={styles.mistakesSingleDot} />
                <Text style={styles.mistakesSingleHintText}>
                  Ultimul exercițiu rămas — atinge-l ca să îl rezolvi și să cureți lista
                </Text>
              </View>
            )}
            showsVerticalScrollIndicator={false}
            removeClippedSubviews={false}
            contentContainerStyle={[
              styles.listContent,
              { paddingHorizontal: gutter, paddingBottom: listBottomPadding },
            ]}
          />
        )}

        <MistakeExplanationSheet
          question={inspectMistake}
          visible={mistakeSheetOpen}
          mathWidth={mistakeSheetMathWidth}
          onClose={() => setMistakeSheetOpen(false)}
          onAfterClose={() => {
            setInspectMistake(null);
            const action = pendingMistakeNavRef.current;
            pendingMistakeNavRef.current = null;
            action?.();
          }}
          onRetry={openSingleMistake}
          onOpenFormula={openMistakeFormula}
        />
      </>
    );
  } else if (section === 'formulas') {
    sectionContent = (
      <>
        {renderCanopyHeader('explain', 'Deschide toate formulele', openFormulasCatalog)}

        {favoriteFormulas.length === 0 ? (
          <ScrollView
            alwaysBounceVertical={false}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={[styles.fullState, { paddingBottom: listBottomPadding }]}
          >
            <SmoothReveal distance={14} duration={240} style={{ alignItems: 'center', width: '100%' }}>
              <View style={styles.emptyMascotStage}>
                <SpotlightAura size={146} tone="lime" active={motionActive} />
                <Mascot pose="point" size={132} active={motionActive} interactive />
              </View>
              <Chip label="FORMULELE TALE OFFLINE" tone="lime" />
              <View style={styles.emptyCopyWrap}>
                <Text style={styles.fullStateTitle}>Păstrează formulele grele aici</Text>
                <Text style={styles.fullStateText}>
                  Apasă pe steluța ☆ din dreptul oricărei fișe din Formule & Fișe și o găsești instant înainte de test, chiar fără internet.
                </Text>
              </View>
              <View style={styles.emptyActions}>
                <ComicButton
                  compact
                  title="Deschide Formule & Fișe"
                  icon="explain"
                  tone="lime"
                  onPress={openFormulasCatalog}
                />
              </View>
            </SmoothReveal>
          </ScrollView>
        ) : (
          <FlatList
            data={favoriteFormulas}
            renderItem={renderFormulaItem}
            keyExtractor={formulaKeyExtractor}
            ItemSeparatorComponent={LessonSeparator}
            showsVerticalScrollIndicator={false}
            removeClippedSubviews={false}
            contentContainerStyle={[
              styles.listContent,
              { paddingHorizontal: gutter, paddingBottom: listBottomPadding },
            ]}
          />
        )}
      </>
    );
  } else {
    sectionContent = (
      <>
        {renderCanopyHeader('camera', 'Rezolvă o problemă nouă', () => startMode('solve'))}

      {loading && notes.length === 0 ? (
        <NotebookLoading active={motionActive} />
      ) : notes.length === 0 ? (
        <View style={styles.flex}>
          <FullNotebookState
            kind={loadError ? 'error' : 'empty'}
            active={motionActive}
            bottomPadding={listBottomPadding}
            onPrimary={loadError ? retrySubscription : () => startMode('solve')}
            onSecondary={() => startMode('check')}
          />
        </View>
      ) : (
      <View style={[styles.flex, keyboardVisible && { paddingBottom: keyboardInset }]}>
        <Pressable
          accessible={false}
          onPress={Keyboard.dismiss}
          style={[styles.controls, { paddingHorizontal: gutter }]}
        >
          <View style={styles.searchBoxWrap}>
            <CachedOutsetShadow
              borderRadius={radii.pill}
              shadow={LIQUID_SHADOWS.cardOutsetSoft}
              padTop={10}
              padX={14}
              padBottom={18}
            />
            <View style={[styles.searchBox, searchFocused && styles.searchBoxFocused]}>
              <LinearGradient
                pointerEvents="none"
                colors={['#FFFFFF', '#FBF8FF']}
                start={{ x: 0.5, y: 0 }}
                end={{ x: 0.5, y: 1 }}
                style={styles.fill}
              />
              <CachedInsetRelief borderRadius={radii.pill} shadow={LIQUID_SHADOWS.cardInsetSoft} zIndex={0} />
              <View style={styles.frontLayer}>
                <AppIcon name="search" size={24} />
              </View>
              {mountSearchInput ? (
                <TextInput
                  autoFocus={searchActivated}
                  autoCorrect={false}
                  returnKeyType="search"
                  value={queryText}
                  onFocus={() => setSearchFocused(true)}
                  onBlur={() => setSearchFocused(false)}
                  onChangeText={setQueryText}
                  onSubmitEditing={() => Keyboard.dismiss()}
                  placeholder={searchPlaceholder}
                  placeholderTextColor={colors.inkSoft}
                  selectionColor={colors.violet}
                  style={styles.searchInput}
                />
              ) : (
                <Pressable
                  accessibilityRole="search"
                  accessibilityLabel={searchPlaceholder}
                  onPress={() => setSearchActivated(true)}
                  style={styles.searchPlaceholderTouch}
                >
                  <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78} style={styles.searchPlaceholderText}>{searchPlaceholder}</Text>
                </Pressable>
              )}
              {queryText ? (
                <SmoothPop fromScale={0.7}>
                  <Pressable accessibilityRole="button" accessibilityLabel="Șterge căutarea" hitSlop={9} onPress={clearSearch} style={styles.clearSearch}>
                    <MiniGlyph name="close" size={14} color={colors.ink} />
                  </Pressable>
                </SmoothPop>
              ) : null}
              {searchFocused || keyboardVisible ? (
                <SmoothPop fromScale={0.82}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Ascunde tastatura"
                    hitSlop={6}
                    onPress={() => {
                      Haptics.selection();
                      Keyboard.dismiss();
                    }}
                    style={({ pressed }) => [styles.dismissSearchChip, pressed && styles.actionPressed]}
                  >
                    <Text style={styles.dismissSearchText}>Gata</Text>
                  </Pressable>
                </SmoothPop>
              ) : null}
            </View>
          </View>

          <ComicTabBar
            compact
            options={tabOptions}
            value={filter}
            onChange={chooseFilter}
          />
        </Pressable>

        {topicCounts.length >= 2 ? (
          <View style={styles.topicStripWrap}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={[styles.topicStripContent, { paddingHorizontal: gutter }]}
            >
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected: effectiveTopic === null }}
                onPress={() => chooseTopic(null)}
                style={({ pressed }) => [styles.topicFilterPill, pressed && styles.actionPressed]}
              >
                <CachedSurface
                  borderRadius={radii.pill}
                  backgroundColor={effectiveTopic === null ? colors.violet : '#FFFFFF'}
                  shadow={effectiveTopic === null ? TOPIC_ACTIVE_SHADOW : LIQUID_SHADOWS.chipSurface}
                  borderWidth={1.1}
                  borderColor={effectiveTopic === null ? 'rgba(255, 255, 255, 0.34)' : '#FFFFFF'}
                  padTop={6}
                  padX={9}
                  padBottom={11}
                />
                <View collapsable={false} style={styles.topicFilterPillInner}>
                  <Text style={[styles.topicFilterText, effectiveTopic === null && styles.topicFilterTextActive]}>
                    Toate capitolele
                  </Text>
                </View>
              </Pressable>

              {topicCounts.map((item, index) => {
                const active = effectiveTopic?.toLocaleLowerCase('ro-RO') === item.topic.toLocaleLowerCase('ro-RO');
                const dotColor = TOPIC_DOT_TONES[index % TOPIC_DOT_TONES.length];
                return (
                  <Pressable
                    key={item.topic}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    onPress={() => chooseTopic(item.topic)}
                    style={({ pressed }) => [styles.topicFilterPill, styles.topicFilterPillChapter, pressed && styles.actionPressed]}
                  >
                    <CachedSurface
                      borderRadius={radii.pill}
                      backgroundColor={active ? colors.violet : '#FFFFFF'}
                      shadow={active ? TOPIC_ACTIVE_SHADOW : LIQUID_SHADOWS.chipSurface}
                      borderWidth={1.1}
                      borderColor={active ? 'rgba(255, 255, 255, 0.34)' : '#FFFFFF'}
                      padTop={6}
                      padX={9}
                      padBottom={11}
                    />
                    <View collapsable={false} style={styles.topicFilterPillInner}>
                      <View style={[styles.topicFilterDot, { backgroundColor: active ? colors.lime : dotColor }]} />
                      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={[styles.topicFilterText, active && styles.topicFilterTextActive]}>
                        {item.topic}
                      </Text>
                      <View collapsable={false} style={[styles.topicFilterCount, active && styles.topicFilterCountActive]}>
                        <Text style={[styles.topicFilterCountText, active && styles.topicFilterCountTextActive]}>
                          {item.count}
                        </Text>
                      </View>
                    </View>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        ) : null}

        {loadError ? (
          <InlineNotice
            tone="offline"
            compact
            message="Vezi copia salvată pe telefon."
            actionLabel="Reconectează"
            onAction={retrySubscription}
            style={[styles.syncNotice, { marginHorizontal: gutter }]}
          />
        ) : null}

        <Pressable
          accessible={false}
          onPress={Keyboard.dismiss}
          style={[styles.listHeading, { paddingHorizontal: gutter }]}
        >
          <View style={styles.listHeadingLeft}>
            <View collapsable={false} style={styles.miniMascotBadge}>
              <CachedSurface
                borderRadius={13}
                backgroundColor="#FFFFFF"
                shadow={LIQUID_SHADOWS.orbSurface}
                padTop={7}
                padX={9}
                padBottom={12}
              />
              <View style={styles.frontLayer}>
                <AppIcon name="notebook" size={26} />
              </View>
            </View>
            <View style={styles.listHeadingCopy}>
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78} style={styles.listEyebrow}>
                {shelfEyebrow}
              </Text>
              <Text style={styles.listTitle}>{resultLabel}</Text>
            </View>
          </View>
          <View style={styles.listHeadingRight}>
            {hasResettableFilter ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Resetează filtrele"
                hitSlop={6}
                onPress={() => {
                  Haptics.selection();
                  resetFilters();
                }}
                style={({ pressed }) => [styles.resetFilterPill, pressed && styles.actionPressed]}
              >
                <CachedSurface
                  borderRadius={radii.pill}
                  backgroundColor="#FFF4C8"
                  borderWidth={1}
                  borderColor="#FFE48E"
                  shadow={LIQUID_SHADOWS.orbGoldSurface}
                  padTop={4}
                  padX={6}
                  padBottom={7}
                />
                <View collapsable={false} style={styles.resetFilterInner}>
                  <Text style={styles.resetFilterText}>× Resetează</Text>
                </View>
              </Pressable>
            ) : null}
            <View collapsable={false} style={styles.visibleCountPill}>
              <CachedSurface
                borderRadius={radii.pill}
                backgroundColor="#F4EEFF"
                borderWidth={1}
                borderColor="#FFFFFF"
                shadow={LIQUID_SHADOWS.chipSurface}
                padTop={4}
                padX={6}
                padBottom={7}
              />
              <Text style={styles.visibleCount}>
                ★ {visibleNotes.length} {visibleNotes.length === 1 ? 'lecție' : 'lecții'}
              </Text>
            </View>
          </View>
        </Pressable>

        <View style={styles.listMotion}>
          <FlatList
            ref={listRef}
            data={renderedNotes}
            renderItem={renderLesson}
            keyExtractor={keyExtractor}
            ItemSeparatorComponent={LessonSeparator}
            ListEmptyComponent={renderedNotes.length === 0 ? (
              <StaggerCardSlot
                index={0}
                generation={generation}
                direction={direction}
                motionActive={motionActive}
                reducedMotion={reducedMotion}
              >
                <FilterEmpty
                  filter={filter}
                  query={normalizedQuery}
                  topic={effectiveTopic}
                  onReset={resetFilters}
                  onStart={startMode}
                />
              </StaggerCardSlot>
            ) : null}
            ListFooterComponent={<View style={styles.listFooter} />}
            keyboardDismissMode="on-drag"
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            removeClippedSubviews={false}
            initialNumToRender={3}
            maxToRenderPerBatch={3}
            windowSize={5}
            contentContainerStyle={[styles.listContent, { paddingHorizontal: gutter, paddingBottom: listBottomPadding }]}
          />
        </View>
      </View>
      )}

      {pendingRemoval ? (
        <RemoveFromNotebookModal
          visible={removeVisible && Boolean(pendingRemoval)}
          lessonTitle={pendingRemovalTitle}
          description="Lecția va fi eliminată din Caietul tău."
          removing={removing}
          error={removeError}
          onConfirm={() => void confirmRemoval()}
          onCancel={() => closeRemoval()}
          onAfterClose={handleRemovalClosed}
        />
      ) : null}
      </>
    );
  }

  return (
    <View style={styles.safe}>
      <ComicBackdrop />
      {sectionContent}
      <ActionToast
        toast={formulaToast}
        bottomOffset={embedded ? bottomClearance + 14 : Math.max(insets.bottom, 16) + 14}
        onDismiss={hideFormulaToast}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.canvas },
  fill: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  flex: { flex: 1, minHeight: 0 },

  // Full-bleed curved Amethyst / Berry canopy matching Home & Învață architecture
  canopy: {
    width: '100%',
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
    overflow: 'hidden',
    paddingBottom: 30,
    position: 'relative',
    zIndex: 2,
  },
  canopyGlowRight: {
    position: 'absolute',
    width: 210,
    height: 210,
    borderRadius: 105,
    top: -42,
    right: -46,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
  },
  canopyGlowAccent: {
    position: 'absolute',
    width: 190,
    height: 190,
    borderRadius: 95,
    bottom: -86,
    left: -38,
    backgroundColor: 'rgba(255, 196, 46, 0.16)',
  },
  canopyGlowGold: {
    backgroundColor: 'rgba(255, 212, 71, 0.2)',
  },
  canopyGlowPeach: {
    backgroundColor: 'rgba(255, 198, 128, 0.22)',
  },
  canopyOrbitArc: {
    position: 'absolute',
    width: 260,
    height: 260,
    borderRadius: 130,
    borderWidth: 1.2,
    borderColor: 'rgba(255, 255, 255, 0.1)',
    top: -110,
    right: -70,
  },
  canopyStar: {
    position: 'absolute',
    right: 78,
    bottom: 28,
    fontFamily: fonts.display,
    fontSize: 13,
    color: 'rgba(255, 196, 46, 0.38)',
  },
  canopyGlyph: {
    position: 'absolute',
    left: '48%',
    bottom: 16,
    fontFamily: fonts.display,
    fontSize: 30,
    color: 'rgba(255, 255, 255, 0.08)',
    transform: [{ rotate: '-10deg' }],
  },
  canopyInner: {
    maxWidth: 560,
    alignSelf: 'center',
  },
  canopyRow: {
    height: 60,
    paddingTop: 6,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  canopyBadgeWrap: {
    position: 'relative',
    flexShrink: 0,
  },
  frontLayer: {
    zIndex: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  canopyBadge: {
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
  canopyCopy: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
  },
  canopyTitle: {
    fontFamily: fonts.display,
    color: colors.paper,
    fontSize: 22.5,
    lineHeight: 26,
    letterSpacing: -0.3,
    textShadowColor: 'rgba(24, 6, 68, 0.28)',
    textShadowOffset: { width: 0, height: 1.5 },
    textShadowRadius: 3,
  },
  canopyTitleAccent: {
    color: colors.lime,
  },
  canopyEyebrowRow: {
    marginTop: 2,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5.5,
  },
  canopyEyebrowDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.lime,
    flexShrink: 0,
  },
  canopyEyebrow: {
    fontFamily: fonts.bodyBold,
    color: 'rgba(246, 240, 255, 0.92)',
    fontSize: 10,
    letterSpacing: 0.75,
    lineHeight: 13,
    includeFontPadding: false,
  },

  // Solid-white 3D section switcher straddling the curved canopy arch
  sectionSwitchRow: {
    marginTop: -21,
    paddingBottom: 8,
    zIndex: 5,
    alignItems: 'center',
  },
  sectionSwitchInner: {
    maxWidth: 560,
  },

  mistakesHeaderCtaWrap: {
    marginBottom: 14,
    gap: 6,
  },
  mistakesHeaderSub: {
    fontFamily: fonts.bodyMedium,
    color: colors.inkSoft,
    fontSize: 12,
    lineHeight: 16,
    textAlign: 'center',
  },
  mistakesSingleHintBar: {
    marginBottom: 12,
    paddingHorizontal: 13,
    paddingVertical: 10,
    borderRadius: 16,
    borderWidth: 1.2,
    borderColor: '#FFD6C9',
    backgroundColor: '#FFF7F4',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  mistakesSingleDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: colors.peach,
    flexShrink: 0,
  },
  mistakesSingleHintText: {
    flex: 1,
    fontFamily: fonts.bodyBold,
    color: colors.inkSoft,
    fontSize: 12,
    lineHeight: 16.5,
  },
  controls: { paddingTop: 2, gap: 9 },

  topicStripWrap: { marginTop: 6 },
  topicStripContent: { gap: 8, paddingTop: 6, paddingBottom: 11, alignItems: 'center' },
  topicFilterPill: {
    minHeight: 34,
    borderRadius: radii.pill,
    justifyContent: 'center',
    position: 'relative',
  },
  topicFilterPillChapter: {
    maxWidth: 215,
  },
  topicFilterPillInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 5,
    zIndex: 2,
  },
  topicFilterDot: {
    width: 6.5,
    height: 6.5,
    borderRadius: 4,
    flexShrink: 0,
  },
  topicFilterText: {
    flexShrink: 1,
    fontFamily: fonts.bodyBold,
    color: colors.inkSoft,
    fontSize: 11.5,
    lineHeight: 15,
    includeFontPadding: false,
  },
  topicFilterTextActive: {
    color: colors.paper,
  },
  topicFilterCount: {
    minWidth: 18,
    minHeight: 18,
    paddingHorizontal: 5,
    borderRadius: radii.pill,
    backgroundColor: colors.violetSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topicFilterCountActive: {
    backgroundColor: colors.lime,
  },
  topicFilterCountText: {
    fontFamily: fonts.bodyBold,
    color: colors.violetDeep,
    fontSize: 10,
    lineHeight: 13,
    includeFontPadding: false,
  },
  topicFilterCountTextActive: {
    color: colors.ink,
  },

  searchBoxWrap: {
    position: 'relative',
  },
  searchBox: {
    height: 46,
    borderWidth: 1,
    borderColor: '#E4DFF2',
    borderRadius: radii.pill,
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    gap: 8,
    overflow: 'hidden',
    position: 'relative',
    zIndex: 1,
  },
  searchBoxFocused: { borderColor: colors.violet },
  searchInput: { flex: 1, height: 42, paddingVertical: 0, fontFamily: fonts.bodyMedium, color: colors.ink, fontSize: 13.5, zIndex: 2 },
  searchPlaceholderTouch: { flex: 1, height: 42, justifyContent: 'center', zIndex: 2 },
  searchPlaceholderText: { fontFamily: fonts.bodyMedium, color: colors.inkMuted, fontSize: 13.5 },
  clearSearch: {
    width: 26,
    height: 26,
    borderRadius: radii.pill,
    backgroundColor: colors.violetSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dismissSearchChip: {
    minHeight: 28,
    paddingHorizontal: 10,
    borderRadius: radii.pill,
    backgroundColor: colors.violet,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  dismissSearchText: {
    fontFamily: fonts.bodyBold,
    color: colors.paper,
    fontSize: 11.5,
    includeFontPadding: false,
  },

  syncNotice: {
    marginTop: 8,
  },

  listHeading: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingTop: 6,
    paddingBottom: 2,
  },
  listHeadingLeft: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10 },
  miniMascotBadge: {
    width: 38,
    height: 38,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  listHeadingCopy: { flex: 1, minWidth: 0 },
  listEyebrow: { ...typography.kicker, fontSize: 10, lineHeight: 13, color: colors.violetDeep },
  listTitle: { fontFamily: fonts.display, color: colors.ink, fontSize: 18.5, lineHeight: 22, marginTop: 1 },
  listHeadingRight: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  resetFilterPill: {
    minHeight: 28,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  resetFilterInner: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
  resetFilterText: {
    fontFamily: fonts.bodyBold,
    color: colors.ink,
    fontSize: 11,
    lineHeight: 15,
    includeFontPadding: false,
  },
  visibleCountPill: {
    minHeight: 28,
    paddingHorizontal: 11,
    paddingVertical: 4,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  visibleCount: {
    fontFamily: fonts.bodyBold,
    color: colors.violetDeep,
    fontSize: 11.5,
    lineHeight: 15,
    paddingHorizontal: 1,
    includeFontPadding: false,
    zIndex: 2,
  },

  listMotion: { flex: 1, minHeight: 0 },
  listContent: { flexGrow: 1, paddingTop: 6 },
  lessonSeparator: { height: 11 },

  lessonRowWrap: { position: 'relative' },
  lessonCard: {
    overflow: 'hidden',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: '#E4DFF2',
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    position: 'relative',
    zIndex: 1,
  },
  lessonRail: {
    width: 4.5,
    alignSelf: 'stretch',
    zIndex: 2,
  },
  lessonBody: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 14,
    paddingTop: 13,
    paddingBottom: 11,
    zIndex: 2,
  },
  lessonMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  metaLeft: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  metaDot: { width: 7, height: 7, borderRadius: 4 },
  metaKindText: {
    fontFamily: fonts.bodyBold,
    fontSize: 11,
    lineHeight: 14,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    color: colors.inkSoft,
    includeFontPadding: false,
  },
  verdictBadge: {
    flexShrink: 0,
    minHeight: 21,
    borderRadius: radii.pill,
    paddingHorizontal: 8,
    paddingVertical: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  verdictText: {
    fontFamily: fonts.bodyBold,
    fontSize: 10,
    lineHeight: 14,
    includeFontPadding: false,
  },
  newDot: {
    flexShrink: 0,
    minHeight: 20,
    borderRadius: radii.pill,
    backgroundColor: colors.lime,
    paddingHorizontal: 7,
    paddingVertical: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  newDotText: {
    fontFamily: fonts.bodyBold,
    color: colors.ink,
    fontSize: 9.5,
    lineHeight: 13,
    letterSpacing: 0.3,
    includeFontPadding: false,
  },
  timeText: {
    fontFamily: fonts.bodyMedium,
    color: colors.inkMuted,
    fontSize: 11,
    lineHeight: 14,
    includeFontPadding: false,
  },

  problemIdentity: {
    marginTop: 7,
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 18,
    lineHeight: 22.5,
  },

  formulaStage: {
    marginTop: 9,
    minHeight: 44,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: 'rgba(124, 60, 255, 0.10)',
    backgroundColor: '#F7F3FF',
    paddingHorizontal: 13,
    paddingVertical: 10,
    justifyContent: 'center',
  },
  snippetBox: {
    marginTop: 8,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(124, 60, 255, 0.08)',
    backgroundColor: '#F8F4FF',
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  snippetText: {
    fontFamily: fonts.bodyMedium,
    color: colors.ink,
    fontSize: 13,
    lineHeight: 17.5,
  },

  answerStrip: {
    marginTop: 8,
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 14,
    borderWidth: 1,
  },
  answerStripMath: {
    minHeight: 42,
    paddingVertical: 8,
  },
  answerStarBadge: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  answerStarBadgeText: {
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 11,
    lineHeight: 13,
    includeFontPadding: false,
  },
  answerMathInner: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
  },
  answerMorePill: {
    flexShrink: 0,
    minWidth: 28,
    height: 22,
    paddingHorizontal: 7,
    borderRadius: radii.pill,
    borderWidth: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.78)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  answerMoreText: {
    fontFamily: fonts.bodyBold,
    fontSize: 10.5,
    lineHeight: 13,
    includeFontPadding: false,
  },
  answerPreviewText: {
    flex: 1,
    minWidth: 0,
    fontFamily: fonts.bodyBold,
    fontSize: 12.5,
    lineHeight: 16,
    includeFontPadding: false,
  },

  lessonFooter: {
    marginTop: 10,
    paddingTop: 9,
    borderTopWidth: 1,
    borderTopColor: 'rgba(124, 60, 255, 0.07)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  footerMetaText: {
    flex: 1,
    minWidth: 0,
    fontFamily: fonts.bodyBold,
    color: colors.inkMuted,
    fontSize: 11.5,
    lineHeight: 15,
  },
  quickActions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  summaryAction: {
    height: 32,
    borderRadius: radii.pill,
    paddingHorizontal: 11,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  summaryActionNarrow: {
    paddingHorizontal: 9,
  },
  summaryActionText: {
    fontFamily: fonts.bodyBold,
    color: colors.ink,
    fontSize: 11.5,
    lineHeight: 15,
    includeFontPadding: false,
    zIndex: 2,
  },
  shareIconAction: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  shareIconGlyph: {
    fontFamily: fonts.display,
    color: colors.violetDeep,
    fontSize: 14,
    lineHeight: 17,
    includeFontPadding: false,
    zIndex: 2,
  },
  removeIconAction: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },

  loadingState: { flex: 1, minHeight: 0, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28, paddingBottom: 34 },
  stateChip: { marginTop: 12 },
  notebookProgress: { minHeight: 54, alignItems: 'center', justifyContent: 'center' },
  loadingTitle: { marginTop: 8, fontFamily: fonts.display, color: colors.ink, fontSize: 23, lineHeight: 28, textAlign: 'center' },
  notebookLoader: { marginTop: 16 },

  fullState: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24, paddingTop: 14, paddingBottom: 32 },
  emptyMascotStage: { width: 168, height: 158, alignItems: 'center', justifyContent: 'center', marginBottom: 10, position: 'relative' },
  emptyCopyWrap: { alignItems: 'center' },
  fullStateTitle: { marginTop: 12, fontFamily: fonts.display, color: colors.ink, fontSize: 24, lineHeight: 28, textAlign: 'center' },
  fullStateText: { maxWidth: 320, marginTop: 6, fontFamily: fonts.body, color: colors.inkSoft, fontSize: 13.5, lineHeight: 20, textAlign: 'center' },
  emptyActions: { width: '100%', maxWidth: 340, marginTop: 22, gap: 6 },
  secondaryEmptyWrap: { alignSelf: 'center' },
  secondaryEmptyAction: { minHeight: 44, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center' },
  secondaryEmptyText: { fontFamily: fonts.bodyBold, color: colors.violetDeep, fontSize: 13 },

  filterEmpty: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18, paddingTop: 28, paddingBottom: 24 },
  filterEmptyBadge: {
    width: 102,
    height: 102,
    borderRadius: 51,
    backgroundColor: 'rgba(124, 60, 255, 0.09)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterEmptyOwl: { width: 86, height: 86 },
  filterEmptyTitle: { marginTop: 12, fontFamily: fonts.displaySemi, color: colors.ink, fontSize: 20, lineHeight: 24, textAlign: 'center' },
  filterEmptyText: { maxWidth: 300, marginTop: 6, fontFamily: fonts.body, color: colors.inkSoft, fontSize: 13, lineHeight: 19, textAlign: 'center' },
  filterEmptyActionWrap: { marginTop: 16 },
  filterEmptyActionShadow: { display: 'none' },
  filterEmptyAction: {
    minHeight: 44,
    paddingHorizontal: 22,
    borderRadius: radii.pill,
    backgroundColor: colors.lime,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterEmptyActionPressed: { transform: [{ scale: 0.96 }] },
  filterEmptyActionText: { fontFamily: fonts.bodyBold, color: colors.ink, fontSize: 13 },

  listFooter: { height: 10 },
  actionPressed: { opacity: 0.72 },
});
