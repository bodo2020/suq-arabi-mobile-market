import { Capacitor } from '@capacitor/core';

export type NativeScan = { kind: 'code'; value: string } | { kind: 'cancelled' } | { kind: 'unavailable' };

/**
 * Android app: Google's own barcode scanner (ML Kit, via @capacitor-mlkit/barcode-scanning). Sharper than the
 * camera-in-the-page reader on wrinkled, small or poorly lit barcodes, zooms by itself, and needs no camera
 * permission (Google Play services runs the camera). 'unavailable' = website, no Play services, or Google's scanner
 * module still downloading: the caller then opens the in-page reader, so no phone is left without a scanner.
 */
export async function scanWithGoogle(): Promise<NativeScan> {
  if (Capacitor.getPlatform() !== 'android' || !Capacitor.isPluginAvailable('BarcodeScanner')) return { kind: 'unavailable' };
  let plugin: typeof import('@capacitor-mlkit/barcode-scanning');
  try {
    plugin = await import('@capacitor-mlkit/barcode-scanning');
    const { available } = await plugin.BarcodeScanner.isGoogleBarcodeScannerModuleAvailable();
    if (!available) {
      // First use on this phone: Google downloads its scanner in the background; ready next time.
      void plugin.BarcodeScanner.installGoogleBarcodeScannerModule().catch(() => undefined);
      return { kind: 'unavailable' };
    }
  } catch {
    return { kind: 'unavailable' };
  }
  const { BarcodeScanner, BarcodeFormat } = plugin;
  try {
    const { barcodes } = await BarcodeScanner.scan({
      formats: [BarcodeFormat.Ean13, BarcodeFormat.Ean8, BarcodeFormat.UpcA, BarcodeFormat.UpcE, BarcodeFormat.Code128, BarcodeFormat.Code39, BarcodeFormat.Itf, BarcodeFormat.QrCode],
    });
    const value = barcodes[0]?.rawValue?.trim();
    return value ? { kind: 'code', value } : { kind: 'cancelled' };
  } catch (error) {
    // Google's scanner was opened: whatever ends it is the shopper closing it, never a reason to open the old
    // reader afterwards. Only a missing module falls back.
    return /not available/i.test(error instanceof Error ? error.message : String(error)) ? { kind: 'unavailable' } : { kind: 'cancelled' };
  }
}
