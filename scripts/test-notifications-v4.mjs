// node --experimental-strip-types scripts/test-notifications-v4.mjs
// Notifications rebuild, phase 1 (customer app): pure helpers + static guards.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const { createToastDedupe } = await import('../src/features/notifications/toastDedupe.ts');
const { chipMatches, groupByDay, dayGroup, INBOX_CHIPS } = await import('../src/features/notifications/categories.ts');
const policy = await import('../src/features/notifications/offersPromptPolicy.ts');
const queue = await import('../src/features/notifications/pushTapQueue.ts');
const contract = await import('../src/features/notifications/contract.ts');

// One toast per notification id (realtime + foreground push race).
const dedupe = createToastDedupe(60_000);
assert.equal(dedupe.claim('a', 0), true);
assert.equal(dedupe.claim('a', 1_000), false, 'second announcement of the same notification is silent');
assert.equal(dedupe.claim('b', 1_000), true);
assert.equal(dedupe.claim('a', 61_001), true, 'after the window the id may toast again');
assert.equal(dedupe.claim(null, 0), true);

// Chips: every category is in exactly one of طلباتي / العروض.
assert.deepEqual(INBOX_CHIPS.map(c => c.label), ['الكل', 'طلباتي', 'العروض']);
for (const category of ['orders', 'returns', 'customers', 'loyalty', 'marketing', 'offers', '']) {
  const inMine = chipMatches('mine', category);
  const inOffers = chipMatches('offers', category);
  assert.equal(inMine !== inOffers, true, `${category} belongs to exactly one chip`);
  assert.equal(chipMatches('all', category), true);
}
assert.equal(chipMatches('offers', 'marketing'), true);
assert.equal(chipMatches('mine', 'customers'), true, 'back in stock / account notes are «طلباتي»');

// Day groups: النهارده / امبارح / older, newest first.
const now = new Date(2026, 11, 13, 15, 0);
assert.equal(dayGroup(new Date(2026, 11, 13, 9).toISOString(), now), 'النهارده');
assert.equal(dayGroup(new Date(2026, 11, 12, 23).toISOString(), now), 'امبارح');
assert.equal(dayGroup(new Date(2026, 10, 1).toISOString(), now), 'أقدم');
const groups = groupByDay([
  { id: 'old', created_at: new Date(2026, 11, 12, 8).toISOString() },
  { id: 'new', created_at: new Date(2026, 11, 13, 14).toISOString() },
  { id: 'mid', created_at: new Date(2026, 11, 13, 10).toISOString() },
], now);
assert.deepEqual(groups.map(g => [g.label, g.items.map(i => i.id)]), [['النهارده', ['new', 'mid']], ['امبارح', ['old']]]);

// Offers sheet: only after a delivered order, never if opted in, «مش دلوقتي» = ~30 days.
const day = 86_400_000;
assert.equal(policy.shouldShowOffersPrompt({ marketingEnabled: false, hasDeliveredOrder: false, record: null }), false, 'no delivered order yet');
assert.equal(policy.shouldShowOffersPrompt({ marketingEnabled: true, hasDeliveredOrder: true, record: null }), false, 'already opted in');
assert.equal(policy.shouldShowOffersPrompt({ marketingEnabled: undefined, hasDeliveredOrder: true, record: null }), false, 'preferences not loaded');
assert.equal(policy.shouldShowOffersPrompt({ marketingEnabled: false, hasDeliveredOrder: true, record: null }), true);
const snoozed = policy.snoozeRecord(null, 0);
assert.equal(policy.shouldShowOffersPrompt({ marketingEnabled: false, hasDeliveredOrder: true, record: snoozed, now: 29 * day }), false);
assert.equal(policy.shouldShowOffersPrompt({ marketingEnabled: false, hasDeliveredOrder: true, record: snoozed, now: 31 * day }), true);
const accepted = policy.acceptedRecord(null, 0);
assert.equal(policy.shouldShowOffersPrompt({ marketingEnabled: false, hasDeliveredOrder: true, record: accepted, now: 400 * day }), false, 'said yes once: never asked again');
let record = null;
for (let i = 0; i < policy.OFFERS_PROMPT_MAX_ASKS; i += 1) record = policy.snoozeRecord(record, 0);
assert.equal(policy.isOffersAskSnoozed(record, 1000 * day), true, 'stops asking after the last snooze');
assert.deepEqual(policy.parseOffersPromptRecord(JSON.stringify(snoozed)), snoozed);
assert.equal(policy.parseOffersPromptRecord('{bad json'), null);

