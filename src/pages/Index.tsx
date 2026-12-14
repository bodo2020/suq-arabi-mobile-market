import React from 'react';
import { useNavigate } from 'react-router-dom';
import { MapPin } from 'lucide-react';
import MainLayout from '@/components/layout/MainLayout';
import TopNavBar from '@/components/layout/TopNavBar';
import StoreStructuredData from '@/components/seo/StoreStructuredData';
import DynamicHomeSections from '@/components/sections/DynamicHomeSections';
import ActiveDeliveryStrip from '@/components/orders/ActiveDeliveryStrip';
import SeasonRail from '@/components/sections/SeasonRail';
import { useCustomerDeliveryHeader } from '@/hooks/useCustomerDeliveryHeader';
import { cleanAddressLabel, readHomeLayout } from '@/components/home2/homeLayout';
import HomeErrorBoundary from '@/components/home2/HomeErrorBoundary';

const HomeV2 = React.lazy(() => import('@/components/home2/HomeV2'));

const Index = () => {
  const navigate = useNavigate();
  const {
    address,
    addressLabel,
    addressLoading,
    addressError,
    deliveryEstimateMinutes,
    openAddress,
  } = useCustomerDeliveryHeader('/');
  const [layout] = React.useState(readHomeLayout);
  const v2 = layout === 'v2';
  const shownAddress = v2 ? cleanAddressLabel(address) : address;
  const shownAddressLabel = v2 ? cleanAddressLabel(addressLabel) : addressLabel;

  const currentHome = (
    <>
      <div className="mb-5 empty:hidden"><ActiveDeliveryStrip /></div>
      <SeasonRail />
      <DynamicHomeSections hidePromotions showBanners />
    </>
  );

  return (
    <MainLayout>
      <StoreStructuredData />
      <TopNavBar
        variant="hero"
        homeHero
        onSearchFocus={() => navigate('/search', { state: { focusSearch: true } })}
        addressLabel={shownAddressLabel}
        addressLoading={addressLoading}
        deliveryEstimateMinutes={deliveryEstimateMinutes}
        onAddressClick={openAddress}
      />
      <div className="home-hero-content mx-auto max-w-7xl px-3 pb-10 pt-2 sm:px-4 md:pt-6">
        <button
          onClick={openAddress}
          className="mb-5 hidden w-full items-center gap-2 rounded-2xl md:flex border border-emerald-100 bg-white px-3 py-2 text-right transition hover:bg-brand-ivory focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
          aria-label={address ? 'تغيير عنوان التوصيل' : 'إضافة عنوان توصيل'}
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-cream text-brand-green"><MapPin size={19} /></span>
          <span className="shrink-0 text-xs text-gray-500">التوصيل إلى</span>
            <strong className="min-w-0 truncate text-sm font-bold text-primary">
              {addressLoading
                ? 'جاري تحميل عنوانك…'
                : addressError
                  ? 'تعذّر تحميل العنوان — اضغط للمراجعة'
                  : shownAddress || 'حدد عنوانك على الخريطة'}
            </strong>
        </button>

        {v2 ? (
          <HomeErrorBoundary fallback={currentHome}>
            <React.Suspense fallback={<div className="min-h-[60vh]" aria-busy="true" />}>
              <HomeV2 />
            </React.Suspense>
          </HomeErrorBoundary>
        ) : currentHome}
      </div>
    </MainLayout>
  );
};

export default Index;
