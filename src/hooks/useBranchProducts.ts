import { useMemo } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { getProductsByIds } from '@/lib/branchProductIds';
import type { Product } from '@/lib/supabase';
import { useBranchCatalog } from '@/hooks/useBranchCatalog';

type Options = {
  enabled?: boolean;
  /** Load the shared catalog first. Off: use it only when another screen already loaded it. */
  loadCatalog?: boolean;
  /** Query root: 'home-rail-products' is kept on the phone (deviceQueryCache), the default is not. */
  cacheRoot?: 'home-rail-products' | 'branch-products-by-ids';
};

/** The RPC answers any list, but a rail never needs more than this. */
const MAX_IDS = 80;

/**
 * Products for a list of ids (best sellers, usual products, season, "bought
 * together"...), with this branch's prices and stock, in the order given.
 *
 * The shared catalog holds only the newest 1000 products, so older ones (most
 * best sellers) are missing from it. What the catalog has is used as is; only
 * the missing ids are asked for.
 */
export function useBranchProducts(ids: string[] | undefined, options: Options = {}) {
  const { enabled = true, loadCatalog = true, cacheRoot = 'branch-products-by-ids' } = options;
  const wanted = useMemo(() => [...new Set(ids || [])].filter(Boolean).slice(0, MAX_IDS), [ids]);
  const active = enabled && wanted.length > 0;
  const catalog = useBranchCatalog(active && loadCatalog);

  const catalogById = useMemo(
    () => new Map((catalog.data || []).map(product => [product.id, product])),
    [catalog.data],
  );
  // Wait for the catalog (or its failure) before asking for the rest.
  const catalogReady = !loadCatalog || Boolean(catalog.data) || catalog.isError;
  const missing = useMemo(
    () => (catalogReady ? wanted.filter(id => !catalogById.has(id)).sort() : []),
    [catalogReady, wanted, catalogById],
  );

  const extra = useQuery({
    queryKey: [cacheRoot, catalog.branchId, missing],
    enabled: active && Boolean(catalog.branchId) && missing.length > 0,
    queryFn: () => getProductsByIds(missing),
    staleTime: 3 * 60_000,
    refetchOnWindowFocus: false,
    placeholderData: keepPreviousData,
  });

  const products = useMemo(() => {
    const extraById = new Map((extra.data || []).map(product => [product.id, product]));
    return wanted
      .map(id => catalogById.get(id) || extraById.get(id))
      .filter((product): product is Product => Boolean(product));
  }, [wanted, catalogById, extra.data]);

  return {
    products,
    /** Still finding out: nothing final to show yet. */
    loading: active && (catalog.branchLoading || !catalogReady || (missing.length > 0 && extra.isLoading)),
  };
}
