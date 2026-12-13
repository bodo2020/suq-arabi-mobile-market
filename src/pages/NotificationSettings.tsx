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
import {
  setCustomerNotificationPreferencesV2,
  setMyNotificationTopic,
  type CustomerNotificationPreferencesV2,
  type NotificationTopic,
} from '@/services/notificationCenterV2';
import { getNativePushPermission, requestCustomerPushPermissionAndRegister } from '@/services/pushNotifications';
import { notificationKeys } from '@/features/notifications/queryKeys';
import { useNotificationPreferences, useNotificationTopics } from '@/features/notifications/useNotificationData';
import '@/features/notifications/notifications-v4.css';

type OsPermission = 'granted' | 'denied' | 'prompt' | 'unsupported' | 'loading';

type Row = {
  id: 'orders' | 'offers' | 'cart' | 'stock' | 'news';
  name: string;
  note: string;
  on: boolean;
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
  const preferences = useNotificationPreferences();
  const topics = useNotificationTopics();
  const os = useOsPermission();
  const [saving, setSaving] = useState<Row['id'] | null>(null);
  const [showSteps, setShowSteps] = useState(false);

  const savePreferences = async (input: Partial<Pick<CustomerNotificationPreferencesV2, 'push_enabled' | 'marketing_enabled'>>) => {
    const next = await setCustomerNotificationPreferencesV2(input);
    queryClient.setQueryData(notificationKeys.preferences(user?.id), next);
  };

  const saveTopic = async (topic: NotificationTopic, enabled: boolean) => {
    const next = await setMyNotificationTopic(topic, enabled);
    if (!next) throw new Error('TOPICS_NOT_AVAILABLE');
    queryClient.setQueryData(notificationKeys.topics(user?.id), next);
  };

  const prefs = preferences.data;
  const topicState = topics.data; // null = server doesn't have per-topic switches yet

  const rows: Row[] = prefs ? [
    {
      id: 'orders',
      name: 'حالة طلباتي',
      // The v2 preferences row only has one push switch for everything; say so when it's off.
      note: prefs.push_enabled ? 'لما الطلب يتأكد ويخرج ويوصل.' : 'مقفولة: مفيش أي إشعار هيوصل على الموبايل، هتلاقي كل حاجة هنا جوه التطبيق.',
      on: prefs.push_enabled,
      available: true,
      onToggle: next => savePreferences({ push_enabled: next }),
    },
    {
      id: 'offers',
      name: 'العروض والخصومات',
      note: 'عرضين في الأسبوع بالكتير.',
      on: prefs.marketing_enabled,
      available: true,
      onToggle: async next => {
        await savePreferences({ marketing_enabled: next });
        if (next && os.state === 'prompt') {
          const result = await requestCustomerPushPermissionAndRegister().catch(() => 'denied' as const);
          os.setState(result === 'granted' ? 'granted' : result === 'unsupported' ? 'unsupported' : 'denied');
        }
      },
    },
    {
      id: 'cart',
      name: 'تذكير السلة',
      note: topicState ? 'لو سبت حاجات في السلة ومكمّلتش الطلب.' : NOT_READY_NOTE,
      on: topicState?.cart_reminders ?? false,
      available: Boolean(topicState),
      onToggle: next => saveTopic('cart_reminders', next),
    },
    {
      id: 'stock',
      name: 'منتج رجع المخزن',
      note: 'للمنتجات اللي دوست فيها "بلّغني".',
      // Without the topics switch, back-in-stock follows the «بلّغني» you pressed on the product.
      on: topicState?.back_in_stock ?? true,
      available: Boolean(topicState),
      onToggle: next => saveTopic('back_in_stock', next),
    },
    {
      id: 'news',
      name: 'أخبار سوبر ماركو',
      note: topicState ? 'مواعيد جديدة، فروع، ومناسبات.' : NOT_READY_NOTE,
      on: topicState?.news ?? false,
      available: Boolean(topicState),
      onToggle: next => saveTopic('news', next),
    },
  ] : [];

  const toggle = async (row: Row) => {
    if (!row.available || !row.onToggle || saving) return;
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

            {preferences.isLoading ? (
              <div className="nv4-prefs__card" role="status" aria-label="جاري التحميل">
                {[0, 1, 2, 3, 4].map(index => <div key={index} className="nv4-prefs__skeleton" />)}
              </div>
            ) : preferences.isError || !prefs ? (
              <section role="alert" className="nt-empty">
                <h2>معرفناش نحمّل الإعدادات</h2>
                <p>راجع النت وجرّب تاني.</p>
                <Button className="mt-5 rounded-xl" onClick={() => void preferences.refetch()}>جرّب تاني</Button>
              </section>
            ) : (
              <div className="nv4-prefs__card">
                {rows.map(row => (
                  <div key={row.id} className={`nv4-prefs__row ${row.available ? '' : 'is-locked'}`}>
                    <div className="nv4-prefs__text">
                      <span className="nv4-prefs__name" id={`nv4-pref-${row.id}`}>{row.name}</span>
                      <span className="nv4-prefs__note">{row.note}</span>
                    </div>
                    {saving === row.id ? (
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

            <p className="nv4-prefs__footer">مش هنبعتلك عروض بالليل من 10 لـ 10 الصبح، ولا أكتر من عرضين في الأسبوع.</p>
          </div>
        )}
      </div>
    </MainLayout>
  );
}
