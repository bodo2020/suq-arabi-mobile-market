import React from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ChefHat, ClipboardList, Tv } from 'lucide-react';
import { getSmartGroups } from '@/lib/smartShopping';

/** «على مزاجك» ready-made baskets; each opens its page, where everything is added in one tap. */
const BundlesRail = () => {
  const groups = useQuery({ queryKey: ['ala-mazagak-groups-v1'], queryFn: getSmartGroups, staleTime: 300_000 });
  if (!groups.data?.length) return null;
  return (
    <section className="home2-section" aria-labelledby="home2-bundles">
      <div className="home2-head">
        <h2 id="home2-bundles" className="home2-title">على مزاجك</h2>
        <Link to="/search" className="home2-more">كل المجموعات ‹</Link>
      </div>
      <div className="home2-rail hide-scrollbar" dir="rtl">
        {groups.data.slice(0, 8).map(group => {
          const Icon = group.kind === 'recipe' ? ChefHat : group.kind === 'occasion' ? Tv : ClipboardList;
          return (
            <Link key={group.id} to={`/ala-mazagak/${group.slug}`} className="home2-bundle">
              <span className="home2-bundle__icon"><Icon size={22} strokeWidth={1.8} aria-hidden="true" /></span>
              <span className="home2-bundle__title">{group.title_ar}</span>
              <span className="home2-bundle__sub">{group.subtitle_ar}</span>
              <span className="home2-bundle__cta">شوف الحاجات وضيفها</span>
            </Link>
          );
        })}
      </div>
    </section>
  );
};

export default BundlesRail;
