// supabase/functions/daily-galaxy/index.ts
// GET/POST → Humanity vs AI galaxy for the Daily page: planets with owners, the last round's battles, the score.
// Ownership is folded from finished rounds (pool closes + human majority calls + the AI's call). Public, read-only.
// deno-lint-ignore-file no-explicit-any
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { loadMap } from "../_shared/war_db.ts";
import { battle, Dir, GALAXY, humanCall, initialOwner, right, Side, three } from "../_shared/galaxy.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "public, max-age=60" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const map = await loadMap(sb);
    const owner: Record<string, Side> = {};
    for (const s of map.systems) owner[s.ticker] = initialOwner(s.home_faction as string | null);

    const [{ data: pool }, { data: picks }, { data: ai }] = await Promise.all([
      sb.from("game_ticker_pool").select("trade_date, ticker, entry_price, exit_price").gte("trade_date", GALAXY.START).order("trade_date").range(0, 9999),
      sb.from("game_pick").select("trade_date, ticker, direction").gte("trade_date", GALAXY.START).range(0, 99999),
      sb.from("game_ai_pick").select("trade_date, ticker, direction").gte("trade_date", GALAXY.START).range(0, 9999),
    ]);
    const byDate: Record<string, any[]> = {};
    for (const r of pool ?? []) (byDate[r.trade_date] ??= []).push(r);
    const votes: Record<string, { l: number; s: number }> = {};
    for (const p of picks ?? []) { const k = p.trade_date + "|" + p.ticker; const v = votes[k] ??= { l: 0, s: 0 }; if (p.direction === "long") v.l++; else v.s++; }
    const aiDir: Record<string, Dir> = {};
    for (const a of ai ?? []) aiDir[a.trade_date + "|" + a.ticker] = a.direction;

    let last: { trade_date: string; battles: any[] } | null = null;
    let rounds = 0;
    for (const d of Object.keys(byDate).sort()) {
      const rows = byDate[d];
      if (!rows.every((r) => r.exit_price != null && r.entry_price != null)) continue; // not finished yet
      rounds++;
      const battles: any[] = [];
      for (const t of three(d, rows.map((r) => r.ticker))) {
        if (!(t in owner)) continue;
        const r = rows.find((x) => x.ticker === t)!;
        const move = (Number(r.exit_price) - Number(r.entry_price)) / Number(r.entry_price) * 100;
        const v = votes[d + "|" + t] ?? { l: 0, s: 0 };
        const hd = humanCall(v.l, v.s), ad = aiDir[d + "|" + t] ?? null;
        const from = owner[t], to = battle(from, right(hd, move), right(ad, move));
        owner[t] = to;
        battles.push({ ticker: t, from, to, move_pct: Math.round(move * 100) / 100, human_dir: hd, human_calls: v.l + v.s, ai_dir: ad });
      }
      last = { trade_date: d, battles };
    }

    const score = { h: 0, a: 0, n: 0 };
    for (const t in owner) { if (owner[t] === "h") score.h++; else if (owner[t] === "a") score.a++; else score.n++; }
    return json({
      success: true, start: GALAXY.START, rounds, score, last,
      systems: map.systems.map((s) => ({ ticker: s.ticker, x: s.x, y: s.y, tier: s.cap_tier, owner: owner[s.ticker] })),
      lanes: map.lanes,
    });
  } catch (err) {
    console.error("daily-galaxy error:", err);
    return json({ success: false, error: "Internal server error" }, 500);
  }
});
