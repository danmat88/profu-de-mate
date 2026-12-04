import { LinearGradient } from 'expo-linear-gradient';
import { memo, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useReducedMotion } from '../../../shared/hooks/useReducedMotion';
import * as Haptics from '../../../shared/services/haptics';
import { colors, fonts, radii, typography } from '../../../shared/theme';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { CachedInsetRelief, CachedOutsetShadow, CachedSurface, LIQUID_SHADOWS } from '../../../shared/ui/CachedRelief';
import { ComicBottomSheet } from '../../../shared/ui/ComicBottomSheet';
import { MiniGlyph } from '../../../shared/ui/MiniGlyph';
import { PressableScale } from '../../../shared/ui/PressableScale';
import { SmoothPop } from '../../../shared/ui/SmoothReveal';
import { Text } from '../../../shared/ui/Typography';
import { PRACTICE_BANK } from '../../practice/data/practiceBank';
import { FORMULAS_CATALOG } from '../data/formulasCatalog';
import { STUDY_TRACKS, type StudyTrackId, type StudyTrackMeta } from '../types';

type Props = {
  visible: boolean;
  selectedTrack: StudyTrackId | null;
  onSelect: (track: StudyTrackId) => void;
  onClose: () => void;
};

const TRACK_ACCENT_COLORS: Record<StudyTrackMeta['accent'], { dot: string; tint: string }> = {
  violet: { dot: colors.violet, tint: colors.violetSoft },
  cyan: { dot: colors.cyanDeep, tint: colors.cyanSoft },
  lime: { dot: colors.limeDeep, tint: colors.limeSoft },
  peach: { dot: colors.peachDeep, tint: colors.peachSoft },
  gold: { dot: '#A36A00', tint: colors.goldSoft },
};

const EXAM_TRACK_IDS = new Set<StudyTrackId>(['en', 'bac_m1', 'bac_m2', 'bac_m3']);

const EXAM_TRACKS = STUDY_TRACKS.filter((track) => EXAM_TRACK_IDS.has(track.id));
const CLASS_TRACKS = STUDY_TRACKS.filter((track) => !EXAM_TRACK_IDS.has(track.id));

const TRACK_COUNTS: Record<StudyTrackId, { formulas: number; questions: number }> = {
  gimnaziu: {
    formulas: FORMULAS_CATALOG.filter((f) => f.tracks.includes('gimnaziu')).length,
    questions: PRACTICE_BANK.filter((q) => q.tracks.includes('gimnaziu')).length,
  },
  en: {
    formulas: FORMULAS_CATALOG.filter((f) => f.tracks.includes('en')).length,
    questions: PRACTICE_BANK.filter((q) => q.tracks.includes('en')).length,
  },
  liceu: {
    formulas: FORMULAS_CATALOG.filter((f) => f.tracks.includes('liceu')).length,
    questions: PRACTICE_BANK.filter((q) => q.tracks.includes('liceu')).length,
  },
  bac_m1: {
    formulas: FORMULAS_CATALOG.filter((f) => f.tracks.includes('bac_m1')).length,
    questions: PRACTICE_BANK.filter((q) => q.tracks.includes('bac_m1')).length,
  },
  bac_m2: {
    formulas: FORMULAS_CATALOG.filter((f) => f.tracks.includes('bac_m2')).length,
    questions: PRACTICE_BANK.filter((q) => q.tracks.includes('bac_m2')).length,
  },
  bac_m3: {
    formulas: FORMULAS_CATALOG.filter((f) => f.tracks.includes('bac_m3')).length,
    questions: PRACTICE_BANK.filter((q) => q.tracks.includes('bac_m3')).length,
  },
};

/**
 * Unified native bottom sheet for choosing the active Romanian curriculum track,
 * cleanly separated into National Exams (EN VIII, BAC M1/M2/M3) and General
 * Classes (Gimnaziu V-VII, Liceu IX-XI) with live content counts per track.
 */
