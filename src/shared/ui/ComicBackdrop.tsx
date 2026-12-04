import { LinearGradient } from 'expo-linear-gradient';
import { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import { colors, fonts } from '../theme';
import { Text } from './Typography';

/**
 * Pure GPU-accelerated optical studio atmosphere (zero full-screen CPU SVG
 * bitmap allocations on Frame 0 of screen transitions) using layered native
 * LinearGradient shaders plus subtle math watermarks.
 */
export const ComicBackdrop = memo(function ComicBackdrop({ dark = false }: { dark?: boolean }) {
  return (
    <View
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      style={StyleSheet.absoluteFill}
    >
      {dark ? (
        <>
          <LinearGradient
            colors={['#190B40', '#12072E', '#0B0420']}
            start={{ x: 0.12, y: 0 }}
            end={{ x: 0.88, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
          <LinearGradient
            colors={['rgba(98, 40, 240, 0.22)', 'rgba(98, 40, 240, 0)', 'rgba(255, 196, 46, 0.09)']}
            start={{ x: 0.92, y: 0.04 }}
            end={{ x: 0.08, y: 0.96 }}
            style={StyleSheet.absoluteFill}
          />
        </>
      ) : (
        <LinearGradient
          colors={['#F5F4FA', '#F2F0F7', '#ECEAF5']}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
      )}

      <Text maxFontSizeMultiplier={1} style={[styles.symbol, styles.symbolTopLeft, dark && styles.symbolDark]}>+</Text>
      <Text maxFontSizeMultiplier={1} style={[styles.symbol, styles.symbolMidRight, dark && styles.symbolDark]}>×</Text>
      <Text maxFontSizeMultiplier={1} style={[styles.symbol, styles.symbolBottomRight, dark && styles.symbolDark]}>√</Text>
    </View>
  );
});

const styles = StyleSheet.create({
  symbol: { position: 'absolute', fontFamily: fonts.display, color: colors.violetDeep, opacity: 0.032 },
  symbolTopLeft: { left: 14, top: 96, fontSize: 28, transform: [{ rotate: '-14deg' }] },
  symbolMidRight: { right: 14, top: '48%', fontSize: 30, transform: [{ rotate: '14deg' }] },
  symbolBottomRight: { right: 20, bottom: 28, fontSize: 32, transform: [{ rotate: '-10deg' }] },
  symbolDark: { color: colors.gold, opacity: 0.065 },
});
