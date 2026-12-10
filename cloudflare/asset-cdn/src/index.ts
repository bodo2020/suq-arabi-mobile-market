// Super Marko asset CDN.
// Serves public Supabase Storage files (product images, banners, category art, catalog JSON) from Cloudflare's cache, so
// Supabase sends each file about once per Cloudflare location instead of once per phone (Supabase egress quota).
//
//   https://<worker>/<bucket>/<path>   ->   https://<project>.supabase.co/storage/v1/object/public/<bucket>/<path>
//
// Workers Cache (wrangler.jsonc "cache") answers repeat requests from the cache using the Cache-Control set here.
// Only public buckets the customer app shows are allowed; anything else is 404. Errors are never cached.

const ORIGIN = "https://qzvpayjaadbmpayeglon.supabase.co/storage/v1/object/public";

// Buckets whose files get a new random name on every change (never overwritten): safe to keep for a year.
const IMMUTABLE = new Set(["products", "catalog-cdn"]);
// Buckets where a file may be replaced under the same name: keep for a day.
const MUTABLE = new Set(["images", "banners", "store"]);

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
  "Access-Control-Max-Age": "86400",
};

const plain = (status: number, text: string) =>
  new Response(text, { status, headers: { ...CORS, "Content-Type": "text/plain", "Cache-Control": "no-store" } });

export default {
  async fetch(request: Request): Promise<Response> {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    if (request.method !== "GET" && request.method !== "HEAD") return plain(405, "method not allowed");

    const url = new URL(request.url);
    const match = /^\/([a-z0-9-]+)\/(.+)$/.exec(url.pathname);
    const bucket = match?.[1] ?? "";
    // No query strings: the app never sends them, and they would only split the cache.
    if (!match || url.search || match[2].includes("..") || !(IMMUTABLE.has(bucket) || MUTABLE.has(bucket))) {
      return plain(404, "not found");
    }

    let upstream: Response;
    try {
      upstream = await fetch(`${ORIGIN}${url.pathname}`, { method: request.method });
    } catch {
      return plain(502, "origin unreachable");
    }
    if (!upstream.ok) return plain(upstream.status === 400 ? 404 : upstream.status, "origin error");

    const headers = new Headers();
    for (const name of ["content-type", "content-length", "etag", "last-modified"]) {
      const value = upstream.headers.get(name);
      if (value) headers.set(name, value);
    }
    for (const [name, value] of Object.entries(CORS)) headers.set(name, value);
    headers.set("Cache-Control", IMMUTABLE.has(bucket) ? "public, max-age=31536000, immutable" : "public, max-age=86400");
    return new Response(request.method === "HEAD" ? null : upstream.body, { status: 200, headers });
  },
};