export const StudyTrackSheet = memo(function StudyTrackSheet({
  visible,
  selectedTrack,
  onSelect,
  onClose,
}: Props) {
  const reducedMotion = useReducedMotion();
  const [pendingTrack, setPendingTrack] = useState<StudyTrackId | null>(null);
  const committedTrackRef = useRef<StudyTrackId | null>(null);
  const closeDelayRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (visible) {
      if (closeDelayRef.current) {
        clearTimeout(closeDelayRef.current);
        closeDelayRef.current = null;
      }
      setPendingTrack(null);
      committedTrackRef.current = null;
    }
  }, [visible]);

  useEffect(() => () => {
    if (closeDelayRef.current) clearTimeout(closeDelayRef.current);
  }, []);

  const displayedTrack = pendingTrack ?? selectedTrack;

  const handleChooseTrack = (trackId: StudyTrackId) => {
    if (pendingTrack !== null) return;
    Haptics.impact(Haptics.ImpactFeedbackStyle.Light);
    if (reducedMotion) {
      committedTrackRef.current = trackId;
      onClose();
      return;
    }
    setPendingTrack(trackId);
    committedTrackRef.current = trackId;
    // Brief confirmation beat so the user sees the chosen track highlight and
    // checkmark spring in before the sheet glides smoothly away; onSelect runs
    // strictly inside onAfterClose so the screen behind never jumps mid-close.
    closeDelayRef.current = setTimeout(() => {
      closeDelayRef.current = null;
      onClose();
    }, 135);
  };

  const renderTrackRow = (track: StudyTrackMeta) => {
    const active = track.id === displayedTrack;
    const justSelected = track.id === pendingTrack;
    const tone = TRACK_ACCENT_COLORS[track.accent];
    const counts = TRACK_COUNTS[track.id];

    return (
      <View key={track.id} style={styles.trackRowWrap}>
        <PressableScale
          accessibilityRole="radio"
          accessibilityState={{ checked: active }}
          pressedScale={0.978}
          haptic="none"
          onPress={() => handleChooseTrack(track.id)}
          backdrop={(
            <CachedOutsetShadow
              borderRadius={22}
              shadow={active ? LIQUID_SHADOWS.violetOutset : LIQUID_SHADOWS.cardOutsetSoft}
              padTop={9}
              padX={12}
              padBottom={16}
            />
          )}
          contentStyle={[
            styles.trackRow,
            active && styles.trackRowActive,
          ]}
        >
          <LinearGradient
            pointerEvents="none"
            colors={active ? ['#7B46FF', '#5B2EFF', '#3F1AD4'] : ['#FFFFFF', '#FAF9FD']}
            start={{ x: 0.08, y: 0 }}
            end={{ x: 0.92, y: 1 }}
            style={styles.fill}
          />
          <CachedInsetRelief
            borderRadius={21}
            shadow={active ? LIQUID_SHADOWS.violetInset : LIQUID_SHADOWS.cardInsetSoft}
            zIndex={1}
          />
          <View style={[styles.trackRail, { backgroundColor: active ? colors.lime : tone.dot }]} />
          <View style={styles.trackBody}>
            <View style={styles.trackTop}>
              <View style={[styles.eyebrowBadge, { backgroundColor: active ? 'rgba(255,255,255,0.16)' : tone.tint, flexShrink: 1 }]}>
                <Text
                  maxFontSizeMultiplier={1.15}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.78}
                  style={[styles.trackEyebrow, { color: active ? colors.lime : tone.dot }]}
                >
                  {track.eyebrow}
                </Text>
              </View>
              <View style={styles.trackTopRight}>
                <Text
                  maxFontSizeMultiplier={1.15}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.78}
                  style={[styles.trackCountMeta, active && styles.trackCountMetaActive]}
                >
                  {counts.formulas} fișe · {counts.questions} ex.
                </Text>
                {active ? (
                  <SmoothPop
                    animateOnMount={justSelected}
                    fromScale={0.62}
                    style={styles.activeCheck}
                  >
                    <MiniGlyph name="check" size={13} color={colors.ink} />
                  </SmoothPop>
                ) : null}
              </View>
            </View>
            <Text style={[styles.trackLabel, active && styles.trackLabelActive]}>
              {track.label}
            </Text>
            <Text style={[styles.trackDesc, active && styles.trackDescActive]}>
              {track.description}
            </Text>
          </View>
        </PressableScale>
      </View>
    );
  };

  return (
    <ComicBottomSheet
      visible={visible}
      dismissible={pendingTrack === null}
      onClose={onClose}
      onAfterClose={() => {
        const chosen = committedTrackRef.current;
        committedTrackRef.current = null;
        setPendingTrack(null);
        if (chosen) {
          onSelect(chosen);
        }
      }}
      maxHeight="86%"
    >
      <View style={styles.header}>
        <View style={styles.headerIcon}>
          <CachedSurface
            borderRadius={15}
            backgroundColor={colors.violetSoft}
            shadow={LIQUID_SHADOWS.orbSurface}
            padTop={7}
            padX={9}
            padBottom={12}
          />
          <View style={styles.frontLayer}>
            <AppIcon name="class" size={28} />
          </View>
        </View>
        <View style={styles.headerCopy}>
          <Text style={styles.eyebrow}>NIVELUL TĂU DE STUDIU</Text>
          <Text style={styles.title}>Alege nivelul sau examenul</Text>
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

      <Text style={styles.subtitle}>
        Adaptăm instant formulele, testele fulger, ghidul și simulările pentru nivelul tău. Poți schimba oricând.
      </Text>

      <ScrollView
        showsVerticalScrollIndicator={false}
        style={styles.listScroll}
        contentContainerStyle={styles.list}
      >
        <Text style={styles.groupHeading}>EXAMENE NAȚIONALE</Text>
        <View style={styles.groupList}>
          {EXAM_TRACKS.map(renderTrackRow)}
        </View>

        <Text style={[styles.groupHeading, styles.groupHeadingSpaced]}>LICEU &amp; RECAPITULARE BAZE</Text>
        <View style={styles.groupList}>
          {CLASS_TRACKS.map(renderTrackRow)}
        </View>
      </ScrollView>
    </ComicBottomSheet>
  );
});

