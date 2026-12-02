import * as Haptics from '../../../shared/services/haptics';
import { File } from 'expo-file-system';
import { LinearGradient } from 'expo-linear-gradient';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaFrame, useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';
import { useReducedMotion } from '../../../shared/hooks/useReducedMotion';
import { useResponsiveLayout } from '../../../shared/hooks/useResponsiveLayout';
import { cropCapturedImage, rotateCapturedImage } from '../services/imagePipeline';
import { deleteCapturedImageFiles, isManagedTemporaryImage } from '../services/temporaryImages';
import { getPreparedPendingAnalysis } from '../../analysis/services/pendingAnalysis';
import { colors, fonts, radii } from '../../../shared/theme';
import type { CapturedImage, CaptureSource, FlowMode } from '../../../shared/types';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { CachedInsetRelief, CachedOutsetShadow, LIQUID_SHADOWS } from '../../../shared/ui/CachedRelief';
import { IconButton } from '../../../shared/ui/IconButton';
import { MiniGlyph } from '../../../shared/ui/MiniGlyph';
import { PlayfulLoader } from '../../../shared/ui/PlayfulLoader';
import { PressableScale } from '../../../shared/ui/PressableScale';
import { Text } from '../../../shared/ui/Typography';

type Props = {
  image: CapturedImage;
  mode: FlowMode;
  onModeChange?: (mode: FlowMode) => void;
  actionError?: string | null;
  onCancel: () => void;
  onRetake?: () => void;
  onApply: (image: CapturedImage) => Promise<boolean | void> | boolean | void;
};

type Size = { width: number; height: number };
type Rect = { x: number; y: number; width: number; height: number };
type GestureKind =
  | 'topLeft'
  | 'topRight'
  | 'bottomLeft'
  | 'bottomRight'
  | 'top'
  | 'bottom'
  | 'left'
  | 'right';

const MIN_CROP_SIZE = 72;
const CROP_A11Y_STEP = 14;
const CANVAS_INSET = 22;
const CORNER_TOUCH = 54;
const CORNER_HALF = CORNER_TOUCH / 2;
const EDGE_TOUCH = 44;
const EDGE_HALF = EDGE_TOUCH / 2;

const cropAccessibilityActions = [
  { name: 'moveUp', label: 'Mută în sus' },
  { name: 'moveDown', label: 'Mută în jos' },
  { name: 'moveLeft', label: 'Mută la stânga' },
  { name: 'moveRight', label: 'Mută la dreapta' },
];

function clamp(value: number, minimum: number, maximum: number) {
  return Math.min(Math.max(value, minimum), maximum);
}

function clampOnUI(value: number, minimum: number, maximum: number) {
  'worklet';
  return Math.min(Math.max(value, minimum), maximum);
}

function getImageRect(workspace: Size, image: CapturedImage): Rect {
  if (!workspace.width || !workspace.height || !image.width || !image.height) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }

  const availableWidth = Math.max(1, workspace.width - CANVAS_INSET * 2);
  const availableHeight = Math.max(1, workspace.height - CANVAS_INSET * 2);
  const scale = Math.min(availableWidth / image.width, availableHeight / image.height);
  const width = image.width * scale;
  const height = image.height * scale;
  return {
    x: CANVAS_INSET + (availableWidth - width) / 2,
    y: CANVAS_INSET + (availableHeight - height) / 2,
    width,
    height,
  };
}

function getFullImageCrop(imageRect: Rect): Rect {
  return { x: 0, y: 0, width: imageRect.width, height: imageRect.height };
}

function getSmartInitialCrop(imageRect: Rect, mode: FlowMode, source?: CaptureSource): Rect {
  if (!imageRect.width || !imageRect.height) return getFullImageCrop(imageRect);
  const minW = Math.min(MIN_CROP_SIZE, imageRect.width);
  const minH = Math.min(MIN_CROP_SIZE, imageRect.height);

  if (source === 'gallery') {
    const width = clamp(imageRect.width * 0.92, minW, imageRect.width);
    const height = clamp(imageRect.height * 0.84, minH, imageRect.height);
    return {
      x: (imageRect.width - width) / 2,
      y: (imageRect.height - height) / 2,
      width,
      height,
    };
  }

  const widthFactor = mode === 'check' ? 0.88 : 0.86;
  const heightFactor = mode === 'check' ? 0.72 : 0.52;
  const width = clamp(imageRect.width * widthFactor, minW, imageRect.width);
  const height = clamp(imageRect.height * heightFactor, minH, imageRect.height);
  return {
    x: (imageRect.width - width) / 2,
    y: (imageRect.height - height) / 2,
    width,
    height,
  };
}

function isFullImageCrop(crop: Rect, imageRect: Rect) {
  const tolerance = 3;
  return Math.abs(crop.x) <= tolerance
    && Math.abs(crop.y) <= tolerance
    && Math.abs(crop.width - imageRect.width) <= tolerance
    && Math.abs(crop.height - imageRect.height) <= tolerance;
}

