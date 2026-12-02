import { LinearGradient } from 'expo-linear-gradient';
import { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import { colors, fonts, radii } from '../../../shared/theme';
import type { RichContent } from '../../../shared/types';
import { CachedInsetRelief, LIQUID_SHADOWS } from '../../../shared/ui/CachedRelief';
import { Text } from '../../../shared/ui/Typography';
import { NativeMathFormula } from '../../math/components/NativeMathFormula';
import { getRenderedStudyMath } from '../data/renderedMath.generated';
import type { StudyContentBlock } from '../types';
import { NativeMathVisual } from './NativeMathVisual';
import { StudyInlineText } from './StudyInlineText';

type StudyBlocksProps = {
  blocks: readonly StudyContentBlock[];
  scale?: number;
  maxWidth?: number;
  accent?: 'violet' | 'cyan' | 'peach' | 'lime';
};

const NOTE_PALETTE = {
  violet: { bg: '#F4EEFF', grad: ['#FAF7FF', '#EFE5FF'] as readonly [string, string], border: '#FFFFFF', inset: LIQUID_SHADOWS.cardInsetSoft, label: colors.violetDeep },
  cyan: { bg: '#EAFBFF', grad: ['#F4FEFF', '#DEF7FD'] as readonly [string, string], border: '#FFFFFF', inset: LIQUID_SHADOWS.cyanSoftInset, label: colors.cyanDeep },
  lime: { bg: '#F5FFD6', grad: ['#FAFFE8', '#ECFFB9'] as readonly [string, string], border: '#FFFFFF', inset: LIQUID_SHADOWS.mintSoftInset, label: colors.limeDeep },
  peach: { bg: '#FFF4EE', grad: ['#FFF9F6', '#FFEBE3'] as readonly [string, string], border: '#FFFFFF', inset: LIQUID_SHADOWS.peachSoftInset, label: colors.peachDeep },
} as const;

const ACCENT_PALETTE = {
  violet: { rail: colors.violet, badgeBg: '#EFE8FF', badgeText: colors.violetDeep },
  cyan: { rail: colors.cyan, badgeBg: '#E3F8FB', badgeText: colors.cyanDeep },
  peach: { rail: colors.peach, badgeBg: '#FFF0E8', badgeText: colors.peachDeep },
  lime: { rail: colors.limeDeep, badgeBg: '#F1FFCC', badgeText: colors.limeDeep },
} as const;

/**
 * Renders structured Romanian textbook & exam content blocks (`text` with
 * inline `$...$`, full-width display `math` bands with accent rails, exam
 * `subpoint` cards with point pills, full-width editorial `step` cards,
 * callout `note`s, and native `visual` diagrams) synchronously on Frame 0
 * with zero WebView overhead.
 */
export const StudyBlocksView = memo(function StudyBlocksView({
  blocks,
  scale = 1,
  maxWidth = 310,
  accent = 'violet',
}: StudyBlocksProps) {
  let stepCounter = 0;
  const tone = ACCENT_PALETTE[accent];

  return (
    <View style={styles.stack}>
      {blocks.map((block, index) => {
        if (block.type === 'text') {
          return (
            <StudyInlineText
              key={`txt-${index}`}
              text={block.text}
              scale={scale}
              maxMathWidth={maxWidth}
              textStyle={styles.bodyText}
            />
          );
        }

        if (block.type === 'math') {
          const rendered = getRenderedStudyMath(block.latex, 'display');
          if (!rendered) {
            return (
              <Text key={`math-fb-${index}`} style={styles.bodyText}>
                {block.spoken}
              </Text>
            );
          }
          return (
            <View
              key={`math-${index}-${block.latex}`}
              style={[styles.mathBand, { borderLeftColor: tone.rail }]}
            >
              <LinearGradient
                pointerEvents="none"
                colors={['#FFFFFF', '#F7F2FF']}
                start={{ x: 0.5, y: 0 }}
                end={{ x: 0.5, y: 1 }}
                style={styles.fill}
              />
              <CachedInsetRelief borderRadius={15} shadow={LIQUID_SHADOWS.cardInsetSoft} zIndex={1} />
              {block.caption ? (
                <View style={styles.frontContent}>
                  <StudyInlineText
                    text={block.caption}
                    scale={scale * 0.9}
                    color={colors.violetDeep}
                    textStyle={styles.mathCaption}
                    maxMathWidth={maxWidth - 22}
                  />
                </View>
              ) : null}
              <View style={styles.frontMath}>
                <NativeMathFormula
                  rendered={rendered}
                  size="display"
                  scale={scale}
                  maxWidth={maxWidth - 22}
                  fadeColor="#FAF8FF"
                  accessibilityLabel={block.spoken}
                />
              </View>
            </View>
          );
        }

        if (block.type === 'subpoint') {
          const mathRendered = block.math
            ? getRenderedStudyMath(block.math, 'display')
            : undefined;
          return (
            <View key={`sub-${index}`} style={styles.subpointCard}>
              <LinearGradient
                pointerEvents="none"
                colors={['#FFFFFF', '#F8F4FF']}
                start={{ x: 0.5, y: 0 }}
                end={{ x: 0.5, y: 1 }}
                style={styles.fill}
              />
              <CachedInsetRelief borderRadius={16} shadow={LIQUID_SHADOWS.cardInsetSoft} zIndex={1} />
              <View style={styles.subpointHeader}>
                <View style={[styles.subpointBadge, { backgroundColor: tone.badgeBg }]}>
                  <Text style={[styles.subpointBadgeText, { color: tone.badgeText }]}>
                    {block.label}
                  </Text>
                </View>
                <View style={styles.subpointBody}>
                  <StudyInlineText
                    text={block.text}
                    scale={scale}
                    maxMathWidth={maxWidth - 88}
                    textStyle={styles.subpointText}
                  />
                </View>
                {block.points ? (
                  <View style={styles.pointsPill}>
                    <Text style={styles.pointsPillText}>{block.points}</Text>
                  </View>
                ) : null}
              </View>
              {mathRendered ? (
                <View style={styles.subpointMath}>
                  <NativeMathFormula
                    rendered={mathRendered}
                    size="display"
                    scale={scale * 0.96}
                    maxWidth={maxWidth - 28}
                    fadeColor="#FFFFFF"
                    accessibilityLabel={block.spoken}
                  />
                </View>
              ) : null}
            </View>
          );
        }

        if (block.type === 'step') {
          stepCounter += 1;
          const mathRendered = block.math
            ? getRenderedStudyMath(block.math, 'display')
            : undefined;
          return (
            <View
              key={`step-${index}`}
              style={[styles.stepCard, { borderLeftColor: tone.rail }]}
            >
              <LinearGradient
                pointerEvents="none"
                colors={['#FFFFFF', '#FAF7FF']}
                start={{ x: 0.5, y: 0 }}
                end={{ x: 0.5, y: 1 }}
                style={styles.fill}
              />
              <CachedInsetRelief borderRadius={16} shadow={LIQUID_SHADOWS.cardInsetSoft} zIndex={1} />
              <View style={styles.stepHeaderRow}>
                <View style={[styles.stepIndexPill, { backgroundColor: tone.badgeBg }]}>
                  <Text style={[styles.stepIndexText, { color: tone.badgeText }]}>
                    Pasul {stepCounter}
                  </Text>
                </View>
                {block.title ? (
                  <View style={styles.stepTitleWrap}>
                    <StudyInlineText
                      text={block.title}
                      scale={scale * 0.92}
                      color={colors.violetDeep}
                      maxMathWidth={maxWidth - 96}
                      textStyle={styles.stepTitle}
                    />
                  </View>
                ) : null}
              </View>
              <View style={styles.frontContent}>
                <StudyInlineText
                  text={block.text}
                  scale={scale}
                  maxMathWidth={maxWidth - 24}
                  textStyle={styles.stepText}
                />
              </View>
              {mathRendered ? (
                <View style={styles.stepMathBand}>
                  <NativeMathFormula
                    rendered={mathRendered}
                    size="display"
                    scale={scale * 0.96}
                    maxWidth={maxWidth - 34}
                    fadeColor="#FAF8FF"
                    accessibilityLabel={block.spoken}
                  />
                </View>
              ) : null}
            </View>
          );
        }

        if (block.type === 'note') {
          const palette = NOTE_PALETTE[block.tone ?? 'peach'];
          return (
            <View
              key={`note-${index}`}
              style={[
                styles.noteBox,
                { backgroundColor: palette.bg, borderColor: palette.border },
              ]}
            >
              <LinearGradient
                pointerEvents="none"
                colors={palette.grad}
                start={{ x: 0.5, y: 0 }}
                end={{ x: 0.5, y: 1 }}
                style={styles.fill}
              />
              <CachedInsetRelief borderRadius={15} shadow={palette.inset} zIndex={1} />
              <Text style={[styles.noteLabel, { color: palette.label }]}>{block.label}</Text>
              <View style={styles.frontContent}>
                <StudyInlineText
                  text={block.text}
                  scale={scale * 0.96}
                  color={colors.ink}
                  maxMathWidth={maxWidth - 26}
                  textStyle={styles.noteText}
                />
              </View>
            </View>
          );
        }

        if (block.type === 'visual') {
          return (
            <NativeMathVisual
              key={`vis-${index}`}
              visual={block.visual}
              spoken={block.spoken}
              scale={scale}
            />
          );
        }

        return null;
      })}
    </View>
  );
});

type LiveRichProps = {
  content: RichContent;
  scale?: number;
  maxWidth?: number;
};

/**
 * Renders live server-generated `RichContent` (from `generatePracticeExercise`)
 * natively using the exact same Skia SVG pipeline — zero WebView flash even for
 * AI-generated exercises!
 */
export const LiveRichContentView = memo(function LiveRichContentView({
  content,
  scale = 1,
  maxWidth = 310,
}: LiveRichProps) {
  return (
    <View style={styles.stack}>
      {content.map((block, index) => {
        if (!block || typeof block !== 'object') return null;
        if (block.type === 'text') {
          if (typeof block.text !== 'string' || !block.text) return null;
          return (
            <StudyInlineText
              key={`lt-${index}`}
              text={block.text}
              scale={scale}
              maxMathWidth={maxWidth}
              textStyle={styles.bodyText}
            />
          );
        }
        if (block.type === 'math') {
          if (!block.rendered || typeof block.rendered.svg !== 'string' || !block.rendered.svg) {
            const fallback = block.spoken || block.latex || '';
            if (!fallback) return null;
            return (
              <Text key={`lm-fb-${index}`} style={styles.bodyText}>
                {fallback}
              </Text>
            );
          }
          return (
            <View key={`lm-${index}`} style={[styles.mathBand, { borderLeftColor: colors.violet }]}>
              <LinearGradient
                pointerEvents="none"
                colors={['#FFFFFF', '#F7F2FF']}
                start={{ x: 0.5, y: 0 }}
                end={{ x: 0.5, y: 1 }}
                style={styles.fill}
              />
              <CachedInsetRelief borderRadius={15} shadow={LIQUID_SHADOWS.cardInsetSoft} zIndex={1} />
              <View style={styles.frontMath}>
                <NativeMathFormula
                  rendered={block.rendered}
                  size="display"
                  scale={scale}
                  maxWidth={maxWidth - 22}
                  fadeColor="#FAF8FF"
                  accessibilityLabel={block.spoken}
                />
              </View>
            </View>
          );
        }
        if (block.type === 'visual' && block.visual) {
          return (
            <NativeMathVisual
              key={`lv-${index}`}
              visual={block.visual}
              spoken={block.spoken}
              scale={scale}
            />
          );
        }
        return null;
      })}
    </View>
  );
});

const styles = StyleSheet.create({
  stack: {
    gap: 11,
  },
  fill: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  frontContent: {
    zIndex: 2,
  },
  frontMath: {
    width: '100%',
    alignItems: 'center',
    zIndex: 2,
  },
  bodyText: {
    fontFamily: fonts.body,
    fontSize: 15,
    lineHeight: 22.5,
    color: colors.ink,
  },
  mathBand: {
    width: '100%',
    borderRadius: 16,
    borderWidth: 1.1,
    borderLeftWidth: 3.5,
    borderColor: '#FFFFFF',
    backgroundColor: '#FAF8FF',
    paddingVertical: 12,
    paddingHorizontal: 10,
    gap: 6,
    alignItems: 'center',
    overflow: 'hidden',
    position: 'relative',
  },
  mathCaption: {
    fontFamily: fonts.bodyBold,
    fontSize: 11,
    lineHeight: 15,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  subpointCard: {
    width: '100%',
    borderRadius: 17,
    borderWidth: 1.15,
    borderColor: '#FFFFFF',
    backgroundColor: '#FCF9FF',
    paddingVertical: 11,
    paddingHorizontal: 11,
    gap: 9,
    overflow: 'hidden',
    position: 'relative',
  },
  subpointHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 9,
    zIndex: 2,
  },
  subpointBadge: {
    minWidth: 28,
    height: 28,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
    marginTop: 1,
    flexShrink: 0,
  },
  subpointBadgeText: {
    fontFamily: fonts.display,
    fontSize: 13.5,
  },
  subpointBody: {
    flex: 1,
    minWidth: 0,
    paddingTop: 2,
  },
  subpointText: {
    fontFamily: fonts.bodyMedium,
    fontSize: 14.5,
    lineHeight: 21.5,
    color: colors.ink,
  },
  pointsPill: {
    borderRadius: radii.pill,
    backgroundColor: colors.limeSoft,
    borderWidth: 1,
    borderColor: '#D6F08A',
    paddingHorizontal: 8,
    paddingVertical: 3,
    marginTop: 2,
    flexShrink: 0,
  },
  pointsPillText: {
    fontFamily: fonts.bodyBold,
    fontSize: 11,
    color: colors.limeDeep,
  },
  subpointMath: {
    width: '100%',
    borderRadius: 13,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#EDE5FC',
    paddingVertical: 10,
    paddingHorizontal: 8,
    alignItems: 'center',
    overflow: 'hidden',
    zIndex: 2,
  },
  stepCard: {
    width: '100%',
    borderRadius: 17,
    borderWidth: 1.15,
    borderLeftWidth: 3.5,
    borderColor: '#FFFFFF',
    backgroundColor: '#FFFFFF',
    paddingVertical: 11,
    paddingHorizontal: 12,
    gap: 7,
    overflow: 'hidden',
    position: 'relative',
  },
  stepHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 7,
    zIndex: 2,
  },
  stepIndexPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  stepIndexText: {
    fontFamily: fonts.display,
    fontSize: 11,
    letterSpacing: 0.3,
    includeFontPadding: false,
  },
  stepTitleWrap: {
    flex: 1,
    minWidth: 120,
  },
  stepTitle: {
    fontFamily: fonts.bodyBold,
    fontSize: 12.5,
    lineHeight: 17,
    color: colors.violetDeep,
  },
  stepText: {
    fontFamily: fonts.body,
    fontSize: 14.5,
    lineHeight: 21.5,
    color: colors.ink,
  },
  stepMathBand: {
    width: '100%',
    marginTop: 1,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: '#EAE2FA',
    backgroundColor: '#FAF8FF',
    paddingVertical: 11,
    paddingHorizontal: 8,
    alignItems: 'center',
    overflow: 'hidden',
    zIndex: 2,
  },
  noteBox: {
    borderRadius: 16,
    borderWidth: 1.15,
    paddingVertical: 11,
    paddingHorizontal: 13,
    gap: 4,
    overflow: 'hidden',
    position: 'relative',
  },
  noteLabel: {
    fontFamily: fonts.bodyBold,
    fontSize: 11,
    letterSpacing: 0.7,
    zIndex: 2,
  },
  noteText: {
    fontFamily: fonts.body,
    fontSize: 13.5,
    lineHeight: 20,
    color: colors.ink,
  },
});
