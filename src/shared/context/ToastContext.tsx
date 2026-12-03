import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useActionToast, type ShowToastInput } from '../hooks/useActionToast';
import {
  getToastDefaultBottomOffset,
  subscribeAppToastBus,
  subscribeToastDefaultBottomOffset,
} from '../services/toastBus';
import { ActionToast } from '../ui/ActionToast';

type AppToastContextValue = {
  showToast: (input: ShowToastInput) => void;
  hideToast: () => void;
};

const noopToast: AppToastContextValue = {
  showToast: () => undefined,
  hideToast: () => undefined,
};

const AppToastContext = createContext<AppToastContextValue>(noopToast);

/**
 * App-wide flagship toast host rendered once at the root so cross-screen
 * notifications (offline reconnect, streak ignition, shield recovery,
 * removal confirmations) share the exact ActionToast chrome, clear StudioTabBar
 * and Android system navigation bars cleanly, and survive screen transitions.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const { toast, showToast, hideToast } = useActionToast();
  const [overrideBottom, setOverrideBottom] = useState<number | null>(() => getToastDefaultBottomOffset());
  const value = useMemo(() => ({ showToast, hideToast }), [hideToast, showToast]);

  useEffect(() => subscribeAppToastBus(showToast), [showToast]);
  useEffect(() => subscribeToastDefaultBottomOffset(setOverrideBottom), []);

  const fallbackBottom = Math.max(insets.bottom, 48) + 18;
  const resolvedBottom = overrideBottom !== null ? Math.max(overrideBottom, fallbackBottom) : fallbackBottom;

  return (
    <AppToastContext.Provider value={value}>
      {children}
      <ActionToast
        toast={toast}
        bottomOffset={resolvedBottom}
        onDismiss={hideToast}
      />
    </AppToastContext.Provider>
  );
}

export function useAppToast(): AppToastContextValue {
  return useContext(AppToastContext);
}
