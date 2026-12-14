import React from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import ProductCard from '@/components/ui/ProductCard';
import ProductCardSkeleton from '@/components/ui/ProductCardSkeleton';
import { getBranchOffers } from '@/lib/supabase';
import { getRegularVariants } from '@/utils/productUtils';
import { track } from '@/lib/analytics';
import { rankOffers } from './offerRanking';

/** Today's offers with their prices on the first screen; hidden when there are fewer than 3. */
const OffersBand = ({ branchId }: { branchId: string | null | undefined }) => {
  const offersQuery = useQuery({
    queryKey: ['home2-offers', branchId],
    queryFn: getBranchOffers,
    enabled: Boolean(branchId),
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });
  const ranked = React.useMemo(() => rankOffers(offersQuery.data || []), [offersQuery.data]);
  const total = (offersQuery.data || []).length;

  if (!branchId) return null;
  if (offersQuery.isLoading) {
    return (
      <section className="home2-offers" aria-busy="true">
        <div className="home2-head"><h2 className="home2-title">عروض النهارده</h2></div>
        <div className="home2-rail">{Array.from({ length: 3 }).map((_, i) => <div key={i} className="home2-rail__item"><ProductCardSkeleton /></div>)}</div>
      </section>
    );
  }
  if (ranked.length < 3) return null;

  return (
    <section className="home2-offers" aria-labelledby="home2-offers-title">
      <div className="home2-head">
        <h2 id="home2-offers-title" className="home2-title">عروض النهارده</h2>
        <Link to="/offers" className="home2-more" onClick={() => track('home_offers_see_all', { home_layout: 'v2' })}>
          {total > ranked.length ? `كل العروض (${total.toLocaleString('ar-EG')})` : 'كل العروض'} ‹
        </Link>
      </div>
      <div className="home2-rail hide-scrollbar" dir="rtl" onClickCapture={event => {
        const label = (event.target as Element | null)?.closest('button')?.getAttribute('aria-label') || '';
        if (label.startsWith('إضافة')) track('home_offer_add', { home_layout: 'v2' });
      }}>
        {getRegularVariants(ranked).map(product => (
          <div key={product.variantKey} className="home2-rail__item"><ProductCard product={product} /></div>
        ))}
      </div>
    </section>
  );
};

export default OffersBand;
