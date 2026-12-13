/**
 * Push taps are queued on the device and handled once auth is known. A tap that cold-starts the app
 * arrives before the session is restored; the queue lets us still record the open and navigate.
 * Pure apart from the injected storage, so the node test script can run it.
 */
export type PushTap = { notificationId: string | null; actionUrl: string | null; at: number };

export type KeyValueStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export const PUSH_TAP_QUEUE_KEY = 'supermarko.push.taps.v1';
const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const MAX_ITEMS = 10;

function read(store: KeyValueStore): PushTap[] {
  try {
    const raw = store.getItem(PUSH_TAP_QUEUE_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter(entry => entry && Number.isFinite(entry.at)) : [];
  } catch {
    return [];
  }
}

export function enqueuePushTap(store: KeyValueStore, tap: PushTap): void {
  try {
    const list = [...read(store), tap].slice(-MAX_ITEMS);
    store.setItem(PUSH_TAP_QUEUE_KEY, JSON.stringify(list));
  } catch {
    // storage unavailable: the in-memory caller still navigates
  }
}

/** Returns queued taps that are still fresh and clears the queue. */
export function takePushTaps(store: KeyValueStore, now = Date.now()): PushTap[] {
  const list = read(store);
  try {
    store.removeItem(PUSH_TAP_QUEUE_KEY);
  } catch {
    // ignore
  }
  return list.filter(tap => now - tap.at <= MAX_AGE_MS);
}

/** Only in-app paths, same rule as before (`/…`, never `//host`). */
export function safeActionUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  return value.startsWith('/') && !value.startsWith('//') ? value : null;
}

/** The notification id the push worker puts in the FCM data payload. */
export function notificationIdFromData(data: Record<string, unknown> | undefined | null): string | null {
  const raw = data?.notification_id ?? data?.notificationId ?? data?.event_id;
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  return /^[0-9a-f-]{32,36}$/i.test(value) ? value : null;
}
