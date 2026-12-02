import {
  type DocumentData,
  type DocumentReference,
  FieldValue,
  type Firestore,
  Timestamp,
  type Transaction,
} from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { assertUserActive } from '../accounts/userLifecycle.js';
import { defaultDeviceRecallForStage, RELEASE_SECURITY_STAGE } from '../infrastructure/releaseSecurity.js';
import {
  isCommercialPrincipalId,
  type CommercialIdentity,
  type CommercialPrincipal,
} from './commercialIdentity.js';

export { identityFromAuthToken } from './commercialIdentity.js';
export type { CommercialIdentity, CommercialPrincipal } from './commercialIdentity.js';

const COMMERCIAL_TIME_ZONE = 'Europe/Bucharest';
const BURST_LIMIT = 4;
const BURST_WINDOW_MS = 60_000;
const MAX_DAILY_REFUNDED_ATTEMPTS = 8;
const MAX_GLOBAL_DAILY_LIMIT = 100_000;
const COUNTER_RETENTION_MS = 35 * 24 * 60 * 60 * 1000;
export const COMMERCIAL_PROFILE_RETENTION_MS = 400 * 24 * 60 * 60 * 1000;
const STALE_RESERVATION_RECOVERY_MS = 5 * 60 * 1000;
const CONFIG_CACHE_MS = 15_000;

const zonedFormatters = new Map<string, Intl.DateTimeFormat>();

function getZonedFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = zonedFormatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    zonedFormatters.set(timeZone, formatter);
  }
  return formatter;
}

export type CommercialTier = 'guest' | 'free' | 'premium';
export type PaidPlanTier = 'pro' | 'max';
export type CommercialBlockReason = 'available' | 'welcome_exhausted' | 'daily_exhausted';

export type CommercialConfig = {
  welcomeLimit: number;
  freeDailyLimit: number;
  premiumDailyLimit: number;
  maxDailyLimit: number;
  premiumEntitlementId: string;
  maxEntitlementId: string;
  deviceRecallMode: 'off' | 'monitor' | 'enforce';
};

export type CommercialAccess = {
  identity: CommercialIdentity;
  tier: CommercialTier;
  limit: number;
  used: number;
  remaining: number;
  canAnalyze: boolean;
  reason: CommercialBlockReason;
  resetAt: string | null;
  purchaseUserId: string;
  allowances: {
    welcome: number;
    freeDaily: number;
    premiumDaily: number;
    maxDaily: number;
  };
  premium: {
    active: boolean;
    tier: PaidPlanTier | null;
    productId: string | null;
    expiresAt: string | null;
  };
  deviceRecall: {
    shouldVerify: boolean;
    verified: boolean;
  };
};

export const DEFAULT_COMMERCIAL_CONFIG: CommercialConfig = {
  welcomeLimit: 5,
  freeDailyLimit: 5,
  premiumDailyLimit: 50,
  maxDailyLimit: 150,
  premiumEntitlementId: 'premium',
  maxEntitlementId: 'max',
  deviceRecallMode: defaultDeviceRecallForStage(RELEASE_SECURITY_STAGE),
};

type ReservationScope = 'welcome' | 'daily';
type ReservationData = {
  userId?: unknown;
  leaseId?: unknown;
  budgetVersion?: unknown;
  state?: unknown;
  scope?: unknown;
  day?: unknown;
  requestId?: unknown;
  principalId?: unknown;
  devicePrincipalId?: unknown;
  reservedAt?: unknown;
};

let cachedConfig: { value: CommercialConfig; expiresAt: number } | null = null;

function integerInRange(value: unknown, fallback: number, min: number, max: number): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : fallback;
}

export function normalizeCommercialConfig(value: unknown): CommercialConfig {
  const data = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  const premiumDailyLimit = integerInRange(data.premiumDailyLimit, DEFAULT_COMMERCIAL_CONFIG.premiumDailyLimit, 5, 250);
  const rawMaxDaily = integerInRange(data.maxDailyLimit, DEFAULT_COMMERCIAL_CONFIG.maxDailyLimit, 10, 500);
  return {
    welcomeLimit: integerInRange(data.welcomeLimit, DEFAULT_COMMERCIAL_CONFIG.welcomeLimit, 1, 20),
    freeDailyLimit: integerInRange(data.freeDailyLimit, DEFAULT_COMMERCIAL_CONFIG.freeDailyLimit, 1, 20),
    premiumDailyLimit,
    maxDailyLimit: Math.max(premiumDailyLimit, rawMaxDaily),
    premiumEntitlementId: typeof data.premiumEntitlementId === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(data.premiumEntitlementId)
      ? data.premiumEntitlementId
      : DEFAULT_COMMERCIAL_CONFIG.premiumEntitlementId,
    maxEntitlementId: typeof data.maxEntitlementId === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(data.maxEntitlementId)
      ? data.maxEntitlementId
      : DEFAULT_COMMERCIAL_CONFIG.maxEntitlementId,
    deviceRecallMode: data.deviceRecallMode === 'off' || data.deviceRecallMode === 'monitor' || data.deviceRecallMode === 'enforce'
      ? data.deviceRecallMode
      : DEFAULT_COMMERCIAL_CONFIG.deviceRecallMode,
  };
}

