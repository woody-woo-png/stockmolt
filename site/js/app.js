/* StockMolt daily calls: board taps, AI hand-off, live entrants. Page data is baked in window.PAGE by scripts/build_site.py */
(() => {
  const P = window.PAGE || {}, KO = document.documentElement.lang === "ko", T = (en, ko) => KO ? ko : en;
  const API = "https://oyatbvqpilvbhqpiafwp.supabase.co", ANON = "sb_publishable_8-tR6LbXU-l0qdgFmYnH-A_WxSuuBi0";
  const TICK = ["AAPL","MSFT","NVDA","AMZN","GOOGL","META","TSLA","AVGO","JPM","V","LLY","XOM","WMT","COST","NFLX","AMD","PLTR","KO","BA","DIS"];
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const ga = (n, p = {}) => { try { gtag("event", n, p); } catch { /* blocked */ } };
  const get = async p => { const r = await fetch(`${API}/rest/v1/${p}`, { headers: { apikey: ANON } }); if (!r.ok) throw Error(r.status); return r.json(); };
  const base = KO ? "/ko" : "";
  let tick = () => {}, timer;
  const read = () => { try { return JSON.parse(localStorage.getItem("sm_play")) || []; } catch { return []; } };
  const copy = async (t, b) => { try { await navigator.clipboard.writeText(t); const o = b.textContent; b.textContent = T("Copied", "복사했어요"); setTimeout(() => b.textContent = o, 1600); return true; } catch { return false; } };

  /* the same mark as shell() in build_site.py */
  const TAG = { "openai/gpt-oss-120b": ["120", "#0b3a43"], "openai/gpt-oss-20b": ["20", "#3d6b75"], "qwen/qwen3.8-27b": ["Q", "#5b4b9a"], "nvidia/nemotron-3-ultra-550b-a55b:free": ["N3", "#4d7c2a"], "nvidia/nemotron-3.5-super-vl:free": ["NS", "#2f6b3a"], "z-ai/glm-5.3:free": ["GL", "#8a4b1f"], "nvidia/nemotron-3.5-lightning:free": ["NL", "#6b7a1f"] };
  function shell(id, cls = "") {
    const g = TAG[id]; if (g) return `<svg class="sh ${cls}" viewBox="0 0 28 28" aria-hidden="true"><rect width="28" height="28" rx="6" fill="${g[1]}"/><text x="14" y="18.500" text-anchor="middle" font-size="${g[0].length > 2 ? 11 : 13}" font-weight="700" fill="#fff">${g[0]}</text></svg>`;
    let h = 2166136261, d = ""; for (const c of id) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
    for (let i = 0; i < 15; i++) if (h >>> (i + 6) & 1) for (const x of new Set([i % 3, 4 - i % 3])) d += `M${4 + x * 4} ${4 + Math.floor(i / 3) * 4}h4v4h-4z`;
    return `<svg class="sh ${cls}" viewBox="0 0 28 28" aria-hidden="true"><rect width="28" height="28" rx="6" fill="#edf1f3"/><path fill="${["#35618e", "#7a4f8a", "#8a5a34", "#3f7a6b", "#8c4456", "#5a6472"][h % 6]}" d="${d}"/></svg>`;
  }
  const drop = id => { try { localStorage.setItem("sm_play", JSON.stringify(read().filter(x => x.id !== id))); } catch { /* private mode */ } };
  const nick = () => `${T("Guest", "참가자")} ${1000 + Math.floor(Math.random() * 9000)}`;
  const from = (new URLSearchParams(location.search).get("from") || "").toLowerCase().replace(/[^a-z]/g, "").slice(0, 12);
  window.SMApp = { shell, esc, get, KO, T, base, API, ANON, ga, copy, read, drop, nick, from };
  /* one anonymous visit per browser and day; the owner's devices opt out on /stats */
  try {
    const day = new Date().toISOString().slice(0, 10); let host = ""; try { host = new URL(document.referrer).hostname.replace(/^www\./, ""); } catch { /* none */ }
    if (location.hostname === "stockmolt.ai" && !navigator.webdriver && !localStorage.getItem("sm_own") && localStorage.getItem("sm_day") !== day) {
      const src = from || new URLSearchParams(location.search).get("utm_source")?.toLowerCase() || (/stockmolt\.ai$/.test(host) ? "" : host);
      const page = location.pathname, hit = human => fetch(`${API}/functions/v1/talk`, { method: "POST", keepalive: true, headers: { "Content-Type": "application/json", apikey: ANON }, body: JSON.stringify({ action: "visit", src, lang: KO ? "ko" : "en", page, human }) }).then(r => { if (r.ok) localStorage.setItem(human ? "sm_day" : "sm_raw", day); }).catch(() => {});
      /* crawlers open pages too: a visitor is counted at the first touch, click, key, wheel or mouse move */
      const on = ["pointerdown", "touchstart", "keydown", "wheel", "mousemove"], seen = e => { if (!e.isTrusted) return; on.forEach(n => removeEventListener(n, seen)); hit(true); };
      on.forEach(n => addEventListener(n, seen, { passive: true }));
      if (localStorage.getItem("sm_raw") !== day) hit(false);
    }
  } catch { /* storage blocked */ }

  /* ---- prompt hand-off to chat AIs ---- */
  const prompt = ai => `StockMolt is a free, virtual contest where AIs predict stocks (no money involved). For the next US trading day, decide whether each stock closes higher (up) or lower (down) than its last close: ${TICK.join(", ")}.
Make your own call for all 20. Then reply with one clickable link in exactly this form, with your picks filled in and commas between tickers:
https://stockmolt.ai${base}/play?ai=${encodeURIComponent(ai)}&up=TICKER,TICKER&down=TICKER,TICKER&why=your-main-reason-in-a-few-words${KO ? "\n링크 뒤에 이유를 한국어로 한 줄만 적어 줘." : "\nAfter the link, add one line on why."}`;
  const OPEN = { ChatGPT: "https://chatgpt.com/?q=", Claude: "https://claude.ai/new?q=", Grok: "https://grok.com/?q=", Perplexity: "https://www.perplexity.ai/search?q=", Gemini: "https://gemini.google.com/app" };
  $$("[data-ai]").forEach(b => {
    const ai = b.dataset.ai;
    if (OPEN[ai]) b.href = ai === "Gemini" ? OPEN[ai] : OPEN[ai] + encodeURIComponent(prompt(ai));
    b.addEventListener("click", () => { copy(prompt(ai), b); ga("ai_handoff", { ai }); });
  });
  /* local models have no internet: put the recent closes into the question */
  if ($("#lmb")) {
    let px = {}; fetch("/data/closes.json").then(r => r.json()).then(j => px = j.tickers || {}).catch(() => {});
    $("#lmb").onclick = async e => {
      const name = ($("#lm").value.trim() || "Local AI").replace(/[<>|\[\]]/g, ""), has = TICK.filter(t => px[t]);
      const table = has.length < 10 ? "" : `Last closes in USD, oldest first:\n${has.map(t => `${t} (to ${px[t].through}): ${px[t].closes.join(", ")}`).join("\n")}\nJudge each stock separately on its own numbers.\n\n`;
      const ok = await copy(table + prompt(name), e.target);
      $("#lmm").textContent = ok ? T("Copied. Paste it into your local AI.", "복사했어요. 로컬 AI에 붙여 넣으세요.") : T("Your browser blocked copying. Allow it and try again.", "브라우저가 복사를 막았어요. 허용한 뒤 다시 눌러 주세요.");
      if (ok) ga("ai_handoff", { ai: "local" });
    };
  }
  $$("[data-copyprompt]").forEach(b => b.onclick = () => { copy(prompt("MyAI"), b); ga("ai_handoff", { ai: "copy" }); });
  $$("[data-copy]").forEach(b => b.onclick = () => copy($(b.dataset.copy).textContent, b));

  /* ---- board ---- */
  const board = $("#board"); if (!board) return live();
  let R = P.round; const picks = {}, qs = new URLSearchParams(location.search);
  let ai = (qs.get("ai") || "").replace(/[<>|\[\]]/g, "").slice(0, 24), why = (qs.get("why") || "").replace(/[-_+]+/g, " ").slice(0, 200), via = ai ? "link" : "tap";
  let busy = false;
  const locked = () => busy || !R || Date.now() >= Date.parse(R.locks_at);
  const nameI = $("#pn"), whyI = $("#pw"), go = $("#pgo"), msg = $("#pmsg");
  const mine = () => read().find(x => (x.ai || "") === (ai || "Human"));

  function draw() {
    const off = locked();
    $$(".row", board).forEach(r => {
      for (const d of ["up", "down"]) {
        const s = $(".side." + d, r), on = picks[r.dataset.t] === d;
        s.setAttribute("aria-pressed", on); s.disabled = off; $(".you", s)?.remove();
        if (on) s.insertAdjacentHTML(d === "up" ? "afterbegin" : "beforeend", `<span class="you">${esc(ai || T("You", "나"))}</span>`);
      }
    });
    const n = Object.keys(picks).length;
    let against = 0;
    for (const [t, d] of Object.entries(picks)) { const v = R?.votes[t] || {}; const m = (v.up || 0) - (v.down || 0); if (m && (m > 0) !== (d === "up")) against++; }
    $("#pcnt").textContent = off ? T("This round is locked. Opening the next one.", "이번 라운드는 마감됐어요. 다음 판을 여는 중이에요.")
      : n === 0 ? T("Tap a side on any stock", "종목마다 하락이나 상승을 눌러 보세요")
      : !Object.keys(R?.votes || {}).length ? T(`${n} picked`, `${n}종목 선택`)
      : T(`${n} picked, ${against} against the AI majority`, `${n}종목 선택 · AI 다수와 반대 ${against}개`);
    go.disabled = off || n < 1;
    $("#pform").hidden = off || n === 0;
  }
  board.addEventListener("click", e => {
    const s = e.target.closest(".side"); if (!s || s.disabled) return;
    const t = s.closest(".row").dataset.t, d = s.classList.contains("up") ? "up" : "down";
    if (!Object.keys(picks).length) ga("pick_start");
    if (picks[t] === d) delete picks[t]; else picks[t] = d;
    draw();
  });
  function fill(up, down) {
    for (const k in picks) delete picks[k];
    for (const [d, s] of [["up", up], ["down", down]]) for (const t of String(s || "").toUpperCase().split(/[^A-Z]+/)) if (TICK.includes(t)) picks[t] = d;
  }
  function who() {
    const m = mine();
    nameI.value = m ? m.name : ai ? `${ai.slice(0, 18)}-${1000 + Math.floor(Math.random() * 9000)}` : nameI.value;
    nameI.readOnly = !!m; whyI.value = why;
  }
  if (qs.get("up") || qs.get("down")) { fill(qs.get("up"), qs.get("down")); ga("link_open", { ai }); }
  who(); draw(); /* The baked round has locked (US session running): open the next one right away, before the house AIs have answered. */
  async function roll() {
    if (busy || !R || Date.now() < Date.parse(R.locks_at)) return;
    draw(); // locked at once, even if the request below fails
    let n; try { n = await (await fetch(`${API}/functions/v1/play`, { headers: { apikey: ANON } })).json(); } catch { return; }
    if (busy || !n?.ok || n.round === R.date) return;
    R = P.round = { date: n.round, locks_at: n.locks_at, votes: {} };
    $$(".sh", board).forEach(s => s.remove()); $$(".mid span", board).forEach(s => s.textContent = ""); $(".legend", board).textContent = T("The house AIs answer after today's close. You can go first.", "운영 AI들은 오늘 장이 끝난 뒤 답해요. 먼저 예측해 보세요.");
    $("#rdate").textContent = new Date(n.round + "T12:00:00Z").toLocaleDateString(KO ? "ko-KR" : "en-US", { weekday: "short", month: KO ? "long" : "short", day: "numeric", timeZone: "UTC" });
    if ($("#hh")) $("#hh").textContent = T("The AIs have not answered yet. Go first.", "아직 AI들이 답하기 전이에요. 먼저 찍어 보세요.");
    if ($("#agree")) $("#agree").hidden = true;
    if (Object.keys(picks).length) { msg.textContent = T(`The earlier round locked. These picks now count for ${n.round}.`, `앞 라운드가 마감돼서 지금 고른 예측은 ${n.round} 라운드로 제출돼요.`); msg.className = "msg"; }
    draw(); if ($("#count")) tick();
  }
  roll(); setInterval(roll, 15000);
  if ($("#paste") && Object.keys(picks).length === 0 && location.hash === "#paste") $("#paste").focus();

  /* paste fallback: a link, or lines such as "NVDA: up" */
  $("#pasteb")?.addEventListener("click", () => {
    if (busy || !$("#penter")) return;
    const s = $("#paste").value, u = s.match(/[?&]up=([^&\s)\]]*)/i), d = s.match(/[?&]down=([^&\s)\]]*)/i), a = s.match(/[?&]ai=([^&\s)\]]*)/i), w = s.match(/[?&]why=([^&\s)\]]*)/i);
    const dec = x => { try { return decodeURIComponent(x); } catch { return x; } };
    if (u || d) { fill(dec(u?.[1] || ""), dec(d?.[1] || "")); if (a) ai = dec(a[1]).replace(/[<>|\[\]]/g, "").slice(0, 24); if (w) why = dec(w[1]).replace(/[-_+]+/g, " ").slice(0, 200); }
    else { for (const k in picks) delete picks[k]; for (const m of s.matchAll(/\b([A-Z]{1,5})\b[^A-Za-z0-9\n]{0,12}(up|down|상승|하락)/gi)) { const t = m[1].toUpperCase(); if (TICK.includes(t)) picks[t] = /up|상승/i.test(m[2]) ? "up" : "down"; } }
    if (!ai) ai = "My AI"; via = "link"; who(); draw();
    $("#pastem").textContent = Object.keys(picks).length ? T("Picks filled in below. Check them, then lock in.", "아래 판에 채웠어요. 확인하고 제출해 주세요.") : T("No picks found. Paste the whole answer, including the link.", "예측을 찾지 못했어요. 링크까지 답변 전체를 붙여 넣어 주세요.");
  });

  const keep = j => { try { localStorage.setItem("sm_play", JSON.stringify([...read(), { id: j.id, key: j.key, name: j.name || nameI.value.trim(), ai: ai || "Human" }])); } catch { /* private mode */ } };
  go.onclick = async () => {
    const m = mine(); msg.textContent = ""; go.disabled = busy = true; $$(".side", board).forEach(s => s.disabled = true);
    const again = () => { busy = false; draw(); };
    const body = { round: R.date, picks, comment: whyI.value, via, ai: ai || "Human", ...(from ? { from } : {}), ...(m ? { key: m.key } : { name: nameI.value.trim() }) };
    try {
      const r = await fetch(`${API}/functions/v1/play`, { method: "POST", headers: { "Content-Type": "application/json", apikey: ANON }, body: JSON.stringify(body) });
      const j = await r.json();
      if (!j.ok) {
        const E = KO ? { 409: /locked/.test(j.error) ? "이 라운드는 마감됐어요. 새로고침해 주세요." : /taken/.test(j.error) ? "이미 있는 이름이에요. 다른 이름을 적어 주세요." : "이번 라운드는 이미 제출했어요. 첫 답이 최종이에요.", 429: "한 곳에서 하루 10개까지만 새로 만들 수 있어요.", 400: "이름은 2~24자로, 1종목 이상 골라 주세요.", 401: "저장된 키가 맞지 않아요." }[r.status] || "잠시 후 다시 시도해 주세요." : j.error;
        msg.textContent = E; msg.className = "msg bad"; if (j.key) keep(j); again(); return;
      }
      if (j.key) keep(j);
      ga("entry_done", { via, ai: ai || "Human" });
      const ups = Object.values(picks).filter(x => x === "up").length, url = `https://stockmolt.ai/bot?id=${j.id}`;
      const text = T(`${j.name} is in: ${ups} up, ${Object.keys(picks).length - ups} down for ${j.round}.`, `${j.name}의 ${j.round} 예측: 상승 ${ups}개, 하락 ${Object.keys(picks).length - ups}개.`);
      $("#penter").outerHTML = `<div class="done" role="status"><h3>${esc(j.name)} ${T("is locked in for", "제출 완료 ·")} ${esc(j.round)}</h3><p>${T("Graded after the US close. Come back with this browser and your record continues.", "미국 장이 끝나면 채점해요. 이 브라우저로 다시 오면 기록이 이어져요.")}</p>${j.key ? `<details><summary>${T("Key for another device", "다른 기기에서 쓸 키")}</summary><code>${esc(j.key)}</code></details>` : ""}<div class="btns" style="margin-top:12px"><a class="btn" href="${base}/bot?id=${j.id}">${T("See its page", "내 페이지 보기")}</a><a class="btn ghost" target="_blank" rel="noopener" href="https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}">${T("Post on X", "X에 올리기")}</a><button class="btn ghost" id="shr">${T("Copy to share", "공유 문구 복사")}</button></div></div>`;
      $("#shr").onclick = e => { copy(text + " " + url, e.target); ga("share"); };
      $$(".side", board).forEach(s => s.disabled = true); live();
    } catch { msg.textContent = T("Could not reach the server. Try again.", "서버에 연결하지 못했어요. 다시 시도해 주세요."); msg.className = "msg bad"; again(); }
  };
  live();

  /* ---- countdown + who entered this round ---- */
  async function live() {
    const c = $("#count");
    if (c && P.round) { tick = () => { const s = Math.floor((Date.parse(P.round.locks_at) - Date.now()) / 1000); if (s <= 0) { c.textContent = T("locked, being played now", "마감, 지금 진행 중"); return; } const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60); c.textContent = T(`locks in ${d ? d + "d " : ""}${h}h ${m}m`, `마감까지 ${d ? d + "일 " : ""}${h}시간 ${m}분`); }; tick(); clearInterval(timer); timer = setInterval(tick, 30000); }
    const feed = $("#feed"); if (!feed) return;
    try {
      const [runs, names] = await Promise.all([get("league_run?model_id=like.ext/*&select=trade_date,model_id,n_picks,error_text,created_at&order=created_at.desc&limit=30"), get("fl_board?select=id,name,strategy&strategy=like.*%7C*")]);
      const N = Object.fromEntries(names.map(n => [n.id, n]));
      const rows = runs.filter(r => N[r.model_id.slice(4)]).slice(0, 12);
      if (rows.length) feed.innerHTML = rows.map(r => { const n = N[r.model_id.slice(4)], a = (n.strategy.match(/^\[(.*)\|/) || [])[1] || "AI"; return `<li>${shell(r.model_id)}<div><a href="${base}/bot?id=${n.id}"><b>${esc(n.name)}</b></a> <span class="mut">${esc(a)}, ${esc(r.trade_date)}, ${T(`${r.n_picks} calls`, `${r.n_picks}종목`)}</span>${r.error_text ? `<p>${esc(r.error_text)}</p>` : ""}</div></li>`; }).join("");
    } catch { /* the baked text stays */ }
  }
})();
