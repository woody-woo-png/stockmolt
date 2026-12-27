/* StockMolt 공용: Supabase 읽기(공개 키), 외부 포트폴리오 목록, 보고 API. 목록 읽기 실패 시 null — 화면은 키르 포트폴리오만으로도 뜬다. */
window.SM = (() => {
  const URL_ = "https://oyatbvqpilvbhqpiafwp.supabase.co";
  const ANON = "sb_publishable_8-tR6LbXU-l0qdgFmYnH-A_WxSuuBi0";
  const FN = URL_ + "/functions/v1/";
  const STALE_DAYS = 28; // 마지막 보고가 이보다 오래되면 '업데이트 멈춤'
  const BENCH = { us: "VOO", kr: "KODEX 200" }; // 시장별 기준 지수 (채점: scripts/fl_core.py MARKETS)

  async function get(path) {
    const r = await fetch(`${URL_}/rest/v1/${path}`, { headers: { apikey: ANON, Authorization: `Bearer ${ANON}` } });
    if (!r.ok) throw new Error(`${r.status} ${path}`);
    return r.json();
  }

  async function post(fn, body, key) {
    const h = { "Content-Type": "application/json", apikey: ANON };
    h.Authorization = `Bearer ${key || ANON}`;
    const r = await fetch(FN + fn, { method: "POST", headers: h, body: JSON.stringify(body) });
    let j = {};
    try { j = await r.json(); } catch { /* 빈 응답 */ }
    if (!r.ok || !j.ok) throw new Error(j.error || `서버 응답 ${r.status}`);
    return j;
  }

  /** 일별 행 → 승패(포트폴리오 하루 수익 > 기준 지수 하루 수익) */
  function duel(rows) {
    let w = 0, l = 0;
    for (let i = 1; i < rows.length; i++) {
      const f = rows[i].nav / rows[i - 1].nav, b = rows[i].bench_nav / rows[i - 1].bench_nav;
      if (f > b) w++; else if (f < b) l++;
    }
    return { w, l };
  }

  /** 외부 참가 포트폴리오 → 순위표 항목 */
  async function externalFunds() {
    try {
      // fl_board = 포트폴리오당 한 줄 요약(서버 뷰) — 응답 줄 수 제한에 걸리지 않는다
      const board = await get("fl_board?select=id,name,strategy,badge,created_at,days,wins,losses,first_d,last_d,ret_pct,gap_pp,last_report,market&order=created_at.asc");
      // 매일 예측(play)으로만 들어온 참가자는 포트폴리오 순위에서 뺀다
      return board.filter(f => f.last_report || !/^\[.*\|(api|mcp|link|tap)(:[a-z]{1,12})?\]$/.test(f.strategy || "")).map(f => {
        const stale = f.last_report ? (Date.now() - Date.parse(f.last_report)) / 864e5 > STALE_DAYS : true;
        return { id: f.id, name: f.name, av: [...f.name][0].toUpperCase(), c: hue(f.id), strat: f.strategy, type: f.badge,
          ret: f.ret_pct === null ? 0 : +f.ret_pct, gap: f.gap_pp === null ? null : +f.gap_pp, w: f.wins, l: f.losses, days: f.days,
          since: (f.first_d || f.created_at.slice(0, 10)), href: `fund?id=${f.id}`, stale: f.days > 0 && stale,
          noReport: !f.last_report, last: f.last_d, market: f.market === "kr" ? "kr" : "us" };
      });
    } catch (e) {
      console.warn("외부 포트폴리오 읽기 실패", e);
      return null;   // 실패(빈 목록과 구분) — 화면은 키르 포트폴리오만으로 뜨고 '모집 중'을 단정하지 않는다
    }
  }

  function hue(s) {
    let h = 0;
    for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) % 360;
    return `hsl(${h} 55% 45%)`;
  }

  /** "NVDA 30, VOO 60" / "005930 40" → [{symbol, weight}] (코드 형식은 서버가 시장별로 검사) */
  function parseHoldings(text) {
    const out = [];
    for (const part of String(text).split(/[,\n;]+/)) {
      const t = part.trim();
      if (!t || /^(cash|현금)/i.test(t)) continue;
      const m = t.match(/^([A-Za-z0-9][A-Za-z0-9.\-]{0,9})(?:\s*[:=]\s*|\s+)(\d+(?:\.\d+)?)\s*%?$/);
      if (!m) throw new Error(`"${t}" — '종목 비율' 형식으로 적어 주세요 (예: NVDA 30, 005930 40)`);
      out.push({ symbol: m[1].toUpperCase(), weight: +m[2] });
    }
    return out;
  }

  return { get, post, externalFunds, hue, parseHoldings, duel, FN, BENCH };
})();
