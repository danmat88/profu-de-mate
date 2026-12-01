import { useCallback, useEffect, useRef, useState } from 'react';
import type { ActionToastState } from '../ui/ActionToast';

export type ShowToastInput = {
  message: string;
  subtitle?: string;
  tone?: ActionToastState['tone'];
  actionLabel?: string;
  onAction?: () => void;
  durationMs?: number;
};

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
    const durationMs = input.durationMs ?? (input.actionLabel ? 3400 : 2200);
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
      actionLabel: input.actionLabel,
      onAction: wrappedAction,
      durationMs,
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
