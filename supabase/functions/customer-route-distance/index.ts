import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.57.4";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const GOOGLE_KEY = Deno.env.get("GOOGLE_MAPS_API_KEY") ?? "";

const admin = createClient(SUPABASE_URL, SERVICE_ROLE, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number) {
  const radius = 6371;
  const radians = (value: number) => value * Math.PI / 180;
  const dLat = radians(lat2 - lat1);
  const dLon = radians(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(radians(lat1)) * Math.cos(radians(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * radius * Math.asin(Math.sqrt(a));
}

async function googleRoute(originLat: number, originLng: number, latitude: number, longitude: number) {
  if (!GOOGLE_KEY) return null;
  try {
    const url = new URL("https://maps.googleapis.com/maps/api/directions/json");
    url.searchParams.set("origin", `${originLat},${originLng}`);
    url.searchParams.set("destination", `${latitude},${longitude}`);
    url.searchParams.set("mode", "driving");
    url.searchParams.set("alternatives", "false");
    url.searchParams.set("key", GOOGLE_KEY);

    const response = await fetch(url.toString(), { signal: AbortSignal.timeout(8000) });
    const payload = await response.json().catch(() => null) as Record<string, any> | null;
    const leg = payload?.routes?.[0]?.legs?.[0];
    if (!response.ok || payload?.status !== "OK" || !leg) {
      console.warn("customer-route-distance google unavailable", response.status, payload?.status ?? "NO_STATUS");
      return null;
    }

    return {
      distanceKm: Number(leg.distance?.value || 0) / 1000,
      durationMinutes: Math.max(1, Math.round(Number(leg.duration?.value || 0) / 60)),
      provider: "google" as const,
    };
  } catch (error) {
    console.warn("customer-route-distance google failed", error instanceof Error ? error.message : error);
    return null;
  }
}

async function osrmRoute(originLat: number, originLng: number, latitude: number, longitude: number) {
  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${originLng},${originLat};${longitude},${latitude}?overview=false&alternatives=false&steps=false`;
    const response = await fetch(url, {
      headers: { "User-Agent": "ElmadawyMarket/1.0" },
      signal: AbortSignal.timeout(8000),
    });
    const payload = await response.json().catch(() => null) as Record<string, any> | null;
    const route = payload?.routes?.[0];
    if (!response.ok || payload?.code !== "Ok" || !route) {
      console.warn("customer-route-distance osrm unavailable", response.status, payload?.code ?? "NO_CODE");
      return null;
    }

    return {
      distanceKm: Number(route.distance || 0) / 1000,
      durationMinutes: Math.max(1, Math.round(Number(route.duration || 0) / 60)),
      provider: "osrm" as const,
    };
  } catch (error) {
    console.warn("customer-route-distance osrm failed", error instanceof Error ? error.message : error);
    return null;
  }
}

/**
 * Every lookup asks an outside maps service. One customer (or one connection, before sign-in) gets 30 a minute and 300 a day;
 * past that the straight line is used, so an order still goes through.
 */
async function mapLookupAllowed(request: Request) {
  const token = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  const { data } = token.split(".").length === 3 ? await admin.auth.getUser(token) : { data: null };
  const ip = (request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for")?.split(",")[0] || "").trim();
  const key = data?.user?.id ?? ip;
  if (!key) return true;
  for (const [scope, seconds, limit] of [["minute", 60, 30], ["day", 86400, 300]] as const) {
    const { data: rate, error } = await admin.rpc("consume_edge_rate_limit_v1", {
      p_endpoint: `map-lookup:${scope}`,
      p_key_hash: key,
      p_window_seconds: seconds,
      p_limit: limit,
    });
    if (error || rate?.allowed !== true) return false;
  }
  return true;
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (request.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405);

  try {
    if (!SUPABASE_URL || !SERVICE_ROLE || !ANON_KEY) {
      return json({ error: "SERVER_NOT_CONFIGURED" }, 500);
    }

    const suppliedApiKey = request.headers.get("apikey") ?? "";
    const authHeader = request.headers.get("authorization") ?? "";
    const anonCaller = suppliedApiKey === ANON_KEY || authHeader === `Bearer ${ANON_KEY}`;

    let authenticatedCustomer = false;
    if (!anonCaller && authHeader.startsWith("Bearer ")) {
      const userClient = createClient(SUPABASE_URL, ANON_KEY, {
        auth: { persistSession: false, autoRefreshToken: false },
        global: { headers: { Authorization: authHeader } },
      });
      const { data, error } = await userClient.auth.getUser();
      authenticatedCustomer = !error && !!data.user;
    }

    if (!anonCaller && !authenticatedCustomer) return json({ error: "UNAUTHORIZED" }, 401);

    const body = await request.json().catch(() => null) as {
      branch_id?: unknown;
      latitude?: unknown;
      longitude?: unknown;
    } | null;

    const branchId = typeof body?.branch_id === "string" ? body.branch_id : "";
    const latitude = Number(body?.latitude);
    const longitude = Number(body?.longitude);

    if (
      !branchId
      || !Number.isFinite(latitude)
      || !Number.isFinite(longitude)
      || latitude < -90 || latitude > 90
      || longitude < -180 || longitude > 180
    ) return json({ error: "INVALID_LOCATION" }, 400);

    const { data: branch, error } = await admin
      .from("branches")
      .select("id,name,latitude,longitude,delivery_radius_km,delivery_enabled,active")
      .eq("id", branchId)
      .maybeSingle();

    if (
      error || !branch || branch.active === false || branch.delivery_enabled === false
      || branch.latitude == null || branch.longitude == null
    ) return json({ error: "BRANCH_UNAVAILABLE" }, 404);

    const originLat = Number(branch.latitude);
    const originLng = Number(branch.longitude);
    const radius = Number(branch.delivery_radius_km || 0);
    const straight = haversineKm(originLat, originLng, latitude, longitude);

    if (radius > 0 && straight > radius) {
      return json({
        branch_id: branch.id,
        branch_name: branch.name,
        road_distance_km: null,
        straight_distance_km: Number(straight.toFixed(3)),
        duration_minutes: null,
        delivery_radius_km: radius,
        deliverable: false,
        distance_method: "straight_line_reject",
        provider: null,
        degraded: false,
      });
    }

    const route = await mapLookupAllowed(request)
      ? await googleRoute(originLat, originLng, latitude, longitude)
        ?? await osrmRoute(originLat, originLng, latitude, longitude)
      : null;

    if (!route) {
      // Do not block checkout just because an external routing provider is temporarily unavailable.
      // The cart RPC already selected this active delivery branch using the same straight-line radius.
      return json({
        branch_id: branch.id,
        branch_name: branch.name,
        road_distance_km: Number(straight.toFixed(3)),
        straight_distance_km: Number(straight.toFixed(3)),
        duration_minutes: null,
        delivery_radius_km: radius,
        deliverable: radius <= 0 ? true : straight <= radius,
        distance_method: "straight_line_fallback",
        provider: null,
        degraded: true,
      });
    }

    return json({
      branch_id: branch.id,
      branch_name: branch.name,
      road_distance_km: Number(route.distanceKm.toFixed(3)),
      straight_distance_km: Number(straight.toFixed(3)),
      duration_minutes: route.durationMinutes,
      delivery_radius_km: radius,
      deliverable: radius <= 0 ? true : route.distanceKm <= radius,
      distance_method: "driving",
      provider: route.provider,
      degraded: false,
    });
  } catch (error) {
    console.error("customer-route-distance failed", error);
    return json({ error: "ROUTE_DISTANCE_FAILED" }, 500);
  }
});
