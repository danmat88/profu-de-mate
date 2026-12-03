import { getApp } from '@react-native-firebase/app';
import { getFunctions, httpsCallable } from '@react-native-firebase/functions';
import Purchases, {
  LOG_LEVEL,
  PACKAGE_TYPE,
  PURCHASES_ERROR_CODE,
  STORE_REPLACEMENT_MODE,
  type PurchasesPackage,
  type StoreProductChangeInfo,
} from 'react-native-purchases';
import type { CommercialAccess, PaidPlanTier } from '../../../shared/types';
import { writeCachedCommercialAccess } from './commercialAccessCache';
import { getInstallationToken } from '../../../shared/services/installationIdentity';
import { initializeVerifiedFirebaseServices } from '../../../shared/services/firebase';
import { assertSessionActive, captureSession, type ActiveSession } from '../../../shared/services/sessionGuard';
import { withDeadline } from '../../../shared/utils/latestTask';

let configuredUserId: string | null = null;
let purchasesSdkConfigured = false;
let configuredSessionKey: string | null = null;
let pendingRevenueCatLogout = false;
let sdkQueue: Promise<unknown> = Promise.resolve();
let billingOperationActive = false;
let cachedOffer: { sessionKey: string; userId: string | null; savedAt: number; offer: PremiumOffer } | null = null;
const OFFER_CACHE_MS = 5 * 60_000;
const PURCHASE_SYNC_RETRY_DELAYS_MS = [0, 1_200, 2_500] as const;

// Identity changes and transactions share a queue: a login cannot switch the
// native customer underneath a purchase already presented by Google Play.
function withSdk<T>(operation: () => Promise<T>, options: {
  timeoutMs?: number;
  timeoutMessage?: string;
  finishCleanup?: boolean;
  onSettled?: () => void;
} = {}): Promise<T> {
  let expired = false;
  const timeout = Object.assign(new Error(options.timeoutMessage
    ?? 'Google Play nu a răspuns la timp. Încearcă din nou peste câteva momente.'), { code: 'purchases/timeout' });
  const result = sdkQueue.then(() => {
    // A button action which timed out while queued must never start later.
    // Logout cleanup is the exception: it still detaches the old customer.
    if (expired && !options.finishCleanup) throw timeout;
    return operation();
  }).finally(options.onSettled);
  // A timeout does not cancel a native SDK mutation. Keep its lock until the
  // real operation settles; otherwise a late logIn/logOut can change the
  // customer underneath a newer purchase.
  sdkQueue = result.catch(() => undefined);
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      expired = true;
      reject(timeout);
    }, options.timeoutMs ?? 20_000);
    result.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

function purchasesError(code: string, message: string): Error & { code: string } {
  return Object.assign(new Error(message), { code });
}

function beginBillingOperation(): void {
  if (billingOperationActive) {
    throw purchasesError(
      'purchases/operation-in-progress',
      'Google Play finalizează deja o acțiune. Așteaptă confirmarea înainte să încerci din nou.',
    );
  }
  billingOperationActive = true;
}

export type TierOfferPackages = {
  monthly: PurchasesPackage | null;
  annual: PurchasesPackage | null;
};

export type PremiumOffer = TierOfferPackages & {
  pro?: TierOfferPackages;
  max?: TierOfferPackages;
};

export function packagesForTier(
  offer: PremiumOffer | null,
  tier: 'pro' | 'max',
): TierOfferPackages {
  if (!offer) return { monthly: null, annual: null };
  if (tier === 'max') {
    return offer.max ?? { monthly: null, annual: null };
  }
  return offer.pro ?? { monthly: offer.monthly ?? null, annual: offer.annual ?? null };
}

function isMaxPackage(item: PurchasesPackage): boolean {
  const id = `${item.identifier ?? ''} ${item.product?.identifier ?? ''}`.toLowerCase();
  return /\b(?:max|ultra)\b|(?:^|[_-])(?:max|ultra)(?:[_-]|$)/.test(id);
}