// Push tap queue (cold start) and payload parsing.
const mem = new Map();
const store = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: k => mem.delete(k) };
const id = '3f1c2d4e-1111-4222-8333-944455556666';
queue.enqueuePushTap(store, { notificationId: id, actionUrl: '/orders', at: 1000 });
queue.enqueuePushTap(store, { notificationId: null, actionUrl: null, at: 0 });
assert.deepEqual(queue.takePushTaps(store, 1000 + 60_000).map(t => t.notificationId), [id, null]);
assert.deepEqual(queue.takePushTaps(store, 0), [], 'queue is emptied once handled');
queue.enqueuePushTap(store, { notificationId: id, actionUrl: null, at: 0 });
assert.deepEqual(queue.takePushTaps(store, 2 * day), [], 'taps older than a day are dropped');
assert.equal(queue.safeActionUrl('/product/1'), '/product/1');
assert.equal(queue.safeActionUrl('//evil.example'), null);
assert.equal(queue.safeActionUrl('https://evil.example'), null);
assert.equal(queue.notificationIdFromData({ notification_id: id }), id);
assert.equal(queue.notificationIdFromData({ notification_id: 'not-an-id' }), null);

// Backend contract (build/CONTRACT.md §D): argument names and response shapes.
const uuid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
assert.deepEqual(contract.centerV3Args({}), {
  p_branch_id: null, p_category: null, p_filter: 'all', p_before: null, p_before_id: null, p_limit: 30,
}, 'v3 inbox args, first page');
assert.deepEqual(
  contract.centerV3Args({ category: contract.chipCategory('offers'), cursor: { before: '2026-12-10T09:00:00Z', before_id: uuid(1) }, limit: 500 }),
  { p_branch_id: null, p_category: 'marketing', p_filter: 'all', p_before: '2026-12-10T09:00:00Z', p_before_id: uuid(1), p_limit: 100 },
  'keyset cursor passed as p_before + p_before_id; p_limit capped at 100',
);
assert.equal(contract.chipCategory('all'), null);
assert.equal(contract.chipCategory('mine'), null, '«طلباتي» has no single category: filtered on the device');
const v3 = contract.parseCenterV3({
  version: 3, unread: 2,
  items: [{ id: uuid(2), category: 'marketing', title: 'عرض', body: 'x', action_url: '/offers', image_url: 'https://img/1.jpg',
    campaign_id: uuid(9), expired: false, expires_at: null, seen_at: null, read_at: null, actioned_at: null,
    created_at: '2026-12-12T10:00:00Z', event_key: 'campaign.customer', severity: 'normal', eligible_channels: ['in_app', 'push'], metadata: {} }],
  next_cursor: { before: '2026-12-12T10:00:00Z', before_id: uuid(2) },
});
assert.equal(v3.unread, 2);
assert.equal(v3.items[0].campaign_id, uuid(9));
assert.equal(v3.items[0].image_url, 'https://img/1.jpg');
assert.deepEqual(v3.nextCursor, { before: '2026-12-12T10:00:00Z', before_id: uuid(2) });
assert.equal(contract.parseCenterV3({ version: 3, items: [], unread: 0, next_cursor: null }).nextCursor, null, 'null next_cursor = last page');
assert.equal(contract.parseUnreadCountV1({ unread: 4, by_category: { marketing: 1 }, latest_created_at: null }), 4);
assert.deepEqual(contract.interactionArgs(uuid(3), 'open', 'push'), { p_notification_id: uuid(3), p_kind: 'open', p_source: 'push' });

