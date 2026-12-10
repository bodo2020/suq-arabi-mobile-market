# Super Marko asset CDN (Cloudflare Worker)

Public Supabase Storage files the customer app shows (product images and their `.card-320.webp` thumbnails, banners,
category art, and the catalog CDN JSON) are served through this Worker. Cloudflare keeps a copy, so Supabase sends each
file about once per Cloudflare location instead of once per phone. That keeps Supabase egress low as customers grow.

```
https://super-marko-assets.<account>.workers.dev/<bucket>/<path>
  = https://qzvpayjaadbmpayeglon.supabase.co/storage/v1/object/public/<bucket>/<path>
```

- `products`, `catalog-cdn`: files get a new random name on every change, cached for a year.
- `products` is also copied into the R2 bucket `super-marko-assets` (binding `ASSETS`) the first time a file is asked
  for. After that, cache misses anywhere are read from R2 (free egress), so Supabase sends each product image about once
  ever. Uploads still go to Supabase, which stays the source of truth; if R2 fails the Worker reads Supabase. The
  response header `X-Asset-Source` says `r2` or `origin`.
- `images`, `banners`, `store`: cached for a day.
- Any other bucket or a query string: 404. Origin errors are not cached.

## Deploy

```
cd cloudflare/asset-cdn
npx wrangler r2 bucket create super-marko-assets --location eeur   # once
npx wrangler deploy
```

Deployed at `https://super-marko-assets.super-marko.workers.dev`. Production builds read `VITE_ASSET_CDN_BASE` from
`.env.production` in the repo root; remove that line to load everything from Supabase as before.

## Limits and fallback

- Workers Free: 100,000 requests a day, cache hits included. Workers Paid ($5/month) includes 10 million a month.
- The app falls back to Supabase directly for the rest of the session if the Worker fails once (down, or the daily free
  quota is used up), so images never break because of the CDN (`src/lib/edgeAssets.ts`).
- Each deploy starts with an empty cache (the cache key includes the Worker version); the R2 copies stay.
- R2 free tier: 10 GB stored, 1 million writes and 10 million reads a month. Product images are ~200 MB in total.
  R2 is not covered by Cloudflare spending limits, so keep a budget alert on the account.
