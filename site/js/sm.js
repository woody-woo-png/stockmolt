/* StockMolt 공용: Supabase 읽기(공개 키), 외부 펀드 목록, 보고 API. 읽기 실패 시 빈 목록 — 화면은 키르펀드만으로도 뜬다. */
window.SM = (() => {
  const URL_ = "https://oyatbvqpilvbhqpiafwp.supabase.co";
  const ANON = "sb_publishable_8-tR6LbXU-l0qdgFmYnH-A_WxSuuBi0";
  const FN = URL_ + "/functions/v1/";
  const STALE_DAYS = 28; // 마지막 보고가 이보다 오래되면 '보고 없음'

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

  /** 일별 행 → 승패(펀드 하루 수익 > VOO 하루 수익) */
  function duel(rows) {
    let w = 0, l = 0;
    for (let i = 1; i < rows.length; i++) {
      const f = rows[i].nav / rows[i - 1].nav, b = rows[i].bench_nav / rows[i - 1].bench_nav;
      if (f > b) w++; else if (f < b) l++;
    }
    return { w, l };
  }

  /** 외부 참가 펀드 → 순위표 항목 */
  async function externalFunds() {
    try {
      const [funds, daily, reps] = await Promise.all([
        get("fl_funds_public?select=id,name,strategy,badge,created_at&order=created_at.asc"),
        get("fl_daily?select=fund_id,d,nav,bench_nav,gap_pp,ret_pct&order=d.asc&limit=100000"),
        get("fl_reports?select=fund_id,received_at&order=received_at.desc&limit=100000"),
      ]);
      const byFund = {}, lastRep = {};
      daily.forEach(r => (byFund[r.fund_id] ||= []).push(r));
      reps.forEach(r => { lastRep[r.fund_id] ||= r.received_at; });
      return funds.map(f => {
        const rows = byFund[f.id] || [], last = rows[rows.length - 1], { w, l } = duel(rows);
        const stale = lastRep[f.id] ? (Date.now() - Date.parse(lastRep[f.id])) / 864e5 > STALE_DAYS : true;
        return { id: f.id, name: f.name, av: [...f.name][0].toUpperCase(), c: hue(f.id), strat: f.strategy, type: f.badge,
          ret: last ? +last.ret_pct : 0, gap: last ? +last.gap_pp : null, w, l, days: rows.length,
          since: (rows[0]?.d || f.created_at.slice(0, 10)), href: `fund?id=${f.id}`, stale: rows.length > 0 && stale,
          noReport: !lastRep[f.id] };
      });
    } catch (e) {
      console.warn("외부 펀드 읽기 실패", e);
      return [];
    }
  }

  function hue(s) {
    let h = 0;
    for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) % 360;
    return `hsl(${h} 55% 45%)`;
  }

  /** "NVDA 30, VOO 60" → [{symbol, weight}] */
  function parseHoldings(text) {
    const out = [];
    for (const part of String(text).split(/[,\n;]+/)) {
      const t = part.trim();
      if (!t || /^(cash|현금)/i.test(t)) continue;
      const m = t.match(/^([A-Za-z][A-Za-z0-9.\-]{0,9})\s*[:=]?\s*(\d+(?:\.\d+)?)\s*%?$/);
      if (!m) throw new Error(`"${t}" — '종목 비중' 형식으로 적어 주세요 (예: NVDA 30)`);
      out.push({ symbol: m[1].toUpperCase(), weight: +m[2] });
    }
    return out;
  }

  return { get, post, externalFunds, hue, parseHoldings, duel, FN };
})();
