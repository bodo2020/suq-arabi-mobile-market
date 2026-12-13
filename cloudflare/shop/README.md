# Shop website: product link previews (Cloudflare Worker)

`https://shop.super-marko.workers.dev` is the customer web app: static files from `dist/` (root `wrangler.jsonc`).
Shared product links (`/product/<id>`) are read by WhatsApp, Facebook, Telegram and others, which show the page's
`og:` tags and never run the app's JavaScript. So every product used to show the same app picture.

For `/product/*` only (`run_worker_first`), `src/index.ts` serves the same `index.html` with the product's own tags:

- `<title>`, `og:title`: the product name (the pack name for `?unit=bulk` links).
- `og:description`: the price, e.g. «بـ ٣٠ ج.م · اطلبه من سوبر ماركو», «عرض: بـ ٢٧ ج.م بدل ٣٥ ج.م», «الكيلو بـ ٧٨ ج.م».
- `og:image`: the product photo through the asset CDN (`cloudflare/asset-cdn`), not straight from Supabase.
- `og:url`, `product:price:*`, `twitter:*`.

The product comes from the database function `get_product_share_preview_v1` (migration
`supabase/migrations/20261211090000_product_share_preview_v1.sql`), called with the public anon key. It answers for one
product id, priced like the customer catalog (our delivering branch, or the partner store of a `?store=` link), and
returns nothing for unknown, archived or hidden products. Each isolate remembers answers for 10 minutes.

If the lookup fails or takes more than 2.5 s, the normal page is served, so a link never breaks because of the preview.
Everything else on the site (other pages, JS, images, `/.well-known/assetlinks.json`) is still served as static files
without running the Worker. The page is the same app, so Android App Links and the "get the app" page keep working.

## Deploy

The database function must exist first (without it the Worker just serves the normal page). Then, from the repo root:

```
npm run build && npx wrangler@latest deploy   # run_worker_first needs wrangler 4.20 or newer
```

Check with a preview fetcher's user agent, which skips the "get the app" redirect:

```
curl -s -A "WhatsApp/2.23" https://shop.super-marko.workers.dev/product/<id> | grep -E "og:(title|description|image)"
```

Facebook's Sharing Debugger (developers.facebook.com/tools/debug) shows the preview and can refresh one that WhatsApp or
Facebook already saved. WhatsApp keeps a preview it already showed in a chat; new shares pick up the new tags.

## Limits

- Workers Free: 100,000 Worker requests a day. Only `/product/*` page loads count (static files never do). Phones with
  the app open product links in the app, so these are mostly link previews and web visitors.
- One small database call per product per isolate every 10 minutes at most.
- Tests: `node scripts/test-share-preview.mjs` (tags and links).

## Google product feed (`/google-products.xml`)

Google Merchant Center reads this feed (about once a day) so the market's products can show on Google: the Shopping
tab, free listings, and the Products part of the market's Google Business Profile once Merchant Center is linked to it.

- The database function `get_google_product_feed_v1` (migration
  `supabase/migrations/20261213150000_google_product_feed_v1.sql`) builds the whole RSS 2.0 feed with Google's `g:`
  fields: id, title, description, link (`/product/<id>`), photo (through the asset CDN), price and offer price in EGP,
  availability, condition, barcode as GTIN when it is a real EAN/UPC, brand, and price per kilo for weighed products.
  Same products and prices as the customer catalog of our delivering branch, in stock only, with no cost prices or
  stock counts. Products without a photo or price are left out. About 5,600 products, 4 MB, about 1 s in the database.
- `src/index.ts` asks for it as text and passes it on (`src/feed.ts` checks it really is a feed). Edge cache 6 hours per
  Cloudflare data centre. If the database fails, the feed answers 503 and Google keeps its last good copy.

Setup: apply the migration, deploy, then in Merchant Center add a product data source by "scheduled fetch" (file URL)
with `https://shop.super-marko.workers.dev/google-products.xml`, country Egypt, language Arabic, currency EGP, daily.

Tests: `node --experimental-strip-types scripts/test-google-feed.mjs`.
