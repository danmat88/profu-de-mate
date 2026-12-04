import { getApp } from '@react-native-firebase/app';
import { getCrashlytics, setCrashlyticsCollectionEnabled } from '@react-native-firebase/crashlytics';
import { useIsFocused } from '@react-navigation/native';
import type { StackScreenProps } from '@react-navigation/stack';
import { LinearGradient } from 'expo-linear-gradient';
import type { ReactNode } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, BackHandler, Linking, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaFrame, useSafeAreaInsets } from 'react-native-safe-area-context';
import { legalDocument } from '../../../shared/config/legal';
import { beginAppTransition, useTransitionMotion } from '../../../shared/context/TransitionMotionContext';
import { useActionToast } from '../../../shared/hooks/useActionToast';
import { useConnectivity } from '../../../shared/hooks/useConnectivity';
import { useReducedMotion } from '../../../shared/hooks/useReducedMotion';
import { useResponsiveLayout } from '../../../shared/hooks/useResponsiveLayout';
import { useTransitionSettled } from '../../../shared/hooks/useTransitionSettled';
import { SILKY_EASE_OUT } from '../../../shared/motion/nativeMotion';
import { getAppVersionLabel } from '../../../shared/services/appInfo';
import { isLikelyOffline, isOfflineError, probeConnectivity } from '../../../shared/services/connectivity';
import { recordDiagnosticError } from '../../../shared/services/diagnostics';
import * as Haptics from '../../../shared/services/haptics';
import { colors, fonts, radii } from '../../../shared/theme';
import type { CommercialAccess, RootStackParamList } from '../../../shared/types';
import { ActionToast } from '../../../shared/ui/ActionToast';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { BusyDockOverlay } from '../../../shared/ui/BusyDockOverlay';
import {
  CachedInsetRelief,
  CachedOutsetShadow,
  CachedSurface,
  LIQUID_SHADOWS,
} from '../../../shared/ui/CachedRelief';
import { Chip } from '../../../shared/ui/Chip';
import { ComicBackdrop } from '../../../shared/ui/ComicBackdrop';
import { ComicBottomSheet } from '../../../shared/ui/ComicBottomSheet';
import { DeferredReveal } from '../../../shared/ui/DeferredReveal';
import { ComicSwitch } from '../../../shared/ui/ComicSwitch';
import { IconButton } from '../../../shared/ui/IconButton';
import { InlineNotice } from '../../../shared/ui/InlineNotice';
import { Mascot } from '../../../shared/ui/Mascot';
import { MiniGlyph } from '../../../shared/ui/MiniGlyph';
import { PlayfulLoader } from '../../../shared/ui/PlayfulLoader';
import { PressableScale } from '../../../shared/ui/PressableScale';
import { RoyalHeroCanopyBackdrop } from '../../../shared/ui/RoyalHeroCanopyBackdrop';
import { SmoothPop, SmoothReveal, SmoothSettle, SmoothSwapStage } from '../../../shared/ui/SmoothReveal';
import { SpotlightAura } from '../../../shared/ui/SpotlightAura';
import { Text } from '../../../shared/ui/Typography';
import { formatRoCount } from '../../../shared/utils/romanianGrammar';
import { QuotaResetTimer } from '../../access/components/QuotaResetTimer';
import { useCommercial } from '../../access/context/CommercialContext';
import { isCurrentUserGoogle } from '../../access/services/commercial';
import { friendlyGoogleConnectError, isGoogleSignInCancelledError } from '../../access/services/googleAuthErrors';
import { StudyTrackSheet } from '../../study/components/StudyTrackSheet';
import { setStudyTrack, useStudyProfile } from '../../study/services/studyStorage';
import { getStudyTrackMeta } from '../../study/types';
import { GoogleAccountButton } from '../components/GoogleAccountButton';
import { DataDeletionCancelledError } from '../services/dataManagement';

type Props = StackScreenProps<RootStackParamList, 'Settings'>;

type FrozenSettingsSnapshot = {
  access: CommercialAccess | null;
  identity: CommercialAccess['identity'] | null;
  hasGoogleAccount: boolean;
  studyProfile: ReturnType<typeof useStudyProfile>;
  diagnostics: boolean;
  online: boolean;
};

function SettingsSectionTitle({ children, tone }: { children: string; tone: string }) {
  return (
    <View style={styles.sectionHeading}>
      <View style={[styles.sectionMark, { backgroundColor: tone }]} />
      <Text style={styles.sectionTitle}>{children}</Text>
    </View>
  );
}

function PorcelainGroup({ children }: { children: ReactNode }) {
  return (
    <View style={styles.cardWrap}>
      <CachedOutsetShadow borderRadius={24} shadow={LIQUID_SHADOWS.cardOutsetSoft} />
      <View style={styles.porcelainGroup}>
        <LinearGradient
          colors={['#FFFFFF', '#FBF8FF']}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
          style={styles.fill}
        />
        <CachedInsetRelief borderRadius={24} shadow={LIQUID_SHADOWS.cardInsetSoft} />
        {children}
      </View>
    </View>
  );
}

function SettingsCanopyHeader({
  canopyTopStyle,
  contentWidth,
  backDisabled,
  onBack,
}: {
  canopyTopStyle: { paddingTop: number };
  contentWidth: number;
  backDisabled: boolean;
  onBack: () => void;
}) {
  return (
    <View style={[styles.canopy, canopyTopStyle]}>
      <LinearGradient
        colors={['#7E46FF', '#5A21EA', '#4113BC', '#2D0C8E']}
        start={{ x: 0.08, y: 0 }}
        end={{ x: 0.92, y: 1 }}
        style={styles.fill}
      />
      <RoyalHeroCanopyBackdrop showGradient={false} />

      <View style={[styles.canopyInner, { width: contentWidth }]}>
        <View style={styles.canopyRow}>
          <IconButton
            label="Înapoi"
            disabled={backDisabled}
            dimWhenDisabled={false}
            onPress={onBack}
            size={42}
            backdrop={
              <CachedOutsetShadow
                borderRadius={21}
                shadow={LIQUID_SHADOWS.canopyGlassOutset}
                padTop={10}
                padX={14}
                padBottom={18}
              />
            }
          >
            <MiniGlyph name="back" size={18} color={colors.violetDeep} />
          </IconButton>

          <View style={styles.canopyCopy}>
            <Text maxFontSizeMultiplier={1.25} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78} style={styles.canopyTitle}>
              Setări
            </Text>
            <View style={styles.canopyEyebrowRow}>
              <View style={styles.canopyEyebrowDot} />
              <Text maxFontSizeMultiplier={1.15} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.76} style={styles.canopyEyebrow}>
                APLICAȚIA TA
              </Text>
            </View>
          </View>

          <View style={styles.canopyBadge}>
            <CachedSurface
              borderRadius={21}
              backgroundColor="#FFFFFF"
              shadow={LIQUID_SHADOWS.orbSurface}
              borderWidth={1.6}
              borderColor={colors.lime}
              padTop={4}
              padX={6}
              padBottom={9}
            />
            <AppIcon name="settings" size={26} />
          </View>
        </View>
      </View>
    </View>
  );
}

