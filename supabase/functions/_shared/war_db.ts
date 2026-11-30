// supabase/functions/_shared/war_db.ts
// Sector War DB 헬퍼 (service-role client 전용). 규칙 계산은 war_rules.ts.
// deno-lint-ignore-file no-explicit-any
import {
  Faction, KirDay, kirMult, kirWeekAlpha, LedgerRow, Owners, pickPower, recruitBonus, resolveWeek, rookieMult, streakMult,
  tallyWeek, Totals, WAR, weekStart,
} from "./war_rules.ts";

type SB = any;

export interface WarMap {
  systems: { ticker: string; x: number; y: number; cap_tier: number; home_faction: Faction | null }[];
  lanes: [string, string][];
  factions: { id: string; name: string; color: string; is_npc: boolean; sort: number }[];
}

export async function loadMap(sb: SB): Promise<WarMap> {
  const [s, l, f] = await Promise.all([
    sb.from("war_systems").select("ticker, x, y, cap_tier, home_faction").eq("active", true),
    sb.from("war_lanes").select("a, b"),
    sb.from("war_factions").select("id, name, color, is_npc, sort").order("sort"),
  ]);
  if (s.error) throw s.error;
  return {
    systems: s.data ?? [],
    lanes: (l.data ?? []).map((r: any) => [r.a, r.b] as [string, string]),
    factions: f.data ?? [],
  };
}

export async function seasonFor(sb: SB, date: string): Promise<{ season_no: number; start_date: string; end_date: string } | null> {
  const { data } = await sb.from("game_seasons").select("season_no, start_date, end_date")
    .lte("start_date", date).gte("end_date", date).maybeSingle();
  return data ?? null;
}

/** 시즌 내 beforeWeek 이전의 최신 확정 스냅샷. 없으면 초기 배치(home_faction). */
export async function currentOwners(sb: SB, map: WarMap, seasonNo: number | null, beforeWeek?: string):
  Promise<{ owners: Owners; governors: Record<string, string | null>; asOfWeek: string | null }> {
  const owners: Owners = {};
  const governors: Record<string, string | null> = {};
  for (const s of map.systems) { owners[s.ticker] = s.home_faction ?? null; governors[s.ticker] = null; }
  if (seasonNo == null) return { owners, governors, asOfWeek: null };
  let q = sb.from("war_control").select("week_start").eq("season_no", seasonNo);
  if (beforeWeek) q = q.lt("week_start", beforeWeek);
  const { data: last } = await q.order("week_start", { ascending: false }).limit(1).maybeSingle();
  if (!last) return { owners, governors, asOfWeek: null };
  const { data: rows } = await sb.from("war_control").select("ticker, owner, governor_player_id")
    .eq("season_no", seasonNo).eq("week_start", last.week_start);
  for (const r of rows ?? []) {
    if (!(r.ticker in owners)) continue;
    owners[r.ticker] = r.owner ?? null;
    governors[r.ticker] = r.governor_player_id ?? null;
  }
  return { owners, governors, asOfWeek: last.week_start };
}

const addDays = (d: string, n: number) => {
  const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10);
};

