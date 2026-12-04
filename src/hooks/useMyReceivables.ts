import { useQuery } from '@tanstack/react-query';
import { useUser } from '@/contexts/UserContext';
import { supabase } from '@/lib/supabase';
import type { Receivables } from '@/lib/receivables';

const rpc = supabase.rpc.bind(supabase) as unknown as (name: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message?: string } | null }>;

/** Money data: its key is not in deviceQueryCache's saved lists, so it is never written to the phone. */
export function useMyReceivables() {
  const { user, authLoading } = useUser();
  return useQuery({
    queryKey: ['customer-credit', user?.id],
    enabled: !!user && !authLoading,
    queryFn: async () => {
      const { data, error } = await rpc('get_my_customer_receivables_v2', { p_limit: 300 });
      if (error) throw error;
      return data as Receivables;
    },
    staleTime: 5_000,
    refetchOnWindowFocus: true,
  });
}
