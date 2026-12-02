import { File, Paths } from 'expo-file-system';
import { useFocusedStore } from '../../../shared/hooks/useFocusedStore';
import { STUDY_TRACKS, type StudyTrackId } from '../types';

export type StudyProfile = {
  track: StudyTrackId;
  hasChosenTrack: boolean;
  favoriteFormulaIds: readonly string[];
  recentFormulaIds: readonly string[];
  exploredFormulaIds: readonly string[];
};

const VALID_TRACK_IDS = new Set<string>(STUDY_TRACKS.map((item) => item.id));
const MAX_RECENT_FORMULAS = 6;
const MAX_EXPLORED_FORMULAS = 120;

const DEFAULT_STUDY_PROFILE: StudyProfile = {
  track: 'en',
  hasChosenTrack: false,
  favoriteFormulaIds: [],
  recentFormulaIds: [],
  exploredFormulaIds: [],
};

const profileFile = new File(Paths.document, 'study-profile-v1.json');

let cachedProfile: StudyProfile | null = null;
let removedFavoriteIds = new Set<string>();
const listeners = new Set<() => void>();

function sanitizeIdList(value: unknown, limit: number): readonly string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    cleaned.push(trimmed);
    if (cleaned.length >= limit) break;
  }
  return cleaned;
}

function readFromDisk(): StudyProfile {
  try {
    if (!profileFile.exists) {
      removedFavoriteIds = new Set();
      return DEFAULT_STUDY_PROFILE;
    }
    const parsed = JSON.parse(profileFile.textSync()) as Partial<Record<keyof StudyProfile, unknown>> & {
      _removedFavoriteFormulaIds?: unknown;
    };
    const rawTrack = typeof parsed.track === 'string' && VALID_TRACK_IDS.has(parsed.track)
      ? (parsed.track as StudyTrackId)
      : DEFAULT_STUDY_PROFILE.track;
    const favoriteFormulaIds = sanitizeIdList(parsed.favoriteFormulaIds, 100);
    const favoriteSet = new Set(favoriteFormulaIds);
    removedFavoriteIds = new Set(
      sanitizeIdList(parsed._removedFavoriteFormulaIds, 100).filter((id) => !favoriteSet.has(id)),
    );
    return {
      track: rawTrack,
      hasChosenTrack: parsed.hasChosenTrack === true,
      favoriteFormulaIds,
      recentFormulaIds: sanitizeIdList(parsed.recentFormulaIds, MAX_RECENT_FORMULAS),
      exploredFormulaIds: sanitizeIdList(parsed.exploredFormulaIds, MAX_EXPLORED_FORMULAS),
    };
  } catch {
    removedFavoriteIds = new Set();
    return DEFAULT_STUDY_PROFILE;
  }
}

function writeToDisk(profile: StudyProfile): void {
  try {
    if (!profileFile.exists) profileFile.create({ intermediates: true });
    const serialized = removedFavoriteIds.size > 0
      ? { ...profile, _removedFavoriteFormulaIds: Array.from(removedFavoriteIds).slice(0, 100) }
      : profile;
    profileFile.write(JSON.stringify(serialized));
  } catch {
    // Keep the in-memory profile active even if local storage cannot be written.
  }
}

function emit(): void {
  listeners.forEach((listener) => listener());
}

function commit(next: StudyProfile): StudyProfile {
  cachedProfile = next;
  writeToDisk(next);
  emit();
  return next;
}

export function getStudyProfile(): StudyProfile {
  if (!cachedProfile) {
    cachedProfile = readFromDisk();
  }
  return cachedProfile;
}

