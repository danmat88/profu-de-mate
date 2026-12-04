import { Outfit_500Medium } from '@expo-google-fonts/outfit/500Medium';
import { Outfit_600SemiBold } from '@expo-google-fonts/outfit/600SemiBold';
import { Outfit_700Bold } from '@expo-google-fonts/outfit/700Bold';
import { PlusJakartaSans_400Regular } from '@expo-google-fonts/plus-jakarta-sans/400Regular';
import { PlusJakartaSans_500Medium } from '@expo-google-fonts/plus-jakarta-sans/500Medium';
import { PlusJakartaSans_600SemiBold } from '@expo-google-fonts/plus-jakarta-sans/600SemiBold';
import { loadAsync } from 'expo-font';
import { iconAssets } from '../../shared/ui/AppIcon';
import { mascotAssets } from '../../shared/ui/Mascot';
import { controlAssets } from '../../shared/ui/MiniGlyph';
import { prepareBundledImages } from '../../shared/services/bundledImages';
import { preloadDocumentFonts } from '../../features/math/services/documentFonts';

const splashImageModules = [
  require('../../../assets/brand/splash_mark_v2.png'),
  require('../../../assets/brand/wordmark_v2.png'),
];

const criticalAssetModules = [
  require('../../../assets/brand/splash_mark_v2.png'),
  require('../../../assets/brand/profu_mark_v2.png'),
  require('../../../assets/brand/wordmark_v2.png'),
  require('../../../assets/profu_mascot_v2.png'),
  ...Object.values(mascotAssets),
  ...Object.values(iconAssets),
  ...Object.values(controlAssets),
];

const UI_FONTS = {
  Outfit_500Medium,
  Outfit_600SemiBold,
  Outfit_700Bold,
  PlusJakartaSans_400Regular,
  PlusJakartaSans_500Medium,
  PlusJakartaSans_600SemiBold,
};

let splashFontsPromise: Promise<void> | null = null;
let criticalAssetsPromise: Promise<void> | null = null;

async function loadUiFontsResilient(): Promise<void> {
  try {
    await loadAsync(UI_FONTS);
  } catch {
    await new Promise((resolve) => setTimeout(resolve, 120));
    await loadAsync(UI_FONTS);
  }
}

/**
 * Fast-path UI typeface + Splash brand image preload so LaunchSplash hands off
 * from the native Android splash with both splash_mark_v2 and wordmark_v2 ready
 * on Frame 0 instead of waiting for secondary icons or lesson document fonts.
 */
export function preloadSplashFonts(): Promise<void> {
  if (splashFontsPromise) return splashFontsPromise;
  splashFontsPromise = Promise.all([
    loadUiFontsResilient(),
    prepareBundledImages(splashImageModules),
  ])
    .then(() => undefined)
    .catch((error) => {
      splashFontsPromise = null;
      throw error;
    });
  return splashFontsPromise;
}

/**
 * All shared icons, mascot poses, branding, UI fonts and document fonts are
 * prerequisites. Failure is reported to the launch boundary; it never becomes
 * partial UI.
 *
 * `preloadDocumentFonts()` deliberately runs after `preloadSplashFonts()` so
 * `expo-font` and `expo-asset` never race to write the exact same `.ttf` cache
 * files on a fresh install.
 */
export function preloadCriticalAppAssets(): Promise<void> {
  if (criticalAssetsPromise) return criticalAssetsPromise;
  criticalAssetsPromise = Promise.all([
    preloadSplashFonts().then(() => preloadDocumentFonts()),
    prepareBundledImages(criticalAssetModules),
  ])
    .then(() => undefined)
    .catch((error) => {
      criticalAssetsPromise = null;
      throw error;
    });
  return criticalAssetsPromise;
}
