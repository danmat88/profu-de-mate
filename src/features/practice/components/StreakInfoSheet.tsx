import { memo, useMemo, useRef } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useTodayDateKey } from '../../../shared/hooks/useTodayDateKey';
import * as Haptics from '../../../shared/services/haptics';
import { colors, fonts, radii } from '../../../shared/theme';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { ComicBottomSheet } from '../../../shared/ui/ComicBottomSheet';
import { ComicButton } from '../../../shared/ui/ComicButton';
import { LiquidProgressBar } from '../../../shared/ui/LiquidProgressBar';
import { MiniGlyph } from '../../../shared/ui/MiniGlyph';
import { Text } from '../../../shared/ui/Typography';
import {
  getActiveStreakDays,
  getDailyXp,
  getTotalStudyActivities,
  isDailyGoalReachedToday,
  isStreakCompletedToday,
  type PracticeState,
} from '../services/practiceStorage';
import {
  buildWeeklyStreakCalendar,
  computeStreakMilestoneProgress,
  DAILY_STREAK_IGNITION_XP,
  DAILY_XP_GOAL,
  MAX_STREAK_SHIELDS,
} from '../utils/practiceEngine';

type Props = {
  visible: boolean;
  practiceState: PracticeState;
  onClose: () => void;
  onStartQuickPractice?: () => void;
};

function ShieldGlyph({ size = 14, color = '#0A7B93', filled = false }: { size?: number; color?: string; filled?: boolean }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 20 20" fill="none">
      <Path
        d="M10 2.2 16.5 4.8v4.6c0 4.1-2.8 7.5-6.5 8.8-3.7-1.3-6.5-4.7-6.5-8.8V4.8L10 2.2Z"
        fill={filled ? color : 'none'}
        stroke={color}
        strokeWidth={1.9}
        strokeLinejoin="round"
      />
      {filled ? (
        <Path
          d="M7.4 10.1 9.2 11.9 13 8.1"
          stroke="#FFFFFF"
          strokeWidth={1.9}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ) : null}
    </Svg>
  );
}

/**
 * Interactive Serie 2.0 modal displaying the daily 30 XP goal, Streak Shield
 * bank, Monday-Sunday calendar with shielded days, permanent trophy milestones,
 * and honest cross-activity study counters.
 */
