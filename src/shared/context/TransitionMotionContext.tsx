import { useEffect, useState, type ReactNode } from 'react';

export type TransitionMotionValue = {
  /** True while any native stack push, pop, or modal slide is actively in flight. */
  isTransitioning: boolean;
  /** Call immediately when initiating navigation or on native transitionStart. */
  beginTransition: () => void;
  /** Call on native transitionEnd to release motion on the settled destination screen. */
  endTransition: () => void;
};

/**
 * Maximum time a transition lock can stay active if a screen uses `animation: 'none'`,
 * replaces synchronously, or Android skips a transitionEnd callback.
 */
const TRANSITION_WATCHDOG_MS = 650;

type Listener = () => void;

let activeTransition = false;
let inFlightCount = 0;
let lastBeginAt = 0;
let watchdogTimer: ReturnType<typeof setTimeout> | null = null;
let pendingEmitFrame: number | null = null;
const listeners = new Set<Listener>();

function emitTransitionState() {
  listeners.forEach((listener) => listener());
}

function cancelPendingEmit() {
  if (pendingEmitFrame !== null && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(pendingEmitFrame);
    pendingEmitFrame = null;
  }
}

function scheduleSettledRelease() {
  cancelPendingEmit();
  if (typeof requestAnimationFrame !== 'function') {
    activeTransition = false;
    emitTransitionState();
    return;
  }
  // Align release with useTransitionSettled (1 VSync frame after spring settle)
  // so incoming screens wake crisply in one coalesced React commit.
  pendingEmitFrame = requestAnimationFrame(() => {
    pendingEmitFrame = null;
    if (!activeTransition || inFlightCount > 0) return;
    activeTransition = false;
    emitTransitionState();
  });
}

function clearTransitionWatchdog() {
  if (watchdogTimer) {
    clearTimeout(watchdogTimer);
    watchdogTimer = null;
  }
}

export function endAppTransition(): void {
  inFlightCount = Math.max(0, inFlightCount - 1);
  if (inFlightCount > 0) return;
  clearTransitionWatchdog();
  if (!activeTransition) {
    cancelPendingEmit();
    return;
  }
  scheduleSettledRelease();
}

export function beginAppTransition(): void {
  const now = Date.now();
  // Coalesce a manual tap pre-arm and its native transitionStart (<120ms apart)
  // into a single in-flight slot, while ref-counting overlapping transitions so
  // an outgoing card transitionEnd never releases a newer incoming transition.
  if (!activeTransition || inFlightCount === 0 || now - lastBeginAt > 120) {
    inFlightCount += 1;
  }
  lastBeginAt = now;
  clearTransitionWatchdog();
  cancelPendingEmit();
  // Set activeTransition synchronously so newly mounting destination screens
  // initialize paused on Frame 0, WITHOUT forcing a Frame-0/Frame-1 JS re-render
  // of the outgoing screen while Android is painting the incoming transition.
  activeTransition = true;
  watchdogTimer = setTimeout(() => {
    watchdogTimer = null;
    cancelPendingEmit();
    inFlightCount = 0;
    if (!activeTransition) return;
    activeTransition = false;
    emitTransitionState();
  }, TRANSITION_WATCHDOG_MS);
}

/**
 * App-wide transition coordinator boundary mounted around the root navigator.
 *
 * Golden rule:
 * 1. The moment a transition starts (tap or native transitionStart), activeTransition
 *    becomes true immediately so incoming screens mount paused on Frame 0 without
 *    stalling the outgoing screen with a Frame-0/Frame-1 re-render.
 * 2. Strictly after native transitionEnd settles (1 VSync frame), activeTransition
 *    flips back to false, waking ONLY the newly focused destination screen in one
 *    clean commit.
 */
export function TransitionMotionProvider({ children }: { children: ReactNode }) {
  useEffect(() => () => {
    clearTransitionWatchdog();
    cancelPendingEmit();
    inFlightCount = 0;
    activeTransition = false;
  }, []);

  return <>{children}</>;
}

export function useTransitionMotion(enabled = true): TransitionMotionValue {
  const [isTransitioning, setIsTransitioning] = useState(() => (enabled ? activeTransition : false));

  useEffect(() => {
    if (!enabled) {
      setIsTransitioning(false);
      return undefined;
    }
    const sync = () => setIsTransitioning((prev) => (prev === activeTransition ? prev : activeTransition));
    listeners.add(sync);
    sync();
    return () => {
      listeners.delete(sync);
    };
  }, [enabled]);

  return {
    isTransitioning,
    beginTransition: beginAppTransition,
    endTransition: endAppTransition,
  };
}
