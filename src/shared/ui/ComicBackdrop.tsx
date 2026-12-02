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
            colors={['#1D0D4A', '#130833', '#0E0626']}
            start={{ x: 0.12, y: 0 }}
            end={{ x: 0.88, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
          <LinearGradient
            colors={['rgba(124, 60, 255, 0.22)', 'rgba(124, 60, 255, 0)', 'rgba(67, 214, 230, 0.14)']}
            start={{ x: 0.92, y: 0.04 }}
            end={{ x: 0.08, y: 0.96 }}
            style={StyleSheet.absoluteFill}
          />
        </>
      ) : (
        <>
          <LinearGradient
            colors={['#FFFBF4', '#FFF8EC', '#FDF4E6']}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
          <LinearGradient
            colors={['rgba(124, 60, 255, 0.075)', 'rgba(255, 248, 236, 0)', 'rgba(216, 255, 62, 0.14)']}
            start={{ x: 0.95, y: 0.03 }}
            end={{ x: 0.05, y: 0.97 }}
            style={StyleSheet.absoluteFill}
          />
          <LinearGradient
            colors={['rgba(181, 142, 255, 0.055)', 'rgba(255, 248, 236, 0)', 'rgba(67, 214, 230, 0.07)']}
            start={{ x: 0.04, y: 0.42 }}
            end={{ x: 0.96, y: 0.72 }}
            style={StyleSheet.absoluteFill}
          />
        </>
      )}

      <Text maxFontSizeMultiplier={1} style={[styles.symbol, styles.symbolTopLeft, dark && styles.symbolDark]}>+</Text>
      <Text maxFontSizeMultiplier={1} style={[styles.symbol, styles.symbolMidRight, dark && styles.symbolDark]}>×</Text>
      <Text maxFontSizeMultiplier={1} style={[styles.symbol, styles.symbolBottomRight, dark && styles.symbolDark]}>√</Text>
    </View>
  );
});

const styles = StyleSheet.create({
  symbol: { position: 'absolute', fontFamily: fonts.display, color: colors.violet, opacity: 0.042 },
  symbolTopLeft: { left: 12, top: 92, fontSize: 28, transform: [{ rotate: '-14deg' }] },
  symbolMidRight: { right: 12, top: '48%', fontSize: 30, transform: [{ rotate: '14deg' }] },
  symbolBottomRight: { right: 18, bottom: 28, fontSize: 32, transform: [{ rotate: '-10deg' }] },
  symbolDark: { color: colors.lime, opacity: 0.08 },
});
