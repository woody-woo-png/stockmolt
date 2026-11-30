// supabase/functions/_shared/war_db_test.ts — in-memory fake Supabase로 원장→주간 정산 흐름 검증
// deno-lint-ignore-file no-explicit-any
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { computeWeek, currentOwners, finalizeDueWeeks, loadMap, writeLedgerForDate } from "./war_db.ts";

class Q {
  private f: ((r: any) => boolean)[] = [];
  private ord: [string, boolean] | null = null;
  private lim = Infinity; private from = 0; private countMode = false; private head = false;
  private ins: any[] | null = null; private upd: any = null;
  constructor(private db: Record<string, any[]>, private t: string) { db[t] ??= []; }
  select(_c?: string, o?: { count?: string; head?: boolean }) { if (o?.count) { this.countMode = true; this.head = !!o.head; } return this; }
  eq(k: string, v: any) { this.f.push((r) => r[k] === v); return this; }
  in(k: string, v: any[]) { this.f.push((r) => v.includes(r[k])); return this; }
  gte(k: string, v: any) { this.f.push((r) => r[k] >= v); return this; }
  lte(k: string, v: any) { this.f.push((r) => r[k] <= v); return this; }
  lt(k: string, v: any) { this.f.push((r) => r[k] < v); return this; }
  gt(k: string, v: any) { this.f.push((r) => r[k] > v); return this; }
  order(k: string, o?: { ascending?: boolean }) { this.ord = [k, o?.ascending !== false]; return this; }
  limit(n: number) { this.lim = n; return this; }
  range(a: number, b: number) { this.from = a; this.lim = b - a + 1; return this; }
  insert(rows: any) { this.ins = Array.isArray(rows) ? rows : [rows]; return this; }
  update(v: any) { this.upd = v; return this; }
  private rows() {
    let r = this.db[this.t].filter((x) => this.f.every((fn) => fn(x)));
    if (this.ord) { const [k, asc] = this.ord; r = [...r].sort((a, b) => (a[k] < b[k] ? -1 : a[k] > b[k] ? 1 : 0) * (asc ? 1 : -1)); }
    return r.slice(this.from, this.from + this.lim);
  }
  private run() {
    if (this.ins) { this.db[this.t].push(...this.ins.map((x) => ({ ...x }))); return { data: null, error: null }; }
    if (this.upd) { for (const r of this.rows()) Object.assign(r, this.upd); return { data: null, error: null }; }
    const r = this.rows();
    if (this.countMode) return { data: this.head ? null : r, count: r.length, error: null };
    return { data: r, error: null };
  }
  maybeSingle() { const r = this.rows(); return Promise.resolve({ data: r[0] ?? null, error: null }); }
  single() { return this.maybeSingle(); }
  then(res: any, rej: any) { return Promise.resolve(this.run()).then(res, rej); }
}
const fake = (db: Record<string, any[]>) => ({ from: (t: string) => new Q(db, t) });

function seed() {
  const db: Record<string, any[]> = {
    war_factions: [{ id: "empire", name: "E", color: "#1", is_npc: false, sort: 1 }, { id: "cartel", name: "C", color: "#2", is_npc: false, sort: 2 }, { id: "ai", name: "A", color: "#3", is_npc: true, sort: 3 }],
    war_systems: [
      { ticker: "AAPL", x: 0, y: 0, cap_tier: 4, home_faction: "empire", active: true },
      { ticker: "NVDA", x: 1, y: 0, cap_tier: 4, home_faction: "ai", active: true },
      { ticker: "COIN", x: 2, y: 0, cap_tier: 2, home_faction: "cartel", active: true },
      { ticker: "TSLA", x: 3, y: 0, cap_tier: 3, home_faction: null, active: true },
    ],
    war_lanes: [{ a: "AAPL", b: "NVDA" }, { a: "COIN", b: "NVDA" }, { a: "NVDA", b: "TSLA" }],
    game_seasons: [{ season_no: 4, start_date: "2026-11-01", end_date: "2026-12-31" }],
    players: [
      { id: "p1", faction: "empire", faction_joined_at: "2026-11-01T00:00:00Z", streak_current: 3, recruited_by: null },
      { id: "p2", faction: "cartel", faction_joined_at: "2026-11-30T00:00:00Z", streak_current: 1, recruited_by: null },
      { id: "p3", faction: null, faction_joined_at: null, streak_current: 5, recruited_by: null },
    ],
    agents: [{ id: "a1", game_roster: true }, { id: "a2", game_roster: true }, { id: "x9", game_roster: false }],
    game_pick: [], game_daily_result: [], game_agent_pick: [], war_power_ledger: [], war_control: [],
  };
  return db;
}

