/**
 * Customer-app side of the notifications v4 RPC contract (build/CONTRACT.md §D).
 * Pure: argument builders and response parsers only, no Supabase import, so the node test
 * script (`npm run test:notifications`) can check them against the documented shapes.
 */

type Json = Record<string, unknown>;
const asObject = (value: unknown): Json => (value && typeof value === 'object' && !Array.isArray(value) ? value as Json : {});
const str = (value: unknown, fallback = '') => (typeof value === 'string' ? value : fallback);
const strOrNull = (value: unknown) => (typeof value === 'string' && value ? value : null);
const num = (value: unknown, fallback: number) => (Number.isFinite(Number(value)) && value !== null && value !== '' ? Number(value) : fallback);

/* ------------------------------------------------------------------------------------------------
 * Routes
 * ---------------------------------------------------------------------------------------------- */

/** The preference center. `/notifications/settings` (first-order thanks default action_url) is an alias. */
export const NOTIFICATION_SETTINGS_PATH = '/account/notifications';
export const NOTIFICATION_SETTINGS_ALIASES: ReadonlyArray<string> = ['/notifications/settings'];

/** Maps alias paths (with any query/hash kept) onto the primary settings route. */
export function normalizeNotificationPath(path: string): string {
  const match = /^([^?#]*)(.*)$/.exec(path);
  const pathname = (match?.[1] || '').replace(/\/+$/, '') || '/';
  const rest = match?.[2] || '';
  return NOTIFICATION_SETTINGS_ALIASES.includes(pathname) ? `${NOTIFICATION_SETTINGS_PATH}${rest}` : path;
}

/* ------------------------------------------------------------------------------------------------
 * Inbox items (v2 and v3 share the item shape; v3 adds expiry, image and campaign keys)
 * ---------------------------------------------------------------------------------------------- */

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
  image_url: string | null;
  campaign_id: string | null;
  eligible_channels: string[];
  seen_at: string | null;
  read_at: string | null;
  actioned_at: string | null;
  expires_at: string | null;
  expired: boolean;
  created_at: string;
  updated_at: string;
  metadata: Record<string, unknown>;
};

const SEVERITIES = ['critical', 'high', 'normal', 'info'] as const;

export function notificationItemFrom(value: unknown): CustomerNotificationItemV2 {
  const raw = asObject(value);
  const metadata = asObject(raw.metadata);
  const severity = SEVERITIES.find(entry => entry === raw.severity) || 'normal';
  const expiresAt = strOrNull(raw.expires_at);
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
    image_url: strOrNull(raw.image_url) || strOrNull(metadata.image_url),
    campaign_id: strOrNull(raw.campaign_id) || strOrNull(metadata.campaign_id),
    eligible_channels: Array.isArray(raw.eligible_channels) ? raw.eligible_channels.map(String) : ['in_app'],
    seen_at: strOrNull(raw.seen_at),
    read_at: strOrNull(raw.read_at),
    actioned_at: strOrNull(raw.actioned_at),
    expires_at: expiresAt,
    expired: raw.expired === true,
    created_at: str(raw.created_at),
    updated_at: str(raw.updated_at) || str(raw.created_at),
    metadata,
  };
}

export type InboxCursor = { before: string; before_id: string | null };
export type InboxFilter = 'all' | 'unread';

/** Chip → server category. «طلباتي» has no single category, so it asks for everything and filters on the device. */
export function chipCategory(chip: 'all' | 'mine' | 'offers'): string | null {
  return chip === 'offers' ? 'marketing' : null;
}

/** Arguments for `get_my_notification_center_v3` (names must match the SQL for PostgREST). */
export function centerV3Args(input: {
  category?: string | null;
  filter?: InboxFilter;
  cursor?: InboxCursor | null;
  limit?: number;
}) {
  return {
    p_branch_id: null,
    p_category: input.category ?? null,
    p_filter: input.filter ?? 'all',
    p_before: input.cursor?.before ?? null,
    p_before_id: input.cursor?.before_id ?? null,
    p_limit: Math.min(100, Math.max(1, Math.floor(input.limit ?? 30))),
  };
}

export type CenterV3Page = { items: CustomerNotificationItemV2[]; unread: number | null; nextCursor: InboxCursor | null };

