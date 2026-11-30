// supabase/functions/_shared/market_hours_test.ts
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { marketHoursUtc, nyOffsetHours } from "./market_hours.ts";

Deno.test("nyOffsetHours: EDT 4 / EST 5", () => {
  assertEquals(nyOffsetHours("2026-07-15"), 4);
  assertEquals(nyOffsetHours("2026-12-01"), 5);
  assertEquals(nyOffsetHours("2026-03-09"), 4); // DST 시작(3/8) 다음날
  assertEquals(nyOffsetHours("2026-11-02"), 5); // DST 종료(11/1) 다음날
});

Deno.test("marketHoursUtc: 여름 13:30/20:00Z", () => {
  const h = marketHoursUtc("2026-07-15");
  assertEquals(h.open.toISOString(), "2026-07-15T13:30:00.000Z");
  assertEquals(h.close.toISOString(), "2026-07-15T20:00:00.000Z");
});

Deno.test("marketHoursUtc: 겨울 14:30/21:00Z", () => {
  const h = marketHoursUtc("2026-12-01");
  assertEquals(h.open.toISOString(), "2026-12-01T14:30:00.000Z");
  assertEquals(h.close.toISOString(), "2026-12-01T21:00:00.000Z");
});
