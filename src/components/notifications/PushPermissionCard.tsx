import { useEffect, useState } from 'react';
import { BellRing } from 'lucide-react';
import BrandLoader from '@/components/ui/BrandLoader';
import { useToast } from '@/hooks/use-toast';
import { getNativePushPermission, requestCustomerPushPermissionAndRegister } from '@/services/pushNotifications';
import { APP_SETTINGS_STEPS, openAppSettings } from '@/lib/openAppSettings';

type State = 'loading' | 'prompt' | 'denied' | 'hidden';

/**
 * Inbox: lets a customer turn phone notifications on when they choose to
 * (the app no longer shows the OS prompt by itself after sign-in).
 * Hidden on the web, in builds without push, and once permission is granted.
 */
export default function PushPermissionCard() {
  const { toast } = useToast();
  const [state, setState] = useState<State>('loading');
  const [busy, setBusy] = useState(false);
  const [showSteps, setShowSteps] = useState(false);

  useEffect(() => {
    let alive = true;
    void getNativePushPermission()
      .then(result => { if (alive) setState(result === 'prompt' ? 'prompt' : result === 'denied' ? 'denied' : 'hidden'); })
      .catch(() => { if (alive) setState('hidden'); });
    return () => { alive = false; };
  }, []);

  if (state === 'loading' || state === 'hidden') return null;

  const enable = async () => {
    setBusy(true);
    try {
      const result = await requestCustomerPushPermissionAndRegister();
      if (result === 'granted') {
        setState('hidden');
        toast({ title: 'تم تفعيل الإشعارات', description: 'هيوصلك تحديث طلبك على الموبايل أول بأول.' });
      } else {
        setState(result === 'denied' ? 'denied' : 'hidden');
      }
    } catch {
      toast({ title: 'تعذّر تفعيل الإشعارات', description: 'حاول تاني بعد شوية.', variant: 'destructive' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="flex items-start gap-3 rounded-2xl border border-emerald-100 bg-emerald-50 p-4 text-right">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-[#005931]"><BellRing size={20} aria-hidden="true" /></span>
      <div className="min-w-0 flex-1">
        <h2 className="text-sm font-extrabold text-[#10241a]">فعّل إشعارات الموبايل</h2>
        {state === 'prompt' ? (
          <>
            <p className="mt-1 text-[13px] leading-6 text-slate-600">عشان يوصلك تنبيه أول ما حالة طلبك تتغير.</p>
            <button
              type="button"
              onClick={() => void enable()}
              disabled={busy}
              className="mt-3 inline-flex min-h-10 items-center gap-2 rounded-xl bg-[#005931] px-4 text-sm font-bold text-white disabled:opacity-70"
            >
              {busy && <BrandLoader size="sm" tone="onGreen" />}
              {busy ? 'جاري التفعيل…' : 'فعّل الإشعارات'}
            </button>
          </>
        ) : (
          <>
            <p className="mt-1 text-[13px] leading-6 text-slate-600">إشعارات الموبايل مقفولة من إعدادات التليفون.</p>
            <button
              type="button"
              onClick={() => void openAppSettings().then(opened => { if (!opened) setShowSteps(true); })}
              className="mt-3 inline-flex min-h-10 items-center gap-2 rounded-xl bg-[#005931] px-4 text-sm font-bold text-white"
            >
              افتحها من الإعدادات
            </button>
            {showSteps && <p className="mt-2 text-[13px] leading-6 text-slate-600">{APP_SETTINGS_STEPS}</p>}
          </>
        )}
      </div>
    </section>
  );
}
