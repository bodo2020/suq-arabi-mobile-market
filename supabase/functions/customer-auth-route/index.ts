import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { ...cors, "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
});

function normalizePhone(input: unknown) {
  if (typeof input !== "string") return "";
  const raw = input.trim();
  if (!raw) return "";
  let digits = raw.replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (!digits) return "";
  return `+${digits}`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  let body: { phone?: string };
  try { body = await req.json(); } catch { return json({ error: "invalid_request" }, 400); }

  const phone = normalizePhone(body?.phone);
  if (!/^\+201[0125]\d{8}$/.test(phone)) return json({ error: "egypt_phone_only" }, 400);

  const url = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceRoleKey) return json({ error: "service_unavailable" }, 503);

  const admin = createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Asked before sign-in, so it is limited by connection. Phones on one mobile network can share a connection, hence the room.
  const ip = (req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for")?.split(",")[0] || "").trim();
  for (const [scope, seconds, limit] of ip ? [["minute", 60, 30], ["day", 86400, 400]] as const : []) {
    const { data: rate } = await admin.rpc("consume_edge_rate_limit_v1", {
      p_endpoint: `customer-auth-route:${scope}`,
      p_key_hash: ip,
      p_window_seconds: seconds,
      p_limit: limit,
    });
    if (rate?.allowed !== true) return json({ error: "too_many_requests" }, 429);
  }

  const { data, error } = await admin
    .from("customers")
    .select("id")
    .eq("phone", phone)
    .limit(1)
    .maybeSingle();

  if (error) {
    console.error("customer-auth-route lookup failed", error.code);
    return json({ error: "service_unavailable" }, 503);
  }

  return json({ registered: Boolean(data?.id) });
});
