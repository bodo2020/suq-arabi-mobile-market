import { useMemo } from 'react';
import { useQueries, useQuery } from '@tanstack/react-query';
import { CATALOG_IS_CUT_AT, inStock, inStockCounts } from '@/hooks/useBranchCatalog';
import { getBranchCatalog, getCurrentDeliveryBranchId, type MainCategory, type Product } from '@/lib/supabase';

/**
 * Orderable products per main section, or null until the catalog is known.
 * The shared catalog stops at the newest 1000 products, so a section that
 * looks empty in it is asked for by itself before a screen hides it.
 */
export function useSectionStock(categories: MainCategory[] | undefined, catalog: Product[] | undefined): Record<string, number> | null {
  const { data: branchId } = useQuery({ queryKey: ['delivery-branch-id'], queryFn: getCurrentDeliveryBranchId, staleTime: 30_000 });
  const known = useMemo(() => (catalog ? inStockCounts(catalog) : null), [catalog]);
  const unsure = known && catalog && catalog.length >= CATALOG_IS_CUT_AT
    ? (categories || []).filter(category => !known[category.id])
    : [];
  const checks = useQueries({
    queries: unsure.map(category => ({
      queryKey: ['categories', 'has-stock', branchId, category.id],
      queryFn: async () => (await getBranchCatalog({ mainCategoryId: category.id })).filter(inStock).length,
      staleTime: 10 * 60_000,
      refetchOnWindowFocus: false,
    })),
  });
  // A string, so the result changes only when an answer does.
  const answers = JSON.stringify(unsure.map((category, index) => [category.id, checks[index]?.data || 0]));
  return useMemo(() => {
    if (!known) return null;
    const stock = { ...known };
    for (const [id, count] of JSON.parse(answers) as [string, number][]) stock[id] = count;
    return stock;
  }, [known, answers]);
}