/** 정산된 날짜의 픽 → 전투력 원장. 날짜 단위 멱등(이미 있으면 skip). */
export async function writeLedgerForDate(sb: SB, tradeDate: string, systemTickers: Set<string>): Promise<number> {
  if (tradeDate < WAR.START_DATE) return 0;
  const { count } = await sb.from("war_power_ledger").select("id", { count: "exact", head: true }).eq("trade_date", tradeDate);
  if ((count ?? 0) > 0) return 0;
  const ws = weekStart(tradeDate);
  const rows: any[] = [];

  const { data: picks } = await sb.from("game_pick").select("player_id, ticker, return_pct, resolved")
    .eq("trade_date", tradeDate).range(0, 9999);
  const pids = [...new Set((picks ?? []).map((p: any) => p.player_id))];
  if (pids.length) {
    const { data: players } = await sb.from("players").select("id, faction, faction_joined_at, streak_current").in("id", pids);
    const { data: results } = await sb.from("game_daily_result").select("player_id, beat_ai").eq("trade_date", tradeDate).in("player_id", pids);
    const pmap: Record<string, any> = {}; for (const p of players ?? []) pmap[p.id] = p;
    const beat: Record<string, boolean> = {}; for (const r of results ?? []) beat[r.player_id] = !!r.beat_ai;
    for (const pk of picks ?? []) {
      const pl = pmap[pk.player_id];
      if (!pl?.faction || !pk.resolved || pk.return_pct == null || !systemTickers.has(pk.ticker)) continue;
      const base = pickPower({ returnPct: Number(pk.return_pct), beatAi: !!beat[pk.player_id] });
      const mult = streakMult(pl.streak_current ?? 0) * rookieMult(pl.faction_joined_at, tradeDate);
      rows.push({ trade_date: tradeDate, week_start: ws, ticker: pk.ticker, faction: pl.faction,
        player_id: pk.player_id, base, mult, power: Math.round(base * mult) });
    }
  }

  const { data: roster } = await sb.from("agents").select("id").eq("game_roster", true);
  const rosterIds = new Set((roster ?? []).map((a: any) => a.id));
  const { data: apicks } = await sb.from("game_agent_pick").select("agent_id, ticker, return_pct, resolved")
    .eq("trade_date", tradeDate).range(0, 9999);
  for (const ap of apicks ?? []) {
    if (!rosterIds.has(ap.agent_id) || !ap.resolved || ap.return_pct == null || !systemTickers.has(ap.ticker)) continue;
    const base = pickPower({ returnPct: Number(ap.return_pct), beatAi: false });
    rows.push({ trade_date: tradeDate, week_start: ws, ticker: ap.ticker, faction: "ai",
      agent_id: ap.agent_id, base, mult: 1, power: base });
  }
  if (!rows.length) return 0;
  const { error } = await sb.from("war_power_ledger").insert(rows); // 한 번에(원자적)
  if (error) throw error;
  return rows.length;
}

async function weekLedger(sb: SB, ws: string): Promise<LedgerRow[]> {
  const { data, error } = await sb.from("war_power_ledger")
    .select("trade_date, ticker, faction, player_id, agent_id, power").eq("week_start", ws).range(0, 19999);
  if (error) throw error;
  return data ?? [];
}

/** 이번 주 활성 신병 수 → 추천인별 배수. 활성 = 그 주 RECRUIT_MIN_DAYS 거래일 이상 제출. */
async function recruitBonuses(sb: SB, ws: string, playerIds: string[]): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  if (!playerIds.length) return out;
  const { data: recruits } = await sb.from("players").select("id, recruited_by").in("recruited_by", playerIds);
  if (!recruits?.length) return out;
  const { data: picks } = await sb.from("game_pick").select("player_id, trade_date")
    .in("player_id", recruits.map((r: any) => r.id)).gte("trade_date", ws).lte("trade_date", addDays(ws, 6)).range(0, 9999);
  const days: Record<string, Set<string>> = {};
  for (const p of picks ?? []) (days[p.player_id] ??= new Set()).add(p.trade_date);
  const active: Record<string, number> = {};
  for (const r of recruits) if ((days[r.id]?.size ?? 0) >= WAR.RECRUIT_MIN_DAYS) active[r.recruited_by] = (active[r.recruited_by] ?? 0) + 1;
  for (const [pid, n] of Object.entries(active)) out[pid] = recruitBonus(n);
  return out;
}

/** Admiral Kir 일별 비율(최근 ~3주). 테이블 없거나 실패하면 빈 배열 → 배수 1. */
export async function kirDays(sb: SB, ws: string): Promise<KirDay[]> {
  try {
    const { data, error } = await sb.from("war_kir_daily").select("session, ratio")
      .gte("session", addDays(ws, -21)).lte("session", addDays(ws, 6));
    if (error) return [];
    return (data ?? []).map((r: any) => ({ session: r.session, ratio: Number(r.ratio) }));
  } catch (_) { return []; }
}

