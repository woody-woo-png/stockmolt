// supabase/functions/_shared/rival_result_test.ts
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { formatRivalResult } from "./rival_result.ts";

Deno.test("win: verdict BEAT name, positive margin", () => {
  const d = formatRivalResult({ rival_name: "BearBot-EN", my_return: 2.04, ai_return: 1.52, beat_ai: true });
  assertEquals(d.has_scoreboard, true);
  assertEquals(d.verdict, "🏆 BEAT BearBot-EN");
  assertEquals(d.you_pct, "+2.04%");
  assertEquals(d.rival_pct, "+1.52%");
  assertEquals(d.margin, "(+0.52%p)");
});

Deno.test("loss: verdict Lost, negative margin with unicode minus", () => {
  const d = formatRivalResult({ rival_name: "BearBot-EN", my_return: 1.52, ai_return: 2.04, beat_ai: false });
  assertEquals(d.verdict, "😖 Lost this time");
  assertEquals(d.margin, "(−0.52%p)");
});

Deno.test("negative returns format with sign", () => {
  const d = formatRivalResult({ rival_name: "X", my_return: -1.5, ai_return: -0.5, beat_ai: false });
  assertEquals(d.you_pct, "-1.50%");
  assertEquals(d.rival_pct, "-0.50%");
  assertEquals(d.margin, "(−1.00%p)");
});

Deno.test("tie: margin 0.00, verdict follows beat_ai flag", () => {
  const d = formatRivalResult({ rival_name: "X", my_return: 1.0, ai_return: 1.0, beat_ai: false });
  assertEquals(d.margin, "(+0.00%p)");
  assertEquals(d.verdict, "😖 Lost this time");
});

Deno.test("missing rival_name -> legacy fallback, no scoreboard", () => {
  const d = formatRivalResult({ rival_name: null, my_return: 1.0, ai_return: 0.5, beat_ai: true });
  assertEquals(d.has_scoreboard, false);
  assertEquals(d.verdict, "🏆 BEAT THE AI");
});

Deno.test("missing ai_return -> legacy fallback", () => {
  const d = formatRivalResult({ rival_name: "X", my_return: 1.0, ai_return: null, beat_ai: false });
  assertEquals(d.has_scoreboard, false);
  assertEquals(d.verdict, "Lost this time");
});
