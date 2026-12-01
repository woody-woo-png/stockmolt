// supabase/functions/_shared/war_rules.ts
// Sector War 순수 규칙 모듈 — I/O 없음. 수치 조정은 WAR 상수만 바꾸면 됨.

export type Faction = "empire" | "cartel" | "ai";
export type Owners = Record<string, Faction | null>;
export type Totals = Record<string, Record<string, number>>;

export const WAR = {
  BASE: 100, MAG_PER_PCT: 20, MAG_CAP: 100, BEAT_AI: 50,
  STREAK3: 1.2, STREAK7: 1.5,
  ROOKIE: 2.0, ROOKIE_DAYS: 7,
  RECRUIT_EACH: 0.10, RECRUIT_CAP: 0.50, RECRUIT_MIN_DAYS: 3,
  DEFENDER: 1.2, UNDERDOG: 1.3,
  AI_TOP_N: 1, FRONT_SIZE: 6, // AI: 성계·일자별 최고 기여 1개만 인정 (2026-12-01 시뮬레이션 후 3→1)
  START_DATE: "2026-12-01", // 이 날짜 이전 거래일은 원장에 기록하지 않음(출시 전 봇 픽 제외). 배포일에 맞춰 조정
  KIR_WIN: 1.2, KIR_LOSE: 0.9, // Admiral Kir: 그 주 실제 펀드가 VOO를 이기면 AI 전투력 ×1.2, 지면 ×0.9, 데이터 없으면 ×1
  PRESEASON_UNTIL: "2026-11-30", // 2026-12-01 초기화로 Preseason 없앰 — 오늘부터 Season 1
  HUMAN_FACTIONS: ["empire", "cartel"] as Faction[],
  ALL_FACTIONS: ["empire", "cartel", "ai"] as Faction[],
};

export interface LedgerRow {
  trade_date: string;
  ticker: string;
  faction: string;
  player_id: string | null;
  agent_id: string | null;
  power: number;
}

/** 픽 1개 기본 전투력. 틀리면 0. */
export function pickPower({ returnPct, beatAi }: { returnPct: number; beatAi: boolean }): number {
  if (!(returnPct > 0)) return 0;
  const mag = Math.min(Math.round(returnPct * WAR.MAG_PER_PCT), WAR.MAG_CAP);
  return WAR.BASE + mag + (beatAi ? WAR.BEAT_AI : 0);
}

export function streakMult(streak: number): number {
  if (streak >= 7) return WAR.STREAK7;
  if (streak >= 3) return WAR.STREAK3;
  return 1;
}

export function rookieMult(joinedAtIso: string | null, tradeDate: string): number {
  if (!joinedAtIso) return 1;
  const joined = new Date(joinedAtIso.slice(0, 10) + "T00:00:00Z").getTime();
  const days = (new Date(tradeDate + "T00:00:00Z").getTime() - joined) / 86400000;
  return days >= 0 && days < WAR.ROOKIE_DAYS ? WAR.ROOKIE : 1;
}

export function recruitBonus(activeRecruits: number): number {
  return 1 + Math.min(Math.max(0, activeRecruits) * WAR.RECRUIT_EACH, WAR.RECRUIT_CAP);
}

/** 그 날짜가 속한 주의 월요일(UTC). */
export function weekStart(dateStr: string): string {
  const d = new Date(dateStr + "T00:00:00Z");
  const back = (d.getUTCDay() + 6) % 7; // Mon=0 … Sun=6
  d.setUTCDate(d.getUTCDate() - back);
  return d.toISOString().slice(0, 10);
}

function neighbors(lanes: [string, string][]): Record<string, string[]> {
  const n: Record<string, string[]> = {};
  for (const [a, b] of lanes) { (n[a] ??= []).push(b); (n[b] ??= []).push(a); }
  return n;
}

/** 이웃 중 주인이 다른 성계가 하나라도 있는 성계. */
export function borderSystems(owners: Owners, lanes: [string, string][]): string[] {
  const n = neighbors(lanes);
  return Object.keys(owners).filter((t) => (n[t] ?? []).some((x) => x in owners && owners[x] !== owners[t]));
}

