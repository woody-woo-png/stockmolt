// supabase/functions/_shared/skill_board_test.ts
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { buildSkillBoard, SKILL_MIN_ROUNDS } from "./skill_board.ts";

const players = [
  { id: "a", display_name: "Alice", level: 3 },
  { id: "b", display_name: "Bob", level: 2 },
  { id: "c", display_name: "Cara", level: 1 },
];
// helper: one daily_result row (defaults: 1 correct pick of 3)
function rr(player_id: string, beat_ai: boolean, correct_count = 1, picks_count = 3) {
  return { player_id, beat_ai, correct_count, picks_count };
}

Deno.test("SKILL_MIN_ROUNDS is 3", () => {
  assertEquals(SKILL_MIN_ROUNDS, 3);
});

Deno.test("gate: <3 rounds excluded, >=3 included", () => {
  const results = [
    rr("a", true), rr("a", true), rr("a", false), // 3 rounds, 2 wins → 67%
    rr("b", true), rr("b", true),                  // 2 rounds → excluded
  ];
  const { rows } = buildSkillBoard(results, players, { limit: 20 });
  assertEquals(rows.length, 1);
  assertEquals(rows[0].display_name, "Alice");
  assertEquals(rows[0].win_rate, 67); // round(2/3*100)
  assertEquals(rows[0].wins, 2);
  assertEquals(rows[0].rounds, 3);
  assertEquals(rows[0].is_ai, false);
});

Deno.test("sort by win_rate desc", () => {
  const results = [
    rr("a", true), rr("a", true), rr("a", true),    // 100%
    rr("b", true), rr("b", false), rr("b", false),  // 33%
  ];
  const { rows } = buildSkillBoard(results, players, { limit: 20 });
  assertEquals(rows.map((r) => r.display_name), ["Alice", "Bob"]);
  assertEquals(rows[0].win_rate, 100);
  assertEquals(rows[1].win_rate, 33);
  assertEquals(rows[0].rank, 1);
  assertEquals(rows[1].rank, 2);
});

Deno.test("tiebreak: equal win_rate -> higher accuracy first", () => {
  const results = [
    rr("a", true, 3, 3), rr("a", true, 2, 3), rr("a", false, 1, 3), // 2/3 win, acc 6/9=67%
    rr("b", true, 1, 3), rr("b", true, 1, 3), rr("b", false, 1, 3), // 2/3 win, acc 3/9=33%
  ];
  const { rows } = buildSkillBoard(results, players, { limit: 20 });
  assertEquals(rows.map((r) => r.display_name), ["Alice", "Bob"]);
  assertEquals(rows[0].win_rate, 67);
  assertEquals(rows[1].win_rate, 67);
  assertEquals(rows[0].accuracy, 67);
  assertEquals(rows[1].accuracy, 33);
});

Deno.test("tiebreak: equal win_rate & accuracy -> more rounds first", () => {
  const results = [
    ...Array(6).fill(0).map((_, i) => rr("a", i < 4, 2, 3)), // 6 rounds, 4 wins=67%, acc 12/18=67%
    ...Array(3).fill(0).map((_, i) => rr("b", i < 2, 2, 3)), // 3 rounds, 2 wins=67%, acc 6/9=67%
  ];
  const { rows } = buildSkillBoard(results, players, { limit: 20 });
  assertEquals(rows.map((r) => r.display_name), ["Alice", "Bob"]);
  assertEquals(rows[0].rounds, 6);
  assertEquals(rows[1].rounds, 3);
});

Deno.test("me: below gate -> rank null, needs = remaining", () => {
  const results = [rr("c", true), rr("c", false)]; // Cara: 2 rounds
  const { me } = buildSkillBoard(results, players, { limit: 20, mePlayerId: "c" });
  assertEquals(me?.rank, null);
  assertEquals(me?.rounds, 2);
  assertEquals(me?.needs, 1); // 3 - 2
  assertEquals(me?.display_name, "Cara");
});

Deno.test("me: qualified -> real rank, needs 0", () => {
  const results = [
    rr("a", true), rr("a", true), rr("a", true),    // Alice 100% rank 1
    rr("c", true), rr("c", false), rr("c", false),  // Cara 33% rank 2
  ];
  const { me } = buildSkillBoard(results, players, { limit: 20, mePlayerId: "c" });
  assertEquals(me?.rank, 2);
  assertEquals(me?.needs, 0);
  assertEquals(me?.win_rate, 33);
});

Deno.test("empty input -> no rows; me with no history needs full gate", () => {
  const { rows, me } = buildSkillBoard([], players, { limit: 20, mePlayerId: "a" });
  assertEquals(rows.length, 0);
  assertEquals(me?.rank, null);
  assertEquals(me?.rounds, 0);
  assertEquals(me?.needs, 3);
});

Deno.test("limit caps rows but rank is global", () => {
  const results = [
    rr("a", true), rr("a", true), rr("a", true),     // 100% rank1
    rr("b", true), rr("b", true), rr("b", false),    // 67%  rank2
    rr("c", true), rr("c", false), rr("c", false),   // 33%  rank3
  ];
  const { rows } = buildSkillBoard(results, players, { limit: 2 });
  assertEquals(rows.length, 2);
  assertEquals(rows[1].rank, 2);
});
