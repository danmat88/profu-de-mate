import type { ShowToastInput } from '../hooks/useActionToast';

export type AppToastEvent = ShowToastInput;

type ToastSubscriber = (input: ShowToastInput) => void;
type BottomOffsetSubscriber = (offset: number | null) => void;

const subscribers = new Set<ToastSubscriber>();
const bottomOffsetSubscribers = new Set<BottomOffsetSubscriber>();
let defaultBottomOffset: number | null = null;

export function subscribeAppToastBus(subscriber: ToastSubscriber): () => void {
  subscribers.add(subscriber);
  return () => {
    subscribers.delete(subscriber);
  };
}

export function getToastDefaultBottomOffset(): number | null {
  return defaultBottomOffset;
}

export function setToastDefaultBottomOffset(offset: number | null): void {
  if (defaultBottomOffset === offset) return;
  defaultBottomOffset = offset;
  bottomOffsetSubscribers.forEach((subscriber) => {
    try {
      subscriber(defaultBottomOffset);
    } catch {
      // Keep layout listeners isolated.
    }
  });
}

export function subscribeToastDefaultBottomOffset(subscriber: BottomOffsetSubscriber): () => void {
  bottomOffsetSubscribers.add(subscriber);
  return () => {
    bottomOffsetSubscribers.delete(subscriber);
  };
}

/**
 * Pure-JS app toast emitter usable from services and contexts without importing
 * React Native UI modules. ToastProvider delivers these via the root ActionToast.
 */
export function emitAppToast(input: ShowToastInput): void {
  subscribers.forEach((subscriber) => {
    try {
      subscriber(input);
    } catch {
      // Keep emitters isolated from UI subscribers.
    }
  });
}
