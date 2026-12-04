import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaFrame } from 'react-native-safe-area-context';
import { useResponsiveLayout } from '../hooks/useResponsiveLayout';
import { colors, fonts, radii } from '../theme';
import { AppIcon, type AppIconName } from './AppIcon';
import { CachedInsetRelief, CachedOutsetShadow, CachedSurface, LIQUID_SHADOWS } from './CachedRelief';
import { MiniGlyph } from './MiniGlyph';
import { PressableScale } from './PressableScale';
import { Text } from './Typography';

type Tone = 'lime' | 'violet' | 'ink' | 'paper' | 'peach' | 'gold' | 'cyan';

type Props = {
  title: string;
  subtitle?: string;
  icon?: AppIconName;
  trailingIcon?: 'next' | 'check' | 'close' | 'retry' | false;
  tone?: Tone;
  compact?: boolean;
  disabled?: boolean;
  dimWhenDisabled?: boolean;
  accessibilityHint?: string;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
};

const gradients: Record<Tone, readonly [string, string, string]> = {
  lime: ['#FFE06E', '#FFC02E', '#EA960A'],
  violet: ['#7A42FF', '#581EE6', '#3D10B2'],
  ink: ['#2C215C', '#1B1342', '#120C2E'],
  paper: ['#FFFFFF', '#FFFFFF', '#F7F5FC'],
  peach: ['#FF9B7E', '#F06A4A', '#D64D2F'],
  gold: ['#FFE06E', '#FFC02E', '#EA960A'],
  cyan: ['#46C7D9', '#1CA8BE', '#0E8599'],
};

const borderTones: Record<Tone, string> = {
  lime: '#FFF0B0',
  violet: 'rgba(255, 255, 255, 0.28)',
  ink: 'rgba(180, 156, 255, 0.24)',
  paper: '#E4DFF2',
  peach: '#FFD6C8',
  gold: '#FFF0B0',
  cyan: '#B4EDF5',
};

const reliefTones: Record<Tone, { outset: string; inset: string }> = {
  lime: { outset: LIQUID_SHADOWS.goldOutset, inset: LIQUID_SHADOWS.goldInset },
  violet: { outset: LIQUID_SHADOWS.violetOutset, inset: LIQUID_SHADOWS.violetInset },
  ink: { outset: LIQUID_SHADOWS.darkOutset, inset: LIQUID_SHADOWS.darkInset },
  paper: { outset: LIQUID_SHADOWS.cardOutsetSoft, inset: LIQUID_SHADOWS.cardInsetSoft },
  peach: { outset: LIQUID_SHADOWS.peachOutset, inset: LIQUID_SHADOWS.peachInset },
  gold: { outset: LIQUID_SHADOWS.goldOutset, inset: LIQUID_SHADOWS.goldInset },
  cyan: { outset: LIQUID_SHADOWS.cyanOutset, inset: LIQUID_SHADOWS.cyanInset },
};

const ARROW_SHADOW_DARK = '0 2px 4px rgba(18, 13, 43, 0.24), inset 0 1.5px 2px rgba(255, 255, 255, 0.20), inset 0 -2px 3px rgba(6, 4, 22, 0.36)';
const ARROW_SHADOW_LIME = '0 2px 4px rgba(168, 96, 0, 0.24), inset 0 1.5px 2px rgba(255, 252, 230, 0.85), inset 0 -2px 3px rgba(168, 96, 0, 0.30)';
const ICON_WELL_SHADOW = '0 2px 4px rgba(24, 14, 68, 0.12), inset 0 1.5px 2px rgba(255, 255, 255, 0.96), inset 0 -1.5px 2.5px rgba(56, 32, 140, 0.08)';

