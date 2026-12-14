import React from 'react';
import { Link } from 'react-router-dom';
import { useCart } from '@/contexts/useCart';
import { useIsMobile } from '@/hooks/use-mobile';
import { track } from '@/lib/analytics';
import { cartSavings } from './offerRanking';

const money = (value: number) => Number(value).toLocaleString('ar-EG', { maximumFractionDigits: 2 });

/** Bag summary floating above the bottom bar on phones, once something is in the bag. */
const MiniCartBar = () => {
  const { items, getTotalItems, getTotalPrice } = useCart();
  const mobile = useIsMobile();
  const count = getTotalItems();
  if (!mobile || count <= 0) return null;
  const saved = Math.round(cartSavings(items));
  return (
    <div className="home2-minicart" role="region" aria-label="ملخص الشنطة">
      <div className="home2-minicart__info">
        <strong>{count.toLocaleString('ar-EG')} {count === 1 ? 'حاجة' : 'حاجات'} · <bdi>{money(getTotalPrice())}</bdi> ج.م</strong>
        {saved > 0 && <span>وفّرت <bdi>{money(saved)}</bdi> ج</span>}
      </div>
      <Link to="/cart" className="home2-minicart__cta" onClick={() => track('home_minicart_open', { home_layout: 'v2', items: count })}>كمّل الطلب</Link>
    </div>
  );
};

export default MiniCartBar;
