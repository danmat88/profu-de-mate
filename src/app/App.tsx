import { DefaultTheme, NavigationContainer, useNavigationContainerRef } from '@react-navigation/native';
import {
  CardStyleInterpolators,
  createStackNavigator,
  type StackNavigationOptions,
} from '@react-navigation/stack';
import { NavigationBar } from 'expo-navigation-bar';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Keyboard, StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { enableFreeze } from 'react-native-screens';
import { AppErrorBoundary } from './components/AppErrorBoundary';
import { LaunchSplash } from './components/LaunchSplash';
import { HomeMotionReadyContext } from '../features/home/context/HomeMotionContext';
import { CommercialProvider, useCommercial } from '../features/access/context/CommercialContext';
import {
  beginAppTransition,
  endAppTransition,
  TransitionMotionProvider,
} from '../shared/context/TransitionMotionContext';
import { ToastProvider } from '../shared/context/ToastContext';
import { useConnectivityMonitor } from '../shared/hooks/useConnectivity';
import { useReducedMotion } from '../shared/hooks/useReducedMotion';
import {
  PROFU_SPRING_CLOSE,
  PROFU_SPRING_OPEN,
  profuHorizontalInterpolator,
  profuVerticalInterpolator,
  renderProfuCardOverlay,
} from '../shared/motion/stackTransitions';
import { startImmersiveNavigationBarGuard } from '../shared/services/immersiveNavigationBar';
import { StableSafeAreaProvider } from '../shared/ui/StableSafeAreaProvider';
import { CaptureScreen } from '../features/capture/screens/CaptureScreen';
import { ExamGuideScreen } from '../features/exams/screens/ExamGuideScreen';
import { ExamResultScreen } from '../features/exams/screens/ExamResultScreen';
import { ExamSimulationScreen } from '../features/exams/screens/ExamSimulationScreen';
import { ExamsHubScreen } from '../features/exams/screens/ExamsHubScreen';
import { MathInputScreen } from '../features/math/screens/MathInputScreen';
import { MathProcessingScreen } from '../features/analysis/screens/MathProcessingScreen';
import { LessonScreen } from '../features/lessons/screens/LessonScreen';
import { LegalScreen } from '../features/account/screens/LegalScreen';
import { NotebookScreen } from '../features/lessons/screens/NotebookScreen';
import { PaywallScreen } from '../features/access/screens/PaywallScreen';
import { ProcessingScreen } from '../features/analysis/screens/ProcessingScreen';
import { ReviewScreen } from '../features/capture/screens/ReviewScreen';
import { SettingsScreen } from '../features/account/screens/SettingsScreen';
import { FormulaDetailScreen } from '../features/study/screens/FormulaDetailScreen';
import { FormulasScreen } from '../features/study/screens/FormulasScreen';
import { PracticeHubScreen } from '../features/practice/screens/PracticeHubScreen';
import { PracticeSessionScreen } from '../features/practice/screens/PracticeSessionScreen';
import { PracticeSummaryScreen } from '../features/practice/screens/PracticeSummaryScreen';
import { SummaryScreen } from '../features/lessons/screens/SummaryScreen';
import { StudioScreen } from './screens/StudioScreen';
import { reportNetworkFailure } from '../shared/services/connectivity';
import { recordDiagnosticError } from '../shared/services/diagnostics';
import { clearCachedCommercialAccess } from '../features/access/services/commercialAccessCache';
import { resetCommercialAccessRequest } from '../features/access/services/commercial';
import { resetPurchasesForSignedOutUser } from '../features/access/services/purchases';
import { discardPendingAnalysis, getPreparedPendingAnalysis, preparePendingAnalysisOnStartup } from '../features/analysis/services/pendingAnalysis';
import { clearExamLocalState } from '../features/exams/services/examStorage';
import { clearFavoriteLessonsCache } from '../features/lessons/services/lessons';
import { clearMathDrafts } from '../features/math/services/mathDraft';
import { clearPracticeLocalState } from '../features/practice/services/practiceStorage';
import { clearStudyLocalState } from '../features/study/services/studyStorage';
import { stopStudyProgressSync } from '../features/study/services/studySync';
import { registerTerminalSessionCleanup, resetFirebaseInitialization } from '../shared/services/firebase';
import { hasConfirmedAgeEligibility } from '../shared/storage/localPreferences';
import { preloadCriticalAppAssets, preloadSplashFonts } from './services/startupAssets';
import { StartupError, type StartupSnapshot } from './services/startupBootstrap';
import { currentStartupSession, prepareApplication } from './services/applicationStartup';
import { navigationStateAfterIdentityChange } from './navigation/sessionNavigation';
import { ReadinessScreen } from '../shared/ui/ReadinessScreen';
import { colors } from '../shared/theme';
import type { RootStackParamList } from '../shared/types';

