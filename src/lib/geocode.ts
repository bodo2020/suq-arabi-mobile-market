import { supabase } from '@/integrations/supabase/client';

export type PlaceResult = { title: string; subtitle: string; lat: number; lng: number };
export type ReverseResult = { street: string; area: string; label: string };

const reverseCache = new Map<string, ReverseResult | null>();

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('customer-geocode', { body });
  if (error) throw error;
  return data as T;
}

/** Street and area under a point (OpenStreetMap). Null when unknown or offline. */
export async function reverseGeocode(lat: number, lng: number): Promise<ReverseResult | null> {
  const key = `${lat.toFixed(4)},${lng.toFixed(4)}`;
  if (reverseCache.has(key)) return reverseCache.get(key) ?? null;
  try {
    const result = await call<ReverseResult>({ action: 'reverse', lat, lng });
    const value = result?.label ? result : null;
    reverseCache.set(key, value);
    return value;
  } catch {
    return null;
  }
}

/** Places matching what the customer typed, nearest to `near` first. */
export async function searchPlaces(q: string, near?: { lat: number; lng: number } | null): Promise<PlaceResult[]> {
  const result = await call<{ results?: PlaceResult[] }>({ action: 'search', q, lat: near?.lat, lng: near?.lng });
  return result?.results || [];
}
