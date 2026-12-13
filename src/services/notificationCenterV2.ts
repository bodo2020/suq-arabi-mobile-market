import { supabase } from '@/lib/supabase';
import {
  centerV3Args,
  notificationItemFrom,
  parseCenterV3,
  parseUnreadCountV1,
  interactionArgs,
  setTopicsArgs,
  topicsFromV1,
  topicsFromV2,
  type CustomerNotificationItemV2,
  type InboxCursor,
  type NotificationInteraction,
  type NotificationInteractionSource,
  type NotificationTopicsState,
  type TopicsChange,
  type TopicsSource,
} from '@/features/notifications/contract';

export type {
  CustomerNotificationItemV2,
  InboxCursor,
  NotificationInteraction,
  NotificationInteractionSource,
  NotificationTopicsState,
  TopicsChange,
  TopicsSource,
};

/**
 * Customer notification center. Calls follow build/CONTRACT.md §D exactly (argument names matter
 * for PostgREST): `get_my_notification_center_v3`, `get_my_unread_count_v1`,
 * `record_notification_interaction_v1`, `record_notifications_seen_v1`,
 * `get/set_my_notification_topics_v1`. Until that SQL is applied, each call falls back to the v2
 * calls (or does nothing) when PostgREST answers PGRST202 (function not found).
 */
type RpcError = { code?: string; message?: string; details?: string; hint?: string };
type RpcResult = { data: unknown; error: RpcError | null };
type Rpc = (name: string, args?: Record<string, unknown>) => PromiseLike<RpcResult>;
const rpc = supabase.rpc.bind(supabase) as unknown as Rpc;

type Json = Record<string, unknown>;
const asObject = (value: unknown): Json => (value && typeof value === 'object' && !Array.isArray(value) ? value as Json : {});
const str = (value: unknown, fallback = '') => (typeof value === 'string' ? value : fallback);
const strOrNull = (value: unknown) => (typeof value === 'string' && value ? value : null);

/** PostgREST "function not found" (missing RPC, or the server has a different signature). */
export function isMissingRpc(error: RpcError | null | undefined): boolean {
  if (!error) return false;
  if (error.code === 'PGRST202' || error.code === '42883') return true;
  return /could not find the function|function .* does not exist/i.test(String(error.message || ''));
}

/** Remember missing RPCs for this app session so we don't ask the server again on every refresh. */
const missingRpcs = new Set<string>();

async function optionalRpc(name: string, args?: Record<string, unknown>): Promise<{ missing: boolean; data: unknown }> {
  if (missingRpcs.has(name)) return { missing: true, data: null };
  const { data, error } = await rpc(name, args);
  if (isMissingRpc(error)) {
    missingRpcs.add(name);
    return { missing: true, data: null };
  }
  if (error) throw error;
  return { missing: false, data };
}

export type CustomerNotificationFilterV2 = 'all' | 'unread';

export type CustomerNotificationCenterV2 = {
  summary: { total: number; unread: number; today: number };
  items: CustomerNotificationItemV2[];
};

export type CustomerNotificationPreferencesV2 = {
  push_enabled: boolean;
  marketing_enabled: boolean;
  quiet_hours_enabled: boolean;
  quiet_hours_start: string;
  quiet_hours_end: string;
  timezone: string;
};

const itemFrom = notificationItemFrom;

function summaryFrom(value: unknown) {
  const raw = asObject(value);
  return {
    total: Number(raw.total || 0),
    unread: Number(raw.unread || 0),
    today: Number(raw.today || 0),
  };
}

/** Copies legacy `customer_notifications` rows into the center (server-side, idempotent). */
async function syncCenter() {
  const { error } = await rpc('sync_my_notification_center_v2', { p_branch_id: null });
  if (error) throw error;
}

async function fetchCenterV2(filter: CustomerNotificationFilterV2, limit: number): Promise<CustomerNotificationCenterV2> {
  const { data, error } = await rpc('get_my_notification_center_v2', {
    p_branch_id: null,
    p_filter: filter,
    p_category: null,
    p_limit: limit,
  });
  if (error) throw error;
  const raw = asObject(data);
  return {
    summary: summaryFrom(raw.summary),
    items: Array.isArray(raw.items) ? raw.items.map(itemFrom) : [],
  };
}

