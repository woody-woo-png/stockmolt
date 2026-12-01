// supabase/functions/war-join/index.ts
// POST { device_id, faction: 'empire'|'cartel', ref? } — 세력 가입/변경. 변경은 새 시즌에만.
// ref = 추천인 닉네임(대소문자 무시). 최초 1회만 저장, 본인 불가.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { seasonFor } from "../_shared/war_db.ts";
import { WAR } from "../_shared/war_rules.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const { device_id, faction, ref } = await req.json();
    if (!device_id || typeof device_id !== "string") return json({ success: false, error: "Missing device_id" }, 400);
    if (!WAR.HUMAN_FACTIONS.includes(faction)) return json({ success: false, error: "Choose Wall Street Empire or Crypto Cartel" }, 400);
    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

    const { data: p } = await sb.from("players").select("id, display_name, faction, faction_joined_at, recruited_by, signup_ip_hash")
      .eq("device_id", device_id).maybeSingle();
    if (!p) return json({ success: false, error: "Unknown player. Call game-state first." }, 404);

    const today = new Date().toISOString().slice(0, 10);
    if (p.faction && p.faction !== faction) {
      const season = await seasonFor(sb, today);
      const joinedThisSeason = !season || !p.faction_joined_at || p.faction_joined_at.slice(0, 10) >= season.start_date;
      if (joinedThisSeason) return json({ success: false, error: "You can switch factions when the next season starts." }, 409);
    }

    const update: Record<string, unknown> = {};
    if (p.faction !== faction) { update.faction = faction; update.faction_joined_at = new Date().toISOString(); }

    if (!p.recruited_by && typeof ref === "string" && ref.trim()) {
      const { data: rec } = await sb.from("players").select("id, signup_ip_hash").ilike("display_name", ref.trim().slice(0, 24).replace(/[\\%_]/g, (c) => "\\" + c)).limit(1).maybeSingle();
      // no referral credit between accounts made on the same network (self-recruiting with alt accounts)
      const sameNetwork = !!rec?.signup_ip_hash && rec.signup_ip_hash === p.signup_ip_hash;
      if (rec && rec.id !== p.id && !sameNetwork) update.recruited_by = rec.id;
    }
    if (Object.keys(update).length) {
      const { error } = await sb.from("players").update(update).eq("id", p.id);
      if (error) throw error;
    }
    return json({ success: true, faction, recruited: !!update.recruited_by });
  } catch (err) {
    console.error("war-join error:", err);
    return json({ success: false, error: "Internal server error" }, 500);
  }
});
