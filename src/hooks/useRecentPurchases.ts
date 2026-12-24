import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { useUser } from '@/contexts/UserContext';
import { reorderableIds, type PastItem } from '@/lib/reorder';

export type RecentPurchase = {
  id: string;
  source_channel: 'store' | 'online';
  status: string;
  total: number | string;
  items: PastItem[];
  tracking_number: string | null;
  created_at: string;
  order_group_id?: string | null;
};

export const recentPurchasesKey = (userId?: string) => ['home-last-purchases', userId];

/** Placed, and still inside the store. Once it leaves, the delivery strip takes over. */
const IN_STORE = new Set(['pending', 'confirmed', 'preparing', 'ready']);
/** An order nobody closed days ago is not "on its way" any more. */
const FRESH_MS = 48 * 60 * 60 * 1000;
/** Suggest repeating an order only when it has at least this many of the store's products. */
const MIN_REORDER_PRODUCTS = 2;

const rpc = supabase.rpc.bind(supabase) as unknown as (
  name: string,
  args: Record<string, unknown>,
) => Promise<{ data: unknown; error: { message: string } | null }>;

const itemsOf = (value: unknown): PastItem[] => Array.isArray(value)
  ? value as PastItem[]
  : value && typeof value === 'object' ? Object.values(value as Record<string, PastItem>) : [];

export const isInStore = (purchase: Pick<RecentPurchase, 'source_channel' | 'status' | 'created_at'>, now = Date.now()) =>
  purchase.source_channel === 'online' && IN_STORE.has(purchase.status) && now - new Date(purchase.created_at).getTime() < FRESH_MS;

/** The signed-in customer's last few purchases, for the home page. */
export function useRecentPurchases() {
  const { user, session } = useUser();
  const query = useQuery({
    queryKey: recentPurchasesKey(user?.id),
    enabled: Boolean(user?.id && session),
    queryFn: async (): Promise<RecentPurchase[]> => {
      const { data, error } = await rpc('get_my_purchase_history', { p_limit: 8 });
      if (error) throw error;
      return (Array.isArray(data) ? data : []).map(row => ({ ...(row as RecentPurchase), items: itemsOf((row as RecentPurchase).items) }));
    },
    staleTime: 30_000,
    // Order notifications refresh this at once (NotificationHub); the timer is only the backup.
    refetchInterval: current => (current.state.data?.some(row => isInStore(row)) ? 60_000 : false),
    refetchOnWindowFocus: true,
  });

  return useMemo(() => {
    const rows = query.data || [];
    return {
      inStore: rows.filter(row => isInStore(row)),
      /** Newest finished purchase worth repeating. */
      repeatable: rows.find(row => (row.source_channel === 'store' || row.status === 'delivered')
        && reorderableIds(row.items).length >= MIN_REORDER_PRODUCTS) || null,
    };
  }, [query.data]);
}
