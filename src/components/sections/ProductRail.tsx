import React from 'react';
import ProductCard from '@/components/ui/ProductCard';
import ProductCardSkeleton from '@/components/ui/ProductCardSkeleton';
import type { Product } from '@/lib/supabase';
import { getRegularVariants } from '@/utils/productUtils';

/**
 * Swipeable product row inside a HOME_SECTION_CARD. It runs to the card's
 * edges, so on a phone three whole cards show and the fourth peeks in (the
 * card width is in product-card-layout.css).
 */
const RAIL = 'hide-scrollbar -mx-4 flex gap-3 overflow-x-auto px-4 pb-3 sm:-mx-5 sm:px-5';

export default function ProductRail({ products, trailing }: { products: Product[]; trailing?: React.ReactNode }) {
  return (
    <div className={RAIL} dir="rtl">
      {getRegularVariants(products).map(product => (
        <div key={product.variantKey} className="w-[112px] shrink-0 sm:w-[148px]"><ProductCard product={product} /></div>
      ))}
      {trailing}
    </div>
  );
}

export function ProductRailSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="-mx-4 flex gap-3 overflow-hidden px-4 pb-3 sm:-mx-5 sm:px-5" aria-hidden="true">
      {Array.from({ length: count }).map((_, index) => (
        <div key={index} className="w-[112px] shrink-0 sm:w-[148px]"><ProductCardSkeleton /></div>
      ))}
    </div>
  );
}