export const StreakInfoSheet = memo(function StreakInfoSheet({
  visible,
  practiceState,
  onClose,
  onStartQuickPractice,
}: Props) {
  const { todayKey, isEvening } = useTodayDateKey();
  const activeStreak = getActiveStreakDays(practiceState, todayKey);
  const doneToday = isStreakCompletedToday(practiceState, todayKey);
  const dailyXp = getDailyXp(practiceState, todayKey);
  const goalReached = isDailyGoalReachedToday(practiceState, todayKey);
  const bestStreak = Math.max(practiceState.bestStreakDays, activeStreak);
  const shieldsAvailable = practiceState.shieldsAvailable;
  const totalActivities = getTotalStudyActivities(practiceState);
  const xpToIgnite = Math.max(0, DAILY_STREAK_IGNITION_XP - dailyXp);
  const xpToGoal = Math.max(0, DAILY_XP_GOAL - dailyXp);
  const dailyProgressRatio = Math.min(1, dailyXp / DAILY_XP_GOAL);
  const isEveningAtRisk = isEvening && activeStreak > 0 && !doneToday;

  const milestoneProgress = useMemo(
    () => computeStreakMilestoneProgress(activeStreak, bestStreak),
    [activeStreak, bestStreak],
  );
  const weekDays = useMemo(
    () => buildWeeklyStreakCalendar(
      practiceState.activeDateKeys,
      practiceState.lastPracticeDateKey,
      practiceState.streakDays,
      new Date(),
      practiceState.shieldedDateKeys,
    ),
    // todayKey ensures the week strip refreshes cleanly when the date rolls over at midnight.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      practiceState.activeDateKeys,
      practiceState.lastPracticeDateKey,
      practiceState.streakDays,
      practiceState.shieldedDateKeys,
      todayKey,
    ],
  );
  const activeThisWeek = useMemo(
    () => weekDays.filter((day) => day.completed).length,
    [weekDays],
  );
  const hasShieldedThisWeek = useMemo(
    () => weekDays.some((day) => day.shielded),
    [weekDays],
  );

  const headline = activeStreak > 0
    ? `${activeStreak} ${activeStreak === 1 ? 'zi' : 'zile'} la rând`
    : 'Începe seria de azi';

  const statusTitle = goalReached
    ? 'Obiectivul zilnic e complet! ★'
    : doneToday
      ? 'Seria de azi este aprinsă!'
      : isEveningAtRisk
        ? 'Nu pierde seria în seara asta!'
        : 'Azi nu ai aprins încă seria';

  const statusSubtitle = goalReached
    ? 'Bravo! Ai atins cei 30 XP pe azi. Revino și mâine ca să crești seria și să câștigi scuturi.'
    : doneToday
      ? `Mai ai ${xpToGoal} XP până la obiectivul complet de ${DAILY_XP_GOAL} XP pe azi.`
      : `Mai ai ${xpToIgnite} XP ca să aprinzi ziua (1 problemă AI, 2 exerciții la practică sau 3 formule noi).`;

  const pendingStartPracticeRef = useRef(false);

  return (
    <ComicBottomSheet
      visible={visible}
      onClose={onClose}
      onAfterClose={() => {
        if (pendingStartPracticeRef.current) {
          pendingStartPracticeRef.current = false;
          onStartQuickPractice?.();
        }
      }}
      maxHeight="86%"
    >
      <View style={styles.header}>
        <View style={[styles.flameBadge, doneToday && styles.flameBadgeLit]}>
          <AppIcon name="streak" size={28} />
        </View>
        <View style={styles.headerCopy}>
          <Text style={styles.eyebrow}>SERIA TA ZILNICĂ</Text>
          <Text style={styles.title}>{headline}</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Închide fereastra"
          hitSlop={8}
          onPress={() => {
            Haptics.selection();
            onClose();
          }}
          style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}
        >
          <MiniGlyph name="close" size={16} color={colors.ink} />
        </Pressable>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        style={styles.scroll}
        contentContainerStyle={styles.body}
      >
        <View
          style={[
            styles.dailyCard,
            goalReached
              ? styles.dailyCardGoal
              : doneToday
                ? styles.dailyCardLit
                : isEveningAtRisk
                  ? styles.dailyCardUrgent
                  : styles.dailyCardTodo,
          ]}
        >
          <View style={styles.dailyHeaderRow}>
            <View
              style={[
                styles.statusDot,
                goalReached || doneToday ? styles.statusDotDone : styles.statusDotTodo,
              ]}
            >
              <MiniGlyph
                name={doneToday ? 'check' : 'spark'}
                size={13}
                color={doneToday ? colors.ink : colors.peachDeep}
              />
            </View>
            <View style={styles.statusCopy}>
              <Text style={styles.statusTitle}>{statusTitle}</Text>
              <Text style={styles.statusSubtitle}>{statusSubtitle}</Text>
            </View>
          </View>

          <View style={styles.xpMeterWrap}>
            <View style={styles.xpMeterHeader}>
              <Text style={styles.xpKicker}>OBIECTIV ZILNIC</Text>
              <Text style={styles.xpCount}>
                {dailyXp} / {DAILY_XP_GOAL} XP
              </Text>
            </View>
            <LiquidProgressBar
              progress={Math.max(dailyProgressRatio, dailyXp > 0 ? 0.08 : 0.04)}
              tone={goalReached || doneToday ? 'lime' : 'studio'}
              height={9}
              active={visible}
            />
            <View style={styles.xpScaleRow}>
              <Text style={styles.xpScaleLabel}>0 XP</Text>
              <Text style={[styles.xpScaleLabel, doneToday && styles.xpScaleDone]}>
                {DAILY_STREAK_IGNITION_XP} XP · Aprinde seria {doneToday ? '✓' : ''}
              </Text>
              <Text style={[styles.xpScaleLabel, goalReached && styles.xpScaleDone]}>
                {DAILY_XP_GOAL} XP ★
              </Text>
            </View>
          </View>
        </View>

        <View style={styles.shieldCard}>
          <View style={styles.shieldTopRow}>
            <View style={styles.shieldIconWrap}>
              <ShieldGlyph size={18} color="#0A7B93" filled={shieldsAvailable > 0} />
            </View>
            <View style={styles.shieldCopy}>
              <View style={styles.shieldHeaderLine}>
                <Text style={styles.shieldKicker}>SCUTURI DE SERIE</Text>
                <View style={styles.shieldSlotsRow}>
                  {Array.from({ length: MAX_STREAK_SHIELDS }, (_, index) => {
                    const activeSlot = index < shieldsAvailable;
                    return (
                      <View
                        key={index}
                        style={[styles.shieldSlot, activeSlot && styles.shieldSlotActive]}
                      >
                        <ShieldGlyph
                          size={12}
                          color={activeSlot ? '#0A7B93' : '#94A3B8'}
                          filled={activeSlot}
                        />
                      </View>
                    );
                  })}
                  <Text style={styles.shieldCount}>
                    {shieldsAvailable}/{MAX_STREAK_SHIELDS}
                  </Text>
                </View>
              </View>
              <Text style={styles.shieldHint}>
                {shieldsAvailable > 0
                  ? 'Protejează automat seria dacă lipsești o zi. Primești +1 scut la 3 zile și la fiecare 7 zile la rând.'
                  : 'Ajungi la 3 zile la rând (apoi din 7 în 7 zile) și primești un scut care îți salvează automat o zi lipsă.'}
              </Text>
            </View>
          </View>
        </View>

        <View style={styles.weekCard}>
          <View style={styles.weekHeader}>
            <Text style={styles.weekKicker}>SĂPTĂMÂNA ACEASTA</Text>
            <Text style={styles.weekCount}>{activeThisWeek} / 7 zile</Text>
          </View>
          <View style={styles.weekRow}>
            {weekDays.map((day) => (
              <View
                key={day.key}
                accessibilityLabel={`${day.fullLabel}: ${
                  day.completed
                    ? 'completat'
                    : day.shielded
                      ? 'protejat cu scut'
                      : day.isToday
                        ? 'azi'
                        : 'inactiv'
                }`}
                style={styles.dayCol}
              >
                <View
                  style={[
                    styles.dayCircle,
                    day.completed && styles.dayCircleDone,
                    day.shielded && styles.dayCircleShielded,
                    day.isToday && !day.completed && styles.dayCircleToday,
                    day.isFuture && styles.dayCircleFuture,
                  ]}
                >
                  {day.completed ? (
                    <MiniGlyph name="check" size={14} color={colors.ink} />
                  ) : day.shielded ? (
                    <ShieldGlyph size={15} color="#0A7B93" filled />
                  ) : day.isToday ? (
                    <View style={styles.todayInnerDot} />
                  ) : null}
                </View>
                <Text
                  style={[
                    styles.dayLabel,
                    day.isToday && styles.dayLabelToday,
                    day.completed && styles.dayLabelDone,
                    day.shielded && styles.dayLabelShielded,
                  ]}
                >
                  {day.shortLabel}
                </Text>
              </View>
            ))}
          </View>
          {hasShieldedThisWeek ? (
            <View style={styles.shieldLegend}>
              <ShieldGlyph size={12} color="#0A7B93" filled />
              <Text style={styles.shieldLegendText}>Zi protejată automat cu Scut de serie</Text>
            </View>
          ) : null}
        </View>

        <View style={styles.milestoneCard}>
          <View style={styles.weekHeader}>
            <Text style={styles.weekKicker}>TROFEE PERMANENTE</Text>
            <Text style={styles.weekCount}>
              {milestoneProgress.unlockedCount} / {milestoneProgress.milestones.length} câștigate
            </Text>
          </View>
          <Text style={styles.milestoneHint}>
            {milestoneProgress.nextMilestone
              ? `Mai ai ${milestoneProgress.daysRemaining} ${milestoneProgress.daysRemaining === 1 ? 'zi' : 'zile'} până la trofeul „${milestoneProgress.nextMilestone.title}”. Trofeele câștigate rămân ale tale pentru totdeauna.`
              : 'Ai deblocat toate trofeele de constanță — ritm de campion!'}
          </Text>
          <LiquidProgressBar
            progress={milestoneProgress.progressRatio}
            tone={milestoneProgress.nextMilestone ? 'studio' : 'lime'}
            height={8}
            active={visible}
          />
          <View style={styles.milestoneGrid}>
            {milestoneProgress.milestones.map((tier) => (
              <View
                key={tier.days}
                accessibilityLabel={`${tier.title} (${tier.days} zile): ${tier.unlocked ? 'câștigat permanent' : tier.isNextTarget ? 'următorul trofeu' : 'blocat'}`}
                style={styles.milestoneCol}
              >
                <View
                  style={[
                    styles.milestoneBadge,
                    tier.unlocked && styles.milestoneBadgeUnlocked,
                    tier.isNextTarget && !tier.unlocked && styles.milestoneBadgeTarget,
                  ]}
                >
                  {tier.unlocked ? (
                    <Text accessible={false} style={styles.milestoneStar}>★</Text>
                  ) : null}
                  <Text
                    style={[
                      styles.milestoneDays,
                      tier.unlocked && styles.milestoneDaysUnlocked,
                      tier.isNextTarget && !tier.unlocked && styles.milestoneDaysTarget,
                    ]}
                  >
                    {tier.shortLabel}
                  </Text>
                </View>
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.76}
                  style={[
                    styles.milestoneCaption,
                    tier.unlocked && styles.milestoneCaptionUnlocked,
                    tier.isNextTarget && !tier.unlocked && styles.milestoneCaptionTarget,
                  ]}
                >
                  {tier.caption}
                </Text>
              </View>
            ))}
          </View>
        </View>

        <View style={styles.statsRow}>
          <View style={styles.statTile}>
            <Text style={styles.statEyebrow}>RECORD PERSONAL</Text>
            <Text style={styles.statValue}>
              {bestStreak} {bestStreak === 1 ? 'zi' : 'zile'}
            </Text>
          </View>
          <View style={styles.statTile}>
            <Text style={styles.statEyebrow}>ACTIVITĂȚI FINALIZATE</Text>
            <Text style={styles.statValue}>{totalActivities}</Text>
          </View>
        </View>

        <View style={styles.whyCard}>
          <Text style={styles.whyTitle}>Cum strângi rapid cei 30 XP zilnici?</Text>
          <Text style={styles.whyText}>
            Problemă AI (poză sau scris): +15 XP · Răspuns corect la practică: +10 XP · Simulare EN/BAC: +20–30 XP · Formulă nouă studiată: +5 XP. La 15 XP seria se aprinde imediat!
          </Text>
        </View>
      </ScrollView>

      <View style={styles.footer}>
        {!doneToday && onStartQuickPractice ? (
          <ComicButton
            compact
            title="Aprinde seria · Test fulger"
            icon="practice"
            tone="lime"
            onPress={() => {
              pendingStartPracticeRef.current = true;
              onClose();
            }}
          />
        ) : !goalReached && onStartQuickPractice ? (
          <ComicButton
            compact
            title={`Completează cei ${DAILY_XP_GOAL} XP`}
            icon="practice"
            tone="lime"
            onPress={() => {
              pendingStartPracticeRef.current = true;
              onClose();
            }}
          />
        ) : (
          <ComicButton
            compact
            title={doneToday ? 'Super · Ne vedem și mâine ★' : 'Am înțeles'}
            tone={doneToday ? 'lime' : 'violet'}
            onPress={onClose}
          />
        )}
      </View>
    </ComicBottomSheet>
  );
});

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 12,
    flexShrink: 0,
    zIndex: 2,
  },
  flameBadge: {
    width: 44,
    height: 44,
    borderRadius: 15,
    borderWidth: 1.2,
    borderColor: '#FFE58A',
    backgroundColor: colors.goldSoft,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  flameBadgeLit: {
    backgroundColor: '#F3FFD0',
    borderColor: '#BBE635',
  },
  headerCopy: { flex: 1, minWidth: 0 },
  eyebrow: {
    fontFamily: fonts.bodyBold,
    fontSize: 10,
    letterSpacing: 0.85,
    color: colors.violetDeep,
  },
  title: {
    marginTop: 1,
    fontFamily: fonts.display,
    fontSize: 21,
    lineHeight: 25,
    color: colors.ink,
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1.2,
    borderColor: '#E5DCFF',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  scroll: {
    flexShrink: 1,
    zIndex: 2,
  },
  body: {
    gap: 11,
    paddingBottom: 14,
  },

  dailyCard: {
    borderRadius: 20,
    borderWidth: 1.2,
    padding: 13,
    gap: 11,
  },
  dailyCardGoal: {
    backgroundColor: '#F3FFD0',
    borderColor: '#C2E852',
  },
  dailyCardLit: {
    backgroundColor: '#F7FFE4',
    borderColor: '#D4EE82',
  },
  dailyCardUrgent: {
    backgroundColor: '#FFF5E0',
    borderColor: '#FFD170',
  },
  dailyCardTodo: {
    backgroundColor: '#FFF5F0',
    borderColor: '#FFD6C4',
  },
  dailyHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  statusDot: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  statusDotDone: { backgroundColor: colors.lime },
  statusDotTodo: { backgroundColor: colors.peachSoft },
  statusCopy: { flex: 1, minWidth: 0, gap: 2 },
  statusTitle: {
    fontFamily: fonts.display,
    fontSize: 15,
    lineHeight: 19,
    color: colors.ink,
  },
  statusSubtitle: {
    fontFamily: fonts.bodyMedium,
    fontSize: 12.2,
    lineHeight: 17,
    color: colors.inkSoft,
  },
  xpMeterWrap: {
    gap: 5,
  },
  xpMeterHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  xpKicker: {
    fontFamily: fonts.bodyBold,
    fontSize: 10,
    letterSpacing: 0.75,
    color: colors.violetDeep,
  },
  xpCount: {
    fontFamily: fonts.display,
    fontSize: 13,
    color: colors.ink,
  },
  xpScaleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  xpScaleLabel: {
    fontFamily: fonts.bodyBold,
    fontSize: 10,
    color: colors.inkMuted,
  },
  xpScaleDone: {
    color: colors.violetDeep,
  },

  shieldCard: {
    borderRadius: 20,
    borderWidth: 1.2,
    borderColor: '#C5EEFA',
    backgroundColor: '#F3FCFF',
    padding: 13,
  },
  shieldTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  shieldIconWrap: {
    width: 34,
    height: 34,
    borderRadius: 12,
    backgroundColor: '#DFF7FE',
    borderWidth: 1.1,
    borderColor: '#9CE3F7',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  shieldCopy: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  shieldHeaderLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  shieldKicker: {
    fontFamily: fonts.bodyBold,
    fontSize: 10.5,
    letterSpacing: 0.75,
    color: '#0A7B93',
  },
  shieldSlotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  shieldSlot: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#FFFFFF',
    borderWidth: 1.1,
    borderColor: '#D6E8F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  shieldSlotActive: {
    backgroundColor: '#DFF7FE',
    borderColor: '#5ED2EE',
  },
  shieldCount: {
    fontFamily: fonts.display,
    fontSize: 12.5,
    color: '#0A7B93',
    marginLeft: 2,
  },
  shieldHint: {
    fontFamily: fonts.bodyMedium,
    fontSize: 12,
    lineHeight: 16.8,
    color: colors.inkSoft,
  },

  weekCard: {
    borderRadius: 20,
    borderWidth: 1.2,
    borderColor: '#E8DFFA',
    backgroundColor: '#FFFFFF',
    padding: 14,
    gap: 11,
  },
  weekHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  weekKicker: {
    fontFamily: fonts.bodyBold,
    fontSize: 10.5,
    letterSpacing: 0.75,
    color: colors.violetDeep,
  },
  weekCount: {
    fontFamily: fonts.bodyBold,
    fontSize: 12,
    color: colors.inkSoft,
  },
  weekRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 4,
  },
  dayCol: {
    flex: 1,
    alignItems: 'center',
    gap: 6,
  },
  dayCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1.4,
    borderColor: '#E6DEFA',
    backgroundColor: '#F8F5FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayCircleDone: {
    backgroundColor: colors.lime,
    borderColor: '#98C40E',
  },
  dayCircleShielded: {
    backgroundColor: '#DFF7FE',
    borderColor: '#48C9E8',
  },
  dayCircleToday: {
    borderWidth: 2,
    borderColor: colors.violet,
    backgroundColor: colors.violetSoft,
  },
  dayCircleFuture: {
    opacity: 0.52,
  },
  todayInnerDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.violet,
  },
  dayLabel: {
    fontFamily: fonts.bodyBold,
    fontSize: 11,
    color: colors.inkMuted,
  },
  dayLabelToday: {
    color: colors.violetDeep,
  },
  dayLabelDone: {
    color: colors.ink,
  },
  dayLabelShielded: {
    color: '#0A7B93',
  },
  shieldLegend: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingTop: 2,
  },
  shieldLegendText: {
    fontFamily: fonts.bodyBold,
    fontSize: 11,
    color: '#0A7B93',
  },

  milestoneCard: {
    borderRadius: 20,
    borderWidth: 1.2,
    borderColor: '#E4D8FA',
    backgroundColor: '#FFFFFF',
    padding: 14,
    gap: 10,
  },
  milestoneHint: {
    fontFamily: fonts.bodyMedium,
    fontSize: 12.2,
    lineHeight: 17,
    color: colors.inkSoft,
  },
  milestoneGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 8,
    columnGap: 6,
    marginTop: 2,
  },
  milestoneCol: {
    width: '31%',
    alignItems: 'center',
    gap: 3,
  },
  milestoneBadge: {
    width: '100%',
    minHeight: 32,
    paddingHorizontal: 6,
    borderRadius: radii.pill,
    borderWidth: 1.2,
    borderColor: '#E6DEFA',
    backgroundColor: '#F8F5FF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  milestoneBadgeUnlocked: {
    backgroundColor: '#FFF2B8',
    borderColor: '#E8B218',
  },
  milestoneBadgeTarget: {
    borderWidth: 1.8,
    borderColor: colors.violet,
    backgroundColor: colors.violetSoft,
  },
  milestoneStar: {
    fontFamily: fonts.display,
    fontSize: 11,
    color: '#9C6200',
    includeFontPadding: false,
  },
  milestoneDays: {
    fontFamily: fonts.bodyBold,
    fontSize: 11.5,
    color: colors.inkMuted,
    includeFontPadding: false,
  },
  milestoneDaysUnlocked: {
    color: colors.ink,
  },
  milestoneDaysTarget: {
    color: colors.violetDeep,
  },
  milestoneCaption: {
    fontFamily: fonts.bodyBold,
    fontSize: 10,
    color: colors.inkMuted,
  },
  milestoneCaptionUnlocked: {
    color: colors.ink,
  },
  milestoneCaptionTarget: {
    color: colors.violetDeep,
  },

  statsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  statTile: {
    flex: 1,
    borderRadius: 18,
    borderWidth: 1.2,
    borderColor: '#E8DFFA',
    backgroundColor: '#FFFFFF',
    padding: 12,
    gap: 3,
  },
  statEyebrow: {
    fontFamily: fonts.bodyBold,
    fontSize: 9.5,
    letterSpacing: 0.7,
    color: colors.inkMuted,
  },
  statValue: {
    fontFamily: fonts.display,
    fontSize: 19,
    lineHeight: 23,
    color: colors.ink,
  },

  whyCard: {
    borderRadius: 18,
    borderWidth: 1.2,
    borderColor: '#EBE3FA',
    backgroundColor: '#FAF7FF',
    padding: 13,
    gap: 4,
  },
  whyTitle: {
    fontFamily: fonts.display,
    fontSize: 14.5,
    lineHeight: 19,
    color: colors.violetDeep,
  },
  whyText: {
    fontFamily: fonts.bodyMedium,
    fontSize: 12.6,
    lineHeight: 18,
    color: colors.inkSoft,
  },
  footer: {
    paddingTop: 6,
    flexShrink: 0,
    zIndex: 2,
  },
  pressed: { opacity: 0.76 },
});
