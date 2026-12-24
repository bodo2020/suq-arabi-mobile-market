import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import HomeSectionHeader, { HOME_SECTION_CARD } from '@/components/sections/HomeSectionHeader';
import { smartGroupArt } from '@/lib/smartGroupArt';
import { getSmartGroups } from '@/lib/smartShopping';
import './home-sections.css';

/**
 * "هتطبخ إيه النهارده؟": the store's ready recipes and occasions. Each one
 * opens its page, where the ingredients go to the bag together.
 */
export default function HomeRecipesRail({ title, subtitle }: { title?: string | null; subtitle?: string | null }) {
  const groups = useQuery({
    queryKey: ['ala-mazagak-groups-v1'],
    queryFn: getSmartGroups,
    staleTime: 30 * 60_000,
    refetchOnWindowFocus: false,
  });
  if (!groups.data || groups.data.length < 2) return null;

  return (
    <section className={HOME_SECTION_CARD}>
      <HomeSectionHeader title={title || 'هتطبخ إيه النهارده؟'} subtitle={subtitle || 'اختار الأكلة، ومكوناتها كلها في الشنطة'} />
      <div className="hide-scrollbar -mx-4 flex gap-2.5 overflow-x-auto px-4 pb-1 sm:-mx-5 sm:px-5" dir="rtl">
        {groups.data.map(group => {
          const [main, side] = smartGroupArt(group);
          return (
            <Link
              key={group.id}
              to={`/ala-mazagak/${group.slug}`}
              className="recipe-tile"
            >
              <span className="recipe-tile__text">
                <strong>{group.title_ar}</strong>
                <small>{group.subtitle_ar}</small>
              </span>
              <span className="recipe-tile__art" aria-hidden="true">
                {side && <img src={side} alt="" loading="lazy" decoding="async" draggable={false} className="recipe-tile__side" />}
                <img src={main} alt="" loading="lazy" decoding="async" draggable={false} className="recipe-tile__main" />
              </span>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
