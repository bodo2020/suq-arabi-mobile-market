import { useMemo } from 'react';
import { ChevronLeft } from 'lucide-react';
import { Link } from 'react-router-dom';
import ProductRail, { ProductRailSkeleton } from '@/components/sections/ProductRail';
import { useBranchOffers } from '@/hooks/useBranchOffers';
import { offersCount } from '@/lib/arabicCount';
import { discountPercent } from '@/lib/offers';
import { pickForRail } from '@/lib/homeRanking';

const SHOWN = 12;
/** Fewer than this is not a section. */
const MIN_OFFERS = 3;

/**
 * "أقوى العروض" on the home page: the biggest real discounts of the branch, in
 * the offers page's green and gold so it stands out from the white rails.
 */
export default function HomeOffersRail({ title }: { title?: string | null }) {
  const { offers, isLoading } = useBranchOffers();
  // Best discounts first, with no more than two of the same product family.
  const shown = useMemo(() => {
    const picked = new Set(pickForRail(offers.slice(0, SHOWN * 2), { limit: SHOWN, rotation: 0 }).map(product => product.id));
    return offers.filter(product => picked.has(product.id));
  }, [offers]);

  if (!isLoading && shown.length < MIN_OFFERS) return null;
  const top = offers.reduce((max, product) => Math.max(max, discountPercent(product)), 0);

  return (
    <section
      className="relative overflow-hidden rounded-[28px] bg-[radial-gradient(120%_140%_at_100%_0%,#0b7a47_0%,#005931_55%,#004425_100%)] p-4 shadow-[0_12px_30px_rgba(0,89,49,0.20)] sm:p-5"
      aria-label={title || 'أقوى العروض'}
    >
      <span aria-hidden="true" className="pointer-events-none absolute -left-8 -top-12 h-36 w-36 rounded-full bg-[#FFC120]/15" />
      <span aria-hidden="true" className="pointer-events-none absolute -bottom-14 right-10 h-32 w-32 rounded-full bg-white/10" />
      <div className="relative mb-4 flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span aria-hidden="true" className="flex h-10 w-10 shrink-0 -rotate-6 items-center justify-center rounded-xl bg-[#FFC120] text-xl font-black text-[#005931]">٪</span>
          <div className="min-w-0">
            <h2 className="truncate text-[19px] font-black leading-7 text-white">{title || 'أقوى العروض'}</h2>
            <p className="text-xs font-semibold leading-5 text-white/80">
              {top > 0 ? <>خصومات لحد <b className="text-[#FFC120]">{top.toLocaleString('ar-EG')}٪</b></> : 'بنجهّز العروض…'}
            </p>
          </div>
        </div>
        {offers.length > 0 && (
          <Link
            to="/offers"
            className="flex min-h-9 shrink-0 items-center gap-0.5 rounded-full bg-white/15 px-3 text-xs font-extrabold text-white transition-transform active:scale-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
          >
            {offers.length > shown.length ? offersCount(offers.length) : 'عرض الكل'}
            <ChevronLeft size={15} strokeWidth={2.4} />
          </Link>
        )}
      </div>
      <div className="relative">
        {isLoading ? <ProductRailSkeleton /> : (
          <ProductRail
            products={shown}
            trailing={offers.length > shown.length ? (
              <Link to="/offers" className="flex w-[104px] shrink-0 flex-col items-center justify-center gap-2 rounded-[18px] bg-white/10 text-center text-white ring-1 ring-white/20 active:scale-95">
                <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#FFC120] text-[#005931]"><ChevronLeft size={22} strokeWidth={2.6} /></span>
                <span className="px-2 text-[13px] font-extrabold leading-5">كمان {offersCount(offers.length - shown.length)}</span>
              </Link>
            ) : undefined}
          />
        )}
      </div>
    </section>
  );
}