/** Kept for callers outside the inbox: sync + one v2 page. */
export async function fetchCustomerNotificationCenterV2(filter: CustomerNotificationFilterV2 = 'all'): Promise<CustomerNotificationCenterV2> {
  await syncCenter();
  return fetchCenterV2(filter, 150);
}

export const INBOX_PAGE_SIZE = 30;
/** v2 returns at most 250 rows; without v3 that is the deepest «اعرض الأقدم» can go. */
const V2_MAX_LIMIT = 250;

export type NotificationPage = {
  items: CustomerNotificationItemV2[];
  unread: number | null;
  /** Keyset cursor for the next page (v3 `next_cursor`); null when there is nothing older. */
  nextCursor: InboxCursor | null;
  source: 'v3' | 'v2';
};

const byNewest = (a: CustomerNotificationItemV2, b: CustomerNotificationItemV2) =>
  new Date(b.created_at).getTime() - new Date(a.created_at).getTime() || (a.id < b.id ? 1 : -1);

/**
 * One inbox page, newest first.
 * v3: `get_my_notification_center_v3(p_branch_id, p_category, p_filter, p_before, p_before_id, p_limit)`
 *     → `{ items, unread, next_cursor:{before,before_id}|null }`.
 * Fallback: v2 (up to 250 rows) paged on the device; `category` is then applied by the caller's chip filter.
 */
export async function fetchNotificationPage(input: {
  cursor: InboxCursor | null;
  category?: string | null;
  filter?: CustomerNotificationFilterV2;
  limit?: number;
}): Promise<NotificationPage> {
  const limit = input.limit ?? INBOX_PAGE_SIZE;
  if (!input.cursor) await syncCenter();

  const v3 = await optionalRpc('get_my_notification_center_v3', centerV3Args({
    category: input.category ?? null,
    filter: input.filter ?? 'all',
    cursor: input.cursor,
    limit,
  }));
  if (!v3.missing) {
    const page = parseCenterV3(v3.data);
    return { items: page.items, unread: page.unread, nextCursor: page.nextCursor, source: 'v3' };
  }

  const center = await fetchCenterV2(input.filter ?? 'all', V2_MAX_LIMIT);
  const beforeTime = input.cursor ? new Date(input.cursor.before).getTime() : Number.POSITIVE_INFINITY;
  const older = center.items
    .filter(item => new Date(item.created_at).getTime() < beforeTime)
    .sort(byNewest);
  const items = older.slice(0, limit);
  const last = items[items.length - 1];
  return {
    items,
    unread: center.summary.unread,
    nextCursor: older.length > limit && last ? { before: last.created_at, before_id: last.id } : null,
    source: 'v2',
  };
}

/** Unread badge: `get_my_unread_count_v1(p_branch_id)` → `{ unread }`, else the v2 summary (1 row, no sync). */
export async function fetchUnreadCount(): Promise<number> {
  const v1 = await optionalRpc('get_my_unread_count_v1', { p_branch_id: null });
  if (!v1.missing) return parseUnreadCountV1(v1.data);
  const center = await fetchCenterV2('unread', 1);
  return center.summary.unread;
}

/**
 * One notification for the in-app toast. The contract has no single-item RPC, so this reads the
 * newest unread page (v3, else v2) and picks the id.
 */
export async function fetchCustomerNotificationById(notificationId: string): Promise<CustomerNotificationItemV2 | null> {
  const v3 = await optionalRpc('get_my_notification_center_v3', centerV3Args({ filter: 'unread', limit: 20 }));
  if (!v3.missing) return parseCenterV3(v3.data).items.find(entry => entry.id === notificationId) || null;
  const center = await fetchCenterV2('unread', 20);
  return center.items.find(entry => entry.id === notificationId) || null;
}

/** Open/seen/action tracking (`record_notification_interaction_v1`). Silent no-op while missing. Never throws. */
export async function recordNotificationInteraction(
  notificationId: string,
  kind: NotificationInteraction,
  source: NotificationInteractionSource,
): Promise<void> {
  try {
    await optionalRpc('record_notification_interaction_v1', interactionArgs(notificationId, kind, source));
  } catch (error) {
    console.warn('Notification interaction not recorded', error);
  }
}

