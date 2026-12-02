import assert from 'node:assert/strict';
import test from 'node:test';
import { renderLatex } from './mathRenderer.js';

test('renders standard Romanian curriculum LaTeX safely into clean SVG', async () => {
  const rendered = await renderLatex(String.raw`\frac{-b \pm \sqrt{\Delta}}{2a},\; x \in \mathbb{R}`);
  assert.match(rendered.svg, /^<svg\b/);
  assert.ok(rendered.widthEx > 0);
  assert.ok(rendered.heightEx > 0);
  assert.doesNotMatch(rendered.svg, /<a\b|<script\b|javascript:/i);
});

test('blocks multi-tenant macro redefinition and keeps subsequent renders unpoisoned', async () => {
  const baseline = await renderLatex(String.raw`\frac{1}{2}`);
  await assert.rejects(
    renderLatex(String.raw`\renewcommand{\frac}[2]{999}\frac{1}{2}`),
    /disallowed TeX macro/i,
  );
  await assert.rejects(
    renderLatex(String.raw`\def\frac#1#2{999}`),
    /disallowed TeX macro/i,
  );
  await assert.rejects(
    renderLatex(String.raw`\require{action}\toggle{a}{b}\endtoggle`),
    /disallowed TeX macro/i,
  );
  await assert.rejects(
    renderLatex(String.raw`\href{javascript:alert(1)}{x}`),
    /disallowed TeX macro/i,
  );
  const after = await renderLatex(String.raw`\frac{1}{2}`);
  assert.equal(after.svg, baseline.svg);
});

test('rejects empty or oversized LaTeX expressions', async () => {
  await assert.rejects(renderLatex('   '), /out of bounds/i);
  await assert.rejects(renderLatex('x'.repeat(2_001)), /out of bounds/i);
});
