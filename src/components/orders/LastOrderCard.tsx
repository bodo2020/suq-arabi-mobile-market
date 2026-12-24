import { RotateCcw } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useRecentPurchases } from '@/hooks/useRecentPurchases';
import { useReorder } from '@/hooks/useReorder';
import { arabicCount, productsCount } from '@/lib/arabicCount';
import { productCardImage } from '@/lib/productCardImage';

const DAY = 24 * 60 * 60 * 1000;

function since(date: string): string {
  const then = new Date(date);
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(then).setHours(0, 0, 0, 0)) / DAY);
  if (!Number.isFinite(days)) return '';
  if (days <= 0) return 'النهارده';
  if (days === 1) return 'امبارح';
  if (days <= 30) return `من ${days === 2 ? 'يومين' : arabicCount(days, 'يوم', 'يومين', 'أيام')}`;
  return new Intl.DateTimeFormat('ar-EG', { day: 'numeric', month: 'long' }).format(then);
}

/** "آخر مشترياتك": repeat the last delivered order or store invoice in one tap. */
export default function LastOrderCard() {
  const navigate = useNavigate();
  const { inStore, repeatable } = useRecentPurchases();
  const { reorder, busyId, ready } = useReorder();
  // An order in progress has its own card; suggesting another one is noise.
  if (!repeatable || inStore.length) return null;

  const photos = repeatable.items.map(item => item.image_url).filter((url): url is string => Boolean(url)).slice(0, 3);
  const busy = busyId === repeatable.id;

  return (
    <section
      className="flex items-center gap-3 rounded-[22px] border border-[#dcefe4] bg-white p-3 shadow-[0_6px_20px_rgba(0,89,49,0.05)]"
      aria-label="آخر مشترياتك"
    >
      <button
        type="button"
        onClick={() => navigate(`/orders?order_id=${repeatable.order_group_id || repeatable.id}`)}
        className="flex min-w-0 flex-1 items-center gap-3 text-right"
      >
        {photos.length > 0 && (
          <span className="flex shrink-0 -space-x-4 space-x-reverse" aria-hidden="true">
            {photos.map((url, index) => (
              <span key={`${url}-${index}`} className="photo-surface flex h-11 w-11 items-center justify-center overflow-hidden rounded-2xl bg-white p-0.5 ring-1 ring-[#dcefe4]" style={{ zIndex: photos.length - index }}>
                <img src={productCardImage(url)} alt="" className="h-full w-full object-contain" loading="lazy" decoding="async" />
              </span>
            ))}
          </span>
        )}
        <span className="min-w-0">
          <strong className="block truncate text-[15px] font-black leading-6 text-[#005931]">آخر مشترياتك</strong>
          <small className="block truncate text-[11.5px] font-semibold text-slate-500">
            {[productsCount(repeatable.items.length), since(repeatable.created_at)].filter(Boolean).join(' · ')}
          </small>
        </span>
      </button>
      <button
        type="button"
        onClick={() => void reorder(repeatable.id, repeatable.items)}
        disabled={!ready || Boolean(busyId)}
        className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-2xl bg-[#FFC120] px-3.5 text-[13px] font-black text-[#005931] transition-transform active:scale-95 disabled:opacity-60"
      >
        <RotateCcw size={16} strokeWidth={2.6} className={busy ? 'animate-spin' : ''} />
        {busy ? 'بنجهّزه…' : 'اطلبه تاني'}
      </button>
    </section>
  );
}