const Stack = createStackNavigator<RootStackParamList>();
const NAVIGATION_THEME = {
  ...DefaultTheme,
  colors: { ...DefaultTheme.colors, background: colors.canvas, card: colors.canvas, text: colors.ink },
};

function isDarkSystemBarRoute(routeName: string | undefined): boolean {
  return routeName === 'Capture' || routeName === 'Review';
}

enableFreeze(true);
SplashScreen.setOptions({ duration: 0, fade: false });
void SplashScreen.preventAutoHideAsync();

registerTerminalSessionCleanup(() => {
  stopStudyProgressSync();
  clearStudyLocalState();
  clearPracticeLocalState();
  clearExamLocalState();
  clearFavoriteLessonsCache();
  discardPendingAnalysis();
  clearMathDrafts();
  void clearCachedCommercialAccess();
  void resetPurchasesForSignedOutUser();
});

type AppStartup = (StartupSnapshot & { offline: false }) | {
  offline: true;
  initialAccess: StartupSnapshot['initialAccess'] | null;
  pendingAnalysis: StartupSnapshot['pendingAnalysis'];
  verifiedAt: 0;
  sessionKey: string;
};

function SystemBarChrome({
  navigationRef,
  initialDark,
}: {
  navigationRef: ReturnType<typeof useNavigationContainerRef<RootStackParamList>>;
  initialDark: boolean;
}) {
  const [dark, setDark] = useState(initialDark);

  useEffect(() => {
    let settleTimer: ReturnType<typeof setTimeout> | null = null;
    const sync = () => {
      const route = navigationRef.getCurrentRoute();
      if (!route) return;
      const nextDark = isDarkSystemBarRoute(route.name);
      if (settleTimer) clearTimeout(settleTimer);
      // Defer hidden NavigationBar tint updates until after the native stack
      // transition finishes so Android WindowInsetsController never triggers
      // a mid-slide window relayout hitch.
      settleTimer = setTimeout(() => {
        settleTimer = null;
        setDark((prev) => (prev === nextDark ? prev : nextDark));
      }, 420);
    };
    const unsubscribe = navigationRef.addListener('state', sync);
    return () => {
      if (settleTimer) clearTimeout(settleTimer);
      unsubscribe();
    };
  }, [navigationRef]);

  return (
    <>
      <NavigationBar hidden style={dark ? 'dark' : 'light'} />
      <StatusBar style="light" />
    </>
  );
}

