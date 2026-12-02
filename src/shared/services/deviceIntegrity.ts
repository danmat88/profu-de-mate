import * as Crypto from 'expo-crypto';
import { Platform } from 'react-native';
import { withDeadline } from '../utils/latestTask';

const PLAY_INTEGRITY_PREPARE_TIMEOUT_MS = 10_000;
const PLAY_INTEGRITY_CHECK_TIMEOUT_MS = 15_000;

let preparation: Promise<void> | null = null;

function projectNumber(): string | null {
  const value = process.env.EXPO_PUBLIC_PLAY_INTEGRITY_PROJECT_NUMBER?.trim();
  return value && /^\d{6,20}$/.test(value) ? value : null;
}

export function preparePlayIntegrity(): Promise<void> {
  if (Platform.OS !== 'android') return Promise.resolve();
  const cloudProjectNumber = projectNumber();
  if (!cloudProjectNumber) return Promise.resolve();
  if (!preparation) {
    preparation = withDeadline(
      import('@expo/app-integrity').then((integrity) => integrity.prepareIntegrityTokenProviderAsync(cloudProjectNumber)),
      PLAY_INTEGRITY_PREPARE_TIMEOUT_MS,
      'Pregătirea Play Integrity a expirat.',
    ).catch((error) => {
      preparation = null;
      throw error;
    });
  }
  return preparation;
}

export async function createWelcomeIntegrityProof(userId: string, requestId: string): Promise<{
  integrityToken: string;
  requestHash: string;
}> {
  if (Platform.OS !== 'android' || !projectNumber()) {
    throw new Error('Play Integrity nu este configurat pentru acest build.');
  }
  const [, requestHash, integrity] = await Promise.all([
    preparePlayIntegrity(),
    Crypto.digestStringAsync(
      Crypto.CryptoDigestAlgorithm.SHA256,
      `${userId}:${requestId}:welcome`,
      { encoding: Crypto.CryptoEncoding.HEX },
    ),
    import('@expo/app-integrity'),
  ]);
  const integrityToken = await withDeadline(
    integrity.requestIntegrityCheckAsync(requestHash),
    PLAY_INTEGRITY_CHECK_TIMEOUT_MS,
    'Verificarea Play Integrity a expirat.',
  );
  return { integrityToken, requestHash };
}
