// Super Marko shop website (https://shop.super-marko.workers.dev): link previews for shared product links.
//
// WhatsApp, Facebook, Telegram... show a link with the page's og: tags. They read the HTML without running the app's
// JavaScript, so a plain single-page app shows the same app picture for every product. For /product/<id> this Worker
// takes the built index.html and writes the product's name, photo and price into <title> and the og:/twitter: tags.
//
// Only /product/* runs this code (wrangler.jsonc "run_worker_first"); every other file and page is served as a static
// asset without it, as before. If the product cannot be read (unknown id, Supabase slow or down), the normal page is
// served unchanged, so a shared link never breaks because of the preview. The page itself is the same app: Android
// App Links, the Android-to-Google-Play page and the website all keep working (index.html, src/main.tsx).

import { buildPreviewTags, pageTitle, parseProductLink, type ProductLink, type ProductPreview } from "./preview";

// The few runtime shapes used here (kept local so the Worker needs no extra type packages).
interface Fetcher {
  fetch(input: Request | string, init?: RequestInit): Promise<Response>;
}
interface ElementLike {
  setInnerContent(content: string, options?: { html?: boolean }): ElementLike;
  after(content: string, options?: { html?: boolean }): ElementLike;
  remove(): ElementLike;
}
declare class HTMLRewriter {
  on(selector: string, handlers: { element?(element: ElementLike): void }): HTMLRewriter;
  transform(response: Response): Response;
}
interface Ctx {
  waitUntil(promise: Promise<unknown>): void;
}
export interface Env {
  ASSETS: Fetcher;
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
  ASSET_CDN_BASE?: string;
}

const LOOKUP_TIMEOUT_MS = 2500;
const CACHE_MS = 10 * 60_000;
const CACHE_MAX = 500;

// Per-isolate memory: a link shared in a group is fetched by many previews within minutes; one database call answers.
// Only settled values are kept (a pending promise must not be shared between requests in Workers).
const memory = new Map<string, { at: number; value: ProductPreview | null }>();

async function lookUp(env: Env, link: ProductLink): Promise<ProductPreview | null> {
  if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) return null;
  const response = await fetch(`${env.SUPABASE_URL.replace(/\/+$/, "")}/rest/v1/rpc/get_product_share_preview_v1`, {
    method: "POST",
    headers: {
      apikey: env.SUPABASE_ANON_KEY,
      Authorization: `Bearer ${env.SUPABASE_ANON_KEY}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({ p_product_id: link.id, p_store_id: link.store, p_bulk: link.bulk }),
    signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${(await response.text()).slice(0, 300)}`);
  const data = (await response.json()) as ProductPreview | null;
  return data && typeof data.name === "string" && data.name.trim() ? data : null;
}

async function cachedLookUp(env: Env, link: ProductLink): Promise<ProductPreview | null> {
  const key = `${link.id}|${link.store || ""}|${link.bulk ? 1 : 0}`;
  const hit = memory.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
  try {
    const value = await lookUp(env, link);
    if (memory.size >= CACHE_MAX) memory.clear();
    memory.set(key, { at: Date.now(), value }); // also "no such product", so unknown ids do not reach the database again
    return value;
  } catch (error) {
    // Slow or failing database: the normal page now, and a new try on the next request.
    console.warn("product preview lookup failed", String(error));
    return null;
  }
}

export default {
  async fetch(request: Request, env: Env, _ctx?: Ctx): Promise<Response> {
    const url = new URL(request.url);
    if (request.method !== "GET" && request.method !== "HEAD") return env.ASSETS.fetch(request);

    // Every /product/... address is a page of the app: index.html, as the single-page fallback would serve it.
    // A fresh request (no If-None-Match) so the page always comes back whole and can be rewritten.
    const page = await env.ASSETS.fetch(new URL("/", url).toString(), { method: request.method });
    const link = parseProductLink(url);
    const isHtml = (page.headers.get("content-type") || "").includes("text/html");
    if (request.method !== "GET" || !link || !page.ok || !isHtml) return page;

    const preview = await cachedLookUp(env, link);
    if (!preview) return page;

    const tags = buildPreviewTags(preview, link, { site: url.origin, assetCdn: env.ASSET_CDN_BASE });
    const headers = new Headers(page.headers);
    headers.delete("content-length");
    headers.delete("etag"); // the body differs from the static index.html
    headers.set("cache-control", "public, max-age=0, must-revalidate");
    const base = new Response(page.body, { status: 200, headers });

    const drop = { element: (element: ElementLike) => void element.remove() };
    return new HTMLRewriter()
      // The static tags describe the whole shop; the product's own tags go right after <title>, near the top.
      .on('meta[name="description"]', drop)
      .on('meta[property^="og:"]', drop)
      .on('meta[name^="twitter:"]', drop)
      .on('meta[property^="twitter:"]', drop)
      .on("title", {
        element(element) {
          element.setInnerContent(pageTitle(preview));
          element.after(`\n    ${tags}`, { html: true });
        },
      })
      .transform(base);
  },
};
