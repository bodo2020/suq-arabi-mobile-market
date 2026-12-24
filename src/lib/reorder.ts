import type { Product } from '@/lib/supabase';
import { hasBulkPurchase, isWeightedProduct } from '@/lib/productPurchase';

/** One line of a past order or cashier invoice, as get_my_purchase_history returns it. */
export type PastItem = {
  product_id?: string | null;
  name?: string | null;
  product_name?: string | null;
  quantity?: number | string | null;
  unit_of_measure?: string | null;
  is_bulk?: boolean | null;
  image_url?: string | null;
  source_kind?: 'owned' | 'marketplace' | null;
};

/** What is already in the bag (the parts reorder looks at). */
export type BagLine = {
  product: { id: string };
  quantity: number;
  is_bulk?: boolean;
  unit_of_measure?: string;
  commerce_source?: string;
};

export type ReorderLine = {
  product: Product;
  /** Pieces, cartons, or grams for weighed goods; only what has to be added. */
  quantity: number;
  is_bulk: boolean;
  weighted: boolean;
};

export type ReorderPlan = {
  add: ReorderLine[];
  /** In the bag already with the same quantity or more. */
  already: number;
  /** Names of products that cannot be ordered now. */
  missing: string[];
  /** Names of products with less stock than last time (the rest was added). */
  short: string[];
};

export const pastItemName = (item: PastItem) => String(item.name || item.product_name || '').trim() || 'منتج';

/** Ids of the store's own products in a past order (partner-store products need their own page). */
export const reorderableIds = (items: PastItem[]) => [...new Set(items
  .filter(item => item.source_kind !== 'marketplace')
  .map(item => String(item.product_id || ''))
  .filter(Boolean))];

const wantedQuantity = (item: PastItem, weighted: boolean) => {
  const quantity = Number(item.quantity || 0);
  if (!Number.isFinite(quantity) || quantity <= 0) return weighted ? 0 : 1;
  // Past orders keep weights in kilos; the bag counts grams.
  return weighted ? Math.round(quantity * 1000) : Math.max(1, Math.round(quantity));
};

/**
 * What to put in the bag to repeat a past order: today's products (prices and
 * stock of the branch now), never more than the stock, and only the difference
 * when some of it is in the bag already, so tapping twice changes nothing.
 */
export function planReorder(items: PastItem[], products: Product[], bag: BagLine[] = []): ReorderPlan {
  const byId = new Map(products.map(product => [product.id, product]));
  const lines = new Map<string, { item: PastItem; product: Product | undefined; bulk: boolean; weighted: boolean; wanted: number }>();

  for (const item of items) {
    const id = item.source_kind === 'marketplace' ? '' : String(item.product_id || '');
    const product = id ? byId.get(id) : undefined;
    const weighted = product ? isWeightedProduct(product) : item.unit_of_measure === 'weight';
    const bulk = Boolean(item.is_bulk) && !weighted;
    const key = id ? `${id}:${bulk}` : `name:${pastItemName(item)}`;
    const line = lines.get(key);
    const wanted = wantedQuantity(item, weighted);
    if (line) line.wanted += wanted;
    else lines.set(key, { item, product, bulk, weighted, wanted });
  }

  const plan: ReorderPlan = { add: [], already: 0, missing: [], short: [] };
  for (const { item, product, bulk, weighted, wanted } of lines.values()) {
    const name = product?.name || pastItemName(item);
    const pack = bulk ? Math.max(1, Number(product?.bulk_quantity || 1)) : 1;
    const stock = Math.max(0, Number(product?.quantity || 0));
    const available = weighted ? Math.floor(stock * 1000) : Math.floor(stock / pack);
    if (!product || available <= 0 || wanted <= 0 || (bulk && !hasBulkPurchase(product))) {
      plan.missing.push(name);
      continue;
    }
    const inBag = bag.find(line => line.product.id === product.id && Boolean(line.is_bulk) === bulk
      && line.commerce_source !== 'marketplace' && (line.unit_of_measure === 'weight') === weighted);
    const target = Math.min(wanted, available);
    const quantity = target - Number(inBag?.quantity || 0);
    if (quantity <= 0) { plan.already += 1; continue; }
    if (target < wanted) plan.short.push(name);
    plan.add.push({ product, quantity, is_bulk: bulk, weighted });
  }
  return plan;
}