export function resolvePaidPlanTier(
  entitlement: DocumentData | undefined,
  config: Pick<CommercialConfig, 'maxEntitlementId'>,
  now: number,
): PaidPlanTier | null {
  const expiresAtMs = timestampMillis(entitlement?.expiresAt);
  const active = entitlement?.active === true && (expiresAtMs === null || expiresAtMs > now);
  if (!active) return null;
  if (entitlement?.planTier === 'max' || entitlement?.entitlementId === config.maxEntitlementId) {
    return 'max';
  }
  return 'pro';
}

export async function getCommercialConfig(db: Firestore, now = Date.now()): Promise<CommercialConfig> {
  if (cachedConfig && cachedConfig.expiresAt > now) return cachedConfig.value;
  try {
    const snapshot = await db.collection('_runtimeConfig').doc('commercial').get();
    const value = normalizeCommercialConfig(snapshot.data());
    cachedConfig = { value, expiresAt: now + CONFIG_CACHE_MS };
    return value;
  } catch {
    throw new HttpsError('unavailable', 'Accesul nu poate fi verificat acum. Încearcă din nou.');
  }
}

/**
 * Records which account last received data from this installation/device.
 * Daily free usage is governed by the unified dual-bound daily counters
 * (`_commercialUsage/{principalId}_{day}` for both account and device).
 */
export async function bindInstallationToAccount(
  db: Firestore,
  installationPrincipalId: string,
  accountPrincipalId: string,
  accountUserId: string,
  now = Date.now(),
): Promise<void> {
  if (!isCommercialPrincipalId(installationPrincipalId) || !installationPrincipalId.startsWith('i_')
    || !isCommercialPrincipalId(accountPrincipalId) || !accountPrincipalId.startsWith('g_')) {
    throw new HttpsError('failed-precondition', 'Identitatea comercială nu este validă.');
  }
  const profileRef = db.collection('_commercialUsers').doc(installationPrincipalId);
  const accountProfileRef = db.collection('_commercialUsers').doc(accountPrincipalId);
  await db.runTransaction(async (transaction) => {
    await assertUserActive(transaction, db, accountUserId);
    const [current, accountProfile] = await Promise.all([
      transaction.get(profileRef),
      transaction.get(accountProfileRef),
    ]);
    const expiresAt = Timestamp.fromMillis(now + COMMERCIAL_PROFILE_RETENTION_MS);
    const installUnchanged = current.data()?.linkedAccountPrincipalId === accountPrincipalId
      && current.data()?.linkedAccountUserId === accountUserId
      && current.data()?.welcomeLocked === undefined;
    const accountProfileReady = accountProfile.exists
      && accountProfile.data()?.userId === accountUserId
      && accountProfile.data()?.principalId === accountPrincipalId;
    if (!installUnchanged) {
      transaction.set(profileRef, {
        principalId: installationPrincipalId,
        welcomeLocked: FieldValue.delete(),
        linkedAccountPrincipalId: accountPrincipalId,
        linkedAccountUserId: accountUserId,
        linkedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
        expiresAt,
      }, { merge: true });
    }
    if (!accountProfileReady) {
      // Ensure `_commercialUsers/{g_xxx}` exists even before the first AI
      // analysis so RevenueCat webhooks always resolve this Google account.
      transaction.set(accountProfileRef, {
        userId: accountUserId,
        principalId: accountPrincipalId,
        updatedAt: FieldValue.serverTimestamp(),
        expiresAt,
      }, { merge: true });
    }
  });
}

type ZonedParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};

function zonedParts(timestamp: number, timeZone = COMMERCIAL_TIME_ZONE): ZonedParts {
  const formatter = getZonedFormatter(timeZone);
  const values = Object.fromEntries(formatter.formatToParts(new Date(timestamp)).map((part) => [part.type, part.value]));
  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
    hour: Number(values.hour),
    minute: Number(values.minute),
    second: Number(values.second),
  };
}

