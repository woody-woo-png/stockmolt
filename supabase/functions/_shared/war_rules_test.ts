// supabase/functions/_shared/war_rules_test.ts
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  borderSystems, kirMult, kirWeekAlpha, LedgerRow, Owners, ownersShare, pickFront, pickPower, recruitBonus,
  resolveWeek, rookieMult, streakMult, tallyWeek, WAR, weekStart,
} from "./war_rules.ts";

Deno.test("pickPower: 틀림 0, 맞힘 base+등락 보너스, AI 이김 +50, 보너스 상한", () => {
  assertEquals(pickPower({ returnPct: -1.2, beatAi: true }), 0);
  assertEquals(pickPower({ returnPct: 0, beatAi: false }), 0);
  assertEquals(pickPower({ returnPct: 2.5, beatAi: false }), 150);
  assertEquals(pickPower({ returnPct: 2.5, beatAi: true }), 200);
  assertEquals(pickPower({ returnPct: 9, beatAi: false }), 200);   // mag cap 100
  assertEquals(pickPower({ returnPct: 0.01, beatAi: false }), 100);
});

Deno.test("streakMult 경계", () => {
  assertEquals(streakMult(2), 1);
  assertEquals(streakMult(3), 1.2);
  assertEquals(streakMult(6), 1.2);
  assertEquals(streakMult(7), 1.5);
});

Deno.test("rookieMult: 가입 후 7일 미만 ×2", () => {
  assertEquals(rookieMult(null, "2026-12-07"), 1);
  assertEquals(rookieMult("2026-12-01T09:00:00Z", "2026-12-01"), 2);
  assertEquals(rookieMult("2026-12-01T09:00:00Z", "2026-12-07"), 2);
  assertEquals(rookieMult("2026-12-01T09:00:00Z", "2026-12-08"), 1);
});

Deno.test("recruitBonus: 명당 +10%, 최대 +50%", () => {
  assertEquals(recruitBonus(0), 1);
  assertEquals(recruitBonus(2), 1.2);
  assertEquals(recruitBonus(6), 1.5);
});

Deno.test("weekStart: 그 주 월요일", () => {
  assertEquals(weekStart("2026-12-02"), "2026-11-30"); // 수
  assertEquals(weekStart("2026-11-30"), "2026-11-30"); // 월
  assertEquals(weekStart("2026-12-04"), "2026-11-30"); // 금
  assertEquals(weekStart("2026-12-06"), "2026-11-30"); // 일
});

const lanes: [string, string][] = [["A", "B"], ["B", "C"], ["C", "D"], ["D", "E"], ["E", "F"], ["F", "G"], ["G", "H"]];
const owners: Owners = { A: "empire", B: "empire", C: "ai", D: "ai", E: "cartel", F: "cartel", G: null, H: null };

Deno.test("borderSystems: 이웃 주인이 다른 성계만", () => {
  assertEquals(borderSystems(owners, lanes).sort(), ["B", "C", "D", "E", "F", "G"]);
});

Deno.test("pickFront: 6개, 결정적, 국경 우선", () => {
  const all = Object.keys(owners);
  const f1 = pickFront({ tickers: all, owners, lanes, seed: "2026-12-01" });
  const f2 = pickFront({ tickers: all, owners, lanes, seed: "2026-12-01" });
  assertEquals(f1.length, WAR.FRONT_SIZE);
  assertEquals(f1, f2);
  assertEquals([...f1].sort(), ["B", "C", "D", "E", "F", "G"]);
});

Deno.test("pickFront: 국경 부족하면 나머지로 채움, 접전 우선", () => {
  const all = ["A", "B", "C", "D", "E", "F", "G", "H"];
  const o: Owners = { A: "empire", B: "empire", C: "empire", D: "empire", E: "empire", F: "empire", G: "empire", H: "ai" };
  const f = pickFront({ tickers: all, owners: o, lanes, seed: "x" });
  assertEquals(f.length, 6);
  assertEquals(f.includes("G") && f.includes("H"), true);
  const g = pickFront({ tickers: all, owners, lanes, seed: "y", margins: { B: 0.9, C: 0.05, D: 0.5, E: 0.1, F: 0.8, G: 0.7 }, size: 4 });
  assertEquals(g.slice(0, 2), ["C", "E"]);              // 절반은 접전 순
  assertEquals(g.every((t) => ["B", "C", "D", "E", "F", "G"].includes(t)), true); // 나머지도 국경
});

const row = (p: Partial<LedgerRow>): LedgerRow => ({
  trade_date: "2026-12-01", ticker: "C", faction: "empire", player_id: null, agent_id: null, power: 0, ...p,
});

