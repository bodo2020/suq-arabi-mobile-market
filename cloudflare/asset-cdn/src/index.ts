// Super Marko asset CDN.
// Serves public Supabase Storage files (product images, banners, category art, catalog JSON) from Cloudflare's cache, so
// Supabase sends each file about once per Cloudflare location instead of once per phone (Supabase egress quota).
//
//   https://<worker>/<bucket>/<path>   ->   https://<project>.supabase.co/storage/v1/object/public/<bucket>/<path>
//
// Workers Cache (wrangler.jsonc "cache") answers repeat requests from the cache using the Cache-Control set here.
// Product images are also kept in R2 (binding ASSETS): the first request copies a file from Supabase into R2, and every
// later cache miss anywhere is read from R2, so Supabase sends each product image about once ever. R2 egress is free.
// Supabase stays the source of truth: uploads are unchanged, and if R2 fails the file is fetched from Supabase.
// Only public buckets the customer app shows are allowed; anything else is 404. Errors are never cached.

const ORIGIN = "https://qzvpayjaadbmpayeglon.supabase.co/storage/v1/object/public";

// Buckets whose files get a new random name on every change (never overwritten): safe to keep for a year.
const IMMUTABLE = new Set(["products", "catalog-cdn"]);
// Buckets where a file may be replaced under the same name: keep for a day.
const MUTABLE = new Set(["images", "banners", "store"]);
// Buckets copied into R2. Only never-overwritten files (an R2 copy is never refreshed). catalog-cdn is left out on
// purpose: it gets new versions all day and old ones are deleted from Supabase, so R2 would only pile them up.
const MIRRORED = new Set(["products"]);
// Bigger files are served but not copied (product images are ~15 KB).
const MAX_MIRROR_BYTES = 10 * 1024 * 1024;

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
  "Access-Control-Max-Age": "86400",
};

// The few R2 / runtime shapes used here (kept local so the Worker needs no extra type packages).
interface R2ObjectLike {
  size: number;
  httpEtag: string;
  uploaded: Date;
  httpMetadata?: { contentType?: string };
}
interface R2ObjectBodyLike extends R2ObjectLike {
  body: ReadableStream;
}
interface R2BucketLike {
  get(key: string): Promise<R2ObjectBodyLike | null>;
  head(key: string): Promise<R2ObjectLike | null>;
  put(key: string, value: ArrayBuffer, options?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
}
export interface Env {
  ASSETS?: R2BucketLike;
}
interface Ctx {
  waitUntil(promise: Promise<unknown>): void;
}

const plain = (status: number, text: string) =>
  new Response(text, { status, headers: { ...CORS, "Content-Type": "text/plain", "Cache-Control": "no-store" } });

const baseHeaders = (bucket: string, source: "r2" | "origin") => {
  const headers = new Headers(CORS);
  headers.set("Cache-Control", IMMUTABLE.has(bucket) ? "public, max-age=31536000, immutable" : "public, max-age=86400");
  headers.set("X-Asset-Source", source);
  return headers;
};

const fromR2 = (bucket: string, object: R2ObjectLike, body: ReadableStream | null) => {
  const headers = baseHeaders(bucket, "r2");
  headers.set("Content-Type", object.httpMetadata?.contentType || "application/octet-stream");
  headers.set("Content-Length", String(object.size));
  headers.set("ETag", object.httpEtag);
  headers.set("Last-Modified", object.uploaded.toUTCString());
  return new Response(body, { status: 200, headers });
};

export default {
  async fetch(request: Request, env: Env = {}, ctx?: Ctx): Promise<Response> {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    if (request.method !== "GET" && request.method !== "HEAD") return plain(405, "method not allowed");

    const url = new URL(request.url);
    const match = /^\/([a-z0-9-]+)\/(.+)$/.exec(url.pathname);
    const bucket = match?.[1] ?? "";
    // No query strings: the app never sends them, and they would only split the cache.
    if (!match || url.search || match[2].includes("..") || !(IMMUTABLE.has(bucket) || MUTABLE.has(bucket))) {
      return plain(404, "not found");
    }

    const store = MIRRORED.has(bucket) ? env.ASSETS : undefined;
    const key = url.pathname.slice(1); // "<bucket>/<path>"; the path is still percent-encoded, same as the origin URL.
    const isHead = request.method === "HEAD";

    if (store) {
      try {
        if (isHead) {
          const object = await store.head(key);
          if (object) return fromR2(bucket, object, null);
        } else {
          const object = await store.get(key);
          if (object) return fromR2(bucket, object, object.body);
        }
      } catch {
        // R2 trouble: fall through to Supabase.
      }
    }

    let upstream: Response;
    try {
      upstream = await fetch(`${ORIGIN}${url.pathname}`, { method: request.method });
    } catch {
      return plain(502, "origin unreachable");
    }
    if (!upstream.ok) return plain(upstream.status === 400 ? 404 : upstream.status, "origin error");

    const headers = baseHeaders(bucket, "origin");
    for (const name of ["content-type", "content-length", "etag", "last-modified"]) {
      const value = upstream.headers.get(name);
      if (value) headers.set(name, value);
    }
    if (isHead) return new Response(null, { status: 200, headers });

    const declared = Number(upstream.headers.get("content-length") || "0");
    if (!store || !ctx || declared > MAX_MIRROR_BYTES) return new Response(upstream.body, { status: 200, headers });

    // Copy into R2 after answering. Product images are small, so reading the whole file first is fine.
    const bytes = await upstream.arrayBuffer();
    if (bytes.byteLength > 0 && bytes.byteLength <= MAX_MIRROR_BYTES) {
      const contentType = upstream.headers.get("content-type") || undefined;
      ctx.waitUntil(store.put(key, bytes.slice(0), { httpMetadata: { contentType } }).catch(() => undefined));
    }
    return new Response(bytes, { status: 200, headers });
  },
};
