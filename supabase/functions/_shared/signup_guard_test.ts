import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { nameProblem, signupVerdict } from "./signup_guard.ts";

Deno.test("names: normal names pass", () => {
  for (const n of ["Ziq", "zeke_the_bull", "hansol", "Jasonbourne", "kyj1178", "bull", "grapefruit7", "Driscoll2097"]) assertEquals(nameProblem(n), null, n);
});
Deno.test("names: format, reserved and banned are refused", () => {
  for (const n of ["a", "has space", "x".repeat(17), "admin", "Test", "Trader-abc", "fuck", "f_u_c_k1", "xxShitxx", "kir", "sh1t_x", "fuk_y0u_b1tch"]) {
    if (nameProblem(n) === null) throw new Error("should refuse " + n);
  }
});
Deno.test("signup verdict: soft prompt, confirm passes, flood refused", () => {
  assertEquals(signupVerdict(0, false), "ok");
  assertEquals(signupVerdict(1, false), "ok");
  assertEquals(signupVerdict(2, false), "ask");
  assertEquals(signupVerdict(2, true), "ok");
  assertEquals(signupVerdict(19, true), "ok");
  assertEquals(signupVerdict(20, true), "refuse");
});

import { firstPlayAlertText, signupAlertText } from "./notify.ts";
Deno.test("alert texts", () => {
  assertEquals(signupAlertText("zeke", 3, 98), "🆕 새 유저 가입: zeke\n오늘 3번째 · 전체 98명");
  assertEquals(firstPlayAlertText("zeke", "empire", [{ ticker: "NVDA", direction: "long" }, { ticker: "TSLA", direction: "short" }], 2),
    "🎮 첫 출격! zeke (Empire)\nNVDA▲ · TSLA▼\n오늘 플레이 2명");
  assertEquals(firstPlayAlertText("x", null, [], 1).includes("세력 없음"), true);
});

Deno.test("auto-name prefixes are reserved (Trader- legacy, Pilot- current)", () => {
  assertEquals(nameProblem("pilot-abc123") !== null, true);
  assertEquals(nameProblem("Trader-abc123") !== null, true);
  assertEquals(nameProblem("pilot_ace"), null);
});
