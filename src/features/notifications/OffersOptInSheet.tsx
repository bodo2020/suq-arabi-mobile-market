import { useEffect, useState } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { Bell } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { useUser } from '@/contexts/UserContext';
import BrandLoader from '@/components/ui/BrandLoader';
import { shouldShowOffersPrompt } from './offersPromptPolicy';
import { readOffersPromptRecord, useOffersOptIn } from './useOffersOptIn';
import { useHasDeliveredOrder, useNotificationPreferences } from './useNotificationData';
import './notifications-v4.css';

/** Calm pages only: never over checkout, sign-in or the cart. */
const PROMPT_PATHS = ['/', '/orders', '/notifications', '/account'];

/**
 * «تحب نبلّغك بالعروض؟» (approved design AppPrompt): once, after the customer's first delivered order,
 * and only if they haven't opted in to offers. Replaces the OS permission prompt that used to pop up
 * 2.5 s after sign-in.
 */
export default function OffersOptInSheet() {
  const { user } = useUser();
  const { pathname } = useLocation();
  const preferences = useNotificationPreferences();
  const marketingOff = preferences.data?.marketing_enabled === false;
  const delivered = useHasDeliveredOrder(marketingOff);
  const { accept, snooze, busy } = useOffersOptIn('sheet');
  const [open, setOpen] = useState(false);
  const [dismissedThisSession, setDismissedThisSession] = useState(false);

  const eligible = !dismissedThisSession
    && PROMPT_PATHS.includes(pathname)
    && shouldShowOffersPrompt({
      marketingEnabled: preferences.data?.marketing_enabled,
      hasDeliveredOrder: delivered.data === true,
      record: readOffersPromptRecord('sheet', user?.id),
    });

  useEffect(() => {
    if (!eligible || open) return;
    // Let the page settle first; a sheet over a half-drawn screen feels like an ad.
    const timer = window.setTimeout(() => setOpen(true), 1500);
    return () => window.clearTimeout(timer);
  }, [eligible, open]);

  const later = () => {
    snooze();
    setDismissedThisSession(true);
    setOpen(false);
  };

  const yes = async () => {
    const saved = await accept();
    if (saved) {
      setDismissedThisSession(true);
      setOpen(false);
    }
  };

  return (
    <DialogPrimitive.Root open={open} onOpenChange={next => { if (!next) later(); }}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="nv4-sheet-overlay" />
        <DialogPrimitive.Content className="nv4-sheet" dir="rtl" aria-describedby="nv4-offers-sheet-text">
          <span className="nv4-sheet__grip" aria-hidden="true" />
          <span className="nv4-sheet__icon" aria-hidden="true"><Bell size={32} /></span>
          <DialogPrimitive.Title className="nv4-sheet__title">تحب نبلّغك بالعروض؟</DialogPrimitive.Title>
          <p id="nv4-offers-sheet-text" className="nv4-sheet__text">
            عرضين في الأسبوع بالكتير، ومش بنبعت بالليل. تقدر تقفلها في أي وقت من صفحة الإشعارات.
          </p>
          <button type="button" className="nv4-btn nv4-btn--primary" onClick={() => void yes()} disabled={busy}>
            {busy && <BrandLoader size="sm" tone="onGreen" />}
            أيوه، بلّغني
          </button>
          <button type="button" className="nv4-btn nv4-btn--quiet" onClick={later} disabled={busy}>مش دلوقتي</button>
          <p className="nv4-sheet__fine">لو دوست "أيوه" والموبايل لسه مش سامح بالإشعارات، هيسألك التليفون بعدها.</p>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
