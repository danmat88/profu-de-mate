import { useCallback, useRef, useSyncExternalStore } from 'react';

const NOOP_SUBSCRIBE = () => () => undefined;

/**
 * Focus-aware external store subscription: while `enabled` is false (e.g. a
 * background screen kept warm in VRAM behind an active stack route), store
 * mutations do NOT trigger wasted JS re-renders. The moment `enabled` flips
 * back to true, the hook re-subscribes and reads the latest snapshot cleanly.
 */
export function useFocusedStore<T>(
  subscribe: (listener: () => void) => () => void,
  getSnapshot: () => T,
  enabled = true,
): T {
  const snapshotRef = useRef<T | null>(null);
  if (enabled || snapshotRef.current === null) {
    snapshotRef.current = getSnapshot();
  }
  const activeSubscribe = useCallback(
    (listener: () => void) => (enabled ? subscribe(listener) : NOOP_SUBSCRIBE()),
    [enabled, subscribe],
  );
  const activeSnapshot = useCallback(() => {
    if (enabled || snapshotRef.current === null) {
      snapshotRef.current = getSnapshot();
    }
    return snapshotRef.current;
  }, [enabled, getSnapshot]);

  return useSyncExternalStore(activeSubscribe, activeSnapshot, getSnapshot);
}
