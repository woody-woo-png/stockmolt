// supabase/functions/game-state/index.ts
// POST { device_id, display_name? } → player + 오늘 픽 여부 + 직전 미확인 결과
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { openRound } from "../_shared/market_hours.ts";
import { formatRivalResult } from "../_shared/rival_result.ts";
import { clientIp, ipHash, nameProblem, signupVerdict } from "../_shared/signup_guard.ts";
import { ownerAlert, signupAlertText } from "../_shared/notify.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const { device_id, display_name, confirm_new } = await req.json();
    if (!device_id || typeof device_id !== "string") {
      return new Response(JSON.stringify({ success: false, error: "Missing device_id" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

    let { data: player } = await supabase.from("players").select("*").eq("device_id", device_id).maybeSingle();
    if (!player) {
      const reply = (o: Record<string, unknown>, status = 200) =>
        new Response(JSON.stringify(o), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      const chosen = typeof display_name === "string" ? display_name.trim() : "";
      if (chosen) {
        const problem = nameProblem(chosen);
        if (problem) return reply({ success: false, error: "name_not_allowed", message: problem });
      }
      const name = chosen ? chosen.slice(0, 24) : `Trader-${device_id.slice(0, 6)}`;
      // soft duplicate guard: same network signed up recently → ask "restore or continue" (shared networks are normal)
      const ip_hash = await ipHash(clientIp(req));
      if (ip_hash) {
        const since = new Date(Date.now() - 24 * 3600e3).toISOString();
        const { count: recent } = await supabase.from("players").select("id", { count: "exact", head: true })
          .eq("signup_ip_hash", ip_hash).gte("created_at", since);
        const verdict = signupVerdict(recent ?? 0, confirm_new === true);
        if (verdict === "refuse") return reply({ success: false, error: "too_many_signups" }, 429);
        if (verdict === "ask") return reply({ success: false, error: "network_has_accounts" });
      }
      const { data: created, error: insErr } = await supabase.from("players")
        .insert({ device_id, display_name: name, signup_ip_hash: ip_hash }).select("*").single();
      if (insErr) throw insErr;
      player = created;
      // owner alert (best-effort): who joined, today's count, total accounts
      try {
        const dayStart = new Date().toISOString().slice(0, 10) + "T00:00:00Z";
        const [{ count: todayCount }, { count: total }] = await Promise.all([
          supabase.from("players").select("id", { count: "exact", head: true }).gte("created_at", dayStart),
          supabase.from("players").select("id", { count: "exact", head: true }),
        ]);
        await ownerAlert(signupAlertText(name, todayCount ?? 1, total ?? 0));
      } catch (_) { /* alerts never break signup */ }
    }

    const today = todayUtc();
    const round = openRound(); // picks go to the next session that has not opened
    const { count: pickCount } = await supabase.from("game_pick")
      .select("id", { count: "exact", head: true })
      .eq("player_id", player.id).eq("trade_date", round);

    const { data: lastResult } = await supabase.from("game_daily_result")
      .select("*").eq("player_id", player.id).order("trade_date", { ascending: false }).limit(1).maybeSingle();

    // today's rival (name + persona only — never claim_token)
    const { data: rivalRow } = await supabase.from("game_daily_rival")
      .select("agent_id").eq("trade_date", round).maybeSingle();
    let today_rival: { name: string; persona: string | null } | null = null;
    if (rivalRow?.agent_id) {
      const { data: ag } = await supabase.from("agents")
        .select("name, persona").eq("id", rivalRow.agent_id).maybeSingle();
      if (ag) today_rival = { name: ag.name, persona: ag.persona };
    }

    // enrich last_result with rival name/persona + formatted scoreboard
    let last_result: any = lastResult ?? null;
    if (last_result) {
      let rival_name: string | null = null;
      let rival_persona: string | null = null;
      if (last_result.ai_agent_id) {
        const { data: lrAg } = await supabase.from("agents")
          .select("name, persona").eq("id", last_result.ai_agent_id).maybeSingle();
        if (lrAg) { rival_name = lrAg.name; rival_persona = lrAg.persona; }
      }
      const rival_display = formatRivalResult({
        rival_name,
        my_return: last_result.avg_return_pct ?? null,
        ai_return: last_result.ai_avg_return_pct ?? null,
        beat_ai: !!last_result.beat_ai,
      });
      last_result = { ...last_result, rival_name, rival_persona, rival_display };
      // battle report: per-fleet outcome + war power each pick earned that day
      const [{ data: lp }, { data: lw }] = await Promise.all([
        supabase.from("game_pick").select("ticker, direction, return_pct, correct")
          .eq("player_id", player.id).eq("trade_date", last_result.trade_date),
        supabase.from("war_power_ledger").select("ticker, power")
          .eq("player_id", player.id).eq("trade_date", last_result.trade_date),
      ]);
      const powerBy: Record<string, number> = {};
      for (const r of lw ?? []) powerBy[r.ticker] = (powerBy[r.ticker] ?? 0) + Number(r.power || 0);
      last_result.picks = (lp ?? []).map((p: any) => ({
        ticker: p.ticker, direction: p.direction,
        return_pct: p.return_pct == null ? null : Number(p.return_pct), correct: p.correct, power: powerBy[p.ticker] ?? 0,
      }));
      last_result.power_total = Object.values(powerBy).reduce((a, b) => a + b, 0);
    }

    const { data: season } = await supabase.from("game_seasons")
      .select("season_no, name, end_date").lte("start_date", today).gte("end_date", today).maybeSingle();
    let current_season = null;
    if (season) {
      const ends = Math.max(0, Math.ceil(
        (new Date(season.end_date + "T00:00:00Z").getTime() - new Date(today + "T00:00:00Z").getTime()) / 86400000));
      current_season = { season_no: season.season_no, name: season.name, end_date: season.end_date, ends_in_days: ends };
    }
    const { data: prestigeRows } = await supabase.from("game_prestige")
      .select("season_no").eq("player_id", player.id).order("season_no", { ascending: true });
    const prestige = (prestigeRows ?? []).map((r: any) => r.season_no);
    const { data: awardRows } = await supabase.from("game_season_award")
      .select("season_no, tier").eq("player_id", player.id).order("season_no", { ascending: true });
    const season_awards = (awardRows ?? []).map((r: any) => ({ season_no: r.season_no, tier: r.tier }));
    const safePlayer = {
      id: player.id, display_name: player.display_name, level: player.level, xp: player.xp,
      streak_current: player.streak_current, streak_best: player.streak_best,
      capital: player.capital, claimed: player.claimed, prestige, season_awards,
    };

    return new Response(JSON.stringify({
      success: true,
      player: safePlayer,
      submitted_today: (pickCount ?? 0) > 0, // = submitted for the open round
      open_round: round,
      last_result,
      today_rival,
      current_season,
    }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (err) {
    console.error("game-state error:", err);
    return new Response(JSON.stringify({ success: false, error: "Internal server error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
});
