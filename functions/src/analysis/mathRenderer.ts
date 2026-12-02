import { createHash } from 'node:crypto';
import type { ContentBlock, MathAnalysis, RichContent } from './analysisSchema.js';

type MathJaxNode = unknown;
type MathJaxApi = {
  config: { loader: { paths: Record<string, string> } };
  init: (configuration: Record<string, unknown>) => Promise<MathJaxApi>;
  tex2svgPromise: (latex: string, options: Record<string, unknown>) => Promise<MathJaxNode>;
  startup: { adaptor: { serializeXML: (node: MathJaxNode) => string } };
};

export type RenderedMath = {
  svg: string;
  viewBox: string;
  widthEx: number;
  heightEx: number;
  depthEx: number;
};

export type RenderedContentBlock = ContentBlock & {
  rendered?: RenderedMath;
};

export type RenderedRichContent = RenderedContentBlock[];

export type RenderedMathAnalysis = Omit<MathAnalysis, 'problem' | 'summary' | 'finalAnswer' | 'steps' | 'takeaways'> & {
  schemaVersion: 4;
  rendererVersion: 'fira-v3';
  problem: RenderedRichContent;
  summary: RenderedRichContent;
  finalAnswer: RenderedRichContent;
  steps: (Omit<MathAnalysis['steps'][number], 'explanation' | 'note' | 'alternative'> & {
    explanation: RenderedRichContent;
    note: RenderedRichContent;
    alternative: RenderedRichContent;
  })[];
  takeaways: { content: RenderedRichContent }[];
};

const MAX_LATEX_LENGTH = 2_000;
const SAFE_TEX_PACKAGES = [
  'base',
  'ams',
  'boldsymbol',
  'cancel',
  'color',
  'mathtools',
  'textcomp',
  'textmacros',
  'upgreek',
];
const FORBIDDEN_TEX_COMMAND = /\\(?:def|gdef|edef|xdef|let|newcommand|renewcommand|newenvironment|renewenvironment|DeclareMathOperator|require|href|class|style|cssId|unicode|bbox|toggle|mathtip|texttip|url|include|input|catcode|char|csname|endcsname)\b/i;
const FORBIDDEN_SVG_PATTERN = /<(?:a|script|foreignObject|iframe|object|embed)\b|\b(?:xlink:)?href="(?!#)|\bjavascript:|\bon[a-z]+\s*=/i;

let mathJaxReady: Promise<MathJaxApi> | null = null;
const renderCache = new Map<string, RenderedMath>();

function initializeMathJax(): Promise<MathJaxApi> {
  if (mathJaxReady) return mathJaxReady;

  mathJaxReady = import('mathjax').then(async ({ default: module }) => {
    const mathJax = module as MathJaxApi;
    const packageDirectory = new URL('.', import.meta.resolve('mathjax')).href.replace(/\/$/, '');
    mathJax.config.loader.paths.mathjax = packageDirectory;
    return mathJax.init({
      loader: { load: ['input/tex-base', 'output/svg', ...SAFE_TEX_PACKAGES.filter((pkg) => pkg !== 'base').map((pkg) => `[tex]/${pkg}`)] },
      tex: {
        packages: SAFE_TEX_PACKAGES,
        maxMacros: 1_000,
        maxBuffer: 5 * 1024,
        formatError: (_jax: unknown, error: { message?: string }) => {
          throw new Error(error.message ?? 'Invalid mathematical notation.');
        },
      },
      output: {
        font: 'mathjax-fira',
        displayOverflow: 'overflow',
        linebreaks: { inline: false },
      },
      svg: {
        fontCache: 'local',
        useXlink: false,
        blacker: 11,
      },
    });
  }).catch((error: unknown) => {
    // Never poison the Cloud Run instance with a permanently rejected singleton
    // after a transient cold-start failure.
    mathJaxReady = null;
    throw error;
  });
  return mathJaxReady;
}