// Topics: v1 shape, v2 fallback, set args.
const topics = contract.topicsFromV1({
  push_enabled: true, orders: { enabled: true, locked: true },
  offers: { enabled: false, consent_at: null }, cart_reminders: { enabled: true, consent_at: '2026-12-01T00:00:00Z' },
  quiet_hours: { enabled: true, start: '00:00:00', end: '08:00:00' }, consent_text_version: null,
  store_limits: { offers_per_week: 2, offers_per_day: 1, quiet_start: '22:00', quiet_end: '10:00', timezone: 'Africa/Cairo' },
});
assert.deepEqual([topics.push_enabled, topics.offers, topics.cart_reminders, topics.source], [true, false, true, 'v1']);
const fallback = contract.topicsFromV2({ push_enabled: false, marketing_enabled: true });
assert.deepEqual([fallback.push_enabled, fallback.offers, fallback.cart_reminders, fallback.source], [false, true, null, 'v2'],
  'v2 fallback: cart reminders not switchable');
assert.deepEqual(contract.setTopicsArgs({ offers: true }, 'first_order_thanks'), {
  p_offers: true, p_cart_reminders: null, p_push_enabled: null, p_source: 'first_order_thanks', p_consent_text_version: contract.CONSENT_TEXT_VERSION,
});
assert.deepEqual(contract.setTopicsArgs({ push_enabled: false }, 'app_settings'), {
  p_offers: null, p_cart_reminders: null, p_push_enabled: false, p_source: 'app_settings', p_consent_text_version: null,
}, 'null leaves a topic as it is; no consent version when nothing is opted in');
assert.equal(
  contract.prefsFooterText(topics.store_limits),
  'مش هنبعتلك إشعار عروض على الموبايل بالليل من 10 م لـ 10 الصبح، ولا أكتر من عرض واحد في اليوم أو عرضين في الأسبوع.',
  'footer promises exactly the server limits (quiet hours 22:00–10:00 for offer push, 1/day, 2/week)',
);
assert.equal(contract.prefsFooterText(), contract.prefsFooterText(contract.DEFAULT_STORE_LIMITS));

// Seen batching: debounced, deduped, chunks of ≤200.
{
  const calls = [];
  let timer = null;
  const timers = { set: fn => { timer = fn; return 1; }, clear: () => { timer = null; } };
  const batcher = contract.createSeenBatcher({ send: ids => { calls.push(ids); }, timers });
  batcher.add('a'); batcher.add('b'); batcher.add('a'); batcher.add(null);
  assert.equal(calls.length, 0, 'nothing sent before the quiet period');
  timer();
  assert.deepEqual(calls, [['a', 'b']]);
  batcher.add('a');
  assert.equal(batcher.pendingCount(), 0, 'an id is sent once per session');
  for (let i = 0; i < 450; i += 1) batcher.add(`id${i}`);
  batcher.flush();
  assert.deepEqual(calls.slice(1).map(c => c.length), [200, 200, 50]);
}

// Settings route: one primary path, alias kept.
assert.equal(contract.NOTIFICATION_SETTINGS_PATH, '/account/notifications');
assert.equal(contract.normalizeNotificationPath('/notifications/settings'), '/account/notifications');
assert.equal(contract.normalizeNotificationPath('/notifications/settings/?from=thanks'), '/account/notifications?from=thanks');
assert.equal(contract.normalizeNotificationPath('/notifications'), '/notifications');

// Order-success ask: only while the phone can ask, once per install.
assert.equal(contract.shouldShowOrderPushAsk({ permission: 'prompt', record: null }), true);
assert.equal(contract.shouldShowOrderPushAsk({ permission: 'granted', record: null }), false);
assert.equal(contract.shouldShowOrderPushAsk({ permission: 'denied', record: null }), false);
assert.equal(contract.shouldShowOrderPushAsk({ permission: 'unsupported', record: null }), false);
assert.equal(contract.shouldShowOrderPushAsk({ permission: 'prompt', record: contract.parseOrderPushAskRecord('{"answer":"later","at":1}') }), false);
assert.equal(contract.parseOrderPushAskRecord('nope'), null);

