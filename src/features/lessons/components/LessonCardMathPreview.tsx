import { memo, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { parse, Path, SvgAst, type JsxAST } from 'react-native-svg';
import { colors } from '../../../shared/theme';
import type { RenderedMath } from '../../../shared/types';
import { flattenNativeMathSvg, prepareNativeMathSvg } from '../../math/utils/nativeMathSvg';

type Props = {
  rendered: RenderedMath;
  color?: string;
  maxWidth: number;
  maxHeight: number;
  unitPx?: number;
};

const SVG_OVERRIDE = { width: '100%', height: '100%' } as const;
const astCache = new Map<string, JsxAST | null>();

function getFallbackAst(rawSvg: string, color: string): { key: string; ast: JsxAST | null } {
  const xml = prepareNativeMathSvg(rawSvg, color);
  if (!xml) return { key: '', ast: null };
  if (astCache.has(xml)) return { key: xml, ast: astCache.get(xml) ?? null };
  let ast: JsxAST | null = null;
  try {
    ast = parse(xml);
  } catch {
    ast = null;
  }
  if (astCache.size > 300) astCache.clear();
  astCache.set(xml, ast);
  return { key: xml, ast };
}

/**
 * Ultra-lightweight 2-view native Skia SVG formula preview for Caiet lesson
 * cards. Fits real Fira Math fractions, roots, and limits inside compact card
 * pedestals with zero WebViews, zero nested scroll views, and locked 120fps.
 */
export const LessonCardMathPreview = memo(function LessonCardMathPreview({
  rendered,
  color = colors.ink,
  maxWidth,
  maxHeight,
  unitPx = 8.4,
}: Props) {
  const flat = useMemo(
    () => flattenNativeMathSvg(rendered.svg),
    [rendered.svg],
  );
  const fallback = useMemo(
    () => (flat ? null : getFallbackAst(rendered.svg, color)),
    [color, flat, rendered.svg],
  );

  const dims = useMemo(() => {
    const rawW = Math.max(12, rendered.widthEx * unitPx);
    const rawH = Math.max(13, rendered.heightEx * unitPx);
    const safeMaxW = Math.max(60, maxWidth);
    const safeMaxH = Math.max(20, maxHeight);
    const fitScale = Math.min(1, safeMaxW / rawW, safeMaxH / rawH);
    return {
      width: Math.max(12, Math.round(rawW * fitScale * 10) / 10),
      height: Math.max(13, Math.round(rawH * fitScale * 10) / 10),
    };
  }, [maxHeight, maxWidth, rendered.heightEx, rendered.widthEx, unitPx]);

  if (!flat && !fallback?.ast) return null;

  return (
    <View pointerEvents="none" style={[styles.box, dims]}>
      {flat ? (
        <Svg
          key={`${flat.viewBox}|${flat.d.length}|${flat.d.slice(0, 12)}|${color}`}
          width="100%"
          height="100%"
          viewBox={flat.viewBox}
          preserveAspectRatio="xMinYMid meet"
        >
          <Path d={flat.d} fill={color} stroke="none" />
        </Svg>
      ) : (
        <SvgAst key={fallback!.key} ast={fallback!.ast} override={SVG_OVERRIDE} />
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  box: {
    overflow: 'hidden',
    flexShrink: 1,
  },
});
