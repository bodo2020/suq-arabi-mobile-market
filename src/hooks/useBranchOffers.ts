import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getBranchOffers } from '@/lib/supabase';
import { rankOffers } from '@/lib/offers';

/**
 * Every product on offer in the delivering branch, biggest discount first.
 * The branch catalog holds only the newest 1000 products, so picking offers
 * out of it misses most of them; this reads the offers list itself (the same
 * saved copy the offers page uses).
 */
export function useBranchOffers(enabled = true) {
  const query = useQuery({
    queryKey: ['offers-catalog'],
    queryFn: getBranchOffers,
    enabled,
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });
  const offers = useMemo(() => rankOffers(query.data || []), [query.data]);
  return { ...query, offers };
}
