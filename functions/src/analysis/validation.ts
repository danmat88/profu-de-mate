import { HttpsError } from 'firebase-functions/v2/https';
import { flowModeSchema, type FlowMode } from './analysisSchema.js';
import { parseMathInput } from './mathInput.js';

const MAX_BASE64_LENGTH = 7_000_000;
const MIN_IMAGE_BYTES = 64;
const MAX_IMAGE_BYTES = 5_000_000;
const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;
const REQUEST_ID_PATTERN = /^analysis-[a-z0-9]{6,16}-[a-z0-9]{6,16}$/;
const INSTALLATION_TOKEN_PATTERN = /^[a-f0-9]{64}$/;

function hasMatchingImageMagicBytes(imageBase64: string, mimeType: 'image/jpeg' | 'image/png'): boolean {
  const header = Buffer.from(imageBase64.slice(0, 16), 'base64');
  if (mimeType === 'image/jpeg') {
    return header.length >= 3 && header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff;
  }
  return header.length >= 8
    && header[0] === 0x89
    && header[1] === 0x50
    && header[2] === 0x4e
    && header[3] === 0x47
    && header[4] === 0x0d
    && header[5] === 0x0a
    && header[6] === 0x1a
    && header[7] === 0x0a;
}

export function assertValidImagePayload(
  imageBase64: unknown,
  mimeType: unknown,
  messages: { unsupportedMime: string; emptyOrTooLarge: string; invalidData: string },
): { imageBase64: string; mimeType: 'image/jpeg' | 'image/png' } {
  if (mimeType !== 'image/jpeg' && mimeType !== 'image/png') {
    throw new HttpsError('invalid-argument', messages.unsupportedMime);
  }
  if (typeof imageBase64 !== 'string' || imageBase64.length === 0 || imageBase64.length > MAX_BASE64_LENGTH) {
    throw new HttpsError('invalid-argument', messages.emptyOrTooLarge);
  }
  if (!BASE64_PATTERN.test(imageBase64)) {
    throw new HttpsError('invalid-argument', messages.invalidData);
  }
  const byteLength = Buffer.byteLength(imageBase64, 'base64');
  if (byteLength < MIN_IMAGE_BYTES || byteLength > MAX_IMAGE_BYTES || !hasMatchingImageMagicBytes(imageBase64, mimeType)) {
    throw new HttpsError('invalid-argument', messages.invalidData);
  }
  return { imageBase64, mimeType };
}

type AnalyzeRequestIdentity = {
  mode: FlowMode;
  requestId: string;
  installationToken: string;
};

export type ImageAnalysisInput = { kind?: 'image'; imageBase64: string; mimeType: 'image/jpeg' | 'image/png' };
export type MathAnalysisInput = { kind: 'math'; problemLatex: string; solutionLatex?: string };
export type AnalyzeRequest = AnalyzeRequestIdentity & (ImageAnalysisInput | MathAnalysisInput);

export type AnalysisStatusRequest = {
  requestId: string;
};

function parseRequestId(value: unknown): string {
  if (typeof value !== 'string' || !REQUEST_ID_PATTERN.test(value)) {
    throw new HttpsError('invalid-argument', 'Identificatorul analizei nu este valid.');
  }
  return value;
}

export function parseAnalysisStatusRequest(value: unknown): AnalysisStatusRequest {
  if (!value || typeof value !== 'object') {
    throw new HttpsError('invalid-argument', 'Cererea de reluare nu este validă.');
  }
  return { requestId: parseRequestId((value as Record<string, unknown>).requestId) };
}

export function parseAnalyzeRequest(value: unknown): AnalyzeRequest {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new HttpsError('invalid-argument', 'Cererea nu conține o problemă validă.');
  }

  const data = value as Record<string, unknown>;
  const parsedMode = flowModeSchema.safeParse(data.mode);
  if (!parsedMode.success) {
    throw new HttpsError('invalid-argument', 'Modul de analiză nu este valid.');
  }

  const requestId = parseRequestId(data.requestId);

  if (typeof data.installationToken !== 'string' || !INSTALLATION_TOKEN_PATTERN.test(data.installationToken)) {
    throw new HttpsError('invalid-argument', 'Identitatea instalării nu este validă.');
  }

  if (data.kind === 'math') {
    if (data.imageBase64 !== undefined || data.mimeType !== undefined) {
      throw new HttpsError('invalid-argument', 'Trimite fie o fotografie, fie problema scrisă.');
    }
    const problemLatex = parseMathInput(data.problemLatex, 'problemLatex');
    if (parsedMode.data === 'solve' && data.solutionLatex !== undefined) {
      throw new HttpsError('invalid-argument', 'Rezolvarea elevului poate fi trimisă numai pentru verificare.');
    }
    const solutionLatex = parsedMode.data === 'check' ? parseMathInput(data.solutionLatex, 'solutionLatex') : undefined;
    return {
      kind: 'math', mode: parsedMode.data, problemLatex,
      ...(solutionLatex === undefined ? {} : { solutionLatex }),
      requestId, installationToken: data.installationToken,
    };
  }
  if (data.kind !== undefined && data.kind !== 'image') {
    throw new HttpsError('invalid-argument', 'Tipul problemei nu este acceptat.');
  }
  if (data.problemLatex !== undefined || data.solutionLatex !== undefined) {
    throw new HttpsError('invalid-argument', 'Trimite fie o fotografie, fie problema scrisă.');
  }
  const validatedImage = assertValidImagePayload(data.imageBase64, data.mimeType, {
    unsupportedMime: 'Formatul imaginii nu este acceptat.',
    emptyOrTooLarge: 'Imaginea este goală sau prea mare.',
    invalidData: 'Datele imaginii nu sunt valide.',
  });

  return {
    mode: parsedMode.data,
    imageBase64: validatedImage.imageBase64,
    mimeType: validatedImage.mimeType,
    requestId,
    installationToken: data.installationToken,
  };
}
