import { useFocusEffect } from '@react-navigation/native';
import type { StackScreenProps } from '@react-navigation/stack';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, StyleSheet, View } from 'react-native';
import { beginAppTransition } from '../../../shared/context/TransitionMotionContext';
import { ImageCropEditor } from '../components/ImageCropEditor';
import { useCommercial } from '../../access/context/CommercialContext';
import { isCommercialAccessExpired } from '../../access/services/commercialRefreshPolicy';
import { commercialGateFromError, isTemporaryCommercialLimit, preflightAnalysisAccess } from '../../access/services/commercial';
import { recordDiagnosticError } from '../../../shared/services/diagnostics';
import { createAnalysisRequestId } from '../../analysis/services/mathAnalysis';
import { clearPendingAnalysis, getPreparedPendingAnalysis, savePendingAnalysis } from '../../analysis/services/pendingAnalysis';
import { assertSessionActive, captureSession } from '../../../shared/services/sessionGuard';
import { deleteCapturedImageFiles } from '../services/temporaryImages';
import type { CapturedImage, FlowMode, RootStackParamList } from '../../../shared/types';

type Props = StackScreenProps<RootStackParamList, 'Review'>;

export function ReviewScreen({ navigation, route }: Props) {
  const { access: commercialAccess, applyServerAccess } = useCommercial();
  const [currentImage, setCurrentImage] = useState(route.params.image);
  const [activeMode, setActiveMode] = useState<FlowMode>(route.params.mode);
  const [accessError, setAccessError] = useState<string | null>(null);
  const [preflighting, setPreflighting] = useState(false);
  const continueLocked = useRef(false);
  const preflightInFlightRef = useRef(false);
  const focusedRef = useRef(true);

  useFocusEffect(useCallback(() => {
    focusedRef.current = true;
    continueLocked.current = false;
    preflightInFlightRef.current = false;
    setPreflighting(false);
    return () => {
      focusedRef.current = false;
    };
  }, []));

  useEffect(() => {
    if (!preflighting) return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => subscription.remove();
  }, [preflighting]);

  useEffect(() => navigation.addListener('beforeRemove', (event) => {
    if (preflightInFlightRef.current && event.data.action.type !== 'RESET') {
      event.preventDefault();
      return;
    }
    const pending = getPreparedPendingAnalysis();
    const pendingMatchesImage = pending?.schemaVersion === 2
      && (pending.image.uri === route.params.image.uri || pending.image.uri === currentImage.uri);
    const preserveBackgroundAnalysis = pendingMatchesImage
      && (event.data.action.type === 'RESET' || !focusedRef.current);
    if (pendingMatchesImage && !preserveBackgroundAnalysis) {
      clearPendingAnalysis(pending.requestId);
    }
    if (preserveBackgroundAnalysis && pending?.schemaVersion === 2) {
      deleteCapturedImageFiles([route.params.image.uri, currentImage.uri], [pending.image.uri]);
      return;
    }
    deleteCapturedImageFiles([route.params.image.uri, currentImage.uri]);
  }), [currentImage.uri, navigation, route.params.image.uri]);

  const continueToAnalysis = useCallback(async (editedImage: CapturedImage) => {
    if (continueLocked.current) return;

    continueLocked.current = true;
    preflightInFlightRef.current = true;
    setPreflighting(true);
    setAccessError(null);
    const requestId = createAnalysisRequestId();

    try {
      const session = captureSession();
      const freshLocalAccess = commercialAccess && !isCommercialAccessExpired(commercialAccess, Date.now())
        ? commercialAccess
        : null;
      if (freshLocalAccess && !freshLocalAccess.deviceRecall.shouldVerify && !freshLocalAccess.canAnalyze) {
        preflightInFlightRef.current = false;
        setPreflighting(false);
        beginAppTransition();
        navigation.navigate('Paywall', { source: 'quota', access: freshLocalAccess });
        return false;
      }
      const verifiedAccess = await preflightAnalysisAccess(requestId);
      assertSessionActive(session);
      applyServerAccess(verifiedAccess);
      if (!focusedRef.current) {
        continueLocked.current = false;
        preflightInFlightRef.current = false;
        setPreflighting(false);
        return false;
      }
      setCurrentImage((previous) => {
        if (previous.uri !== route.params.image.uri && previous.uri !== editedImage.uri) {
          deleteCapturedImageFiles([previous.uri]);
        }
        return editedImage;
      });
      savePendingAnalysis(activeMode, editedImage, requestId, session.userId);
      preflightInFlightRef.current = false;
      // Keep continueLocked held until ReviewScreen loses focus and regains it
      // via useFocusEffect so rapid double-taps can never emit a second requestId.
      setPreflighting(false);
      beginAppTransition();
      navigation.navigate('Processing', {
        mode: activeMode,
        image: editedImage,
        requestId,
        userId: session.userId,
        origin: 'review',
      });
      return true;
    } catch (error) {
      preflightInFlightRef.current = false;
      if (!focusedRef.current) {
        continueLocked.current = false;
        setPreflighting(false);
        return false;
      }
      const gate = commercialGateFromError(error);
      if (gate) {
        if (isTemporaryCommercialLimit(gate.reason)) {
          setAccessError(gate.message);
        } else {
          setPreflighting(false);
          beginAppTransition();
          navigation.navigate('Paywall', { source: 'quota', ...(gate.access ? { access: gate.access } : {}) });
        }
      } else {
        recordDiagnosticError('commercial_preflight', error);
        setAccessError('Nu am putut porni analiza. Verifică internetul și încearcă din nou.');
      }
      continueLocked.current = false;
      setPreflighting(false);
      return false;
    }
  }, [activeMode, applyServerAccess, commercialAccess, navigation, route.params.image.uri]);

  const retakeOrClose = useCallback(() => {
    beginAppTransition();
    const state = navigation.getState();
    const previousRoute = state.routes[state.index - 1]?.name;
    if (previousRoute === 'Capture') {
      navigation.goBack();
      return;
    }
    navigation.replace('Capture', { mode: activeMode });
  }, [activeMode, navigation]);

  return (
    <View style={styles.scene}>
      <ImageCropEditor
        image={currentImage}
        mode={activeMode}
        onModeChange={setActiveMode}
        actionError={accessError}
        onCancel={() => {
          beginAppTransition();
          navigation.goBack();
        }}
        onRetake={retakeOrClose}
        onApply={continueToAnalysis}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  scene: { flex: 1, backgroundColor: '#12082E' },
});
