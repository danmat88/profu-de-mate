import type { ShowToastInput } from '../hooks/useActionToast';

type ToastSubscriber = (input: ShowToastInput) => void;

const subscribers = new Set<ToastSubscriber>();

export function subscribeAppToastBus(subscriber: ToastSubscriber): () => void {
  subscribers.add(subscriber);
  return () => {
    subscribers.delete(subscriber);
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
