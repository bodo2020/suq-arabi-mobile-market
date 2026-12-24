import { supabase } from '@/integrations/supabase/client';
import { cdnHome, pickHomeSections } from '@/lib/catalogCdn';

export type HomeSectionType = 'hero_banners' | 'categories' | 'featured_products' | 'product_collection' | 'smart_recommendations' | 'new_arrivals' | 'category_rails' | 'best_sellers' | 'buy_again'
  /** Built into the app (see withBuiltInSections); the server can place them too. */
  | 'last_order' | 'offers' | 'recipes';
export type HomeEventType = 'impression' | 'click' | 'add_to_cart';
export type HomeExperimentVariant = 'A' | 'B';

export interface HomeSectionConfig {
  id: string;
  section_key?: string | null;
  section_type: HomeSectionType;
  title?: string | null;
  subtitle?: string | null;
  sort_order: number;
  is_active: boolean;
  data_source?: Record<string, unknown> | null;
  display_config?: Record<string, unknown> | null;
  starts_at?: string | null;
  ends_at?: string | null;
  branch_ids?: string[] | null;
  experiment_key?: string | null;
  experiment_variant?: HomeExperimentVariant | null;
}

export interface PublicHomePageConfig {
  id: string;
  name: string;
  version: number;
  published_at?: string | null;
  segments?: string[];
  sections: HomeSectionConfig[];
}

const CACHE_PREFIX = 'elmadawy_home_page_v3';
const SESSION_KEY = 'elmadawy_home_analytics_session_v1';
const cacheKey = (branchId?: string | null, scope = 'guest') => `${CACHE_PREFIX}:${branchId || 'global'}:${scope}`;

const readCachedHome = (branchId?: string | null, scope = 'guest'): PublicHomePageConfig | null => {
  try {
    const raw = localStorage.getItem(cacheKey(branchId, scope));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PublicHomePageConfig;
    return Array.isArray(parsed?.sections) ? parsed : null;
  } catch {
    return null;
  }
};

const writeCachedHome = (branchId: string | null | undefined, scope: string, config: PublicHomePageConfig) => {
  try {
    localStorage.setItem(cacheKey(branchId, scope), JSON.stringify(config));
  } catch {
    // Live configuration remains available when storage is restricted.
  }
};

export const getHomeAnalyticsSessionKey = () => {
  try {
    const existing = sessionStorage.getItem(SESSION_KEY);
    if (existing) return existing;
    const generated = globalThis.crypto?.randomUUID?.() || `home-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    sessionStorage.setItem(SESSION_KEY, generated);
    return generated;
  } catch {
    return `home-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }
};

export const defaultHomeSections: HomeSectionConfig[] = [
  { id: 'fallback-banners', section_key: 'fallback-banners', section_type: 'hero_banners', title: 'العروض', sort_order: 10, is_active: true },
  { id: 'fallback-categories', section_key: 'fallback-categories', section_type: 'categories', title: 'تسوق حسب القسم', subtitle: 'وصل للي محتاجه بسرعة', sort_order: 20, is_active: true },
  { id: 'fallback-buy-again', section_key: 'fallback-buy-again', section_type: 'buy_again', title: 'اشتريها تاني', sort_order: 25, is_active: true, data_source: { limit: 12 } },
  { id: 'fallback-best', section_key: 'fallback-best', section_type: 'best_sellers', title: 'الأكثر مبيعًا', sort_order: 28, is_active: true, data_source: { limit: 12 } },
  { id: 'fallback-new', section_key: 'fallback-new', section_type: 'new_arrivals', title: 'وصل جديد', sort_order: 50, is_active: true, data_source: { limit: 12 } },
  { id: 'fallback-rails', section_key: 'fallback-rails', section_type: 'category_rails', title: 'تسوق من كل قسم', sort_order: 60, is_active: true },
];

/** Sections the app adds by itself, and the section each one follows (the first of the list that is on the page). */
const BUILT_IN: Array<{ type: HomeSectionType; after: HomeSectionType[] }> = [
  { type: 'last_order', after: ['hero_banners'] },
  { type: 'offers', after: ['buy_again', 'categories', 'last_order', 'hero_banners'] },
  { type: 'recipes', after: ['best_sellers', 'offers'] },
];

/**
 * Adds the app's own sections (last order, offers, recipes) to the page the
 * store arranged, without moving anything the store placed. A type the server
 * already sends is left where the store put it.
 */
export function withBuiltInSections(sections: HomeSectionConfig[]): HomeSectionConfig[] {
  const page = [...sections];
  for (const { type, after } of BUILT_IN) {
    if (page.some(section => section.section_type === type)) continue;
    const anchor = after.find(candidate => page.some(section => section.section_type === candidate));
    const index = anchor ? page.map(section => section.section_type).lastIndexOf(anchor) + 1 : 0;
    // The "fallback-" prefix keeps them out of the store's section analytics (they have no row there).
    page.splice(index, 0, { id: `fallback-${type}`, section_key: `built-in-${type}`, section_type: type, sort_order: page[index - 1]?.sort_order ?? 0, is_active: true });
  }
  return page;
}

