import type { Product } from '@/lib/supabase';
import type { CartItem } from '@/contexts/cartTypes';

/** Money saved on one piece (or one kilo for weighed goods); 0 when there is no real discount. */
export function offerSaving(product: Product): number {
  const price = Number(product.price || 0);
  const offer = Number(product.offer_price || 0);
  return offer > 0 && offer < price ? price - offer : 0;
}

/** In-stock offers, biggest saving in pounds first, at most one of each product. */
export function rankOffers(products: Product[], limit = 16): Product[] {
  const seen = new Set<string>();
  return products
    .filter(product => Number(product.quantity || 0) > 0 && offerSaving(product) > 0)
    .sort((a, b) => offerSaving(b) - offerSaving(a) || String(a.name).localeCompare(String(b.name), 'ar'))
    .filter(product => (seen.has(product.id) ? false : (seen.add(product.id), true)))
    .slice(0, limit);
}

/** What the customer saved on discounted items in the bag (pieces and weighed goods; cartons are left out). */
export function cartSavings(items: CartItem[]): number {
  return items.reduce((sum, item) => {
    if (item.is_bulk || item.commerce_source === 'marketplace') return sum;
    const price = Number(item.product.price || 0);
    const offer = Number(item.product.offer_price || 0);
    if (!(offer > 0 && offer < price)) return sum;
    const units = item.unit_of_measure === 'weight' ? Number(item.quantity || 0) / 1000 : Number(item.quantity || 0);
    return sum + (price - offer) * units;
  }, 0);
}
