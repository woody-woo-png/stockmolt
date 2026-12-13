import { assertEquals, assertMatch, assertNotEquals } from "jsr:@std/assert@1";
import { checkName, checkStrategy, checkPositions, checkMarket, newKey, sha256hex, newFundId } from "./fl_rules.ts";

Deno.test("name: 2~24자, 공백 정리", () => {
  assertEquals(checkName("  내 AI   봇 ").value, "내 AI 봇");
  assertNotEquals(checkName("a").error, undefined);
  assertNotEquals(checkName("x".repeat(25)).error, undefined);
});

Deno.test("name: 예약어·운영자 사칭 거절", () => {
  for (const n of ["키르펀드", "KIR Fund", "stockmolt 공식", "admin", "운영자", "고양이펀드", "Cat Fund"]) {
    assertNotEquals(checkName(n).error, undefined, n);
  }
});

Deno.test("name: 제어문자·꺾쇠 거절", () => {
  assertNotEquals(checkName("<b>hi</b>").error, undefined);
  assertNotEquals(checkName("a\u0000b").error, undefined);
  assertNotEquals(checkName("\ufffd\ufffd깨짐").error, undefined);
});

Deno.test("strategy: 140자 이하, 비어도 됨", () => {
  assertEquals(checkStrategy(undefined).value, "");
  assertEquals(checkStrategy(" 모멘텀 상위 5종목 ").value, "모멘텀 상위 5종목");
  assertNotEquals(checkStrategy("x".repeat(141)).error, undefined);
});

Deno.test("positions: 정상", () => {
  const r = checkPositions([{ symbol: "aapl", weight: 30 }, { symbol: "BRK.B", weight: 20.5 }]);
  assertEquals(r.error, undefined);
  assertEquals(r.value, [{ symbol: "AAPL", weight: 30 }, { symbol: "BRK.B", weight: 20.5 }]);
});

Deno.test("positions: 빈 목록 = 전부 현금 허용", () => {
  assertEquals(checkPositions([]).value, []);
});

Deno.test("positions: 합 100 초과·음수·0·잘못된 종목·중복·51개 거절", () => {
  const bad = [
    [{ symbol: "A", weight: 60 }, { symbol: "B", weight: 41 }],
    [{ symbol: "A", weight: -5 }],
    [{ symbol: "A", weight: 0 }],
    [{ symbol: "A B", weight: 5 }],
    [{ symbol: "A", weight: 5 }, { symbol: "a", weight: 5 }],
    Array.from({ length: 51 }, (_, i) => ({ symbol: "S" + i, weight: 1 })),
    "AAPL",
    [{ symbol: "A", weight: "10" }],
  ];
  for (const b of bad) assertNotEquals(checkPositions(b).error, undefined, JSON.stringify(b).slice(0, 60));
});

Deno.test("positions: 합 정확히 100 은 허용 (부동소수 오차 포함)", () => {
  const r = checkPositions([{ symbol: "A", weight: 33.3 }, { symbol: "B", weight: 33.3 }, { symbol: "C", weight: 33.4 }]);
  assertEquals(r.error, undefined);
});

Deno.test("key·id 형식, 해시", async () => {
  const k = newKey();
  assertMatch(k, /^smk_[A-Za-z0-9]{32}$/);
  assertNotEquals(newKey(), k);
  assertMatch(newFundId(), /^[a-z0-9]{8}$/);
  assertEquals(await sha256hex("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
});

Deno.test("market: 기본 us, kr 허용, 그 외 거절", () => {
  assertEquals(checkMarket(undefined).value, "us");
  assertEquals(checkMarket("kr").value, "kr");
  assertNotEquals(checkMarket("jp").error, undefined);
  assertNotEquals(checkMarket("KR").error, undefined);
});

Deno.test("positions(kr): 6자리 코드, A·.KS·.KQ 정리", () => {
  const r = checkPositions([{ symbol: "005930", weight: 30 }, { symbol: "A000660", weight: 20 },
    { symbol: "247540.kq", weight: 10 }, { symbol: "0080g0", weight: 5 }], "kr");
  assertEquals(r.value?.map((p) => p.symbol), ["005930", "000660", "247540", "0080G0"]);
});

Deno.test("positions(kr): 영문 티커·짧은 코드 거절, 중복은 정리 후 판정", () => {
  for (const b of [[{ symbol: "AAPL", weight: 10 }], [{ symbol: "5930", weight: 10 }],
    [{ symbol: "005930", weight: 10 }, { symbol: "005930.KS", weight: 10 }]]) {
    assertNotEquals(checkPositions(b, "kr").error, undefined, JSON.stringify(b));
  }
  assertNotEquals(checkPositions([{ symbol: "005930", weight: 10 }], "us").error, undefined);
});
