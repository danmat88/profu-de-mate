import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const temporaryImagesSource = await readFile(
  new URL('../../src/features/capture/services/temporaryImages.ts', import.meta.url),
  'utf8',
);
const imagePipelineSource = await readFile(
  new URL('../../src/features/capture/services/imagePipeline.ts', import.meta.url),
  'utf8',
);
const reviewSource = await readFile(
  new URL('../../src/features/capture/screens/ReviewScreen.tsx', import.meta.url),
  'utf8',
);
const homeSource = await readFile(
  new URL('../../src/features/home/screens/HomeScreen.tsx', import.meta.url),
  'utf8',
);
const homeSurfaceSource = await readFile(new URL('../../src/features/home/components/HomeSurface.tsx', import.meta.url), 'utf8');
const processingSource = await readFile(
  new URL('../../src/features/analysis/screens/ProcessingScreen.tsx', import.meta.url),
  'utf8',
);
const lessonSource = await readFile(
  new URL('../../src/features/lessons/screens/LessonScreen.tsx', import.meta.url),
  'utf8',
);
const lessonPresentationSource = await readFile(
  new URL('../../src/features/lessons/services/lessonPresentation.ts', import.meta.url),
  'utf8',
);
const pendingAnalysisSource = await readFile(
  new URL('../../src/features/analysis/services/pendingAnalysis.ts', import.meta.url),
  'utf8',
);
const mathAnalysisSource = await readFile(
  new URL('../../src/features/analysis/services/mathAnalysis.ts', import.meta.url),
  'utf8',
);
const captureSource = await readFile(
  new URL('../../src/features/capture/screens/CaptureScreen.tsx', import.meta.url),
  'utf8',
);
const cropSource = await readFile(
  new URL('../../src/features/capture/components/ImageCropEditor.tsx', import.meta.url),
  'utf8',
);
const appSource = await readFile(
  new URL('../../src/app/App.tsx', import.meta.url),
  'utf8',
);
const segmentedToggleSource = await readFile(
  new URL('../../src/shared/ui/SegmentedToggle.tsx', import.meta.url),
  'utf8',
);
const analysisActivitySource = await readFile(
  new URL('../../src/features/analysis/components/AnalysisActivity.tsx', import.meta.url),
  'utf8',
);
const mathProcessingSource = await readFile(
  new URL('../../src/features/analysis/screens/MathProcessingScreen.tsx', import.meta.url),
  'utf8',
);
const summarySource = await readFile(
  new URL('../../src/features/lessons/screens/SummaryScreen.tsx', import.meta.url),
  'utf8',
);
const notebookSource = await readFile(
  new URL('../../src/features/lessons/screens/NotebookScreen.tsx', import.meta.url),
  'utf8',
);

test('raw camera and picker cache copies remain visible through finalization and are released by the flow owner', () => {
  assert.doesNotMatch(imagePipelineSource, /deleteTransientCapturedSource/);
  assert.match(temporaryImagesSource, /uri\.startsWith\(getCachePrefix\(\)\)/);
  assert.match(temporaryImagesSource, /isManagedTemporaryImage\(uri\)/);
  assert.match(temporaryImagesSource, /export function deleteCapturedImageFiles/);
  assert.match(cropSource, /originalImage\.current\.uri,[\s\S]*workingImageRef\.current\.uri,[\s\S]*preparedSubmission\.current\?\.image\.uri/);
});

test('capture cleanup is retried for every root startup and Home focus', () => {
  assert.doesNotMatch(temporaryImagesSource, /startupCleanupComplete/);
  assert.match(temporaryImagesSource, /clearTemporaryCapturedImagesExcept\(keepUris\)/);
  assert.match(homeSource, /useFocusEffect[\s\S]*preparePendingAnalysisOnStartup\(\)/);
});

