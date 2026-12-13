import { supabase } from '@/lib/supabase';

/**
 * Customer notification center (server: Notification Center v2).
 *
 * New RPCs from the notifications rebuild (`get_my_notification_center_v3`, `get_my_unread_count_v1`,
 * `get_my_notification_v1`, `record_notification_interaction_v1`, `get/set_my_notification_topics_v1`)
 * may not be on the server yet. Every call to one of them falls back to the v2 calls (or does nothing)
 * when PostgREST answers PGRST202 (function not found), so this app works before and after the SQL ships.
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

export type CustomerNotificationItemV2 = {
  id: string;
  event_key: string;
  category: string;
  severity: 'critical' | 'high' | 'normal' | 'info';
  title: string;
  body: string;
  source_kind: string;
  source_id: string | null;
  action_url: string | null;
  action_label: string | null;
  eligible_channels: string[];
  seen_at: string | null;
  read_at: string | null;
  created_at: string;
  updated_at: string;
  metadata: Record<string, unknown>;
};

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

const SEVERITIES = ['critical', 'high', 'normal', 'info'] as const;

function itemFrom(value: unknown): CustomerNotificationItemV2 {
  const raw = asObject(value);
  const severity = SEVERITIES.find(entry => entry === raw.severity) || 'normal';
  return {
    id: str(raw.id),
    event_key: str(raw.event_key),
    category: str(raw.category, 'customers') || 'customers',
    severity,
    title: str(raw.title) || 'إشعار جديد',
    body: str(raw.body),
    source_kind: str(raw.source_kind),
    source_id: strOrNull(raw.source_id),
    action_url: strOrNull(raw.action_url),
    action_label: strOrNull(raw.action_label),
    eligible_channels: Array.isArray(raw.eligible_channels) ? raw.eligible_channels.map(String) : ['in_app'],
    seen_at: strOrNull(raw.seen_at),
    read_at: strOrNull(raw.read_at),
    created_at: str(raw.created_at),
    updated_at: str(raw.updated_at) || str(raw.created_at),
    metadata: asObject(raw.metadata),
  };
}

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
  /** created_at of the oldest item, to ask for the next page; null when there is nothing older. */
  nextBefore: string | null;
  source: 'v3' | 'v2';
};

const byNewest = (a: CustomerNotificationItemV2, b: CustomerNotificationItemV2) =>
  new Date(b.created_at).getTime() - new Date(a.created_at).getTime();

/**
 * One inbox page, newest first. `before` = created_at of the last item already shown.
 * v3 contract expected: `get_my_notification_center_v3(p_before timestamptz, p_limit int)` → `{ items, summary?, has_more? }`.
 * Fallback: v2 (up to 250 rows) paged on the device.
 */
export async function fetchNotificationPage(before: string | null, limit = INBOX_PAGE_SIZE): Promise<NotificationPage> {
  if (!before) await syncCenter();

  const v3 = await optionalRpc('get_my_notification_center_v3', { p_before: before, p_limit: limit });
  if (!v3.missing) {
    const raw = asObject(v3.data);
    const items = (Array.isArray(raw.items) ? raw.items.map(itemFrom) : []).sort(byNewest);
    const hasMore = typeof raw.has_more === 'boolean' ? raw.has_more : items.length >= limit;
    return {
      items,
      unread: raw.summary ? summaryFrom(raw.summary).unread : null,
      nextBefore: hasMore && items.length ? items[items.length - 1].created_at : null,
      source: 'v3',
    };
  }

  const center = await fetchCenterV2('all', V2_MAX_LIMIT);
  const beforeTime = before ? new Date(before).getTime() : Number.POSITIVE_INFINITY;
  const older = center.items
    .filter(item => new Date(item.created_at).getTime() < beforeTime)
    .sort(byNewest);
  const items = older.slice(0, limit);
  return {
    items,
    unread: center.summary.unread,
    nextBefore: older.length > limit ? items[items.length - 1].created_at : null,
    source: 'v2',
  };
}

/** Unread badge: `get_my_unread_count_v1()` → number, else the v2 summary (1 row, no sync). */
export async function fetchUnreadCount(): Promise<number> {
  const v1 = await optionalRpc('get_my_unread_count_v1');
  if (!v1.missing) {
    if (typeof v1.data === 'number') return v1.data;
    const raw = asObject(v1.data);
    return Number(raw.unread ?? raw.count ?? 0);
  }
  const center = await fetchCenterV2('unread', 1);
  return center.summary.unread;
}

/** One notification for the in-app toast: `get_my_notification_v1(id)`, else the newest unread v2 rows. */
export async function fetchCustomerNotificationById(notificationId: string): Promise<CustomerNotificationItemV2 | null> {
  const v1 = await optionalRpc('get_my_notification_v1', { p_notification_id: notificationId });
  if (!v1.missing) {
    const raw = asObject(v1.data);
    return raw.id ? itemFrom(raw) : null;
  }
  const center = await fetchCenterV2('unread', 20);
  return center.items.find(entry => entry.id === notificationId) || null;
}

export type NotificationInteraction = 'seen' | 'open' | 'action';
export type NotificationInteractionSource = 'push' | 'inbox' | 'toast';

/** Open/seen/action tracking. Silent no-op while the RPC is not on the server. Never throws. */
export async function recordNotificationInteraction(
  notificationId: string,
  kind: NotificationInteraction,
  source: NotificationInteractionSource,
): Promise<void> {
  try {
    await optionalRpc('record_notification_interaction_v1', {
      p_notification_id: notificationId,
      p_kind: kind,
      p_source: source,
    });
  } catch (error) {
    console.warn('Notification interaction not recorded', error);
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
 * Per-topic switches that the v2 preferences row doesn't have (cart reminders, back in stock, news).
 * Expected contract (phase-1 SQL, not on the server yet):
 *   get_my_notification_topics_v1() → { cart_reminders: bool, back_in_stock: bool, news: bool }
 *   set_my_notification_topics_v1(p_topic text, p_enabled bool, p_source text) → same object
 * null = not available on this server; the screen then shows those rows as not ready yet.
 */
export type NotificationTopic = 'cart_reminders' | 'back_in_stock' | 'news';
export type NotificationTopics = Record<NotificationTopic, boolean>;

function topicsFrom(value: unknown): NotificationTopics {
  const raw = asObject(value);
  return {
    cart_reminders: raw.cart_reminders === true,
    back_in_stock: raw.back_in_stock !== false,
    news: raw.news === true,
  };
}

export async function getMyNotificationTopics(): Promise<NotificationTopics | null> {
  const result = await optionalRpc('get_my_notification_topics_v1');
  return result.missing ? null : topicsFrom(result.data);
}

export async function setMyNotificationTopic(topic: NotificationTopic, enabled: boolean): Promise<NotificationTopics | null> {
  const result = await optionalRpc('set_my_notification_topics_v1', {
    p_topic: topic,
    p_enabled: enabled,
    p_source: 'customer_app_preferences',
  });
  return result.missing ? null : topicsFrom(result.data);
}
