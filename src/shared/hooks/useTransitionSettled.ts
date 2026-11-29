import { useEffect, useRef, useState } from 'react';
import { useTransitionMotion } from '../context/TransitionMotionContext';

type TransitionEvent = {
  data?: Readonly<{ closing?: boolean }>;
};

type TransitionNavigation = {
  isFocused?: () => boolean;
  addListener?: {
    (event: 'transitionStart', callback: (event: TransitionEvent) => void): () => void;
    (event: 'transitionEnd', callback: (event: TransitionEvent) => void): () => void;
    (event: 'focus', callback: () => void): () => void;
    (event: 'blur', callback: () => void): () => void;
    (event: 'beforeRemove', callback: () => void): () => void;
  };
};

/**
 * Returns `false` while the native stack push transition is sliding in, then
 * flips to `true` once `transitionEnd` fires (with a bounded fallback).
 * Keeping ambient loops, layout animations, WebView mounts and background calls
 * paused until `transitionEnd` lets the screen glide in at a locked 60/120fps.
 */
export function useTransitionSettled(
  navigation: TransitionNavigation | undefined,
  reducedMotion: boolean,
  fallbackMs = 600,
): boolean {
  const [settled, setSettled] = useState(reducedMotion);

  useEffect(() => {
    if (reducedMotion) {
      setSettled(true);
      return undefined;
    }
    let done = false;
    let fallback: ReturnType<typeof setTimeout> | null = null;
    let settleFrame1: number | null = null;
    let settleFrame2: number | null = null;
    let settleTimer: ReturnType<typeof setTimeout> | null = null;
    const clearFallback = () => {
      if (fallback) {
        clearTimeout(fallback);
        fallback = null;
      }
    };
    const clearSettleWork = () => {
      if (settleFrame1 !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(settleFrame1);
        settleFrame1 = null;
      }
      if (settleFrame2 !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(settleFrame2);
        settleFrame2 = null;
      }
      if (settleTimer) {
        clearTimeout(settleTimer);
        settleTimer = null;
      }
    };
    const commitSettled = () => {
      if (done) return;
      done = true;
      clearFallback();
      clearSettleWork();
      setSettled(true);
    };
    const markSettled = () => {
      if (done) return;
      clearFallback();
      clearSettleWork();
      if (typeof requestAnimationFrame === 'function') {
        settleFrame1 = requestAnimationFrame(() => {
          settleFrame1 = null;
          settleFrame2 = requestAnimationFrame(() => {
            settleFrame2 = null;
            settleTimer = setTimeout(commitSettled, 60);
          });
        });
      } else {
        commitSettled();
      }
    };
    const armFallback = (delayMs: number) => {
      clearFallback();
      fallback = setTimeout(commitSettled, delayMs);
    };

    const unsubscribeStart = navigation?.addListener?.('transitionStart', (event) => {
      if (!done && !event.data?.closing) {
        armFallback(fallbackMs + 140);
      }
    });
    const unsubscribeEnd = navigation?.addListener?.('transitionEnd', (event) => {
      if (!event.data?.closing) markSettled();
    });
    armFallback(fallbackMs);

    return () => {
      done = true;
      clearFallback();
      clearSettleWork();
      unsubscribeStart?.();
      unsubscribeEnd?.();
    };
  }, [fallbackMs, navigation, reducedMotion]);

  return settled;
}

type ScreenMotionOptions = {
  /** Set true for the initial root screen (Home) that never slides in on launch. */
  initiallySettled?: boolean;
  /** Safety timeout if Android skips a transitionEnd callback. */
  fallbackMs?: number;
};

/**
 * Returns `true` ONLY when this screen is focused, has finished gliding in, AND
 * no stack transition is currently running anywhere in the navigator.
 *
 * Focus/blur transitions are deferred past the active native animation window
 * so neither the outgoing screen (push) nor the returning screen (pop) suffers
 * synchronous mid-transition React re-render storms.
 */
export function useScreenMotionActive(
  navigation: TransitionNavigation | undefined,
  reducedMotion: boolean,
  options?: ScreenMotionOptions,
): boolean {
  const initiallySettled = options?.initiallySettled ?? false;
  const fallbackMs = options?.fallbackMs ?? 600;
  const [focused, setFocused] = useState(() => navigation?.isFocused?.() ?? true);
  const wantFocusedRef = useRef(focused);
  // Subscribe to global transitions ONLY while this screen is focused so covered
  // stack screens never re-render when deeper screens navigate.
  const { isTransitioning } = useTransitionMotion(focused && !reducedMotion);
  const pushedSettled = useTransitionSettled(navigation, reducedMotion || initiallySettled, fallbackMs);

  useEffect(() => {
    if (!navigation?.addListener) return undefined;
    let focusTimer: ReturnType<typeof setTimeout> | null = null;
    let raf1: number | null = null;
    let raf2: number | null = null;

    const clearPending = () => {
      if (focusTimer) {
        clearTimeout(focusTimer);
        focusTimer = null;
      }
      if (raf1 !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(raf1);
        raf1 = null;
      }
      if (raf2 !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(raf2);
        raf2 = null;
      }
    };

    const scheduleFocusWake = (delayMs: number) => {
      clearPending();
      if (reducedMotion) {
        setFocused(true);
        return;
      }
      focusTimer = setTimeout(() => {
        focusTimer = null;
        if (wantFocusedRef.current) setFocused(true);
      }, delayMs);
    };

    const unsubFocus = navigation.addListener('focus', () => {
      wantFocusedRef.current = true;
      // Wait for the closing transition above us to finish before waking idle loops
      // so returning to Home / parent screens triggers ZERO mid-transition renders.
      scheduleFocusWake(340);
    });

    const unsubBlur = navigation.addListener('blur', () => {
      wantFocusedRef.current = false;
      clearPending();
      if (reducedMotion) {
        setFocused(false);
        return;
      }
      // Defer pausing until the incoming screen finishes covering us (350ms),
      // avoiding a synchronous Frame-0 re-render of heavy outgoing trees like Home.
      focusTimer = setTimeout(() => {
        focusTimer = null;
        if (!wantFocusedRef.current) setFocused(false);
      }, 380);
    });

    const unsubBeforeRemove = navigation.addListener('beforeRemove', () => {
      wantFocusedRef.current = false;
      clearPending();
      if (reducedMotion) {
        setFocused(false);
        return;
      }
      focusTimer = setTimeout(() => {
        focusTimer = null;
        if (!wantFocusedRef.current) setFocused(false);
      }, 300);
    });

    const unsubEnd = navigation.addListener('transitionEnd', (event) => {
      if (!wantFocusedRef.current || event.data?.closing) return;
      clearPending();
      if (reducedMotion || typeof requestAnimationFrame !== 'function') {
        setFocused(true);
        return;
      }
      raf1 = requestAnimationFrame(() => {
        raf1 = null;
        raf2 = requestAnimationFrame(() => {
          raf2 = null;
          focusTimer = setTimeout(() => {
            focusTimer = null;
            if (wantFocusedRef.current) setFocused(true);
          }, 60);
        });
      });
    });

    return () => {
      clearPending();
      unsubFocus?.();
      unsubBlur?.();
      unsubBeforeRemove?.();
      unsubEnd?.();
    };
  }, [navigation, reducedMotion]);

  if (reducedMotion) return focused;
  return focused && pushedSettled && !isTransitioning;
}
