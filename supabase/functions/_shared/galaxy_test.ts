import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { battle, humanCall, initialOwner, right, three } from "./galaxy.ts";

Deno.test("three: same stocks as daily.js", () => {
  assertEquals(three("2026-12-02", ["XOM", "V", "TSM", "TSLA", "NFLX", "AMD"]), ["TSM", "AMD", "NFLX"]);
  assertEquals(three("2026-12-01", ["AMD", "COIN", "NVDA", "PLTR", "TSM", "XOM"]), ["COIN", "TSM", "NVDA"]);
});
Deno.test("initialOwner", () => {
  assertEquals(initialOwner("empire"), "h"); assertEquals(initialOwner("cartel"), "h");
  assertEquals(initialOwner("ai"), "a"); assertEquals(initialOwner(null), null);
});
Deno.test("humanCall majority", () => {
  assertEquals(humanCall(2, 1), "long"); assertEquals(humanCall(0, 3), "short");
  assertEquals(humanCall(1, 1), null); assertEquals(humanCall(0, 0), null);
});
Deno.test("right", () => {
  assertEquals(right("long", 1.2), true); assertEquals(right("short", 1.2), false);
  assertEquals(right("long", 0), false); assertEquals(right(null, 1), null); assertEquals(right("long", null), null);
});
Deno.test("battle", () => {
  assertEquals(battle("a", true, false), "h");   // humans right, AI wrong → capture
  assertEquals(battle("h", false, true), "a");   // AI right, humans wrong → lost
  assertEquals(battle("a", true, true), "a");    // both right → stays
  assertEquals(battle("h", false, false), "h");  // both wrong → stays
  assertEquals(battle("h", null, true), "a");    // undefended → AI advances
  assertEquals(battle(null, null, false), null); // undefended, AI wrong → stays
  assertEquals(battle(null, true, null), "h");
});
Deno.test("mercenaries: half weight, cannot outvote one human", () => {
  // 1 human long vs 1 merc short → humans' call stays long
  assertEquals(humanCall(1, 0.5), "long");
  // 2 mercs short vs 1 human long → tie → undefended (bots alone can't flip a human)
  assertEquals(humanCall(1, 1), null);
  // mercs alone still defend a planet nobody else called
  assertEquals(humanCall(0, 0.5), "short");
});
