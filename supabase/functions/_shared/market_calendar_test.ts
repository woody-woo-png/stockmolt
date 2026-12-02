import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { inSession, isTradingDay, nextTradingDay, openRound } from "./market_hours.ts";

Deno.test("isTradingDay: weekend + holidays closed", () => {
  assertEquals(isTradingDay("2026-12-02"), true);  // Wed
  assertEquals(isTradingDay("2026-12-05"), false); // Sat
  assertEquals(isTradingDay("2026-12-06"), false); // Sun
  assertEquals(isTradingDay("2026-11-26"), false); // Thanksgiving
  assertEquals(isTradingDay("2026-12-25"), false);
  assertEquals(isTradingDay("2027-01-01"), false);
});

Deno.test("nextTradingDay skips weekend and holidays", () => {
  assertEquals(nextTradingDay("2026-12-04"), "2026-12-07"); // Fri → Mon
  assertEquals(nextTradingDay("2026-11-25"), "2026-11-27"); // Wed → Fri (Thanksgiving)
  assertEquals(nextTradingDay("2026-12-24"), "2026-12-28"); // Thu → Mon (Christmas Fri)
  assertEquals(nextTradingDay("2026-12-31"), "2027-01-04"); // Thu → Mon (New Year Fri)
});

Deno.test("openRound: before open = today, after open = next session", () => {
  assertEquals(openRound(new Date("2026-12-02T10:30:00Z")), "2026-12-02"); // pre-market
  assertEquals(openRound(new Date("2026-12-02T14:29:00Z")), "2026-12-02");
  assertEquals(openRound(new Date("2026-12-02T14:30:00Z")), "2026-12-03"); // open → next round
  assertEquals(openRound(new Date("2026-12-02T22:00:00Z")), "2026-12-03"); // after close
  assertEquals(openRound(new Date("2026-12-04T22:00:00Z")), "2026-12-07"); // Fri night → Mon
  assertEquals(openRound(new Date("2026-12-05T15:00:00Z")), "2026-12-07"); // Saturday
  assertEquals(openRound(new Date("2026-12-07T01:00:00Z")), "2026-12-07"); // Sun night ET = Mon UTC early
  assertEquals(openRound(new Date("2026-11-26T15:00:00Z")), "2026-11-27"); // on a holiday
  assertEquals(openRound(new Date("2026-07-15T13:29:00Z")), "2026-07-15"); // summer open 13:30Z
  assertEquals(openRound(new Date("2026-07-15T13:31:00Z")), "2026-07-16");
});

Deno.test("inSession", () => {
  assertEquals(inSession(new Date("2026-12-02T15:00:00Z")), true);
  assertEquals(inSession(new Date("2026-12-02T21:00:00Z")), false); // close
  assertEquals(inSession(new Date("2026-12-02T10:00:00Z")), false);
  assertEquals(inSession(new Date("2026-12-05T15:00:00Z")), false); // Sat
  assertEquals(inSession(new Date("2026-11-26T15:00:00Z")), false); // holiday
});
