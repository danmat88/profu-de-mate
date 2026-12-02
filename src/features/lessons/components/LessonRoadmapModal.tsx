import { LinearGradient } from 'expo-linear-gradient';
import { useCallback, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import * as Haptics from '../../../shared/services/haptics';
import { colors, fonts, typography } from '../../../shared/theme';
import type { MathAnalysis } from '../../../shared/types';
import { AppIcon } from '../../../shared/ui/AppIcon';
import {
  CachedInsetRelief,
  CachedOutsetShadow,
  CachedSurface,
  LIQUID_SHADOWS,
} from '../../../shared/ui/CachedRelief';
import { ComicBottomSheet } from '../../../shared/ui/ComicBottomSheet';
import { IconButton } from '../../../shared/ui/IconButton';
import { MiniGlyph } from '../../../shared/ui/MiniGlyph';
import { PressableScale } from '../../../shared/ui/PressableScale';
import { Text } from '../../../shared/ui/Typography';

type Props = {
  lesson: MathAnalysis;
  currentStep: number;
  bottomSpace: number;
  reducedMotion: boolean;
  onSelectStep: (index: number) => void;
  onOpenSummary: () => void;
  onClosed: () => void;
};

/**
 * Lazily mounted comic roadmap sheet showing every step of the problem plus
 * direct access to the final answer and takeaways. Built on ComicBottomSheet.
 */
export function LessonRoadmapModal({
  lesson,
  currentStep,
  bottomSpace,
  onSelectStep,
  onOpenSummary,
  onClosed,
}: Props) {
  const [open, setOpen] = useState(true);
  const pendingActionRef = useRef<(() => void) | undefined>(undefined);

  const closeAndRun = useCallback((after?: () => void) => {
    if (!open) return;
    pendingActionRef.current = after;
    setOpen(false);
  }, [open]);

  const handleAfterClose = useCallback(() => {
    const action = pendingActionRef.current;
    pendingActionRef.current = undefined;
    onClosed();
    action?.();
  }, [onClosed]);

  const completedCount = currentStep + 1;

  return (
    <ComicBottomSheet
      visible={open}
      onClose={() => closeAndRun()}
      onAfterClose={handleAfterClose}
      maxHeight="84%"
      sheetStyle={[styles.sheet, { paddingBottom: bottomSpace + 14 }]}
    >
      <View style={styles.bannerWrap}>
        <CachedOutsetShadow borderRadius={22} shadow={LIQUID_SHADOWS.cardOutsetSoft} padTop={4} padX={6} padBottom={10} />
        <View style={styles.banner}>
          <LinearGradient
            pointerEvents="none"
            colors={['#FFFFFF', '#FAF6FF']}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            style={styles.fill}
          />
          <CachedInsetRelief borderRadius={22} shadow={LIQUID_SHADOWS.cardInsetSoft} zIndex={1} />
          <View style={styles.bannerIcon}>
            <CachedSurface
              borderRadius={15}
              backgroundColor="#F3ECFF"
              shadow={LIQUID_SHADOWS.orbSurface}
              borderWidth={1.1}
              borderColor="#FFFFFF"
              padTop={4}
              padX={6}
              padBottom={8}
            />
            <View style={styles.frontLayer}>
              <AppIcon name="explain" size={28} />
            </View>
          </View>
          <View style={styles.bannerCopy}>
            <View style={styles.bannerMetaRow}>
              <View collapsable={false} style={styles.bannerTag}>
                <Text style={styles.bannerTagText}>HARTA PAȘILOR</Text>
              </View>
              <View collapsable={false} style={styles.progressChip}>
                <Text style={styles.progressChipText}>{completedCount} / {lesson.steps.length}</Text>
              </View>
            </View>
            <Text style={styles.bannerTitle}>{lesson.title}</Text>
          </View>
          <View style={styles.frontLayer}>
            <IconButton label="Închide harta pașilor" onPress={() => closeAndRun()} size={40}>
              <MiniGlyph name="close" size={19} color={colors.ink} />
            </IconButton>
          </View>
        </View>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        style={styles.listScroll}
        contentContainerStyle={styles.listContent}
      >
        {lesson.steps.map((item, index) => {
          const active = index === currentStep;
          const completed = index < currentStep;
          const hasNote = item.note.length > 0;
          return (
            <PressableScale
              key={`${index}-${item.title}`}
              accessibilityRole="button"
              accessibilityLabel={`Pasul ${index + 1}: ${item.title}`}
              accessibilityState={{ selected: active }}
              pressedScale={0.975}
              haptic="selection"
              onPress={() => {
                Haptics.selection();
                closeAndRun(() => {
                  if (!active) onSelectStep(index);
                });
              }}
              style={styles.stepCardWrap}
              backdrop={(
                <CachedSurface
                  borderRadius={20}
                  backgroundColor={active ? '#FBF8FF' : completed ? '#F5FFF9' : '#FFFFFF'}
                  shadow={active ? LIQUID_SHADOWS.cardOutsetSoft : LIQUID_SHADOWS.chipSurface}
                  borderWidth={1.15}
                  borderColor={active ? 'rgba(124, 60, 255, 0.34)' : completed ? 'rgba(14, 166, 127, 0.24)' : 'rgba(255, 255, 255, 0.96)'}
                  padTop={3}
                  padX={5}
                  padBottom={8}
                />
              )}
              contentStyle={styles.stepCard}
            >
              <View collapsable={false} style={styles.stepIndex}>
                {active ? (
                  <LinearGradient
                    pointerEvents="none"
                    colors={['#9456FF', '#6824F2']}
                    start={{ x: 0.1, y: 0 }}
                    end={{ x: 0.9, y: 1 }}
                    style={styles.fill}
                  />
                ) : completed ? (
                  <LinearGradient
                    pointerEvents="none"
                    colors={['#F2FFF7', '#CEFAE0']}
                    start={{ x: 0.5, y: 0 }}
                    end={{ x: 0.5, y: 1 }}
                    style={styles.fill}
                  />
                ) : null}
                <CachedInsetRelief
                  borderRadius={12}
                  shadow={active ? LIQUID_SHADOWS.violetInset : completed ? LIQUID_SHADOWS.mintSoftInset : LIQUID_SHADOWS.cardInsetSoft}
                  zIndex={1}
                />
                <Text
                  style={[
                    styles.stepIndexText,
                    active && styles.stepIndexTextActive,
                    completed && styles.stepIndexTextDone,
                  ]}
                >
                  {completed ? '✓' : String(index + 1).padStart(2, '0')}
                </Text>
              </View>

              <View style={styles.stepCopy}>
                <View style={styles.stepTopRow}>
                  <Text style={styles.stepKicker}>
                    {item.kicker || `PASUL ${index + 1}`}
                  </Text>
                  {active ? (
                    <View collapsable={false} style={styles.hereBadge}>
                      <Text style={styles.hereBadgeText}>AICI EȘTI</Text>
                    </View>
                  ) : hasNote ? (
                    <View collapsable={false} style={styles.tipBadge}>
                      <Text style={styles.tipBadgeText}>✦ De reținut</Text>
                    </View>
                  ) : null}
                </View>
                <Text style={styles.stepTitle}>{item.title}</Text>
              </View>

              <MiniGlyph
                name={active ? 'check' : 'next'}
                size={16}
                color={active ? colors.violet : colors.inkSoft}
              />
            </PressableScale>
          );
        })}

        <PressableScale
          accessibilityRole="button"
          accessibilityLabel="Deschide răspunsul final și ideile cheie"
          pressedScale={0.975}
          haptic="light"
          onPress={() => {
            Haptics.impact(Haptics.ImpactFeedbackStyle.Light);
            closeAndRun(onOpenSummary);
          }}
          style={styles.finaleWrap}
          backdrop={(
            <CachedOutsetShadow borderRadius={22} shadow={LIQUID_SHADOWS.goldSoftOutset} padTop={3} padX={6} padBottom={10} />
          )}
          contentStyle={styles.finaleCard}
        >
          <LinearGradient
            colors={['#FFFDF0', '#FFF1BC']}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            style={styles.fill}
          />
          <CachedInsetRelief borderRadius={22} shadow={LIQUID_SHADOWS.goldSoftInset} zIndex={1} />
          <View style={styles.finaleIcon}>
            <CachedSurface
              borderRadius={14}
              backgroundColor="#FFFFFF"
              shadow={LIQUID_SHADOWS.orbGoldSurface}
              borderWidth={1.1}
              borderColor="#FFF5CC"
              padTop={4}
              padX={6}
              padBottom={8}
            />
            <View style={styles.frontLayer}>
              <AppIcon name="trophy" size={28} />
            </View>
          </View>
          <View style={styles.stepCopy}>
            <Text style={styles.finaleKicker}>FINALUL LECȚIEI</Text>
            <Text style={styles.finaleTitle}>Răspuns final și idei cheie</Text>
            <Text style={styles.finaleNote}>
              {lesson.takeaways.length > 0
                ? `Include ${lesson.takeaways.length} ${lesson.takeaways.length === 1 ? 'idee' : 'idei'} de reținut`
                : 'Vezi concluzia și rezultatul verificat'}
            </Text>
          </View>
          <View collapsable={false} style={styles.finaleArrow}>
            <LinearGradient
              pointerEvents="none"
              colors={['#F0FF88', '#D8FF3E', '#B7E80A']}
              start={{ x: 0.1, y: 0 }}
              end={{ x: 0.9, y: 1 }}
              style={styles.fill}
            />
            <CachedInsetRelief borderRadius={17} shadow={LIQUID_SHADOWS.limeInset} zIndex={1} />
            <View style={styles.frontLayer}>
              <MiniGlyph name="next" size={16} color={colors.ink} />
            </View>
          </View>
        </PressableScale>
      </ScrollView>
    </ComicBottomSheet>
  );
}

const styles = StyleSheet.create({
  fill: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  frontLayer: { zIndex: 2, alignItems: 'center', justifyContent: 'center' },
  sheet: {
    paddingHorizontal: 16,
  },
  bannerWrap: {
    position: 'relative',
    marginBottom: 12,
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    padding: 12,
    borderRadius: 22,
    borderWidth: 1.15,
    borderColor: 'rgba(255, 255, 255, 0.96)',
    backgroundColor: '#FFFFFF',
    overflow: 'hidden',
    position: 'relative',
    zIndex: 1,
  },
  bannerIcon: {
    width: 44,
    height: 44,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    zIndex: 2,
  },
  bannerCopy: { flex: 1, minWidth: 0, gap: 3, zIndex: 2 },
  bannerMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  bannerTag: {
    paddingHorizontal: 9,
    paddingVertical: 2.5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(138, 188, 16, 0.24)',
    backgroundColor: '#F0FFBF',
  },
  bannerTagText: {
    ...typography.kicker,
    fontSize: 9.5,
    color: colors.limeDeep,
    includeFontPadding: false,
  },
  progressChip: {
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(124, 60, 255, 0.14)',
    backgroundColor: colors.violetSoft,
  },
  progressChipText: {
    fontFamily: fonts.bodyBold,
    fontSize: 10,
    lineHeight: 13,
    color: colors.violetDeep,
    includeFontPadding: false,
  },
  bannerTitle: { fontFamily: fonts.displaySemi, color: colors.ink, fontSize: 17, lineHeight: 21 },

  listScroll: { marginHorizontal: -16 },
  listContent: { gap: 10, paddingHorizontal: 16, paddingBottom: 20, paddingTop: 8 },
  stepCardWrap: { position: 'relative' },
  stepCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingHorizontal: 13,
    paddingVertical: 11,
    borderRadius: 20,
    position: 'relative',
    zIndex: 1,
  },
  stepIndex: {
    width: 34,
    height: 34,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.86)',
    backgroundColor: colors.paperTint,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    position: 'relative',
  },
  stepIndexText: {
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 13,
    lineHeight: 16,
    includeFontPadding: false,
    zIndex: 2,
  },
  stepIndexTextActive: { color: colors.paper },
  stepIndexTextDone: { color: colors.mintDeep },
  stepCopy: { flex: 1, minWidth: 0, gap: 2, zIndex: 2 },
  stepTopRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  stepKicker: {
    flexShrink: 1,
    fontFamily: fonts.bodyBold,
    color: colors.violetDeep,
    fontSize: 10,
    lineHeight: 13,
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    includeFontPadding: false,
  },
  hereBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(138, 188, 16, 0.24)',
    backgroundColor: '#F0FFBF',
  },
  hereBadgeText: {
    fontFamily: fonts.bodyBold,
    color: colors.limeDeep,
    fontSize: 9,
    lineHeight: 12,
    letterSpacing: 0.4,
    includeFontPadding: false,
  },
  tipBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(138, 188, 16, 0.18)',
    backgroundColor: colors.limeSoft,
  },
  tipBadgeText: {
    fontFamily: fonts.bodyBold,
    color: colors.limeDeep,
    fontSize: 9.5,
    lineHeight: 12,
    includeFontPadding: false,
  },
  stepTitle: { fontFamily: fonts.displaySemi, color: colors.ink, fontSize: 15, lineHeight: 19 },

  finaleWrap: { position: 'relative', marginTop: 4 },
  finaleCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderRadius: 22,
    borderWidth: 1.15,
    borderColor: 'rgba(255, 224, 130, 0.92)',
    backgroundColor: '#FFF6C8',
    overflow: 'hidden',
    position: 'relative',
    zIndex: 1,
  },
  finaleIcon: {
    width: 42,
    height: 42,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    zIndex: 2,
  },
  finaleKicker: {
    ...typography.kicker,
    fontSize: 9.5,
    color: colors.goldDeep,
    includeFontPadding: false,
  },
  finaleTitle: { fontFamily: fonts.display, color: colors.ink, fontSize: 16, lineHeight: 19 },
  finaleNote: { fontFamily: fonts.bodyMedium, color: '#4A3F68', fontSize: 11.5, lineHeight: 15 },
  finaleArrow: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 232, 0.86)',
    backgroundColor: colors.lime,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    position: 'relative',
    zIndex: 2,
  },
});
