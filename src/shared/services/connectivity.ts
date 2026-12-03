export type ConnectivitySnapshot = {
  online: boolean;
  checked: boolean;
  checking: boolean;
  lastCheckedAt: number;
};

export type NativeNetworkSnapshot = {
  isConnected?: boolean | null;
  isInternetReachable?: boolean | null;
};

export type NativeNetworkAdapter = {
  getState: () => Promise<NativeNetworkSnapshot | null>;
  subscribe?: (onChange: (state: NativeNetworkSnapshot) => void) => () => void;
};

type ConnectivityListener = (snapshot: ConnectivitySnapshot) => void;
type ReconnectListener = () => void;

const PROBE_URL = 'https://clients3.google.com/generate_204';
const DEFAULT_PROBE_TIMEOUT_MS = 2_200;
const PROBE_COOLDOWN_MS = 3_000;

let online = true;
let checked = false;
let checking = false;
let lastCheckedAt = 0;
let inFlightProbe: Promise<boolean> | null = null;
let nativeAdapter: NativeNetworkAdapter | null = null;
let nativeUnsubscribe: (() => void) | null = null;

const listeners = new Set<ConnectivityListener>();
const reconnectListeners = new Set<ReconnectListener>();

let cachedSnapshot: ConnectivitySnapshot = {
  online,
  checked,
  checking,
  lastCheckedAt,
};

function emit(): void {
  cachedSnapshot = {
    online,
    checked,
    checking,
    lastCheckedAt,
  };
  listeners.forEach((listener) => {
    try {
      listener(cachedSnapshot);
    } catch {
      // Keep connectivity notifications isolated from subscriber errors.
    }
  });
}

function emitReconnect(): void {
  reconnectListeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // Keep reconnect handlers isolated.
    }
  });
}

function setOnlineState(nextOnline: boolean, markChecked = true): void {
  const wasOffline = !online;
  const changed = online !== nextOnline || (markChecked && !checked);
  online = nextOnline;
  if (markChecked) {
    checked = true;
    lastCheckedAt = Date.now();
  }
  if (changed) {
    emit();
  }
  if (wasOffline && nextOnline) {
    emitReconnect();
  }
}

export function getConnectivitySnapshot(): ConnectivitySnapshot {
  return cachedSnapshot;
}

export function isLikelyOffline(): boolean {
  return !online;
}

export function createOfflineError(
  message = 'Nu există conexiune la internet. Verifică conexiunea și încearcă din nou.',
): Error & { code: 'offline/unavailable' } {
  return Object.assign(new Error(message), { code: 'offline/unavailable' as const });
}

export function isOfflineError(error: unknown, depth = 0): boolean {
  if (!error || depth > 3) return false;
  if (typeof error === 'object') {
    const record = error as { code?: unknown; message?: unknown; cause?: unknown };
    const code = typeof record.code === 'string' ? record.code.toLocaleLowerCase('en-US') : '';
    if (
      code === 'offline/unavailable'
      || code.includes('network-request-failed')
      || code.includes('network_error')
      || code.includes('offline_connection_error')
      || code.endsWith('/unavailable')
      || code === 'unavailable'
      || code === 'network'
    ) {
      return true;
    }
    const message = typeof record.message === 'string' ? record.message.toLocaleLowerCase('en-US') : '';
    if (
      message.includes('network request failed')
      || message.includes('failed to fetch')
      || message.includes('unable to resolve host')
      || message.includes('no address associated with hostname')
      || message.includes('network is unreachable')
      || message.includes('internet connection appears to be offline')
      || message.includes('a network error')
      || message.includes('socket is closed')
      || message.includes('enotfound')
      || message.includes('eai_again')
      || message.includes('econnrefused')
      || message.includes('err_internet_disconnected')
      || message === 'offline'
    ) {
      return true;
    }
    if (record.cause && isOfflineError(record.cause, depth + 1)) {
      return true;
    }
  }
  return false;
}