test('leaving Processing for Home preserves and resumes the same pending analysis', () => {
  const backgroundAction = processingSource.match(/const continueInBackground = \(\) => \{([\s\S]*?)\n  \};/)?.[1] ?? '';
  assert.match(backgroundAction, /returnHomePreservingStack\(navigation\)/);
  assert.doesNotMatch(backgroundAction, /clearPendingAnalysis/);
  assert.doesNotMatch(processingSource, /Oprește analiza și revino acasă|>OPREȘTE</);
  assert.match(processingSource, /analyzeOrResumeMathImage\([\s\S]*route\.params\.origin === 'home'/);
  assert.match(mathAnalysisSource, /getAnalysisStatus/);
  assert.match(mathAnalysisSource, /waitForExistingAnalysis/);
  assert.match(homeSource, /navigation\.navigate\('Processing', \{ \.\.\.pending, origin: 'home' \}\)/);
  assert.match(homeSource, /navigation\.navigate\('MathProcessing', \{ \.\.\.pending, origin: 'home' \}\)/);
  assert.match(homeSurfaceSource, /Fotografia și progresul sunt păstrate\./);
  assert.match(homeSource, /useState<PendingAnalysis \| null>\(\(\) => getPreparedPendingAnalysis\(\) \?\? null\)/);
  assert.doesNotMatch(homeSource, /pendingStatusLoading|pendingAnalysis === undefined/);
  assert.match(pendingAnalysisSource, /preparedSnapshot = pending/);
  assert.match(pendingAnalysisSource, /preparedSnapshot = value/);
  assert.match(pendingAnalysisSource, /preparedSnapshot = null/);
});

test('Processing returns to Review only when Review is the real origin', () => {
  assert.match(processingSource, /route\.params\.origin === 'review' && navigation\.canGoBack\(\)/);
  assert.match(reviewSource, /requestId,[\s\S]*origin: 'review'/);
  assert.match(processingSource, /canReturnToPhoto \? 'Înapoi la fotografia aleasă' : 'Înapoi acasă'/);
});

test('Processing releases its managed photo when the flow abandons it', () => {
  const returnAction = processingSource.match(/const returnToPhotoOrHome = \(\) => \{([\s\S]*?)\n  \};/)?.[1] ?? '';
  const retakeAction = processingSource.match(/const retakePhoto = \(\) => \{([\s\S]*?)\n  \};/)?.[1] ?? '';
  assert.match(returnAction, /if \(canReturnToPhoto\) navigation\.goBack\(\)/);
  assert.match(returnAction, /else \{[\s\S]*deleteTemporaryCapturedImages\(\[route\.params\.image\.uri\]\)/);
  assert.match(retakeAction, /deleteTemporaryCapturedImages\(\[route\.params\.image\.uri\]\)/);
});

test('leaving Review deletes the currently managed image while preserving backgrounded pending analysis and unblocking Lesson back', () => {
  assert.match(reviewSource, /addListener\('beforeRemove'[\s\S]*preflightInFlightRef\.current && event\.data\.action\.type !== 'RESET'/);
  assert.match(reviewSource, /preserveBackgroundAnalysis[\s\S]*deleteCapturedImageFiles\(\[route\.params\.image\.uri, currentImage\.uri\], \[pending\.image\.uri\]\)/);
  assert.match(reviewSource, /deleteCapturedImageFiles\(\[route\.params\.image\.uri, currentImage\.uri\]\)/);
  assert.match(cropSource, /getPreparedPendingAnalysis\(\)[\s\S]*keepUris/);
  assert.match(imagePipelineSource, /rendered\?\.release\(\)[\s\S]*context\.release\(\)/);
  assert.match(captureSource, /useCameraPermissions\(\)[\s\S]*AppState\.addEventListener/);
  assert.match(captureSource, /deleteTransientCapturedSource\(photo\.uri\)/);
});

test('camera and gallery open the crop workspace directly with one final confirmation', () => {
  assert.match(captureSource, /navigation\.navigate\('Review', \{ mode: activeMode, image \}\)/);
  assert.match(homeSource, /navigation\.navigate\('Review', \{ mode, image \}\)/);
  assert.match(reviewSource, /<ImageCropEditor/);
  assert.match(reviewSource, /onApply=\{continueToAnalysis\}/);
  assert.doesNotMatch(reviewSource, /cropOpen|setCropOpen|Verifică fotografia/);
  assert.doesNotMatch(cropSource, /<Modal|PASUL 1\/1|Folosește fotografia/);
  assert.match(cropSource, /return \{ x: 0, y: 0, width: imageRect\.width, height: imageRect\.height \}/);
  assert.match(cropSource, /isFullImageCrop\(selectedCrop, imageRect\)/);
  const applyAction = cropSource.match(/const applyCrop = async \(\) => \{([\s\S]*?)\n  \};/)?.[1] ?? '';
  assert.doesNotMatch(applyAction, /setWorkingImage/);
  assert.match(applyAction, /preparedSubmission\.current = \{ key: submissionKey, image: edited \}/);
});

test('crop gestures stay on the native UI thread with 8 sibling handles, 4 scrims, and Android 1-finger pan safety', () => {
  assert.match(appSource, /<GestureHandlerRootView style=\{styles\.gestureRoot\}>/);
  assert.match(cropSource, /Gesture\.Simultaneous\(move, pinch\)/);
  assert.match(cropSource, /const createHandle = \(kind: GestureKind\) => Gesture\.Pan\(\)/);
  assert.match(cropSource, /top: createHandle\('top'\)[\s\S]*bottom: createHandle\('bottom'\)[\s\S]*left: createHandle\('left'\)[\s\S]*right: createHandle\('right'\)/);
  assert.match(cropSource, /topScrimStyle[\s\S]*bottomScrimStyle[\s\S]*leftScrimStyle[\s\S]*rightScrimStyle/);
  assert.match(cropSource, /topEdgeStyle[\s\S]*bottomEdgeStyle[\s\S]*leftEdgeStyle[\s\S]*rightEdgeStyle/);
  assert.match(cropSource, /topLeftStyle[\s\S]*topRightStyle[\s\S]*bottomLeftStyle[\s\S]*bottomRightStyle/);
  assert.match(cropSource, /const pinch = Gesture\.Pinch\(\)[\s\S]*\.onStart\(\(\) => \{\s*pinchActive\.set\(1\)/);
  assert.match(cropSource, /scheduleOnRN\(commitCrop/);
  assert.match(cropSource, /cropX\.set\(/);
  assert.match(cropSource, /cropX\.get\(\)/);
  assert.doesNotMatch(cropSource, /PanResponder|setNativeProps/);
});

test('heavy photo routes settle transitions cleanly without freezing camera or scanner', () => {
  assert.match(appSource, /createStackNavigator<RootStackParamList>\(\)/);
  assert.match(appSource, /detachInactiveScreens=\{false\}/);
  assert.match(appSource, /detachPreviousScreen: false/);
  assert.match(appSource, /profuHorizontalInterpolator/);
  assert.match(appSource, /profuVerticalInterpolator/);
  assert.match(appSource, /PROFU_SPRING_OPEN/);
  assert.match(appSource, /PROFU_SPRING_CLOSE/);
  assert.match(appSource, /name="Capture"[^>]*options=\{captureScreenOptions\}/);
  assert.match(appSource, /name="Review"[^>]*options=\{reviewScreenOptions\}/);
  assert.match(appSource, /name="Lesson"[^>]*options=\{replacePushOptions\}/);
  assert.match(appSource, /animationTypeForReplace: 'push'/);
  assert.doesNotMatch(cropSource, /accessibilityViewIsModal style=\{\[styles\.screen, \{\s*opacity:/);
  assert.match(cropSource, /<View accessibilityViewIsModal style=\{styles\.screen\}>/);
  assert.doesNotMatch(homeSource, /exitCurtain|portalBlade|portalSeam/);
  assert.doesNotMatch(captureSource, /capturePortal|capturePortalCore/);
  assert.doesNotMatch(reviewSource, /transitionCover|scanWipe|scanEdge/);
  assert.doesNotMatch(processingSource, /entryScan|resultSheet/);
  assert.doesNotMatch(homeSource, /leaveHome|secondaryExit|modeExit|heroExit/);
  assert.match(captureSource, /onCameraReady=\{revealCamera\}/);
  assert.match(captureSource, /addListener\('transitionEnd'[\s\S]*setTransitionSettled\(true\)/);
  assert.match(captureSource, /permission\?\.granted && \(isFocused \|\| cameraTeardownHeld\) && transitionSettled/);
  assert.match(captureSource, /cosinePingPongRange\(-scanTravel, scanTravel\)/);
  assert.match(captureSource, /enableTorch=\{torch\}/);
  assert.match(captureSource, /zoom=\{zoomValue\}/);
  assert.doesNotMatch(captureSource, /exitCameraToCrop|Pregătesc fotografia|Deschid camera/);
  assert.doesNotMatch(cropSource, /withDelay|Deschid fotografia|busyStatus/);
  assert.match(processingSource, /const markReady = \(\) => \{[\s\S]*setSceneReady\(true\)/);
  assert.match(processingSource, /addListener\('transitionEnd'[\s\S]*markReady\(\)/);
  assert.doesNotMatch(processingSource, /headerEntrance\.setValue\(0\)|stageEntrance\.setValue\(0\)|copyEntrance\.setValue\(0\)|jobsEntrance\.setValue\(0\)/);
  assert.doesNotMatch(reviewSource, /remainingTransitionTime/);
});

test('the completed analysis preloads its math document before the native lesson transition', () => {
  const preloadIndex = processingSource.indexOf("navigation.preload('Lesson', lessonParams)");
  const readinessIndex = processingSource.indexOf('lessonPresentation = waitForLessonPresentation(lessonId)');
  const awaitIndex = processingSource.indexOf('await lessonPresentation');
  const replaceIndex = processingSource.indexOf("navigation.replace('Lesson', lessonParams)");
  assert.ok(preloadIndex >= 0);
  assert.ok(readinessIndex > preloadIndex);
  assert.ok(awaitIndex > readinessIndex);
  assert.ok(replaceIndex > awaitIndex);
  assert.match(lessonSource, /onReady=\{\(\) => markLessonPresentationReady\(route\.params\.lessonId\)\}/);
  assert.match(lessonPresentationSource, /timeoutMs = 1_800/);
  assert.doesNotMatch(processingSource, /void refreshCommercialAccess\(\)/);
  assert.match(lessonSource, /addListener\('transitionEnd'[\s\S]*void refreshCommercialAccess\(\)/);
});

test('the processing scan follows the real photo bounds without a native shadow', () => {
  assert.match(processingSource, /containedImageRect\(analysisFrameWidth, analysisFrameHeight, route\.params\.image\)/);
  assert.match(processingSource, /left: analysisImageRect\.x,[\s\S]*top: analysisImageRect\.y,[\s\S]*width: analysisImageRect\.width,[\s\S]*height: analysisImageRect\.height/);
  assert.match(processingSource, /inputRange: \[0, 0\.06, 0\.9, 1\], outputRange: \[0, 0\.92, 0\.92, 0\]/);
  const scanCoreStyle = processingSource.match(/analysisScanCore: \{([^}]*)\}/)?.[1] ?? '';
  assert.doesNotMatch(scanCoreStyle, /shadow|elevation/);
});

test('processing shows unknown progress until a real result arrives', () => {
  assert.doesNotMatch(processingSource, /moveProgressToStep|setActive|secondStage|thirdStage|timelineNodeDone/);
  assert.match(processingSource, /<AnalysisActivity preparing=\{preparingLesson\} check=\{isCheck\}/);
  assert.match(processingSource, /if \(result\.status === 'ready' && lessonId\) \{\s*setPreparingLesson\(true\)/);
  assert.match(processingSource, /setPreparingLesson\(false\)/);
  assert.doesNotMatch(processingSource, /accessibilityValue|Pasul \$\{/);
});

test('camera navigation stays native and readiness-gated without a custom transition layer', () => {
  assert.match(homeSource, /navigation\.navigate\('Capture', \{ mode \}\)/);
  assert.match(captureSource, /opacity: cameraPreviewEntrance/);
  assert.doesNotMatch(homeSource, /cameraLaunch|crtGlow|crtCore/);
  assert.doesNotMatch(captureSource, /cameraReveal|crtIgnition|cameraHandoff|handoffFocus|cameraStarting/);
});

test('the in-camera gallery picker locks before opening and always unlocks', () => {
  const picker = captureSource.match(/const pickFromGallery = useCallback\(async \(\) => \{([\s\S]*?)\n  \}, \[acceptImage, working\]\);/)?.[1] ?? '';
  assert.match(picker, /galleryPickerLocked\.current = true;[\s\S]*launchImageLibraryAsync/);
  assert.match(picker, /finally\s*{[\s\S]*galleryPickerLocked\.current = false/);
  assert.match(picker, /setWorking\(true\)/);
});

test('camera mount failures have a safe retry and crop waits for the image', () => {
  assert.match(captureSource, /onMountError=\{\(event\) => \{[\s\S]*setCameraFailed\(true\)/);
  assert.doesNotMatch(captureSource, /setCaptureError\(event\.message/);
  assert.match(captureSource, /cameraFailed \? 'Repornește camera' : 'Fă fotografia'/);
  assert.match(captureSource, /setCameraSessionKey\(\(value\) => value \+ 1\)/);
  assert.match(cropSource, /disabled=\{busy \|\| !imageReady\}/);
  assert.match(cropSource, /operationLocked\.current \|\| !imageReady \|\| !imageRect\.width/);
});

test('Home segmented tabs stay immune to Fabric worklet freezes and stale pending locks', () => {
  assert.doesNotMatch(segmentedToggleSource, /react-native-reanimated|AnimatedText/);
  assert.match(segmentedToggleSource, /pointerEvents="none" style=\{styles\.tabContent\}/);
  assert.match(segmentedToggleSource, /pressRetentionOffset=\{PRESS_RETENTION\}/);
  assert.match(segmentedToggleSource, /dimWhenDisabled\?: boolean/);
  assert.match(processingSource, /BackHandler\.addEventListener\('hardwareBackPress'/);
  assert.match(mathProcessingSource, /BackHandler\.addEventListener\('hardwareBackPress'/);
  assert.match(reviewSource, /clearPendingAnalysis\(pending\.requestId\)/);
});

test('preparingLesson keeps locked heights across Processing, MathProcessing, and AnalysisActivity', () => {
  assert.match(analysisActivitySource, /note:\s*\{[^}]*height:\s*34/);
  assert.match(analysisActivitySource, /labelRow:\s*\{[^}]*height:\s*22/);
  assert.match(processingSource, /tutorBanner:\s*\{[^}]*height:\s*108/);
  assert.match(processingSource, /title:\s*\{[^}]*height:\s*28/);
  assert.match(processingSource, /subtitle:\s*\{[^}]*height:\s*36/);
  assert.match(mathProcessingSource, /workingTitle:\s*\{\s*height:\s*35\s*\}/);
  assert.match(mathProcessingSource, /workingSubtitle:\s*\{\s*height:\s*42\s*\}/);
});

test('removing a saved problem asks confirmation via RemoveFromNotebookModal across Lesson, Summary, and Notebook', () => {
  assert.match(lessonSource, /if \(saved\) \{\s*Haptics\.selection\(\);\s*setRemoveError\(false\);\s*setRemoveConfirmOpen\(true\);\s*return;\s*\}/);
  assert.match(lessonSource, /<RemoveFromNotebookModal/);
  assert.match(summarySource, /if \(saved\) \{\s*Haptics\.selection\(\);\s*setRemoveError\(false\);\s*setRemoveConfirmOpen\(true\);\s*return;\s*\}/);
  assert.match(summarySource, /<RemoveFromNotebookModal/);
  assert.match(notebookSource, /<RemoveFromNotebookModal/);
});
