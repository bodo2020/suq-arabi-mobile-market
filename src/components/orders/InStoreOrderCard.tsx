import { ChevronLeft, ClipboardCheck, ShoppingBasket } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import OrderProgress from '@/components/orders/OrderProgress';
import { useRecentPurchases } from '@/hooks/useRecentPurchases';

const TITLES: Record<string, { title: string; note: string }> = {
  pending: { title: 'وصلنا طلبك', note: 'بنراجعه دلوقتي وهنأكده' },
  confirmed: { title: 'طلبك اتأكد', note: 'داخل على التجهيز' },
  preparing: { title: 'بنجهّز طلبك', note: 'بنجمع المنتجات بعناية' },
  ready: { title: 'طلبك جاهز', note: 'مستني يخرج للتوصيل' },
};

/**
 * Home card from the moment an order is placed until it leaves the store
 * (then ActiveDeliveryStrip shows the driver and the confirmation code).
 */
export default function InStoreOrderCard() {
  const navigate = useNavigate();
  const { inStore } = useRecentPurchases();
  if (!inStore.length) return null;

  return (
    <div className="space-y-2">
      {inStore.slice(0, 2).map(order => {
        const text = TITLES[order.status] || TITLES.pending;
        const Icon = order.status === 'pending' || order.status === 'confirmed' ? ClipboardCheck : ShoppingBasket;
        return (
          <button
            key={order.id}
            type="button"
            onClick={() => navigate(`/orders?order_id=${order.order_group_id || order.id}`)}
            className="block w-full rounded-[22px] border border-[#dcefe4] bg-white p-3 text-right shadow-[0_6px_20px_rgba(0,89,49,0.07)] transition-transform active:scale-[0.99]"
          >
            <span className="flex items-center gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#005931] text-[#FFC120]"><Icon size={22} /></span>
              <span className="min-w-0 flex-1">
                <strong className="block text-[15px] font-black leading-6 text-[#005931]">{text.title}</strong>
                <small className="block truncate text-[11.5px] font-semibold text-slate-500">{text.note}</small>
              </span>
              <span className="flex shrink-0 items-center gap-0.5 text-xs font-extrabold text-[#005931]">تابعه<ChevronLeft size={15} strokeWidth={2.4} /></span>
            </span>
            <OrderProgress status={order.status} className="mt-3" />
          </button>
        );
      })}
    </div>
  );
}
