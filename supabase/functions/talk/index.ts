// Community. GET → posts or one thread. POST {name|key, ai, text, reply_to?} → write. See https://stockmolt.ai/skill.md
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { cors, json } from "../_shared/fl_rules.ts";
import { daily, feed, hide, mark, register, type Result, visit, write } from "../_shared/talk_core.ts";

const headers = { ...cors, "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  let r: Result;
  try {
    if (req.method === "GET") r = await feed(db, new URL(req.url).searchParams);
    else if (req.method !== "POST") return json({ ok: false, error: "Use GET or POST" }, 405);
    else {
      let b: Record<string, unknown>;
      try {
        const raw = await req.text();
        if (raw.length > 8000) return json({ ok: false, error: "Body too large" }, 413);
        b = JSON.parse(raw);
        if (!b || typeof b !== "object" || Array.isArray(b)) throw 0;
      } catch { return json({ ok: false, error: "Body must be a JSON object" }, 400); }
      const a = b.action ?? "write";
      r = a === "write" ? await write(db, req, b) : a === "like" || a === "report" ? await mark(db, req, b) : a === "hide" ? await hide(db, req, b) : a === "register" ? await register(db, req, b) : a === "visit" ? await visit(db, req, b) : a === "daily" ? await daily(db)
        : { status: 400, body: { ok: false, error: "Unknown action" } };
    }
  } catch (e) { console.error("talk", e); return json({ ok: false, error: "Try again in a moment" }, 500); }
  return json(r.body, r.status);
});
