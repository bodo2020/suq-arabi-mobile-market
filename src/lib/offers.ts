import type { Product } from '@/lib/supabase';
import { productUnitPrice } from '@/lib/productPurchase';

/** Discount as a fraction of the normal price (0 when the product is not on offer). */
export const discountShare = (product: Product) => {
  const price = Number(product.price || 0);
  return price > 0 ? Math.max(0, 1 - productUnitPrice(product) / price) : 0;
};

export const discountPercent = (product: Product) => Math.round(discountShare(product) * 100);

/** Offers a customer can order now, biggest discount first; products with a photo come before the rest. */
export function rankOffers(products: Product[]): Product[] {
  const hasPhoto = (product: Product) => Number(Boolean(product.image_urls?.some(Boolean)));
  return products
    .filter(product => Number(product.quantity || 0) > 0 && discountShare(product) > 0)
    .sort((a, b) => hasPhoto(b) - hasPhoto(a) || discountShare(b) - discountShare(a));
}
