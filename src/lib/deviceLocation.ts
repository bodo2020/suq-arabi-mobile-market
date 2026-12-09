import { Capacitor } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';

export type DeviceLocation = { lat: number; lng: number; accuracy: number | null };
export type LocationFailure = 'denied' | 'off' | 'timeout' | 'unsupported' | 'error';

export class LocationError extends Error {
  constructor(public readonly kind: LocationFailure, message?: string) {
    super(message || kind);
  }
}

const OPTIONS = { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 };

function nativeFailure(error: unknown): LocationFailure {
  const code = String((error as { code?: string })?.code || '');
  const message = String((error as { message?: string })?.message || '').toLowerCase();
  if (code.endsWith('0003') || message.includes('denied') && message.includes('permission')) return 'denied';
  // 0007: location services off · 0009: user declined the "turn on location" dialog.
  if (code.endsWith('0007') || code.endsWith('0009') || code.endsWith('0016') || message.includes('not enabled') || message.includes('disabled')) return 'off';
  if (code.endsWith('0010') || message.includes('timeout') || message.includes('in time')) return 'timeout';
  return 'error';
}

/**
 * Current device position. In the Android app this asks for the location
 * permission when needed and, if GPS is switched off, shows Android's own
 * "turn on device location" dialog. In the browser it uses the standard
 * prompt. Failures are reported as a LocationError with a simple kind.
 */
export async function getDeviceLocation(): Promise<DeviceLocation> {
  if (Capacitor.isNativePlatform()) {
    try {
      const position = await Geolocation.getCurrentPosition(OPTIONS);
      return { lat: position.coords.latitude, lng: position.coords.longitude, accuracy: position.coords.accuracy ?? null };
    } catch (error) {
      throw new LocationError(nativeFailure(error), (error as Error)?.message);
    }
  }

  if (typeof navigator === 'undefined' || !navigator.geolocation) throw new LocationError('unsupported');
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      position => resolve({ lat: position.coords.latitude, lng: position.coords.longitude, accuracy: position.coords.accuracy ?? null }),
      reason => reject(new LocationError(
        reason.code === reason.PERMISSION_DENIED ? 'denied' : reason.code === reason.TIMEOUT ? 'timeout' : 'off',
        reason.message,
      )),
      OPTIONS,
    );
  });
}

export const isNativeApp = () => Capacitor.isNativePlatform();

/**
 * Keeps reading the position for a few seconds after the first fix, reporting each
 * reading that is more accurate than the last, until it is good enough (≤ targetMeters)
 * or `maxMs` passes. A first GPS fix is often 50–200 m off; a few seconds later it is
 * usually within 10–20 m. Returns a stop function.
 */
export function refineDeviceLocation(
  onBetter: (point: DeviceLocation) => void,
  { startAccuracy = Infinity, targetMeters = 20, maxMs = 12000 } = {},
): () => void {
  let best = startAccuracy ?? Infinity;
  let stopped = false;
  let stopWatch: () => void = () => undefined;
  const timer = setTimeout(() => stop(), maxMs);
  const stop = () => {
    if (stopped) return;
    stopped = true;
    clearTimeout(timer);
    stopWatch();
  };
  const report = (lat: number, lng: number, accuracy: number | null) => {
    if (stopped || accuracy == null || accuracy >= best) return;
    best = accuracy;
    onBetter({ lat, lng, accuracy });
    if (accuracy <= targetMeters) stop();
  };
  const watchOptions = { enableHighAccuracy: true, timeout: maxMs, maximumAge: 0 };

  if (best <= targetMeters) { stop(); return stop; }

  if (Capacitor.isNativePlatform()) {
    void Geolocation.watchPosition(watchOptions, (position, error) => {
      if (error) return; // a missed reading is fine: keep listening until maxMs
      if (position) report(position.coords.latitude, position.coords.longitude, position.coords.accuracy ?? null);
    }).then(id => {
      if (stopped) void Geolocation.clearWatch({ id });
      else stopWatch = () => void Geolocation.clearWatch({ id });
    }).catch(() => stop());
  } else if (typeof navigator !== 'undefined' && navigator.geolocation) {
    const id = navigator.geolocation.watchPosition(
      position => report(position.coords.latitude, position.coords.longitude, position.coords.accuracy ?? null),
      () => undefined, // a missed reading is fine: keep listening until maxMs
      watchOptions,
    );
    stopWatch = () => navigator.geolocation.clearWatch(id);
  } else {
    stop();
  }
  return stop;
}
