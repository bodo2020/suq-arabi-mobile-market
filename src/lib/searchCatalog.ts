import { getBranchCatalog, getCurrentDeliveryBranchId, supabase, type Product } from '@/lib/supabase';
import { fuzzyFindProducts } from '@/lib/fuzzySearch';
import { rankSearchProducts, searchAlternates, relatedSearches, type SearchMatchProduct } from '@/lib/arabicSearch';
import { cdnSearchIndex } from '@/lib/catalogCdn';
import { searchIndex, type IndexMatch } from '@/lib/deviceSearch';

const rpc = supabase.rpc.bind(supabase) as unknown as (
  name: string,
  args: Record<string, unknown>,
) => Promise<{ data: unknown; error: { message: string } | null }>;

async function requireDeliveryBranchId() {
  const branchId = await getCurrentDeliveryBranchId();
  if (!branchId) throw new Error('DELIVERY_ADDRESS_REQUIRED');
  return branchId;
}

async function searchOwnedProducts(branchId: string, query: string, limit: number): Promise<Product[]> {
  const result = await rpc('search_customer_smart_catalog_v1', {
    p_branch_id: branchId,
    p_search: query.trim(),
    p_limit: Math.min(300, Math.max(1, limit)),
  });
  if (!result.error) return (Array.isArray(result.data) ? result.data : []) as Product[];

  // The mobile app must remain compatible with an older database until the
  // new migration has been applied. Preserve existing stock-aware fallback.
  console.warn('Smart search RPC unavailable; falling back to legacy branch search', result.error.message);
  const legacy = await rpc('search_customer_branch_catalog_v1', {
    p_branch_id: branchId,
    p_search: query.trim() || null,
    p_barcode: null,
    p_limit: Math.min(300, Math.max(1, limit)),
  });
  if (legacy.error) throw legacy.error;
  return (Array.isArray(legacy.data) ? legacy.data : []) as Product[];
}

// Terms come from the database so stores can add thousands of safe regional aliases
// without publishing a new Android/web build. Small in-memory cache limits typing traffic.
const queryAliasCache = new Map<string, { at: number; terms: string[] }>();

async function getSearchSynonyms(query: string, max: number): Promise<string[]> {
  const local = searchAlternates(query);
  const cached = queryAliasCache.get(query);
  if (cached && Date.now() - cached.at < 300000) return cached.terms.slice(0, max);
  let remote: string[] = [];
  try {
    const result = await rpc('customer_search_expand_query_v2', {
      p_search: query, p_country_code: 'EG', p_limit: 7,
    });
    if (!result.error && Array.isArray(result.data)) {
      remote = (result.data as Array<{ alternative?: unknown }>)
        .map(row => row.alternative).filter((term): term is string => typeof term === 'string');
    }
  } catch {
    // Older DBs still have the comprehensive bundled Egyptian vocabulary.
  }
  const terms = [...new Set([...local, ...remote].map(t => t.trim()))]
    .filter(t => t.length >= 2 && t !== query && t.length <= 120)
    .slice(0, 7);
  if (queryAliasCache.size >= 120) queryAliasCache.clear();
  queryAliasCache.set(query, { at: Date.now(), terms });
  return terms.slice(0, max);
}

// Search by meaning (Gemini embeddings on the server): "حاجة للفطار" finds
// فول / جبنة / عيش even when no product name contains those words. Product ids
// only; prices and stock always come from the branch catalog below.
const meaningCache = new Map<string, { at: number; items: Array<{ id: string; score: number }> }>();

async function findByMeaning(query: string): Promise<Array<{ id: string; score: number }>> {
  const key = query.trim().toLowerCase();
  const cached = meaningCache.get(key);
  if (cached && Date.now() - cached.at < 600000) return cached.items;
  try {
    const call = supabase.functions.invoke('semantic-product-search', { body: { query: key, limit: 30 } });
    const timeout = new Promise<null>(resolve => setTimeout(() => resolve(null), 4500));
    const result = await Promise.race([call, timeout]);
    const items = result && !result.error && Array.isArray((result.data as { items?: unknown })?.items)
      ? ((result.data as { items: Array<{ id: string; score: number }> }).items)
      : [];
    if (meaningCache.size >= 100) meaningCache.clear();
    if (result) meaningCache.set(key, { at: Date.now(), items });
    return items;
  } catch {
    return [];
  }
}

