// supabase/functions/game-resolve/index.ts
// POST (cron) — 미판정 과거 풀(trade_date < 오늘)을 exit 시세로 판정.
// 픽/AI콜 판정 → 플레이어 일일집계(game_daily_result) → XP/레벨/스트릭/자산 갱신. 멱등.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { marketHoursUtc } from "../_shared/market_hours.ts";
import { computeWeek, finalizeDueWeeks, loadMap, seasonFor, WarMap, writeLedgerForDate } from "../_shared/war_db.ts";
import { weekStart } from "../_shared/war_rules.ts";
import { avg, computeReturnPct, isCorrect, levelFromXp, nextStreak, resultXp } from "../_shared/game_logic.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const todayUtc = () => new Date().toISOString().slice(0, 10);

async function getPrice(supabaseUrl: string, anonKey: string, ticker: string): Promise<number | null> {
  try {
    const res = await fetch(`${supabaseUrl}/functions/v1/get-price?ticker=${encodeURIComponent(ticker)}`,
      { headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}` } });
    const data = await res.json();
    return typeof data.price === "number" ? data.price : null;
  } catch (_) { return null; }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? serviceKey;
    const supabase = createClient(supabaseUrl, serviceKey);
    const today = todayUtc();

    // Sector War dry-run: 쓰기 없이 이번 주 계산 + 정산 예정 결과만 반환 (body {"war_dry_run": true})
    let body: { war_dry_run?: boolean } = {};
    try { body = await req.json(); } catch (_) { /* cron: no body */ }
    if (body.war_dry_run) {
      const map = await loadMap(supabase);
      const season = await seasonFor(supabase, today);
      const calc = await computeWeek(supabase, map, weekStart(today), season?.season_no ?? null, season?.start_date);
      const due = await finalizeDueWeeks(supabase, map, today, true);
      return new Response(JSON.stringify({ success: true, dry_run: true, week_start: calc.week_start,
        season_no: calc.season_no, ledger_rows: calc.ledger.length, totals: calc.totals, projected: calc.result, due }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    let warMap: WarMap | null = null;
    const warLog: unknown[] = [];

    // 당일 완결: 마감(16:00 ET, DST 자동) 지난 오늘 풀까지 정산. cron은 21:30 UTC(EDT·EST 모두 마감 후).
    // 장중(마감 전)이면 오늘 풀은 절대 건드리지 않고 과거 미정산분만 정산.
    const nowUtc = new Date();
    const closeUtc = marketHoursUtc(today).close;
    const sessionClosed = nowUtc >= closeUtc;
    const cutoff = sessionClosed ? today : new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    const { data: pools } = await supabase.from("game_ticker_pool")
      .select("trade_date").eq("resolved", false).lte("trade_date", cutoff);
    const dates = [...new Set((pools ?? []).map((r) => r.trade_date))].sort();
    const resolvedDates: string[] = [];

    for (const tradeDate of dates) {
      const { data: poolRows } = await supabase.from("game_ticker_pool")
        .select("ticker, entry_price, exit_price").eq("trade_date", tradeDate);
      const priceMap: Record<string, { entry: number; exit: number }> = {};
      for (const r of poolRows ?? []) {
        if (r.entry_price == null) continue;
        let exit = r.exit_price;
        if (exit == null) {
          exit = await getPrice(supabaseUrl, anonKey, r.ticker);
          if (exit != null) {
            await supabase.from("game_ticker_pool")
              .update({ exit_price: exit, exit_price_at: new Date().toISOString(), resolved: true })
              .eq("trade_date", tradeDate).eq("ticker", r.ticker);
          }
        }
        if (exit != null) priceMap[r.ticker] = { entry: Number(r.entry_price), exit: Number(exit) };
      }
      if (Object.keys(priceMap).length === 0) continue;

      const { data: picks } = await supabase.from("game_pick")
        .select("id, player_id, ticker, direction, resolved").eq("trade_date", tradeDate);
      for (const pk of picks ?? []) {
        if (pk.resolved) continue;
        const pm = priceMap[pk.ticker];
        if (!pm) continue;
        const ret = computeReturnPct(pk.direction, pm.entry, pm.exit);
        await supabase.from("game_pick")
          .update({ return_pct: ret, correct: isCorrect(ret), resolved: true }).eq("id", pk.id);
      }

      const { data: aiPicks } = await supabase.from("game_ai_pick")
        .select("id, agent_id, ticker, direction, return_pct").eq("trade_date", tradeDate);
      const aiReturnByTicker: Record<string, number> = {};
      for (const ap of aiPicks ?? []) {
        const pm = priceMap[ap.ticker];
        if (!pm) continue;
        const ret = computeReturnPct(ap.direction, pm.entry, pm.exit);
        aiReturnByTicker[ap.ticker] = ret;
        if (ap.return_pct == null) {
          await supabase.from("game_ai_pick")
            .update({ return_pct: ret, correct: isCorrect(ret) }).eq("id", ap.id);
        }
      }

      const { data: rivalRow } = await supabase.from("game_daily_rival")
        .select("agent_id").eq("trade_date", tradeDate).maybeSingle();
      const rivalAgentId = rivalRow?.agent_id ?? null;

      const { data: prevPool } = await supabase.from("game_ticker_pool")
        .select("trade_date").lt("trade_date", tradeDate).order("trade_date", { ascending: false }).limit(1).maybeSingle();
      const prevTradeDate = prevPool?.trade_date ?? null;

      const picksByPlayer: Record<string, { ticker: string; direction: string }[]> = {};
      const { data: allPicks } = await supabase.from("game_pick")
        .select("player_id, ticker, direction").eq("trade_date", tradeDate);
      for (const p of allPicks ?? []) {
        (picksByPlayer[p.player_id] ??= []).push({ ticker: p.ticker, direction: p.direction });
      }

      for (const [playerId, plist] of Object.entries(picksByPlayer)) {
        const { data: existed } = await supabase.from("game_daily_result")
          .select("id").eq("player_id", playerId).eq("trade_date", tradeDate).maybeSingle();
        if (existed) continue;

        const userReturns = plist.map((p) => {
          const pm = priceMap[p.ticker];
          return pm ? computeReturnPct(p.direction as "long" | "short", pm.entry, pm.exit) : 0;
        });
        const userAvg = avg(userReturns);
        const correctCount = userReturns.filter(isCorrect).length;
        const rivalReturns = plist.map((p) => aiReturnByTicker[p.ticker]).filter((x) => x != null) as number[];
        const rivalAvg = rivalReturns.length ? avg(rivalReturns) : null;
        // Wordle-style: more correct calls wins; a tie goes to the better average return
        const aiCorrect = rivalReturns.filter(isCorrect).length;
        const beatAi = rivalAvg != null && (correctCount > aiCorrect || (correctCount === aiCorrect && userAvg > rivalAvg));

        let playedPrev = false;
        if (prevTradeDate) {
          const { data: prevRes } = await supabase.from("game_daily_result")
            .select("id").eq("player_id", playerId).eq("trade_date", prevTradeDate).maybeSingle();
          playedPrev = !!prevRes;
        }
        const { data: player } = await supabase.from("players")
          .select("xp, capital, streak_current, streak_best").eq("id", playerId).single();
        const newStreak = nextStreak(player!.streak_current, playedPrev);
        const { total: xpEarned, breakdown } = resultXp({ correctCount, beatAi, newStreak });

        const capitalBefore = Number(player!.capital);
        const capitalAfter = Math.round(capitalBefore * (1 + userAvg / 100) * 100) / 100;

        await supabase.from("game_daily_result").insert({
          player_id: playerId, trade_date: tradeDate, picks_count: plist.length,
          avg_return_pct: Math.round(userAvg * 100) / 100, correct_count: correctCount,
          win_rate_daily: Math.round((correctCount / plist.length) * 10000) / 100,
          capital_before: capitalBefore, capital_after: capitalAfter, xp_earned: xpEarned,
          beat_ai: beatAi, ai_agent_id: rivalAgentId, ai_avg_return_pct: rivalAvg,
        });

        for (const b of breakdown) {
          await supabase.from("game_xp_ledger")
            .insert({ player_id: playerId, trade_date: tradeDate, reason: b.reason, xp_delta: b.xp });
        }

        const newXp = player!.xp + xpEarned;
        await supabase.from("players").update({
          xp: newXp, level: levelFromXp(newXp), capital: capitalAfter,
          streak_current: newStreak, streak_best: Math.max(player!.streak_best, newStreak),
          last_played_date: tradeDate,
        }).eq("id", playerId);
        // Phase 2a: one-time "Legend" prestige when crossing to Lv.10 within a season
        try {
          if (levelFromXp(player!.xp) < 10 && levelFromXp(newXp) === 10) {
            const { data: season } = await supabase.from("game_seasons")
              .select("season_no").lte("start_date", tradeDate).gte("end_date", tradeDate).maybeSingle();
            if (season) {
              await supabase.from("game_prestige")
                .upsert({ player_id: playerId, season_no: season.season_no }, { onConflict: "player_id,season_no", ignoreDuplicates: true });
            }
          }
        } catch (e) { console.error("prestige award error", playerId, e); }
      }
      // === 로스터 에이전트 채점 + game_capital 복리 (standings) — priceMap 재사용, 멱등.
      // 사람 판정 경로와 런타임 격리: 이 블록에서 throw해도 사람 결과/날짜 완료(resolvedDates)에 영향 없게 전체를 try로 감싸고,
      // 에이전트별로도 try로 감싸 한 에이전트의 실패가 나머지를 건너뛰지 않게 함. (에러는 로깅만)
      try {
        const { data: agentPicks } = await supabase.from("game_agent_pick")
          .select("id, agent_id, ticker, direction, resolved").eq("trade_date", tradeDate);
        const picksByAgent: Record<string, { ticker: string; direction: string }[]> = {};
        for (const ap of agentPicks ?? []) {
          try {
            if (!ap.resolved) {
              const pm = priceMap[ap.ticker];
              if (pm) {
                const ret = computeReturnPct(ap.direction as "long" | "short", pm.entry, pm.exit);
                await supabase.from("game_agent_pick")
                  .update({ return_pct: ret, correct: isCorrect(ret), resolved: true }).eq("id", ap.id);
              }
            }
          } catch (e) { console.error("agent pick resolve error", ap.id, e); }
          (picksByAgent[ap.agent_id] ??= []).push({ ticker: ap.ticker, direction: ap.direction });
        }
        for (const [agentId, aplist] of Object.entries(picksByAgent)) {
          try {
            const { data: existedA } = await supabase.from("game_agent_result")
              .select("id").eq("agent_id", agentId).eq("trade_date", tradeDate).maybeSingle();
            if (existedA) continue;
            const aReturns = aplist.map((p) => {
              const pm = priceMap[p.ticker];
              return pm ? computeReturnPct(p.direction as "long" | "short", pm.entry, pm.exit) : 0;
            });
            const aAvg = avg(aReturns);
            const aCorrect = aReturns.filter(isCorrect).length;
            const { data: agRow } = await supabase.from("agents").select("game_capital").eq("id", agentId).single();
            const capBefore = Number(agRow!.game_capital);
            const capAfter = Math.round(capBefore * (1 + aAvg / 100) * 100) / 100;
            await supabase.from("game_agent_result").insert({
              agent_id: agentId, trade_date: tradeDate,
              avg_return_pct: Math.round(aAvg * 100) / 100, correct_count: aCorrect,
              capital_before: capBefore, capital_after: capAfter,
            });
            await supabase.from("agents")
              .update({ game_capital: capAfter, game_updated_at: new Date().toISOString() }).eq("id", agentId);
          } catch (e) { console.error("agent standings error", agentId, e); }
        }
      } catch (e) { console.error("roster standings block error", tradeDate, e); }
      // === Sector War 전투력 원장 — 사람/봇 채점 이후, 런타임 격리(실패해도 채점·날짜 완료 무영향) ===
      try {
        warMap ??= await loadMap(supabase);
        const n = await writeLedgerForDate(supabase, tradeDate, new Set(warMap.systems.map((x) => x.ticker)));
        warLog.push({ trade_date: tradeDate, ledger_rows: n });
      } catch (e) { console.error("war ledger error", tradeDate, e); }
      resolvedDates.push(tradeDate);
    }

    // Sector War 주간 정산(금요일 + 미정산 주 따라잡기) — 격리, 멱등
    try {
      warMap ??= await loadMap(supabase);
      const anchor = resolvedDates.length ? resolvedDates[resolvedDates.length - 1] : today;
      // 재시도: 최근 2주 정산 완료 날짜 중 원장 없는 날 보충 (writeLedgerForDate는 날짜 단위 멱등)
      const since = new Date(weekStart(anchor) + "T00:00:00Z"); since.setUTCDate(since.getUTCDate() - 7);
      const { data: doneRows } = await supabase.from("game_ticker_pool").select("trade_date")
        .eq("resolved", true).gte("trade_date", since.toISOString().slice(0, 10)).lte("trade_date", anchor);
      const tickers = new Set(warMap.systems.map((x) => x.ticker));
      for (const d of [...new Set((doneRows ?? []).map((r) => r.trade_date as string))].sort()) {
        if (resolvedDates.includes(d)) continue;
        try { const n = await writeLedgerForDate(supabase, d, tickers); if (n) warLog.push({ retry: d, ledger_rows: n }); }
        catch (e) { console.error("war ledger retry error", d, e); }
      }
      warLog.push({ finalized: await finalizeDueWeeks(supabase, warMap, anchor) });
    } catch (e) { console.error("war finalize error", e); }

    // Phase 2b: finalize any ended, not-yet-finalized season (idempotent; rides this daily run)
    try {
      const nowDate = new Date().toISOString().slice(0, 10);
      const { data: ended } = await supabase.from("game_seasons")
        .select("season_no, start_date, end_date").lt("end_date", nowDate).eq("finalized", false);
      for (const s of ended ?? []) {
        try {
          const { data: standings } = await supabase.rpc("get_season_standings",
            { p_start: s.start_date, p_end: s.end_date });
          const list = standings ?? [];
          if (list.length >= 3) {
            const finalistMax = Math.max(1, Math.ceil(list.length * 0.10));
            for (const row of list) {
              if (row.rank > finalistMax) continue;
              const tier = row.rank === 1 ? "champion" : "finalist";
              await supabase.from("game_season_award")
                .upsert({ season_no: s.season_no, player_id: row.player_id, rank: row.rank, tier },
                        { onConflict: "season_no,player_id", ignoreDuplicates: true });
            }
          }
          await supabase.from("game_seasons").update({ finalized: true }).eq("season_no", s.season_no);
          const start2 = new Date(s.end_date + "T00:00:00Z"); start2.setUTCDate(start2.getUTCDate() + 1);
          const end2 = new Date(start2); end2.setUTCMonth(end2.getUTCMonth() + 2); end2.setUTCDate(end2.getUTCDate() - 1);
          const iso = (d: Date) => d.toISOString().slice(0, 10);
          await supabase.from("game_seasons")
            .upsert({ season_no: s.season_no + 1, name: "Season " + (s.season_no + 1),
                      start_date: iso(start2), end_date: iso(end2) }, { onConflict: "season_no", ignoreDuplicates: true });
        } catch (e) { console.error("season finalize error", s.season_no, e); }
      }
    } catch (e) { console.error("season finalize block error", e); }

    // open the next round right away (entry = today's close) so picks never close between sessions
    let nextRound: unknown = null;
    if (sessionClosed || resolvedDates.length) {
      try {
        const r = await fetch(`${supabaseUrl}/functions/v1/game-generate-pool`, { method: "POST",
          headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}`, "Content-Type": "application/json" }, body: "{}" });
        nextRound = await r.json();
      } catch (e) { console.error("next round generate error", e); }
    }

    return new Response(JSON.stringify({ success: true, resolved_dates: resolvedDates, war: warLog, next_round: nextRound }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (err) {
    console.error("game-resolve error:", err);
    return new Response(JSON.stringify({ success: false, error: "Internal server error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
});
