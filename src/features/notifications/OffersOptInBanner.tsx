import { useState } from 'react';
import { Bell, X } from 'lucide-react';
import { useUser } from '@/contexts/UserContext';
import BrandLoader from '@/components/ui/BrandLoader';
import { isOffersAskSnoozed } from './offersPromptPolicy';
import { readOffersPromptRecord, useOffersOptIn } from './useOffersOptIn';
import { useNotificationPreferences } from './useNotificationData';
import './notifications-v4.css';

/** Small banner on the Offers page for signed-in customers who haven't opted in to offers. */
export default function OffersOptInBanner() {
  const { user } = useUser();
  const preferences = useNotificationPreferences();
  const { accept, snooze, busy } = useOffersOptIn('banner');
  const [hidden, setHidden] = useState(false);

  if (!user || hidden || preferences.data?.marketing_enabled !== false) return null;
  if (isOffersAskSnoozed(readOffersPromptRecord('banner', user.id))) return null;

  const close = () => {
    snooze();
    setHidden(true);
  };

  return (
    <section className="nv4-optin-banner" aria-label="العروض على الموبايل">
      <span className="nv4-optin-banner__icon" aria-hidden="true"><Bell size={20} /></span>
      <div className="nv4-optin-banner__body">
        <strong>عايز تعرف العروض أول ما تنزل؟</strong>
        <span>عرضين في الأسبوع بالكتير، ومش بنبعت بالليل.</span>
        <button type="button" className="nv4-optin-banner__cta" onClick={() => void accept().then(ok => ok && setHidden(true))} disabled={busy}>
          {busy && <BrandLoader size="sm" />}
          بلّغني بالعروض
        </button>
      </div>
      <button type="button" className="nv4-optin-banner__close" onClick={close} aria-label="مش دلوقتي" disabled={busy}>
        <X size={18} />
      </button>
    </section>
  );
}
