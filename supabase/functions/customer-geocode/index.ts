import "jsr:@supabase/functions-js/edge-runtime.d.ts";

// Street names for the customer address map, from OpenStreetMap.
//   { action: "reverse", lat, lng }  → { label, street, area }
//   { action: "search", q, lat?, lng? } → { results: [{ label, lat, lng }] }
// Reverse uses Nominatim (light use, cached), search uses Photon (built for search-as-you-type).
// Both are free public services with fair-use limits, so answers are cached per instance.

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const UA = "SuperMarko-CustomerApp/1.0 (delivery address map)";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

// Egypt only.
const inEgypt = (lat: number, lng: number) => lat > 21 && lat < 32.5 && lng > 24 && lng < 37.5;

const cache = new Map<string, { at: number; value: unknown }>();
const TTL = 24 * 60 * 60_000;
function remember<T>(key: string, value: T): T {
  if (cache.size > 5000) cache.delete(cache.keys().next().value as string);
  cache.set(key, { at: Date.now(), value });
  return value;
}
function recall(key: string) {
  const hit = cache.get(key);
  return hit && Date.now() - hit.at < TTL ? hit.value : undefined;
}

// Nominatim allows one request a second: queue reverse lookups within this instance.
let lastNominatim = 0;
async function nominatimSlot() {
  const wait = lastNominatim + 1100 - Date.now();
  lastNominatim = Math.max(Date.now(), lastNominatim + 1100);
  if (wait > 0) await new Promise(r => setTimeout(r, wait));
}

const clean = (parts: Array<string | undefined | null>) =>
  [...new Set(parts.map(p => (p || "").trim()).filter(Boolean))].join("، ");

async function reverse(lat: number, lng: number) {
  const key = `r:${lat.toFixed(4)},${lng.toFixed(4)}`;
  const hit = recall(key);
  if (hit !== undefined) return hit;
  await nominatimSlot();
  const url = new URL("https://nominatim.openstreetmap.org/reverse");
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("lat", String(lat));
  url.searchParams.set("lon", String(lng));
  url.searchParams.set("zoom", "18");
  url.searchParams.set("addressdetails", "1");
  url.searchParams.set("accept-language", "ar");
  const res = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(6000) });
  if (!res.ok) {
    console.warn("customer-geocode reverse failed", res.status, (await res.text()).slice(0, 200));
    throw new Error("PROVIDER");
  }
  const body = await res.json() as { address?: Record<string, string> };
  const a = body.address || {};
  const street = clean([a.house_number && a.road ? `${a.road} ${a.house_number}` : a.road || a.pedestrian || a.footway]);
  const area = clean([a.neighbourhood || a.quarter || a.suburb || a.village, a.city_district || a.town || a.city]);
  return remember(key, { street, area, label: clean([street, area]) });
}

async function search(q: string, lat?: number, lng?: number) {
  const key = `s:${q}:${lat?.toFixed(2)},${lng?.toFixed(2)}`;
  const hit = recall(key);
  if (hit !== undefined) return hit;
  const url = new URL("https://photon.komoot.io/api/");
  url.searchParams.set("q", q);
  url.searchParams.set("limit", "8");
  url.searchParams.set("bbox", "24,21,37.5,32.5");
  if (lat != null && lng != null) {
    url.searchParams.set("lat", String(lat));
    url.searchParams.set("lon", String(lng));
    url.searchParams.set("location_bias_scale", "0.5");
  }
  const res = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(6000) });
  if (!res.ok) {
    console.warn("customer-geocode search failed", res.status, (await res.text()).slice(0, 200));
    throw new Error("PROVIDER");
  }
  const body = await res.json() as { features?: Array<{ geometry: { coordinates: [number, number] }; properties: Record<string, string> }> };
  const seen = new Set<string>();
  const results = (body.features || []).flatMap(f => {
    const [fLng, fLat] = f.geometry.coordinates;
    const p = f.properties;
    const title = clean([p.name || p.street]);
    const subtitle = clean([p.name && p.street !== p.name ? p.street : null, p.district || p.locality, p.city || p.county, p.state]);
    const id = `${title}|${subtitle}`;
    if (!title || !inEgypt(fLat, fLng) || seen.has(id)) return [];
    seen.add(id);
    return [{ title, subtitle, lat: fLat, lng: fLng }];
  });
  return remember(key, { results });
}

Deno.serve(async req => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  try {
    const body = await req.json().catch(() => ({})) as Record<string, unknown>;
    const lat = Number(body.lat), lng = Number(body.lng);
    const hasPoint = Number.isFinite(lat) && Number.isFinite(lng) && inEgypt(lat, lng);
    if (body.action === "reverse") {
      if (!hasPoint) return json({ error: "bad_point" }, 400);
      return json(await reverse(lat, lng));
    }
    if (body.action === "search") {
      const q = String(body.q || "").trim().slice(0, 80);
      if (q.length < 2) return json({ results: [] });
      return json(await search(q, hasPoint ? lat : undefined, hasPoint ? lng : undefined));
    }
    return json({ error: "bad_action" }, 400);
  } catch (error) {
    console.warn("customer-geocode error", error instanceof Error ? error.message : error);
    return json({ error: "unavailable" }, 503);
  }
});