export interface WeekCalc {
  kir_alpha_pct: number | null; ai_mult: number;
  week_start: string; season_no: number | null;
  owners: Owners; governors: Record<string, string | null>;
  ledger: LedgerRow[]; totals: Totals;
  result: Record<string, { owner: Faction | null; governor_player_id: string | null }>;
}

/** 한 주 계산(쓰기 없음). war-state의 '이번 주 현황'과 정산이 같은 계산을 씀. */
export async function computeWeek(sb: SB, map: WarMap, ws: string, seasonNo: number | null, seasonStart?: string): Promise<WeekCalc> {
  const { owners, governors } = await currentOwners(sb, map, seasonNo, ws);
  // 시즌이 주 중간에 시작하면 이전 시즌 날짜의 기여는 새 시즌 지도에 넣지 않음
  const ledger = (await weekLedger(sb, ws)).filter((r) => !seasonStart || r.trade_date >= seasonStart);
  const pids = [...new Set(ledger.filter((r) => r.player_id).map((r) => r.player_id as string))];
  const rb = await recruitBonuses(sb, ws, pids);
  const kir_alpha_pct = kirWeekAlpha(await kirDays(sb, ws), ws);
  const ai_mult = kirMult(kir_alpha_pct);
  const totals = tallyWeek({ ledger, owners, recruitBonusByPlayer: rb, aiMult: ai_mult });
  const result = resolveWeek({ totals, owners, ledger, prevGovernors: governors });
  return { kir_alpha_pct, ai_mult, week_start: ws, season_no: seasonNo, owners, governors, ledger, totals, result };
}

/** 정산 대상 주 처리: 금요일이면 이번 주 + 지난 미정산 주 따라잡기. 주 단위 멱등. */
export async function finalizeDueWeeks(sb: SB, map: WarMap, tradeDate: string, dryRun = false): Promise<any[]> {
  const curWs = weekStart(tradeDate);
  const isFriday = new Date(tradeDate + "T00:00:00Z").getUTCDay() === 5;
  const { data: wsRows } = await sb.from("war_power_ledger").select("week_start, trade_date")
    .gte("week_start", addDays(curWs, -70)).lte("week_start", curWs).order("trade_date", { ascending: false }).range(0, 19999);
  const lastDateByWeek: Record<string, string> = {};
  for (const r of wsRows ?? []) if (!lastDateByWeek[r.week_start]) lastDateByWeek[r.week_start] = r.trade_date;
  const out: any[] = [];
  for (const ws of Object.keys(lastDateByWeek).sort()) {
    if (!(ws < curWs || (ws === curWs && isFriday))) continue;
    const season = await seasonFor(sb, lastDateByWeek[ws]);
    const seasonNo = season?.season_no ?? null;
    if (seasonNo == null) continue;
    const { count } = await sb.from("war_control").select("ticker", { count: "exact", head: true })
      .eq("season_no", seasonNo).eq("week_start", ws);
    if ((count ?? 0) > 0) continue;
    const calc = await computeWeek(sb, map, ws, seasonNo, season?.start_date);
    const rows = Object.entries(calc.result).map(([ticker, r]) => ({
      season_no: seasonNo, week_start: ws, ticker, owner: r.owner, prev_owner: calc.owners[ticker] ?? null,
      governor_player_id: r.governor_player_id, totals: calc.totals[ticker] ?? {},
    }));
    const flips = rows.filter((r) => r.owner !== r.prev_owner).map((r) => ({ ticker: r.ticker, from: r.prev_owner, to: r.owner }));
    if (!dryRun) {
      const { error } = await sb.from("war_control").insert(rows);
      if (error) throw error;
    }
    out.push({ week_start: ws, season_no: seasonNo, flips, kir_alpha_pct: calc.kir_alpha_pct, ai_mult: calc.ai_mult, dry_run: dryRun });
  }
  return out;
}
