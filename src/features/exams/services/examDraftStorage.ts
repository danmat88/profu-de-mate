import { File, Paths } from 'expo-file-system';
import { useFocusedStore } from '../../../shared/hooks/useFocusedStore';
import { sanitizeExamDraft, type ExamSimulationDraft } from '../utils/examDraft';

const draftFile = new File(Paths.document, 'study-exam-draft-v1.json');

let cachedDraft: ExamSimulationDraft | null | undefined;
let draftEpoch = 0;
const listeners = new Set<() => void>();

export function getExamDraftEpoch(): number {
  return draftEpoch;
}

function readDraftFromDisk(): ExamSimulationDraft | null {
  try {
    if (!draftFile.exists) return null;
    const parsed = JSON.parse(draftFile.textSync()) as unknown;
    const clean = sanitizeExamDraft(parsed);
    if (!clean) {
      try {
        draftFile.delete();
      } catch {
        // Ignore stale file cleanup errors.
      }
      return null;
    }
    return clean;
  } catch {
    return null;
  }
}

function writeDraftToDisk(draft: ExamSimulationDraft | null): void {
  try {
    if (!draft) {
      if (draftFile.exists) draftFile.delete();
      return;
    }
    if (!draftFile.exists) draftFile.create({ intermediates: true });
    draftFile.write(JSON.stringify(draft));
  } catch {
    // Keep draft active in memory even if disk write fails.
  }
}

function emit(): void {
  listeners.forEach((listener) => listener());
}

export function getExamDraft(): ExamSimulationDraft | null {
  if (cachedDraft === undefined) {
    cachedDraft = readDraftFromDisk();
  }
  return cachedDraft;
}

export function subscribeExamDraft(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useExamDraft(enabled = true): ExamSimulationDraft | null {
  return useFocusedStore(subscribeExamDraft, getExamDraft, enabled);
}

export function saveExamDraft(draft: ExamSimulationDraft): ExamSimulationDraft | null {
  const clean = sanitizeExamDraft(draft);
  if (!clean) return null;
  cachedDraft = clean;
  writeDraftToDisk(clean);
  emit();
  return clean;
}

export function clearExamDraft(): void {
  draftEpoch += 1;
  cachedDraft = null;
  writeDraftToDisk(null);
  emit();
}