/** Match exact products first, safe Egyptian synonyms next and labelled related
 * categories last. All three passes use the actual branch-scoped catalog. */
export async function searchBranchProductsIncludingUnavailable(
  query: string,
  limit = 150,
  includeSynonyms = true,
  onMore?: (products: Product[]) => void,
): Promise<Product[]> {
  const cleaned = query.trim().slice(0, 120);
  if (!cleaned) return [];
  const branchId = await requireDeliveryBranchId();
  const count = Math.min(200, Math.max(1, limit));
  // Only for a submitted search (full results), never for the suggestions shown
  // while typing: every new phrase costs one Gemini call.
  const wantsMeaning = includeSynonyms && count >= 12 && cleaned.length >= 3 && !/^\d+$/.test(cleaned);
  const onDevice = await searchOnDevice(branchId, cleaned, count, includeSynonyms, wantsMeaning, onMore)
    .catch(error => { console.warn('Device search unavailable, using the server', error); return null; });
  if (onDevice) return onDevice;

  // Server search (no CDN index). Meaning started now so its wait overlaps the name searches.
  const meaning = wantsMeaning ? findByMeaning(cleaned) : Promise.resolve([]);
  const [owned, discovery] = await Promise.all([
    searchOwnedProducts(branchId, cleaned, count),
    getBranchCatalog({ search: cleaned, limit: count }),
  ]);
  const merged = new Map<string, SearchMatchProduct>();
  // A product may have marketplace offers; preserve the original source row.
  const keyFor = (product: Product) => product.commerce_source === 'marketplace'
    ? product.id + ':' + (product.marketplace_listing_id || product.marketplace_branch_id || 'marketplace')
    : product.id;
  for (const row of [...owned, ...discovery]) {
    const key = keyFor(row);
    if (!merged.has(key)) merged.set(key, { ...row, search_match_type: 'direct' });
  }

  // Unlike the previous implementation, aliases are searched even when
  // the primary term returned 4+ items (e.g. "حليب" also finds "لبن").
  // Do not expand barcode searches or the live, rapidly-typed 2-letter query.
  if (includeSynonyms && cleaned.length >= 3 && !/^\d+$/.test(cleaned)) {
    const addSecondary = async (alternate: string, kind: 'synonym' | 'related', perSourceLimit: number) => {
      try {
        const [moreOwned, moreDiscovery] = await Promise.all([
          searchOwnedProducts(branchId, alternate, perSourceLimit),
          getBranchCatalog({ search: alternate, limit: perSourceLimit }),
        ]);
        for (const row of [...moreOwned, ...moreDiscovery]) {
          const key = keyFor(row);
          if (!merged.has(key)) merged.set(key, { ...row, search_match_type: kind });
        }
      } catch (error) {
        // Alias discovery must never break the original exact results.
        console.warn('Supplemental search skipped', kind, error);
      }
    };

    // Bounded searches, with a little more room for terms inside a phrase.
    const alternates = await getSearchSynonyms(cleaned, count <= 10 ? 2 : 5);
    await Promise.all(alternates.map(term =>
      addSecondary(term, 'synonym', Math.min(count, 45))));

    // Distinct categories are NOT interchangeable. Only discover them for
    // broad terms and only after exact/synonym candidates are in hand.
    if (count >= 12 && merged.size < 70) {
      const related = relatedSearches(cleaned);
      await Promise.all(related.map(term =>
        addSecondary(term, 'related', Math.min(count, 12))));
    }
  }

  // Few hits usually means a typo: add typo-tolerant matches from the
  // (server-cached) branch catalog, ranked below exact and synonym results.
  if (merged.size < 6 && cleaned.length >= 3 && !/^\d+$/.test(cleaned)) {
    try {
      const catalog = await getBranchCatalog({ limit: 1500 });
      for (const row of fuzzyFindProducts(catalog, cleaned, 24)) {
        const key = keyFor(row);
        if (!merged.has(key)) merged.set(key, { ...row, search_match_type: 'fuzzy' });
      }
    } catch (error) {
      console.warn('Fuzzy search skipped', error);
    }
  }

  for (const row of await meaningRows(branchId, await meaning, new Set([...merged.values()].map(row => row.id)))) {
    const key = keyFor(row);
    if (!merged.has(key)) merged.set(key, row);
  }

  return rankSearchProducts([...merged.values()], cleaned).slice(0, count);
}