function isAnnualPackage(item: PurchasesPackage): boolean {
  if (item.packageType === PACKAGE_TYPE.ANNUAL) return true;
  const id = `${item.identifier ?? ''} ${item.product?.identifier ?? ''}`.toLowerCase();
  return id.includes('annual') || id.includes('yearly') || id.includes('year');
}

function isMonthlyPackage(item: PurchasesPackage): boolean {
  if (item.packageType === PACKAGE_TYPE.MONTHLY) return true;
  const id = `${item.identifier ?? ''} ${item.product?.identifier ?? ''}`.toLowerCase();
  return id.includes('monthly') || id.includes('month');
}

export function getCachedPremiumOffer(): PremiumOffer | null {
  try {
    const session = captureSession();
    if (!cachedOffer || cachedOffer.sessionKey !== session.sessionKey
      || cachedOffer.userId !== configuredUserId) return null;
    const age = Date.now() - cachedOffer.savedAt;
    return age >= 0 && age < OFFER_CACHE_MS ? cachedOffer.offer : null;
  } catch { return null; }
}

function publicApiKey(): string | null {
  const value = process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_API_KEY?.trim();
  return value && !value.startsWith('replace_') ? value : null;
}

export function isPurchasesConfigured(): boolean {
  return Boolean(publicApiKey());
}

async function configureOrIdentifyInsideSdk(userId: string, session: ActiveSession): Promise<boolean> {
  const apiKey = publicApiKey();
  if (!apiKey) return false;
  if (!/^g_[a-f0-9]{64}$/.test(userId)) {
    throw purchasesError('purchases/invalid-account', 'Contul tău Google pentru Google Play nu este valid.');
  }
  assertSessionActive(session);
  if (__DEV__) Purchases.setLogLevel(LOG_LEVEL.DEBUG);
  if (!purchasesSdkConfigured) {
    Purchases.configure({ apiKey, appUserID: userId });
    purchasesSdkConfigured = true;
  } else if (configuredUserId !== userId || configuredSessionKey !== session.sessionKey || pendingRevenueCatLogout) {
    configuredUserId = null;
    configuredSessionKey = null;
    await Purchases.logIn(userId);
    assertSessionActive(session);
  }
  configuredUserId = userId;
  configuredSessionKey = session.sessionKey;
  pendingRevenueCatLogout = false;
  return true;
}

export async function initializePurchases(userId: string, session = captureSession()): Promise<boolean> {
  const apiKey = publicApiKey();
  if (!apiKey) return false;
  // Premium belongs to an account that can be recovered across devices. Guest
  // allowance IDs must never become RevenueCat customer aliases.
  if (!/^g_[a-f0-9]{64}$/.test(userId)) {
    throw purchasesError('purchases/invalid-account', 'Contul tău Google pentru Google Play nu este valid.');
  }
  if (
    purchasesSdkConfigured
    && configuredUserId === userId
    && configuredSessionKey === session.sessionKey
    && !pendingRevenueCatLogout
    && !billingOperationActive
  ) {
    assertSessionActive(session);
    return true;
  }
  return withSdk(() => configureOrIdentifyInsideSdk(userId, session));
}

/**
 * Detaches the native billing SDK from the identified account. RevenueCat
 * creates its own anonymous SDK identity after logout; the app never uses that
 * identity for quota, notebook ownership or server entitlements.
 */
export async function resetPurchasesForSignedOutUser(): Promise<void> {
  cachedOffer = null;
  configuredUserId = null;
  configuredSessionKey = null;
  await withSdk(async () => {
    if (!purchasesSdkConfigured) return;
    try {
      if (!await Purchases.isAnonymous()) {
        await Purchases.logOut();
      }
      pendingRevenueCatLogout = false;
    } catch (error) {
      pendingRevenueCatLogout = true;
      throw error;
    }
  }, { finishCleanup: true });
}

