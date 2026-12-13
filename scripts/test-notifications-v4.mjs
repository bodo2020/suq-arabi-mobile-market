// node --experimental-strip-types scripts/test-notifications-v4.mjs
// Notifications rebuild, phase 1 (customer app): pure helpers + static guards.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const { createToastDedupe } = await import('../src/features/notifications/toastDedupe.ts');
const { chipMatches, groupByDay, dayGroup, INBOX_CHIPS } = await import('../src/features/notifications/categories.ts');
const policy = await import('../src/features/notifications/offersPromptPolicy.ts');
const queue = await import('../src/features/notifications/pushTapQueue.ts');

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
const release = JSON.parse(readFileSync('android-release.json', 'utf8'));
assert.equal(release.versionCode, 13, 'versionCode is bumped only for the Play release, not on this branch');

console.log('PASS notifications v4: one subscription, one toast, chips/day groups, offers prompt policy, push tap queue');
