import type { Product } from '@/lib/supabase';
import type { CdnSearchIndex } from '@/lib/catalogCdn';
import { fuzzyFindProducts } from '@/lib/fuzzySearch';
import { normalizeArabicSearch, rankSearchProducts, relatedSearches, searchAlternates, type SearchMatchProduct } from '@/lib/arabicSearch';

/**
 * Search on the device over the CDN search index (names, maker, barcodes; no prices): exact words first, Egyptian
 * synonyms (bundled + the store's own list) next, related families and typo matches last. Returns product ids in
 * ranked order with how each matched; prices and stock come from the server for the ones shown.
 */
export type IndexMatch = { id: string; type: NonNullable<SearchMatchProduct['search_match_type']> };

type Entry = SearchMatchProduct & { key: string };

let prepared: { source: CdnSearchIndex; entries: Entry[]; synonyms: string[][] } | null = null;

function prepare(index: CdnSearchIndex) {
  if (prepared?.source === index) return prepared;
  const entries = index.products.map(([id, name, bulkName, maker, barcode, bulkBarcode]) => ({
    id, name, bulk_name: bulkName, manufacturer_name: maker, barcode, bulk_barcode: bulkBarcode, quantity: 0,
    key: ' ' + normalizeArabicSearch([name, bulkName, maker].filter(Boolean).join(' ')) + ' ',
  }) as unknown as Entry);
  const synonyms = (index.synonyms || []).map(group => group.map(normalizeArabicSearch).filter(term => term.length >= 2));
  prepared = { source: index, entries, synonyms };
  return prepared;
}

/** Whole-word rewrites from the store's synonym list ("لبن كامل" -> "حليب كامل"), like customer_search_expand_query_v2. */
function storeAlternates(query: string, synonyms: string[][]): string[] {
  const padded = ' ' + query + ' ';
  const out: string[] = [];
  for (const group of synonyms) {
    for (const term of group) {
      if (!padded.includes(' ' + term + ' ')) continue;
      for (const other of group) {
        const variant = padded.replace(' ' + term + ' ', ' ' + other + ' ').trim();
        if (other !== term && variant !== query && !out.includes(variant)) out.push(variant);
      }
    }
  }
  return out;
}

// Every word of the query appears in the name (as typed so far: "شيب" finds "شيبسي").
const matchesAll = (entry: Entry, words: string[]) => words.every(word => entry.key.includes(word));

export function searchIndex(index: CdnSearchIndex, query: string, limit: number, expand: boolean): IndexMatch[] {
  const { entries, synonyms } = prepare(index);
  const q = normalizeArabicSearch(query);
  if (!q) return [];
  const found = new Map<Entry, IndexMatch['type']>();
  const add = (list: Entry[], type: IndexMatch['type'], cap = Infinity) => {
    let added = 0;
    for (const entry of list) {
      if (added >= cap) break;
      if (!found.has(entry)) { found.set(entry, type); added += 1; }
    }
  };

  if (/^\d+$/.test(q)) {
    add(entries.filter(e => e.barcode === q || e.bulk_barcode === q), 'direct');
    if (!found.size) add(entries.filter(e => String(e.barcode || '').includes(q) || String(e.bulk_barcode || '').includes(q)), 'direct', limit);
  } else {
    const words = q.split(' ');
    add(entries.filter(e => matchesAll(e, words)), 'direct');
    if (expand && q.length >= 3) {
      for (const alternate of [...new Set([...searchAlternates(q), ...storeAlternates(q, synonyms)])].slice(0, 8)) {
        add(entries.filter(e => matchesAll(e, alternate.split(' '))), 'synonym', 45);
      }
      if (limit >= 12 && found.size < 70) {
        for (const term of relatedSearches(q)) add(entries.filter(e => matchesAll(e, term.split(' '))), 'related', 12);
      }
    }
    if (found.size < 6 && q.length >= 3) add(fuzzyFindProducts(entries as unknown as Product[], q, 24) as unknown as Entry[], 'fuzzy');
  }

  const ranked = rankSearchProducts([...found.keys()].map(entry => Object.assign(entry, { search_match_type: found.get(entry) })), query);
  return ranked.slice(0, limit).map(entry => ({ id: entry.id, type: found.get(entry as Entry)! }));
}