/** Prices, stock and bulk unit for products found on the device, in the order given (out-of-stock ones included). */
async function searchProductsByIds(branchId: string, ids: string[]): Promise<Product[]> {
  if (!ids.length) return [];
  const { data, error } = await rpc('get_customer_search_products_v1', { p_branch_id: branchId, p_product_ids: ids.slice(0, 200) });
  if (error) throw error;
  return (Array.isArray(data) ? data : []) as Product[];
}

/** Products matched by meaning that the name search did not already find, with live prices. */
async function meaningRows(branchId: string, hits: Array<{ id: string; score: number }>, known: Set<string>): Promise<SearchMatchProduct[]> {
  const fresh = hits.filter(hit => !known.has(hit.id));
  if (!fresh.length) return [];
  try {
    const score = new Map(fresh.map(hit => [hit.id, hit.score]));
    const rows = await searchProductsByIds(branchId, fresh.map(hit => hit.id));
    return rows.map(row => ({ ...row, search_match_type: 'semantic' as const, semantic_score: score.get(row.id) }));
  } catch (error) {
    console.warn('Meaning search skipped', error);
    return [];
  }
}

/**
 * Fast path: search the CDN index on the device, then one server call for the prices of what is shown. Meaning matches
 * (Gemini, slow) never hold the results back: with onMore they arrive later as a second, larger list; without it they
 * are waited for. Returns null when there is no index (signed out, partner stores, stale CDN): use the server search.
 */
async function searchOnDevice(
  branchId: string, query: string, count: number, expand: boolean, wantsMeaning: boolean,
  onMore?: (products: Product[]) => void,
): Promise<Product[] | null> {
  const index = await cdnSearchIndex(branchId);
  if (!index) return null;
  const matches: IndexMatch[] = searchIndex(index, query, count, expand);
  const meaning = wantsMeaning ? findByMeaning(query) : null;
  const type = new Map(matches.map(match => [match.id, match.type]));
  const rows = (await searchProductsByIds(branchId, matches.map(match => match.id)))
    .map(row => ({ ...row, search_match_type: type.get(row.id) }) as SearchMatchProduct);
  const ranked = rankSearchProducts(rows, query);
  if (!meaning) return ranked;
  const withMeaning = meaning.then(async hits =>
    rankSearchProducts([...rows, ...await meaningRows(branchId, hits, new Set(type.keys()))], query).slice(0, count));
  if (!onMore) return withMeaning;
  void withMeaning.then(all => { if (all.length > ranked.length) onMore(all); });
  return ranked;
}

export async function searchBranchProductByBarcodeIncludingUnavailable(barcode: string): Promise<Product | null> {
  const branchId = await requireDeliveryBranchId();
  const { data, error } = await rpc('search_customer_branch_catalog_v1', {
    p_branch_id: branchId,
    p_search: null,
    p_barcode: barcode.trim() || null,
    p_limit: 2,
  });
  if (error) throw error;
  const rows = (Array.isArray(data) ? data : []) as Product[];
  if (rows[0] && Number(rows[0].quantity)>0) return rows[0];
  const available = await getBranchCatalog({barcode,limit:1});
  return available[0] || rows[0] || null;
}

export async function getBranchProductIncludingUnavailable(productId: string): Promise<Product | null> {
  const branchId = await requireDeliveryBranchId();
  const { data, error } = await rpc('get_customer_branch_product_any_stock_v1', {
    p_branch_id: branchId,
    p_product_id: productId,
  });
  if (error) throw error;
  return data && typeof data === 'object' ? data as Product : null;
}