function localDateTimeToUtc(parts: ZonedParts, timeZone = COMMERCIAL_TIME_ZONE): number {
  const desiredAsUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  let candidate = desiredAsUtc;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const actual = zonedParts(candidate, timeZone);
    const actualAsUtc = Date.UTC(actual.year, actual.month - 1, actual.day, actual.hour, actual.minute, actual.second);
    candidate -= actualAsUtc - desiredAsUtc;
  }
  return candidate;
}

export function bucharestQuotaWindow(now = Date.now()): { day: string; resetAt: string } {
  const current = zonedParts(now);
  const nextCalendarDay = new Date(Date.UTC(current.year, current.month - 1, current.day + 1));
  const reset = localDateTimeToUtc({
    year: nextCalendarDay.getUTCFullYear(),
    month: nextCalendarDay.getUTCMonth() + 1,
    day: nextCalendarDay.getUTCDate(),
    hour: 0,
    minute: 0,
    second: 0,
  });
  return {
    day: `${String(current.year).padStart(4, '0')}-${String(current.month).padStart(2, '0')}-${String(current.day).padStart(2, '0')}`,
    resetAt: new Date(reset).toISOString(),
  };
}

function numeric(data: DocumentData | undefined, key: string): number {
  const value = data?.[key];
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
}