// Static guards.
const walk = dir => readdirSync(dir).flatMap(name => {
  const path = join(dir, name);
  return statSync(path).isDirectory() ? walk(path) : [path];
});
const sources = walk('src').filter(p => /\.(ts|tsx)$/.test(p)).map(p => [p, readFileSync(p, 'utf8')]);
const subscribers = sources.filter(([, text]) => /table:\s*'notification_realtime_signals_v2'/.test(text)).map(([p]) => p);
assert.deepEqual(subscribers, ['src/features/notifications/NotificationHub.tsx'], 'exactly one realtime subscription to notification signals');
const hub = readFileSync('src/features/notifications/NotificationHub.tsx', 'utf8');
assert.doesNotMatch(hub, /requestCustomerPushPermissionAndRegister|setTimeout\([^)]*2500/, 'no OS permission prompt after sign-in');
assert.match(hub, /record|markNotificationOpened\(id, 'push'\)/, 'push tap records the open');
const push = readFileSync('src/services/pushNotifications.ts', 'utf8');
const channelIds = [...push.matchAll(/\{ id: '([a-z]+)'/g)].map(m => m[1]);
assert.deepEqual(channelIds, ['orders', 'offers', 'general'], 'Android channel ids are fixed');
const app = readFileSync('src/App.tsx', 'utf8');
assert.match(app, /path="\/account\/notifications"/);
assert.match(readFileSync('src/pages/Account.tsx', 'utf8'), /to: '\/account\/notifications'/);
assert.match(readFileSync('src/pages/Notifications.tsx', 'utf8'), /to="\/account\/notifications"/);
assert.match(readFileSync('src/pages/Offers.tsx', 'utf8'), /<OffersOptInBanner \/>/);
const service = readFileSync('src/services/notificationCenterV2.ts', 'utf8');
for (const name of ['get_my_notification_center_v3', 'get_my_unread_count_v1', 'record_notification_interaction_v1',
  'record_notifications_seen_v1', 'get_my_notification_topics_v1', 'set_my_notification_topics_v1']) {
  assert.match(service, new RegExp(`'${name}'`), `${name} is called`);
}
assert.doesNotMatch(service, /\bp_topic\b|\bp_enabled\b|get_my_notification_v1/, 'no RPCs or arguments outside the contract');
for (const fallback of ['get_my_notification_center_v2', 'get_my_notification_preferences_v2', 'set_my_notification_preferences_v2']) {
  assert.match(service, new RegExp(`'${fallback}'`), `v2 fallback ${fallback} kept`);
}
const settings = readFileSync('src/pages/NotificationSettings.tsx', 'utf8');
assert.doesNotMatch(settings, /أخبار سوبر ماركو/, 'no news switch in phase 1');
assert.match(settings, /منتج رجع المخزن/);
assert.match(app, /path="\/notifications\/settings" element=\{<Navigate to="\/account\/notifications" replace \/>\}/, 'settings alias redirects');
assert.match(readFileSync('src/pages/OrderSuccess.tsx', 'utf8'), /<OrderPushAsk \/>/);
const ask = readFileSync('src/features/notifications/OrderPushAsk.tsx', 'utf8');
assert.match(ask, /نبلّغك لما طلبك يخرج ويوصل؟/);
assert.doesNotMatch(ask, /offers:\s*true/, '«أيوه» on order success never turns on offers');
const release = JSON.parse(readFileSync('android-release.json', 'utf8'));
assert.ok(Number.isInteger(release.versionCode) && release.versionCode >= 14, 'notifications v4 ships in versionCode 14 or later');

console.log('PASS notifications v4: contract args/shapes, topics, seen batching, settings route, order-success ask, one subscription, one toast, chips/day groups, offers prompt policy, push tap queue');