type ComicSheetModalProps = {
  visible: boolean;
  busy?: boolean;
  dismissable?: boolean;
  alertRole?: boolean;
  onClose?: () => void;
  onAfterClose?: () => void;
  children: ReactNode;
};

/** Lazily mounts the unified native ComicBottomSheet only after first open. */
function ComicSheetModal({
  visible,
  busy = false,
  dismissable = true,
  alertRole = false,
  onClose,
  onAfterClose,
  children,
}: ComicSheetModalProps) {
  const [everOpened, setEverOpened] = useState(visible);
  if (visible && !everOpened) {
    setEverOpened(true);
  }
  if (!everOpened) return null;
  return (
    <ComicBottomSheet
      visible={visible}
      dismissible={dismissable && !busy}
      accessibilityRole={alertRole ? 'alert' : undefined}
      onClose={() => onClose?.()}
      onAfterClose={onAfterClose}
      maxHeight="92%"
      sheetStyle={styles.confirmSheet}
    >
      {children}
    </ComicBottomSheet>
  );
}

export function SettingsScreen({ navigation }: Props) {
  const frame = useSafeAreaFrame();
  const { gutter, contentWidth } = useResponsiveLayout(frame);
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const focused = useIsFocused();
  const transitionSettled = useTransitionSettled(navigation, reducedMotion);
  const { isTransitioning } = useTransitionMotion(focused && !reducedMotion);
  const ambientActive = focused && transitionSettled && !isTransitioning;
  const crashlyticsRef = useRef<ReturnType<typeof getCrashlytics> | null>(null);
  const getCrashlyticsInstance = () => {
    if (!crashlyticsRef.current) crashlyticsRef.current = getCrashlytics(getApp());
    return crashlyticsRef.current;
  };
  const diagnosticsLocked = useRef(false);
  const [diagnostics, setDiagnostics] = useState(() => {
    try {
      return getCrashlyticsInstance().isCrashlyticsCollectionEnabled;
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (!transitionSettled || diagnosticsLocked.current) return;
    try {
      setDiagnostics(getCrashlyticsInstance().isCrashlyticsCollectionEnabled);
    } catch {
      // Ignore transient native Crashlytics read failure.
    }
  }, [transitionSettled]);
  const studyProfile = useStudyProfile();
  const [trackSheetVisible, setTrackSheetVisible] = useState(false);
  const [trackSheetEverOpened, setTrackSheetEverOpened] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteModalHadGoogle, setDeleteModalHadGoogle] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteFinishedInSheet, setDeleteFinishedInSheet] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleteComplete, setDeleteComplete] = useState(false);
  const [externalDeletionPending, setExternalDeletionPending] = useState(false);
  const [connectingGoogle, setConnectingGoogle] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [disconnectingGoogle, setDisconnectingGoogle] = useState(false);
  const [logoutFinishedInSheet, setLogoutFinishedInSheet] = useState(false);
  const [frozenSnapshot, setFrozenSnapshot] = useState<FrozenSettingsSnapshot | null>(null);
  const [resetCurtainVisible, setResetCurtainVisible] = useState(false);
  const resetCurtainOpacity = useRef(new Animated.Value(0)).current;
  const resetCurtainAnimRef = useRef<Animated.CompositeAnimation | null>(null);
  const { online } = useConnectivity();
  const { toast, showToast, hideToast } = useActionToast();
  const {
    access,
    identity,
    loading: accessLoading,
    identityTransitionBusy,
    connectGoogle,
    disconnectGoogle,
    deleteAccount,
    refresh,
  } = useCommercial();
  const googleSignInBusy = connectingGoogle || (identityTransitionBusy && !disconnectingGoogle && !deleting);
  const accountBusy = connectingGoogle || disconnectingGoogle || deleting || identityTransitionBusy || resetCurtainVisible;
  const deleteSheetBusy = deleting || deleteFinishedInSheet;
  const logoutSheetBusy = disconnectingGoogle || logoutFinishedInSheet;
  const hasGoogleAccount = (access?.identity ?? identity) === 'google';
  // Freeze the background Settings layout while account deletion or sign-out is
  // running behind the modal scrim so nothing jumps or collapses underneath.
  const displayAccess = frozenSnapshot ? frozenSnapshot.access : access;
  const displayHasGoogleAccount = frozenSnapshot ? frozenSnapshot.hasGoogleAccount : hasGoogleAccount;
  const displayStudyProfile = frozenSnapshot ? frozenSnapshot.studyProfile : studyProfile;
  const displayDiagnostics = frozenSnapshot ? frozenSnapshot.diagnostics : diagnostics;
  const displayOnline = frozenSnapshot ? frozenSnapshot.online : online;
  const displayTrackMeta = getStudyTrackMeta(displayStudyProfile.track);
  const identityPulse = useRef(new Animated.Value(1)).current;
  const previousGoogleState = useRef(displayHasGoogleAccount);
  const noticeDelayTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingLogoutNotice = useRef(false);
  const pendingDeleteResetRef = useRef(false);
  const [deleteSheetVisible, setDeleteSheetVisible] = useState(false);

  const captureFrozenSnapshot = () => {
    setFrozenSnapshot({
      access,
      identity,
      hasGoogleAccount,
      studyProfile,
      diagnostics,
      online,
    });
  };

  useEffect(() => {
    if (previousGoogleState.current === displayHasGoogleAccount) return undefined;
    previousGoogleState.current = displayHasGoogleAccount;
    if (reducedMotion) return undefined;
    identityPulse.stopAnimation();
    identityPulse.setValue(0.985);
    const anim = Animated.timing(identityPulse, {
      toValue: 1,
      duration: 240,
      easing: SILKY_EASE_OUT,
      useNativeDriver: true,
    });
    anim.start();
    return () => {
      anim.stop();
      identityPulse.stopAnimation();
    };
  }, [displayHasGoogleAccount, identityPulse, reducedMotion]);

  useEffect(() => () => {
    if (noticeDelayTimer.current) clearTimeout(noticeDelayTimer.current);
    resetCurtainAnimRef.current?.stop();
  }, []);

  const showStatusNotice = (
    message: string,
    tone: 'lime' | 'cyan' | 'neutral',
    delayMs = 0,
    subtitle?: string,
  ) => {
    if (noticeDelayTimer.current) clearTimeout(noticeDelayTimer.current);
    const present = () => {
      showToast({
        message,
        subtitle,
        tone,
        durationMs: 2_800,
      });
    };
    if (delayMs > 0 && !reducedMotion) {
      noticeDelayTimer.current = setTimeout(present, delayMs);
    } else {
      present();
    }
  };

  const identityAnimated = useMemo(() => ({
    transform: [{ scale: identityPulse }],
  }), [identityPulse]);

  const busyStatusLabel = disconnectingGoogle
    ? 'Deconectez contul Google…'
    : deleting
      ? 'Șterg datele…'
      : 'Conectez contul Google…';
  const showBusyPill = accountBusy && !confirmLogout && !confirmDelete && !deleteComplete && !resetCurtainVisible;
  const deletionActionTitle = displayHasGoogleAccount ? 'Șterge contul și datele' : 'Șterge datele temporare';
  const deletionActionText = displayHasGoogleAccount
    ? 'Șterge definitiv contul Profu’ de mate, Caietul, progresul de studiu, simulările și raportările. Abonamentul Google Play se oprește separat.'
    : 'Șterge profilul temporar, Caietul, progresul de studiu, simulările și raportările. Aplicația va porni apoi cu un spațiu temporar nou.';
  const deletionConfirmTitle = deleteModalHadGoogle ? 'Ștergi contul și datele?' : 'Ștergi datele temporare?';
  const deletionConfirmText = deleteModalHadGoogle
    ? 'Contul Profu’ de mate, Caietul, lecțiile, progresul de studiu, istoricul simulărilor și raportările vor fi șterse definitiv. Aplicația va crea apoi un spațiu temporar nou, ca să poți continua fără conectare. Ștergerea nu reînnoiește acțiunile AI disponibile. Păstrăm doar contoarele tehnice minime necesare prevenirii abuzului, conform Politicii de confidențialitate. Abonamentul se oprește separat în Google Play.'
    : 'Profilul temporar, Caietul, lecțiile, progresul de studiu, istoricul simulărilor și raportările vor fi șterse definitiv. Aplicația va crea apoi un spațiu temporar nou. Ștergerea nu reînnoiește acțiunile AI disponibile; păstrăm doar contoarele tehnice minime necesare prevenirii abuzului, conform Politicii de confidențialitate.';
  const connectLocked = useRef(false);
  const deletionLocked = useRef(false);
  const logoutLocked = useRef(false);
  const isInteractionLocked = () => (
    accountBusy || connectLocked.current || logoutLocked.current || deletionLocked.current
  );
  const accountLabel = !displayOnline
    ? displayAccess?.premium.active
      ? displayAccess.premium.tier === 'max' ? 'PROFU’ MAX · OFFLINE' : 'PROFU’ PRO · OFFLINE'
      : 'MOD OFFLINE'
    : displayAccess?.premium.active
      ? displayAccess.premium.tier === 'max' ? 'PROFU’ MAX' : 'PROFU’ PRO'
      : displayHasGoogleAccount ? 'CONT GOOGLE CONECTAT' : 'SPAȚIUL TĂU';
  const accountTitle = !displayOnline
    ? 'Fără conexiune la internet'
    : !displayAccess
      ? displayHasGoogleAccount ? 'Caietul tău, în contul tău' : 'Setările tale, într-un singur loc'
      : displayAccess.premium.active
        ? `${displayAccess.premium.tier === 'max' ? 'Profu’ Max' : 'Profu’ Pro'} și Caietul sunt pe contul tău`
        : displayAccess.identity === 'google'
          ? 'Caietul poate fi recuperat'
          : 'Caietul este legat de această instalare';
  const accountText = !displayOnline
    ? 'Formulele, exersarea, simulările și calculatorul merg offline. Sincronizarea contului și acțiunile AI revin automat când ai din nou internet.'
    : !displayAccess
      ? accessLoading ? 'Poți folosi setările cât timp limita de azi se actualizează în fundal.' : 'Limita de azi nu este disponibilă momentan. Verifică internetul pentru actualizare.'
      : displayAccess.identity === 'google'
        ? `Ai ${displayAccess.remaining} din ${formatRoCount(displayAccess.limit, 'acțiune AI disponibilă', 'acțiuni AI disponibile')} astăzi. Contul Google păstrează Caietul și abonamentul pe toate telefoanele.`
        : `Ai ${displayAccess.remaining} din ${formatRoCount(displayAccess.limit, 'acțiune AI gratuită', 'acțiuni AI gratuite')} astăzi. Conectează-te cu Google pentru sincronizarea Caietului și pentru Pro sau Max.`;

  useEffect(() => {
    if (!accountBusy && !deleteComplete) return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => true);
    const removeUnsubscribe = navigation.addListener('beforeRemove', (event) => {
      if (event.data.action.type !== 'RESET') {
        event.preventDefault();
      }
    });
    return () => {
      subscription.remove();
      removeUnsubscribe();
    };
  }, [accountBusy, deleteComplete, navigation]);

  const connectAccount = async () => {
    if (isInteractionLocked()) return;
    if (isLikelyOffline() && !(await probeConnectivity({ force: true, timeoutMs: 1_800 }))) {
      Haptics.notification(Haptics.NotificationFeedbackType.Warning);
      showToast({
        message: 'Conectarea Google necesită internet',
        subtitle: 'Verifică conexiunea și încearcă din nou.',
        tone: 'offline',
        durationMs: 3_200,
      });
      return;
    }
    connectLocked.current = true;
    setConnectingGoogle(true);
    hideToast();
    try {
      const next = await connectGoogle();
      if (next?.identity === 'google' || isCurrentUserGoogle()) {
        Haptics.notification(Haptics.NotificationFeedbackType.Success);
        showStatusNotice('Contul Google este conectat.', 'lime', 200);
      }
    } catch (error) {
      if (isGoogleSignInCancelledError(error)) return;
      recordDiagnosticError('google_connect', error);
      const offline = isOfflineError(error) || isLikelyOffline();
      showToast({
        message: offline ? 'Conectarea Google necesită internet' : friendlyGoogleConnectError(error, { offline: false }),
        subtitle: offline ? 'Verifică conexiunea și încearcă din nou.' : undefined,
        tone: offline ? 'offline' : 'error',
        durationMs: 3_600,
      });
      Haptics.notification(offline ? Haptics.NotificationFeedbackType.Warning : Haptics.NotificationFeedbackType.Error);
    } finally {
      connectLocked.current = false;
      setConnectingGoogle(false);
    }
  };

  const toggleDiagnostics = async () => {
    if (isInteractionLocked() || diagnosticsLocked.current) return;
    diagnosticsLocked.current = true;
    const next = !diagnostics;
    setDiagnostics(next);
    Haptics.selection();
    try {
      await setCrashlyticsCollectionEnabled(getCrashlyticsInstance(), next);
    } catch {
      setDiagnostics(!next);
    } finally {
      diagnosticsLocked.current = false;
    }
  };

  const deleteData = async () => {
    if (isInteractionLocked()) return;
    if (isLikelyOffline() && !(await probeConnectivity({ force: true, timeoutMs: 1_800 }))) {
      setDeleteError('Ștergerea datelor necesită conexiune la internet. Verifică Wi-Fi sau datele mobile și încearcă din nou.');
      Haptics.notification(Haptics.NotificationFeedbackType.Warning);
      return;
    }
    deletionLocked.current = true;
    captureFrozenSnapshot();
    setDeleting(true);
    setDeleteError(null);
    try {
      const result = await deleteAccount();
      setDeleteFinishedInSheet(true);
      setDiagnostics(false);
      setExternalDeletionPending(result.externalBillingProfilePending);
      Haptics.notification(Haptics.NotificationFeedbackType.Success);
      setDeleteComplete(true);
    } catch (deletionError) {
      setFrozenSnapshot(null);
      if (deletionError instanceof DataDeletionCancelledError) return;
      recordDiagnosticError('data_deletion', deletionError);
      const code = deletionError && typeof deletionError === 'object'
        ? (deletionError as { code?: unknown }).code
        : undefined;
      setDeleteError(
        code === 'auth/user-mismatch'
          ? 'Ai ales alt cont Google decât cel conectat acum. Confirmă același cont Google pentru a șterge datele.'
          : 'Nu am putut finaliza ștergerea acum. Verifică conexiunea și încearcă din nou.',
      );
      Haptics.notification(Haptics.NotificationFeedbackType.Error);
    } finally {
      deletionLocked.current = false;
      setDeleting(false);
    }
  };

  const beginOnboardingResetAfterDeletion = () => {
    if (pendingDeleteResetRef.current) return;
    pendingDeleteResetRef.current = true;
    setResetCurtainVisible(true);
    if (reducedMotion) {
      resetCurtainOpacity.setValue(1);
    } else {
      resetCurtainOpacity.setValue(0);
      resetCurtainAnimRef.current?.stop();
      const veilAnim = Animated.timing(resetCurtainOpacity, {
        toValue: 1,
        duration: 210,
        easing: SILKY_EASE_OUT,
        isInteraction: false,
        useNativeDriver: true,
      });
      resetCurtainAnimRef.current = veilAnim;
      veilAnim.start();
    }
    setDeleteSheetVisible(true);
  };

  const disconnectAccount = async () => {
    if (isInteractionLocked()) return;
    if (isLikelyOffline() && !(await probeConnectivity({ force: true, timeoutMs: 1_800 }))) {
      setConfirmLogout(false);
      Haptics.notification(Haptics.NotificationFeedbackType.Warning);
      showToast({
        message: 'Deconectarea necesită internet',
        subtitle: 'Încearcă din nou când revii online.',
        tone: 'offline',
        durationMs: 3_200,
      });
      return;
    }
    logoutLocked.current = true;
    captureFrozenSnapshot();
    setDisconnectingGoogle(true);
    hideToast();
    try {
      await disconnectGoogle();
      pendingLogoutNotice.current = true;
      setLogoutFinishedInSheet(true);
      setConfirmLogout(false);
      Haptics.notification(Haptics.NotificationFeedbackType.Success);
    } catch (error) {
      setFrozenSnapshot(null);
      recordDiagnosticError('google_disconnect', error);
      const offline = isOfflineError(error) || isLikelyOffline();
      setConfirmLogout(false);
      showToast({
        message: offline ? 'Deconectarea necesită internet' : 'Nu am putut închide sesiunea.',
        subtitle: offline ? 'Încearcă din nou când revii online.' : 'Verifică conexiunea și încearcă din nou.',
        tone: offline ? 'offline' : 'error',
        durationMs: 3_400,
      });
      Haptics.notification(offline ? Haptics.NotificationFeedbackType.Warning : Haptics.NotificationFeedbackType.Error);
    } finally {
      logoutLocked.current = false;
      setDisconnectingGoogle(false);
    }
  };

  return (
    <View style={styles.safe}>
      <ComicBackdrop />
      <SettingsCanopyHeader
        canopyTopStyle={{ paddingTop: insets.top ?? 0 }}
        contentWidth={contentWidth}
        backDisabled={accountBusy}
        onBack={() => {
          if (isInteractionLocked()) return;
          beginAppTransition();
          navigation.goBack();
        }}
      />
      <ScrollView
        scrollEnabled={!accountBusy}
        removeClippedSubviews={false}
        showsVerticalScrollIndicator={false}
        style={styles.scroll}
        contentContainerStyle={[styles.content, { paddingHorizontal: gutter, paddingBottom: Math.max(insets.bottom, 14) + 20 }]}
      >
        <View collapsable={false} style={[styles.contentInner, { maxWidth: contentWidth }]}>
          <Animated.View pointerEvents={accountBusy ? 'none' : 'auto'} style={[styles.cardWrap, identityAnimated]}>
            <CachedOutsetShadow borderRadius={28} shadow={LIQUID_SHADOWS.cardOutset} />
            <View style={styles.identityCard}>
              <LinearGradient
                colors={['#FFFFFF', '#FBF8FF']}
                start={{ x: 0.5, y: 0 }}
                end={{ x: 0.5, y: 1 }}
                style={styles.fill}
              />
              <CachedInsetRelief borderRadius={28} shadow={LIQUID_SHADOWS.cardInset} />
              <View pointerEvents="none" style={styles.identityCornerTint} />
              <View style={styles.identityTopRow}>
                <View style={styles.identityMascotWrap}>
                  <SpotlightAura size={76} tone={displayAccess?.premium.active ? 'lime' : 'violet'} active={ambientActive} />
                  <Mascot pose={displayAccess?.premium.active ? 'cheer' : 'wave'} size={66} active={ambientActive} interactive={!accountBusy} />
                </View>
                <View style={styles.identityCopy}>
                  <Chip
                    label={accountLabel}
                    tone={!displayOnline ? 'cyanSoft' : displayAccess?.premium.active ? 'lime' : displayHasGoogleAccount ? 'cyanSoft' : 'violetSoft'}
                    outlined={Boolean(displayOnline && displayAccess?.premium.active)}
                  />
                  <Text style={styles.identityTitle}>{accountTitle}</Text>
                  <Text style={styles.identityText}>{accountText}</Text>
                </View>
              </View>
              {displayOnline && displayAccess?.resetAt ? (
                <QuotaResetTimer
                  resetAt={displayAccess.resetAt}
                  remaining={displayAccess.remaining}
                  limit={displayAccess.limit}
                  premium={displayAccess.premium.active}
                  planName={displayAccess.premium.tier === 'max' ? 'Max' : displayAccess.premium.active ? 'Pro' : null}
                  variant="embedded"
                  active={ambientActive}
                  style={styles.identityTimer}
                />
              ) : null}
            </View>
          </Animated.View>

          <View style={styles.accountGroup}>
            {!accessLoading && (!displayAccess || !displayOnline) ? (
              <PressableScale
                accessibilityRole="button"
                disabled={accountBusy}
                dimWhenDisabled={false}
                pressedScale={0.97}
                haptic="selection"
                onPress={() => {
                  if (isInteractionLocked()) return;
                  void (async () => {
                    const reachable = await probeConnectivity({ force: true, timeoutMs: 2_000 });
                    if (!reachable) {
                      Haptics.notification(Haptics.NotificationFeedbackType.Warning);
                      showToast({
                        message: 'Nu ai conexiune la internet',
                        subtitle: 'Verifică Wi-Fi sau datele mobile și încearcă din nou.',
                        tone: 'offline',
                        durationMs: 3_000,
                      });
                      return;
                    }
                    await refresh();
                  })();
                }}
                backdrop={
                  <CachedOutsetShadow
                    borderRadius={radii.pill}
                    shadow={LIQUID_SHADOWS.cyanSoftOutset}
                    padTop={3}
                    padX={6}
                    padBottom={10}
                  />
                }
                contentStyle={styles.accountRetry}
              >
                <CachedInsetRelief borderRadius={radii.pill} shadow={LIQUID_SHADOWS.cyanSoftInset} />
                <MiniGlyph name="spark" size={16} color={colors.ink} />
                <Text style={styles.accountRetryText}>{displayOnline ? 'Verifică din nou' : 'Verifică conexiunea'}</Text>
              </PressableScale>
            ) : null}

            {!displayHasGoogleAccount ? (
              <GoogleAccountButton
                busy={googleSignInBusy}
                disabled={accountBusy && !googleSignInBusy}
                note="Păstrezi Caietul în cloud și poți activa Pro sau Max"
                onPress={() => void connectAccount()}
              />
            ) : null}

            <View pointerEvents={accountBusy ? 'none' : 'auto'}>
              <PorcelainGroup>
                {displayHasGoogleAccount ? (
                  <Pressable
                    accessibilityRole="button"
                    disabled={accountBusy}
                    onPress={() => { if (isInteractionLocked()) return; Haptics.selection(); setLogoutFinishedInSheet(false); setConfirmLogout(true); }}
                    style={({ pressed }) => [styles.row, styles.rowBorder, pressed && styles.rowPressed]}
                  >
                    <View style={[styles.rowIcon, { backgroundColor: colors.cyanSoft }]}><AppIcon name="profile" size={30} /></View>
                    <View style={styles.rowCopy}>
                      <Text style={styles.rowTitle}>Deconectează contul Google</Text>
                      <Text style={styles.rowText}>Caietul rămâne în contul tău. Limita zilnică gratuită continuă pe acest telefon fără resetare.</Text>
                    </View>
                    <MiniGlyph name="next" size={17} color={colors.violetDeep} />
                  </Pressable>
                ) : null}

                <Pressable
                  accessibilityRole="button"
                  disabled={accountBusy}
                  onPress={() => { if (isInteractionLocked()) return; Haptics.selection(); beginAppTransition(); navigation.navigate('Paywall', { source: 'settings', ...(access ? { access } : {}) }); }}
                  style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
                >
                  <View style={[styles.rowIcon, { backgroundColor: displayAccess?.premium.active ? colors.lime : colors.violetSoft }]}>
                    <AppIcon name="trophy" size={30} />
                  </View>
                  <View style={styles.rowCopy}>
                    <Text style={styles.rowTitle}>
                      {displayAccess?.premium.active
                        ? displayAccess.premium.tier === 'max'
                          ? 'Administrează Profu’ Max'
                          : 'Profu’ Pro · Vezi Max'
                        : 'Vezi Profu’ Pro & Max'}
                    </Text>
                    <Text style={styles.rowText}>
                      {displayAccess?.premium.active
                        ? displayAccess.premium.tier === 'max'
                          ? 'Vezi limita de azi sau deschide abonamentul în Google Play.'
                          : 'Vezi limita de azi, treci la Profu’ Max sau administrează în Google Play.'
                        : `${displayAccess?.allowances.premiumDaily ?? 50} sau ${displayAccess?.allowances.maxDaily ?? 150} de acțiuni AI pe zi · Max include raționament extins.`}
                    </Text>
                  </View>
                  <MiniGlyph name="next" size={17} color={colors.violetDeep} />
                </Pressable>
              </PorcelainGroup>
            </View>
          </View>

          <View pointerEvents={accountBusy ? 'none' : 'auto'} style={styles.sectionBlock}>
            <SettingsSectionTitle tone={colors.violet}>Profil de studiu</SettingsSectionTitle>
            <PorcelainGroup>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  displayStudyProfile.hasChosenTrack
                    ? `Nivelul de studiu: ${displayTrackMeta.label}. Apasă pentru schimbare`
                    : 'Niciun nivel ales încă. Apasă pentru a alege clasa sau examenul'
                }
                disabled={accountBusy}
                onPress={() => {
                  if (isInteractionLocked()) return;
                  Haptics.selection();
                  setTrackSheetEverOpened(true);
                  setTrackSheetVisible(true);
                }}
                style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
              >
                <View
                  style={[
                    styles.rowIcon,
                    { backgroundColor: displayStudyProfile.hasChosenTrack ? colors.violetSoft : colors.goldSoft },
                  ]}
                >
                  <AppIcon name="class" size={30} />
                </View>
                <SmoothSettle
                  changeKey={`${displayStudyProfile.hasChosenTrack}-${displayStudyProfile.track}`}
                  style={styles.rowCopy}
                >
                  <View style={styles.rowTitleRow}>
                    <Text style={styles.rowTitle}>
                      {displayStudyProfile.hasChosenTrack ? displayTrackMeta.label : 'Alege nivelul de studiu'}
                    </Text>
                    {!displayStudyProfile.hasChosenTrack ? (
                      <View style={styles.trackUnchosenBadge}>
                        <Text style={styles.trackUnchosenBadgeText}>ALEGE</Text>
                      </View>
                    ) : null}
                  </View>
                  <Text style={styles.rowText}>
                    {displayStudyProfile.hasChosenTrack
                      ? displayTrackMeta.description
                      : 'Niciun nivel ales încă. Personalizează formulele, testele și simulările.'}
                  </Text>
                </SmoothSettle>
                <MiniGlyph name="next" size={17} color={displayStudyProfile.hasChosenTrack ? colors.violetDeep : '#8A5600'} />
              </Pressable>
            </PorcelainGroup>
          </View>

          <View pointerEvents={accountBusy ? 'none' : 'auto'} style={styles.sectionBlock}>
            <SettingsSectionTitle tone={colors.cyan}>Confidențialitate</SettingsSectionTitle>
            <PorcelainGroup>
              <Pressable
                accessibilityRole="switch"
                accessibilityState={{ checked: displayDiagnostics, disabled: accountBusy }}
                disabled={accountBusy}
                onPress={() => void toggleDiagnostics()}
                style={({ pressed }) => [styles.row, styles.rowBorder, pressed && styles.rowPressed]}
              >
                <View style={[styles.rowIcon, { backgroundColor: colors.cyanSoft }]}><AppIcon name="settings" size={30} /></View>
                <View style={styles.rowCopy}>
                  <Text style={styles.rowTitle}>Rapoarte tehnice opționale</Text>
                  <Text style={styles.rowText}>Ne ajută să reparăm erorile aplicației. Fotografia problemei nu este inclusă.</Text>
                </View>
                <ComicSwitch value={displayDiagnostics} />
              </Pressable>

              <View style={styles.row}>
                <View style={[styles.rowIcon, { backgroundColor: colors.limeSoft }]}><AppIcon name="privacy" size={30} /></View>
                <View style={styles.rowCopy}>
                  <Text style={styles.rowTitle}>Fotografiile nu intră în Caiet</Text>
                  <Text style={styles.rowText}>Sunt micșorate pe telefon și trimise securizat, fără să fie păstrate pe server. Detaliile sunt explicate la „Legal și siguranță”.</Text>
                </View>
              </View>
            </PorcelainGroup>
          </View>

          <DeferredReveal visible={transitionSettled} gap={13}>
              <View pointerEvents={accountBusy ? 'none' : 'auto'} style={styles.sectionBlock}>
                <SettingsSectionTitle tone={colors.peach}>Datele tale</SettingsSectionTitle>
            <PorcelainGroup>
              <View style={[styles.row, styles.rowBorder]}>
                <View style={[styles.rowIcon, { backgroundColor: colors.violetSoft }]}><AppIcon name="notebook" size={30} /></View>
                <View style={styles.rowCopy}>
                  <Text style={styles.rowTitle}>Cât timp păstrăm datele</Text>
                  <Text style={styles.rowText}>Lecțiile nesalvate se șterg după 7 zile, iar contoarele zilnice după cel mult 35 de zile. După ștergere pot rămâne numai contoarele tehnice minime anti-abuz, pentru perioadele explicate la „Legal și siguranță”.</Text>
                </View>
              </View>

              <Pressable
                accessibilityRole="button"
                disabled={accountBusy}
                onPress={() => { if (isInteractionLocked()) return; Haptics.selection(); setDeleteFinishedInSheet(false); setDeleteError(null); setDeleteModalHadGoogle(hasGoogleAccount); setConfirmDelete(true); }}
                style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
              >
                <View style={[styles.rowIcon, styles.deleteIcon]}><MiniGlyph name="wrong" size={19} color={colors.paper} /></View>
                <View style={styles.rowCopy}>
                  <Text style={styles.deleteTitle}>{deletionActionTitle}</Text>
                  <Text style={styles.rowText}>{deletionActionText}</Text>
                </View>
                <MiniGlyph name="next" size={17} color={colors.rose} />
              </Pressable>
            </PorcelainGroup>
          </View>

          <View pointerEvents={accountBusy ? 'none' : 'auto'} style={styles.sectionBlock}>
            <SettingsSectionTitle tone={colors.limeDeep}>Despre aplicație</SettingsSectionTitle>
            <PorcelainGroup>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Ajutor și suport pe e-mail la ${legalDocument.supportEmail}`}
                disabled={accountBusy}
                onPress={() => {
                  if (isInteractionLocked()) return;
                  Haptics.selection();
                  void Linking.openURL(`mailto:${legalDocument.supportEmail}?subject=${encodeURIComponent('Suport Profu’ de mate')}`).catch(() => {
                    showStatusNotice('Nu am găsit o aplicație de e-mail', 'cyan', 0, `Scrie-ne la ${legalDocument.supportEmail}`);
                  });
                }}
                style={({ pressed }) => [styles.row, styles.rowBorder, pressed && styles.rowPressed]}
              >
                <View style={[styles.rowIcon, { backgroundColor: colors.limeSoft }]}><AppIcon name="help" size={30} /></View>
                <View style={styles.rowCopy}>
                  <Text style={styles.rowTitle}>Ajutor și suport</Text>
                  <Text style={styles.rowText}>Scrie-ne la {legalDocument.supportEmail} pentru întrebări, sugestii sau probleme tehnice.</Text>
                </View>
                <MiniGlyph name="next" size={17} color={colors.violetDeep} />
              </Pressable>

              <Pressable
                accessibilityRole="button"
                disabled={accountBusy}
                onPress={() => { if (isInteractionLocked()) return; Haptics.selection(); beginAppTransition(); navigation.navigate('Legal'); }}
                style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
              >
                <View style={[styles.rowIcon, { backgroundColor: colors.cyanSoft }]}><AppIcon name="privacy" size={30} /></View>
                <View style={styles.rowCopy}>
                  <Text style={styles.rowTitle}>Legal și siguranță</Text>
                  <Text style={styles.rowText}>Confidențialitatea, folosirea inteligenței artificiale, păstrarea datelor și regulile aplicației.</Text>
                </View>
                <MiniGlyph name="next" size={17} color={colors.violetDeep} />
              </Pressable>
            </PorcelainGroup>
          </View>

          <View style={styles.versionRow}>
            <Text style={styles.version}>{getAppVersionLabel()}</Text>
          </View>
          </DeferredReveal>
        </View>
      </ScrollView>

      <BusyDockOverlay
        visible={showBusyPill}
        label={busyStatusLabel}
        bottomOffset={Math.max(insets.bottom, 48) + 20}
      />

      <ActionToast
        toast={showBusyPill ? null : toast}
        bottomOffset={Math.max(insets.bottom, 48) + 18}
        onDismiss={hideToast}
      />

      <ComicSheetModal
        visible={(confirmDelete || deleteComplete) && !deleteSheetVisible}
        busy={deleteSheetBusy}
        dismissable={!deleteComplete}
        alertRole={deleteComplete}
        onClose={() => {
          if (!deleteComplete) setConfirmDelete(false);
        }}
        onAfterClose={() => {
          setDeleteFinishedInSheet(false);
          if (pendingDeleteResetRef.current) {
            pendingDeleteResetRef.current = false;
            setConfirmDelete(false);
            setDeleteComplete(false);
            setDeleteSheetVisible(false);
            beginAppTransition();
            navigation.reset({ index: 0, routes: [{ name: 'Home' }] });
          } else {
            setFrozenSnapshot(null);
          }
        }}
      >
        <ScrollView
          bounces={false}
          showsVerticalScrollIndicator={false}
          style={styles.confirmScroll}
          contentContainerStyle={styles.confirmSheetContent}
        >
          <SmoothSwapStage
            phase={deleteComplete ? 'complete' : 'confirm'}
            distance={14}
            exitDuration={150}
            enterDuration={280}
            style={styles.sheetPhaseStage}
            renderPhase={(phase) => (phase === 'complete' ? (
              <View style={styles.sheetPhaseInner}>
                <SmoothPop fromScale={0.82} style={styles.sheetMascotStage}>
                  <SpotlightAura size={96} tone="lime" active={deleteComplete && !deleteSheetVisible} />
                  <Mascot pose="cheer" size={86} active={deleteComplete && !deleteSheetVisible} />
                </SmoothPop>
                <SmoothReveal delay={40} distance={8}>
                  <Chip label="ȘTERGERE ÎNCHEIATĂ" tone="lime" />
                </SmoothReveal>
                <SmoothReveal delay={85} distance={10} style={styles.sheetCopyWrap}>
                  <Text style={styles.confirmTitle}>Datele tale au fost șterse.</Text>
                  <Text style={styles.confirmText}>
                    {externalDeletionPending
                      ? 'Datele aplicației au fost șterse. Cererea de ștergere a profilului tehnic de plăți a fost înregistrată și necesită verificarea echipei de suport.'
                      : 'Contul sau profilul anterior și datele asociate au fost șterse. Aplicația pornește acum cu un spațiu temporar nou, fără legătură cu identitatea ștearsă.'}
                  </Text>
                </SmoothReveal>
                <SmoothReveal delay={135} distance={12} style={styles.confirmActionWrap}>
                  <PressableScale
                    accessibilityRole="button"
                    pressedScale={0.97}
                    haptic="medium"
                    onPress={beginOnboardingResetAfterDeletion}
                    backdrop={
                      <CachedOutsetShadow
                        borderRadius={radii.pill}
                        shadow={LIQUID_SHADOWS.limeOutset}
                        padTop={4}
                        padX={8}
                        padBottom={12}
                      />
                    }
                    contentStyle={styles.successButton}
                  >
                    <LinearGradient
                      colors={['#FFE278', '#FFC02E', '#EA940A']}
                      start={{ x: 0.08, y: 0 }}
                      end={{ x: 0.92, y: 1 }}
                      style={styles.fill}
                    />
                    <CachedInsetRelief borderRadius={radii.pill} shadow={LIQUID_SHADOWS.limeInset} />
                    <Text style={styles.successButtonText}>Înapoi la început</Text>
                    <MiniGlyph name="next" size={18} color={colors.ink} />
                  </PressableScale>
                </SmoothReveal>
              </View>
            ) : (
              <View style={styles.sheetPhaseInner}>
                <View style={styles.sheetMascotStage}>
                  <SpotlightAura size={96} tone="rose" active={confirmDelete} />
                  <Mascot pose="oops" size={86} active={confirmDelete} />
                </View>
                <Chip label="ACȚIUNE DEFINITIVĂ" tone="roseSoft" />
                <Text style={styles.confirmTitle}>{deletionConfirmTitle}</Text>
                <Text style={styles.confirmText}>{deletionConfirmText}</Text>
                {deleteError ? (
                  <InlineNotice tone={online ? 'error' : 'offline'} message={deleteError} compact style={styles.confirmErrorNotice} />
                ) : null}
                <PressableScale
                  accessibilityRole="button"
                  disabled={deleteSheetBusy}
                  pressedScale={0.97}
                  haptic="medium"
                  onPress={() => void deleteData()}
                  style={styles.confirmActionWrap}
                  backdrop={
                    <CachedOutsetShadow
                      borderRadius={radii.pill}
                      shadow={LIQUID_SHADOWS.peachOutset}
                      padTop={4}
                      padX={8}
                      padBottom={12}
                    />
                  }
                  contentStyle={styles.confirmDelete}
                >
                  <LinearGradient
                    colors={['#FF7488', '#FF4D66', '#E02D48']}
                    start={{ x: 0.08, y: 0 }}
                    end={{ x: 0.92, y: 1 }}
                    style={styles.fill}
                  />
                  <CachedInsetRelief borderRadius={radii.pill} shadow={LIQUID_SHADOWS.peachInset} />
                  {deleteSheetBusy ? <PlayfulLoader micro inverse /> : <MiniGlyph name="wrong" size={18} color={colors.paper} />}
                  <Text style={styles.confirmDeleteText}>{deleteSheetBusy ? 'Șterg datele…' : deleteModalHadGoogle ? 'Da, șterge contul' : 'Da, șterge datele'}</Text>
                </PressableScale>
                <Pressable accessibilityRole="button" disabled={deleteSheetBusy} onPress={() => setConfirmDelete(false)} style={styles.cancel}>
                  <Text style={styles.cancelText}>Păstrează datele</Text>
                </Pressable>
              </View>
            ))}
          />
        </ScrollView>
      </ComicSheetModal>

      <ComicSheetModal
        visible={confirmLogout}
        busy={logoutSheetBusy}
        onClose={() => setConfirmLogout(false)}
        onAfterClose={() => {
          setLogoutFinishedInSheet(false);
          setFrozenSnapshot(null);
          if (pendingLogoutNotice.current) {
            pendingLogoutNotice.current = false;
            showStatusNotice('Te-ai deconectat din contul Google.', 'cyan', 60);
          }
        }}
      >
        <ScrollView
          bounces={false}
          showsVerticalScrollIndicator={false}
          style={styles.confirmScroll}
          contentContainerStyle={styles.confirmSheetContent}
        >
          <View style={styles.sheetMascotStage}>
            <SpotlightAura size={96} tone="cyan" active={confirmLogout} />
            <Mascot pose="wave" size={86} active={confirmLogout} />
          </View>
          <Chip label="SCHIMBI CONTUL DE PE TELEFON" tone="cyanSoft" />
          <Text style={styles.confirmTitle}>Te deconectezi?</Text>
          <Text style={styles.confirmText}>Nu se șterge nimic și nu se resetează nicio limită. Caietul, acțiunile folosite azi și abonamentul rămân legate de contul Google și reapar când îl conectezi din nou.</Text>
          <PressableScale
            accessibilityRole="button"
            disabled={logoutSheetBusy}
            pressedScale={0.97}
            haptic="medium"
            onPress={() => void disconnectAccount()}
            style={styles.confirmActionWrap}
            backdrop={
              <CachedOutsetShadow
                borderRadius={radii.pill}
                shadow={LIQUID_SHADOWS.cyanOutset}
                padTop={4}
                padX={8}
                padBottom={12}
              />
            }
            contentStyle={styles.confirmLogout}
          >
            <LinearGradient
              colors={['#74ECFA', '#43D6E6', '#21B4C8']}
              start={{ x: 0.08, y: 0 }}
              end={{ x: 0.92, y: 1 }}
              style={styles.fill}
            />
            <CachedInsetRelief borderRadius={radii.pill} shadow={LIQUID_SHADOWS.cyanInset} />
            {logoutSheetBusy ? <PlayfulLoader micro /> : <MiniGlyph name="next" size={18} color={colors.ink} />}
            <Text style={styles.confirmLogoutText}>{logoutSheetBusy ? 'Deconectez…' : 'Da, deconectează-mă'}</Text>
          </PressableScale>
          <Pressable accessibilityRole="button" disabled={logoutSheetBusy} onPress={() => setConfirmLogout(false)} style={styles.cancel}>
            <Text style={styles.cancelText}>Rămân conectat</Text>
          </Pressable>
        </ScrollView>
      </ComicSheetModal>

      {trackSheetEverOpened ? (
        <StudyTrackSheet
          visible={trackSheetVisible}
          selectedTrack={studyProfile.hasChosenTrack ? studyProfile.track : null}
          onSelect={(nextTrack) => {
            setStudyTrack(nextTrack);
            setTrackSheetVisible(false);
            showStatusNotice(`Nivel activ: ${getStudyTrackMeta(nextTrack).label}`, 'lime');
          }}
          onClose={() => setTrackSheetVisible(false)}
        />
      ) : null}

      {resetCurtainVisible ? (
        <Animated.View
          pointerEvents="auto"
          style={[styles.resetCurtain, { opacity: resetCurtainOpacity }]}
        >
          <LinearGradient
            colors={['#EDEAF8', colors.canvas, colors.canvas]}
            locations={[0, 0.34, 1]}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            style={styles.fill}
          />
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.canvas },
  fill: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  cardWrap: { position: 'relative' },

  canopy: {
    width: '100%',
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
    overflow: 'hidden',
    paddingBottom: 16,
    position: 'relative',
    zIndex: 4,
  },
  canopyInner: {
    maxWidth: 560,
    alignSelf: 'center',
    paddingTop: 6,
  },
  canopyRow: {
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  canopyActionBtn: {
    borderRadius: 21,
    borderWidth: 1.1,
    borderColor: 'rgba(255, 255, 255, 0.92)',
    backgroundColor: '#FFFFFF',
  },
  canopyCopy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  canopyTitle: {
    fontFamily: fonts.display,
    color: colors.paper,
    fontSize: 24,
    lineHeight: 28,
    letterSpacing: -0.3,
    textShadowColor: 'rgba(18, 6, 62, 0.28)',
    textShadowOffset: { width: 0, height: 1.5 },
    textShadowRadius: 3,
  },
  canopyEyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  canopyEyebrowDot: {
    width: 6.5,
    height: 6.5,
    borderRadius: 3.5,
    backgroundColor: colors.lime,
  },
  canopyEyebrow: {
    fontFamily: fonts.bodyBold,
    color: 'rgba(242, 238, 255, 0.9)',
    fontSize: 10,
    letterSpacing: 0.9,
    includeFontPadding: false,
  },
  canopyBadge: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    position: 'relative',
  },

  scroll: { flex: 1 },
  content: { paddingTop: 14 },
  contentInner: { width: '100%', alignSelf: 'center', gap: 13 },
  accountGroup: { gap: 12 },
  sectionBlock: { gap: 8 },
  identityCard: {
    minHeight: 152,
    borderRadius: 28,
    borderWidth: 1.1,
    borderColor: 'rgba(255, 255, 255, 0.94)',
    backgroundColor: '#FFFFFF',
    padding: 16,
    gap: 12,
    overflow: 'hidden',
    position: 'relative',
  },
  identityCornerTint: {
    position: 'absolute',
    width: 130,
    height: 130,
    borderRadius: 65,
    top: -60,
    right: -40,
    backgroundColor: 'rgba(124, 60, 255, 0.06)',
  },
  identityTopRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  identityTimer: { width: '100%' },
  identityMascotWrap: {
    width: 78,
    height: 78,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  identityCopy: { flex: 1, minWidth: 0, alignItems: 'flex-start' },
  identityTitle: { fontFamily: fonts.displaySemi, color: colors.ink, fontSize: 18, lineHeight: 22, marginTop: 6 },
  identityText: { fontFamily: fonts.body, color: colors.inkSoft, fontSize: 13, lineHeight: 18.5, marginTop: 3 },
  accountRetry: {
    minHeight: 46,
    borderRadius: radii.pill,
    borderWidth: 1.1,
    borderColor: 'rgba(255, 255, 255, 0.92)',
    backgroundColor: colors.cyanSoft,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    overflow: 'hidden',
    position: 'relative',
  },
  accountRetryText: { fontFamily: fonts.bodyBold, color: colors.ink, fontSize: 13.5 },

  sectionHeading: { minHeight: 28, marginTop: 4, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 4 },
  sectionMark: { width: 8, height: 8, borderRadius: 4 },
  sectionTitle: { fontFamily: fonts.displaySemi, color: colors.ink, fontSize: 17.5, lineHeight: 21 },

  porcelainGroup: {
    borderRadius: 24,
    borderWidth: 1.1,
    borderColor: 'rgba(255, 255, 255, 0.94)',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 14,
    paddingVertical: 4,
    overflow: 'hidden',
    position: 'relative',
  },
  row: { minHeight: 72, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 11 },
  rowBorder: { borderBottomWidth: 1, borderBottomColor: 'rgba(124, 60, 255, 0.07)' },
  rowPressed: { opacity: 0.88, transform: [{ scale: 0.99 }] },
  rowIcon: {
    width: 42,
    height: 42,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowCopy: { flex: 1, minWidth: 0 },
  rowTitleRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 7 },
  rowTitle: { fontFamily: fonts.displaySemi, color: colors.ink, fontSize: 15, lineHeight: 19, flexShrink: 1 },
  trackUnchosenBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: radii.pill,
    backgroundColor: '#FFF3BF',
    borderWidth: 1,
    borderColor: '#E5BE3A',
  },
  trackUnchosenBadgeText: {
    fontFamily: fonts.bodyBold,
    color: '#734A00',
    fontSize: 9.5,
    letterSpacing: 0.6,
    includeFontPadding: false,
  },
  rowText: { fontFamily: fonts.body, color: colors.inkSoft, fontSize: 13, lineHeight: 18, marginTop: 2 },

  deleteIcon: { backgroundColor: colors.rose },
  deleteTitle: { fontFamily: fonts.displaySemi, color: colors.rose, fontSize: 15, lineHeight: 19 },
  versionRow: { alignItems: 'center', paddingVertical: 12 },
  version: { fontFamily: fonts.bodyBold, color: colors.inkMuted, fontSize: 12.5 },

  confirmSheet: { paddingHorizontal: 0 },
  confirmScroll: { width: '100%' },
  confirmSheetContent: { alignItems: 'center', paddingHorizontal: 22, paddingTop: 14, paddingBottom: 22 },
  sheetPhaseStage: { width: '100%' },
  sheetPhaseInner: { width: '100%', alignItems: 'center' },
  sheetCopyWrap: { width: '100%', alignItems: 'center' },
  resetCurtain: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: colors.canvas,
    zIndex: 60,
  },
  sheetMascotStage: { width: 106, height: 100, alignItems: 'center', justifyContent: 'center', marginBottom: 6, position: 'relative' },
  confirmTitle: { fontFamily: fonts.display, color: colors.ink, fontSize: 25, lineHeight: 29, textAlign: 'center', marginTop: 10 },
  confirmText: { maxWidth: 340, fontFamily: fonts.body, color: colors.inkSoft, fontSize: 13, lineHeight: 19, textAlign: 'center', marginTop: 6 },
  confirmErrorNotice: { width: '100%', marginTop: 12 },
  confirmActionWrap: { width: '100%', marginTop: 16 },
  confirmDelete: {
    width: '100%',
    minHeight: 52,
    borderRadius: radii.pill,
    borderWidth: 1.1,
    borderColor: 'rgba(255, 255, 255, 0.36)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    overflow: 'hidden',
    position: 'relative',
  },
  confirmDeleteText: { fontFamily: fonts.displaySemi, color: colors.paper, fontSize: 16.5 },
  confirmLogout: {
    width: '100%',
    minHeight: 52,
    borderRadius: radii.pill,
    borderWidth: 1.1,
    borderColor: 'rgba(255, 255, 255, 0.72)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    overflow: 'hidden',
    position: 'relative',
  },
  confirmLogoutText: { fontFamily: fonts.displaySemi, color: colors.ink, fontSize: 16.5 },
  cancel: { minHeight: 46, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18, marginTop: 6 },
  cancelText: { fontFamily: fonts.bodyBold, color: colors.inkSoft, fontSize: 13.5 },
  successButton: {
    width: '100%',
    minHeight: 54,
    borderRadius: radii.pill,
    borderWidth: 1.1,
    borderColor: 'rgba(255, 255, 255, 0.72)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    overflow: 'hidden',
    position: 'relative',
  },
  successButtonText: { fontFamily: fonts.displaySemi, color: colors.ink, fontSize: 16.5 },
});
