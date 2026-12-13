// Google Merchant Center product feed, served at /google-products.xml.
// The database function get_google_product_feed_v1 (supabase/migrations/20261213150000_google_product_feed_v1.sql)
// builds the whole RSS 2.0 feed with Google's g: fields; the Worker only passes it on and caches it, because building
// 6,000+ items here would not fit the Worker's CPU limit on the free plan.
// Pure helpers (no Workers APIs), so scripts/test-google-feed.mjs runs them in Node.

export const FEED_PATH = "/google-products.xml";

/**
 * The feed text from the database answer: raw text (Accept: text/plain), or a JSON string if the API wraps it.
 * Null when the answer is not a feed, so a broken answer is never served to Google.
 */
export function feedFromAnswer(contentType: string | null, body: string): string | null {
  let text = body;
  if ((contentType || "").includes("json") || body.startsWith('"')) {
    try {
      const parsed: unknown = JSON.parse(body);
      if (typeof parsed !== "string") return null;
      text = parsed;
    } catch {
      return null;
    }
  }
  text = text.trimStart();
  return text.startsWith("<?xml") && text.includes("<rss") && text.trimEnd().endsWith("</rss>") ? text : null;
}