export function subscribeStudyProfile(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useStudyProfile(enabled = true): StudyProfile {
  return useFocusedStore(subscribeStudyProfile, getStudyProfile, enabled);
}

export function setStudyTrack(track: StudyTrackId): StudyProfile {
  const current = getStudyProfile();
  if (current.track === track && current.hasChosenTrack) return current;
  return commit({
    ...current,
    track,
    hasChosenTrack: true,
  });
}

export function isFormulaFavorite(formulaId: string): boolean {
  return getStudyProfile().favoriteFormulaIds.includes(formulaId);
}

export function toggleFavoriteFormula(formulaId: string): boolean {
  const current = getStudyProfile();
  const exists = current.favoriteFormulaIds.includes(formulaId);
  const nextFavorites = exists
    ? current.favoriteFormulaIds.filter((id) => id !== formulaId)
    : [formulaId, ...current.favoriteFormulaIds];
  if (exists) {
    removedFavoriteIds.add(formulaId);
  } else {
    removedFavoriteIds.delete(formulaId);
  }
  commit({
    ...current,
    favoriteFormulaIds: nextFavorites,
  });
  return !exists;
}

export function recordFormulaViewed(formulaId: string): void {
  const current = getStudyProfile();
  const alreadyLatest = current.recentFormulaIds[0] === formulaId;
  const alreadyExplored = current.exploredFormulaIds.includes(formulaId);
  if (alreadyLatest && alreadyExplored) return;

  const nextRecent = [
    formulaId,
    ...current.recentFormulaIds.filter((id) => id !== formulaId),
  ].slice(0, MAX_RECENT_FORMULAS);
  const nextExplored = alreadyExplored
    ? current.exploredFormulaIds
    : [...current.exploredFormulaIds, formulaId].slice(-MAX_EXPLORED_FORMULAS);

  commit({
    ...current,
    recentFormulaIds: nextRecent,
    exploredFormulaIds: nextExplored,
  });
}

function sameStringList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((item, index) => item === b[index]);
}

export function mergeRemoteStudyProfile(remote: {
  track?: StudyTrackId;
  hasChosenTrack?: boolean;
  favoriteFormulaIds?: readonly string[];
  exploredFormulaIds?: readonly string[];
}): StudyProfile {
  const current = getStudyProfile();
  const remoteFavorites = sanitizeIdList(remote.favoriteFormulaIds, 100);
  const remoteFavoriteSet = new Set(remoteFavorites);
  // Once remote reflects a local unstar, clear its tombstone so a future star on another device merges cleanly.
  let tombstonesPruned = false;
  for (const id of removedFavoriteIds) {
    if (!remoteFavoriteSet.has(id)) {
      removedFavoriteIds.delete(id);
      tombstonesPruned = true;
    }
  }
  const filteredRemoteFavorites = remoteFavorites.filter((id) => !removedFavoriteIds.has(id));
  const nextFavorites = sanitizeIdList(
    [...current.favoriteFormulaIds, ...filteredRemoteFavorites],
    100,
  );
  const nextExplored = sanitizeIdList(
    [...current.exploredFormulaIds, ...(remote.exploredFormulaIds ?? [])],
    MAX_EXPLORED_FORMULAS,
  );
  const nextTrack = !current.hasChosenTrack && remote.track && VALID_TRACK_IDS.has(remote.track)
    ? remote.track
    : current.track;
  const nextChosen = current.hasChosenTrack || remote.hasChosenTrack === true;

  if (
    nextTrack === current.track
    && nextChosen === current.hasChosenTrack
    && sameStringList(nextFavorites, current.favoriteFormulaIds)
    && sameStringList(nextExplored, current.exploredFormulaIds)
  ) {
    if (tombstonesPruned) writeToDisk(current);
    return current;
  }

  return commit({
    ...current,
    track: nextTrack,
    hasChosenTrack: nextChosen,
    favoriteFormulaIds: nextFavorites,
    exploredFormulaIds: nextExplored,
  });
}

export function clearStudyLocalState(): void {
  cachedProfile = DEFAULT_STUDY_PROFILE;
  removedFavoriteIds = new Set();
  try {
    if (profileFile.exists) profileFile.delete();
  } catch {
    // Cleanup will be retried on the next deletion request.
  }
  emit();
}