async function requirePurchases(session: ActiveSession): Promise<void> {
  assertSessionActive(session);
  await withDeadline(
    initializeVerifiedFirebaseServices(),
    12_000,
    'Verificarea contului durează prea mult. Încearcă din nou.',
    'purchases/timeout',
  );
  assertSessionActive(session);
  if (!publicApiKey()) {
    throw purchasesError('purchases/unavailable', 'Abonamentele nu sunt disponibile momentan.');
  }
  if (!purchasesSdkConfigured || !configuredUserId || configuredSessionKey !== session.sessionKey) {
    throw purchasesError('purchases/not-verified', 'Contul tău Google nu este încă verificat. Redeschide ecranul de abonamente.');
  }
}

export async function getPremiumOffer(options: { purchaseUserId?: string; force?: boolean; allowAnonymousCatalog?: boolean } = {}): Promise<PremiumOffer> {
  const session = captureSession();
  const alreadyIdentified = Boolean(
    options.purchaseUserId
    && purchasesSdkConfigured
    && configuredUserId === options.purchaseUserId
    && configuredSessionKey === session.sessionKey
    && !pendingRevenueCatLogout,
  );
  if ((!options.purchaseUserId || alreadyIdentified) && !options.force) {
    const cached = getCachedPremiumOffer();
    if (cached) return cached;
  }
  return withSdk(async () => {
    assertSessionActive(session);
    if (options.purchaseUserId) {
      await configureOrIdentifyInsideSdk(options.purchaseUserId, session);
      if (!options.force) {
        const cached = getCachedPremiumOffer();
        if (cached) return cached;
      }
    }
    if (options.allowAnonymousCatalog && !options.purchaseUserId && !configuredUserId) {
      const apiKey = publicApiKey();
      if (!apiKey) throw purchasesError('purchases/unavailable', 'Abonamentele nu sunt disponibile momentan.');
      if (!purchasesSdkConfigured) {
        if (__DEV__) Purchases.setLogLevel(LOG_LEVEL.DEBUG);
        Purchases.configure({ apiKey });
        purchasesSdkConfigured = true;
      } else if (pendingRevenueCatLogout) {
        try {
          if (!await Purchases.isAnonymous()) await Purchases.logOut();
          pendingRevenueCatLogout = false;
        } catch {
          // Proceed with public catalog if offline logout still fails.
        }
      }
    } else {
      await requirePurchases(session);
    }
    const offerings = await withDeadline(
      Purchases.getOfferings(),
      12_000,
      'Oferta nu a sosit. Încearcă din nou.',
      'purchases/timeout',
    );
    assertSessionActive(session);
    const current = offerings.current;
    const available = current?.availablePackages ?? [];
    const proPackages = available.filter((item) => !isMaxPackage(item));
    const maxFromCurrent = available.filter((item) => isMaxPackage(item));
    const maxOffering = offerings.all?.max ?? offerings.all?.ultra ?? null;
    const maxAvailable = maxOffering?.availablePackages ?? [];

    const pro: TierOfferPackages = {
      monthly: current?.monthly
        ?? proPackages.find((item) => isMonthlyPackage(item))
        ?? null,
      annual: current?.annual
        ?? proPackages.find((item) => isAnnualPackage(item))
        ?? null,
    };
    const max: TierOfferPackages = {
      monthly: maxOffering?.monthly
        ?? maxAvailable.find((item) => isMonthlyPackage(item))
        ?? maxFromCurrent.find((item) => isMonthlyPackage(item))
        ?? null,
      annual: maxOffering?.annual
        ?? maxAvailable.find((item) => isAnnualPackage(item))
        ?? maxFromCurrent.find((item) => isAnnualPackage(item))
        ?? null,
    };

    if (!pro.monthly && !pro.annual && !max.monthly && !max.annual) {
      throw new Error('Oferta de abonamente nu este disponibilă momentan.');
    }
    const offer: PremiumOffer = {
      monthly: pro.monthly,
      annual: pro.annual,
      pro,
      max,
    };
    cachedOffer = { sessionKey: session.sessionKey, userId: configuredUserId, savedAt: Date.now(), offer };
    return offer;
  });
}

