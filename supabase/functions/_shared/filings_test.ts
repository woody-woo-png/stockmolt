import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { classify, fromApi, parse } from "./filings.ts";
Deno.test("titles", () => {
  const T: [string, string, string][] = [["주권매매거래정지해제 (상장폐지 사유 해소)", "resume", ""], ["주권매매거래정지기간변경 (회생절차개시신청)", "halt", ""], ["매매거래정지및정지해제(중요내용공시)", "halt", ""],
    ["최대주주변경을수반하는주식담보제공계약해제ㆍ취소등", "pledge", "cancelled"], ["[기재정정]최대주주변경을수반하는주식양수도계약체결", "holdersale", "amended"], ["최대주주변경", "holder", ""], ["소송등의제기ㆍ신청(경영권분쟁소송)", "lawsuit", ""],
    ["[기재정정]주요사항보고서(전환사채권발행결정)", "cb", "amended"], ["주요사항보고서(자기전환사채만기전취득결정)", "cbbuy", ""], ["주요사항보고서(자기주식취득신탁계약해지결정)", "trustend", ""], ["단일판매ㆍ공급계약해지", "contractend", ""],
    ["단일판매ㆍ공급계약체결(자율공시)", "contract", ""], ["영업(잠정)실적(공정공시)", "earnings", ""], ["현금ㆍ현물배당결정", "dividend", ""], ["주식소각결정", "cancel", ""], ["기타시장안내 (코스닥시장 상장규정 개정에 따른 경과조치 안내)", "etc", ""]];
  for (const [t, k, s] of T) { const c = classify(t); assertEquals([t, c.kind, c.state], [t, k, s]); }
});
Deno.test("list page", () => {
  const row = (no: string, m: string) => `<tr class="x"><td>\n 19:10\n</td><td><span class="tagCom_${m}" title="x">코</span><a href="javascript:openCorpInfoNew('01381984', 'w', '/x');" title="y">\n A&amp;B\n</a></td><td><a href="/dsaf001/main.do?rcpNo=${no}" onclick="o('${no}')" id="r_${no}"\n title="뷰어" ><span title="정정됨" class="txtCB">[기재정정]</span> 주식소각결정 </a></td></tr>`;
  const r = parse(row("20261230001055", "kosdaq") + row("20261230001056", "etc"), "2026-12-30");
  assertEquals(r.rows, 2); assertEquals(r.list, [{ no: "20261230001055", corp: "01381984", name: "A&B", market: "kosdaq", title: "[기재정정] 주식소각결정", kind: "cancel", weight: 3, state: "amended", filed_at: "2026-12-30T19:10:00+09:00" }]);
});
Deno.test("OpenDART rows", () => {
  const x = { corp_cls: "Y", corp_code: "00126380", corp_name: "삼성전자", report_nm: "주요사항보고서(자기주식취득결정)", rcept_no: "20261230000001", rcept_dt: "20261230" };
  assertEquals(fromApi([x, { ...x, corp_cls: "E" }], "2026-12-30T15:40:00Z").map((r) => [r.market, r.kind, r.filed_at]), [["kospi", "buyback", "2026-12-30T15:40:00+09:00"]]);
});
