import { createContext, useContext, useEffect, useMemo, type ReactNode } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useActionToast, type ShowToastInput } from '../hooks/useActionToast';
import { subscribeAppToastBus } from '../services/toastBus';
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
 * removal confirmations) share the exact ActionToast chrome and survive
 * screen transitions without abrupt unmounting.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const { toast, showToast, hideToast } = useActionToast();
  const value = useMemo(() => ({ showToast, hideToast }), [hideToast, showToast]);

  useEffect(() => subscribeAppToastBus(showToast), [showToast]);

  return (
    <AppToastContext.Provider value={value}>
      {children}
      <ActionToast
        toast={toast}
        bottomOffset={Math.max(insets.bottom, 16) + 18}
        onDismiss={hideToast}
      />
    </AppToastContext.Provider>
  );
}

export function useAppToast(): AppToastContextValue {
  return useContext(AppToastContext);
}