function prefixSvgIds(svg: string, prefix: string): string {
  return svg
    .replace(/\bid="([^"]+)"/g, (_match, id: string) => `id="${prefix}-${id}"`)
    .replace(/\bhref="#([^"]+)"/g, (_match, id: string) => `href="#${prefix}-${id}"`)
    .replace(/\bxlink:href="#([^"]+)"/g, (_match, id: string) => `xlink:href="#${prefix}-${id}"`)
    .replace(/url\(#([^)]+)\)/g, (_match, id: string) => `url(#${prefix}-${id})`);
}

export async function renderLatex(latex: string): Promise<RenderedMath> {
  const normalized = latex.trim();
  if (!normalized || normalized.length > MAX_LATEX_LENGTH) {
    throw new Error('Mathematical expression length is out of bounds.');
  }
  if (FORBIDDEN_TEX_COMMAND.test(normalized)) {
    throw new Error('Mathematical expression contains a disallowed TeX macro.');
  }
  const cacheKey = createHash('sha256').update(`mathjax-4.1.3-fira-v3-safe\u0000${normalized}`).digest('hex');
  const cached = renderCache.get(cacheKey);
  if (cached) return cached;

  const mathJax = await initializeMathJax();
  const node = await mathJax.tex2svgPromise(normalized, { display: true });
  const serialized = mathJax.startup.adaptor.serializeXML(node);
  const svgMatch = serialized.match(/<svg\b[\s\S]*<\/svg>/);
  if (!svgMatch) throw new Error('MathJax did not produce SVG output.');

  const rawSvg = svgMatch[0];
  if (FORBIDDEN_SVG_PATTERN.test(rawSvg)) {
    throw new Error('MathJax produced unsafe SVG markup.');
  }
  const viewBox = rawSvg.match(/\bviewBox="([^"]+)"/)?.[1];
  const widthEx = Number.parseFloat(rawSvg.match(/\bwidth="([\d.]+)ex"/)?.[1] ?? '0');
  const heightEx = Number.parseFloat(rawSvg.match(/\bheight="([\d.]+)ex"/)?.[1] ?? '0');
  const depthEx = Math.abs(Number.parseFloat(rawSvg.match(/vertical-align:\s*(-?[\d.]+)ex/)?.[1] ?? '0'));
  if (!viewBox || !Number.isFinite(widthEx) || widthEx <= 0 || !Number.isFinite(heightEx) || heightEx <= 0) {
    throw new Error('MathJax produced invalid SVG dimensions.');
  }

  let svg = rawSvg
    .replace(/\swidth="[^"]+"/, ' width="100%"')
    .replace(/\sheight="[^"]+"/, ' height="100%"')
    .replace(/\sstyle="[^"]*"/, '')
    .replace(/\srole="[^"]*"/, '')
    .replace(/\sfocusable="[^"]*"/, '')
    .replace(/\s(?:data|aria)-[\w:-]+="[^"]*"/g, '')
    .replace('<svg ', '<svg preserveAspectRatio="xMidYMid meet" ');
  svg = prefixSvgIds(svg, `m${cacheKey.slice(0, 12)}`);

  const rendered = { svg, viewBox, widthEx, heightEx, depthEx };
  renderCache.set(cacheKey, rendered);
  if (renderCache.size > 300) renderCache.delete(renderCache.keys().next().value as string);
  return rendered;
}

async function renderContent(content: RichContent): Promise<RenderedRichContent> {
  return Promise.all(content.map(async (block) => {
    if (block.type === 'math') return { ...block, rendered: await renderLatex(block.latex) };
    if (block.type !== 'visual' || block.visual.kind !== 'table') return block;

    const rows = await Promise.all(block.visual.rows.map(async (row) => ({
      cells: await Promise.all(row.cells.map(async (cell) => cell.latex
        ? { ...cell, rendered: await renderLatex(cell.latex) }
        : cell)),
    })));
    return { ...block, visual: { ...block.visual, rows } };
  }));
}

export async function renderMathAnalysis(value: MathAnalysis): Promise<RenderedMathAnalysis> {
  const [problem, summary, finalAnswer, steps, takeaways] = await Promise.all([
    renderContent(value.problem),
    renderContent(value.summary),
    renderContent(value.finalAnswer),
    Promise.all(value.steps.map(async (step) => ({
      ...step,
      explanation: await renderContent(step.explanation),
      note: await renderContent(step.note),
      alternative: await renderContent(step.alternative),
    }))),
    Promise.all(value.takeaways.map(async (takeaway) => ({ content: await renderContent(takeaway.content) }))),
  ]);

  return {
    ...value,
    schemaVersion: 4,
    rendererVersion: 'fira-v3',
    problem,
    summary,
    finalAnswer,
    steps,
    takeaways,
  };
}
