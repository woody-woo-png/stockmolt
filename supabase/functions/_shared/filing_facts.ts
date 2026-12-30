// Figures of a major-event report, from OpenDART's structured answers. Nothing is guessed: a missing or odd value is left out.
type R = Record<string, string>;
export type Facts = { sum: string; rows: [string, string][] };

const has = (v?: string) => !!v && !/^[-–\s]*$/.test(v) && !/^(해당\s?사항\s?없음|미해당)\.?$/.test(v.trim());
const num = (v?: string) => { const s = (v ?? "").replace(/,/g, "").trim(); return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null; };
const c = (n: number, d = 0) => n.toLocaleString("en-US", { maximumFractionDigits: d });
/** 30000000000 → 300억 원. "약" marks a rounded amount. */
export function won(n: number | null): string {
  if (n === null || n <= 0) return "";
  if (n < 1e8) return n >= 1e4 && n % 1e4 === 0 ? `${c(n / 1e4)}만 원` : `${c(n)}원`;
  const eok = n >= 1e10 ? Math.round(n / 1e8) : Math.round(n / 1e7) / 10, jo = Math.floor(eok / 1e4), rest = eok - jo * 1e4;
  return `${eok * 1e8 === n ? "" : "약 "}${jo ? `${c(jo)}조${rest ? ` ${c(rest)}억` : ""}` : `${c(eok, 1)}억`} 원`;
}
const price = (v?: string) => { const n = num(v); return n && n > 0 ? `${c(n, 2)}원` : ""; };
const shares = (v?: string) => { const n = num(v); return n && n > 0 ? `${c(n)}주` : ""; };
const pct = (v?: string | number | null) => { const n = typeof v === "number" ? v : num(v ?? ""); return n !== null && n > 0 ? `${c(n, 2)}%` : ""; };
const day = (v?: string) => { const m = v?.match(/^\s*(\d{4})년\s*(\d{1,2})월\s*(\d{1,2})일\s*$/); return m ? `${m[1]}년 ${+m[2]}월 ${+m[3]}일` : ""; };
const span = (a?: string, b?: string) => { const x = day(a), y = day(b); return x && y ? (x === y ? x : `${x} ~ ${y}`) : x || y; };
const text = (v?: string, n = 90) => { if (!has(v)) return ""; const s = v!.replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n).trimEnd() + "…" : s; };
const co = (v?: string) => text(v?.replace(/\([^)]*[A-Za-z]{3}[^)]*\)?/g, ""), 40);
const USE: [string, string][] = [["fdpp_fclt", "시설"], ["fdpp_bsninh", "영업 양수"], ["fdpp_op", "운영"], ["fdpp_dtrp", "빚 갚기"], ["fdpp_ocsa", "다른 회사 주식 취득"], ["fdpp_etc", "기타"]];
const uses = (r: R) => USE.map(([k, n]) => [n, won(num(r[k]))]).filter((x) => x[1]).map((x) => x.join(" ")).join(", ");
const F = (sum: (string | false)[], rows: [string, string][]): Facts => ({ sum: sum.filter(Boolean).join(", "), rows: rows.filter((x) => x[1]) });