export function ComicButton({
  title,
  subtitle,
  icon,
  trailingIcon = 'next',
  tone = 'lime',
  compact = false,
  disabled = false,
  dimWhenDisabled = true,
  accessibilityHint,
  onPress,
  style,
}: Props) {
  const frame = useSafeAreaFrame();
  const { isNarrow, isLargeText } = useResponsiveLayout(frame);
  const light = tone === 'violet' || tone === 'ink';
  const condensed = (compact || isNarrow) && !isLargeText;
  const radius = radii.pill;
  const relief = reliefTones[tone];

  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled }}
      disabled={disabled}
      dimWhenDisabled={dimWhenDisabled}
      pressedScale={0.972}
      radius={radius}
      haptic="medium"
      onPress={onPress}
      backdrop={(
        <CachedOutsetShadow
          borderRadius={radius}
          shadow={relief.outset}
          padTop={12}
          padX={18}
          padBottom={22}
        />
      )}
      style={[styles.wrap, style]}
      contentStyle={[
        styles.face,
        condensed && styles.faceCompact,
        {
          borderColor: borderTones[tone],
          borderRadius: radius,
        },
      ]}
    >
      <LinearGradient
        pointerEvents="none"
        colors={gradients[tone]}
        start={{ x: 0.08, y: 0 }}
        end={{ x: 0.92, y: 1 }}
        style={styles.fill}
      />
      <CachedInsetRelief borderRadius={radius} shadow={relief.inset} zIndex={1} />
      {icon ? (
        <View style={[styles.icon, condensed && styles.iconCompact]}>
          <CachedSurface
            borderRadius={condensed ? 17 : 19}
            backgroundColor={light ? 'rgba(255, 255, 255, 0.94)' : '#FFFFFF'}
            shadow={ICON_WELL_SHADOW}
            padTop={6}
            padX={8}
            padBottom={10}
          />
          <View style={styles.frontLayer}>
            <AppIcon name={icon} size={condensed ? 22 : 26} />
          </View>
        </View>
      ) : null}
      <View style={styles.copy}>
        <Text style={[styles.title, condensed && styles.titleCompact, light && styles.light]}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={[styles.subtitle, light && styles.lightSoft]}>{subtitle}</Text>
        ) : null}
      </View>
      {trailingIcon ? (
        <View style={styles.arrowBadge}>
          <CachedSurface
            borderRadius={17}
            backgroundColor={light ? colors.lime : colors.ink}
            shadow={light ? ARROW_SHADOW_LIME : ARROW_SHADOW_DARK}
            padTop={6}
            padX={8}
            padBottom={10}
          />
          <View style={styles.frontLayer}>
            <MiniGlyph
              name={trailingIcon}
              size={condensed ? 15 : 17}
              color={light ? colors.ink : colors.paper}
            />
          </View>
        </View>
      ) : null}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  wrap: { minWidth: 0, alignSelf: 'stretch', position: 'relative' },
  fill: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  frontLayer: { zIndex: 2, alignItems: 'center', justifyContent: 'center' },
  face: {
    width: '100%',
    minWidth: 0,
    minHeight: 58,
    borderWidth: 1.25,
    paddingHorizontal: 14,
    paddingVertical: 9,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    overflow: 'hidden',
    position: 'relative',
    zIndex: 1,
  },
  faceCompact: {
    minHeight: 52,
    paddingHorizontal: 12,
    paddingVertical: 7,
    gap: 9,
  },
  icon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    zIndex: 2,
    flexShrink: 0,
  },
  iconCompact: { width: 34, height: 34, borderRadius: 17 },
  copy: { flex: 1, minWidth: 0, zIndex: 2 },
  title: { color: colors.ink, fontFamily: fonts.display, fontSize: 17.5, lineHeight: 21 },
  titleCompact: { fontSize: 16.5, lineHeight: 20 },
  subtitle: { color: colors.inkSoft, fontFamily: fonts.bodyMedium, fontSize: 12, lineHeight: 15.5, marginTop: 1.5 },
  light: { color: colors.paper },
  lightSoft: { color: '#EBE4FF' },
  arrowBadge: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    zIndex: 2,
    flexShrink: 0,
  },
});
