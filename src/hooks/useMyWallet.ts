import { useQuery } from '@tanstack/react-query';
import { useUser } from '@/contexts/UserContext';
import { supabase } from '@/lib/supabase';
import type { CustomerWallet } from '@/lib/receivables';

const rpc = supabase.rpc.bind(supabase) as unknown as (name: string) => Promise<{ data: unknown; error: { message?: string } | null }>;

/** Money data: its key is not in deviceQueryCache's saved lists, so it is never written to the phone. */
export function useMyWallet() {
  const { user, authLoading } = useUser();
  return useQuery({
    queryKey: ['customer-wallet', user?.id],
    enabled: !!user && !authLoading,
    queryFn: async () => {
      const { data, error } = await rpc('get_my_customer_wallet_v1');
      if (error) throw error;
      return data as CustomerWallet;
    },
    staleTime: 5_000,
    refetchOnWindowFocus: true,
  });
}
