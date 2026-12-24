import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useUser } from '@/contexts/UserContext';
import { useToast } from '@/hooks/use-toast';
import { ToastAction } from '@/components/ui/toast';
import { supabase } from '@/lib/supabase';
import { notificationMeta, notificationTarget } from '@/lib/notificationMeta';
import { normalizeNotificationPath } from './contract';
import {
  fetchCustomerNotificationById,
  markNotificationOpened,
  type CustomerNotificationItemV2,
} from '@/services/notificationCenterV2';
import {
  attachCustomerPushListeners,
  refreshCustomerPushRegistration,
  type CustomerPushEvent,
} from '@/services/pushNotifications';
import { createToastDedupe } from './toastDedupe';
import { enqueuePushTap, takePushTaps } from './pushTapQueue';
import { notificationKeys } from './queryKeys';
import OffersOptInSheet from './OffersOptInSheet';
import '@/pages/notifications.css';

const storage = (): Storage | null => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

/**
 * The one place the customer app listens for notifications:
 * - push listeners attached at app start (before auth) so a tap that cold-starts the app isn't lost;
 * - push taps queued, then handled once auth is known: mark read + record the open, then navigate;
 * - ONE realtime subscription to `notification_realtime_signals_v2` (was two);
 * - ONE toast per notification (realtime and a foreground push used to race; TOAST_LIMIT is 1);
 * - token refresh after sign-in without any OS prompt (the soft offers sheet asks instead).
 */
export default function NotificationHub() {
  const { user, session, authLoading } = useUser();
  const userId = user?.id;
  const hasSession = Boolean(session);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const dedupeRef = useRef(createToastDedupe(60_000));
  const [tapTick, setTapTick] = useState(0);

  // Handlers read the latest values through a ref, so the listeners are attached exactly once.
  const latest = useRef({ navigate, toast, pathname, queryClient, userId });
  latest.current = { navigate, toast, pathname, queryClient, userId };

  const invalidateNotifications = () => {
    const { queryClient: client, userId: uid } = latest.current;
    void client.invalidateQueries({ queryKey: notificationKeys.unread(uid) });
    void client.invalidateQueries({ queryKey: notificationKeys.inbox(uid) });
  };

  const openFromToast = (item: Pick<CustomerNotificationItemV2, 'id' | 'action_url' | 'metadata'>) => {
    void markNotificationOpened(item.id, 'toast').finally(invalidateNotifications);
    const target = notificationTarget(item);
    latest.current.navigate(target || '/notifications');
  };

  const showToast = (input: {
    id: string | null;
    title: string;
    body?: string;
    category?: string;
    severity?: string;
    target: string | null;
  }) => {
    // The inbox is on screen and updates itself; a pop-up on top would repeat it.
    if (latest.current.pathname === '/notifications') return;
    const meta = notificationMeta(input.category || '', input.severity);
    const Icon = meta.icon;
    latest.current.toast({
      title: (
        <span className="nt-toast-title">
          <span className={`nt-icon nt-icon--${meta.tone}`}><Icon size={17} /></span>
          {input.title}
        </span>
      ) as unknown as string,
      description: input.body || undefined,
      action: input.id || input.target ? (
        <ToastAction
          altText="افتح الإشعار"
          onClick={() => {
            if (input.id) openFromToast({ id: input.id, action_url: input.target, metadata: {} });
            else if (input.target) latest.current.navigate(normalizeNotificationPath(input.target));
          }}
        >
          افتح
        </ToastAction>
      ) : undefined,
    });
  };

  const onForegroundPush = (event: CustomerPushEvent) => {
    invalidateNotifications();
    const key = event.notificationId || `push:${event.title || ''}|${event.body || ''}`;
    if (!dedupeRef.current.claim(key)) return;
    showToast({
      id: event.notificationId || null,
      title: event.title || 'سوبر ماركو',
      body: event.body,
      target: event.actionUrl || null,
    });
  };

  const onPushTap = (event: CustomerPushEvent) => {
    const store = storage();
    const tap = { notificationId: event.notificationId || null, actionUrl: event.actionUrl || null, at: Date.now() };
    if (store) enqueuePushTap(store, tap);
    setTapTick(value => value + 1);
  };

  const handlers = useRef({ onForegroundPush, onPushTap });
  handlers.current = { onForegroundPush, onPushTap };

  // 1) Push listeners: once, at app start, whatever the auth state.
  useEffect(() => {
    let disposed = false;
    let detach: (() => Promise<void>) | undefined;
    void attachCustomerPushListeners({
      onReceived: event => handlers.current.onForegroundPush(event),
      onAction: event => handlers.current.onPushTap(event),
      onError: error => {
        const message = String((error as { message?: string })?.message || error || '');
        if (!message.includes('PUSH_PERMISSION_DENIED')) console.warn('Optional push setup failed:', error);
      },
    }).then(fn => {
      if (disposed) void fn();
      else detach = fn;
    }).catch(error => console.warn('Optional push is not available:', error));
    return () => {
      disposed = true;
      void detach?.();
    };
  }, []);

  // 2) Signed in: refresh the FCM token if permission was already granted. Never prompts.
  useEffect(() => {
    if (authLoading || !userId) return;
    void refreshCustomerPushRegistration().catch(error => console.warn('Push token refresh failed:', error));
  }, [authLoading, userId]);

  // 3) Handle queued push taps once we know who is signed in (covers cold start).
  useEffect(() => {
    if (authLoading) return;
    const store = storage();
    if (!store) return;
    const taps = takePushTaps(store);
    if (!taps.length) return;
    if (userId) {
      const ids = [...new Set(taps.map(tap => tap.notificationId).filter((id): id is string => Boolean(id)))];
      void Promise.all(ids.map(id => markNotificationOpened(id, 'push'))).finally(invalidateNotifications);
    }
    const last = taps[taps.length - 1];
    const target = last.actionUrl || (last.notificationId ? '/notifications' : null);
    if (target) latest.current.navigate(normalizeNotificationPath(target));
  }, [authLoading, userId, tapTick]);

  // 4) The single realtime subscription.
  useEffect(() => {
    if (authLoading || !userId || !hasSession) return;
    const channel = supabase
      .channel(`customer-notifications:${userId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'notification_realtime_signals_v2',
          filter: `recipient_user_id=eq.${userId}`,
        },
        payload => {
          const signal = payload.new as { notification_id?: string; audience?: string };
          if (signal.audience && signal.audience !== 'customer') return;
          const client = latest.current.queryClient;
          invalidateNotifications();
          // Order notifications usually mean the order changed: refresh the order screens too.
          void client.invalidateQueries({ queryKey: ['purchase-history', userId] });
          void client.invalidateQueries({ queryKey: ['home-last-purchases', userId] });
          void client.invalidateQueries({ queryKey: ['orders', userId] });
          void client.invalidateQueries({ queryKey: notificationKeys.deliveredOrder(userId) });

          const id = signal.notification_id;
          if (!id || !dedupeRef.current.claim(id)) return;
          void fetchCustomerNotificationById(id)
            .then(item => {
              if (!item) return;
              showToast({
                id: item.id,
                title: item.title || 'إشعار جديد',
                body: item.body,
                category: item.category,
                severity: item.severity,
                target: notificationTarget(item),
              });
            })
            .catch(() => undefined);
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- handlers read fresh values through refs
  }, [authLoading, userId, hasSession]);

  return userId ? <OffersOptInSheet /> : null;
}