Deno.test("원장: 세력 있는 사람 + 로스터 봇만, 배수 적용, 날짜 멱등", async () => {
  const db = seed(); const sb = fake(db);
  const d = "2026-12-02";
  db.game_pick.push(
    { player_id: "p1", trade_date: d, ticker: "NVDA", return_pct: 2.5, resolved: true },  // 150 ×1.2(streak3) = 180
    { player_id: "p1", trade_date: d, ticker: "AAPL", return_pct: -1, resolved: true },   // 0
    { player_id: "p2", trade_date: d, ticker: "NVDA", return_pct: 1, resolved: true },    // (120+50) ×2(rookie) = 340
    { player_id: "p3", trade_date: d, ticker: "NVDA", return_pct: 3, resolved: true },    // 세력 없음 → 제외
    { player_id: "p1", trade_date: d, ticker: "ZZZ", return_pct: 3, resolved: true },     // 지도 밖 → 제외
  );
  db.game_daily_result.push({ player_id: "p2", trade_date: d, beat_ai: true }, { player_id: "p1", trade_date: d, beat_ai: false });
  db.game_agent_pick.push(
    { agent_id: "a1", trade_date: d, ticker: "NVDA", return_pct: 1, resolved: true },     // 120
    { agent_id: "x9", trade_date: d, ticker: "NVDA", return_pct: 5, resolved: true },     // 로스터 아님 → 제외
  );
  const map = await loadMap(sb);
  const n = await writeLedgerForDate(sb, d, new Set(map.systems.map((s) => s.ticker)));
  assertEquals(n, 4);
  const byKey = Object.fromEntries(db.war_power_ledger.map((r) => [(r.player_id ?? r.agent_id) + r.ticker, r.power]));
  assertEquals(byKey, { p1NVDA: 180, p1AAPL: 0, p2NVDA: 340, a1NVDA: 120 });
  assertEquals(db.war_power_ledger[0].week_start, "2026-11-30");
  assertEquals(await writeLedgerForDate(sb, d, new Set(map.systems.map((s) => s.ticker))), 0); // 멱등
});

Deno.test("원장: 전쟁 시작일 이전 날짜는 기록 안 함", async () => {
  const db = seed(); const sb = fake(db);
  db.game_agent_pick.push({ agent_id: "a1", trade_date: "2026-11-27", ticker: "NVDA", return_pct: 2, resolved: true });
  assertEquals(await writeLedgerForDate(sb, "2026-11-27", new Set(["NVDA"])), 0);
  assertEquals(db.war_power_ledger.length, 0);
});

Deno.test("주간 정산: 금요일에만, 1회만, 다음 주는 새 주인 기준", async () => {
  const db = seed(); const sb = fake(db);
  const map = await loadMap(sb);
  db.war_power_ledger.push(
    { trade_date: "2026-12-01", week_start: "2026-11-30", ticker: "NVDA", faction: "cartel", player_id: "p2", agent_id: null, power: 500 },
    { trade_date: "2026-12-01", week_start: "2026-11-30", ticker: "NVDA", faction: "ai", player_id: null, agent_id: "a1", power: 200 },
  );
  assertEquals(await finalizeDueWeeks(sb, map, "2026-12-03"), []);       // 목요일: 아직
  const dry = await finalizeDueWeeks(sb, map, "2026-12-04", true);       // 금요일 dry-run: 쓰기 없음
  assertEquals(dry[0].flips, [{ ticker: "NVDA", from: "ai", to: "cartel" }]);
  assertEquals(db.war_control.length, 0);
  const res = await finalizeDueWeeks(sb, map, "2026-12-04");
  assertEquals(res[0].flips, [{ ticker: "NVDA", from: "ai", to: "cartel" }]);
  assertEquals(db.war_control.length, 4);
  const nv = db.war_control.find((r) => r.ticker === "NVDA");
  assertEquals(nv.governor_player_id, "p2");
  assertEquals(await finalizeDueWeeks(sb, map, "2026-12-04"), []);       // 멱등
  const { owners, governors } = await currentOwners(sb, map, 4, "2026-12-07");
  assertEquals(owners.NVDA, "cartel");
  assertEquals(governors.NVDA, "p2");
  const calc = await computeWeek(sb, map, "2026-12-07", 4);               // 다음 주: 원장 없음 → 유지
  assertEquals(calc.result.NVDA.owner, "cartel");
});

Deno.test("주간 정산: 금요일 휴장이면 다음 주 첫 정산에서 따라잡기", async () => {
  const db = seed(); const sb = fake(db);
  const map = await loadMap(sb);
  db.war_power_ledger.push(
    { trade_date: "2026-12-02", week_start: "2026-11-30", ticker: "TSLA", faction: "empire", player_id: "p1", agent_id: null, power: 100 },
  );
  const res = await finalizeDueWeeks(sb, map, "2026-12-07");             // 월요일
  assertEquals(res.length, 1);
  assertEquals(res[0].week_start, "2026-11-30");
  assertEquals(res[0].flips, [{ ticker: "TSLA", from: null, to: "empire" }]);
});

Deno.test("주간 정산: Admiral Kir가 VOO를 이긴 주 → AI ×1.2로 역전", async () => {
  const db = seed(); const sb = fake(db);
  const map = await loadMap(sb);
  // NVDA(ai 소유): cartel 300 vs ai 220 → 배수 없으면 ai 220×1.2(방어)=264 < 300×… (모두 언더독 1.3 동일) → cartel 점령
  db.war_power_ledger.push(
    { trade_date: "2026-12-01", week_start: "2026-11-30", ticker: "NVDA", faction: "cartel", player_id: "p2", agent_id: null, power: 300 },
    { trade_date: "2026-12-01", week_start: "2026-11-30", ticker: "NVDA", faction: "ai", player_id: null, agent_id: "a1", power: 220 },
  );
  const noKir = await finalizeDueWeeks(sb, map, "2026-12-04", true);
  assertEquals(noKir[0].flips, [{ ticker: "NVDA", from: "ai", to: "cartel" }]);
  assertEquals(noKir[0].ai_mult, 1);
  db.war_kir_daily = [{ session: "2026-11-27", ratio: 1.0 }, { session: "2026-12-04", ratio: 1.005 }]; // +0.5% vs VOO
  const withKir = await finalizeDueWeeks(sb, map, "2026-12-04", true);
  assertEquals(withKir[0].kir_alpha_pct, 0.5);
  assertEquals(withKir[0].ai_mult, 1.2);
  assertEquals(withKir[0].flips, []); // 220×1.2×1.2 = 316.8 > 300 → AI 방어 성공
});