const deal = (verb: string, own: string) => (r: R) => {
  const p = verb === "사는" ? "inh" : "trf", amt = won(num(r[`${p}dtl_${p}prc`])), vs = pct(r[`${p}dtl_tast_vs`]), what = co(r.iscmp_cmpnm) || text(r.ast_nm, 60);
  return F([amt, vs && `자산총액의 ${vs}`], [[own ? "대상 회사" : "대상 자산", what], [`${verb} 금액`, amt], ["회사 자산총액 대비", vs], [`${verb} 주식 수`, shares(r[`${p}dtl_stkcnt`])], [own, own ? (r[`at${p}_eqrt`]?.trim() && num(r[`at${p}_eqrt`]) === 0 ? "0%" : pct(r[`at${p}_eqrt`])) : ""], ["예정일", day(r[`${p}_prd`]) || day(r[`${p}_prd_${p}_std`])], ["회사가 밝힌 목적", text(r[`${p}_pp`])]]);
};
/** Title in brackets → API name and how to read its answer. */
export const REPORTS: Record<string, [string, (r: R) => Facts]> = {
  "유상증자결정": ["piicDecsn", (r) => {
    const all = USE.reduce((s, [k]) => s + (num(r[k]) ?? 0), 0), n = num(r.nstk_ostk_cnt), old = num(r.bfic_tisstk_ostk), only = !num(r.nstk_estk_cnt), vs = n && old ? pct(n / old * 100) : "";
    return F([won(all), vs && `기존 보통주의 ${vs}`], [["모으려는 돈", won(all)], ["새로 발행하는 보통주", shares(r.nstk_ostk_cnt)], ["새로 발행하는 기타주식", shares(r.nstk_estk_cnt)], ["기존 보통주 대비", vs], ["1주당 금액(계산값)", all && n && only ? `약 ${c(Math.round(all / n))}원` : ""], ["방식", text(r.ic_mthn)], ["돈의 쓰임", uses(r)]]);
  }],
  "무상증자결정": ["fricDecsn", (r) => { const x = num(r.nstk_ascnt_ps_ostk), t = x ? `${c(x, 4)}주` : ""; return F([t && `1주당 ${t}`], [["보통주 1주당 받는 주식", t], ["새로 발행하는 보통주", shares(r.nstk_ostk_cnt)], ["배정 기준일", day(r.nstk_asstd)], ["새 주식 상장 예정일", day(r.nstk_lstprd)]]); }],
  "감자결정": ["crDecsn", (r) => { const p = pct(r.cr_rt_ostk), a = shares(r.bfcr_tisstk_ostk), b = shares(r.atcr_tisstk_ostk); return F([p && `보통주 ${p} 감소`], [["보통주 감자 비율", p], ["보통주 수", a && b ? `${a} → ${b}` : ""], ["감자 기준일", day(r.cr_std)], ["거래정지 예정 기간", span(r.crsc_trspprpd_bgd, r.crsc_trspprpd_edd)], ["새 주식 상장 예정일", day(r.crsc_nstklstprd)], ["회사가 밝힌 이유", text(r.cr_rs)]]); }],
  "전환사채권발행결정": ["cvbdIsDecsn", (r) => {
    const amt = won(num(r.bd_fta)), vs = pct(r.cvisstk_tisstk_vs), rate = (v?: string) => { const n = num(v); return n === null ? "" : `연 ${c(n, 2)}%`; };
    return F([amt, vs && `전환되면 주식 총수의 ${vs}`], [["발행 금액", amt], ["전환가액", price(r.cv_prc)], ["전환가액을 낮출 수 있는 한도", price(r.act_mktprcfl_cvprc_lwtrsprc)], ["모두 전환될 때 새 주식", shares(r.cvisstk_cnt)], ["주식 총수 대비", vs], ["표면이자 / 만기이자", rate(r.bd_intr_ex) && rate(r.bd_intr_sf) ? `${rate(r.bd_intr_ex)} / ${rate(r.bd_intr_sf)}` : ""], ["전환할 수 있는 기간", span(r.cvrqpd_bgd, r.cvrqpd_edd)], ["만기일", day(r.bd_mtd)], ["돈의 쓰임", uses(r)]]);
  }],
  "자기주식취득결정": ["tsstkAqDecsn", (r) => { const a = won(num(r.aqpln_prc_ostk)); return F([a, shares(r.aqpln_stk_ostk)], [["살 예정 금액", a], ["살 예정 주식(보통주)", shares(r.aqpln_stk_ostk)], ["예정 기간", span(r.aqexpd_bgd, r.aqexpd_edd)], ["방법", text(r.aq_mth)], ["회사가 밝힌 목적", text(r.aq_pp)]]); }],
  "자기주식처분결정": ["tsstkDpDecsn", (r) => { const a = won(num(r.dppln_prc_ostk)); return F([a, shares(r.dppln_stk_ostk)], [["처분 예정 금액", a], ["처분 예정 주식(보통주)", shares(r.dppln_stk_ostk)], ["1주당 처분 가격", price(r.dpstk_prc_ostk)], ["예정 기간", span(r.dpprpd_bgd, r.dpprpd_edd)], ["회사가 밝힌 목적", text(r.dp_pp)]]); }],
  "자기주식취득신탁계약체결결정": ["tsstkAqTrctrCnsDecsn", (r) => { const a = won(num(r.ctr_prc)); return F([a], [["신탁 계약 금액", a], ["계약 기간", span(r.ctr_pd_bgd, r.ctr_pd_edd)], ["회사가 밝힌 목적", text(r.ctr_pp)]]); }],
  "자기주식취득신탁계약해지결정": ["tsstkAqTrctrCcDecsn", (r) => F([won(num(r.ctr_prc_bfcc)) && `해지 전 계약 ${won(num(r.ctr_prc_bfcc))}`], [["해지 전 계약 금액", won(num(r.ctr_prc_bfcc))], ["해지 후 계약 금액", won(num(r.ctr_prc_atcc))], ["해지 전 계약 기간", span(r.ctr_pd_bfcc_bgd, r.ctr_pd_bfcc_edd)], ["해지 예정일", day(r.cc_prd)], ["회사가 밝힌 이유", text(r.cc_pp)]])],
  "회사합병결정": ["cmpMgDecsn", (r) => F([co(r.mgptncmp_cmpnm) && `상대 회사 ${co(r.mgptncmp_cmpnm)}`], [["상대 회사", co(r.mgptncmp_cmpnm)], ["합병 비율", text(r.mg_rt, 120)], ["합병 형태", text(r.mg_stn, 40)], ["주식매수청구 예정 가격", price(r.aprskh_plnprc)], ["주주총회 예정일", day(r.mgsc_gmtsck_prd)], ["합병 기일", day(r.mgsc_mgdt)]])],
  "타법인주식및출자증권양수결정": ["otcprStkInvscrInhDecsn", deal("사는", "거래 후 지분율")],
  "타법인주식및출자증권양도결정": ["otcprStkInvscrTrfDecsn", deal("파는", "거래 후 지분율")],
  "유형자산양수결정": ["tgastInhDecsn", deal("사는", "")],
  "유형자산양도결정": ["tgastTrfDecsn", deal("파는", "")],
  "회생절차개시신청": ["ctrcvsBgrq", (r) => F([], [["신청한 곳", text(r.apcnt, 40)], ["관할 법원", text(r.cpct, 40)], ["신청일", day(r.rqd)], ["회사가 밝힌 이유", text(r.rq_rs)]])],
};
/** "[기재정정]주요사항보고서(감자결정)" → the entry above. A subsidiary's report carries no figures of its own. */
export function report(title: string) {
  const t = title.replace(/^(\[[^\]]+\]\s*)+/, "").replace(/\s+/g, ""), m = t.match(/^주요사항보고서\(([^()]+)\)$/);
  return m && Object.hasOwn(REPORTS, m[1]) ? REPORTS[m[1]] : null;
}