async function syncServerPremium(session: ActiveSession): Promise<CommercialAccess> {
  assertSessionActive(session);
  const installationToken = await getInstallationToken().catch(() => undefined);
  assertSessionActive(session);
  const functions = getFunctions(getApp(), 'europe-west1');
  const sync = httpsCallable<{ installationToken?: string }, CommercialAccess>(functions, 'syncPremiumAccess', { timeout: 30_000 });
  const access = (await sync(installationToken ? { installationToken } : {})).data;
  assertSessionActive(session);
  await writeCachedCommercialAccess(access, session.sessionKey);
  assertSessionActive(session);
  return access;
}

export function buildSubscriptionReplacement(
  activeProductId: string | null | undefined,
): StoreProductChangeInfo | null {
  const normalized = typeof activeProductId === 'string'
    ? activeProductId.trim().split(':')[0]?.trim()
    : '';
  if (!normalized) return null;
  return {
    oldProductIdentifier: normalized,
    replacementMode: STORE_REPLACEMENT_MODE.WITH_TIME_PRORATION,
  };
}

export async function purchasePremium(
  plan: PurchasesPackage,
  options: { replaceProductId?: string | null; expectedTier?: PaidPlanTier } = {},
): Promise<CommercialAccess> {
  const session = captureSession();
  beginBillingOperation();
  const productChangeInfo = buildSubscriptionReplacement(options.replaceProductId);
  return withSdk(async () => {
    await requirePurchases(session);
    if (productChangeInfo) {
      await Purchases.purchasePackage(plan, null, productChangeInfo);
    } else {
      await Purchases.purchasePackage(plan);
    }
    assertSessionActive(session);
    let latestAccess: CommercialAccess | null = null;
    try {
      for (const delayMs of PURCHASE_SYNC_RETRY_DELAYS_MS) {
        if (delayMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, delayMs));
          assertSessionActive(session);
        }
        const access = await syncServerPremium(session);
        latestAccess = access;
        const tierMatches = !options.expectedTier || access.premium.tier === options.expectedTier;
        if (access.premium.active && tierMatches) return access;
      }
    } catch (syncError) {
      if (syncError && typeof syncError === 'object' && (syncError as { code?: unknown }).code === 'session/changed') {
        throw syncError;
      }
      assertSessionActive(session);
      throw purchasesError(
        'purchases/sync-pending',
        'Google Play a înregistrat plata, dar confirmarea abonamentului nu a ajuns încă. Folosește „Restaurează achizițiile” peste câteva momente.',
      );
    }
    if (latestAccess?.premium.active && options.expectedTier && latestAccess.premium.tier !== options.expectedTier) {
      throw purchasesError(
        'purchases/plan-sync-pending',
        'Google Play a înregistrat schimbarea planului, dar noul nivel se sincronizează încă. Folosește „Restaurează achizițiile” peste câteva momente.',
      );
    }
    throw purchasesError(
      'purchases/not-active-yet',
      'Plata a fost înregistrată, dar abonamentul nu este încă activ. Folosește „Restaurează achizițiile”.',
    );
  }, {
    timeoutMs: 120_000,
    timeoutMessage: 'Confirmarea Google Play întârzie. Plata poate continua; nu cumpăra din nou. Verifică abonamentul în Google Play și apoi folosește „Restaurează achizițiile”.',
    onSettled: () => { billingOperationActive = false; },
  });
}

export async function restorePremium(options: { purchaseUserId?: string } = {}): Promise<CommercialAccess> {
  const session = captureSession();
  beginBillingOperation();
  return withSdk(async () => {
    if (options.purchaseUserId) {
      await configureOrIdentifyInsideSdk(options.purchaseUserId, session);
    }
    await requirePurchases(session);
    await Purchases.restorePurchases();
    assertSessionActive(session);
    return syncServerPremium(session);
  }, {
    timeoutMs: 60_000,
    timeoutMessage: 'Restaurarea Google Play întârzie. Verifică abonamentul în Google Play și încearcă din nou peste câteva momente.',
    onSettled: () => { billingOperationActive = false; },
  });
}