Deno.test("tallyWeek: AI는 성계·일자별 상위 AI_TOP_N개만, 방어 ×1.2, 언더독 ×1.3", () => {
  const ledger: LedgerRow[] = [
    row({ faction: "ai", agent_id: "a1", power: 100 }), row({ faction: "ai", agent_id: "a2", power: 200 }),
    row({ faction: "ai", agent_id: "a3", power: 150 }), row({ faction: "ai", agent_id: "a4", power: 120 }),
    row({ faction: "ai", agent_id: "a5", power: 0 }),
    row({ faction: "empire", player_id: "p1", power: 300 }),
  ];
  // owners: empire 2, ai 2, cartel 2 → 모두 최소(동률) → 모두 ×1.3
  const t = tallyWeek({ ledger, owners, recruitBonusByPlayer: { p1: 1.2 } });
  // AI_TOP_N=1: top = 200 × defender 1.2 (C is ai) × underdog 1.3 = 312
  assertEquals(WAR.AI_TOP_N, 1);
  assertEquals(t.C.ai, 312);
  // Empire: 300 × 1.2 recruit × 1.3 = 468
  assertEquals(t.C.empire, 468);
});

Deno.test("tallyWeek: 언더독은 영토 최소 세력만", () => {
  const o: Owners = { A: "empire", B: "empire", C: "empire", D: "ai", E: "ai", F: "cartel", G: null, H: null };
  const t = tallyWeek({ ledger: [row({ ticker: "G", faction: "cartel", player_id: "p2", power: 100 }),
    row({ ticker: "G", faction: "empire", player_id: "p1", power: 100 })], owners: o, recruitBonusByPlayer: {} });
  assertEquals(t.G.cartel, 130);
  assertEquals(t.G.empire, 100);
});

Deno.test("resolveWeek: 1위 점령, 동률·0점은 주인 유지, 총독", () => {
  const ledger: LedgerRow[] = [
    row({ ticker: "C", faction: "empire", player_id: "p1", power: 300 }),
    row({ ticker: "C", faction: "empire", player_id: "p2", power: 500 }),
  ];
  const totals = { C: { empire: 900, ai: 700 }, D: { empire: 500, cartel: 500 }, E: {} as Record<string, number> };
  const r = resolveWeek({ totals, owners, ledger, prevGovernors: { E: "pX", D: "pY" } });
  assertEquals(r.C, { owner: "empire", governor_player_id: "p2" });     // 점령 + 최고 기여자
  assertEquals(r.D, { owner: "ai", governor_player_id: "pY" });         // 도전자 동률 → 주인 유지, 총독 유지
  assertEquals(r.E, { owner: "cartel", governor_player_id: "pX" });     // 0점 → 유지
  assertEquals(r.A.owner, "empire");
});

Deno.test("resolveWeek: 주인과 동률이면 주인 유지", () => {
  const r = resolveWeek({ totals: { C: { ai: 500, empire: 500 } }, owners, ledger: [], prevGovernors: {} });
  assertEquals(r.C.owner, "ai");
});

Deno.test("ownersShare", () => {
  const s = ownersShare(owners);
  assertEquals(s, { empire: 0.25, ai: 0.25, cartel: 0.25, neutral: 0.25 });
});

Deno.test("Admiral Kir: 주간 VOO 대비 초과수익 → AI 배수", () => {
  const days = [
    { session: "2026-11-27", ratio: 1.010 },  // 지난주 마지막
    { session: "2026-12-01", ratio: 1.012 },
    { session: "2026-12-04", ratio: 1.0201 }, // 이번 주 마지막
    { session: "2026-12-07", ratio: 1.03 },   // 다음 주 — 무시
  ];
  assertEquals(kirWeekAlpha(days, "2026-11-30"), 1);           // 1.0201/1.010 - 1 = +1.00%
  assertEquals(kirWeekAlpha(days, "2026-11-23"), null);        // 기준 세션 없음
  assertEquals(kirWeekAlpha([{ session: "2026-11-27", ratio: 1 }], "2026-11-30"), null); // 이번 주 세션 없음
  assertEquals(kirMult(1), 1.2);
  assertEquals(kirMult(-0.3), 0.9);
  assertEquals(kirMult(0), 0.9);
  assertEquals(kirMult(null), 1);
});

Deno.test("tallyWeek: aiMult는 AI 세력에만", () => {
  const o: Owners = { A: "empire", B: "empire", C: "ai", D: "ai", E: "cartel", F: "cartel", G: null, H: null };
  const t = tallyWeek({ ledger: [row({ ticker: "G", faction: "ai", agent_id: "a1", power: 100 }),
    row({ ticker: "G", faction: "empire", player_id: "p1", power: 100 })], owners: o, recruitBonusByPlayer: {}, aiMult: 1.2 });
  assertEquals(t.G.ai, 156);      // 100 × underdog 1.3 (모두 2개 동률) × 1.2
  assertEquals(t.G.empire, 130);
});
