/**
 * Public Storage files (product images, banners, category art, catalog JSON) through the Cloudflare asset CDN
 * (cloudflare/asset-cdn), so Supabase sends each file about once per Cloudflare location instead of once per phone.
 *
 * Off unless the app is built with VITE_ASSET_CDN_BASE (e.g. https://super-marko-assets.<account>.workers.dev).
 * A CDN problem never leaves a blank image or an empty catalog: a failed file or image is loaded straight from Supabase,
 * and once the CDN looks down (or its daily free quota is used up) the app stops using it for the rest of the session.
 *
 * Saved copies on the phone (imageDiskCache) stay keyed by the Supabase URL, so nothing already saved is downloaded again.
 */

const STORAGE_PUBLIC = 'https://qzvpayjaadbmpayeglon.supabase.co/storage/v1/object/public/';
const EDGE_BASE = String(import.meta.env.VITE_ASSET_CDN_BASE || '').trim().replace(/\/+$/, '');
const EDGE_READY = EDGE_BASE.startsWith('https://');
const EDGE_BUCKETS = /^(products|catalog-cdn|images|banners|store)\//;

let edgeDown = false;

/** The CDN address for a public Storage URL, or the URL itself (CDN off or down, other buckets, other sites). */
export function edgeAssetUrl(url: string): string;
export function edgeAssetUrl(url: string | null | undefined): string | null | undefined;
export function edgeAssetUrl(url: string | null | undefined) {
  if (!EDGE_READY || edgeDown || typeof url !== 'string' || !url.startsWith(STORAGE_PUBLIC) || url.includes('?')) return url;
  const rest = url.slice(STORAGE_PUBLIC.length);
  return EDGE_BUCKETS.test(rest) ? `${EDGE_BASE}/${rest}` : url;
}

export const isEdgeAssetUrl = (url: string | null | undefined): boolean =>
  EDGE_READY && typeof url === 'string' && url.startsWith(`${EDGE_BASE}/`);

let imageFailuresInARow = 0;

function markEdgeAssetsDown() {
  edgeDown = true;
}

/**
 * An <img> from the CDN failed. The caller shows the same picture straight from Supabase. An image cannot tell a missing
 * file (some products have no card thumbnail) from a CDN failure, so the CDN is turned off only after 3 in a row.
 */
export function edgeImageFailed() {
  imageFailuresInARow += 1;
  if (imageFailuresInARow >= 3) markEdgeAssetsDown();
}

/** An <img> from the CDN loaded. */
export function edgeImageLoaded() {
  imageFailuresInARow = 0;
}

/**
 * fetch() for a public Storage URL: through the CDN when it is on, and straight from Supabase when the CDN fails.
 * A timeout or abort is not retried (the caller's signal has already fired), but it still turns the CDN off.
 */
export async function fetchStorageAsset(url: string, init?: RequestInit): Promise<Response> {
  const edge = edgeAssetUrl(url);
  if (edge === url) return fetch(url, init);
  try {
    const response = await fetch(edge, init);
    // 404 is a real missing file (Supabase says the same, e.g. a product with no card thumbnail): no second request.
    if (response.ok || response.status === 404) return response;
    markEdgeAssetsDown();
  } catch (error) {
    markEdgeAssetsDown();
    if (init?.signal?.aborted) throw error;
  }
  return fetch(url, init);
}
