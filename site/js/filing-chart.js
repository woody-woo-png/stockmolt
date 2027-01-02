/* Charts for filings, as HTML strings. Shared by the browser and the page functions (functions/). Loaded after filing-view.js.
   Every mark is a filing or an official figure of one. Nothing here says good or bad: colors only tell groups apart. */
(() => {
  const V = globalThis.SMFiling, { esc, url, hm } = V;
  /* five groups, colors checked for color blindness on the dark panel; each cluster also carries its name */
  const G = [["biz", "사업·실적", ["사업", "실적"]], ["cap", "주식·주주 환원", ["자본 변경", "주주 환원"]], ["fund", "자금 조달", ["자금 조달"]], ["own", "회사 구조·지배구조", ["회사 구조", "지배구조"]], ["care", "거래 상태·주의", ["거래 상태", "주의해서 볼 공시", "기타"]]];
  const of = k => G.find(g => g[2].includes(k.g)) || G[4];
  /** "약 2조 7,062억 원" → 27062 (억 원). Only the money the filing is about. */
  const eok = t => { const m = /^(?:약 )?(?:([\d,]+)조)?\s*(?:([\d,.]+)억)?(?:([\d,]+)만)? 원$/.exec(t || ""); const n = s => +(s || "0").replace(/,/g, ""); return m ? n(m[1]) * 1e4 + n(m[2]) + n(m[3]) / 1e4 : 0; };
  const money = x => { const r = x.facts?.rows.find(([a, b]) => /금액$|돈$/.test(a) && eok(b)); return r ? { n: eok(r[1]), t: r[1], l: r[0] } : null; };
  const ratio = x => { const r = x.facts?.rows.find(([a, b]) => /대비$|감자 비율$/.test(a) && /^[\d,.]+%$/.test(b)); return r ? { n: +r[1].replace(/[,%]/g, ""), t: r[1], l: r[0] } : null; };
  const once = (L, key) => { const s = new Set(); return L.filter(x => { const k = key(x); return s.has(k) ? false : s.add(k); }); };

  /** One square per filing, grouped; the hour each came in; the largest amounts. */
  function board(xs, K) {
    xs = xs.filter(x => K[x.kind]); if (xs.length < 5) return "";
    let i = 0;
    const map = G.map(g => [g, xs.filter(x => of(K[x.kind]) === g).sort((a, b) => a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0)]).filter(g => g[1].length).sort((a, b) => b[1].length - a[1].length)
      .map(([g, v]) => `<div class="mg ${g[0]}"><p><b>${g[1]}</b> ${v.length}</p><div>${v.map(x => `<a href="${url(x.no)}" tabindex="-1" data-k="${x.kind}" data-t="${esc(x.name)}|${esc(K[x.kind].n)}|${hm(x.filed_at)}|${esc(x.facts?.sum || "")}" style="--i:${i++}"><span class="vh">${esc(x.name)} ${esc(K[x.kind].n)}</span></a>`).join("")}</div></div>`).join("");
    const top = once(xs.map(x => ({ x, m: money(x) })).filter(y => y.m && y.x.state !== "cancelled").sort((a, b) => b.m.n - a.m.n), y => y.x.corp + y.x.kind).slice(0, 5), hi = top[0]?.m.n;
    const h = Array(24).fill(0); for (const x of xs) h[+hm(x.filed_at).slice(0, 2)]++;
    const on = h.flatMap((n, j) => n ? [j] : []), a = Math.min(on[0], 7), b = Math.max(on[on.length - 1], 18), peak = Math.max(...h), pk = h.indexOf(peak), after = h.slice(16).reduce((s, n) => s + n, 0);
    return `<div class="bd"><section class="bmap"><h2>한 칸이 공시 한 건</h2><div class="mgs">${map}</div><p class="tipl" aria-live="polite">칸을 누르면 어떤 공시인지 볼 수 있어요</p></section><div class="bside">${top.length > 2 ? `<section><h2>금액이 큰 공시</h2><ol class="tops">${top.map(({ x, m }, j) => `<li><a href="${url(x.no)}"><span>${esc(x.name)} <small>${esc(K[x.kind].n)}</small></span><b>${m.t}</b><i class="${of(K[x.kind])[0]}" style="--w:${(m.n / hi * 100).toFixed(2)}%;--i:${j}"></i></a></li>`).join("")}</ol></section>` : ""}<section><h2>언제 나왔나</h2><div class="hrs" role="img" aria-label="시간대별 공시 수. ${pk}시에 ${peak}건으로 가장 많았어요.">${h.slice(a, b + 1).map((n, j) => `<span title="${a + j}시 ${n}건"><em>${a + j === pk ? n : ""}</em><i style="--h:${n / peak * 100}%;--i:${j}"></i><small>${(a + j) % 3 === 0 ? a + j + "시" : ""}</small></span>`).join("")}</div><p class="mut1">${after ? `오후 4시 이후 접수 ${after}건 (${Math.round(after / xs.length * 100)}%)` : `${pk}시에 가장 많았어요`}</p></section></div></div>`;
  }

  /* ---- one filing ---- */
  const cells = (n, cls, from) => Array.from({ length: Math.ceil(n) }, (_, i) => `<i class="${cls}" style="--i:${from + i}${n - i < 1 ? `;--p:${((n - i) * 100).toFixed(0)}%` : ""}"></i>`).join("");
  const two = (a, an, b, bn, note) => { const m = Math.max(an, bn); return `<div class="cmp2"><p><span>${a}</span><i class="old" style="--w:${an / m * 100}%"></i></p><p><span>${b}</span><i class="new" style="--w:${bn / m * 100}%;--i:1"></i></p></div><figcaption>${note}</figcaption>`; };
  function share(x) {
    const r = ratio(x); if (!r || !r.n) return "";
    const t = `<b>${r.t}</b>`;
    if (/감자/.test(r.l)) return r.n >= 100 ? "" : `<h3>줄어드는 주식 ${t}</h3><div class="wfl">${cells(100 - r.n, "old", 0).replace(/;--p:\d+%/, "")}${cells(Math.floor(r.n), "gone", 20)}</div><figcaption>지금 보통주를 100칸으로 볼 때 빈칸만큼 없어져요.</figcaption>`;
    if (/자산/.test(r.l)) { const l = `회사 자산과 거래 금액 비교 ${t}`; return `<h3>${l}</h3>` + (r.n > 100 ? two("회사 자산총액", 100, "이번 거래", r.n, "거래 금액이 회사 자산총액보다 커요.") : `<div class="wfl">${cells(r.n, "new", 0)}${cells(100 - Math.ceil(r.n), "old", 0)}</div><figcaption>회사 자산총액을 100칸으로 볼 때 이번 거래 금액이 차지하는 크기예요.</figcaption>`); }
    const cb = /총수/.test(r.l), base = cb ? "주식 총수" : "지금 있는 보통주", add = cb ? "모두 전환되면 생기는 주식" : "새로 생기는 주식";
    return `<h3>${add} ${t}</h3>` + (r.n > 100 ? two(base, 100, add, r.n, `${base}보다 새 주식이 더 많아요.`) : `<div class="wfl">${cells(100, "old", 0)}</div><div class="wfl plus">${cells(r.n, "new", 0)}</div><figcaption>위 100칸이 ${base}, 아래가 ${add}예요.</figcaption>`);
  }
  const DAY = /(\d{4})년 (\d{1,2})월 (\d{1,2})일/g, SHORT = { "전환할 수 있는 기간": "전환", "예정 기간": "예정 기간", "계약 기간": "계약", "거래정지 예정 기간": "거래정지", "해지 전 계약 기간": "해지 전 계약" };
  const far = d => { const n = Math.abs(d); return n < 60 ? `${n}일` : n < 730 ? `약 ${Math.round(n / 30.44)}개월` : `약 ${Math.round(n / 365.25)}년`; };
  function steps(x) {
    const P = {}; (P[x.day] ||= []).push("공시 접수");
    for (const [a, b] of x.facts?.rows || []) { if (!/일$|기간$/.test(a)) continue; const m = [...b.matchAll(DAY)].map(v => `${v[1]}-${v[2].padStart(2, "0")}-${v[3].padStart(2, "0")}`); m.forEach((d, i) => { const l = SHORT[a] ? `${SHORT[a]}${m.length > 1 ? (i ? " 끝" : " 시작") : ""}` : a; const L = P[d] ||= []; if (!L.includes(l)) L.push(l); }); }
    const D = Object.keys(P).sort(); if (D.length < 2) return "";
    const gap = d => { const n = Math.round((Date.parse(d) - Date.parse(x.day)) / 864e5); return n ? `접수 ${far(n)} ${n > 0 ? "뒤" : "전"}` : ""; };
    return `<h3>날짜 순서</h3><ol class="tml">${D.map((d, i) => `<li class="${d === x.day ? "now" : ""}" style="--i:${i}"><b>${P[d].map(esc).join(", ")}</b><span>${+d.slice(0, 4)}. ${+d.slice(5, 7)}. ${+d.slice(8)}.</span><small>${gap(d)}</small></li>`).join("")}</ol>`;
  }
  function bonus(x) {
    const r = x.facts?.rows.find(([a]) => a === "보통주 1주당 받는 주식"), n = r && parseFloat(r[1]); if (!n || n > 20) return "";
    return `<h3>1주를 가지고 있으면 <b>${esc(r[1])}</b></h3><div class="bns"><div class="wfl big">${cells(1, "old", 0)}</div><span>+</span><div class="wfl big">${cells(n, "new", 0)}</div></div><figcaption>왼쪽이 가진 1주, 오른쪽이 무상으로 받는 주식이에요.</figcaption>`;
  }
  const fig = x => { if (!x.facts || x.state === "cancelled") return ""; const a = [share(x) || bonus(x), steps(x)].filter(Boolean); return a.length ? `<div class="figs${a.length > 1 ? " two2" : ""}">${a.map(h => `<figure class="vz">${h}</figure>`).join("")}</div>` : ""; };
  /** The first picture only, for a list of posts. */
  const glance = x => { const h = x.facts && x.state !== "cancelled" && (share(x) || bonus(x)); return h ? `<figure class="vz sm">${h}</figure>` : ""; };
  /** Same type, recent filings: where this amount sits. */
  function peers(x, L, k) {
    const me = money(x); if (!me) return "";
    const v = once([x, ...L].map(y => ({ y, m: money(y) })).filter(z => z.m && z.m.l === me.l && z.y.state !== "cancelled"), z => z.y.corp).slice(0, 7).sort((a, b) => b.m.n - a.m.n); if (v.length < 3) return "";
    return `<figure class="vz"><h3>최근 나온 '${esc(k.n)}' 공시와 비교</h3><ol class="tops lt">${v.map(({ y, m }, i) => `<li class="${y.no === x.no ? "me" : ""}"><a href="${url(y.no)}"><span>${esc(y.name)}${y.no === x.no ? " <small>이 공시</small>" : ""}</span><b>${m.t}</b><i style="--w:${(m.n / v[0].m.n * 100).toFixed(2)}%;--i:${i}"></i></a></li>`).join("")}</ol><figcaption>${esc(me.l)} 기준, 가장 최근에 나온 ${v.length}개 회사예요. 회사 크기가 달라 금액만으로 비교하기는 어려워요.</figcaption></figure>`;
  }
  const mini = x => { const r = ratio(x); return r ? `<i class="mb" style="--w:${Math.min(100, r.n)}%"></i>` : ""; };
  Object.assign(V, { board, fig, glance, peers, mini, money });

  /* hover or first tap on a square names the filing; a second tap opens it */
  if (typeof document === "undefined") return;
  let armed = null;
  const say = (a, touch) => { const p = a.closest(".bmap").querySelector(".tipl"), [n, k, t, s] = a.dataset.t.split("|"); a.closest(".mgs").querySelector(".sel")?.classList.remove("sel"); a.classList.add("sel"); p.innerHTML = `<a href="${a.getAttribute("href")}"><b>${esc(n)}</b> ${esc(k)}${s ? `, ${esc(s)}` : ""} <span>${t}${touch ? " 열기" : ""}</span></a>`; };
  document.addEventListener("pointerover", e => { const a = e.pointerType === "mouse" && e.target.closest?.(".mg a"); if (a) say(a); });
  document.addEventListener("click", e => { const a = e.target.closest?.(".mg a"); if (!a || e.pointerType === "mouse" || !e.pointerType || armed === a) return; e.preventDefault(); armed = a; say(a, true); });
})();