export function reportNetworkSuccess(): void {
  setOnlineState(true, true);
}

export function reportNetworkFailure(error?: unknown): void {
  if (error === undefined || isOfflineError(error)) {
    setOnlineState(false, true);
  }
}

export function subscribeConnectivity(listener: ConnectivityListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function subscribeReconnect(listener: ReconnectListener): () => void {
  reconnectListeners.add(listener);
  return () => {
    reconnectListeners.delete(listener);
  };
}

export function applyNativeNetworkSnapshot(state: NativeNetworkSnapshot | null): void {
  if (!state) return;
  if (state.isConnected === false || state.isInternetReachable === false) {
    setOnlineState(false, true);
    return;
  }
  if (state.isConnected === true) {
    if (state.isInternetReachable === true) {
      setOnlineState(true, true);
    } else {
      // OS link came back (e.g. Wi-Fi joined); verify real internet reachability
      // so captive portals do not trigger false online transitions.
      void probeConnectivity({ force: true });
    }
  }
}

export function attachNativeNetworkAdapter(adapter: NativeNetworkAdapter): () => void {
  nativeUnsubscribe?.();
  nativeUnsubscribe = null;
  nativeAdapter = adapter;

  void adapter.getState()
    .then((state) => {
      if (nativeAdapter === adapter) applyNativeNetworkSnapshot(state);
    })
    .catch(() => undefined);

  if (adapter.subscribe) {
    nativeUnsubscribe = adapter.subscribe((state) => {
      if (nativeAdapter === adapter) applyNativeNetworkSnapshot(state);
    });
  }

  return () => {
    if (nativeAdapter === adapter) {
      nativeAdapter = null;
    }
    nativeUnsubscribe?.();
    nativeUnsubscribe = null;
  };
}

export async function probeConnectivity(options?: {
  timeoutMs?: number;
  force?: boolean;
}): Promise<boolean> {
  const force = options?.force ?? false;
  const timeoutMs = options?.timeoutMs ?? DEFAULT_PROBE_TIMEOUT_MS;
  const now = Date.now();

  if (!force && checked && now - lastCheckedAt < PROBE_COOLDOWN_MS) {
    return online;
  }
  if (inFlightProbe) return inFlightProbe;

  let task!: Promise<boolean>;
  task = (async () => {
    checking = true;
    emit();

    try {
      // Signal 1: Instant OS-level short-circuit (<1ms when native ExpoNetwork is linked).
      if (nativeAdapter) {
        try {
          const osState = await nativeAdapter.getState();
          if (osState && (osState.isConnected === false || osState.isInternetReachable === false)) {
            setOnlineState(false, true);
            return false;
          }
        } catch {
          // Fall through to Signal 2 reachability check.
        }
      }

      // Signal 2: Real reachability probe (catches captive portals & lie-fi).
      if (typeof fetch !== 'function') {
        return online;
      }
      const controller = typeof AbortController === 'function' ? new AbortController() : null;
      const timer = setTimeout(() => controller?.abort(), timeoutMs);
      try {
        const response = await fetch(PROBE_URL, {
          method: 'HEAD',
          cache: 'no-store',
          ...(controller ? { signal: controller.signal } : {}),
        });
        const reachable = response.status === 204 || (response.status >= 200 && response.status < 500);
        setOnlineState(reachable, true);
        return reachable;
      } catch {
        setOnlineState(false, true);
        return false;
      } finally {
        clearTimeout(timer);
      }
    } finally {
      checking = false;
      if (inFlightProbe === task) {
        inFlightProbe = null;
      }
      emit();
    }
  })();

  inFlightProbe = task;
  return task;
}

/** Test-only reset helper for deterministic unit tests. */
export function resetConnectivityForTests(): void {
  nativeUnsubscribe?.();
  nativeUnsubscribe = null;
  nativeAdapter = null;
  online = true;
  checked = false;
  checking = false;
  lastCheckedAt = 0;
  inFlightProbe = null;
  emit();
}