/** Batch «seen» for items scrolled into view (`record_notifications_seen_v1`, ≤200 ids). Silent no-op while missing. */
export async function recordNotificationsSeen(notificationIds: string[]): Promise<void> {
  if (!notificationIds.length) return;
  try {
    await optionalRpc('record_notifications_seen_v1', { p_notification_ids: notificationIds });
  } catch (error) {
    console.warn('Notifications not marked seen', error);
  }
}

export async function markCustomerNotificationReadV2(notificationId: string) {
  const { data, error } = await rpc('mark_notification_read_v2', { p_notification_id: notificationId });
  if (error) throw error;
  return Boolean(data);
}

/** Tap on a push, the inbox or a toast: mark read (v2, always there) and record the open (v1, if there). */
export async function markNotificationOpened(notificationId: string, source: NotificationInteractionSource): Promise<void> {
  await Promise.all([
    markCustomerNotificationReadV2(notificationId).catch(error => console.warn('Notification not marked read', error)),
    recordNotificationInteraction(notificationId, 'open', source),
  ]);
}

export async function markAllCustomerNotificationsReadV2() {
  const { data, error } = await rpc('mark_all_notifications_read_v2', { p_branch_id: null });
  if (error) throw error;
  return Number(data || 0);
}

export async function getCustomerNotificationPreferencesV2(): Promise<CustomerNotificationPreferencesV2> {
  const { data, error } = await rpc('get_my_notification_preferences_v2');
  if (error) throw error;
  const raw = asObject(data);
  return {
    push_enabled: raw.push_enabled !== false,
    marketing_enabled: Boolean(raw.marketing_enabled),
    quiet_hours_enabled: raw.quiet_hours_enabled !== false,
    quiet_hours_start: str(raw.quiet_hours_start, '00:00:00') || '00:00:00',
    quiet_hours_end: str(raw.quiet_hours_end, '08:00:00') || '08:00:00',
    timezone: str(raw.timezone, 'Africa/Cairo') || 'Africa/Cairo',
  };
}

export async function setCustomerNotificationPreferencesV2(
  input: Partial<Pick<CustomerNotificationPreferencesV2, 'push_enabled' | 'marketing_enabled' | 'quiet_hours_enabled'>>,
): Promise<CustomerNotificationPreferencesV2> {
  const { error } = await rpc('set_my_notification_preferences_v2', {
    p_in_app_enabled: null,
    p_push_enabled: input.push_enabled ?? null,
    p_whatsapp_transactional_enabled: null,
    p_whatsapp_marketing_opt_in: null,
    p_whatsapp_marketing_opt_in_source: null,
    p_email_enabled: null,
    p_marketing_enabled: input.marketing_enabled ?? null,
    p_quiet_hours_enabled: input.quiet_hours_enabled ?? null,
    p_quiet_hours_start: null,
    p_quiet_hours_end: null,
  });
  if (error) throw error;
  return getCustomerNotificationPreferencesV2();
}

/**
 * Preference center topics.
 *   get_my_notification_topics_v1() → topics
 *   set_my_notification_topics_v1(p_offers, p_cart_reminders, p_push_enabled, p_source, p_consent_text_version) → topics
 * Fallback while missing: v2 preferences (push + offers); cart reminders are then not switchable (null).
 */
export async function getMyNotificationTopics(): Promise<NotificationTopicsState> {
  const v1 = await optionalRpc('get_my_notification_topics_v1');
  if (!v1.missing) return topicsFromV1(v1.data);
  const { data, error } = await rpc('get_my_notification_preferences_v2');
  if (error) throw error;
  return topicsFromV2(data);
}

export async function setMyNotificationTopics(change: TopicsChange, source: TopicsSource): Promise<NotificationTopicsState> {
  const v1 = await optionalRpc('set_my_notification_topics_v1', setTopicsArgs(change, source));
  if (!v1.missing) return topicsFromV1(v1.data);
  if (change.cart_reminders !== undefined) throw new Error('TOPICS_NOT_AVAILABLE');
  await setCustomerNotificationPreferencesV2({
    push_enabled: change.push_enabled,
    marketing_enabled: change.offers,
  });
  return getMyNotificationTopics();
}
