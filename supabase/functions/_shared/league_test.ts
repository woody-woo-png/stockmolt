// supabase/functions/_shared/league_test.ts
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  allUp, barsFromYahoo, BASELINES, buildPrompt, closeOn, coinFlip, grade, LEAGUE_MODELS, LEAGUE_TICKERS,
  lastCloses, parseCalls, prevClose,
} from "./league.ts";

const ts = (d: string) => Date.parse(`${d}T14:30:00Z`) / 1000;
const yahoo = {
  chart: { result: [{
    timestamp: [ts("2026-12-01"), ts("2026-12-02"), ts("2026-12-03"), ts("2026-12-04")],
    indicators: { quote: [{ close: [100, null, 102.5, 101] }] },
  }] },
};

Deno.test("constants: 20 unique tickers, 5 models, 2 baselines", () => {
  assertEquals(new Set(LEAGUE_TICKERS).size, 20);
  assertEquals(LEAGUE_MODELS.length, 5);
  assertEquals(BASELINES.length, 2);
});

Deno.test("barsFromYahoo: skips null closes, dates from timestamps", () => {
  assertEquals(barsFromYahoo(yahoo), [
    { date: "2026-12-01", close: 100 }, { date: "2026-12-03", close: 102.5 }, { date: "2026-12-04", close: 101 },
  ]);
  assertEquals(barsFromYahoo({}), []);
  assertEquals(barsFromYahoo(null), []);
});

Deno.test("lastCloses / prevClose / closeOn", () => {
  const bars = barsFromYahoo(yahoo);
  assertEquals(lastCloses(bars, "2026-12-04", 10).map((b) => b.close), [100, 102.5]);
  assertEquals(lastCloses(bars, "2026-12-07", 2).map((b) => b.close), [102.5, 101]);
  assertEquals(prevClose(bars, "2026-12-04"), 102.5);
  assertEquals(prevClose(bars, "2026-12-01"), null);
  assertEquals(closeOn(bars, "2026-12-03"), 102.5);
  assertEquals(closeOn(bars, "2026-12-02"), null);
});

Deno.test("buildPrompt: every ticker with its closes, no example JSON", () => {
  const p = buildPrompt([{ ticker: "AAPL", closes: [1, 2.5] }, { ticker: "KO", closes: [3, 4] }]);
  assert(p.includes("AAPL: 1, 2.5"));
  assert(p.includes("KO: 3, 4"));
  assert(p.includes("2 tickers"));
  assert(!p.includes('{"'), "no example JSON (models copied its order)");
});

Deno.test("parseCalls: ok, case/space tolerant, fenced", () => {
  const r = parseCalls('```json\n{"AAPL":" UP ","KO":"down"}\n```', ["AAPL", "KO"]);
  assertEquals(r, { calls: { AAPL: "up", KO: "down" }, status: "ok" });
});

Deno.test("parseCalls: partial keeps only valid, never fills", () => {
  const r = parseCalls('{"AAPL":"up","KO":"long"}', ["AAPL", "KO"]);
  assertEquals(r, { calls: { AAPL: "up" }, status: "partial" });
});

Deno.test("parseCalls: parse_error cases", () => {
  assertEquals(parseCalls("no json here", ["AAPL"]).status, "parse_error");
  assertEquals(parseCalls("{broken", ["AAPL"]).status, "parse_error");
  assertEquals(parseCalls('{"AAPL":"sideways"}', ["AAPL"]).status, "parse_error");
  assertEquals(parseCalls("", ["AAPL"]).status, "parse_error");
});

Deno.test("coinFlip: deterministic per date, both outcomes appear", () => {
  const a = coinFlip("2026-12-07", LEAGUE_TICKERS);
  assertEquals(a, coinFlip("2026-12-07", LEAGUE_TICKERS));
  const vals = Object.values(a);
  assertEquals(vals.length, 20);
  assert(vals.includes("up") && vals.includes("down"));
  assert(JSON.stringify(a) !== JSON.stringify(coinFlip("2026-12-08", LEAGUE_TICKERS)));
});

Deno.test("allUp", () => {
  assertEquals(allUp(["AAPL", "KO"]), { AAPL: "up", KO: "up" });
});

Deno.test("grade: sign by call, flat is wrong", () => {
  assertEquals(grade("up", 100, 110), { return_pct: 10, correct: true });
  assertEquals(grade("down", 100, 110), { return_pct: -10, correct: false });
  assertEquals(grade("down", 100, 95), { return_pct: 5, correct: true });
  assertEquals(grade("up", 100, 100), { return_pct: 0, correct: false });
});
