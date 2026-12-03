import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import {
  applyNativeNetworkSnapshot,
  createOfflineError,
  isLikelyOffline,
  isOfflineError,
  reportNetworkFailure,
  reportNetworkSuccess,
  resetConnectivityForTests,
  subscribeReconnect,
} from '../../src/shared/services/connectivity.ts';
import { friendlyGoogleConnectError } from '../../src/features/access/services/googleAuthErrors.ts';
import { friendlyAnalysisError } from '../../src/features/analysis/utils/analysisErrors.ts';
import { friendlyWrittenMathError } from '../../src/features/analysis/utils/writtenMathErrors.ts';
import { offlineAllowancePresentation } from '../../src/features/access/utils/commercialPresentation.ts';

test('hybrid connectivity state detects offline errors, transitions cleanly, and notifies reconnect subscribers', () => {
  resetConnectivityForTests();
  let reconnects = 0;
  const unsub = subscribeReconnect(() => {
    reconnects += 1;
  });

  try {
    assert.equal(isLikelyOffline(), false);
    assert.equal(isOfflineError(createOfflineError()), true);
    assert.equal(isOfflineError({ code: 'functions/unavailable' }), true);
    assert.equal(isOfflineError({ message: 'Unable to resolve host "europe-west1.cloudfunctions.net"' }), true);
    assert.equal(isOfflineError({ code: 'functions/invalid-argument', message: 'bad input' }), false);

    // Signal 1 (OS network state) marks offline immediately.
    applyNativeNetworkSnapshot({ isConnected: false, isInternetReachable: false });
    assert.equal(isLikelyOffline(), true);
    assert.equal(reconnects, 0);

    // Coming back online fires reconnect exactly once.
    applyNativeNetworkSnapshot({ isConnected: true, isInternetReachable: true });
    assert.equal(isLikelyOffline(), false);
    assert.equal(reconnects, 1);

    // Signal 2 (request-level failure -> success) also triggers reconnect.
    reportNetworkFailure({ code: 'auth/network-request-failed' });
    assert.equal(isLikelyOffline(), true);
    reportNetworkSuccess();
    assert.equal(isLikelyOffline(), false);
    assert.equal(reconnects, 2);
  } finally {
    unsub();
    resetConnectivityForTests();
  }
});

test('offline Google sign-in does not falsely blame Family Link restrictions', () => {
  resetConnectivityForTests();
  try {
    applyNativeNetworkSnapshot({ isConnected: false, isInternetReachable: false });
    const message = friendlyGoogleConnectError(
      { code: 'ONE_TAP_START_FAILED' },
      { offline: isLikelyOffline() },
    );
    assert.match(message, /conexiune la internet/i);
    assert.doesNotMatch(message, /Family Link/i);

    applyNativeNetworkSnapshot({ isConnected: true, isInternetReachable: true });
    const onlineMessage = friendlyGoogleConnectError(
      { code: 'ONE_TAP_START_FAILED' },
      { offline: isLikelyOffline() },
    );
    assert.match(onlineMessage, /Family Link/i);
  } finally {
    resetConnectivityForTests();
  }
});

test('all AI error mappers render honest offline copy instead of asking to restart the app', () => {
  const err = createOfflineError();
  for (const text of [friendlyAnalysisError(err), friendlyWrittenMathError(err)]) {
    assert.match(text, /conexiune la internet/i);
    assert.doesNotMatch(text, /Repornește|Închide complet/i);
  }
  const offlinePill = offlineAllowancePresentation();
  assert.equal(offlinePill.label, 'Mod offline');
  assert.equal(offlinePill.note, 'OFFLINE');
});

test('regression guards: no offline Home strobe loop, no clipped toasts, and nav-bar safe overlays', () => {
  const root = process.cwd();
  const read = (rel: string) => readFileSync(resolve(root, rel), 'utf8');

  const actionToast = read('src/shared/ui/ActionToast.tsx');
  assert.match(actionToast, /pillWrap:\s*\{[\s\S]*?maxWidth:\s*'100%'/, 'ActionToast pillWrap must never overflow narrow phones with a fixed 420px width');

  const homeScreen = read('src/features/home/screens/HomeScreen.tsx');
  assert.match(homeScreen, /useConnectivity/, 'HomeScreen must subscribe live to connectivity changes');
  assert.match(homeScreen, /homeSurfaceShownOnce/, 'HomeScreen must latch mounted HomeSurface so retries never flash ReadinessScreen');
  assert.match(homeScreen, /if\s*\(!isLikelyOffline\(\)\)\s*\{\s*void refreshCommercialAccessIfStale\(\);/, 'HomeScreen warmup must skip commercial refresh while offline');

  const commercialCtx = read('src/features/access/context/CommercialContext.tsx');
  assert.match(commercialCtx, /if\s*\(isLikelyOffline\(\)\)\s*\{[\s\S]{0,220}return Promise\.resolve/, 'CommercialContext must short-circuit refresh when offline');
  assert.match(commercialCtx, /statusRef\.current\s*!==\s*'unavailable'/, 'CommercialContext must not bounce unavailable -> resolving during retries');

  const busyDock = read('src/shared/ui/BusyDockOverlay.tsx');
  assert.match(busyDock, /Math\.max\(bottomOffset,\s*68\)/, 'BusyDockOverlay must clear Android 3-button navigation bar');
});
