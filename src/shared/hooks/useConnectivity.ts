import { requireOptionalNativeModule } from 'expo-modules-core';
import type { NetworkState } from 'expo-network';
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import {
  attachNativeNetworkAdapter,
  getConnectivitySnapshot,
  probeConnectivity,
  subscribeConnectivity,
  type ConnectivitySnapshot,
} from '../services/connectivity';

type ExpoNetworkApi = {
  getNetworkStateAsync: () => Promise<NetworkState>;
  addNetworkStateListener: (listener: (state: NetworkState) => void) => { remove: () => void };
};

let monitorRefCount = 0;
let stopNativeAdapter: (() => void) | null = null;
let stopAppStateListener: (() => void) | null = null;

function resolveExpoNetworkApi(): ExpoNetworkApi | null {
  try {
    // Guard against older dev binaries built before expo-network was added;
    // any binary built with expo-network resolves ExpoNetwork immediately.
    if (!requireOptionalNativeModule('ExpoNetwork')) {
      return null;
    }
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const api = require('expo-network') as Partial<ExpoNetworkApi>;
    if (typeof api.getNetworkStateAsync === 'function' && typeof api.addNetworkStateListener === 'function') {
      return api as ExpoNetworkApi;
    }
    return null;
  } catch {
    return null;
  }
}

function startConnectivityMonitor(): () => void {
  monitorRefCount += 1;
  if (monitorRefCount === 1) {
    // Signal 1: Instant Android OS ConnectivityManager callbacks via expo-network.
    const expoNetwork = resolveExpoNetworkApi();
    if (expoNetwork) {
      stopNativeAdapter = attachNativeNetworkAdapter({
        getState: () => expoNetwork.getNetworkStateAsync(),
        subscribe: (onChange) => {
          const sub = expoNetwork.addNetworkStateListener(onChange);
          return () => sub.remove();
        },
      });
    }

    // Signal 2: Real reachability check whenever the app returns to foreground.
    let previous = AppState.currentState;
    const appStateSub = AppState.addEventListener('change', (next) => {
      const returning = (previous === 'background' || previous === 'inactive') && next === 'active';
      previous = next;
      if (returning) {
        void probeConnectivity({ force: true });
      }
    });
    stopAppStateListener = () => appStateSub.remove();
  }

  return () => {
    monitorRefCount = Math.max(0, monitorRefCount - 1);
    if (monitorRefCount === 0) {
      stopNativeAdapter?.();
      stopNativeAdapter = null;
      stopAppStateListener?.();
      stopAppStateListener = null;
    }
  };
}

export function useConnectivityMonitor(): void {
  useEffect(() => startConnectivityMonitor(), []);
}

export function useConnectivity(): ConnectivitySnapshot & {
  checkNow: () => Promise<boolean>;
} {
  const snapshot = useSyncExternalStore(
    subscribeConnectivity,
    getConnectivitySnapshot,
    getConnectivitySnapshot,
  );
  const checkNow = useCallback(() => probeConnectivity({ force: true }), []);
  return { ...snapshot, checkNow };
}
