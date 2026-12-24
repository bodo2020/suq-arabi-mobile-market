import React from 'react';
import { useQuery } from '@tanstack/react-query';
import HomeSectionHeader, { HOME_SECTION_CARD } from '@/components/sections/HomeSectionHeader';
import ProductRail from '@/components/sections/ProductRail';
import { supabase } from '@/lib/supabase';
import { inStock } from '@/hooks/useBranchCatalog';
import { useBranchProducts } from '@/hooks/useBranchProducts';

type Props = {
  /** The product being viewed, or everything in the bag. */
  productIds: string[];
  title: string;
  subtitle?: string;
  limit?: number;
  className?: string;
};

const rpc = supabase.rpc.bind(supabase) as unknown as (
  name: string,
  args: Record<string, unknown>,
) => Promise<{ data: unknown; error: { message: string } | null }>;

/**
 * "بيتشروا مع بعض": products other customers put in the same basket (from
 * real cashier invoices and online orders, rebuilt every night). Prices and
 * stock are the branch's own; nothing shows when there is nothing to say.
 */
export default function BoughtTogetherRail({ productIds, title, subtitle, limit = 10, className = 'mt-5' }: Props) {
  const ids = React.useMemo(() => [...new Set(productIds)].sort().slice(0, 40), [productIds]);
  const together = useQuery({
    queryKey: ['bought-together', ids],
    enabled: ids.length > 0,
    staleTime: 10 * 60_000,
    queryFn: async () => {
      const { data, error } = await rpc('get_bought_together_v1', { p_product_ids: ids, p_limit: 30 });
      if (error) return [] as string[]; // older database: simply no rail
      return (Array.isArray(data) ? data : []).map(row => String((row as { product_id: string }).product_id));
    },
  });

  // Only these products are asked for; the whole catalog is not loaded for ten cards.
  const { products } = useBranchProducts(together.data, { loadCatalog: false });
  const picks = React.useMemo(() => {
    const given = new Set(ids);
    return products.filter(product => !given.has(product.id) && inStock(product)).slice(0, limit);
  }, [products, ids, limit]);

  // Two products are not a rail.
  if (picks.length < 3) return null;

  return (
    <section className={`${className} ${HOME_SECTION_CARD}`} aria-label={title}>
      <HomeSectionHeader title={title} subtitle={subtitle} />
      <ProductRail products={picks} />
    </section>
  );
}
