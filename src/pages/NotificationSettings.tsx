import { useCallback, useEffect, useState } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { useQueryClient } from '@tanstack/react-query';
import MainLayout from '@/components/layout/MainLayout';
import TopNavBar from '@/components/layout/TopNavBar';
import BrandLoader from '@/components/ui/BrandLoader';
import { Button } from '@/components/ui/button';
import { useUser } from '@/contexts/UserContext';
import { useToast } from '@/hooks/use-toast';
import { APP_SETTINGS_STEPS, openAppSettings } from '@/lib/openAppSettings';
import { setMyNotificationTopics, type TopicsChange } from '@/services/notificationCenterV2';
import { getNativePushPermission, requestCustomerPushPermissionAndRegister } from '@/services/pushNotifications';
import { notificationKeys } from '@/features/notifications/queryKeys';
import { useNotificationTopics } from '@/features/notifications/useNotificationData';
import { prefsFooterText } from '@/features/notifications/contract';
import '@/features/notifications/notifications-v4.css';

type OsPermission = 'granted' | 'denied' | 'prompt' | 'unsupported' | 'loading';

type Row = {
  id: 'orders' | 'offers' | 'cart' | 'stock';
  name: string;
  note: string;
  /** null = info line, no switch (back in stock follows the «بلّغني» pressed on each product). */
  on: boolean | null;
  /** false = shown but can't be changed yet (server switch not live). */
  available: boolean;
  onToggle?: (next: boolean) => Promise<void>;
};

const NOT_READY_NOTE = 'هتقدر تتحكم فيها من هنا قريب.';

/** OS permission, re-read whenever the app comes back from Android settings. */
function useOsPermission() {
  const [state, setState] = useState<OsPermission>('loading');
  const refresh = useCallback(() => {
    void getNativePushPermission()
      .then(result => setState(result))
      .catch(() => setState('unsupported'));
  }, []);
  useEffect(() => {
    refresh();
    const onVisible = () => { if (document.visibilityState === 'visible') refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    let remove: (() => void) | undefined;
    void CapacitorApp.addListener('appStateChange', ({ isActive }) => { if (isActive) refresh(); })
      .then(handle => { remove = () => void handle.remove(); })
      .catch(() => undefined);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      remove?.();
    };
  }, [refresh]);
  return { state, refresh, setState };
}

