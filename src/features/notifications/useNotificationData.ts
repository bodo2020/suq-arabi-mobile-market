import { useQuery } from '@tanstack/react-query';
import { useUser } from '@/contexts/UserContext';
import { supabase } from '@/lib/supabase';
import { useMyCustomerId } from '@/hooks/useMyCustomerId';
import {
  fetchUnreadCount,
  getCustomerNotificationPreferencesV2,
  getMyNotificationTopics,
} from '@/services/notificationCenterV2';
import { notificationKeys } from './queryKeys';

/** Unread badge. Realtime (NotificationHub) invalidates it; the poll is only a safety net. */
export function useUnreadCount() {
  const { user, session } = useUser();
  return useQuery({
    queryKey: notificationKeys.unread(user?.id),
    enabled: Boolean(user?.id && session),
    queryFn: fetchUnreadCount,
    staleTime: 30_000,
    refetchInterval: 5 * 60_000,
    refetchOnWindowFocus: true,
    retry: 1,
  });
}

export function useNotificationPreferences() {
  const { user, session } = useUser();
  return useQuery({
    queryKey: notificationKeys.preferences(user?.id),
    enabled: Boolean(user?.id && session),
    queryFn: getCustomerNotificationPreferencesV2,
    staleTime: 60_000,
    retry: 1,
  });
}

/** null = the topics RPC isn't on the server yet. */
export function useNotificationTopics() {
  const { user, session } = useUser();
  return useQuery({
    queryKey: notificationKeys.topics(user?.id),
    enabled: Boolean(user?.id && session),
    queryFn: getMyNotificationTopics,
    staleTime: 60_000,
    retry: 1,
  });
}

/** Has this customer received at least one delivered online order? (RLS: own orders only.) */
export function useHasDeliveredOrder(enabled = true) {
  const { user, session } = useUser();
  const customerId = useMyCustomerId(user?.id);
  return useQuery({
    queryKey: notificationKeys.deliveredOrder(user?.id),
    enabled: Boolean(enabled && user?.id && session && customerId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('online_orders')
        .select('id')
        .eq('customer_id', customerId!)
        .eq('status', 'delivered')
        .limit(1);
      if (error) throw error;
      return Array.isArray(data) && data.length > 0;
    },
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: true,
    retry: 1,
  });
}