/** `{ version:3, items, unread, next_cursor:{before,before_id}|null }` */
export function parseCenterV3(value: unknown): CenterV3Page {
  const raw = asObject(value);
  const cursor = asObject(raw.next_cursor);
  const before = strOrNull(cursor.before);
  return {
    items: Array.isArray(raw.items) ? raw.items.map(notificationItemFrom) : [],
    unread: raw.unread === undefined || raw.unread === null ? null : num(raw.unread, 0),
    nextCursor: raw.next_cursor && before ? { before, before_id: strOrNull(cursor.before_id) } : null,
  };
}

/** `get_my_unread_count_v1` → `{ unread, by_category, latest_created_at }`. */
export function parseUnreadCountV1(value: unknown): number {
  if (typeof value === 'number') return value;
  return Math.max(0, num(asObject(value).unread, 0));
}

/* ------------------------------------------------------------------------------------------------
 * Interactions
 * ---------------------------------------------------------------------------------------------- */

export type NotificationInteraction = 'seen' | 'open' | 'action';
export type NotificationInteractionSource = 'push' | 'inbox' | 'toast' | 'banner' | 'other';

export function interactionArgs(notificationId: string, kind: NotificationInteraction, source: NotificationInteractionSource) {
  return { p_notification_id: notificationId, p_kind: kind, p_source: source };
}

/** `record_notifications_seen_v1` takes at most 200 ids per call. */
export const SEEN_BATCH_MAX = 200;

type Timers = {
  set: (fn: () => void, ms: number) => unknown;
  clear: (handle: unknown) => void;
};

/**
 * Collects ids of inbox items that scrolled into view and sends them in one call after a quiet
 * period (debounce), in chunks of at most 200. Each id is sent once per batcher (one app session).
 */
export function createSeenBatcher(options: {
  send: (ids: string[]) => Promise<unknown> | unknown;
  delayMs?: number;
  timers?: Timers;
}) {
  const delay = options.delayMs ?? 1500;
  const timers: Timers = options.timers ?? {
    set: (fn, ms) => setTimeout(fn, ms),
    clear: handle => clearTimeout(handle as ReturnType<typeof setTimeout>),
  };
  const sent = new Set<string>();
  let pending: string[] = [];
  let handle: unknown = null;

  const flush = () => {
    if (handle !== null) timers.clear(handle);
    handle = null;
    const ids = pending;
    pending = [];
    for (let index = 0; index < ids.length; index += SEEN_BATCH_MAX) {
      const chunk = ids.slice(index, index + SEEN_BATCH_MAX);
      try {
        void Promise.resolve(options.send(chunk)).catch(() => undefined);
      } catch {
        // tracking never breaks the inbox
      }
    }
  };

  const add = (id: string | null | undefined) => {
    if (!id || sent.has(id)) return;
    sent.add(id);
    pending.push(id);
    if (handle !== null) timers.clear(handle);
    handle = timers.set(flush, delay);
  };

  return { add, flush, pendingCount: () => pending.length };
}

/* ------------------------------------------------------------------------------------------------
 * Topics (preference center)
 * ---------------------------------------------------------------------------------------------- */

/** Stamped on the preference row when a customer turns offers or cart reminders on from this app version. */
export const CONSENT_TEXT_VERSION = 'nv4-2026-12';

/** Contract sources for the consent trigger. */
export type TopicsSource = 'onboarding' | 'app_settings' | 'first_order_thanks';

export type StoreLimits = {
  offers_per_week: number;
  offers_per_day: number;
  quiet_start: string;
  quiet_end: string;
  timezone: string;
};

export const DEFAULT_STORE_LIMITS: StoreLimits = {
  offers_per_week: 2,
  offers_per_day: 1,
  quiet_start: '22:00',
  quiet_end: '10:00',
  timezone: 'Africa/Cairo',
};

export type NotificationTopicsState = {
  /** The one push switch (v2 `push_enabled`); off = nothing reaches the phone. Shown as «حالة طلباتي». */
  push_enabled: boolean;
  offers: boolean;
  /** null = this server can't switch cart reminders yet (topics RPC missing). */
  cart_reminders: boolean | null;
  store_limits: StoreLimits;
  source: 'v1' | 'v2';
};

