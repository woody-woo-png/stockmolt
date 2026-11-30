// supabase/functions/war-kir-sync/index.ts
// POST { token, rows:[{session, ratio, fund_ret_pct, bench_ret_pct}], holdings:{SYM: weight_pct} }
// PC의 kir_sync.py가 하루 1회 호출. 비밀 토큰(함수 secret KIR_SYNC_TOKEN) 필수.
// 금액·계좌 정보는 받지 않음 — 비율(%)만 저장.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
const num = (v: unknown) => (typeof v === "number" && isFinite(v) ? v : null);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const secret = Deno.env.get("KIR_SYNC_TOKEN");
    const body = await req.json();
    if (!secret || typeof body?.token !== "string" || body.token !== secret) return json({ success: false, error: "Unauthorized" }, 401);
    const rows = Array.isArray(body.rows) ? body.rows.slice(-60) : [];
    const clean = rows
      .filter((r: any) => typeof r?.session === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.session) && num(r.ratio) && r.ratio > 0)
      .map((r: any) => ({ session: r.session, ratio: r.ratio, fund_ret_pct: num(r.fund_ret_pct), bench_ret_pct: num(r.bench_ret_pct), updated_at: new Date().toISOString() }));
    if (!clean.length) return json({ success: false, error: "No valid rows" }, 400);
    // holdings: 최신 세션 행에만, 심볼·비중(%)만
    const h: Record<string, number> = {};
    if (body.holdings && typeof body.holdings === "object") {
      for (const [k, v] of Object.entries(body.holdings)) {
        if (/^[A-Z.]{1,6}$/.test(k) && num(v) != null) h[k] = Math.round((v as number) * 10) / 10;
      }
    }
    clean.sort((a: any, b: any) => (a.session < b.session ? -1 : 1));
    (clean[clean.length - 1] as any).holdings = h;
    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { error } = await sb.from("war_kir_daily").upsert(clean, { onConflict: "session" });
    if (error) throw error;
    return json({ success: true, upserted: clean.length, latest: clean[clean.length - 1].session });
  } catch (err) {
    console.error("war-kir-sync error:", err);
    return json({ success: false, error: "Internal server error" }, 500);
  }
});