export const getPublicHomePage = async (
  branchId?: string | null,
  cacheScope = 'guest',
  experimentSeed = getHomeAnalyticsSessionKey(),
): Promise<PublicHomePageConfig | null> => {
  try {
    // Same sections from the CDN when the branch's home is published there (the API answers otherwise).
    const home = branchId ? await cdnHome(branchId) : null;
    if (home?.page) {
      const config = { ...home.page, sections: pickHomeSections(home.page.sections, experimentSeed) } as unknown as PublicHomePageConfig;
      writeCachedHome(branchId, cacheScope, config);
      return config;
    }
    const client = supabase as any;
    const { data, error } = await client.rpc('get_public_home_page', {
      p_branch_id: branchId || null,
      p_experiment_seed: experimentSeed,
    });
    if (error) throw error;
    if (!data || !Array.isArray(data.sections)) return readCachedHome(branchId, cacheScope);

    const config: PublicHomePageConfig = {
      ...data,
      sections: [...data.sections].sort((a: HomeSectionConfig, b: HomeSectionConfig) => Number(a.sort_order || 0) - Number(b.sort_order || 0)),
    };
    writeCachedHome(branchId, cacheScope, config);
    return config;
  } catch (error) {
    console.warn('Using cached/default home configuration:', error);
    return readCachedHome(branchId, cacheScope);
  }
};

export type HomeBestSellers = { windowDays: number; sold: Map<string, number>; ids: string[] };

/** Store-wide best sellers (POS + online), last 30 days; the server widens the window while sales are thin. */
export const getHomeBestSellers = async (branchId?: string | null): Promise<HomeBestSellers> => {
  try {
    const home = branchId ? await cdnHome(branchId) : null;
    let data = home?.best_sellers ?? null;
    if (!data) {
      const client = supabase as any;
      const result = await client.rpc('get_home_best_sellers_v1', { p_branch_id: branchId || null, p_min: 24 });
      if (result.error) throw result.error;
      data = result.data;
    }
    const items: { id: string; sold: number }[] = Array.isArray(data?.items) ? data.items : [];
    return {
      windowDays: Number(data?.window_days || 30),
      sold: new Map(items.map(item => [item.id, Number(item.sold) || 0])),
      ids: items.map(item => item.id),
    };
  } catch (error) {
    console.warn('Home best sellers unavailable:', error);
    return { windowDays: 30, sold: new Map(), ids: [] };
  }
};

/** The signed-in customer's usual products; empty until they have bought more than 5 different ones. */
export const getMyBuyAgainIds = async (): Promise<string[]> => {
  try {
    const client = supabase as any;
    const { data, error } = await client.rpc('get_my_buy_again_v1', { p_limit: 24 });
    if (error) throw error;
    return Array.isArray(data) ? data.filter((id): id is string => typeof id === 'string') : [];
  } catch (error) {
    console.warn('Buy again unavailable:', error);
    return [];
  }
};

export const getHomeRecommendationIds = async (branchId?: string | null, limit = 12): Promise<string[]> => {
  try {
    const client = supabase as any;
    const { data, error } = await client.rpc('get_home_recommendation_ids', {
      p_branch_id: branchId || null,
      p_limit: Math.max(3, Math.min(24, limit)),
    });
    if (error) throw error;
    return Array.isArray(data) ? data.filter((id): id is string => typeof id === 'string') : [];
  } catch (error) {
    console.warn('Home recommendations unavailable:', error);
    return [];
  }
};

type QueuedHomeEvent = {
  home_page_id: string;
  section_id: string;
  branch_id: string | null;
  session_key: string;
  event_type: HomeEventType;
  metadata: Record<string, unknown>;
};

// Analytics are batched: one request every few seconds (or when the app is
// hidden) instead of one per impression/click.
const HOME_EVENT_FLUSH_MS = 10_000;
const HOME_EVENT_MAX_BATCH = 50;
let homeEventQueue: QueuedHomeEvent[] = [];
let homeEventTimer: ReturnType<typeof setTimeout> | null = null;

const flushHomeEvents = async () => {
  if (homeEventTimer) { clearTimeout(homeEventTimer); homeEventTimer = null; }
  if (!homeEventQueue.length) return;
  const batch = homeEventQueue.slice(0, HOME_EVENT_MAX_BATCH);
  homeEventQueue = homeEventQueue.slice(HOME_EVENT_MAX_BATCH);
  try {
    const client = supabase as any;
    const { error } = await client.rpc('track_home_events_batch_v1', { p_events: batch });
    if (error) throw error;
  } catch (error) {
    console.debug('Home analytics batch skipped:', error);
  }
  if (homeEventQueue.length) void flushHomeEvents();
};

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void flushHomeEvents();
  });
}

export const trackHomeEvent = async (
  pageId: string,
  sectionId: string,
  branchId: string | null | undefined,
  eventType: HomeEventType,
  metadata: Record<string, unknown> = {},
) => {
  homeEventQueue.push({
    home_page_id: pageId,
    section_id: sectionId,
    branch_id: branchId || null,
    session_key: getHomeAnalyticsSessionKey(),
    event_type: eventType,
    metadata,
  });
  if (homeEventQueue.length >= HOME_EVENT_MAX_BATCH) { void flushHomeEvents(); return; }
  if (!homeEventTimer) homeEventTimer = setTimeout(() => { void flushHomeEvents(); }, HOME_EVENT_FLUSH_MS);
};
