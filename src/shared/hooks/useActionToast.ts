import { useCallback, useEffect, useRef, useState } from 'react';
import type { ActionToastIcon, ActionToastState } from '../ui/ActionToast';

export type ShowToastInput = {
  message: string;
  subtitle?: string;
  tone?: ActionToastState['tone'];
  icon?: ActionToastIcon;
  actionLabel?: string;
  onAction?: () => void;
  durationMs?: number;
  bottomOffset?: number;
};

function resolveDefaultDuration(input: ShowToastInput): number {
  if (input.durationMs !== undefined) return input.durationMs;
  if (input.actionLabel) return 3600;
  if (input.tone === 'error' || input.tone === 'warning' || input.tone === 'offline') return 3400;
  if (input.tone === 'streak') return 3000;
  return 2200;
}

/**
 * Manages auto-dismissing ActionToast notifications with:
 * - Strict sequence tokens so rapid toggles never cancel a newer toast.
 * - Single-fire idempotent Undo actions that keep the toast slot open when
 *   the action triggers a follow-up confirmation toast (e.g. "Pusă la loc").
 */
export function useActionToast() {
  const [toast, setToast] = useState<ActionToastState | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seqRef = useRef(0);

  const hideToast = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setToast(null);
  }, []);

  const showToast = useCallback((input: ShowToastInput) => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const id = ++seqRef.current;
    const durationMs = resolveDefaultDuration(input);
    let actionHandled = false;

    const wrappedAction = input.onAction
      ? () => {
        if (actionHandled) return;
        actionHandled = true;
        const seqBefore = seqRef.current;
        if (timerRef.current) {
          clearTimeout(timerRef.current);
          timerRef.current = null;
        }
        input.onAction?.();
        // If onAction did not publish a follow-up confirmation toast, dismiss cleanly.
        if (seqRef.current === seqBefore) {
          setToast((current) => (current?.id === id ? null : current));
        }
      }
      : undefined;

    setToast({
      id,
      message: input.message,
      subtitle: input.subtitle,
      tone: input.tone,
      icon: input.icon,
      actionLabel: input.actionLabel,
      onAction: wrappedAction,
      durationMs,
      bottomOffset: input.bottomOffset,
    });

    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      setToast((current) => (current?.id === id ? null : current));
    }, durationMs);
  }, []);

  useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current);
  }, []);

  return { toast, showToast, hideToast };
}
