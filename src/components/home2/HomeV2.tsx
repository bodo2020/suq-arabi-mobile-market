import React from 'react';
import { useQuery } from '@tanstack/react-query';
import ActiveDeliveryStrip from '@/components/orders/ActiveDeliveryStrip';
import SeasonRail from '@/components/sections/SeasonRail';
import DynamicHomeSections from '@/components/sections/DynamicHomeSections';
import { inStockCounts, orderCategoriesForHome, useBranchCatalog } from '@/hooks/useBranchCatalog';
import { getCategories, getCurrentDeliveryBranchId } from '@/lib/supabase';
import QuickCategories from './QuickCategories';
import OffersBand from './OffersBand';
import TrustStrip from './TrustStrip';
import BundlesRail from './BundlesRail';
import AllCategoriesGrid from './AllCategoriesGrid';
import MiniCartBar from './MiniCartBar';
import './home2.css';

/**
 * The redesigned home body: prices on the first screen. Categories shrink to one
 * row of chips at the top (all of them at the bottom), today's offers come first,
 * then the published product rails from the POS home editor.
 */
const HomeV2 = () => {
  const branchQuery = useQuery({
    queryKey: ['delivery-branch-id'],
    queryFn: getCurrentDeliveryBranchId,
    staleTime: 30_000,
    refetchOnWindowFocus: true,
  });
  const categoriesQuery = useQuery({
    queryKey: ['categories'],
    queryFn: getCategories,
    staleTime: 300_000,
    refetchOnWindowFocus: false,
  });
  const catalogQuery = useBranchCatalog(true);
  const categories = React.useMemo(
    () => orderCategoriesForHome(categoriesQuery.data || [], catalogQuery.data ? inStockCounts(catalogQuery.data) : null),
    [categoriesQuery.data, catalogQuery.data],
  );

  return (
    <div className="home2" data-home-layout="v2">
      <QuickCategories categories={categories} loading={categoriesQuery.isLoading} />
      <div className="mb-4 empty:hidden"><ActiveDeliveryStrip /></div>
      <OffersBand branchId={branchQuery.data} />
      <DynamicHomeSections layout="v2" part="top" hidePromotions showBanners />
      <TrustStrip />
      <BundlesRail />
      <DynamicHomeSections layout="v2" part="bottom" hidePromotions showBanners />
      <SeasonRail />
      <AllCategoriesGrid categories={categories} />
      <MiniCartBar />
    </div>
  );
};

export default HomeV2;
