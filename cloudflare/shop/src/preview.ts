// Pure helpers for product link previews (no Workers APIs, so scripts/test-share-preview.mjs runs them in Node).

/** What get_product_share_preview_v1 returns (supabase/migrations/20261211090000_product_share_preview_v1.sql). */
export interface ProductPreview {
  id: string;
  name: string;
  image?: string | null;
  price?: number | null;
  offer_price?: number | null;
  bulk?: boolean;
  weighted?: boolean;
  store_name?: string | null;
}

/** A shared product link: /product/<uuid>, optionally ?unit=bulk[&variant=<id>][&store=<branch id>] (ProductDetail.tsx). */
export interface ProductLink {
  id: string;
  bulk: boolean;
  variant: string | null;
  store: string | null;
}

const SITE_NAME = "سوبر ماركو";
const UUID = "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}";
const PRODUCT_PATH = new RegExp(`^/product/(${UUID})/?$`);
const IS_UUID = new RegExp(`^${UUID}$`);
const STORAGE_PUBLIC = "https://qzvpayjaadbmpayeglon.supabase.co/storage/v1/object/public/";
// Buckets the asset CDN Worker serves (cloudflare/asset-cdn/src/index.ts).
const CDN_BUCKETS = /^(products|images|banners|store)\//;

export function parseProductLink(url: URL): ProductLink | null {
  const match = PRODUCT_PATH.exec(url.pathname);
  if (!match) return null;
  const variant = url.searchParams.get("variant");
  const store = url.searchParams.get("store");
  return {
    id: match[1].toLowerCase(),
    bulk: url.searchParams.get("unit") === "bulk",
    variant: variant && IS_UUID.test(variant) ? variant.toLowerCase() : null,
    store: store && IS_UUID.test(store) ? store.toLowerCase() : null,
  };
}

/** The address of this product page without tracking junk (fbclid, utm_...), in the order the app writes it. */
export function canonicalUrl(site: string, link: ProductLink): string {
  const params = new URLSearchParams();
  if (link.bulk) params.set("unit", "bulk");
  if (link.bulk && link.variant) params.set("variant", link.variant);
  if (link.store) params.set("store", link.store);
  const query = params.toString();
  return `${site.replace(/\/+$/, "")}/product/${link.id}${query ? `?${query}` : ""}`;
}

/** Product photos through the Cloudflare asset CDN (Supabase egress), other https pictures as they are. */
export function previewImageUrl(image: string | null | undefined, assetCdn?: string): string | null {
  const url = String(image || "").trim();
  if (!url.startsWith("https://")) return null;
  const cdn = String(assetCdn || "").trim().replace(/\/+$/, "");
  if (cdn.startsWith("https://") && url.startsWith(STORAGE_PUBLIC) && !url.includes("?")) {
    const rest = url.slice(STORAGE_PUBLIC.length);
    if (CDN_BUCKETS.test(rest)) return `${cdn}/${rest}`;
  }
  return url;
}

const money = (value: number) => `${value.toLocaleString("ar-EG", { maximumFractionDigits: 2 })} ج.م`;

/** One line under the title, e.g. «بـ ٣٠ ج.م · اطلبه من سوبر ماركو». */
export function previewDescription(preview: ProductPreview): string {
  const price = Number(preview.price);
  const offer = Number(preview.offer_price);
  const order = `اطلبه من ${SITE_NAME}`;
  if (!Number.isFinite(price) || price <= 0) return order;
  const per = preview.weighted ? "الكيلو " : "";
  const line = Number.isFinite(offer) && offer > 0 && offer < price
    ? `عرض: ${per}بـ ${money(offer)} بدل ${money(price)}`
    : `${per}بـ ${money(price)}`;
  const store = String(preview.store_name || "").trim();
  return `${line} · ${store ? `من ${store} على ${SITE_NAME}` : order}`;
}

export const pageTitle = (preview: ProductPreview) => `${preview.name.trim()} | ${SITE_NAME}`;

const escapeHtml = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The <meta> tags that replace the shop-wide ones in index.html (values escaped). */
export function buildPreviewTags(
  preview: ProductPreview,
  link: ProductLink,
  options: { site: string; assetCdn?: string },
): string {
  const title = preview.name.trim();
  const description = previewDescription(preview);
  const url = canonicalUrl(options.site, link);
  const image = previewImageUrl(preview.image, options.assetCdn);
  const price = Number(preview.offer_price) > 0 && Number(preview.offer_price) < Number(preview.price)
    ? Number(preview.offer_price)
    : Number(preview.price);

  const tags: Array<[attribute: "name" | "property", key: string, value: string]> = [
    ["name", "description", description],
    ["property", "og:type", "product"],
    ["property", "og:site_name", SITE_NAME],
    ["property", "og:locale", "ar_EG"],
    ["property", "og:url", url],
    ["property", "og:title", title],
    ["property", "og:description", description],
  ];
  if (image) {
    tags.push(["property", "og:image", image], ["property", "og:image:alt", title]);
  }
  if (Number.isFinite(price) && price > 0) {
    tags.push(["property", "product:price:amount", String(price)], ["property", "product:price:currency", "EGP"]);
  }
  tags.push(
    // Product photos are square: the small card shows the whole photo (the large one would crop it).
    ["name", "twitter:card", "summary"],
    ["name", "twitter:title", title],
    ["name", "twitter:description", description],
  );
  if (image) tags.push(["name", "twitter:image", image]);

  return tags
    .map(([attribute, key, value]) => `<meta ${attribute}="${key}" content="${escapeHtml(value)}" />`)
    .join("\n    ");
}