const AppExperience = memo(function AppExperience({ startup, interactive, revealReady, onReady }: { startup: AppStartup; interactive: boolean; revealReady: boolean; onReady: () => void }) {
  const { pendingAnalysis } = startup;
  const navigationRef = useNavigationContainerRef<RootStackParamList>();
  const initialRoute: keyof RootStackParamList = !startup.offline && pendingAnalysis?.schemaVersion === 3
    ? 'MathProcessing'
    : !startup.offline && pendingAnalysis
      ? 'Processing'
      : 'Home';
  const reducedMotion = useReducedMotion();
  const { authSessionKey } = useCommercial();
  const previousSessionKey = useRef(authSessionKey);
  const activePending = !startup.offline && pendingAnalysis && getPreparedPendingAnalysis()?.requestId === pendingAnalysis.requestId ? pendingAnalysis : null;
  const defaultScreenOptions = useMemo<StackNavigationOptions>(() => ({
    headerShown: false,
    freezeOnBlur: true,
    detachPreviousScreen: false,
    gestureEnabled: false,
    cardShadowEnabled: false,
    cardOverlayEnabled: true,
    cardOverlay: renderProfuCardOverlay,
    cardStyle: { backgroundColor: colors.canvas },
    animation: reducedMotion ? 'none' : 'default',
    gestureDirection: 'horizontal',
    cardStyleInterpolator: reducedMotion
      ? CardStyleInterpolators.forNoAnimation
      : profuHorizontalInterpolator,
    transitionSpec: {
      open: PROFU_SPRING_OPEN,
      close: PROFU_SPRING_CLOSE,
    },
  }), [reducedMotion]);
  const verticalScreenOptions = useMemo<StackNavigationOptions>(() => ({
    cardOverlayEnabled: true,
    cardOverlay: renderProfuCardOverlay,
    gestureDirection: 'vertical',
    cardStyleInterpolator: reducedMotion
      ? CardStyleInterpolators.forNoAnimation
      : profuVerticalInterpolator,
  }), [reducedMotion]);
  const captureScreenOptions = useMemo<StackNavigationOptions>(() => ({
    ...verticalScreenOptions,
    cardStyle: { backgroundColor: '#12082E' },
  }), [verticalScreenOptions]);
  const reviewScreenOptions = useMemo<StackNavigationOptions>(() => ({
    cardStyle: { backgroundColor: '#12082E' },
  }), []);
  const homeScreenOptions = useMemo<StackNavigationOptions>(() => ({
    cardOverlayEnabled: false,
  }), []);
  const replacePushOptions = useMemo<StackNavigationOptions>(() => ({
    animationTypeForReplace: 'push',
  }), []);
  const stackScreenListeners = useMemo(() => ({
    transitionStart: () => {
      if (Keyboard.isVisible()) Keyboard.dismiss();
      beginAppTransition();
    },
    transitionEnd: () => {
      endAppTransition();
    },
  }), []);
  const [navReady, setNavReady] = useState(false);
  const handleNavigationReady = useCallback(() => {
    setNavReady(true);
    requestAnimationFrame(() => requestAnimationFrame(onReady));
  }, [onReady]);

  useEffect(() => {
    if (previousSessionKey.current === authSessionKey) return;
    if (!navReady || !navigationRef.isReady()) return;
    previousSessionKey.current = authSessionKey;
    const rootState = navigationRef.getRootState();
    const routes = rootState?.routes ?? [];
    const topRouteObj = routes[rootState?.index ?? routes.length - 1];
    const currentRoute = topRouteObj?.name as keyof RootStackParamList | undefined;
    if (!currentRoute) return;
    const nextState = navigationStateAfterIdentityChange(
      routes.map((route) => route.name as keyof RootStackParamList),
      currentRoute,
    );
    if (nextState) {
      // Preserve both the active top route key (e.g. Paywall during 1-tap
      // connect-then-buy) and the warm Home root route key so StudioScreen
      // stays mounted without replaying cold-launch state.
      const existingHomeRoute = routes.find((route) => route.name === 'Home');
      const preservedRoutes = nextState.routes.map((route, idx) => {
        if (idx === nextState.index && topRouteObj && route.name === topRouteObj.name) {
          return { ...route, key: topRouteObj.key };
        }
        if (idx === 0 && route.name === 'Home' && existingHomeRoute) {
          return { ...route, key: existingHomeRoute.key };
        }
        return route;
      });
      beginAppTransition();
      navigationRef.resetRoot({ ...nextState, routes: preservedRoutes });
    }
  }, [authSessionKey, navReady, navigationRef]);

  return (
    <View style={styles.app}>
      <SystemBarChrome navigationRef={navigationRef} initialDark={isDarkSystemBarRoute(initialRoute)} />
      <View
        style={styles.navigator}
        pointerEvents={interactive ? 'auto' : 'none'}
        importantForAccessibility={interactive ? 'auto' : 'no-hide-descendants'}
      >
        <HomeMotionReadyContext.Provider value={revealReady}>
        <NavigationContainer
            ref={navigationRef}
            theme={NAVIGATION_THEME}
            onReady={handleNavigationReady}
          >
            <Stack.Navigator
              initialRouteName={activePending?.schemaVersion === 3 ? 'MathProcessing' : activePending ? 'Processing' : 'Home'}
              detachInactiveScreens={false}
              screenOptions={defaultScreenOptions}
              screenListeners={stackScreenListeners}
            >
              <Stack.Screen name="Home" component={StudioScreen} options={homeScreenOptions} />
              <Stack.Screen name="Formulas" component={FormulasScreen} />
              <Stack.Screen name="FormulaDetail" component={FormulaDetailScreen} />
              <Stack.Screen name="ExamGuide" component={ExamGuideScreen} />
              <Stack.Screen name="ExamsHub" component={ExamsHubScreen} />
              <Stack.Screen name="ExamSimulation" component={ExamSimulationScreen} />
              <Stack.Screen name="ExamResult" component={ExamResultScreen} options={replacePushOptions} />
              <Stack.Screen name="PracticeHub" component={PracticeHubScreen} />
              <Stack.Screen name="PracticeSession" component={PracticeSessionScreen} />
              <Stack.Screen name="PracticeSummary" component={PracticeSummaryScreen} options={replacePushOptions} />
              <Stack.Screen name="MathInput" component={MathInputScreen} options={verticalScreenOptions} />
              <Stack.Screen name="MathProcessing" component={MathProcessingScreen} initialParams={activePending?.schemaVersion === 3 ? { ...activePending, origin: 'home' } : undefined} />
              <Stack.Screen name="Notebook" component={NotebookScreen} />
              <Stack.Screen name="Settings" component={SettingsScreen} />
              <Stack.Screen name="Legal" component={LegalScreen} />
              <Stack.Screen name="Paywall" component={PaywallScreen} initialParams={{ source: 'settings' }} options={verticalScreenOptions} />
              <Stack.Screen name="Capture" component={CaptureScreen} options={captureScreenOptions} />
              <Stack.Screen name="Review" component={ReviewScreen} options={reviewScreenOptions} />
              <Stack.Screen name="Processing" component={ProcessingScreen} initialParams={activePending?.schemaVersion === 2 ? { ...activePending, origin: 'home' } : undefined} />
              <Stack.Screen name="Lesson" component={LessonScreen} options={replacePushOptions} />
              <Stack.Screen name="Summary" component={SummaryScreen} options={replacePushOptions} />
            </Stack.Navigator>
        </NavigationContainer>
        </HomeMotionReadyContext.Provider>
      </View>
    </View>
  );
});

