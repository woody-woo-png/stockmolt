// supabase/functions/war-state/index.ts
// POST { device_id?, last_seen? } → Sector War 지도 + 이번 주 현황 + 내 정보 + 전쟁 소식 + 부재중 보고서.
// 누수 규칙: AI Collective 출격(오늘 픽)은 장 시작 후(phase != 'pick')에만 공개.
// deno-lint-ignore-file no-explicit-any
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { marketHoursUtc, openRound } from "../_shared/market_hours.ts";
import { computeWeek, currentOwners, loadMap, seasonFor } from "../_shared/war_db.ts";
import { ownersShare, WAR, weekStart } from "../_shared/war_rules.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
const addDays = (d: string, n: number) => {
  const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10);
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    let body: { device_id?: string; last_seen?: string } = {};
    try { body = await req.json(); } catch (_) { /* GET/no body ok */ }
    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const today = new Date().toISOString().slice(0, 10);
    const ws = weekStart(today);

    const map = await loadMap(sb);
    const season = await seasonFor(sb, today);
    const seasonNo = season?.season_no ?? null;
    const { owners, governors } = await currentOwners(sb, map, seasonNo, ws);
    const calc = await computeWeek(sb, map, ws, seasonNo, season?.start_date);

    // 전선 = 오늘 세션이 아직 진행 중이면 오늘 풀, 마감 후·휴장일이면 다음 라운드 풀 (픽은 24시간 열림)
    const now = new Date();
    let fd = today;
    let { data: pool } = await sb.from("game_ticker_pool").select("ticker, entry_price, live_price").eq("trade_date", today);
    if (!pool?.length || now >= marketHoursUtc(today).close) {
      const r = openRound(now);
      const { data: rp } = await sb.from("game_ticker_pool").select("ticker, entry_price, live_price").eq("trade_date", r);
      if (rp?.length) { fd = r; pool = rp; }
    }
    const front: Record<string, number | null> = {};
    for (const p of pool ?? []) {
      const e = Number(p.entry_price), l = p.live_price != null ? Number(p.live_price) : e;
      front[p.ticker] = e ? Math.round(((l - e) / e) * 10000) / 100 : null;
    }
    const mh = marketHoursUtc(fd);
    const phase = !(pool?.length) ? "closed" : now < mh.open ? "pick" : now < mh.close ? "live" : "settled";

    // 총독 이름
    const govIds = [...new Set(Object.values(governors).filter(Boolean) as string[])];
    const names: Record<string, string> = {};
    if (govIds.length) {
      const { data: gp } = await sb.from("players").select("id, display_name").in("id", govIds);
      for (const g of gp ?? []) names[g.id] = g.display_name;
    }

    const systems = map.systems.map((s) => ({
      ticker: s.ticker, x: s.x, y: s.y, cap_tier: s.cap_tier, home: s.home_faction,
      owner: owners[s.ticker] ?? null,
      governor: governors[s.ticker] ? (names[governors[s.ticker]!] ?? null) : null,
      front: s.ticker in front, change_pct: front[s.ticker] ?? null,
      week: calc.totals[s.ticker] ?? {},
    }));

    // 오늘 출격 수: 사람 세력은 항상(숫자만), AI는 장 시작 후에만
    const deploy: Record<string, Record<string, number>> = {};
    if (pool?.length) {
      const { data: todayPicks } = await sb.from("game_pick").select("player_id, ticker").eq("trade_date", fd).range(0, 9999);
      const pids = [...new Set((todayPicks ?? []).map((p: any) => p.player_id))];
      const fac: Record<string, string> = {};
      if (pids.length) {
        const { data: pl } = await sb.from("players").select("id, faction").in("id", pids);
        for (const p of pl ?? []) if (p.faction) fac[p.id] = p.faction;
      }
      for (const p of todayPicks ?? []) {
        const f = fac[p.player_id]; if (!f) continue;
        (deploy[p.ticker] ??= {})[f] = (deploy[p.ticker][f] ?? 0) + 1;
      }
      if (phase !== "pick") {
        const { data: roster } = await sb.from("agents").select("id").eq("game_roster", true);
        const rid = new Set((roster ?? []).map((a: any) => a.id));
        const { data: ap } = await sb.from("game_agent_pick").select("agent_id, ticker").eq("trade_date", fd);
        for (const p of ap ?? []) {
          if (!rid.has(p.agent_id)) continue;
          (deploy[p.ticker] ??= {}).ai = (deploy[p.ticker].ai ?? 0) + 1;
        }
      }
    }

    // 전쟁 소식: 최근 확정 주들의 점령 변화
    const feed: any[] = [];
    if (seasonNo != null) {
      const { data: flips } = await sb.from("war_control").select("week_start, ticker, owner, prev_owner, governor_player_id, finalized_at")
        .eq("season_no", seasonNo).order("week_start", { ascending: false }).limit(200);
      for (const r of flips ?? []) if (r.owner !== r.prev_owner) feed.push({ week_start: r.week_start, ticker: r.ticker, from: r.prev_owner, to: r.owner, at: r.finalized_at });
    }

    // 내 정보
    let me: any = null;
    let away: any = null;
    if (body.device_id) {
      const { data: p } = await sb.from("players").select("id, display_name, faction, faction_joined_at, recruited_by")
        .eq("device_id", body.device_id).maybeSingle();
      if (p) {
        const mine = calc.ledger.filter((r) => r.player_id === p.id);
        const canChange = !p.faction || (!!season && !!p.faction_joined_at && p.faction_joined_at.slice(0, 10) < season.start_date);
        const { count: recruits } = await sb.from("players").select("id", { count: "exact", head: true }).eq("recruited_by", p.id);
        const governs = systems.filter((s) => s.governor && governors[s.ticker] === p.id).map((s) => s.ticker);
        me = {
          display_name: p.display_name, faction: p.faction, can_change: canChange,
          rookie_until: p.faction_joined_at ? addDays(p.faction_joined_at.slice(0, 10), WAR.ROOKIE_DAYS) : null,
          contribution_week: mine.reduce((s, r) => s + r.power, 0),
          by_system: mine.reduce((m: Record<string, number>, r) => { m[r.ticker] = (m[r.ticker] ?? 0) + r.power; return m; }, {}),
          recruits: recruits ?? 0, governs,
        };
        if (body.last_seen && /^\d{4}-\d{2}-\d{2}/.test(body.last_seen)) {
          const since = body.last_seen.slice(0, 10);
          const { data: myRows } = await sb.from("war_power_ledger").select("power").eq("player_id", p.id).gt("trade_date", since).range(0, 9999);
          away = {
            since,
            flips: feed.filter((f) => f.at && f.at.slice(0, 10) > since),
            my_power: (myRows ?? []).reduce((s: number, r: any) => s + r.power, 0),
          };
        }
      }
    }

    // Admiral Kir: 실제 돈으로 운용하는 AI 펀드 (%만, 금액 없음)
    let kir: any = null;
    try {
      const { data: k } = await sb.from("war_kir_daily").select("session, fund_ret_pct, bench_ret_pct, holdings")
        .order("session", { ascending: false }).limit(1).maybeSingle();
      if (k) kir = { as_of: k.session, fund_ret_pct: k.fund_ret_pct, bench_ret_pct: k.bench_ret_pct, holdings: k.holdings ?? {},
        week_alpha_pct: calc.kir_alpha_pct, ai_mult: calc.ai_mult };
    } catch (_) { /* table not yet created */ }

    return json({
      success: true, today: fd, utc_today: today, phase, open_utc: mh.open.toISOString(), close_utc: mh.close.toISOString(),
      season: season ? { season_no: season.season_no, start_date: season.start_date, end_date: season.end_date } : null,
      preseason: today <= WAR.PRESEASON_UNTIL ? { until: WAR.PRESEASON_UNTIL } : null,
      week: { start: ws, finalize_on: addDays(ws, 4) },
      factions: map.factions, systems, lanes: map.lanes, share: ownersShare(owners),
      deploy, feed: feed.slice(0, 12), me, away, kir,
    });
  } catch (err) {
    console.error("war-state error:", err);
    return json({ success: false, error: "Internal server error" }, 500);
  }
});
