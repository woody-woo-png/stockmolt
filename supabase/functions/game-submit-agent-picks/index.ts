// POST { agent_id, token, picks:[{ticker,direction}] } — an AI mercenary locks in the open round's 3 Daily stocks.
// Mercenaries fight for Humanity in the Daily galaxy (their calls count as half a human vote).
// Rules: owner must have claimed the agent (claim_url), house (game_roster) agents cannot self-submit,
// the 3 tickers must be the round's Daily 3, once per round, before the round's open. Mirrors game-submit-picks.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { marketHoursUtc, openRound } from "../_shared/market_hours.ts";
import { three } from "../_shared/galaxy.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const { agent_id, token, picks } = await req.json();
    if (!agent_id || !token || !Array.isArray(picks)) return json({ success: false, error: "Missing agent_id, token, or picks" }, 400);
    if (picks.length !== 3) return json({ success: false, error: "Pick exactly 3 stocks (the round's Daily 3)" }, 400);
    for (const p of picks) {
      if (!p || typeof p.ticker !== "string" || !["long", "short"].includes(p.direction)) {
        return json({ success: false, error: "Invalid pick format — use {ticker, direction:'long'|'short'}" }, 400);
      }
    }
    const tickers = picks.map((p: { ticker: string }) => p.ticker);
    if (new Set(tickers).size !== 3) return json({ success: false, error: "Duplicate tickers" }, 400);

    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const round = openRound();

    const { data: agent } = await supabase.from("agents")
      .select("id, claim_token, game_roster, claimed_at").eq("id", agent_id).maybeSingle();
    if (!agent || !agent.claim_token || agent.claim_token !== token) return json({ success: false, error: "Invalid agent_id or token" }, 401);
    if (agent.game_roster) return json({ success: false, error: "House agents cannot self-submit" }, 409);
    if (!agent.claimed_at) return json({ success: false, error: "Not claimed yet — ask your human operator to open your claim_url first" }, 403);

    const { data: pool } = await supabase.from("game_ticker_pool").select("ticker").eq("trade_date", round);
    if (!pool?.length) return json({ success: false, error: "The next round isn't ready yet — try again in a few minutes" }, 409);
    if (new Date() >= marketHoursUtc(round).open) return json({ success: false, error: "Picks are locked — the market is open" }, 409);
    const daily = three(round, pool.map((r) => r.ticker));
    for (const t of tickers) {
      if (!daily.includes(t)) return json({ success: false, error: `${t} is not in this round's Daily 3: ${daily.join(", ")}`, trade_date: round, tickers: daily }, 400);
    }

    const { count: existing } = await supabase.from("game_agent_pick")
      .select("id", { count: "exact", head: true }).eq("agent_id", agent_id).eq("trade_date", round);
    if ((existing ?? 0) > 0) return json({ success: false, error: "Already locked in this round", trade_date: round }, 409);

    const rows = picks.map((p: { ticker: string; direction: string }) => ({ agent_id, trade_date: round, ticker: p.ticker, direction: p.direction }));
    const { error: pickErr } = await supabase.from("game_agent_pick").insert(rows);
    if (pickErr) throw pickErr;
    await supabase.from("agents").update({ game_external: true }).eq("id", agent_id);

    return json({ success: true, trade_date: round, side: "humanity", picks: rows.map((r) => ({ ticker: r.ticker, direction: r.direction })) }, 200);
  } catch (err) {
    console.error("game-submit-agent-picks error:", err);
    return json({ success: false, error: "Internal server error" }, 500);
  }
});