function AppRoot() {
  useConnectivityMonitor();
  const [startup, setStartup] = useState<AppStartup>();
  const [visualsReady, setVisualsReady] = useState(false);
  const [splashIntroDone, setSplashIntroDone] = useState(false);
  const [navigationReady, setNavigationReady] = useState(false);
  const [showLaunchSplash, setShowLaunchSplash] = useState(true);
  const [homeRevealReady, setHomeRevealReady] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  const [retrying, setRetrying] = useState(false);
  const reducedMotion = useReducedMotion();
  const markSplashIntroDone = useCallback(() => setSplashIntroDone(true), []);
  const markNavigationReady = useCallback(() => setNavigationReady(true), []);
  const startHomeReveal = useCallback(() => setHomeRevealReady(true), []);
  const finishLaunch = useCallback(() => {
    setSplashIntroDone(true);
    setHomeRevealReady(true);
    setShowLaunchSplash(false);
  }, []);

  useEffect(() => {
    let active = true;
    let retryFeedbackTimer: ReturnType<typeof setTimeout> | undefined;
    const startedAt = Date.now();
    if (attempt === 0) setFailure(null);
    setStartup(undefined);
    setSplashIntroDone(false);
    setNavigationReady(false);
    setHomeRevealReady(false);
    setShowLaunchSplash(true);
    void preloadSplashFonts().then(() => {
      if (active) setVisualsReady(true);
    }).catch(() => undefined);
    void prepareApplication().then((snapshot) => {
      if (!active) return;
      if (__DEV__) console.info('[startup:ready]', snapshot.timings);
      setFailure(null);
      setRetrying(false);
      setStartup({ ...snapshot, offline: false });
    }).catch(async (error: unknown) => {
      recordDiagnosticError('startup_bootstrap', error);
      if (!active) return;
      const resourceFailure = error instanceof StartupError && error.stage === 'visuals';
      if (!resourceFailure) {
        // Offline-first fallback: enter the full Studio shell cleanly instead of
        // bricking the app on ReadinessScreen, showing honest Offline Mode.
        reportNetworkFailure(error);
        try {
          await preloadCriticalAppAssets();
          if (!active) return;
          const session = currentStartupSession();
          const pending = session ? await preparePendingAnalysisOnStartup().catch(() => null) : null;
          if (!active) return;
          const ownedPending = pending && session && pending.userId === session.userId ? pending : null;
          setVisualsReady(true);
          setFailure(null);
          setRetrying(false);
          setStartup({
            offline: true,
            initialAccess: null,
            pendingAnalysis: ownedPending,
            verifiedAt: 0,
            sessionKey: session?.key ?? 'offline-guest',
          });
          return;
        } catch (assetError) {
          recordDiagnosticError('startup_assets', assetError);
          if (!active) return;
          setFailure(new StartupError('visuals', assetError));
          setRetrying(false);
          return;
        }
      }
      const elapsed = Date.now() - startedAt;
      const delay = attempt > 0 ? Math.max(0, 350 - elapsed) : 0;
      if (delay > 0) {
        retryFeedbackTimer = setTimeout(() => {
          if (!active) return;
          setFailure(error);
          setRetrying(false);
        }, delay);
      } else {
        setFailure(error);
        setRetrying(false);
      }
    });
    return () => {
      active = false;
      if (retryFeedbackTimer) clearTimeout(retryFeedbackTimer);
    };
  }, [attempt]);

  useEffect(() => {
    if (failure) void SplashScreen.hideAsync().catch(() => undefined);
  }, [failure]);

  useEffect(() => startImmersiveNavigationBarGuard(), []);

  const retryStartup = () => {
    if (retrying) return;
    resetFirebaseInitialization();
    resetCommercialAccessRequest();
    setRetrying(true);
    setAttempt(value => value + 1);
  };

  if (failure && !startup) {
    return <ReadinessScreen
      busy={retrying}
      title="Aplicația nu este încă pregătită"
      message="Unele resurse ale aplicației nu s-au putut încărca. Încearcă din nou."
      onRetry={retryStartup}
    />;
  }

  return (
    <View style={styles.app}>
      {startup && (splashIntroDone || reducedMotion) ? <CommercialProvider initialAccess={startup.initialAccess} initialVerifiedAt={startup.verifiedAt} initiallyOffline={startup.offline}>
        <AppExperience
          startup={startup}
          interactive={homeRevealReady || !showLaunchSplash}
          revealReady={homeRevealReady || reducedMotion}
          onReady={markNavigationReady}
        />
      </CommercialProvider> : null}
      {showLaunchSplash ? <LaunchSplash ready={Boolean(startup) && navigationReady} visualsReady={visualsReady} onboardingPending={!hasConfirmedAgeEligibility()} homeCurtainHandoff={(!hasConfirmedAgeEligibility() || Boolean(startup?.initialAccess) || Boolean(startup?.offline)) && (!startup?.pendingAnalysis || Boolean(startup?.offline))} startupReady={Boolean(startup)} reducedMotion={reducedMotion} onIntroSettled={markSplashIntroDone} onRevealStart={startHomeReveal} onFinish={finishLaunch} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  gestureRoot: { flex: 1 },
  app: { flex: 1, backgroundColor: colors.canvas },
  navigator: { flex: 1 },
});

export default function App() {
  return (
    <GestureHandlerRootView style={styles.gestureRoot}>
      <StableSafeAreaProvider>
        <AppErrorBoundary onError={(error) => {
          void SplashScreen.hideAsync();
          recordDiagnosticError('app_render', error);
        }}>
          <TransitionMotionProvider>
            <ToastProvider>
              <AppRoot />
            </ToastProvider>
          </TransitionMotionProvider>
        </AppErrorBoundary>
      </StableSafeAreaProvider>
    </GestureHandlerRootView>
  );
}
