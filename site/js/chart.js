/* StockMolt 공용 비교 차트: 포트폴리오(f) vs 기준 지수(b) 누적 수익률(%).
   눈금 글자는 SVG 밖 HTML로 겹쳐서 화면 폭이 바뀌어도 찌그러지지 않는다. 애니메이션 없음(숫자는 항상 실제 값). */
window.SMChart = (() => {
  const css = `
  .smc{position:relative;touch-action:pan-y}
  .smc svg{display:block;width:100%}
  .smc .yl span{position:absolute;right:2px;transform:translateY(-100%);font-size:11.5px;font-weight:600;color:#8b949e;padding:0 2px 1px;font-variant-numeric:tabular-nums;pointer-events:none}
  .smc .dot{position:absolute;width:10px;height:10px;margin:-5px 0 0 -5px;border-radius:50%;border:2px solid #171e2b;opacity:0;pointer-events:none}
  .smc .vline{position:absolute;top:0;bottom:0;width:1px;background:#6e7681;opacity:0;pointer-events:none}
  .smc .tip{position:absolute;top:-2px;transform:translate(-50%,-100%);font-size:12px;font-weight:700;color:#c9d1d9;white-space:nowrap;pointer-events:none;opacity:0}
  .smc-x{position:relative;height:18px;margin-top:4px}
  .smc-x span{position:absolute;transform:translateX(-50%);font-size:11.5px;font-weight:600;color:#8b949e;white-space:nowrap;font-variant-numeric:tabular-nums}
  .smc-x span.l{transform:none}.smc-x span.r{transform:translateX(-100%)}`;
  if (!document.getElementById("smc-css")) {
    const st = document.createElement("style"); st.id = "smc-css"; st.textContent = css; document.head.appendChild(st);
  }
  const md = s => { const [, m, d] = s.split("-"); return `${+m}/${+d}`; };
  const fmt = (v, dp) => (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(dp) + "%";

  /** 보기 좋은 눈금 (1·2·5 × 10^n 간격) */
  function ticks(lo, hi, n) {
    const raw = (hi - lo) / n * .7, mag = 10 ** Math.floor(Math.log10(raw || 1));
    const step = [1, 2, 5, 10].map(k => k * mag).find(s => s >= raw) || raw;
    let dp = 0;
    while (dp < 3 && Math.abs(step * 10 ** dp - Math.round(step * 10 ** dp)) > 1e-9) dp++;
    const out = [];
    for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(+(Math.round(v / step) * step).toFixed(dp));
    return { vals: out, dp };
  }

  /**
   * el: 그릴 곳, s: [{d:"YYYY-MM-DD", f:%, b:%}], o: {h, color, aria, onHover(row|null)}
   */
  function draw(el, s, o = {}) {
    if (!s || s.length < 2) { el.innerHTML = ""; return; }
    const W = 720, H = o.h || 220, T = 8, B = 8;
    const ys = s.flatMap(x => [x.f, x.b, 0]);
    let lo = Math.min(...ys), hi = Math.max(...ys);
    const pad = (hi - lo) * .1 || 1; lo -= pad; hi += pad;
    const X = i => i * W / (s.length - 1), Y = v => T + (hi - v) * (H - T - B) / (hi - lo);
    const path = k => s.map((x, i) => `${i ? "L" : "M"}${X(i).toFixed(1)},${Y(x[k]).toFixed(1)}`).join("");
    const tk = ticks(lo, hi, 4);
    const col = o.color || (s[s.length - 1].f - s[0].f >= 0 ? "#ff5c6a" : "#4f9dff");
    const grid = tk.vals.map(v => `<line x1="0" x2="${W}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" stroke="${v === 0 ? "#3d4757" : "#232c3b"}"${v === 0 ? "" : ' stroke-dasharray="2 4"'} vector-effect="non-scaling-stroke"/>`).join("");
    const ylab = tk.vals.map(v => `<span style="top:${(Y(v) / H * 100).toFixed(2)}%">${fmt(v, tk.dp)}</span>`).join("");
    const xi = [...new Set([0, Math.round((s.length - 1) / 2), s.length - 1])];
    const xlab = xi.map((i, k) => `<span class="${k === 0 ? "l" : k === xi.length - 1 ? "r" : ""}" style="left:${(X(i) / W * 100).toFixed(2)}%">${md(s[i].d)}</span>`).join("");
    el.innerHTML = `<div class="smc"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" style="height:${H}px" role="img" aria-label="${o.aria || "누적 수익률 비교 그래프"}">${grid}
      <path d="${path("b")}" fill="none" stroke="#a1aab5" stroke-width="1.8" stroke-dasharray="5 4" vector-effect="non-scaling-stroke"/>
      <path d="${path("f")}" fill="none" stroke="${col}" stroke-width="2.6" vector-effect="non-scaling-stroke"/></svg>
      <div class="yl">${ylab}</div><div class="vline"></div><div class="dot" style="background:${col}"></div><div class="tip"></div></div>
      <div class="smc-x">${xlab}</div>`;
    if (!o.onHover) return;
    const box = el.querySelector(".smc"), svg = box.querySelector("svg");
    const vl = box.querySelector(".vline"), dot = box.querySelector(".dot"), tip = box.querySelector(".tip");
    const show = ev => {
      const r = svg.getBoundingClientRect(), k = Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width));
      const i = Math.round(k * (s.length - 1)), x = s[i], left = X(i) / W * 100;
      vl.style.left = left + "%"; dot.style.left = left + "%"; dot.style.top = (Y(x.f) / H * 100) + "%"; tip.style.left = Math.min(92, Math.max(8, left)) + "%";
      tip.textContent = md(x.d); vl.style.opacity = dot.style.opacity = tip.style.opacity = 1;
      o.onHover(x);
    };
    const hide = () => { vl.style.opacity = dot.style.opacity = tip.style.opacity = 0; o.onHover(null); };
    box.onpointermove = show; box.onpointerdown = show; box.onpointerleave = hide; box.onpointerup = hide;
  }

  return { draw, ticks };
})();