const styles = StyleSheet.create({
  fill: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  frontLayer: { zIndex: 2, alignItems: 'center', justifyContent: 'center' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  headerIcon: {
    width: 44,
    height: 44,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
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
    borderWidth: 1.2,
    borderColor: '#E5DCFF',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  subtitle: {
    marginTop: 8,
    marginBottom: 12,
    fontFamily: fonts.body,
    color: colors.inkSoft,
    fontSize: 13,
    lineHeight: 18.5,
  },
  listScroll: {
    marginHorizontal: -20,
  },
  list: {
    paddingHorizontal: 20,
    paddingTop: 6,
    paddingBottom: 22,
  },
  groupHeading: {
    fontFamily: fonts.bodyBold,
    fontSize: 10.5,
    letterSpacing: 0.85,
    color: colors.violetDeep,
    marginBottom: 8,
    marginLeft: 2,
  },
  groupHeadingSpaced: {
    marginTop: 16,
  },
  groupList: {
    gap: 10,
  },
  trackRowWrap: {
    position: 'relative',
  },
  trackRow: {
    borderRadius: 22,
    borderWidth: 1.2,
    borderColor: '#E4DFF2',
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    overflow: 'hidden',
    position: 'relative',
    zIndex: 1,
  },
  trackRowActive: {
    borderColor: 'rgba(255, 255, 255, 0.34)',
    backgroundColor: colors.violet,
  },
  trackRail: {
    width: 5,
    alignSelf: 'stretch',
    zIndex: 2,
  },
  trackBody: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 14,
    paddingVertical: 11,
    zIndex: 2,
  },
  trackTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  trackTopRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  eyebrowBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: radii.pill,
  },
  trackEyebrow: {
    fontFamily: fonts.bodyBold,
    fontSize: 9.5,
    letterSpacing: 0.7,
    includeFontPadding: false,
  },
  trackCountMeta: {
    fontFamily: fonts.bodyBold,
    fontSize: 10.5,
    color: colors.inkMuted,
  },
  trackCountMetaActive: {
    color: 'rgba(244, 238, 255, 0.88)',
  },
  activeCheck: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: colors.lime,
    alignItems: 'center',
    justifyContent: 'center',
  },
  trackLabel: {
    marginTop: 5,
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 16.5,
    lineHeight: 20.5,
  },
  trackLabelActive: {
    color: colors.paper,
  },
  trackDesc: {
    marginTop: 2.5,
    fontFamily: fonts.body,
    color: colors.inkSoft,
    fontSize: 12.2,
    lineHeight: 16.5,
  },
  trackDescActive: {
    color: 'rgba(244, 238, 255, 0.92)',
  },
  pressed: { opacity: 0.8 },
});
