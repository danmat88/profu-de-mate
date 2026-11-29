import { Camera } from 'expo-camera';
import type { PermissionResponse } from 'expo';

let cachedPermission: PermissionResponse | null = null;

export function getCachedCameraPermission(): PermissionResponse | null {
  return cachedPermission;
}

export function setCachedCameraPermission(next: PermissionResponse | null): void {
  if (next) cachedPermission = next;
}

/**
 * Pure read-only permission status check (never triggers an OS prompt) so
 * CaptureScreen already knows on Frame 0 whether to render the scanner or the
 * "Activează camera" prompt without flashing the wrong layout.
 */
export async function warmCameraPermissionCache(): Promise<PermissionResponse | null> {
  try {
    const status = await Camera.getCameraPermissionsAsync();
    cachedPermission = status;
    return status;
  } catch {
    return cachedPermission;
  }
}
