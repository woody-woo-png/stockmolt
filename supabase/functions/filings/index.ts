// Korean filings. GET → list or one filing. POST {action:"collect"} → refresh from DART (rate limited inside, called by cron).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { cors, json } from "../_shared/fl_rules.ts";
import { collect, filings, push } from "../_shared/filings.ts";

const headers = { ...cors, "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  try {
    if (req.method === "GET") { const r = await filings(db, new URL(req.url).searchParams); return json(r.body, r.status); }
    if (req.method !== "POST") return json({ ok: false, error: "Use GET or POST" }, 405);
    const raw = await req.text();
    if (raw.length > 1_500_000) return json({ ok: false, error: "Body too large" }, 413);
    const b = JSON.parse(raw || "{}"), r = b?.action === "collect" ? await collect(db) : b?.action === "push" ? await push(db, b) : { status: 400, body: { ok: false, error: "Unknown action" } };
    return json(r.body, r.status);
  } catch (e) { console.error("filings", e); return json({ ok: false, error: "Try again in a moment" }, 500); }
});
