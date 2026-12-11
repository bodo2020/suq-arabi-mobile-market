// node scripts/test-share-preview.mjs
// Product link previews (cloudflare/shop): which links get a preview, and the tags WhatsApp/Facebook read.
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = await mkdtemp(path.join(os.tmpdir(), 'share-preview-'));
const out = path.join(tmp, 'preview.mjs');
await build({
  entryPoints: [path.join(root, 'cloudflare/shop/src/preview.ts')],
  bundle: true, format: 'esm', platform: 'neutral', outfile: out, logLevel: 'silent',
});
const m = await import(pathToFileURL(out).href);

const SITE = 'https://shop.super-marko.workers.dev';
const CDN = 'https://super-marko-assets.super-marko.workers.dev';
const ID = 'd5dde6e3-1dc1-486e-ab5b-b05c77a59dd0';
const STORE = 'c47c8a5b-7793-4970-aeb3-8ad91edb1948';
const link = href => m.parseProductLink(new URL(href, SITE));

// Which addresses are product links
assert.deepEqual(link(`/product/${ID}`), { id: ID, bulk: false, variant: null, store: null });
assert.deepEqual(link(`/product/${ID.toUpperCase()}/`), { id: ID, bulk: false, variant: null, store: null });
assert.deepEqual(link(`/product/${ID}?unit=bulk&variant=${STORE}&store=${STORE}&fbclid=x`), { id: ID, bulk: true, variant: STORE, store: STORE });
assert.deepEqual(link(`/product/${ID}?store=7`), { id: ID, bulk: false, variant: null, store: null }); // not an id
assert.equal(link('/product/abc'), null);
assert.equal(link(`/product/${ID}/reviews`), null);
assert.equal(link(`/offers`), null);

// og:url keeps only what the page uses
assert.equal(m.canonicalUrl(SITE, link(`/product/${ID}?utm_source=wa&fbclid=1`)), `${SITE}/product/${ID}`);
assert.equal(m.canonicalUrl(SITE, link(`/product/${ID}?store=${STORE}&unit=bulk&variant=${STORE}`)),
  `${SITE}/product/${ID}?unit=bulk&variant=${STORE}&store=${STORE}`);
assert.equal(m.canonicalUrl(SITE, link(`/product/${ID}?variant=${STORE}`)), `${SITE}/product/${ID}`);

// Photos go through the asset CDN
const photo = 'https://qzvpayjaadbmpayeglon.supabase.co/storage/v1/object/public/products/products/main/5d5d.webp';
assert.equal(m.previewImageUrl(photo, CDN), `${CDN}/products/products/main/5d5d.webp`);
assert.equal(m.previewImageUrl(photo, `${CDN}/`), `${CDN}/products/products/main/5d5d.webp`);
assert.equal(m.previewImageUrl(photo, undefined), photo);
assert.equal(m.previewImageUrl(`${photo}?width=10`, CDN), `${photo}?width=10`);
assert.equal(m.previewImageUrl('https://qzvpayjaadbmpayeglon.supabase.co/storage/v1/object/public/receipts/a.jpg', CDN),
  'https://qzvpayjaadbmpayeglon.supabase.co/storage/v1/object/public/receipts/a.jpg');
assert.equal(m.previewImageUrl('http://example.com/a.jpg', CDN), null);
assert.equal(m.previewImageUrl(null, CDN), null);

// The line under the title
assert.equal(m.previewDescription({ id: ID, name: 'x', price: 30 }), 'بـ ٣٠ ج.م · اطلبه من سوبر ماركو');
assert.equal(m.previewDescription({ id: ID, name: 'x', price: 35, offer_price: 27 }), 'عرض: بـ ٢٧ ج.م بدل ٣٥ ج.م · اطلبه من سوبر ماركو');
assert.equal(m.previewDescription({ id: ID, name: 'x', price: 35, offer_price: 40 }), 'بـ ٣٥ ج.م · اطلبه من سوبر ماركو');
assert.equal(m.previewDescription({ id: ID, name: 'x', price: 78, weighted: true }), 'الكيلو بـ ٧٨ ج.م · اطلبه من سوبر ماركو');
assert.equal(m.previewDescription({ id: ID, name: 'x', price: 12.5 }), 'بـ ١٢٫٥ ج.م · اطلبه من سوبر ماركو');
assert.equal(m.previewDescription({ id: ID, name: 'x', price: 0 }), 'اطلبه من سوبر ماركو');
assert.equal(m.previewDescription({ id: ID, name: 'x', price: null }), 'اطلبه من سوبر ماركو');
assert.equal(m.previewDescription({ id: ID, name: 'x', price: 20, store_name: 'مارو ستور' }), 'بـ ٢٠ ج.م · من مارو ستور على سوبر ماركو');

// The tags
const tags = m.buildPreviewTags(
  { id: ID, name: 'مناديل "سوفت" <روز> & 500', image: photo, price: 35, offer_price: 27 },
  link(`/product/${ID}?fbclid=1`),
  { site: SITE, assetCdn: CDN },
);
const content = key => {
  const found = new RegExp(`<meta (?:name|property)="${key.replace(/[.:]/g, '\\$&')}" content="([^"]*)" />`).exec(tags);
  return found ? found[1] : null;
};
assert.equal(content('og:title'), 'مناديل &quot;سوفت&quot; &lt;روز&gt; &amp; 500');
assert.equal(content('og:image'), `${CDN}/products/products/main/5d5d.webp`);
assert.equal(content('twitter:image'), `${CDN}/products/products/main/5d5d.webp`);
assert.equal(content('og:url'), `${SITE}/product/${ID}`);
assert.equal(content('og:description'), 'عرض: بـ ٢٧ ج.م بدل ٣٥ ج.م · اطلبه من سوبر ماركو');
assert.equal(content('description'), content('og:description'));
assert.equal(content('product:price:amount'), '27');
assert.equal(content('product:price:currency'), 'EGP');
assert.equal(content('twitter:card'), 'summary');
assert.ok(!/<(?!meta )/.test(tags.replace(/\n\s*/g, '')), 'only <meta> tags');

const bare = m.buildPreviewTags({ id: ID, name: 'منتج', image: null, price: 0 }, link(`/product/${ID}`), { site: SITE });
assert.ok(!bare.includes('og:image'), 'no picture: keep no og:image');
assert.ok(!bare.includes('product:price'), 'no price: no price tags');
assert.equal(m.pageTitle({ id: ID, name: '  منتج  ' }), 'منتج | سوبر ماركو');

await rm(tmp, { recursive: true, force: true });
console.log('share preview: all checks passed');
