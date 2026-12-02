import {
  mathAnalysisSchema,
  normalizeProviderAnalysis,
  summarizeAnalysisValidationIssues,
  type FlowMode,
} from './analysisSchema.js';
import { renderMathAnalysis, type RenderedMathAnalysis } from './mathRenderer.js';
import { buildProviderPrompt, buildRepairPrompt } from './prompt.js';
import type { MathAnalysisInput } from './validation.js';

const MAX_PROVIDER_CALLS = 3;
const MAX_REPAIR_SOURCE_CHARS = 120_000;
export const MAX_PROVIDER_OUTPUT_CHARS = 120_000;
export const PROVIDER_CALL_TIMEOUT_MS = 35_000;
export const PROVIDER_MEDIUM_CALL_TIMEOUT_MS = 65_000;
export const PROVIDER_PIPELINE_TIMEOUT_MS = 100_000;
export const MAX_PROVIDER_OUTPUT_TOKENS = 8192;

/**
 * Upstream HTTP 4xx errors (except 408 Request Timeout and 429 Rate Limit) are
 * deterministic client/payload rejections; retrying them wastes provider budget
 * and must not trip the shared circuit breaker.
 */
export function isNonRetryableProviderHttpError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const status = (error as { status?: unknown }).status;
  return typeof status === 'number' && status >= 400 && status < 500 && status !== 408 && status !== 429;
}

export type ProviderGenerationContext = {
  signal: AbortSignal;
  timeoutMs: number;
  maxOutputTokens: number;
};

export class ProviderDeadlineError extends Error {
  constructor() {
    super('Provider generation exceeded its time budget.');
    this.name = 'ProviderDeadlineError';
  }
}

export type ProviderGenerationRequest =
  | { kind: 'image'; prompt: string; imageBase64: string; mimeType: string }
  | { kind: 'math'; prompt: string; problemLatex: string; solutionLatex?: string }
  | { kind: 'repair'; prompt: string; source: string };

export type ProviderPipelineRejection = {
  call: number;
  requestKind: ProviderGenerationRequest['kind'];
  stage: 'provider' | 'schema' | 'render';
  issues: { code: string; path: string }[];
};

type InternalRequest =
  | { kind: 'image' | 'math'; attempt: number }
  | { kind: 'repair'; source: string; issues: { code: string; path: string }[]; stage: 'schema' | 'render' };

type RunProviderPipelineInput = {
  mode: FlowMode;
  callTimeoutMs?: number;
  generate: (request: ProviderGenerationRequest, context: ProviderGenerationContext) => Promise<string | undefined>;
  /** Must commit the non-refundable attempt budget before any provider I/O. */
  beforeGenerate?: (request: ProviderGenerationRequest, context: ProviderGenerationContext) => Promise<void>;
  onRejected?: (event: ProviderPipelineRejection, error: unknown) => void;
} & ({ kind?: 'image'; imageBase64: string; mimeType: string } | MathAnalysisInput);

function queueRepair(queue: InternalRequest[], request: InternalRequest, source: string, issues: { code: string; path: string }[], stage: 'schema' | 'render'): void {
  if (request.kind !== 'repair' && source.length <= MAX_REPAIR_SOURCE_CHARS) {
    queue.unshift({ kind: 'repair', source, issues, stage });
  }
}

export async function runProviderPipeline(input: RunProviderPipelineInput): Promise<RenderedMathAnalysis> {
  const deadline = Date.now() + PROVIDER_PIPELINE_TIMEOUT_MS;
  const perCallBudgetMs = input.callTimeoutMs ?? PROVIDER_CALL_TIMEOUT_MS;
  const queue: InternalRequest[] = [
    { kind: input.kind ?? 'image', attempt: 0 },
    { kind: input.kind ?? 'image', attempt: 1 },
  ];
  let lastError: unknown = new Error('Provider returned no usable response.');

  for (let call = 1; call <= MAX_PROVIDER_CALLS && queue.length > 0; call += 1) {
    const timeoutMs = Math.min(perCallBudgetMs, deadline - Date.now());
    if (timeoutMs <= 0) throw new ProviderDeadlineError();
    const request = queue.shift() as InternalRequest;
    const generationRequest: ProviderGenerationRequest = request.kind === 'repair'
      ? {
        kind: 'repair',
        prompt: buildRepairPrompt(input.mode, request.issues, request.stage),
        source: request.source,
      }
      : input.kind === 'math' ? {
        kind: 'math',
        prompt: buildProviderPrompt(input.mode, request.attempt, 'math'),
        problemLatex: input.problemLatex,
        ...(input.solutionLatex === undefined ? {} : { solutionLatex: input.solutionLatex }),
      } : {
        kind: 'image',
        prompt: buildProviderPrompt(input.mode, request.attempt),
        imageBase64: input.imageBase64,
        mimeType: input.mimeType,
      };

    const controller = new AbortController();
    const context: ProviderGenerationContext = {
      signal: controller.signal,
      timeoutMs,
      maxOutputTokens: MAX_PROVIDER_OUTPUT_TOKENS,
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    let providerStarted = false;
    const timedOut = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new ProviderDeadlineError());
      }, timeoutMs);
    });
    let output: string | undefined;
    try {
      output = await Promise.race([
        (async () => {
          await input.beforeGenerate?.(generationRequest, context);
          // A slow budget transaction can finish after the deadline; it must
          // never start a provider call that the caller already abandoned.
          if (controller.signal.aborted) throw new ProviderDeadlineError();
          providerStarted = true;
          return input.generate(generationRequest, context);
        })(),
        timedOut,
      ]);
      if (!output) throw new Error('Provider returned an empty response.');
    } catch (error) {
      // Capacity/lifecycle failures, deterministic 4xx payload rejections, and
      // ambiguous timed-out requests are terminal and must not launch retries.
      if (
        !providerStarted
        || error instanceof ProviderDeadlineError
        || controller.signal.aborted
        || isNonRetryableProviderHttpError(error)
      ) {
        throw error;
      }
      lastError = error;
      input.onRejected?.({ call, requestKind: request.kind, stage: 'provider', issues: [] }, error);
      continue;
    } finally {
      clearTimeout(timer);
    }

    let candidate;
    try {
      if (output.length > MAX_PROVIDER_OUTPUT_CHARS) throw new Error('Provider response exceeds the output size budget.');
      candidate = mathAnalysisSchema.parse(normalizeProviderAnalysis(JSON.parse(output)));
      if (candidate.mode !== input.mode) {
        throw Object.assign(new Error('Provider response mode does not match the requested flow.'), {
          issues: [{ code: 'mode_mismatch', path: ['mode'] }],
        });
      }
    } catch (error) {
      lastError = error;
      const issues = summarizeAnalysisValidationIssues(error);
      input.onRejected?.({ call, requestKind: request.kind, stage: 'schema', issues }, error);
      queueRepair(queue, request, output, issues, 'schema');
      continue;
    }

    try {
      const rendered = await renderMathAnalysis(candidate);
      if (Date.now() >= deadline) throw new ProviderDeadlineError();
      return rendered;
    } catch (error) {
      if (error instanceof ProviderDeadlineError) throw error;
      lastError = error;
      input.onRejected?.({ call, requestKind: request.kind, stage: 'render', issues: [] }, error);
      queueRepair(queue, request, output, [], 'render');
    }
  }

  throw lastError;
}
