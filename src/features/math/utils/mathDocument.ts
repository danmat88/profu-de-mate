import type {
  GeometryVisual,
  GraphVisual,
  MathContentBlock,
  NumberLineVisual,
  RichContent,
  StructuredVisual,
  TableCell,
  TableVisual,
  VisualColor,
} from '../../../shared/types';
import { prepareRichContentForPresentation } from './mathContent.ts';

export type MathDocumentTone = 'violet' | 'cyan' | 'lime' | 'peach' | 'rose';
export type MathDocumentVariant = 'lesson' | 'problem' | 'alternate' | 'summary';

export type MathDocumentSection =
  | { kind: 'heading'; eyebrow: string; title: string; tone?: MathDocumentTone }
  | { kind: 'content'; content: RichContent }
  | { kind: 'note'; label: string; content: RichContent; tone?: MathDocumentTone }
  | { kind: 'section_title'; title: string; eyebrow?: string }
  | { kind: 'answer'; label?: string; caption?: string; content: RichContent }
  | { kind: 'takeaway'; index: number; content: RichContent; tone?: MathDocumentTone };

export type MathDocumentDefinition = {
  accessibilityLabel: string;
  variant: MathDocumentVariant;
  sections: MathDocumentSection[];
};

export type MathDocumentFonts = {
  bodyRegular?: string;
  bodyMedium?: string;
  bodySemibold?: string;
  display?: string;
};

const palette: Record<VisualColor, string> = {
  violet: '#7C3CFF',
  cyan: '#17A6B8',
  lime: '#78A300',
  peach: '#F06A43',
  rose: '#E33E5A',
};

const visualLabels: Record<StructuredVisual['kind'], string> = {
  geometry: 'DESEN GEOMETRIC',
  graph: 'GRAFIC',
  table: 'TABEL',
  number_line: 'AXĂ NUMERICĂ',
};

type RenderContext = { formula: number; visual: number };

function escapeDocumentHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeCssUrl(value: string | undefined): string | undefined {
  if (!value) return undefined;
  if (/^data:font\/(?:ttf|otf|woff2?);base64,[A-Za-z0-9+/=]+$/i.test(value)) {
    return value;
  }
  if (!/^(?:file|https?):\/\//i.test(value)) return undefined;
  return value.replace(/\\/g, '/').replace(/["'()\r\n]/g, (character) => encodeURIComponent(character));
}

function finite(value: number, fallback = 0) {
  return Number.isFinite(value) ? value : fallback;
}

function compactNumber(value: number) {
  if (Number.isInteger(value)) return String(value);
  return String(Number(value.toFixed(2))).replace('.', ',');
}

function finiteTicks(minimum: number, maximum: number, requestedStep: number, limit = 12) {
  const range = maximum - minimum;
  if (!Number.isFinite(range) || range <= 0 || !Number.isFinite(requestedStep) || requestedStep <= 0) return [];
  const multiplier = Math.max(1, Math.ceil(range / requestedStep / limit));
  const step = requestedStep * multiplier;
  const first = Math.ceil(minimum / step) * step;
  const values: number[] = [];
  for (let value = first; value <= maximum + step * 0.001 && values.length <= limit; value += step) {
    values.push(Math.abs(value) < step * 0.0001 ? 0 : Number(value.toFixed(8)));
  }
  return values;
}

function namespaceSvgIds(svg: string, namespace: string) {
  return svg
    .replace(/\bid="([^"]+)"/g, (_match, id: string) => `id="${namespace}-${id}"`)
    .replace(/\bhref="#([^"]+)"/g, (_match, id: string) => `href="#${namespace}-${id}"`)
    .replace(/\bxlink:href="#([^"]+)"/g, (_match, id: string) => `xlink:href="#${namespace}-${id}"`)
    .replace(/url\(#([^)]+)\)/g, (_match, id: string) => `url(#${namespace}-${id})`);
}

export function sanitizeDocumentSvg(svg: string, namespace: string) {
  if (!/^<svg\b[\s\S]*<\/svg>$/i.test(svg.trim())) return '';
  const cleaned = svg
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[\s\S]*?<\/style>/gi, '')
    .replace(/<foreignObject\b[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/<(?:iframe|object|embed)\b[\s\S]*?<\/(?:iframe|object|embed)>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*')/gi, '')
    .replace(/\s(?:href|xlink:href)\s*=\s*(?:"(?!#)[^"]*"|'(?!#)[^']*')/gi, '')
    .replace(/\s(?:data|aria)-[\w:-]+="[^"]*"/g, '')
    .replace(/<svg\b/i, '<svg aria-hidden="true" focusable="false"');
  return namespaceSvgIds(cleaned, namespace);
}

function mathDimensions(math: MathContentBlock) {
  const width = Math.max(0.7, finite(math.rendered.widthEx, 1) * 0.5);
  const height = Math.max(0.9, finite(math.rendered.heightEx, 1.8) * 0.5);
  const depth = Math.max(0, finite(math.rendered.depthEx ?? 0) * 0.5);
  return { width, height, depth };
}

function formulaSvg(math: MathContentBlock, context: RenderContext) {
  context.formula += 1;
  return sanitizeDocumentSvg(math.rendered.svg, `doc-${context.formula}`);
}

function inlineFormula(math: MathContentBlock, context: RenderContext, className = 'math-inline') {
  const svg = formulaSvg(math, context);
  if (!svg) return `<span class="math-missing">[formulă indisponibilă]</span>`;
  const size = mathDimensions(math);
  return `<span class="${className}" role="img" aria-label="${escapeDocumentHtml(math.spoken)}" style="--math-w:${size.width.toFixed(3)}em;--math-h:${size.height.toFixed(3)}em;--math-d:${size.depth.toFixed(3)}em">${svg}</span>`;
}

function displayFormula(math: MathContentBlock, context: RenderContext) {
  const svg = formulaSvg(math, context);
  if (!svg) return `<div class="math-missing">Formula nu a putut fi afișată.</div>`;
  const size = mathDimensions(math);
  const width = Math.max(2.4, size.width);
  const height = Math.max(1.1, size.height);
  const wide = width > 24 ? ' is-wide' : '';
  return `<div class="math-display${wide}" role="img" aria-label="${escapeDocumentHtml(math.spoken)}"><span class="math-canvas" style="--math-w:${width.toFixed(3)}em;--math-h:${height.toFixed(3)}em;--math-ratio:${(width / height).toFixed(4)}">${svg}</span></div>`;
}

function isInlineFormula(math: MathContentBlock, hasTextNeighbor: boolean) {
  if (!hasTextNeighbor) return false;
  if (/\\begin\{|\\(?:aligned|cases|matrix|pmatrix|bmatrix|array|gathered|split|frac|dfrac|lim|sum|int|prod)\b/.test(math.latex)) return false;
  return math.rendered.widthEx <= 16 && math.rendered.heightEx <= 3.1;
}

type SubproblemGroup = { label?: string; content: RichContent };

const PROSE_BEFORE_SUBPOINT_RE = /(?:^|\s)(?:punctul|punctele|subpunctul|subpunctele|cerința|cerințele|cazul|cazurile|varianta|variantele|la|din|de|pentru|vezi|conform|după|între)\s*$/iu;

function hasUnclosedOpenParen(text: string): boolean {
  let depth = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '(') depth += 1;
    else if (text[i] === ')') depth = Math.max(0, depth - 1);
  }
  return depth > 0;
}

function splitSubproblems(content: RichContent): SubproblemGroup[] {
  const groups: SubproblemGroup[] = [];
  let current: SubproblemGroup = { content: [] };
  const labelPattern = /(?:^|\s)((?:[a-zăâîșț]|(?:x(?:i{1,2})?|ix|v?i{1,3}|iv|v)|\d{1,2})\))(?:\s+|$)/giu;
  const extractValidLabels = (source: string) => {
    const out: { label: string; start: number }[] = [];
    for (const match of source.matchAll(labelPattern)) {
      const matchStart = match.index ?? 0;
      const labelOffset = match[0].indexOf(match[1]);
      const start = matchStart + labelOffset;
      const prefix = source.slice(0, start);
      if (hasUnclosedOpenParen(prefix)) continue;
      if (PROSE_BEFORE_SUBPOINT_RE.test(prefix)) continue;
      out.push({ label: match[1], start });
    }
    return out;
  };
  const documentLabelCount = content.reduce((count, block) => block.type === 'text'
    ? count + extractValidLabels(block.text.trim()).length
    : count, 0);
  content.forEach((block) => {
    if (block.type !== 'text') {
      current.content.push(block);
      return;
    }
    const source = block.text.trim();
    const labels = extractValidLabels(source);
    const beginsWithLabel = labels[0]?.start === 0;
    if (labels.length > 0 && (documentLabelCount > 1 || beginsWithLabel)) {
      let cursor = 0;
      labels.forEach((match, index) => {
        const before = source.slice(cursor, match.start).trim();
        if (before) current.content.push({ ...block, text: before });
        if (current.label || current.content.length > 0) groups.push(current);
        current = { label: match.label, content: [] };
        const nextStart = index + 1 < labels.length ? labels[index + 1].start : source.length;
        const after = source.slice(match.start + match.label.length, nextStart).trim();
        if (after) current.content.push({ ...block, text: after });
        cursor = nextStart;
      });
      return;
    }

    const startMatch = source.match(/^((?:[a-zăâîșț]|(?:x(?:i{1,2})?|ix|v?i{1,3}|iv|v)|\d{1,2})[.:])(?:\s+|$)(.*)$/iu);
    if (startMatch) {
      if (current.label || current.content.length > 0) groups.push(current);
      current = { label: startMatch[1], content: [] };
      if (startMatch[2]) current.content.push({ ...block, text: startMatch[2] });
      return;
    }

    current.content.push(block);
  });
  if (current.label || current.content.length > 0) groups.push(current);
  return groups;
}

function renderCoreContent(content: RichContent, context: RenderContext) {
  const prepared = prepareRichContentForPresentation(content);
  const output: string[] = [];
  let paragraph: string[] = [];
  let displays: string[] = [];

  const flushParagraph = () => {
    if (paragraph.length > 0) output.push(`<p>${paragraph.join(' ').replace(/\s+([,.;:!?…])/g, '$1')}</p>`);
    paragraph = [];
  };
  const flushDisplays = () => {
    if (displays.length > 0) output.push(`<div class="derivation">${displays.join('')}</div>`);
    displays = [];
  };

  prepared.forEach((block, index) => {
    if (block.type === 'visual') {
      flushParagraph();
      flushDisplays();
      output.push(renderVisual(block.visual, block.spoken, context));
      return;
    }
    if (block.type === 'text') {
      flushDisplays();
      const text = block.text.trim();
      if (text) paragraph.push(escapeDocumentHtml(text));
      return;
    }

    const previous = prepared[index - 1];
    const next = prepared[index + 1];
    const hasTextNeighbor = previous?.type === 'text' || next?.type === 'text';
    // A run of formulas represents successive calculations, not two words in
    // one sentence. Keep a single compact expression inline with prose, but
    // render adjacent formulas as a readable, vertically separated derivation.
    const belongsToFormulaRun = previous?.type === 'math' || next?.type === 'math';
    if (!belongsToFormulaRun && isInlineFormula(block, hasTextNeighbor)) {
      flushDisplays();
      paragraph.push(inlineFormula(block, context));
      return;
    }
    flushParagraph();
    displays.push(displayFormula(block, context));
  });
  flushParagraph();
  flushDisplays();
  return output.join('');
}

export function renderRichMathDocument(content: RichContent, context: RenderContext = { formula: 0, visual: 0 }) {
  const groups = splitSubproblems(content);
  if (!groups.some((group) => group.label)) return renderCoreContent(content, context);
  return groups.map((group) => group.label
    ? `<div class="subproblem"><span class="subproblem-label">${escapeDocumentHtml(group.label)}</span><div class="subproblem-content">${renderCoreContent(group.content, context)}</div></div>`
    : renderCoreContent(group.content, context)).join('');
}

function renderGeometry(visual: GeometryVisual) {
  const width = 320;
  const height = 220;
  const padding = 28;
  const points = new Map(visual.points.map((point) => [point.id, {
    ...point,
    px: padding + finite(point.x) / 100 * (width - padding * 2),
    py: padding + finite(point.y) / 100 * (height - padding * 2),
  }]));
  const polygons = visual.polygons.map((polygon) => {
    const coordinates = polygon.points.map((id) => points.get(id)).filter(Boolean).map((point) => `${point!.px.toFixed(2)},${point!.py.toFixed(2)}`).join(' ');
    return `<polygon points="${coordinates}" fill="${palette[polygon.color]}" fill-opacity=".14" stroke="${palette[polygon.color]}" stroke-width="1.5"/>`;
  }).join('');
  const circles = visual.circles.map((circle) => {
    const center = points.get(circle.center);
    if (!center) return '';
    const radius = finite(circle.radius) / 100 * (width - padding * 2);
    return `<circle cx="${center.px}" cy="${center.py}" r="${radius}" fill="none" stroke="${palette[circle.color]}" stroke-width="2.5"/>`;
  }).join('');
  const segments = visual.segments.map((segment) => {
    const from = points.get(segment.from);
    const to = points.get(segment.to);
    if (!from || !to) return '';
    return `<line x1="${from.px}" y1="${from.py}" x2="${to.px}" y2="${to.py}" stroke="${palette[segment.color]}" stroke-width="3" ${segment.style === 'dashed' ? 'stroke-dasharray="8 6"' : ''} stroke-linecap="round"/>`;
  }).join('');
  const pointNodes = visual.points.map((point) => {
    const resolved = points.get(point.id)!;
    return `<g><circle cx="${resolved.px}" cy="${resolved.py}" r="4.5" fill="#FFFFFF" stroke="#171337" stroke-width="2.2"/>${point.label ? `<text x="${resolved.px + 8}" y="${resolved.py - 8}" class="visual-svg-label">${escapeDocumentHtml(point.label)}</text>` : ''}</g>`;
  }).join('');
  return `<svg viewBox="0 0 ${width} ${height}" aria-hidden="true"><rect width="${width}" height="${height}" rx="18" fill="#FBF9FF"/>${polygons}${circles}${segments}${pointNodes}</svg>`;
}

function renderGraph(visual: GraphVisual) {
  const width = 320;
  const height = 230;
  const plot = { left: 38, right: 14, top: 15, bottom: 32 };
  const plotWidth = width - plot.left - plot.right;
  const plotHeight = height - plot.top - plot.bottom;
  const mapX = (value: number) => plot.left + (value - visual.xMin) / (visual.xMax - visual.xMin) * plotWidth;
  const mapY = (value: number) => plot.top + (visual.yMax - value) / (visual.yMax - visual.yMin) * plotHeight;
  const xTicks = finiteTicks(visual.xMin, visual.xMax, visual.xStep);
  const yTicks = finiteTicks(visual.yMin, visual.yMax, visual.yStep);
  const axisX = visual.yMin <= 0 && visual.yMax >= 0 ? mapY(0) : height - plot.bottom;
  const axisY = visual.xMin <= 0 && visual.xMax >= 0 ? mapX(0) : plot.left;
  const gridX = xTicks.map((tick) => `<line x1="${mapX(tick)}" y1="${plot.top}" x2="${mapX(tick)}" y2="${height - plot.bottom}" class="visual-grid"/><text x="${mapX(tick)}" y="${height - 10}" text-anchor="middle" class="visual-tick">${escapeDocumentHtml(compactNumber(tick))}</text>`).join('');
  const gridY = yTicks.map((tick) => `<line x1="${plot.left}" y1="${mapY(tick)}" x2="${width - plot.right}" y2="${mapY(tick)}" class="visual-grid"/>${tick === 0 ? '' : `<text x="${plot.left - 7}" y="${mapY(tick) + 4}" text-anchor="end" class="visual-tick">${escapeDocumentHtml(compactNumber(tick))}</text>`}`).join('');
  const series = visual.series.map((item) => `<polyline points="${item.points.map((point) => `${mapX(point.x)},${mapY(point.y)}`).join(' ')}" fill="none" stroke="${palette[item.color]}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`).join('');
  return `<svg viewBox="0 0 ${width} ${height}" aria-hidden="true"><rect width="${width}" height="${height}" rx="18" fill="#FBF9FF"/>${gridX}${gridY}<line x1="${plot.left}" y1="${axisX}" x2="${width - plot.right}" y2="${axisX}" class="visual-axis"/><line x1="${axisY}" y1="${plot.top}" x2="${axisY}" y2="${height - plot.bottom}" class="visual-axis"/>${series}<text x="${width - plot.right}" y="${axisX - 7}" text-anchor="end" class="visual-svg-label">x</text><text x="${axisY + 7}" y="${plot.top + 11}" class="visual-svg-label">y</text></svg>`;
}

function renderNumberLine(visual: NumberLineVisual) {
  const width = 320;
  const height = 132;
  const left = 22;
  const right = width - 22;
  const axisY = 62;
  const mapX = (value: number) => left + (value - visual.min) / (visual.max - visual.min) * (right - left);
  const ticks = finiteTicks(visual.min, visual.max, visual.step, 14);
  const intervals = visual.intervals.map((interval) => {
    const color = palette[interval.color];
    return `<g><line x1="${mapX(interval.start)}" y1="${axisY - 16}" x2="${mapX(interval.end)}" y2="${axisY - 16}" stroke="${color}" stroke-width="6.5" stroke-linecap="round"/><circle cx="${mapX(interval.start)}" cy="${axisY - 16}" r="5" fill="${interval.startClosed ? color : '#FFFFFF'}" stroke="${color}" stroke-width="2.4"/><circle cx="${mapX(interval.end)}" cy="${axisY - 16}" r="5" fill="${interval.endClosed ? color : '#FFFFFF'}" stroke="${color}" stroke-width="2.4"/></g>`;
  }).join('');
  const tickNodes = ticks.map((tick) => `<g><line x1="${mapX(tick)}" y1="${axisY - 5}" x2="${mapX(tick)}" y2="${axisY + 6}" stroke="#7A6B99" stroke-width="1.5"/><text x="${mapX(tick)}" y="${axisY + 24}" text-anchor="middle" class="visual-tick">${escapeDocumentHtml(compactNumber(tick))}</text></g>`).join('');
  const markers = visual.markers.map((marker) => {
    const color = palette[marker.color];
    return `<g><circle cx="${mapX(marker.value)}" cy="${axisY}" r="6" fill="${marker.closed ? color : '#FFFFFF'}" stroke="${color}" stroke-width="2.8"/><text x="${mapX(marker.value)}" y="${axisY + 46}" text-anchor="middle" class="visual-svg-label">${escapeDocumentHtml(marker.label)}</text></g>`;
  }).join('');
  return `<svg viewBox="0 0 ${width} ${height}" aria-hidden="true"><rect width="${width}" height="${height}" rx="18" fill="#FBF9FF"/><line x1="${left}" y1="${axisY}" x2="${right}" y2="${axisY}" class="visual-axis"/><polygon points="${right},${axisY} ${right - 9},${axisY - 5} ${right - 9},${axisY + 5}" fill="#7A6B99"/>${intervals}${tickNodes}${markers}</svg>`;
}

function renderTableCell(cell: TableCell, context: RenderContext) {
  if ('rendered' in cell) {
    const math: MathContentBlock = { type: 'math', text: '', latex: cell.latex, spoken: cell.spoken, rendered: cell.rendered };
    return inlineFormula(math, context, 'table-math');
  }
  return escapeDocumentHtml(cell.text);
}

function renderTable(visual: TableVisual, context: RenderContext) {
  const head = visual.headers.map((header) => `<th scope="col">${escapeDocumentHtml(header)}</th>`).join('');
  const rows = visual.rows.map((row) => `<tr>${row.cells.map((cell) => `<td>${renderTableCell(cell, context)}</td>`).join('')}</tr>`).join('');
  return `<div class="table-scroll"><table><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div>`;
}

function renderVisual(visual: StructuredVisual, spoken: string, context: RenderContext) {
  context.visual += 1;
  const canvas = visual.kind === 'geometry' ? renderGeometry(visual)
    : visual.kind === 'graph' ? renderGraph(visual)
      : visual.kind === 'number_line' ? renderNumberLine(visual)
        : renderTable(visual, context);
  return `<figure class="structured-visual" role="img" aria-label="${escapeDocumentHtml(spoken)}"><figcaption><span>${visualLabels[visual.kind]}</span><strong>${escapeDocumentHtml(visual.title)}</strong></figcaption><div class="visual-canvas">${canvas}</div></figure>`;
}

function renderSection(section: MathDocumentSection, context: RenderContext) {
  if (section.kind === 'heading') {
    return `<header class="document-heading tone-${section.tone ?? 'cyan'}"><span>${escapeDocumentHtml(section.eyebrow)}</span><h1>${escapeDocumentHtml(section.title)}</h1></header>`;
  }
  if (section.kind === 'content') return `<section class="document-content">${renderRichMathDocument(section.content, context)}</section>`;
  if (section.kind === 'note') return `<aside class="document-note tone-${section.tone ?? 'lime'}"><div class="note-head"><i>✦</i><strong>${escapeDocumentHtml(section.label)}</strong></div><div class="note-body">${renderRichMathDocument(section.content, context)}</div></aside>`;
  if (section.kind === 'section_title') return `<header class="section-heading">${section.eyebrow ? `<span>${escapeDocumentHtml(section.eyebrow)}</span>` : ''}<h2>${escapeDocumentHtml(section.title)}</h2></header>`;
  if (section.kind === 'answer') return `<section class="answer-section">${section.label ? `<span class="answer-label">${escapeDocumentHtml(section.label)}</span>` : ''}<div>${section.caption ? `<small>${escapeDocumentHtml(section.caption)}</small>` : ''}${renderRichMathDocument(section.content, context)}</div></section>`;
  return `<section class="takeaway tone-${section.tone ?? (section.index % 2 === 0 ? 'peach' : 'cyan')}"><span>${String(section.index).padStart(2, '0')}</span><div>${renderRichMathDocument(section.content, context)}</div></section>`;
}

export function buildMathDocumentMarkup(definition: MathDocumentDefinition) {
  const context: RenderContext = { formula: 0, visual: 0 };
  return definition.sections.map((section) => renderSection(section, context)).join('');
}

export function deriveMathDocumentBaseUrl(fonts: MathDocumentFonts = {}): string {
  const candidates = [fonts.bodyRegular, fonts.bodyMedium, fonts.bodySemibold, fonts.display];
  for (const raw of candidates) {
    if (!raw) continue;
    const normalized = raw.replace(/\\/g, '/');
    if (!/^file:\/\//i.test(normalized)) continue;
    const lastSlash = normalized.lastIndexOf('/');
    if (lastSlash >= 'file:///'.length - 1) {
      return normalized.slice(0, lastSlash + 1);
    }
  }
  return 'about:blank';
}

function fontFace(name: string, url: string | undefined, weight: number) {
  const safeUrl = escapeCssUrl(url);
  return safeUrl ? `@font-face{font-family:${name};src:url("${safeUrl}") format("truetype");font-weight:${weight};font-style:normal;font-display:block}` : '';
}

function documentCss(fonts: MathDocumentFonts, readingScale = 1) {
  const scalePercent = Math.round(Math.min(1.35, Math.max(0.95, readingScale)) * 100);
  return `${fontFace('DocumentBody', fonts.bodyRegular, 400)}${fontFace('DocumentBody', fonts.bodyMedium, 500)}${fontFace('DocumentBody', fonts.bodySemibold, 600)}${fontFace('DocumentDisplay', fonts.display, 700)}
:root{color-scheme:light;font-size:${scalePercent}%;transition:font-size 160ms ease-out;--ink:#171337;--ink-body:#231C42;--ink-soft:#5E567A;--paper:#FFFFFF;--canvas:#FFF8EC;--violet:#7C3CFF;--violet-deep:#4B1FB8;--violet-soft:#EFE7FF;--lime:#D8FF3E;--lime-deep:#4B6E00;--cyan:#17A6B8;--cyan-deep:#0E7080;--peach:#F06A43;--peach-deep:#B33B22;--gold:#FFD447;--rose:#E33E5A;--rose-deep:#A81E46;--line:#EAE2FA;--body:DocumentBody,system-ui,-apple-system,sans-serif;--display:DocumentDisplay,DocumentBody,system-ui,sans-serif}
*{box-sizing:border-box}
html,body{width:100%;max-width:100%;margin:0;min-height:100%;overflow-x:hidden;background:transparent;color:var(--ink);font-family:var(--body);-webkit-font-smoothing:antialiased;-webkit-text-size-adjust:100%;text-rendering:optimizeLegibility}
::-webkit-scrollbar{width:3.5px;height:3.5px}
::-webkit-scrollbar-track{background:transparent}
::-webkit-scrollbar-thumb{background:rgba(124,60,255,.22);border-radius:999px}
body{padding:0}
body.lesson,body.summary{background-color:#FFFFFF;background-image:radial-gradient(rgba(124,60,255,.07) 1.05px,transparent 1.05px);background-size:20px 20px}
body.problem,body.alternate{background-color:#FFFFFF}
button,a{display:none}
#document{width:100%;max-width:100%;overflow-x:hidden;padding:12px 14px 18px;opacity:1;transform:none}
.document-heading{margin:0 0 11px;padding:1px 0 10px;border-bottom:1px solid rgba(124,60,255,.10);position:relative}
.document-heading>span{display:inline-flex;align-items:center;gap:5px;padding:3px 9px;border-radius:999px;border:1px solid rgba(255,255,255,.92);box-shadow:0 2px 6px -2px rgba(58,18,168,.10),inset 0 1px 2px rgba(255,255,255,.96);font-size:.63rem;font-weight:600;letter-spacing:.08em;text-transform:uppercase}
.document-heading>span:before{content:'';width:6px;height:6px;border-radius:999px;background:var(--cyan)}
.document-heading.tone-cyan>span{background:#E5FAFD;color:var(--cyan-deep)}
.document-heading.tone-peach>span{background:#FFEEE7;color:var(--peach-deep)}.document-heading.tone-peach>span:before{background:var(--peach)}
.document-heading.tone-lime>span{background:#F1FFC4;color:var(--lime-deep)}.document-heading.tone-lime>span:before{background:#86BA00}
.document-heading.tone-violet>span{background:#EFE7FF;color:var(--violet-deep)}.document-heading.tone-violet>span:before{background:var(--violet)}
.document-heading.tone-rose>span{background:#FFE7ED;color:var(--rose-deep)}.document-heading.tone-rose>span:before{background:var(--rose)}
.document-heading h1{margin:6px 0 0;max-width:32ch;font-family:var(--display);font-size:1.22rem;line-height:1.22;letter-spacing:-.014em;color:var(--ink)}
.document-content{min-width:0;max-width:100%;font-size:.96rem;font-weight:400;line-height:1.64;letter-spacing:.002em;color:var(--ink-body)}
.document-content p,.document-note p,.takeaway p,.answer-section p{margin:0 0 9px}
.document-content p:last-child,.document-note p:last-child,.takeaway p:last-child,.answer-section p:last-child{margin-bottom:0}
.math-inline{display:inline-block;width:calc(var(--math-w) + 10px);height:calc(var(--math-h) + 3px);max-width:100%;padding:1px 5px;border-radius:6px;border:1px solid rgba(124,60,255,.13);background:rgba(124,60,255,.06);vertical-align:calc(-1 * var(--math-d) - 1.5px);margin:0 .1em;white-space:nowrap}
.table-math{display:inline-block;width:var(--math-w);height:var(--math-h);max-width:100%;vertical-align:calc(-1 * var(--math-d));margin:0 .06em;white-space:nowrap}
.math-inline svg,.table-math svg,.math-canvas svg{display:block;width:100%;height:100%;color:var(--ink)}
.derivation{margin:9px 0;padding:10px 11px 10px 15px;border-radius:16px;border:1px solid rgba(124,60,255,.13);background:linear-gradient(180deg,#FDFCFF 0%,#F6F1FF 100%);box-shadow:0 4px 12px -5px rgba(68,24,184,.10),inset 0 1.5px 3px rgba(255,255,255,.98);position:relative;overflow:hidden}
.derivation:after{content:'';position:absolute;top:9px;bottom:9px;left:6px;width:3px;border-radius:999px;background:linear-gradient(180deg,#9A61FF 0%,#6824F2 100%)}
.math-display{width:100%;max-width:100%;overflow:hidden;padding:2px 0;text-align:center}
.math-display+.math-display{margin-top:7px;padding-top:8px;border-top:1px dashed rgba(124,60,255,.17)}
.math-canvas{display:inline-block;width:min(var(--math-w),100%);max-width:100%;height:auto;aspect-ratio:var(--math-ratio);vertical-align:middle}
.math-display.is-wide{overflow-x:auto;overflow-y:hidden;overscroll-behavior-inline:contain;scrollbar-width:thin;text-align:left;padding-right:16px;background-image:linear-gradient(to left,rgba(246,241,255,.96),rgba(246,241,255,0));background-repeat:no-repeat;background-position:right center;background-size:24px 100%}
.math-display.is-wide .math-canvas{width:var(--math-w);max-width:none;min-width:var(--math-w)}
.math-display.is-wide:after{content:'Glisează formula →';display:block;position:sticky;left:0;width:max-content;margin:6px 0 0 auto;padding:2px 8px;border-radius:999px;border:1px solid rgba(124,60,255,.15);background:rgba(243,236,255,.94);color:var(--violet-deep);font-size:.6rem;font-weight:600;letter-spacing:.02em}
.math-missing{color:var(--rose);font-weight:600}
.subproblem{display:grid;grid-template-columns:26px minmax(0,1fr);column-gap:9px;row-gap:6px;align-items:start;padding:10px 11px;margin-bottom:9px;border-radius:17px;border:1px solid rgba(124,60,255,.11);background:linear-gradient(180deg,#FFFFFF 0%,#FAF7FF 100%);box-shadow:0 4px 12px -5px rgba(58,18,168,.09),inset 0 1.5px 3px rgba(255,255,255,.98)}
.subproblem:last-child{margin-bottom:0}
.subproblem-label{grid-column:1;grid-row:1;width:26px;height:26px;display:grid;place-items:center;border-radius:9px;border:1px solid rgba(255,255,255,.36);background:linear-gradient(145deg,#9456FF 0%,#6824F2 100%);box-shadow:0 3px 8px -2px rgba(84,26,212,.32),inset 0 1.5px 2.5px rgba(255,255,255,.44);font-family:var(--display);font-size:.78rem;color:#FFFFFF}
.subproblem-content{display:contents}
.subproblem-content>*{grid-column:1 / -1;min-width:0;max-width:100%}
.subproblem-content>p:first-child{grid-column:2;grid-row:1;margin:0;padding-top:1px}
.subproblem-content>.derivation{margin:2px 0 0;padding:8px 10px 8px 13px;border-radius:13px}
.subproblem-content>.derivation:after{top:7px;bottom:7px;left:5px;width:2.5px}
.subproblem-content .math-display{text-align:center;padding:1px 0}
.document-note{margin:12px 0 2px;padding:11px 13px;border:1px solid rgba(138,188,16,.24);border-radius:17px;box-shadow:0 6px 15px -6px rgba(98,144,0,.15),inset 0 1.5px 3px rgba(255,255,255,.96);background:linear-gradient(145deg,#FBFFEB 0%,#F1FFCC 100%);color:var(--ink-body)}
.document-note.tone-cyan{border-color:rgba(24,166,184,.22);background:linear-gradient(145deg,#F3FEFF 0%,#E0F7FC 100%);box-shadow:0 6px 15px -6px rgba(14,132,158,.14),inset 0 1.5px 3px rgba(255,255,255,.96)}
.document-note.tone-peach{border-color:rgba(240,106,67,.22);background:linear-gradient(145deg,#FFF9F5 0%,#FFEBE2 100%);box-shadow:0 6px 15px -6px rgba(186,72,46,.14),inset 0 1.5px 3px rgba(255,255,255,.96)}
.note-head{display:flex;align-items:center;gap:7px;margin-bottom:6px}
.note-head>i{width:22px;height:22px;display:grid;place-items:center;border-radius:8px;border:1px solid rgba(255,255,255,.88);box-shadow:0 3px 7px -2px rgba(96,138,0,.26),inset 0 1px 2px rgba(255,255,240,.92);background:linear-gradient(145deg,#EEFF7E 0%,#D6FC34 58%,#B8E90B 100%);font-style:normal;color:#273B00;font-size:.7rem;line-height:1;flex-shrink:0}
.document-note.tone-cyan .note-head>i{background:linear-gradient(145deg,#7EF1FB 0%,#3ED2E4 58%,#19B2C6 100%);box-shadow:0 3px 7px -2px rgba(14,132,158,.26),inset 0 1px 2px rgba(255,255,255,.86);color:#093E48}
.document-note.tone-peach .note-head>i{background:linear-gradient(145deg,#FFB596 0%,#FF8A65 58%,#E9613D 100%);box-shadow:0 3px 7px -2px rgba(186,72,46,.26),inset 0 1px 2px rgba(255,248,242,.82);color:#FFFFFF}
.note-head strong{font-size:.65rem;font-weight:600;letter-spacing:.09em;color:var(--lime-deep)}
.document-note.tone-cyan .note-head strong{color:var(--cyan-deep)}
.document-note.tone-peach .note-head strong{color:var(--peach-deep)}
.note-body{min-width:0;max-width:100%}
.document-note .document-content,.document-note p{font-size:.88rem;font-weight:500;line-height:1.54}
.document-note .math-inline{background:rgba(255,255,255,.88);border-color:rgba(128,178,0,.22)}
.document-note .derivation{margin:7px 0 0;padding:8px 10px;border-radius:13px;background:rgba(255,255,255,.82);border:1px solid rgba(138,188,16,.22);box-shadow:none}
.document-note .derivation:after{display:none}
.document-note .math-display.is-wide{background-image:linear-gradient(to left,rgba(255,255,255,.94),rgba(255,255,255,0))}
.section-heading{margin:14px 0 9px;padding-bottom:7px;border-bottom:1px solid rgba(124,60,255,.10)}
.section-heading:first-child{margin-top:0}
.section-heading>span{display:inline-block;padding:2.5px 9px;border-radius:999px;background:var(--violet-soft);border:1px solid rgba(124,60,255,.12);color:var(--violet-deep);font-size:.61rem;font-weight:600;letter-spacing:.09em;text-transform:uppercase}
.section-heading h2{margin:0;font-family:var(--display);font-size:1.12rem;line-height:1.22;color:var(--ink)}
.section-heading>span+h2{margin-top:6px}
.answer-section{padding:13px 13px;margin:0 0 14px;border:1.15px solid rgba(124,60,255,.17);border-radius:20px;box-shadow:0 9px 22px -8px rgba(72,26,184,.16),inset 0 2px 4px rgba(255,255,255,.98),inset 0 -4px 10px rgba(108,66,216,.08);background:linear-gradient(155deg,#F4EDFF 0%,#FFFFFF 52%,#F9F6FF 100%);position:relative}
.answer-label{display:inline-flex;align-items:center;gap:4px;margin-bottom:7px;padding:3.5px 11px;border-radius:999px;border:1px solid rgba(255,255,240,.88);box-shadow:0 3px 8px -2px rgba(104,148,0,.26),inset 0 1.5px 2.5px rgba(255,255,244,.92);background:linear-gradient(135deg,#F0FF82 0%,#D8FF3E 58%,#BCEF14 100%);color:var(--ink);font-size:.64rem;font-weight:600;letter-spacing:.085em}
.answer-section small{display:block;margin-bottom:8px;color:var(--ink-soft);font-size:.75rem;font-weight:500;line-height:1.4}
.answer-section .derivation{margin:0;padding:10px 11px 10px 15px;border-radius:15px;background:#FFFFFF;border-color:rgba(124,60,255,.13);box-shadow:0 4px 12px -5px rgba(72,26,184,.09),inset 0 1.5px 3px rgba(255,255,255,.98)}
.answer-section .subproblem{background:#FFFFFF;padding:9px 10px;margin-bottom:8px;border-radius:15px}
.answer-section .subproblem:last-child{margin-bottom:0}
.answer-section .math-display{text-align:center;padding:2px 0}
.takeaway{display:grid;grid-template-columns:32px minmax(0,1fr);gap:11px;align-items:start;padding:11px 13px;margin-bottom:9px;border:1px solid rgba(124,60,255,.12);border-radius:18px;box-shadow:0 6px 15px -6px rgba(58,18,168,.10),inset 0 1.5px 3px rgba(255,255,255,.98);background:linear-gradient(145deg,#FFFFFF 0%,#FAF7FF 100%)}
.takeaway.tone-cyan{border-color:rgba(24,166,184,.18);background:linear-gradient(145deg,#F5FEFF 0%,#E8FAFE 100%);box-shadow:0 6px 15px -6px rgba(14,132,158,.12),inset 0 1.5px 3px rgba(255,255,255,.98)}
.takeaway.tone-peach{border-color:rgba(240,106,67,.18);background:linear-gradient(145deg,#FFF9F6 0%,#FFEEE7 100%);box-shadow:0 6px 15px -6px rgba(186,72,46,.12),inset 0 1.5px 3px rgba(255,255,255,.98)}
.takeaway.tone-lime{border-color:rgba(138,188,16,.22);background:linear-gradient(145deg,#FBFFEE 0%,#F1FFD1 100%);box-shadow:0 6px 15px -6px rgba(96,142,0,.12),inset 0 1.5px 3px rgba(255,255,255,.98)}
.takeaway:last-child{margin-bottom:0}
.takeaway>span{width:30px;height:30px;display:grid;place-items:center;border-radius:10px;border:1px solid rgba(255,255,255,.86);box-shadow:0 3px 8px -2px rgba(14,132,158,.24),inset 0 1.5px 2.5px rgba(255,255,255,.82);background:linear-gradient(145deg,#7FF1FB 0%,#3DD2E4 60%,#1AB2C6 100%);color:#0A3E48;font-family:var(--display);font-size:.78rem;font-weight:700}
.takeaway.tone-peach>span{background:linear-gradient(145deg,#FFB596 0%,#FF8B66 60%,#EB643F 100%);box-shadow:0 3px 8px -2px rgba(186,72,46,.26),inset 0 1.5px 2.5px rgba(255,248,242,.78);color:#FFFFFF}
.takeaway.tone-lime>span{background:linear-gradient(145deg,#EEFF7E 0%,#D6FC34 60%,#B8E90B 100%);box-shadow:0 3px 8px -2px rgba(96,142,0,.24),inset 0 1.5px 2.5px rgba(255,255,240,.88);color:#273B00}
.takeaway>div{font-size:.91rem;font-weight:500;line-height:1.54;color:var(--ink-body);padding-top:1px}
.takeaway .math-inline{background:rgba(255,255,255,.88)}
.takeaway .derivation{margin:6px 0 0;padding:7px 9px;border-radius:12px;background:rgba(255,255,255,.84);box-shadow:none}
.takeaway .derivation:after{display:none}
.structured-visual{width:100%;min-width:0;max-width:100%;margin:11px 0;padding:0;overflow:hidden}
.structured-visual figcaption{display:flex;align-items:center;gap:7px;margin-bottom:6px}
.structured-visual figcaption span{padding:2.5px 8px;border-radius:999px;border:1px solid rgba(124,60,255,.14);background:var(--violet-soft);color:var(--violet-deep);font-size:.61rem;font-weight:600;letter-spacing:.075em}
.structured-visual figcaption strong{font-family:var(--display);font-size:.86rem;color:var(--ink)}
.visual-canvas{overflow:hidden;border-radius:18px;border:1px solid rgba(124,60,255,.14);box-shadow:0 6px 16px -6px rgba(58,18,168,.11),inset 0 1.5px 3px rgba(255,255,255,.98);background:#FFFFFF}
.visual-canvas>svg{display:block;width:100%;height:auto}
.visual-grid{stroke:#EAE3FA;stroke-width:1}.visual-axis{stroke:#7A6B99;stroke-width:1.6}.visual-svg-label{fill:var(--ink);font:600 13px var(--body)}.visual-tick{fill:var(--ink-soft);font:400 11px var(--body)}
.table-scroll{width:100%;min-width:0;max-width:100%;overflow-x:auto;overscroll-behavior-inline:contain;scrollbar-width:thin;border-radius:16px;border:1px solid rgba(124,60,255,.14);box-shadow:0 6px 14px -6px rgba(58,18,168,.10);background:#FFFFFF}
.table-scroll.is-wide:after{content:'Glisează tabelul →';display:block;position:sticky;left:0;width:max-content;margin:5px 7px 5px auto;padding:2px 8px;border-radius:999px;border:1px solid rgba(124,60,255,.15);background:#F3ECFF;color:var(--violet-deep);font-size:.6rem;font-weight:600;letter-spacing:.02em}
.table-scroll table{width:100%;min-width:max-content;border-collapse:collapse}
.table-scroll th,.table-scroll td{min-width:80px;padding:8px 9px;border-right:1px solid var(--line);border-bottom:1px solid var(--line);text-align:center}
.table-scroll th:last-child,.table-scroll td:last-child{border-right:none}
.table-scroll tbody tr:last-child td{border-bottom:none}
.table-scroll tbody tr:nth-child(even) td{background:rgba(124,60,255,.025)}
.table-scroll th{background:linear-gradient(180deg,#F5EFFF 0%,#EDE3FF 100%);color:var(--violet-deep);font-size:.75rem;font-weight:600}.table-scroll td{font-size:.84rem}.table-math{font-size:.9rem}
.problem #document,.alternate #document{padding:11px 10px 18px}
.problem .document-content,.alternate .document-content{font-size:.96rem;line-height:1.64}
.summary #document{padding:12px 13px 18px}.summary .document-content{font-size:.94rem;line-height:1.6}
@media(max-width:350px){#document{padding-left:11px;padding-right:11px}.document-heading h1{font-size:1.14rem}.document-content{font-size:.91rem}}
@media(prefers-reduced-motion:reduce){#document{transition:none;transform:none}}`;
}

function safeScriptJson(value: string) {
  return JSON.stringify(value).replace(/<\//g, '<\\/');
}

export function buildMathDocumentHtml(
  definition: MathDocumentDefinition,
  fonts: MathDocumentFonts = {},
  preparedMarkup = buildMathDocumentMarkup(definition),
  readingScale = 1,
) {
  const markup = preparedMarkup;
  const label = escapeDocumentHtml(definition.accessibilityLabel);
  return `<!doctype html><html lang="ro"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; font-src file: data: http: https:; img-src file: data:; connect-src 'none'; media-src 'none'; frame-src 'none';"><style>${documentCss(fonts, readingScale)}</style></head><body class="${definition.variant}"><main id="document" role="document" aria-label="${label}">${markup}</main><script>(function(){var root=document.getElementById('document');var lastMore=null;var lastHScroll=null;var scrollRaf=0;function syncWide(){if(!root||typeof root.querySelectorAll!=='function')return false;var hasH=false;var nodes=root.querySelectorAll('.math-display');for(var i=0;i<nodes.length;i++){var el=nodes[i];var cv=el.querySelector('.math-canvas');if(!cv)continue;el.classList.add('is-wide');var over=el.scrollWidth>el.clientWidth*1.28&&el.scrollWidth>el.clientWidth+28;if(!over){el.classList.remove('is-wide');}else{hasH=true;}}var tables=root.querySelectorAll('.table-scroll');for(var j=0;j<tables.length;j++){var tbl=tables[j];var tblOver=tbl.scrollWidth>tbl.clientWidth+10;tbl.classList.toggle('is-wide',tblOver);if(tblOver)hasH=true;}return hasH;}function computeHasMore(){var docEl=document.documentElement||{};var scrollTop=window.scrollY||docEl.scrollTop||0;var viewH=window.innerHeight||docEl.clientHeight||0;var totalH=docEl.scrollHeight||0;return (totalH-viewH-scrollTop)>34;}function emitScroll(force,hScrollOverride){var hasMore=computeHasMore();var hasH=typeof hScrollOverride==='boolean'?hScrollOverride:(lastHScroll===true);if(force||hasMore!==lastMore||hasH!==lastHScroll){lastMore=hasMore;lastHScroll=hasH;if(window.ReactNativeWebView){window.ReactNativeWebView.postMessage(JSON.stringify({type:'scroll-state',hasMoreBelow:hasMore,hasHorizontalScroll:hasH}));}}}function onScroll(){if(scrollRaf)return;scrollRaf=requestAnimationFrame(function(){scrollRaf=0;emitScroll(false);});}function ready(revision){var hasH=syncWide();var hasMore=computeHasMore();lastMore=hasMore;lastHScroll=hasH;root.classList.add('visible');if(window.ReactNativeWebView){window.ReactNativeWebView.postMessage(JSON.stringify({type:'document-ready',revision:revision||'initial',hasMoreBelow:hasMore,hasHorizontalScroll:hasH}));}}function afterPaint(callback){var done=false;var timer=0;function finish(){if(done)return;done=true;clearTimeout(timer);callback();}requestAnimationFrame(finish);if(!done){timer=setTimeout(finish,32);}}function afterFonts(callback){var finished=false;var timer;function finish(){if(finished)return;finished=true;clearTimeout(timer);callback();}timer=setTimeout(finish,260);if(document.fonts&&document.fonts.ready){document.fonts.ready.then(finish,finish);}else{finish();}}if(typeof window.addEventListener==='function'){window.addEventListener('scroll',onScroll,{passive:true});window.addEventListener('resize',function(){var hasH=syncWide();emitScroll(false,hasH);});}window.__scrollStepDown=function(){var docEl=document.documentElement||{};var viewH=window.innerHeight||docEl.clientHeight||260;if(typeof window.scrollBy==='function'){window.scrollBy({top:Math.max(150,Math.round(viewH*0.72)),behavior:'smooth'});}};window.__setDocument=function(markup,label,variant,revision){root.innerHTML=markup;root.setAttribute('aria-label',label);document.body.className=variant;if(typeof window.scrollTo==='function'){window.scrollTo(0,0);}lastMore=null;lastHScroll=null;afterPaint(function(){ready(revision);});};window.__setScale=function(percent){if(document.documentElement&&document.documentElement.style){document.documentElement.style.fontSize=percent+'%';}requestAnimationFrame(function(){var hasH=syncWide();emitScroll(true,hasH);});};afterFonts(function(){afterPaint(function(){ready('initial');});});})();</script></body></html>`;
}

export function buildMathDocumentScaleScript(readingScale: number) {
  const scalePercent = Math.round(Math.min(1.35, Math.max(0.95, readingScale)) * 100);
  return `window.__setScale&&window.__setScale(${scalePercent});true;`;
}

export function buildMathDocumentUpdateScript(definition: MathDocumentDefinition, revision: string) {
  const markup = buildMathDocumentMarkup(definition);
  return `window.__setDocument(${safeScriptJson(markup)},${safeScriptJson(definition.accessibilityLabel)},${safeScriptJson(definition.variant)},${safeScriptJson(revision)});true;`;
}