/** Preference center (approved design AppPrefs) at /account/notifications. */
export default function NotificationSettings() {
  const { user, session, authLoading } = useUser();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const topics = useNotificationTopics();
  const os = useOsPermission();
  const [saving, setSaving] = useState<Row['id'] | null>(null);
  const [showSteps, setShowSteps] = useState(false);

  const saveTopics = async (change: TopicsChange) => {
    const next = await setMyNotificationTopics(change, 'app_settings');
    queryClient.setQueryData(notificationKeys.topics(user?.id), next);
  };

  const state = topics.data;

  const rows: Row[] = state ? [
    {
      id: 'orders',
      name: 'حالة طلباتي',
      // `push_enabled` is the one push switch on the server: off = nothing reaches the phone.
      note: state.push_enabled ? 'لما الطلب يتأكد ويخرج ويوصل.' : 'مقفولة: مفيش أي إشعار هيوصل على الموبايل، هتلاقي كل حاجة هنا جوه التطبيق.',
      on: state.push_enabled,
      available: true,
      onToggle: next => saveTopics({ push_enabled: next }),
    },
    {
      id: 'offers',
      name: 'العروض والخصومات',
      note: state.store_limits.offers_per_week === 2 ? 'عرضين في الأسبوع بالكتير.' : `${state.store_limits.offers_per_week} عروض في الأسبوع بالكتير.`,
      on: state.offers,
      available: true,
      onToggle: async next => {
        await saveTopics({ offers: next });
        if (next && os.state === 'prompt') {
          const result = await requestCustomerPushPermissionAndRegister().catch(() => 'denied' as const);
          os.setState(result === 'granted' ? 'granted' : result === 'unsupported' ? 'unsupported' : 'denied');
        }
      },
    },
    {
      id: 'cart',
      name: 'تذكير السلة',
      note: state.cart_reminders === null ? NOT_READY_NOTE : 'لو سبت حاجات في السلة ومكمّلتش الطلب.',
      on: state.cart_reminders ?? false,
      available: state.cart_reminders !== null,
      onToggle: next => saveTopics({ cart_reminders: next }),
    },
    {
      id: 'stock',
      name: 'منتج رجع المخزن',
      note: 'بيوصلك بس للمنتجات اللي دوست فيها "بلّغني".',
      on: null,
      available: false,
    },
  ] : [];

  const toggle = async (row: Row) => {
    if (!row.available || !row.onToggle || row.on === null || saving) return;
    setSaving(row.id);
    try {
      await row.onToggle(!row.on);
    } catch {
      toast({ title: 'معرفناش نحفظ التغيير', description: 'راجع النت وجرّب تاني.', variant: 'destructive' });
    } finally {
      setSaving(null);
    }
  };

  const openSettings = async () => {
    const opened = await openAppSettings();
    if (!opened) setShowSteps(true);
  };

  const enablePush = async () => {
    const result = await requestCustomerPushPermissionAndRegister().catch(() => 'denied' as const);
    os.setState(result === 'granted' ? 'granted' : result === 'unsupported' ? 'unsupported' : 'denied');
  };

  return (
    <MainLayout>
      <TopNavBar variant="title" hideLogo hideSearch hideCart pageTitle="إعدادات الإشعارات" showBackButton />
      <div className="mx-auto max-w-2xl px-4 py-4 sm:px-6" dir="rtl">
        {authLoading ? (
          <div className="flex min-h-64 items-center justify-center"><BrandLoader label="جاري التحميل" /></div>
        ) : !session || !user ? null : (
          <div className="nv4-prefs">
            {os.state === 'denied' && (
              <section className="nv4-os-banner" role="status">
                <span>إشعارات الموبايل مقفولة من إعدادات التليفون، فهتلاقي كل حاجة هنا جوه التطبيق بس.</span>
                <button type="button" className="nv4-os-banner__btn" onClick={() => void openSettings()}>افتحها من الإعدادات</button>
                {showSteps && <small>{APP_SETTINGS_STEPS}</small>}
              </section>
            )}
            {os.state === 'prompt' && (
              <section className="nv4-os-banner" role="status">
                <span>إشعارات الموبايل لسه مش متفعّلة، فهتلاقي كل حاجة هنا جوه التطبيق بس.</span>
                <button type="button" className="nv4-os-banner__btn" onClick={() => void enablePush()}>فعّلها</button>
              </section>
            )}

            {topics.isLoading ? (
              <div className="nv4-prefs__card" role="status" aria-label="جاري التحميل">
                {[0, 1, 2, 3].map(index => <div key={index} className="nv4-prefs__skeleton" />)}
              </div>
            ) : topics.isError || !state ? (
              <section role="alert" className="nt-empty">
                <h2>معرفناش نحمّل الإعدادات</h2>
                <p>راجع النت وجرّب تاني.</p>
                <Button className="mt-5 rounded-xl" onClick={() => void topics.refetch()}>جرّب تاني</Button>
              </section>
            ) : (
              <div className="nv4-prefs__card">
                {rows.map(row => (
                  <div key={row.id} className={`nv4-prefs__row ${row.available || row.on === null ? '' : 'is-locked'}`}>
                    <div className="nv4-prefs__text">
                      <span className="nv4-prefs__name" id={`nv4-pref-${row.id}`}>{row.name}</span>
                      <span className="nv4-prefs__note">{row.note}</span>
                    </div>
                    {row.on === null ? null : saving === row.id ? (
                      <span className="nv4-switch-slot"><BrandLoader size="sm" /></span>
                    ) : (
                      <button
                        type="button"
                        role="switch"
                        aria-checked={row.on}
                        aria-labelledby={`nv4-pref-${row.id}`}
                        aria-disabled={!row.available}
                        disabled={!row.available || Boolean(saving)}
                        onClick={() => void toggle(row)}
                        className={`nv4-switch ${row.on ? 'is-on' : ''}`}
                      >
                        <span className="nv4-switch__knob" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            <p className="nv4-prefs__footer">{prefsFooterText(state?.store_limits)}</p>
          </div>
        )}
      </div>
    </MainLayout>
  );
}
