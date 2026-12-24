import type { SmartGroup } from '@/lib/smartShopping';

/** Section artwork (public/categories) that pictures each recipe or occasion; the first is the big one. */
const ART: Record<string, string[]> = {
  'makarona-beshamel': ['pantry', 'dairy'],
  'egyptian-koshary': ['canned', 'pantry'],
  'egyptian-molokhia': ['produce', 'meat'],
  'egyptian-hawawshi': ['meat', 'bakery'],
  'match-night': ['snacks', 'drinks'],
  'home-shortages': ['cleaning', 'pantry'],
};
const BY_KIND: Record<SmartGroup['kind'], string[]> = {
  recipe: ['pantry', 'produce'],
  occasion: ['snacks', 'drinks'],
  list: ['pantry', 'cleaning'],
};

export const smartGroupArt = (group: Pick<SmartGroup, 'slug' | 'kind'>) =>
  (ART[group.slug] || BY_KIND[group.kind] || BY_KIND.list).map(name => `/categories/${name}.webp`);
