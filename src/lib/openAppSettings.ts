import { Capacitor } from '@capacitor/core';

/**
 * Opens this app's page in Android settings (App info → Notifications), so a customer who blocked
 * notifications can turn them back on.
 *
 * No dedicated plugin is installed. We reuse `openSettings()` of the already-bundled
 * @capacitor-mlkit/barcode-scanning plugin, which opens Settings.ACTION_APPLICATION_DETAILS_SETTINGS
 * for this package. Returns false on the web or when the plugin isn't in this build, so the caller
 * shows written steps instead.
 */
export async function openAppSettings(): Promise<boolean> {
  if (Capacitor.getPlatform() !== 'android' || !Capacitor.isPluginAvailable('BarcodeScanner')) return false;
  try {
    const { BarcodeScanner } = await import('@capacitor-mlkit/barcode-scanning');
    await BarcodeScanner.openSettings();
    return true;
  } catch (error) {
    console.warn('Could not open app settings', error);
    return false;
  }
}

/** Written fallback when the settings page can't be opened from the app. */
export const APP_SETTINGS_STEPS = 'افتح إعدادات الموبايل ← التطبيقات ← سوبر ماركو ← الإشعارات وفعّلها.';
