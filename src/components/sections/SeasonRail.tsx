import React from 'react';
import { useQuery } from '@tanstack/react-query';
import HomeSectionHeader, { HOME_SECTION_CARD } from '@/components/sections/HomeSectionHeader';
import ProductRail from '@/components/sections/ProductRail';
import { supabase } from '@/lib/supabase';
import { inStock, useBranchCatalog } from '@/hooks/useBranchCatalog';
import { useBranchProducts } from '@/hooks/useBranchProducts';

type SeasonRailData = { title: string; subtitle: string | null; days_until: number; product_ids: string[] };

const rpc = supabase.rpc.bind(supabase) as unknown as (
  name: string,
  args: Record<string, unknown>,
) => Promise<{ data: unknown; error: { message: string } | null }>;

const countdown = (days: number) => days <= 0 ? null : days === 1 ? 'فاضل يوم' : days === 2 ? 'فاضل يومين' : days <= 10 ? `فاضل ${days} أيام` : `فاضل ${days} يوم`;

/**
 * The store's season rail (رمضان، العيد...): the store switches a season on
 * once and the server shows it only inside its dates, so this simply renders
 * what comes back. Prices and stock are the branch's own.
 */
export default function SeasonRail() {
  const { branchId } = useBranchCatalog(false);
  const season = useQuery({
    queryKey: ['season-rail', branchId],
    enabled: Boolean(branchId),
    staleTime: 10 * 60_000,
    queryFn: async (): Promise<SeasonRailData | null> => {
      const { data, error } = await rpc('get_customer_season_rail_v1', { p_branch_id: branchId });
      if (error || !data || typeof data !== 'object') return null; // older database or no season now
      const raw = data as Record<string, unknown>;
      return {
        title: String(raw.title || ''),
        subtitle: raw.subtitle ? String(raw.subtitle) : null,
        days_until: Number(raw.days_until) || 0,
        product_ids: Array.isArray(raw.product_ids) ? raw.product_ids.map(String) : [],
      };
    },
  });

  const { products } = useBranchProducts(season.data?.product_ids);
  const picks = React.useMemo(() => products.filter(inStock).slice(0, 18), [products]);

  if (!season.data?.title || picks.length < 3) return null;
  const left = countdown(season.data.days_until);

  return (
    <section className={`season-rail mb-5 ${HOME_SECTION_CARD} border-[#F1DE9B] bg-[linear-gradient(180deg,#FFF6D6_0px,#ffffff_110px)]`} aria-label={season.data.title}>
      <HomeSectionHeader title={season.data.title} subtitle={[season.data.subtitle, left].filter(Boolean).join(' · ') || null} />
      <ProductRail products={picks} />
    </section>
  );
}