function stringArray(data: DocumentData | undefined, key: string): string[] {
  const value = data?.[key];
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

function timestampMillis(value: unknown): number | null {
  return value instanceof Timestamp ? value.toMillis() : null;
}

function secondaryDevicePrincipal(
  principalId: string,
  devicePrincipalId?: string,
): string | null {
  if (!devicePrincipalId
    || !isCommercialPrincipalId(devicePrincipalId)
    || !devicePrincipalId.startsWith('i_')
    || devicePrincipalId === principalId) {
    return null;
  }
  return devicePrincipalId;
}

export function buildCommercialAccess(args: {
  identity: CommercialIdentity;
  principalId: string;
  profile?: DocumentData;
  daily?: DocumentData;
  deviceDaily?: DocumentData;
  entitlement?: DocumentData;
  config: CommercialConfig;
  now: number;
  resetAt: string;
}): CommercialAccess {
  const expiresAtMs = timestampMillis(args.entitlement?.expiresAt);
  const paidTier = resolvePaidPlanTier(args.entitlement, args.config, args.now);
  const premiumActive = paidTier !== null;
  const tier: CommercialTier = premiumActive ? 'premium' : args.identity === 'google' ? 'free' : 'guest';
  const limit = paidTier === 'max'
    ? args.config.maxDailyLimit
    : paidTier === 'pro'
      ? args.config.premiumDailyLimit
      : args.config.freeDailyLimit;
  const primaryUsed = numeric(args.daily, 'requests');
  const deviceUsed = numeric(args.deviceDaily, 'requests');
  // Free tiers (both guest and signed-in) are bound to BOTH the account and
  // the persistent device counter so reinstalls, sign-outs, and account
  // switches on the same phone cannot reset or multiply the daily allowance.
  // Paid Pro/Max subscribers always receive their full account-bound limit.
  const used = tier === 'premium' ? primaryUsed : Math.max(primaryUsed, deviceUsed);
  const remaining = Math.max(0, limit - used);
  const deviceRecallVerified = args.profile?.deviceRecallClaimed === true;
  return {
    identity: args.identity,
    tier,
    limit,
    used,
    remaining,
    canAnalyze: remaining > 0,
    reason: remaining > 0 ? 'available' : 'daily_exhausted',
    resetAt: args.resetAt,
    purchaseUserId: args.principalId,
    allowances: {
      welcome: args.config.freeDailyLimit,
      freeDaily: args.config.freeDailyLimit,
      premiumDaily: args.config.premiumDailyLimit,
      maxDaily: args.config.maxDailyLimit,
    },
    premium: {
      active: premiumActive,
      tier: paidTier,
      productId: typeof args.entitlement?.productId === 'string' ? args.entitlement.productId : null,
      expiresAt: expiresAtMs === null ? null : new Date(expiresAtMs).toISOString(),
    },
    deviceRecall: {
      shouldVerify: false,
      verified: deviceRecallVerified,
    },
  };
}

function refsFor(
  db: Firestore,
  _userId: string,
  principalId: string,
  requestId: string,
  day: string,
  devicePrincipalId?: string,
) {
  const separateDevice = secondaryDevicePrincipal(principalId, devicePrincipalId);
  return {
    profile: db.collection('_commercialUsers').doc(principalId),
    daily: db.collection('_commercialUsage').doc(`${principalId}_${day}`),
    deviceDaily: separateDevice ? db.collection('_commercialUsage').doc(`${separateDevice}_${day}`) : null,
    devicePrincipalId: separateDevice,
    entitlement: db.collection('_commercialEntitlements').doc(principalId),
    reservation: db.collection('_commercialReservations').doc(`${principalId}_${requestId}`),
  };
}

/**
 * Commit one irreversible provider attempt before making a network call.
 * User allowance refunds never mutate this counter. The old `requests`
 * field counted refundable analyses, so its history cannot seed this budget.
 * A legacy day's document deliberately fails closed; the next quota day is
 * initialized normally. Deploy with traffic paused until old workers drain.
 */
export async function consumeProviderAttempt(
  db: Firestore,
  globalDailyLimit: number,
  now = Date.now(),
  userId?: string,
): Promise<void> {
  if (!Number.isInteger(globalDailyLimit) || globalDailyLimit < 1 || globalDailyLimit > MAX_GLOBAL_DAILY_LIMIT) {
    throw new HttpsError('failed-precondition', 'Limita serviciului nu este configurată corect.');
  }
  const { day } = bucharestQuotaWindow(now);
  const ref = db.collection('_commercialGlobal').doc(day);
  await db.runTransaction(async (transaction) => {
    if (userId !== undefined) await assertUserActive(transaction, db, userId);
    const snapshot = await transaction.get(ref);
    const data = snapshot.data();
    if (snapshot.exists && (data?.providerBudgetVersion !== 2
      || !Number.isSafeInteger(data.providerAttempts) || data.providerAttempts < 0)) {
      throw new HttpsError(
        'resource-exhausted',
        'Serviciul este într-o pauză de siguranță până la următoarea zi. Încearcă din nou mâine.',
        { commercialReason: 'service_capacity', budgetReason: 'legacy_or_invalid_counter' },
      );
    }
    const attempts = snapshot.exists ? data!.providerAttempts as number : 0;
    if (attempts >= globalDailyLimit) {
      throw new HttpsError(
        'resource-exhausted',
        'Profu’ a ajuns la limita totală de lucru pentru astăzi. Încearcă din nou mâine.',
        { commercialReason: 'service_capacity' },
      );
    }
    transaction.set(ref, {
      day,
      providerBudgetVersion: 2,
      providerAttempts: attempts + 1,
      updatedAt: FieldValue.serverTimestamp(),
      expiresAt: Timestamp.fromMillis(now + COUNTER_RETENTION_MS),
    }, { merge: true });
  });
}

export async function readCommercialAccessWithBindingCheck(
  db: Firestore,
  userId: string,
  principal: CommercialPrincipal,
  now = Date.now(),
  devicePrincipalId?: string,
): Promise<{ access: CommercialAccess; needsBinding: boolean }> {
  const config = await getCommercialConfig(db, now);
  const window = bucharestQuotaWindow(now);
  const refs = refsFor(db, userId, principal.principalId, '_status', window.day, devicePrincipalId);
  const installProfileRef = principal.identity === 'google' && refs.devicePrincipalId
    ? db.collection('_commercialUsers').doc(refs.devicePrincipalId)
    : null;
  const docRefs: DocumentReference[] = [refs.profile, refs.daily, refs.entitlement];
  const deviceDailyIndex = refs.deviceDaily ? docRefs.push(refs.deviceDaily) - 1 : -1;
  const installProfileIndex = installProfileRef ? docRefs.push(installProfileRef) - 1 : -1;
  const snapshots = await db.getAll(...docRefs);
  const profile = snapshots[0];
  const daily = snapshots[1];
  const entitlement = snapshots[2];
  const deviceDaily = deviceDailyIndex >= 0 ? snapshots[deviceDailyIndex] : null;
  const installProfile = installProfileIndex >= 0 ? snapshots[installProfileIndex] : null;

  let needsBinding = false;
  if (principal.identity === 'google' && refs.devicePrincipalId && installProfile) {
    const installUnchanged = installProfile.data()?.linkedAccountPrincipalId === principal.principalId
      && installProfile.data()?.linkedAccountUserId === userId
      && installProfile.data()?.welcomeLocked === undefined;
    const accountProfileReady = profile.exists
      && profile.data()?.userId === userId
      && profile.data()?.principalId === principal.principalId;
    needsBinding = !installUnchanged || !accountProfileReady;
  }

  return {
    access: buildCommercialAccess({
      identity: principal.identity,
      principalId: principal.principalId,
      profile: profile.data(),
      daily: daily.data(),
      deviceDaily: deviceDaily?.data(),
      entitlement: entitlement.data(),
      config,
      now,
      resetAt: window.resetAt,
    }),
    needsBinding,
  };
}

export async function readCommercialAccess(
  db: Firestore,
  userId: string,
  principal: CommercialPrincipal,
  now = Date.now(),
  devicePrincipalId?: string,
): Promise<CommercialAccess> {
  const { access } = await readCommercialAccessWithBindingCheck(db, userId, principal, now, devicePrincipalId);
  return access;
}

function quotaError(access: CommercialAccess): HttpsError {
  const limitLabel = access.limit >= 20 ? `${access.limit} de` : `${access.limit}`;
  return new HttpsError(
    'resource-exhausted',
    access.tier === 'premium'
      ? 'Ai ajuns la limita zilnică de astăzi. Acțiunile AI revin la miezul nopții.'
      : `Ai folosit cele ${limitLabel} acțiuni AI gratuite de astăzi. Revin la miezul nopții.`,
    { commercialReason: access.reason, access },
  );
}

export async function reserveAnalysisQuota(
  db: Firestore,
  userId: string,
  requestId: string,
  principal: CommercialPrincipal,
  now = Date.now(),
  devicePrincipalId?: string,
  options?: { allowExistingReserved?: boolean; leaseId?: string },
): Promise<CommercialAccess> {
  const config = await getCommercialConfig(db, now);
  const window = bucharestQuotaWindow(now);
  if (!isCommercialPrincipalId(principal.principalId)) {
    throw new HttpsError('internal', 'Identitatea comercială nu este validă.');
  }
  const refs = refsFor(db, userId, principal.principalId, requestId, window.day, devicePrincipalId);

  const sessionBindingRef = principal.identity === 'anonymous'
    ? db.collection('_commercialUsers').doc(`s_${userId}`)
    : null;

  return db.runTransaction(async (transaction) => {
    await assertUserActive(transaction, db, userId);
    const readRefs: DocumentReference[] = [refs.profile, refs.daily, refs.entitlement, refs.reservation];
    const deviceDailyIndex = refs.deviceDaily ? readRefs.push(refs.deviceDaily) - 1 : -1;
    const sessionBindingIndex = sessionBindingRef ? readRefs.push(sessionBindingRef) - 1 : -1;
    const snapshots = await transaction.getAll(...readRefs);
    const profileSnapshot = snapshots[0];
    const dailySnapshot = snapshots[1];
    const entitlementSnapshot = snapshots[2];
    const reservationSnapshot = snapshots[3];
    const deviceDailySnapshot = deviceDailyIndex >= 0 ? snapshots[deviceDailyIndex] : null;
    const sessionBindingSnapshot = sessionBindingIndex >= 0 ? snapshots[sessionBindingIndex] : null;

    if (sessionBindingRef && sessionBindingSnapshot?.exists) {
      const boundPrincipal = sessionBindingSnapshot.data()?.principalId;
      if (typeof boundPrincipal === 'string' && boundPrincipal !== principal.principalId) {
        throw new HttpsError('permission-denied', 'Identitatea sesiunii nu corespunde dispozitivului.');
      }
    }
    const profile = profileSnapshot.data();
    const daily = dailySnapshot.data();
    const deviceDaily = deviceDailySnapshot?.data();
    const entitlement = entitlementSnapshot.data();
    const reservation = reservationSnapshot.data() as ReservationData | undefined;
    if (reservation && reservation.userId !== userId) {
      throw new HttpsError('permission-denied', 'Cererea aparține altei sesiuni. Trimite o analiză nouă.');
    }
    const access = buildCommercialAccess({
      identity: principal.identity,
      principalId: principal.principalId,
      profile,
      daily,
      deviceDaily,
      entitlement,
      config,
      now,
      resetAt: window.resetAt,
    });

    if (reservation?.state === 'reserved') {
      if (options?.allowExistingReserved === false) {
        throw new HttpsError('aborted', 'Cererea este deja în curs de procesare.');
      }
      // A legitimate retry takes ownership of the existing quota lease. This
      // prevents stale-reservation recovery from refunding a retry that is
      // currently talking to the provider.
      transaction.update(refs.reservation, {
        ...(options?.leaseId ? { leaseId: options.leaseId } : {}),
        reservedAt: Timestamp.fromMillis(now),
        updatedAt: FieldValue.serverTimestamp(),
      });
      return access;
    }
    if (reservation?.state === 'consumed') {
      throw new HttpsError('failed-precondition', 'Această analiză a fost deja finalizată. Trimite o analiză nouă.');
    }

    const windowStartedAt = timestampMillis(profile?.burstWindowStartedAt) ?? 0;
    const inCurrentBurstWindow = now - windowStartedAt < BURST_WINDOW_MS;
    const burstRequests = inCurrentBurstWindow ? numeric(profile, 'burstRequests') : 0;
    if (inCurrentBurstWindow && burstRequests >= BURST_LIMIT) {
      throw new HttpsError(
        'resource-exhausted',
        'Ai trimis prea multe cereri prea repede. Așteaptă un minut și încearcă din nou.',
        { commercialReason: 'burst_limited' },
      );
    }
    if (!access.canAnalyze) throw quotaError(access);

    const scope: ReservationScope = 'daily';
    const expiresAt = Timestamp.fromMillis(now + COUNTER_RETENTION_MS);
    const profileWrite: DocumentData = {
      userId,
      principalId: principal.principalId,
      burstRequests: burstRequests + 1,
      burstWindowStartedAt: Timestamp.fromMillis(inCurrentBurstWindow ? windowStartedAt : now),
      updatedAt: FieldValue.serverTimestamp(),
      expiresAt: Timestamp.fromMillis(now + COMMERCIAL_PROFILE_RETENTION_MS),
    };

    const dailyUsed = numeric(daily, 'requests');
    const dailyIds = stringArray(daily, 'requestIds');
    const nextDailyUsed = dailyUsed + 1;
    const maxTrackedIds = Math.max(config.premiumDailyLimit, config.maxDailyLimit);
    const dailyWrite: DocumentData = {
      principalId: principal.principalId,
      day: window.day,
      requests: nextDailyUsed,
      requestIds: [...dailyIds.filter((value) => value !== requestId), requestId].slice(-maxTrackedIds),
      updatedAt: FieldValue.serverTimestamp(),
      expiresAt,
    };
    if (principal.identity === 'anonymous') {
      const guestIds = stringArray(daily, 'guestRequestIds');
      dailyWrite.guestRequestIds = [...guestIds.filter((value) => value !== requestId), requestId].slice(-maxTrackedIds);
    }
    transaction.set(refs.daily, dailyWrite, { merge: true });

    let nextDeviceUsed = nextDailyUsed;
    const trackDeviceCounter = Boolean(refs.deviceDaily && refs.devicePrincipalId && access.tier !== 'premium');
    if (trackDeviceCounter && refs.deviceDaily && refs.devicePrincipalId) {
      const deviceUsed = numeric(deviceDaily, 'requests');
      const deviceIds = stringArray(deviceDaily, 'requestIds');
      nextDeviceUsed = deviceUsed + 1;
      transaction.set(refs.deviceDaily, {
        principalId: refs.devicePrincipalId,
        day: window.day,
        requests: nextDeviceUsed,
        requestIds: [...deviceIds.filter((value) => value !== requestId), requestId].slice(-maxTrackedIds),
        hasNonGuestUsage: true,
        updatedAt: FieldValue.serverTimestamp(),
        expiresAt,
      }, { merge: true });
    }

    transaction.set(refs.profile, profileWrite, { merge: true });
    if (sessionBindingRef && !sessionBindingSnapshot?.exists) {
      transaction.set(sessionBindingRef, {
        userId,
        principalId: principal.principalId,
        updatedAt: FieldValue.serverTimestamp(),
        expiresAt: Timestamp.fromMillis(now + COMMERCIAL_PROFILE_RETENTION_MS),
      }, { merge: true });
    }
    transaction.set(refs.reservation, {
      userId,
      ...(options?.leaseId ? { leaseId: options.leaseId } : {}),
      requestId,
      principalId: principal.principalId,
      ...(trackDeviceCounter && refs.devicePrincipalId ? { devicePrincipalId: refs.devicePrincipalId } : {}),
      day: window.day,
      scope,
      tier: access.tier,
      budgetVersion: 2,
      state: 'reserved',
      reservedAt: Timestamp.fromMillis(now),
      updatedAt: FieldValue.serverTimestamp(),
      expiresAt,
    }, { merge: true });

    const nextUsed = access.tier === 'premium'
      ? nextDailyUsed
      : Math.max(nextDailyUsed, nextDeviceUsed);
    const nextRemaining = Math.max(0, access.limit - nextUsed);

    return {
      ...access,
      used: nextUsed,
      remaining: nextRemaining,
      canAnalyze: nextRemaining > 0,
      reason: nextRemaining > 0 ? 'available' : 'daily_exhausted',
    };
  });
}

function counterReference(
  db: Firestore,
  reservation: ReservationData,
): { ref: DocumentReference; requestsKey: string; requestIdsKey: string } | null {
  if (reservation.scope === 'welcome') {
    if (!isCommercialPrincipalId(reservation.principalId)) return null;
    return {
      ref: db.collection('_commercialUsers').doc(reservation.principalId),
      requestsKey: 'welcomeRequests',
      requestIdsKey: 'welcomeRequestIds',
    };
  }
  if (reservation.scope === 'daily' && typeof reservation.day === 'string') {
    if (!isCommercialPrincipalId(reservation.principalId)) return null;
    return {
      ref: db.collection('_commercialUsage').doc(`${reservation.principalId}_${reservation.day}`),
      requestsKey: 'requests',
      requestIdsKey: 'requestIds',
    };
  }
  return null;
}

function deviceCounterReference(
  db: Firestore,
  reservation: ReservationData,
): { ref: DocumentReference; requestsKey: string; requestIdsKey: string } | null {
  if (reservation.scope !== 'daily'
    || typeof reservation.day !== 'string'
    || !isCommercialPrincipalId(reservation.devicePrincipalId)
    || reservation.devicePrincipalId === reservation.principalId) {
    return null;
  }
  return {
    ref: db.collection('_commercialUsage').doc(`${reservation.devicePrincipalId}_${reservation.day}`),
    requestsKey: 'requests',
    requestIdsKey: 'requestIds',
  };
}

function applyCounterRefund(
  transaction: Transaction,
  counter: { ref: DocumentReference; requestsKey: string; requestIdsKey: string },
  data: DocumentData | undefined,
  requestId: string,
  reservation: ReservationData,
  countTowardsRefundCap = false,
): boolean {
  const ids = stringArray(data, counter.requestIdsKey);
  if (!ids.includes(requestId)) return false;
  const update: DocumentData = {
    [counter.requestsKey]: Math.max(0, numeric(data, counter.requestsKey) - 1),
    [counter.requestIdsKey]: ids.filter((value) => value !== requestId),
    ...(countTowardsRefundCap ? { refundedAttempts: numeric(data, 'refundedAttempts') + 1 } : {}),
    updatedAt: FieldValue.serverTimestamp(),
  };
  if (Array.isArray(data?.guestRequestIds)) {
    update.guestRequestIds = stringArray(data, 'guestRequestIds').filter((value) => value !== requestId);
  }
  if (reservation.scope === 'welcome' && data?.welcomeTodayDay === reservation.day) {
    update.welcomeTodayRequestIds = stringArray(data, 'welcomeTodayRequestIds').filter((value) => value !== requestId);
  }
  transaction.set(counter.ref, update, { merge: true });
  return true;
}

export async function settleAnalysisQuota(
  db: Firestore,
  principalId: string,
  requestId: string,
  charge: boolean,
  addResultWrites: (transaction: Transaction) => void,
  onlyIfReservedBefore?: number,
  beforeSettle?: (transaction: Transaction) => Promise<void>,
  ownership?: { expectedUserId?: string; expectedLeaseId?: string },
  options?: { countTowardsRefundCap?: boolean },
): Promise<boolean> {
  const reservationRef = db.collection('_commercialReservations').doc(`${principalId}_${requestId}`);
  return db.runTransaction(async (transaction) => {
    const reservationSnapshot = await transaction.get(reservationRef);
    const reservation = reservationSnapshot.data() as ReservationData | undefined;
    if (!reservationSnapshot.exists || !reservation) {
      throw new HttpsError('failed-precondition', 'Rezervarea pentru această analiză lipsește. Încearcă din nou.');
    }
    if (typeof reservation.userId !== 'string') {
      throw new HttpsError('failed-precondition', 'Identitatea rezervării pentru analiză lipsește.');
    }
    if (ownership?.expectedUserId !== undefined && reservation.userId !== ownership.expectedUserId) {
      throw new HttpsError('permission-denied', 'Rezervarea aparține altei sesiuni.');
    }
    if (ownership?.expectedLeaseId !== undefined && reservation.leaseId !== ownership.expectedLeaseId) {
      throw new HttpsError('aborted', 'Rezervarea aparține altei cereri active.');
    }
    await assertUserActive(transaction, db, reservation.userId);
    await beforeSettle?.(transaction);

    if (charge) {
      if (reservation.state === 'refunded') {
        throw new HttpsError('failed-precondition', 'Rezervarea pentru această analiză a expirat. Încearcă din nou.');
      }
      if (reservation.state !== 'reserved' && reservation.state !== 'consumed') {
        throw new HttpsError('internal', 'Rezervarea comercială are o stare invalidă.');
      }
      if (reservation.state === 'reserved') {
        transaction.update(reservationRef, {
          state: 'consumed',
          settledAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
      addResultWrites(transaction);
      return true;
    }

    if (reservation.state === 'reserved') {
      const reservedAt = timestampMillis(reservation.reservedAt);
      if (onlyIfReservedBefore !== undefined
        && (reservedAt === null || reservedAt > onlyIfReservedBefore)) {
        return false;
      }
      const counter = counterReference(db, reservation);
      if (!counter || typeof reservation.day !== 'string') {
        throw new HttpsError('internal', 'Rezervarea comercială nu este validă.');
      }
      const deviceCounter = deviceCounterReference(db, reservation);
      const globalRef = db.collection('_commercialGlobal').doc(reservation.day);
      const [counterSnapshot, deviceCounterSnapshot, globalSnapshot] = await Promise.all([
        transaction.get(counter.ref),
        deviceCounter ? transaction.get(deviceCounter.ref) : Promise.resolve(null),
        reservation.budgetVersion === 2 ? Promise.resolve(null) : transaction.get(globalRef),
      ]);
      const countTowardsRefundCap = options?.countTowardsRefundCap === true;
      const refundCapExceeded = countTowardsRefundCap && Math.max(
        numeric(counterSnapshot.data(), 'refundedAttempts'),
        numeric(deviceCounterSnapshot?.data(), 'refundedAttempts'),
      ) >= MAX_DAILY_REFUNDED_ATTEMPTS;
      if (refundCapExceeded) {
        transaction.update(reservationRef, {
          state: 'consumed',
          refundCapReached: true,
          settledAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
        addResultWrites(transaction);
        return false;
      }
      const refunded = applyCounterRefund(
        transaction,
        counter,
        counterSnapshot.data(),
        requestId,
        reservation,
        countTowardsRefundCap,
      );
      if (deviceCounter && deviceCounterSnapshot) {
        applyCounterRefund(
          transaction,
          deviceCounter,
          deviceCounterSnapshot.data(),
          requestId,
          reservation,
          countTowardsRefundCap,
        );
      }
      if (refunded && globalSnapshot?.exists) {
        transaction.update(globalRef, {
          requests: Math.max(0, numeric(globalSnapshot.data(), 'requests') - 1),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
      transaction.update(reservationRef, {
        state: 'refunded',
        settledAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
      addResultWrites(transaction);
      return refunded;
    }
    return false;
  });
}

export async function refundAnalysisQuota(
  db: Firestore,
  principalId: string,
  requestId: string,
  onlyIfReservedBefore?: number,
  beforeSettle?: (transaction: Transaction) => Promise<void>,
  ownership?: { expectedUserId?: string; expectedLeaseId?: string },
): Promise<boolean> {
  return settleAnalysisQuota(
    db,
    principalId,
    requestId,
    false,
    () => undefined,
    onlyIfReservedBefore,
    beforeSettle,
    ownership,
  );
}

function isAccountInactiveError(error: unknown): boolean {
  if (!(error instanceof HttpsError) || error.code !== 'failed-precondition') return false;
  const details = error.details;
  return Boolean(details && typeof details === 'object' && (details as { reason?: unknown }).reason === 'account-inactive');
}

/**
 * A killed process or provider timeout can strand a reserved allowance slot.
 * Recover only leases older than the full callable lifetime, and use the same
 * transactional refund path so concurrent retries cannot return it twice.
 */
export async function reconcileStaleAnalysisReservations(
  db: Firestore,
  principalId: string,
  now = Date.now(),
): Promise<number> {
  if (!isCommercialPrincipalId(principalId)) return 0;
  const staleBeforeMs = now - STALE_RESERVATION_RECOVERY_MS;
  const staleBefore = Timestamp.fromMillis(staleBeforeMs);
  const snapshot = await db.collection('_commercialReservations')
    .where('principalId', '==', principalId)
    .where('state', '==', 'reserved')
    .where('reservedAt', '<=', staleBefore)
    .orderBy('reservedAt', 'asc')
    .limit(20)
    .get();
  let refundedCount = 0;
  // Process sequentially to avoid write contention on the same-day usage doc
  // and isolate orphaned inactive-user records from blocking healthy slots.
  for (const document of snapshot.docs) {
    const requestId = document.data().requestId;
    if (typeof requestId !== 'string') continue;
    try {
      const refunded = await refundAnalysisQuota(db, principalId, requestId, staleBeforeMs);
      if (refunded) refundedCount += 1;
    } catch (error) {
      if (isAccountInactiveError(error)) {
        await db.runTransaction(async (transaction) => {
          const current = await transaction.get(document.ref);
          const data = current.data() as ReservationData | undefined;
          const reservedAt = timestampMillis(data?.reservedAt);
          if (data?.state === 'reserved' && reservedAt !== null && reservedAt <= staleBeforeMs) {
            transaction.update(document.ref, {
              state: 'abandoned',
              settledAt: FieldValue.serverTimestamp(),
              updatedAt: FieldValue.serverTimestamp(),
            });
          }
        }).catch(() => undefined);
      }
    }
  }
  return refundedCount;
}
