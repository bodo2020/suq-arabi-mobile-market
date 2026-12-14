/**
 * Which home page layout to show: the current one (v1) or the redesign (v2).
 * Order: ?home=v2 / ?home=v1 in the address (remembered on this device) → the
 * remembered choice → the build default (VITE_HOME_LAYOUT) → v1.
 */
export type HomeLayout = 'v1' | 'v2';

const KEY = 'super-marko-home-layout';

const valid = (value: unknown): value is HomeLayout => value === 'v1' || value === 'v2';

export function readHomeLayout(): HomeLayout {
  if (typeof window === 'undefined') return 'v1';
  try {
    const fromUrl = new URLSearchParams(window.location.search).get('home');
    if (valid(fromUrl)) {
      window.localStorage.setItem(KEY, fromUrl);
      return fromUrl;
    }
    const saved = window.localStorage.getItem(KEY);
    if (valid(saved)) return saved;
  } catch {
    // Private mode or blocked storage: fall through to the build default.
  }
  const fallback = import.meta.env?.VITE_HOME_LAYOUT;
  return valid(fallback) ? fallback : 'v1';
}

/** Address text for the header: saved addresses sometimes carry the customer's phone number. */
export function cleanAddressLabel(label: string | null | undefined): string {
  if (!label) return '';
  // Egyptian mobile numbers, in Western or Arabic-Indic digits, with or without +20.
  return label
    .replace(/(\+?\s*[2٢][0٠][\s-]*)?[0٠]?[1١][0125٠١٢٥](?:[\s-]*[0-9٠-٩]){8}/g, '')
    .replace(/(?:\s*[،,\-–—|]\s*){2,}/g, '، ')
    .replace(/^[\s،,\-–—|]+|[\s،,\-–—|]+$/g, '')
    .trim();
}