export async function getSubscriptionManagementUrl(options: { purchaseUserId?: string } = {}): Promise<string | null> {
  const session = captureSession();
  return withSdk(async () => {
    if (options.purchaseUserId) {
      await configureOrIdentifyInsideSdk(options.purchaseUserId, session);
    }
    await requirePurchases(session);
    const customerInfo = await withDeadline(
      Purchases.getCustomerInfo(),
      12_000,
      'Google Play nu răspunde. Încearcă din nou.',
      'purchases/timeout',
    );
    assertSessionActive(session);
    return customerInfo.managementURL;
  });
}

export function isPurchaseCancellation(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const value = error as { code?: unknown; userCancelled?: unknown };
  return value.userCancelled === true || value.code === PURCHASES_ERROR_CODE.PURCHASE_CANCELLED_ERROR;
}

const KNOWN_INTERNAL_PURCHASE_CODES = new Set<string>([
  'purchases/timeout',
  'purchases/operation-in-progress',
  'purchases/invalid-account',
  'purchases/unavailable',
  'purchases/not-verified',
  'purchases/sync-pending',
  'purchases/plan-sync-pending',
  'purchases/not-active-yet',
]);

export function purchaseErrorCopy(error: unknown): string | null {
  const code = error && typeof error === 'object' ? (error as { code?: unknown }).code : undefined;
  const message = error && typeof error === 'object' && typeof (error as { message?: unknown }).message === 'string'
    ? (error as { message: string }).message
    : '';
  if (typeof code === 'string' && KNOWN_INTERNAL_PURCHASE_CODES.has(code)) {
    return message || 'Google Play nu a răspuns la timp. Încearcă din nou peste câteva momente.';
  }
  if (code === 'offline/unavailable') {
    return 'Nu există conexiune la internet. Verifică conexiunea și încearcă din nou.';
  }
  switch (code) {
    case PURCHASES_ERROR_CODE.PAYMENT_PENDING_ERROR:
      return 'Plata este în așteptare în Google Play. Nu cumpăra din nou; abonamentul se activează după confirmarea plății.';
    case PURCHASES_ERROR_CODE.PRODUCT_ALREADY_PURCHASED_ERROR:
      return 'Abonamentul pare deja cumpărat. Folosește „Restaurează achizițiile” pentru a-l activa.';
    case PURCHASES_ERROR_CODE.NETWORK_ERROR:
    case PURCHASES_ERROR_CODE.OFFLINE_CONNECTION_ERROR:
    case PURCHASES_ERROR_CODE.PRODUCT_REQUEST_TIMED_OUT_ERROR:
      return 'Google Play nu poate fi contactat momentan. Verifică internetul și încearcă din nou.';
    case PURCHASES_ERROR_CODE.PURCHASE_NOT_ALLOWED_ERROR:
    case PURCHASES_ERROR_CODE.INSUFFICIENT_PERMISSIONS_ERROR:
      return 'Google Play nu permite această achiziție pentru contul sau dispozitivul folosit.';
    case PURCHASES_ERROR_CODE.PRODUCT_NOT_AVAILABLE_FOR_PURCHASE_ERROR:
    case PURCHASES_ERROR_CODE.CONFIGURATION_ERROR:
      return 'Abonamentele nu sunt disponibile momentan pentru acest cont Google Play.';
    case PURCHASES_ERROR_CODE.OPERATION_ALREADY_IN_PROGRESS_ERROR:
      return 'Google Play finalizează deja o acțiune. Așteaptă câteva secunde.';
    case PURCHASES_ERROR_CODE.RECEIPT_ALREADY_IN_USE_ERROR:
    case PURCHASES_ERROR_CODE.RECEIPT_IN_USE_BY_OTHER_SUBSCRIBER_ERROR:
      return 'Abonamentul este legat de alt cont Profu’. Conectează același cont Google folosit la cumpărare și folosește „Restaurează achizițiile”.';
    default:
      return null;
  }
}