function limitsFrom(value: unknown): StoreLimits {
  const raw = asObject(value);
  return {
    offers_per_week: num(raw.offers_per_week, DEFAULT_STORE_LIMITS.offers_per_week),
    offers_per_day: num(raw.offers_per_day, DEFAULT_STORE_LIMITS.offers_per_day),
    quiet_start: strOrNull(raw.quiet_start) || DEFAULT_STORE_LIMITS.quiet_start,
    quiet_end: strOrNull(raw.quiet_end) || DEFAULT_STORE_LIMITS.quiet_end,
    timezone: strOrNull(raw.timezone) || DEFAULT_STORE_LIMITS.timezone,
  };
}

/** `get/set_my_notification_topics_v1` → `{ push_enabled, orders, offers:{enabled}, cart_reminders:{enabled}, store_limits }`. */
export function topicsFromV1(value: unknown): NotificationTopicsState {
  const raw = asObject(value);
  return {
    push_enabled: raw.push_enabled !== false,
    offers: asObject(raw.offers).enabled === true,
    cart_reminders: asObject(raw.cart_reminders).enabled === true,
    store_limits: limitsFrom(raw.store_limits),
    source: 'v1',
  };
}

/** Fallback: `get_my_notification_preferences_v2` (cart reminders can't be switched through v2). */
export function topicsFromV2(value: unknown): NotificationTopicsState {
  const raw = asObject(value);
  return {
    push_enabled: raw.push_enabled !== false,
    offers: raw.marketing_enabled === true,
    cart_reminders: null,
    store_limits: DEFAULT_STORE_LIMITS,
    source: 'v2',
  };
}

export type TopicsChange = { offers?: boolean; cart_reminders?: boolean; push_enabled?: boolean };

/** Arguments for `set_my_notification_topics_v1`; null leaves a topic as it is. */
export function setTopicsArgs(change: TopicsChange, source: TopicsSource) {
  const optingIn = change.offers === true || change.cart_reminders === true;
  return {
    p_offers: change.offers ?? null,
    p_cart_reminders: change.cart_reminders ?? null,
    p_push_enabled: change.push_enabled ?? null,
    p_source: source,
    p_consent_text_version: optingIn ? CONSENT_TEXT_VERSION : null,
  };
}

const arabicHour = (hhmm: string) => {
  const hour = Number(String(hhmm).split(':')[0]);
  if (!Number.isFinite(hour)) return null;
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return { h12: String(h12), night: hour >= 18 || hour < 5, morning: hour >= 5 && hour < 12 };
};

const timesPhrase = (n: number) => (n === 1 ? 'عرض واحد' : n === 2 ? 'عرضين' : `${n} عروض`);

/**
 * Footer under the switches. Only promises what the server enforces for offers (CONTRACT §A/§D):
 * no offer push during quiet hours (the in-app message still lands), max per Cairo day and per week.
 */
export function prefsFooterText(limits: StoreLimits = DEFAULT_STORE_LIMITS): string {
  const start = arabicHour(limits.quiet_start);
  const end = arabicHour(limits.quiet_end);
  const quiet = start && end
    ? `مش هنبعتلك إشعار عروض على الموبايل بالليل من ${start.h12} ${start.night ? 'م' : 'ص'} لـ ${end.h12} ${end.morning ? 'الصبح' : end.night ? 'م' : 'ص'}`
    : 'مش هنبعتلك إشعار عروض على الموبايل بالليل';
  return `${quiet}، ولا أكتر من ${timesPhrase(limits.offers_per_day)} في اليوم أو ${timesPhrase(limits.offers_per_week)} في الأسبوع.`;
}

/* ------------------------------------------------------------------------------------------------
 * Order-success ask «نبلّغك لما طلبك يخرج ويوصل؟»
 * ---------------------------------------------------------------------------------------------- */

/** Per install (not per account): the OS permission belongs to the phone. */
export const ORDER_PUSH_ASK_KEY = 'supermarko.order-push-ask.v1';

export type OrderPushAskRecord = { answer: 'yes' | 'later'; at: number };

export function parseOrderPushAskRecord(raw: string | null | undefined): OrderPushAskRecord | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<OrderPushAskRecord>;
    if ((value.answer !== 'yes' && value.answer !== 'later') || !Number.isFinite(value.at)) return null;
    return { answer: value.answer, at: Number(value.at) };
  } catch {
    return null;
  }
}

/** Shown only while the phone can still show its own prompt, and once per install. */
export function shouldShowOrderPushAsk(input: {
  permission: 'granted' | 'denied' | 'prompt' | 'unsupported' | 'loading';
  record: OrderPushAskRecord | null;
}): boolean {
  return input.permission === 'prompt' && !input.record;
}
