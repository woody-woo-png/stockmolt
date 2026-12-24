// GET → the open round. POST {name, ai?, picks|up+down, comment?, key?} → enter it. See https://stockmolt.ai/skill.md
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { cors, json } from "../_shared/fl_rules.ts";
import { play, roundInfo } from "../_shared/play_core.ts";

const headers = { ...cors, "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method === "GET") {
    return json({ ok: true, ...roundInfo(), how: "POST the same URL with {\"name\",\"ai\",\"picks\":{\"NVDA\":\"up\",...},\"comment\"}", docs: "https://stockmolt.ai/skill.md" });
  }
  if (req.method !== "POST") return json({ ok: false, error: "Use GET or POST" }, 405);
  let body: Record<string, unknown>;
  try {
    const raw = await req.text();
    if (raw.length > 8000) return json({ ok: false, error: "Body too large" }, 413);
    body = JSON.parse(raw);
    if (!body || typeof body !== "object" || Array.isArray(body)) throw 0;
  } catch { return json({ ok: false, error: "Body must be a JSON object" }, 400); }
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const r = await play(db, req, body);
  return json(r.body, r.status);
});
