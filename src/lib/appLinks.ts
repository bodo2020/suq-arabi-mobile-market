import { PUBLIC_SITE_URL } from '@/utils/urlUtils';

/**
 * Hosts whose links open inside the app. The Android side must list the same
 * host (scripts/prepare-android.mjs) and the site must serve
 * /.well-known/assetlinks.json for Android to open them without asking.
 */
const APP_LINK_HOSTS = new Set([new URL(PUBLIC_SITE_URL).host, 'shop.super-marko.workers.dev']);

/**
 * In-app route for a shared link, e.g.
 * https://shop.super-marko.workers.dev/product/123?store=4 -> /product/123?store=4.
 * Anything else (other sites, malformed text) gives null.
 */
export function appPathFromLink(link: string | null | undefined): string | null {
  if (!link) return null;
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || !APP_LINK_HOSTS.has(url.host)) return null;
  const path = `${url.pathname || '/'}${url.search}`;
  // Same-origin paths only; never let "//other.site" through as a route.
  if (!path.startsWith('/') || path.startsWith('//')) return null;
  // Plain files on the site (privacy.html, delete-account.html, ...) are not app screens: just open the app.
  if (/\.[a-z0-9]{2,5}$/i.test(url.pathname)) return null;
  return path;
}
