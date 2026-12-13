import { Bell, Gift, RotateCcw, Tag, Truck, UserRound, type LucideIcon } from 'lucide-react';
import { normalizeNotificationPath } from '@/features/notifications/contract';

export type NotificationTone = 'green' | 'gold' | 'blue' | 'mint' | 'red' | 'grey';

export type NotificationMeta = { label: string; icon: LucideIcon; tone: NotificationTone };

/** One look per notification type, shared by the page and the in-app pop-up. */
export function notificationMeta(category: string, severity?: string): NotificationMeta {
  const base: NotificationMeta =
    category === 'orders' ? { label: 'الطلبات', icon: Truck, tone: 'green' }
      : category === 'marketing' || category === 'offers' ? { label: 'العروض', icon: Tag, tone: 'gold' }
        : category === 'loyalty' ? { label: 'النقاط', icon: Gift, tone: 'gold' }
          : category === 'returns' ? { label: 'المرتجعات', icon: RotateCcw, tone: 'blue' }
            : category === 'customers' ? { label: 'حسابك', icon: UserRound, tone: 'mint' }
              : { label: 'إشعار', icon: Bell, tone: 'mint' };
  return severity === 'critical' ? { ...base, tone: 'red' } : base;
}

/** "من ٥ دقايق" style time, falling back to a date for older items. */
export function relativeTime(value: string, now = Date.now()): string {
  const time = new Date(value).getTime();
  if (!Number.isFinite(time)) return '';
  const minutes = Math.max(0, Math.round((now - time) / 60000));
  const n = (x: number) => x.toLocaleString('ar-EG');
  if (minutes < 1) return 'دلوقتي';
  if (minutes < 60) return minutes === 1 ? 'من دقيقة' : minutes === 2 ? 'من دقيقتين' : `من ${n(minutes)} دقايق`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return hours === 1 ? 'من ساعة' : hours === 2 ? 'من ساعتين' : `من ${n(hours)} ساعات`;
  try {
    return new Intl.DateTimeFormat('ar-EG', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(value));
  } catch {
    return '';
  }
}

export function notificationTarget(item: { action_url: string | null; metadata?: Record<string, unknown> }): string | null {
  // `/notifications/settings` (first-order thanks) is an alias of `/account/notifications`.
  if (item.action_url?.startsWith('/') && !item.action_url.startsWith('//')) return normalizeNotificationPath(item.action_url);
  const orderId = typeof item.metadata?.order_id === 'string' ? item.metadata.order_id : null;
  return orderId ? `/orders?order_id=${encodeURIComponent(orderId)}` : null;
}
