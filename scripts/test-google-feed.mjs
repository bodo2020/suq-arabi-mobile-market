// node --experimental-strip-types scripts/test-google-feed.mjs
// Google Merchant Center feed (cloudflare/shop): the Worker passes on the feed the database builds, and never serves
// a broken answer as the feed.
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = await mkdtemp(path.join(os.tmpdir(), 'google-feed-'));
// Node runs .ts files itself; its imports need the .ts ending.
for (const name of ['index.ts', 'feed.ts', 'preview.ts']) {
  const src = await readFile(path.join(root, 'cloudflare/shop/src', name), 'utf8');
  await writeFile(path.join(tmp, name), src.replace(/from "\.\/(preview|feed)"/g, 'from "./$1.ts"'));
}
const feedMod = await import(pathToFileURL(path.join(tmp, 'feed.ts')).href);
const worker = (await import(pathToFileURL(path.join(tmp, 'index.ts')).href)).default;
await rm(tmp, { recursive: true, force: true });

const FEED = '<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">\n<channel>\n<item><g:id>1</g:id></item>\n</channel>\n</rss>\n';
const { feedFromAnswer, FEED_PATH } = feedMod;
assert.equal(FEED_PATH, '/google-products.xml');
assert.equal(feedFromAnswer('text/plain; charset=utf-8', FEED), FEED);
assert.equal(feedFromAnswer('application/json', JSON.stringify(FEED)), FEED);
assert.equal(feedFromAnswer(null, JSON.stringify(FEED)), FEED);
assert.equal(feedFromAnswer('application/json', '{"message":"error"}'), null);
assert.equal(feedFromAnswer('text/plain', '<html>error</html>'), null);
assert.equal(feedFromAnswer('text/plain', FEED.slice(0, 80)), null); // cut short
assert.equal(feedFromAnswer('application/json', '"not json'), null);

// The Worker route, with a fake database and edge cache
const saved = [];
globalThis.caches = { default: { match: async () => undefined, put: async (k, r) => { saved.push(r); } } };
let asked;
const env = { ASSETS: { fetch: async () => new Response('static') }, SUPABASE_URL: 'https://x.supabase.co/', SUPABASE_ANON_KEY: 'k', ASSET_CDN_BASE: 'https://cdn.example' };
const get = (method = 'GET') => worker.fetch(new Request('https://shop.super-marko.workers.dev' + FEED_PATH, { method }), env, { waitUntil() {} });

globalThis.fetch = async (url, init) => { asked = { url: String(url), init }; return new Response(FEED, { headers: { 'content-type': 'text/plain; charset=utf-8' } }); };
let r = await get();
assert.equal(r.status, 200);
assert.equal(r.headers.get('content-type'), 'application/xml; charset=utf-8');
assert.equal(await r.text(), FEED);
assert.equal(asked.url, 'https://x.supabase.co/rest/v1/rpc/get_google_product_feed_v1');
assert.deepEqual(JSON.parse(asked.init.body), { p_site: 'https://shop.super-marko.workers.dev', p_cdn: 'https://cdn.example' });
assert.equal(saved.length, 1);

r = await get('HEAD');
assert.equal(r.status, 200);
assert.equal(await r.text(), '');

globalThis.fetch = async () => new Response('{"message":"canceling statement due to statement timeout"}', { status: 500 });
r = await get();
assert.equal(r.status, 503);

globalThis.fetch = async () => new Response('{"code":"x"}', { headers: { 'content-type': 'application/json' } });
r = await get();
assert.equal(r.status, 503);

// Other pages are untouched: a non-product page goes to the static files
globalThis.fetch = async () => { throw new Error('no database call expected'); };
r = await worker.fetch(new Request('https://shop.super-marko.workers.dev/offers'), env, { waitUntil() {} });
assert.equal(r.status, 200);

console.log('google feed: all checks passed');