function BackGlyph() {
  return (
    <Svg accessible={false} width={20} height={20} viewBox="0 0 24 24">
      <Path
        d="M15 5.5L8.5 12L15 18.5"
        fill="none"
        stroke={colors.paper}
        strokeWidth={2.7}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function ImageCropEditor({
  image,
  mode,
  onModeChange,
  actionError,
  onCancel,
  onRetake,
  onApply,
}: Props) {
  const frame = useSafeAreaFrame();
  const responsiveLayout = useResponsiveLayout(frame);
  const liveInsets = useSafeAreaInsets();
  const { gutter, isVeryShort, isLargeText } = responsiveLayout;
  const topSpace = Math.max(liveInsets.top, 0);
  const bottomSpace = Math.max(liveInsets.bottom, 12);
  const reducedMotion = useReducedMotion();
  const mountedRef = useRef(true);
  const cropRef = useRef<Rect>({ x: 0, y: 0, width: 0, height: 0 });
  const initializedCropFor = useRef<string | null>(null);
  const previousImageRectRef = useRef<Rect>({ x: 0, y: 0, width: 0, height: 0 });
  const operationLocked = useRef(false);
  const originalImage = useRef(image);
  const workingImageRef = useRef(image);
  const preparedSubmission = useRef<{ key: string; image: CapturedImage } | null>(null);
  const [workspace, setWorkspace] = useState<Size>({ width: 0, height: 0 });
  const [workingImage, setWorkingImage] = useState(image);
  const [busy, setBusy] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [imageReady, setImageReady] = useState(false);
  const [isFullFrame, setIsFullFrame] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const imageRect = useMemo(() => getImageRect(workspace, workingImage), [workspace, workingImage]);
  const isCheck = mode === 'check';
  const visibleError = error ?? actionError;

  const cropX = useSharedValue(0);
  const cropY = useSharedValue(0);
  const cropWidth = useSharedValue(0);
  const cropHeight = useSharedValue(0);
  const startX = useSharedValue(0);
  const startY = useSharedValue(0);
  const startWidth = useSharedValue(0);
  const startHeight = useSharedValue(0);
  const panStartX = useSharedValue(0);
  const panStartY = useSharedValue(0);
  const moveActive = useSharedValue(0);
  const pinchStartX = useSharedValue(0);
  const pinchStartY = useSharedValue(0);
  const pinchStartWidth = useSharedValue(0);
  const pinchStartHeight = useSharedValue(0);
  const pinchActive = useSharedValue(0);
  const handleActive = useSharedValue(0);
  const activeGestures = useSharedValue(0);

  const commitCrop = useCallback((x: number, y: number, width: number, cropHeightValue: number) => {
    const next = { x, y, width, height: cropHeightValue };
    cropRef.current = next;
    setIsFullFrame(isFullImageCrop(next, previousImageRectRef.current));
  }, []);

  const hapticTick = useCallback(() => {
    Haptics.selection();
  }, []);

  useEffect(() => {
    mountedRef.current = true;
  }, []);

  useEffect(() => {
    workingImageRef.current = workingImage;
  }, [workingImage]);

  useEffect(() => () => {
    mountedRef.current = false;
    const activePending = getPreparedPendingAnalysis();
    const keepUris = activePending?.schemaVersion === 2 ? [activePending.image.uri] : [];
    deleteCapturedImageFiles([
      originalImage.current.uri,
      workingImageRef.current.uri,
      preparedSubmission.current?.image.uri,
    ], keepUris);
    preparedSubmission.current = null;
  }, []);

  useEffect(() => {
    if (imageRect.width <= 0 || imageRect.height <= 0) return;
    const imageKey = `${workingImage.uri}:${workingImage.width}x${workingImage.height}`;
    if (initializedCropFor.current === imageKey) {
      const prevRect = previousImageRectRef.current;
      if (
        prevRect.width > 0
        && prevRect.height > 0
        && (Math.abs(prevRect.width - imageRect.width) > 0.5 || Math.abs(prevRect.height - imageRect.height) > 0.5)
      ) {
        const scaleX = imageRect.width / prevRect.width;
        const scaleY = imageRect.height / prevRect.height;
        const minW = Math.min(MIN_CROP_SIZE, imageRect.width);
        const minH = Math.min(MIN_CROP_SIZE, imageRect.height);
        const current = cropRef.current;
        const nextWidth = clamp(current.width * scaleX, minW, imageRect.width);
        const nextHeight = clamp(current.height * scaleY, minH, imageRect.height);
        const nextX = clamp(current.x * scaleX, 0, Math.max(0, imageRect.width - nextWidth));
        const nextY = clamp(current.y * scaleY, 0, Math.max(0, imageRect.height - nextHeight));
        const rescaled = { x: nextX, y: nextY, width: nextWidth, height: nextHeight };
        cropRef.current = rescaled;
        previousImageRectRef.current = imageRect;
        cropX.set(rescaled.x);
        cropY.set(rescaled.y);
        cropWidth.set(rescaled.width);
        cropHeight.set(rescaled.height);
        setIsFullFrame(isFullImageCrop(rescaled, imageRect));
      }
      return;
    }
    const initial = getSmartInitialCrop(imageRect, mode, workingImage.source);
    initializedCropFor.current = imageKey;
    previousImageRectRef.current = imageRect;
    cropRef.current = initial;
    cropX.set(initial.x);
    cropY.set(initial.y);
    cropWidth.set(initial.width);
    cropHeight.set(initial.height);
    setIsFullFrame(isFullImageCrop(initial, imageRect));
  }, [cropHeight, cropWidth, cropX, cropY, imageRect, mode, workingImage]);

  // 4 UI-thread scrim masks around the SINGLE unshifted photo (zero double image, zero corner notches)
  const topScrimStyle = useAnimatedStyle(() => ({
    height: Math.max(0, cropY.get()),
  }));

  const bottomScrimStyle = useAnimatedStyle(() => {
    const top = cropY.get() + cropHeight.get();
    return {
      top,
      height: Math.max(0, imageRect.height - top),
    };
  });

  const leftScrimStyle = useAnimatedStyle(() => ({
    top: cropY.get(),
    width: Math.max(0, cropX.get()),
    height: Math.max(0, cropHeight.get()),
  }));

  const rightScrimStyle = useAnimatedStyle(() => {
    const left = cropX.get() + cropWidth.get();
    return {
      top: cropY.get(),
      left,
      width: Math.max(0, imageRect.width - left),
      height: Math.max(0, cropHeight.get()),
    };
  });

  // Visual frame + interior drag surface
  const cropFrameStyle = useAnimatedStyle(() => ({
    left: imageRect.x + cropX.get(),
    top: imageRect.y + cropY.get(),
    width: cropWidth.get(),
    height: cropHeight.get(),
  }));

  const gridStyle = useAnimatedStyle(() => ({
    opacity: withTiming(activeGestures.get() > 0 ? 0.72 : 0.14, { duration: 120 }),
  }));

  // Direct-sibling handle styles in `workspace` so 100% of every touch box is inside its Android parent!
  const topEdgeStyle = useAnimatedStyle(() => ({
    left: imageRect.x + cropX.get() + CORNER_HALF,
    top: imageRect.y + cropY.get() - EDGE_HALF,
    width: Math.max(18, cropWidth.get() - CORNER_TOUCH),
  }));

  const bottomEdgeStyle = useAnimatedStyle(() => ({
    left: imageRect.x + cropX.get() + CORNER_HALF,
    top: imageRect.y + cropY.get() + cropHeight.get() - EDGE_HALF,
    width: Math.max(18, cropWidth.get() - CORNER_TOUCH),
  }));

  const leftEdgeStyle = useAnimatedStyle(() => ({
    left: imageRect.x + cropX.get() - EDGE_HALF,
    top: imageRect.y + cropY.get() + CORNER_HALF,
    height: Math.max(18, cropHeight.get() - CORNER_TOUCH),
  }));

  const rightEdgeStyle = useAnimatedStyle(() => ({
    left: imageRect.x + cropX.get() + cropWidth.get() - EDGE_HALF,
    top: imageRect.y + cropY.get() + CORNER_HALF,
    height: Math.max(18, cropHeight.get() - CORNER_TOUCH),
  }));

  const topLeftStyle = useAnimatedStyle(() => ({
    left: imageRect.x + cropX.get() - CORNER_HALF,
    top: imageRect.y + cropY.get() - CORNER_HALF,
  }));

  const topRightStyle = useAnimatedStyle(() => ({
    left: imageRect.x + cropX.get() + cropWidth.get() - CORNER_HALF,
    top: imageRect.y + cropY.get() - CORNER_HALF,
  }));

  const bottomLeftStyle = useAnimatedStyle(() => ({
    left: imageRect.x + cropX.get() - CORNER_HALF,
    top: imageRect.y + cropY.get() + cropHeight.get() - CORNER_HALF,
  }));

  const bottomRightStyle = useAnimatedStyle(() => ({
    left: imageRect.x + cropX.get() + cropWidth.get() - CORNER_HALF,
    top: imageRect.y + cropY.get() + cropHeight.get() - CORNER_HALF,
  }));

  const gestures = useMemo(() => {
    const beginHandleGesture = () => {
      'worklet';
      startX.set(cropX.get());
      startY.set(cropY.get());
      startWidth.set(cropWidth.get());
      startHeight.set(cropHeight.get());
      activeGestures.set(activeGestures.get() + 1);
      scheduleOnRN(hapticTick);
    };

    const finishGesture = () => {
      'worklet';
      activeGestures.set(Math.max(0, activeGestures.get() - 1));
      scheduleOnRN(commitCrop, cropX.get(), cropY.get(), cropWidth.get(), cropHeight.get());
    };

    const move = Gesture.Pan()
      .enabled(!busy)
      .maxPointers(1)
      .minDistance(2)
      .onStart(() => {
        moveActive.set(1);
        panStartX.set(cropX.get());
        panStartY.set(cropY.get());
        activeGestures.set(activeGestures.get() + 1);
        scheduleOnRN(hapticTick);
      })
      .onUpdate((event) => {
        if (pinchActive.get() > 0) return;
        cropX.set(clampOnUI(panStartX.get() + event.translationX, 0, Math.max(0, imageRect.width - cropWidth.get())));
        cropY.set(clampOnUI(panStartY.get() + event.translationY, 0, Math.max(0, imageRect.height - cropHeight.get())));
      })
      .onFinalize(() => {
        if (moveActive.get() > 0) {
          moveActive.set(0);
          finishGesture();
        }
      });

    const pinch = Gesture.Pinch()
      .enabled(!busy)
      .onStart(() => {
        pinchActive.set(1);
        pinchStartX.set(cropX.get());
        pinchStartY.set(cropY.get());
        pinchStartWidth.set(cropWidth.get());
        pinchStartHeight.set(cropHeight.get());
        activeGestures.set(activeGestures.get() + 1);
        scheduleOnRN(hapticTick);
      })
      .onUpdate((event) => {
        const baseW = pinchStartWidth.get();
        const baseH = pinchStartHeight.get();
        if (baseW <= 0 || baseH <= 0) return;
        const minimumScale = Math.max(
          Math.min(MIN_CROP_SIZE, imageRect.width) / baseW,
          Math.min(MIN_CROP_SIZE, imageRect.height) / baseH,
        );
        const maximumScale = Math.min(
          imageRect.width / baseW,
          imageRect.height / baseH,
        );
        const nextScale = clampOnUI(event.scale, minimumScale, Math.max(minimumScale, maximumScale));
        const nextWidth = baseW * nextScale;
        const nextHeight = baseH * nextScale;
        const centerX = pinchStartX.get() + baseW / 2;
        const centerY = pinchStartY.get() + baseH / 2;
        cropWidth.set(nextWidth);
        cropHeight.set(nextHeight);
        cropX.set(clampOnUI(centerX - nextWidth / 2, 0, Math.max(0, imageRect.width - nextWidth)));
        cropY.set(clampOnUI(centerY - nextHeight / 2, 0, Math.max(0, imageRect.height - nextHeight)));
      })
      .onFinalize(() => {
        if (pinchActive.get() > 0) {
          pinchActive.set(0);
          finishGesture();
        }
      });

    const handleIdFor = (kind: GestureKind): number => {
      'worklet';
      if (kind === 'topLeft') return 1;
      if (kind === 'topRight') return 2;
      if (kind === 'bottomLeft') return 3;
      if (kind === 'bottomRight') return 4;
      if (kind === 'top') return 5;
      if (kind === 'bottom') return 6;
      if (kind === 'left') return 7;
      return 8;
    };

    const createHandle = (kind: GestureKind) => Gesture.Pan()
      .enabled(!busy)
      .maxPointers(1)
      .minDistance(0)
      .onBegin(() => {
        const handleId = handleIdFor(kind);
        if (handleActive.get() > 0) return;
        handleActive.set(handleId);
        beginHandleGesture();
      })
      .onUpdate((event) => {
        if (handleActive.get() !== handleIdFor(kind)) return;
        let left = startX.get();
        let top = startY.get();
        let right = startX.get() + startWidth.get();
        let bottom = startY.get() + startHeight.get();
        const minimumWidth = Math.min(MIN_CROP_SIZE, imageRect.width);
        const minimumHeight = Math.min(MIN_CROP_SIZE, imageRect.height);

        if (kind === 'topLeft' || kind === 'bottomLeft' || kind === 'left') {
          left = clampOnUI(startX.get() + event.translationX, 0, right - minimumWidth);
        }
        if (kind === 'topRight' || kind === 'bottomRight' || kind === 'right') {
          right = clampOnUI(startX.get() + startWidth.get() + event.translationX, left + minimumWidth, imageRect.width);
        }
        if (kind === 'topLeft' || kind === 'topRight' || kind === 'top') {
          top = clampOnUI(startY.get() + event.translationY, 0, bottom - minimumHeight);
        }
        if (kind === 'bottomLeft' || kind === 'bottomRight' || kind === 'bottom') {
          bottom = clampOnUI(startY.get() + startHeight.get() + event.translationY, top + minimumHeight, imageRect.height);
        }

        cropX.set(left);
        cropY.set(top);
        cropWidth.set(right - left);
        cropHeight.set(bottom - top);
      })
      .onFinalize(() => {
        if (handleActive.get() === handleIdFor(kind)) {
          handleActive.set(0);
          finishGesture();
        }
      });

    return {
      content: Gesture.Simultaneous(move, pinch),
      topLeft: createHandle('topLeft'),
      topRight: createHandle('topRight'),
      bottomLeft: createHandle('bottomLeft'),
      bottomRight: createHandle('bottomRight'),
      top: createHandle('top'),
      bottom: createHandle('bottom'),
      left: createHandle('left'),
      right: createHandle('right'),
    };
  }, [activeGestures, busy, commitCrop, cropHeight, cropWidth, cropX, cropY, handleActive, hapticTick, imageRect.height, imageRect.width, moveActive, panStartX, panStartY, pinchActive, pinchStartHeight, pinchStartWidth, pinchStartX, pinchStartY, startHeight, startWidth, startX, startY]);

  const setCropFromJS = useCallback((next: Rect, animated = false) => {
    cropRef.current = next;
    setIsFullFrame(isFullImageCrop(next, imageRect));
    const animation = (value: number) => animated && !reducedMotion
      ? withTiming(value, { duration: 190, easing: Easing.out(Easing.cubic) })
      : value;
    cropX.set(animation(next.x));
    cropY.set(animation(next.y));
    cropWidth.set(animation(next.width));
    cropHeight.set(animation(next.height));
  }, [cropHeight, cropWidth, cropX, cropY, imageRect, reducedMotion]);

  const adjustCropForAccessibility = (kind: GestureKind | 'move', actionName: string) => {
    const start = {
      x: cropX.get(),
      y: cropY.get(),
      width: cropWidth.get(),
      height: cropHeight.get(),
    };
    const dx = actionName === 'moveLeft' ? -CROP_A11Y_STEP : actionName === 'moveRight' ? CROP_A11Y_STEP : 0;
    const dy = actionName === 'moveUp' ? -CROP_A11Y_STEP : actionName === 'moveDown' ? CROP_A11Y_STEP : 0;
    let left = start.x;
    let top = start.y;
    let right = start.x + start.width;
    let bottom = start.y + start.height;

    if (kind === 'move') {
      setCropFromJS({
        ...start,
        x: clamp(start.x + dx, 0, imageRect.width - start.width),
        y: clamp(start.y + dy, 0, imageRect.height - start.height),
      }, true);
      Haptics.selection();
      return;
    }

    const minimumWidth = Math.min(MIN_CROP_SIZE, imageRect.width);
    const minimumHeight = Math.min(MIN_CROP_SIZE, imageRect.height);
    if (kind === 'topLeft' || kind === 'bottomLeft' || kind === 'left') left = clamp(start.x + dx, 0, right - minimumWidth);
    if (kind === 'topRight' || kind === 'bottomRight' || kind === 'right') right = clamp(start.x + start.width + dx, left + minimumWidth, imageRect.width);
    if (kind === 'topLeft' || kind === 'topRight' || kind === 'top') top = clamp(start.y + dy, 0, bottom - minimumHeight);
    if (kind === 'bottomLeft' || kind === 'bottomRight' || kind === 'bottom') bottom = clamp(start.y + start.height + dy, top + minimumHeight, imageRect.height);
    setCropFromJS({ x: left, y: top, width: right - left, height: bottom - top }, true);
    Haptics.selection();
  };

  const toggleFullOrCenteredCrop = () => {
    if (!imageRect.width || !imageRect.height) return;
    const next = isFullFrame
      ? getSmartInitialCrop(imageRect, mode, 'camera')
      : getFullImageCrop(imageRect);
    setCropFromJS(next, true);
    setError(null);
    Haptics.selection();
  };

  const handleModeSwitch = (nextMode: FlowMode) => {
    if (!onModeChange || nextMode === mode || busy) return;
    Haptics.selection();
    onModeChange(nextMode);
  };

  const cancelEditing = () => {
    if (operationLocked.current || busy) return;
    const activePending = getPreparedPendingAnalysis();
    const keepUris = activePending?.schemaVersion === 2 ? [activePending.image.uri] : [];
    deleteCapturedImageFiles([originalImage.current.uri, workingImage.uri, preparedSubmission.current?.image.uri], keepUris);
    preparedSubmission.current = null;
    onCancel();
  };

  const retakePhoto = () => {
    if (operationLocked.current || busy) return;
    const activePending = getPreparedPendingAnalysis();
    const keepUris = activePending?.schemaVersion === 2 ? [activePending.image.uri] : [];
    deleteCapturedImageFiles([originalImage.current.uri, workingImage.uri, preparedSubmission.current?.image.uri], keepUris);
    preparedSubmission.current = null;
    if (onRetake) onRetake();
    else onCancel();
  };

  const rotate = async () => {
    if (operationLocked.current || busy) return;
    operationLocked.current = true;
    setBusy(true);
    setRotating(true);
    setError(null);
    try {
      const previousUri = workingImage.uri;
      deleteCapturedImageFiles([preparedSubmission.current?.image.uri], [image.uri, previousUri]);
      preparedSubmission.current = null;
      const rotated = await rotateCapturedImage(workingImage);
      if (!mountedRef.current) {
        deleteCapturedImageFiles([rotated.uri]);
        return;
      }
      initializedCropFor.current = null;
      setWorkingImage(rotated);
      deleteCapturedImageFiles([previousUri], [image.uri, rotated.uri]);
      Haptics.impact(Haptics.ImpactFeedbackStyle.Light);
    } catch {
      if (mountedRef.current) setError('Nu am putut roti fotografia. Încearcă din nou.');
    } finally {
      operationLocked.current = false;
      if (mountedRef.current) {
        setBusy(false);
        setRotating(false);
      }
    }
  };

  const applyCrop = async () => {
    if (operationLocked.current || !imageReady || !imageRect.width) return;
    const selectedCrop = {
      x: cropX.get(),
      y: cropY.get(),
      width: cropWidth.get(),
      height: cropHeight.get(),
    };
    if (!selectedCrop.width || !selectedCrop.height) return;
    operationLocked.current = true;
    setBusy(true);
    setError(null);

    try {
      const scaleX = workingImage.width / imageRect.width;
      const scaleY = workingImage.height / imageRect.height;
      const crop = {
        originX: selectedCrop.x * scaleX,
        originY: selectedCrop.y * scaleY,
        width: selectedCrop.width * scaleX,
        height: selectedCrop.height * scaleY,
      };
      const submissionKey = [
        workingImage.uri,
        Math.round(crop.originX),
        Math.round(crop.originY),
        Math.round(crop.width),
        Math.round(crop.height),
      ].join(':');
      let edited = preparedSubmission.current?.key === submissionKey
        && new File(preparedSubmission.current.image.uri).exists
        ? preparedSubmission.current.image
        : workingImage;

      if (edited === workingImage && (!isFullImageCrop(selectedCrop, imageRect) || !isManagedTemporaryImage(workingImage.uri))) {
        edited = await cropCapturedImage(workingImage, crop);
        if (!mountedRef.current) {
          deleteCapturedImageFiles([edited.uri]);
          return;
        }
      }

      if (preparedSubmission.current?.image.uri !== edited.uri) {
        deleteCapturedImageFiles([preparedSubmission.current?.image.uri], [image.uri, workingImage.uri, edited.uri]);
      }
      preparedSubmission.current = { key: submissionKey, image: edited };

      const accepted = await onApply(edited);
      if (!mountedRef.current || accepted === false) return;
      Haptics.notification(Haptics.NotificationFeedbackType.Success);
    } catch {
      if (mountedRef.current) setError('Nu am putut pregăti fotografia. Imaginea originală este în siguranță.');
    } finally {
      operationLocked.current = false;
      if (mountedRef.current) setBusy(false);
    }
  };

  return (
    <View style={[styles.safe, isCheck && styles.safeCheck]}>
      <LinearGradient
        pointerEvents="none"
        colors={isCheck ? ['#2A0920', '#180614', '#23081C'] : ['#1E0B4E', '#11062C', '#190942']}
        start={{ x: 0.15, y: 0 }}
        end={{ x: 0.85, y: 1 }}
        style={StyleSheet.absoluteFill}
      />

      <View accessibilityViewIsModal style={styles.screen}>
        {/* Sleek Floating Studio Top Bar */}
        <View style={[styles.topBar, { paddingTop: topSpace + 6, paddingHorizontal: gutter }]}>
          <IconButton
            label="Înapoi"
            disabled={busy}
            dimWhenDisabled={false}
            onPress={cancelEditing}
            dark
            size={42}
            backdrop={
              <CachedOutsetShadow
                borderRadius={21}
                shadow={LIQUID_SHADOWS.canopyGlassOutset}
                padTop={4}
                padX={6}
                padBottom={10}
              />
            }
          >
            <BackGlyph />
          </IconButton>

          {onModeChange ? (
            <View style={styles.modeSwitchWrap}>
              <CachedOutsetShadow
                borderRadius={radii.pill}
                shadow={LIQUID_SHADOWS.canopyGlassOutset}
                padTop={3}
                padX={6}
                padBottom={10}
              />
              <View style={[styles.modeSwitch, isCheck && styles.modeSwitchCheck]}>
                <LinearGradient
                  pointerEvents="none"
                  colors={isCheck
                    ? ['rgba(181, 23, 91, 0.56)', 'rgba(116, 14, 58, 0.78)']
                    : ['rgba(104, 40, 240, 0.56)', 'rgba(54, 14, 152, 0.78)']}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={StyleSheet.absoluteFill}
                />
                <CachedInsetRelief borderRadius={radii.pill} shadow={LIQUID_SHADOWS.canopyGlassInset} zIndex={0} />
                <Pressable
                  accessibilityRole="tab"
                  accessibilityState={{ selected: !isCheck }}
                  accessibilityLabel="Mod Rezolvă"
                  onPress={() => handleModeSwitch('solve')}
                  style={[styles.modeTab, !isCheck && styles.modeTabActive]}
                >
                  <View style={[styles.modeTabDot, !isCheck ? styles.modeTabDotSolve : styles.modeTabDotIdle]} />
                  <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78} maxFontSizeMultiplier={1.15} style={[styles.modeTabText, !isCheck && styles.modeTabTextActive]}>
                    Rezolvă
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="tab"
                  accessibilityState={{ selected: isCheck }}
                  accessibilityLabel="Mod Verifică"
                  onPress={() => handleModeSwitch('check')}
                  style={[styles.modeTab, isCheck && styles.modeTabActive]}
                >
                  <View style={[styles.modeTabDot, isCheck ? styles.modeTabDotCheck : styles.modeTabDotIdle]} />
                  <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78} maxFontSizeMultiplier={1.15} style={[styles.modeTabText, isCheck && styles.modeTabTextActive]}>
                    Verifică
                  </Text>
                </Pressable>
              </View>
            </View>
          ) : (
            <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78} maxFontSizeMultiplier={1.2} style={styles.topTitle}>
              {isCheck ? 'Enunțul și rezolvarea' : 'Încadrează exercițiul'}
            </Text>
          )}

          <IconButton
            label="Fă altă fotografie"
            disabled={busy}
            dimWhenDisabled={false}
            onPress={retakePhoto}
            dark
            size={42}
            backdrop={
              <CachedOutsetShadow
                borderRadius={21}
                shadow={LIQUID_SHADOWS.canopyGlassOutset}
                padTop={4}
                padX={6}
                padBottom={10}
              />
            }
          >
            <AppIcon name="camera" size={24} />
          </IconButton>
        </View>

        <View style={styles.guideRow}>
          <View style={[styles.guideDot, isCheck && styles.guideDotCheck]} />
          <Text maxFontSizeMultiplier={1.15} style={styles.guideText}>
            {isCheck
              ? 'Prinde enunțul și pașii tăi — trage marginile sau colțurile'
              : 'Trage marginile sau colțurile ca să păstrezi doar exercițiul'}
          </Text>
        </View>

        {/* Full-Bleed High-Contrast Photo Workspace (~75% of screen) */}
        <View
          style={[styles.workspace, isVeryShort && styles.workspaceShort]}
          onLayout={(event) => {
            const next = { width: event.nativeEvent.layout.width, height: event.nativeEvent.layout.height };
            setWorkspace((current) => Math.abs(current.width - next.width) < 0.5 && Math.abs(current.height - next.height) < 0.5 ? current : next);
          }}
        >
          {imageRect.width > 0 ? (
            <>
              {/* Single razor-sharp Photo + 4 UI-thread Scrim Masks (zero shift, zero notches) */}
              <View
                pointerEvents="none"
                style={[styles.photoBox, {
                  left: imageRect.x,
                  top: imageRect.y,
                  width: imageRect.width,
                  height: imageRect.height,
                }]}
              >
                <Animated.Image
                  accessible
                  accessibilityLabel="Fotografia pe care o încadrezi"
                  source={{ uri: workingImage.uri }}
                  resizeMode="cover"
                  resizeMethod="resize"
                  fadeDuration={0}
                  onLoad={() => setImageReady(true)}
                  onError={() => setError('Fotografia nu mai poate fi afișată.')}
                  style={styles.photo}
                />
                <Animated.View style={[styles.scrim, styles.scrimTop, topScrimStyle]} />
                <Animated.View style={[styles.scrim, styles.scrimBottom, bottomScrimStyle]} />
                <Animated.View style={[styles.scrim, leftScrimStyle]} />
                <Animated.View style={[styles.scrim, rightScrimStyle]} />
              </View>

              {/* Crisp Frame Border + Rule-of-Thirds Grid (pointerEvents none) */}
              <Animated.View pointerEvents="none" style={[styles.cropFrame, isCheck && styles.cropFrameCheck, cropFrameStyle]}>
                <Animated.View style={[styles.grid, gridStyle]}>
                  <View style={[styles.gridLine, styles.gridVerticalOne]} />
                  <View style={[styles.gridLine, styles.gridVerticalTwo]} />
                  <View style={[styles.gridLine, styles.gridHorizontalOne]} />
                  <View style={[styles.gridLine, styles.gridHorizontalTwo]} />
                </Animated.View>
              </Animated.View>

              {/* Interior 1-Finger Pan & 2-Finger Pinch Surface */}
              <GestureDetector gesture={gestures.content}>
                <Animated.View
                  accessible
                  accessibilityRole="adjustable"
                  accessibilityLabel="Mută sau redimensionează zona selectată"
                  accessibilityHint="Trage zona sau folosește două degete pentru a-i schimba mărimea"
                  accessibilityActions={cropAccessibilityActions}
                  onAccessibilityAction={(event) => adjustCropForAccessibility('move', event.nativeEvent.actionName)}
                  style={[styles.interiorTouch, cropFrameStyle]}
                />
              </GestureDetector>

              {/* 4 Direct-Sibling Edge Handles (100% grabbable on Android, zero parent clipping!) */}
              <GestureDetector gesture={gestures.top}>
                <Animated.View
                  accessible
                  accessibilityRole="adjustable"
                  accessibilityLabel="Marginea de sus"
                  accessibilityActions={cropAccessibilityActions}
                  onAccessibilityAction={(event) => adjustCropForAccessibility('top', event.nativeEvent.actionName)}
                  style={[styles.edgeTouchH, topEdgeStyle]}
                >
                  <View pointerEvents="none" style={[styles.edgePillH, isCheck && styles.edgePillCheck]} />
                </Animated.View>
              </GestureDetector>

              <GestureDetector gesture={gestures.bottom}>
                <Animated.View
                  accessible
                  accessibilityRole="adjustable"
                  accessibilityLabel="Marginea de jos"
                  accessibilityActions={cropAccessibilityActions}
                  onAccessibilityAction={(event) => adjustCropForAccessibility('bottom', event.nativeEvent.actionName)}
                  style={[styles.edgeTouchH, bottomEdgeStyle]}
                >
                  <View pointerEvents="none" style={[styles.edgePillH, isCheck && styles.edgePillCheck]} />
                </Animated.View>
              </GestureDetector>

              <GestureDetector gesture={gestures.left}>
                <Animated.View
                  accessible
                  accessibilityRole="adjustable"
                  accessibilityLabel="Marginea din stânga"
                  accessibilityActions={cropAccessibilityActions}
                  onAccessibilityAction={(event) => adjustCropForAccessibility('left', event.nativeEvent.actionName)}
                  style={[styles.edgeTouchV, leftEdgeStyle]}
                >
                  <View pointerEvents="none" style={[styles.edgePillV, isCheck && styles.edgePillCheck]} />
                </Animated.View>
              </GestureDetector>

              <GestureDetector gesture={gestures.right}>
                <Animated.View
                  accessible
                  accessibilityRole="adjustable"
                  accessibilityLabel="Marginea din dreapta"
                  accessibilityActions={cropAccessibilityActions}
                  onAccessibilityAction={(event) => adjustCropForAccessibility('right', event.nativeEvent.actionName)}
                  style={[styles.edgeTouchV, rightEdgeStyle]}
                >
                  <View pointerEvents="none" style={[styles.edgePillV, isCheck && styles.edgePillCheck]} />
                </Animated.View>
              </GestureDetector>

              {/* 4 Direct-Sibling 54x54 Corner Handles (100% grabbable on Android!) */}
              <GestureDetector gesture={gestures.topLeft}>
                <Animated.View
                  accessible
                  accessibilityRole="adjustable"
                  accessibilityLabel="Colțul stânga sus"
                  accessibilityActions={cropAccessibilityActions}
                  onAccessibilityAction={(event) => adjustCropForAccessibility('topLeft', event.nativeEvent.actionName)}
                  style={[styles.cornerTouch, topLeftStyle]}
                >
                  <View pointerEvents="none" style={[styles.cornerBracket, styles.bracketTL, isCheck && styles.cornerBracketCheck]} />
                </Animated.View>
              </GestureDetector>

              <GestureDetector gesture={gestures.topRight}>
                <Animated.View
                  accessible
                  accessibilityRole="adjustable"
                  accessibilityLabel="Colțul dreapta sus"
                  accessibilityActions={cropAccessibilityActions}
                  onAccessibilityAction={(event) => adjustCropForAccessibility('topRight', event.nativeEvent.actionName)}
                  style={[styles.cornerTouch, topRightStyle]}
                >
                  <View pointerEvents="none" style={[styles.cornerBracket, styles.bracketTR, isCheck && styles.cornerBracketCheck]} />
                </Animated.View>
              </GestureDetector>

              <GestureDetector gesture={gestures.bottomLeft}>
                <Animated.View
                  accessible
                  accessibilityRole="adjustable"
                  accessibilityLabel="Colțul stânga jos"
                  accessibilityActions={cropAccessibilityActions}
                  onAccessibilityAction={(event) => adjustCropForAccessibility('bottomLeft', event.nativeEvent.actionName)}
                  style={[styles.cornerTouch, bottomLeftStyle]}
                >
                  <View pointerEvents="none" style={[styles.cornerBracket, styles.bracketBL, isCheck && styles.cornerBracketCheck]} />
                </Animated.View>
              </GestureDetector>

              <GestureDetector gesture={gestures.bottomRight}>
                <Animated.View
                  accessible
                  accessibilityRole="adjustable"
                  accessibilityLabel="Colțul dreapta jos"
                  accessibilityActions={cropAccessibilityActions}
                  onAccessibilityAction={(event) => adjustCropForAccessibility('bottomRight', event.nativeEvent.actionName)}
                  style={[styles.cornerTouch, bottomRightStyle]}
                >
                  <View pointerEvents="none" style={[styles.cornerBracket, styles.bracketBR, isCheck && styles.cornerBracketCheck]} />
                </Animated.View>
              </GestureDetector>
            </>
          ) : null}

          {rotating ? (
            <View pointerEvents="none" style={styles.rotatePill}>
              <PlayfulLoader micro />
              <Text style={styles.rotatePillText}>Se rotește…</Text>
            </View>
          ) : null}

          {visibleError ? (
            <View pointerEvents="none" style={styles.workspaceErrorHost}>
              <View accessibilityRole="alert" style={styles.workspaceErrorWrap}>
                <CachedOutsetShadow borderRadius={16} shadow={LIQUID_SHADOWS.roseSoftOutset} padTop={10} padX={14} padBottom={18} />
                <View style={styles.workspaceError}>
                  <LinearGradient
                    pointerEvents="none"
                    colors={['#FF6C84', '#E13458']}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 1 }}
                    style={StyleSheet.absoluteFill}
                  />
                  <CachedInsetRelief borderRadius={16} shadow={LIQUID_SHADOWS.canopyGlassInset} zIndex={0} />
                  <View style={styles.workspaceHintDotError} />
                  <Text maxFontSizeMultiplier={1.2} style={styles.workspaceErrorText}>{visibleError}</Text>
                </View>
              </View>
            </View>
          ) : null}
        </View>

        {/* Seamless Frosted Royal-Glass Bottom Bar */}
        <View style={[styles.bottomBar, isCheck && styles.bottomBarCheck, { paddingHorizontal: gutter, paddingBottom: bottomSpace }]}>
          <View style={styles.controlsInner}>
            <View style={styles.toolsRow}>
              <PressableScale
                accessibilityRole="button"
                accessibilityLabel="Rotește fotografia"
                disabled={busy}
                dimWhenDisabled={false}
                pressedScale={0.95}
                haptic="selection"
                onPress={() => void rotate()}
                backdrop={<CachedOutsetShadow borderRadius={18} shadow={LIQUID_SHADOWS.canopyGlassOutset} padTop={4} padX={6} padBottom={10} />}
                style={styles.toolPillWrap}
                contentStyle={styles.toolPill}
              >
                <LinearGradient
                  pointerEvents="none"
                  colors={['rgba(255, 255, 255, 0.20)', 'rgba(255, 255, 255, 0.08)']}
                  start={{ x: 0.5, y: 0 }}
                  end={{ x: 0.5, y: 1 }}
                  style={StyleSheet.absoluteFill}
                />
                <CachedInsetRelief borderRadius={18} shadow={LIQUID_SHADOWS.canopyGlassInset} zIndex={0} />
                <View style={styles.frontLayer}>
                  <AppIcon name="retake" size={22} />
                </View>
                <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85} maxFontSizeMultiplier={1.15} style={styles.toolPillText}>
                  Rotește 90°
                </Text>
              </PressableScale>

              <PressableScale
                accessibilityRole="button"
                accessibilityLabel={isFullFrame ? 'Încadrează central' : 'Extinde selecția la toată fotografia'}
                disabled={busy}
                dimWhenDisabled={false}
                pressedScale={0.95}
                haptic="selection"
                onPress={toggleFullOrCenteredCrop}
                backdrop={<CachedOutsetShadow borderRadius={18} shadow={LIQUID_SHADOWS.canopyGlassOutset} padTop={4} padX={6} padBottom={10} />}
                style={styles.toolPillWrap}
                contentStyle={styles.toolPill}
              >
                <LinearGradient
                  pointerEvents="none"
                  colors={['rgba(255, 255, 255, 0.20)', 'rgba(255, 255, 255, 0.08)']}
                  start={{ x: 0.5, y: 0 }}
                  end={{ x: 0.5, y: 1 }}
                  style={StyleSheet.absoluteFill}
                />
                <CachedInsetRelief borderRadius={18} shadow={LIQUID_SHADOWS.canopyGlassInset} zIndex={0} />
                <View style={styles.frontLayer}>
                  <AppIcon name="crop" size={22} />
                </View>
                <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85} maxFontSizeMultiplier={1.15} style={styles.toolPillText}>
                  {isFullFrame ? 'Încadrează' : 'Tot cadrul'}
                </Text>
              </PressableScale>
            </View>

            <PressableScale
              accessibilityRole="button"
              accessibilityLabel={isCheck ? 'Verifică rezolvarea încadrată' : 'Rezolvă problema încadrată'}
              disabled={busy || !imageReady}
              dimWhenDisabled={!busy}
              pressedScale={0.97}
              haptic="medium"
              onPress={() => void applyCrop()}
              backdrop={
                <CachedOutsetShadow
                  borderRadius={999}
                  shadow={isCheck ? LIQUID_SHADOWS.goldOutset : LIQUID_SHADOWS.limeOutset}
                  padTop={10}
                  padX={14}
                  padBottom={18}
                />
              }
              style={styles.applyWrap}
              contentStyle={[styles.applyButton, isLargeText && styles.buttonLargeText, isCheck && styles.applyButtonCheck]}
            >
              <LinearGradient
                colors={isCheck
                  ? ['#FFE98A', '#FFD04A', '#F4AA1C']
                  : ['#F2FF82', '#D8FF3E', '#B5EB0A']}
                start={{ x: 0.08, y: 0 }}
                end={{ x: 0.92, y: 1 }}
                style={StyleSheet.absoluteFill}
              />
              <CachedInsetRelief
                borderRadius={999}
                shadow={isCheck ? LIQUID_SHADOWS.goldInset : LIQUID_SHADOWS.limeInset}
                zIndex={0}
              />
              <View style={styles.applyIcon}>
                {busy ? <PlayfulLoader micro /> : <AppIcon name={isCheck ? 'verify' : 'scan'} size={26} />}
              </View>
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.82}
                maxFontSizeMultiplier={1.2}
                style={styles.applyText}
              >
                {busy ? 'Pregătesc fotografia…' : isCheck ? 'Verifică rezolvarea' : 'Rezolvă problema'}
              </Text>
              {!busy ? (
                <View style={styles.applyArrow}>
                  <MiniGlyph name="next" size={18} color={colors.paper} />
                </View>
              ) : null}
            </PressableScale>
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, width: '100%', backgroundColor: '#12082E' },
  safeCheck: { backgroundColor: '#22081B' },
  screen: { flex: 1 },
  frontLayer: { zIndex: 2 },

  // Sleek Floating Top Bar
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingBottom: 6,
    zIndex: 20,
  },
  topTitle: {
    flex: 1,
    fontFamily: fonts.display,
    color: colors.paper,
    fontSize: 18,
    lineHeight: 22,
    textAlign: 'center',
  },
  modeSwitchWrap: { flex: 1, maxWidth: 224, position: 'relative' },
  modeSwitch: {
    height: 42,
    borderRadius: radii.pill,
    borderWidth: 1.15,
    borderColor: 'rgba(255, 255, 255, 0.30)',
    padding: 3,
    flexDirection: 'row',
    alignItems: 'center',
    overflow: 'hidden',
    position: 'relative',
  },
  modeSwitchCheck: { borderColor: 'rgba(255, 232, 168, 0.42)' },
  modeTab: {
    flex: 1,
    height: '100%',
    borderRadius: radii.pill,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 8,
    zIndex: 2,
  },
  modeTabActive: { backgroundColor: '#FFFFFF' },
  modeTabDot: { width: 7, height: 7, borderRadius: 4 },
  modeTabDotSolve: { backgroundColor: colors.violet },
  modeTabDotCheck: { backgroundColor: colors.berry },
  modeTabDotIdle: { backgroundColor: 'rgba(255, 255, 255, 0.50)' },
  modeTabText: { fontFamily: fonts.bodyBold, fontSize: 12.5, color: 'rgba(255, 255, 255, 0.90)' },
  modeTabTextActive: { color: colors.ink },
  guideRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 18,
    paddingBottom: 4,
  },
  guideDot: { width: 6.5, height: 6.5, borderRadius: 4, backgroundColor: colors.lime, flexShrink: 0 },
  guideDotCheck: { backgroundColor: colors.gold },
  guideText: {
    flexShrink: 1,
    fontFamily: fonts.bodyMedium,
    color: 'rgba(241, 234, 255, 0.88)',
    fontSize: 11.5,
    lineHeight: 15,
    textAlign: 'center',
  },

  // Full-Bleed High-Contrast Photo Workspace
  workspace: {
    flex: 1,
    minHeight: 240,
    position: 'relative',
  },
  workspaceShort: { minHeight: 190 },
  photoBox: {
    position: 'absolute',
    zIndex: 1,
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: '#0A041B',
  },
  photo: { width: '100%', height: '100%' },
  scrim: {
    position: 'absolute',
    backgroundColor: 'rgba(8, 3, 22, 0.68)',
  },
  scrimTop: { top: 0, left: 0, right: 0 },
  scrimBottom: { left: 0, right: 0 },

  // Crisp Architectural Frame (exact alignment with 4 scrims — zero corner notch artifacts!)
  cropFrame: {
    position: 'absolute',
    zIndex: 4,
    borderWidth: 1.5,
    borderColor: 'rgba(216, 255, 62, 0.92)',
    borderRadius: 2,
  },
  cropFrameCheck: {
    borderColor: 'rgba(255, 212, 71, 0.94)',
  },
  grid: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  gridLine: {
    position: 'absolute',
    backgroundColor: 'rgba(255, 255, 255, 0.72)',
  },
  gridVerticalOne: { top: 0, bottom: 0, left: '33.333%', width: 1 },
  gridVerticalTwo: { top: 0, bottom: 0, left: '66.666%', width: 1 },
  gridHorizontalOne: { left: 0, right: 0, top: '33.333%', height: 1 },
  gridHorizontalTwo: { left: 0, right: 0, top: '66.666%', height: 1 },

  // Direct-Sibling Touch Surfaces (100% grabbable on Android!)
  interiorTouch: {
    position: 'absolute',
    zIndex: 6,
  },
  edgeTouchH: {
    position: 'absolute',
    zIndex: 10,
    height: EDGE_TOUCH,
    alignItems: 'center',
    justifyContent: 'center',
  },
  edgeTouchV: {
    position: 'absolute',
    zIndex: 10,
    width: EDGE_TOUCH,
    alignItems: 'center',
    justifyContent: 'center',
  },
  edgePillH: {
    width: 38,
    height: 5.5,
    borderRadius: 999,
    backgroundColor: colors.lime,
    borderWidth: 1,
    borderColor: 'rgba(18, 8, 46, 0.45)',
  },
  edgePillV: {
    width: 5.5,
    height: 38,
    borderRadius: 999,
    backgroundColor: colors.lime,
    borderWidth: 1,
    borderColor: 'rgba(18, 8, 46, 0.45)',
  },
  edgePillCheck: {
    backgroundColor: colors.gold,
  },
  cornerTouch: {
    position: 'absolute',
    zIndex: 14,
    width: CORNER_TOUCH,
    height: CORNER_TOUCH,
  },
  cornerBracket: {
    position: 'absolute',
    width: 24,
    height: 24,
    borderColor: colors.lime,
  },
  cornerBracketCheck: {
    borderColor: colors.gold,
  },
  bracketTL: {
    left: CORNER_HALF - 2,
    top: CORNER_HALF - 2,
    borderLeftWidth: 4.5,
    borderTopWidth: 4.5,
    borderTopLeftRadius: 5,
  },
  bracketTR: {
    right: CORNER_HALF - 2,
    top: CORNER_HALF - 2,
    borderRightWidth: 4.5,
    borderTopWidth: 4.5,
    borderTopRightRadius: 5,
  },
  bracketBL: {
    left: CORNER_HALF - 2,
    bottom: CORNER_HALF - 2,
    borderLeftWidth: 4.5,
    borderBottomWidth: 4.5,
    borderBottomLeftRadius: 5,
  },
  bracketBR: {
    right: CORNER_HALF - 2,
    bottom: CORNER_HALF - 2,
    borderRightWidth: 4.5,
    borderBottomWidth: 4.5,
    borderBottomRightRadius: 5,
  },

  // Rotating indicator & Error alert
  rotatePill: {
    position: 'absolute',
    zIndex: 18,
    alignSelf: 'center',
    top: '46%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.94)',
  },
  rotatePillText: {
    fontFamily: fonts.bodyBold,
    fontSize: 12.5,
    color: colors.ink,
  },
  workspaceErrorHost: {
    position: 'absolute',
    zIndex: 20,
    left: 16,
    right: 16,
    bottom: 12,
    alignItems: 'center',
  },
  workspaceErrorWrap: {
    width: '100%',
    maxWidth: 400,
    position: 'relative',
  },
  workspaceError: {
    minHeight: 38,
    borderRadius: 16,
    borderWidth: 1.1,
    borderColor: 'rgba(255, 255, 255, 0.34)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 13,
    paddingVertical: 7,
    overflow: 'hidden',
    position: 'relative',
  },
  workspaceHintDotError: { width: 7.5, height: 7.5, borderRadius: 4, backgroundColor: '#FFFFFF', flexShrink: 0, zIndex: 2 },
  workspaceErrorText: { flexShrink: 1, fontFamily: fonts.bodyBold, color: colors.paper, fontSize: 12, lineHeight: 15.5, textAlign: 'center', zIndex: 2 },

  // Cohesive Frosted Royal-Glass Bottom Controls
  bottomBar: {
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.12)',
    backgroundColor: 'rgba(26, 11, 66, 0.94)',
  },
  bottomBarCheck: {
    backgroundColor: 'rgba(46, 10, 35, 0.94)',
  },
  controlsInner: {
    maxWidth: 440,
    width: '100%',
    alignSelf: 'center',
    gap: 10,
  },
  toolsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  toolPillWrap: { flex: 1, minWidth: 0 },
  toolPill: {
    height: 44,
    borderRadius: 18,
    borderWidth: 1.15,
    borderColor: 'rgba(255, 255, 255, 0.24)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 12,
    overflow: 'hidden',
    position: 'relative',
    zIndex: 1,
  },
  toolPillText: { flexShrink: 1, fontFamily: fonts.bodyBold, color: colors.paper, fontSize: 13, lineHeight: 17, zIndex: 2 },
  applyWrap: { width: '100%' },
  applyButton: {
    width: '100%',
    minHeight: 58,
    borderRadius: 999,
    borderWidth: 1.35,
    borderColor: '#F4FFA6',
    paddingHorizontal: 11,
    paddingVertical: 7,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    overflow: 'hidden',
    position: 'relative',
    zIndex: 1,
  },
  buttonLargeText: { minHeight: 64 },
  applyButtonCheck: { borderColor: '#FFF4B8' },
  applyIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    zIndex: 2,
  },
  applyText: { flex: 1, fontFamily: fonts.display, color: colors.ink, fontSize: 19.5, lineHeight: 23, textAlign: 'center', zIndex: 2 },
  applyArrow: {
    width: 36,
    height: 36,
    borderRadius: 999,
    backgroundColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    zIndex: 2,
  },
});