function seededShuffle<T>(arr: T[], seedStr: string): T[] {
  let seed = 0;
  for (const ch of seedStr) seed = (seed * 31 + ch.charCodeAt(0)) % 233280;
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    seed = (seed * 9301 + 49297) % 233280;
    const j = Math.floor((seed / 233280) * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * 오늘의 전선. 국경 성계 우선(margins 주면 접전=작은 값 우선), 부족하면 나머지로 채움. 결정적.
 * margins[ticker] = 이번 주 1·2위 전투력 차 비율(0=완전 접전).
 */
export function pickFront(
  { tickers, owners, lanes, seed, margins, size = WAR.FRONT_SIZE }:
  { tickers: string[]; owners: Owners; lanes: [string, string][]; seed: string; margins?: Record<string, number>; size?: number },
): string[] {
  const border = new Set(borderSystems(owners, lanes).filter((t) => tickers.includes(t)));
  let cand = seededShuffle(tickers.filter((t) => border.has(t)), seed);
  if (margins) {
    // 절반은 접전 순(전투 지속감), 나머지 절반은 랜덤 국경(새 전선)
    const hot = cand.filter((t) => t in margins).map((t, i) => ({ t, i, m: margins[t] }))
      .sort((a, b) => a.m - b.m || a.i - b.i).map((x) => x.t).slice(0, Math.ceil(size / 2));
    cand = [...hot, ...cand.filter((t) => !hot.includes(t))];
  }
  const rest = seededShuffle(tickers.filter((t) => !border.has(t)), seed + "#rest");
  return [...cand, ...rest].slice(0, size);
}

/** 영토가 가장 적은 세력들(동률 포함). */
function underdogs(owners: Owners): Set<string> {
  const cnt: Record<string, number> = {};
  for (const f of WAR.ALL_FACTIONS) cnt[f] = 0;
  for (const o of Object.values(owners)) if (o) cnt[o] = (cnt[o] ?? 0) + 1;
  const min = Math.min(...Object.values(cnt));
  return new Set(Object.keys(cnt).filter((f) => cnt[f] === min));
}

/** 주간 성계별 세력 전투력(배수 적용 후, 정수). */
export function tallyWeek(
  { ledger, owners, recruitBonusByPlayer, aiMult = 1 }:
  { ledger: LedgerRow[]; owners: Owners; recruitBonusByPlayer: Record<string, number>; aiMult?: number },
): Totals {
  const raw: Totals = {};
  const aiByDay: Record<string, number[]> = {};
  for (const r of ledger) {
    if (r.agent_id) {
      (aiByDay[r.ticker + "|" + r.trade_date] ??= []).push(r.power);
      continue;
    }
    const mult = recruitBonusByPlayer[r.player_id ?? ""] ?? 1;
    const t = (raw[r.ticker] ??= {});
    t[r.faction] = (t[r.faction] ?? 0) + r.power * mult;
  }
  for (const [key, list] of Object.entries(aiByDay)) {
    const ticker = key.split("|")[0];
    const top = [...list].sort((a, b) => b - a).slice(0, WAR.AI_TOP_N).reduce((s, x) => s + x, 0);
    const t = (raw[ticker] ??= {});
    t.ai = (t.ai ?? 0) + top;
  }
  const under = underdogs(owners);
  const out: Totals = {};
  for (const [ticker, byF] of Object.entries(raw)) {
    out[ticker] = {};
    for (const [f, v] of Object.entries(byF)) {
      let x = v;
      if (owners[ticker] === f) x *= WAR.DEFENDER;
      if (under.has(f)) x *= WAR.UNDERDOG;
      if (f === "ai") x *= aiMult;
      out[ticker][f] = Math.round(x);
    }
  }
  return out;
}

/** 주간 정산: 성계별 새 주인 + 총독. */
export function resolveWeek(
  { totals, owners, ledger, prevGovernors }:
  { totals: Totals; owners: Owners; ledger: LedgerRow[]; prevGovernors: Record<string, string | null> },
): Record<string, { owner: Faction | null; governor_player_id: string | null }> {
  const res: Record<string, { owner: Faction | null; governor_player_id: string | null }> = {};
  for (const ticker of Object.keys(owners)) {
    const cur = owners[ticker];
    const t = totals[ticker] ?? {};
    const max = Math.max(0, ...Object.values(t));
    let owner: Faction | null = cur;
    if (max > 0) {
      const top = Object.keys(t).filter((f) => t[f] === max) as Faction[];
      if (top.length === 1) owner = top[0];
      // 동률: 주인이 포함되면 주인 유지, 도전자끼리 동률이면 변화 없음 → 둘 다 cur
    }
    const contrib: Record<string, number> = {};
    for (const r of ledger) {
      if (r.ticker === ticker && r.player_id && r.faction === owner) contrib[r.player_id] = (contrib[r.player_id] ?? 0) + r.power;
    }
    const best = Object.entries(contrib).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0];
    const governor = best ? best[0] : (owner === cur ? (prevGovernors[ticker] ?? null) : null);
    res[ticker] = { owner, governor_player_id: governor };
  }
  return res;
}

export function ownersShare(owners: Owners): Record<string, number> {
  const keys = Object.keys(owners);
  const out: Record<string, number> = { empire: 0, ai: 0, cartel: 0, neutral: 0 };
  for (const k of keys) out[owners[k] ?? "neutral"] += 1;
  for (const f of Object.keys(out)) out[f] = keys.length ? out[f] / keys.length : 0;
  return out;
}

/** 이번 주 성계별 접전도(1·2위 차 / 1위). 전선 선정용. */
export function marginsFromTotals(totals: Totals): Record<string, number> {
  const m: Record<string, number> = {};
  for (const [t, byF] of Object.entries(totals)) {
    const v = Object.values(byF).sort((a, b) => b - a);
    if (!v.length || v[0] <= 0) continue;
    m[t] = (v[0] - (v[1] ?? 0)) / v[0];
  }
  return m;
}

// ---------- Admiral Kir (실제 돈으로 운용하는 AI 펀드) ----------
export interface KirDay { session: string; ratio: number } // ratio = 펀드 가치 ÷ 같은 날 같은 금액 VOO 가치

/** 그 주(ws 월~금) 펀드의 VOO 대비 초과수익(%). 기준 = 그 주 시작 전 마지막 세션, 끝 = 그 주 마지막 세션. */
export function kirWeekAlpha(days: KirDay[], ws: string): number | null {
  const end = new Date(ws + "T00:00:00Z"); end.setUTCDate(end.getUTCDate() + 4);
  const endStr = end.toISOString().slice(0, 10);
  const sorted = [...days].filter((d) => d.ratio > 0).sort((a, b) => (a.session < b.session ? -1 : 1));
  const before = sorted.filter((d) => d.session < ws).pop();
  const last = sorted.filter((d) => d.session >= ws && d.session <= endStr).pop();
  if (!before || !last) return null;
  return Math.round((last.ratio / before.ratio - 1) * 10000) / 100;
}

export function kirMult(alphaPct: number | null): number {
  if (alphaPct == null) return 1;
  return alphaPct > 0 ? WAR.KIR_WIN : WAR.KIR_LOSE;
}
