/**
 * Inbox chips (approved design AppInbox): الكل / طلباتي / العروض.
 * Every customer category lands in exactly one of «طلباتي» (service: orders, returns, account,
 * back in stock, points) or «العروض» (marketing). Pure: used by the node test script.
 */
export type InboxChip = 'all' | 'mine' | 'offers';

export const INBOX_CHIPS: ReadonlyArray<{ key: InboxChip; label: string }> = [
  { key: 'all', label: 'الكل' },
  { key: 'mine', label: 'طلباتي' },
  { key: 'offers', label: 'العروض' },
];

/** `offers` is the old season-dialog category; the server is moving it to `marketing`. */
export const MARKETING_CATEGORIES: ReadonlyArray<string> = ['marketing', 'offers'];

export function isMarketingCategory(category: string | null | undefined): boolean {
  return MARKETING_CATEGORIES.includes(String(category || '').toLowerCase());
}

export function chipMatches(chip: InboxChip, category: string | null | undefined): boolean {
  if (chip === 'all') return true;
  return chip === 'offers' ? isMarketingCategory(category) : !isMarketingCategory(category);
}

/** Group label: النهارده / امبارح / الأسبوع ده / أقدم (device local day). */
export function dayGroup(value: string, now = new Date()): string {
  const t = new Date(value).getTime();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (!Number.isFinite(t)) return 'أقدم';
  if (t >= startOfToday) return 'النهارده';
  if (t >= startOfToday - 86400000) return 'امبارح';
  if (t >= startOfToday - 6 * 86400000) return 'الأسبوع ده';
  return 'أقدم';
}

/** Newest first, consecutive items of the same day label share one group. */
export function groupByDay<T extends { created_at: string }>(items: ReadonlyArray<T>, now = new Date()) {
  const sorted = items.slice().sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  return sorted.reduce<Array<{ label: string; items: T[] }>>((acc, item) => {
    const label = dayGroup(item.created_at, now);
    const last = acc[acc.length - 1];
    if (last && last.label === label) last.items.push(item);
    else acc.push({ label, items: [item] });
    return acc;
  }, []);
}
