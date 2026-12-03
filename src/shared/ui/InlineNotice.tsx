import { memo } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import * as Haptics from '../services/haptics';
import { colors, fonts, radii } from '../theme';
import { Text } from './Typography';

export type InlineNoticeTone = 'error' | 'warning' | 'offline' | 'info';

type Props = {
  tone?: InlineNoticeTone;
  message: string;
  title?: string;
  actionLabel?: string;
  onAction?: () => void;
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
};

type VisualSpec = {
  bg: string;
  border: string;
  badgeBg: string;
  badgeFg: string;
  titleColor: string;
  textColor: string;
  actionBg: string;
  actionFg: string;
  alertRole: boolean;
};

const SPECS: Record<InlineNoticeTone, VisualSpec> = {
  error: {
    bg: colors.roseSoft,
    border: 'rgba(214, 61, 115, 0.28)',
    badgeBg: colors.rose,
    badgeFg: colors.paper,
    titleColor: colors.berryDeep,
    textColor: colors.berryDeep,
    actionBg: colors.berryDeep,
    actionFg: colors.paper,
    alertRole: true,
  },
  warning: {
    bg: '#FFF5CC',
    border: 'rgba(184, 126, 0, 0.30)',
    badgeBg: colors.gold,
    badgeFg: colors.ink,
    titleColor: '#724700',
    textColor: '#724700',
    actionBg: '#724700',
    actionFg: colors.paper,
    alertRole: true,
  },
  offline: {
    bg: '#E4F8FB',
    border: 'rgba(18, 125, 140, 0.26)',
    badgeBg: colors.cyan,
    badgeFg: colors.ink,
    titleColor: colors.cyanDeep,
    textColor: colors.cyanDeep,
    actionBg: colors.cyanDeep,
    actionFg: colors.paper,
    alertRole: true,
  },
  info: {
    bg: colors.paperTint,
    border: colors.borderSoft,
    badgeBg: colors.violetSoft,
    badgeFg: colors.violetDeep,
    titleColor: colors.ink,
    textColor: colors.inkSoft,
    actionBg: colors.violetSoft,
    actionFg: colors.violetDeep,
    alertRole: false,
  },
};

function NoticeGlyph({ tone, color }: { tone: InlineNoticeTone; color: string }) {
  const symbol = tone === 'info' ? 'i' : tone === 'offline' ? '×' : '!';
  return <Text style={[styles.badgeText, { color }]}>{symbol}</Text>;
}

/**
 * Unified contextual notice box for inline form/sheet errors, warnings,
 * offline banners, and informational callouts. Enforces WCAG AA+ contrast,
 * consistent medallion iconography, and accessible alert roles everywhere.
 */
export const InlineNotice = memo(function InlineNotice({
  tone = 'error',
  message,
  title,
  actionLabel,
  onAction,
  compact = false,
  style,
}: Props) {
  const spec = SPECS[tone];
  return (
    <View
      accessibilityRole={spec.alertRole ? 'alert' : undefined}
      accessibilityLiveRegion={tone === 'error' ? 'polite' : 'none'}
      style={[
        styles.container,
        compact && styles.containerCompact,
        { backgroundColor: spec.bg, borderColor: spec.border },
        style,
      ]}
    >
      <View
        accessible={false}
        style={[
          styles.badge,
          compact && styles.badgeCompact,
          { backgroundColor: spec.badgeBg },
        ]}
      >
        <NoticeGlyph tone={tone} color={spec.badgeFg} />
      </View>

      <View style={styles.copy}>
        {title ? (
          <Text style={[styles.title, { color: spec.titleColor }]}>{title}</Text>
        ) : null}
        <Text style={[styles.message, compact && styles.messageCompact, { color: spec.textColor }]}>
          {message}
        </Text>
      </View>

      {actionLabel && onAction ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={actionLabel}
          hitSlop={6}
          onPress={() => {
            Haptics.selection();
            onAction();
          }}
          style={({ pressed }) => [
            styles.actionBtn,
            { backgroundColor: spec.actionBg },
            pressed && styles.pressed,
          ]}
        >
          <Text style={[styles.actionText, { color: spec.actionFg }]}>{actionLabel}</Text>
        </Pressable>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 16,
    borderWidth: 1.2,
    paddingHorizontal: 13,
    paddingVertical: 10,
  },
  containerCompact: {
    borderRadius: 14,
    paddingHorizontal: 11,
    paddingVertical: 8,
    gap: 8,
  },
  badge: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  badgeCompact: {
    width: 21,
    height: 21,
    borderRadius: 10.5,
  },
  badgeText: {
    fontFamily: fonts.display,
    fontSize: 13.5,
    lineHeight: 16,
    includeFontPadding: false,
  },
  copy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  title: {
    fontFamily: fonts.display,
    fontSize: 13,
    lineHeight: 16,
  },
  message: {
    fontFamily: fonts.bodyMedium,
    fontSize: 12.6,
    lineHeight: 17.5,
  },
  messageCompact: {
    fontSize: 11.8,
    lineHeight: 16,
  },
  actionBtn: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: radii.pill,
    flexShrink: 0,
  },
  actionText: {
    fontFamily: fonts.display,
    fontSize: 11.8,
    lineHeight: 14.5,
    includeFontPadding: false,
  },
  pressed: {
    opacity: 0.78,
  },
});
