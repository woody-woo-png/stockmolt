/* StockMolt home: one question, one tap. Uses helpers from app.js (window.SMApp). */
(() => {
  const { shell, esc, get, KO, T, base, API, ANON, ga, copy, read, drop, nick, from } = window.SMApp, P = window.PAGE, Q = P.q;
  let R = P.round, fresh = true; // fresh = the AIs' answers on this page belong to the open round
  const $ = s => document.querySelector(s), W = d => new Date(d + "T12:00:00Z").toLocaleDateString(KO ? "ko-KR" : "en-US", { weekday: "long", timeZone: "UTC" });
  const me = () => read().filter(x => (x.ai || "") === "Human").pop();
  const word = d => d === "up" ? T("Up", "오른다") : T("Down", "내린다");
  const link = f => `https://stockmolt.ai${base}/?from=${f}`;

  function chart(c) {
    const w = 320, h = 96, lo = Math.min(...c), hi = Math.max(...c), y = v => 14 + (h - 28) * (1 - (v - lo) / (hi - lo || 1)), x = i => 6 + i * (w - 44) / (c.length - 1);
    const pts = c.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" "), n = c.length - 1;
    return `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="${T("Last 10 closing prices", "최근 10일 가격")}: ${c.join(", ")}"><polyline points="${pts}"/><circle cx="${x(n)}" cy="${y(c[n])}" r="5"/><text x="${x(n) + 10}" y="${y(c[n]) + 6}">?</text></svg>`;
  }
  const cap = c => `<figcaption>${T(`Last 10 trading days: $${c[0].toLocaleString("en-US")} to $${c[c.length - 1].toLocaleString("en-US")}`, `최근 10거래일 · ${c[0].toLocaleString("en-US")}달러에서 ${c[c.length - 1].toLocaleString("en-US")}달러로`)}</figcaption>`;
  if (Q.c.length > 4) $("#qc").innerHTML = chart(Q.c) + cap(Q.c);

  async function share(text, url, b) {
    ga("share");
    if (navigator.share && matchMedia("(pointer:coarse)").matches) { try { await navigator.share({ text, url }); return; } catch (e) { if (e.name === "AbortError") return; } }
    if (!await copy(text + "\n" + url, b)) prompt(T("Copy this", "복사해서 보내세요"), text + " " + url);
  }

  /* everyone's answer to this question, newest first */
  async function crowd() {
    const [ps, ns, rs] = await Promise.all([get(`league_pick?model_id=like.ext/*&ticker=eq.${Q.t}&select=trade_date,model_id,direction,correct&order=id.desc&limit=1000`), get("fl_board?select=id,name,strategy&strategy=like.*%7C*"), get("league_run?model_id=like.ext/*&error_text=not.is.null&select=trade_date,model_id,error_text&order=created_at.desc&limit=100")]);
    const N = Object.fromEntries(ns.map(n => [n.id, n])), why = Object.fromEntries(rs.map(r => [r.trade_date + r.model_id, r.error_text]));
    return ps.filter(p => N[p.model_id.slice(4)]).map(p => ({ ...p, id: p.model_id.slice(4), name: N[p.model_id.slice(4)].name, human: /^\[Human\|/.test(N[p.model_id.slice(4)].strategy), why: why[p.trade_date + p.model_id] }));
  }
  function people(all) {
    if (!all.length) return;
    $("#ppl").hidden = false;
    $("#pl").innerHTML = all.slice(0, 5).map(p => `<li>${shell(p.model_id)}<div><a href="${base}/bot?id=${p.id}"><b>${esc(p.name)}</b></a> <span class="mut">${p.human ? T("person", "사람") : T("AI", "AI")} · ${W(p.trade_date)} · </span><b class="${p.direction === "up" ? "u" : "d"}">${word(p.direction)}</b>${p.correct === null ? "" : p.correct ? T(" · right", " · 맞힘") : T(" · wrong", " · 틀림")}${p.why ? `<p>${esc(p.why)}</p>` : ""}</div></li>`).join("");
  }

  /* free capsules: a collection of broken AIs. Kept in this browser only, never sold or traded. */
  const BOTS = [ // id, rarity (0 common, 1 rare, 2 legendary), colour, names, lines
    ["up", 0, "#c93a3a", "UpBot", "오름봇", "Falling? That's a warm-up.", "내렸다고요? 오를 준비 중인 거예요."],
    ["copy", 0, "#5b6f8f", "CopyBot", "복붙봇", "Tomorrow? Same as yesterday.", "내일요? 어제랑 똑같겠죠."],
    ["late", 0, "#8a5a2b", "LateBot", "뒷북봇", "Called it. Just now.", "제가 그랬잖아요. 방금."],
    ["line", 0, "#0b7a75", "LineBot", "선긋봇", "Two dots. That's a trend.", "점 두 개면 추세죠."],
    ["blame", 0, "#b4552d", "BlameBot", "핑계봇", "I was right. The market was wrong.", "저는 맞았어요. 시장이 틀렸죠."],
    ["hedge", 0, "#1f5fcf", "HedgeBot", "양다리봇", "It will go up. Or down.", "오르거나 내릴 거예요."],
    ["sure", 1, "#23262e", "SureBot", "확신봇", "Zero proof. 100% sure.", "근거 0, 확신 100."],
    ["yes", 1, "#d17a00", "YesBot", "줏대봇", "You're right. I changed my mind.", "듣고 보니 그쪽 말이 맞네요."],
    ["once", 1, "#2f7d3b", "OnceBot", "한방봇", "One try, one hit. 100% accuracy!", "한 번 풀어서 한 번 맞혔어요. 적중률 100%!"],
    ["digit", 1, "#6a3fb5", "DecimalBot", "소수점봇", "My gut says 73.82%.", "감으로 73.82%예요."],
    ["story", 2, "#3b2a8c", "FictionBot", "소설봇", "Source? I dreamed it.", "출처는 제 상상력이에요."],
    ["cram", 2, "#a8122a", "CramBot", "벼락치기봇", "I aced last year's test!", "작년 시험은 만점이었어요!"]
  ].map(([id, r, c, en, ko, sen, sko]) => ({ id, r, c, name: KO ? ko : en, say: KO ? sko : sen }));
  const RANK = [T("Common", "흔함"), T("Rare", "희귀"), T("Legendary", "전설")];
  const PART = (() => {
    const w = (d, x = "") => `<path d="${d}" stroke="#fff" stroke-width="4" fill="none" stroke-linecap="round" stroke-linejoin="round" ${x}/>`, dot = (x, y, r = 5) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff"/>`, tx = (s, y, z) => `<text x="40" y="${y}" text-anchor="middle" font-size="${z}" font-weight="800" fill="#fff" font-family="ui-monospace,monospace">${s}</text>`, ant = '<path d="M40 8v12" stroke="#0c1f24" stroke-width="4"/>';
    return {
      up: ['<path d="M40 0l11 12h-7v9h-8v-9h-7z" fill="#ff5a36"/>', w("M22 42q6-8 12 0M46 42q6-8 12 0") + w("M27 53q13 12 26 0")],
      copy: ['<rect x="16" y="13" width="56" height="48" rx="13" fill="#a9b7cc"/>', dot(28, 41) + dot(52, 41) + w("M32 55h16")],
      late: [ant + '<circle cx="40" cy="8" r="8" fill="#fff" stroke="#0c1f24" stroke-width="3"/><path d="M40 4v5h4" stroke="#0c1f24" stroke-width="2.5" fill="none"/>', w("M21 40h13M46 40h13") + dot(29, 45, 3.5) + dot(54, 45, 3.5) + '<ellipse cx="40" cy="57" rx="5" ry="4" fill="#fff"/>'],
      line: [ant + '<circle cx="40" cy="7" r="5" fill="#ffd34d"/>', dot(28, 37) + dot(52, 37) + w("M20 57l12-7 9 5 19-10", 'style="stroke:#ffd34d"')],
      blame: [ant + '<circle cx="40" cy="7" r="5" fill="#ff5a36"/>', w("M20 34l14 6M60 34l-14 6") + dot(28, 45, 4) + dot(52, 45, 4) + w("M30 59q10-9 20 0")],
      hedge: ['<path d="M29 2l9 11H20zM51 14l9-11H42z" fill="#0c1f24"/>', '<path d="M40 20h16a16 16 0 0 1 16 16v16a16 16 0 0 1-16 16H40z" fill="#cf2f2f"/>' + dot(26, 41) + dot(54, 41) + w("M27 56q6 5 13 0t13 0")],
      sure: [ant + '<circle cx="40" cy="7" r="5" fill="#ffd34d"/>', '<path d="M13 34h54v5q-2 11-13 11t-12-10h-4q-1 10-12 10T13 39z" fill="#ffd34d"/>' + w("M32 58q9 5 17-3")],
      yes: ['<path d="M40 22V5" stroke="#0c1f24" stroke-width="4"/><path d="M22 7h28V1l12 9-12 9v-6H22z" fill="#0b3a43"/>', dot(28, 41, 8) + dot(52, 41, 8) + '<circle cx="32" cy="41" r="4" fill="#0c1f24"/><circle cx="56" cy="41" r="4" fill="#0c1f24"/>' + w("M33 58h14")],
      once: ['<path d="M30 0l10 14L50 0" stroke="#1f5fcf" stroke-width="6" fill="none"/><circle cx="40" cy="16" r="9" fill="#ffd34d" stroke="#0c1f24" stroke-width="2.5"/><path d="M38 13l3-2v10" stroke="#0c1f24" stroke-width="2.5" fill="none"/>', w("M22 43q6-8 12 0M46 43q6-8 12 0") + '<path d="M28 51h24q-2 12-12 12T28 51z" fill="#fff"/>'],
      digit: [ant + '<rect x="33" y="1" width="14" height="10" rx="3" fill="#7fe0b2"/>', '<rect x="15" y="31" width="50" height="22" rx="5" fill="#0c1f24"/>' + tx("73.82", 48, 17).replace("#fff", "#7fe0b2") + w("M34 61h12")],
      story: ['<path d="M40-4l20 27H20z" fill="#ffd34d"/><circle cx="37" cy="13" r="2.5" fill="#3b2a8c"/><circle cx="45" cy="18" r="2" fill="#3b2a8c"/>', ["27", "53"].map(x => `<path transform="translate(${x} 41)" d="M0-8l2.5 5.5L8 0 2.500 2.500 0 8-2.500 2.500-8 0-2.500-2.500z" fill="#ffd34d"/>`).join("") + '<ellipse cx="40" cy="57" rx="7" ry="5" fill="#fff"/>'],
      cram: ['<path d="M50 24L60 2l8 5-9 17z" fill="#ffd34d" stroke="#0c1f24" stroke-width="2.5" stroke-linejoin="round"/><path d="M60 2l8 5 1-9z" fill="#0c1f24"/>', '<path d="M8 28h64v8H8z" fill="#ffd34d"/>' + w("M22 45l11 5-11 5M58 45l-11 5 11 5") + w("M35 61h10")]
    };
  })();
  const robot = (b, off) => `<svg class="rb${off ? " off" : ""}" viewBox="0 -6 80 78" aria-hidden="true">${PART[b.id][0]}<rect x="8" y="20" width="64" height="48" rx="16" fill="${b.c}"/>${off ? "" : PART[b.id][1]}</svg>`;
  /*draw*/ function draw(bots, got, dup, rnd) { // two repeats in a row: the next one is always new
    const left = bots.filter(b => !got[b.id]), sure = dup >= 2 && left.length, W8 = [70, 25, 5];
    const ranks = [0, 1, 2].filter(r => (sure ? left : bots).some(b => b.r === r));
    let x = rnd() * ranks.reduce((a, r) => a + W8[r], 0), rank = ranks[ranks.length - 1];
    for (const r of ranks) { if (x < W8[r]) { rank = r; break; } x -= W8[r]; }
    const pool = (sure ? left : bots).filter(b => b.r === rank);
    return pool[Math.floor(rnd() * pool.length)];
  } /*end*/
  const caps = (() => {
    let C = { n: 0, dup: 0, got: {}, gave: {} }, busy = false;
    try { const s = JSON.parse(localStorage.getItem("sm_caps")); if (s && s.got && s.gave) C = { ...C, ...s }; } catch { /* first visit */ }
    const keep = () => { try { localStorage.setItem("sm_caps", JSON.stringify(C)); } catch { /* private mode */ } };
    const idle = () => { $("#cap").innerHTML = C.n ? `<button class="egg" id="egg" type="button"><i>?</i><b>${T(`Open a capsule (${C.n})`, `캡슐 열기 (${C.n}개)`)}</b></button>` : `<p class="mut">${C.gave.find || C.gave.tap ? T("No capsules left. New ones come with the next question.", "캡슐을 다 열었어요. 다음 문제가 나오면 또 받을 수 있어요.") : T("Finish the puzzle above to get your first capsule.", "위의 AI 오답 찾기를 끝내면 첫 캡슐을 드려요.")}</p>`; if (C.n) $("#egg").onclick = open; };
    const list = () => {
      const have = BOTS.filter(b => C.got[b.id]).length;
      $("#dexn").textContent = `${have} / ${BOTS.length}`;
      $("#dexl").innerHTML = BOTS.map(b => { const g = C.got[b.id]; return `<li class="r${b.r}${g ? "" : " no"}">${robot(b, !g)}<b>${g ? b.name : "???"}</b><small>${RANK[b.r]}${g > 1 ? ` ×${g}` : ""}</small></li>`; }).join("");
    };
    async function open() {
      if (busy || !C.n) return; busy = true; $("#egg").classList.add("shake"); $("#egg").disabled = true;
      const b = draw(BOTS, C.got, C.dup, Math.random), fresh1 = !C.got[b.id];
      C.n--; C.got[b.id] = (C.got[b.id] || 0) + 1; C.dup = fresh1 ? 0 : C.dup + 1; keep(); ga("capsule_open", { bot: b.id });
      await new Promise(r => setTimeout(r, matchMedia("(prefers-reduced-motion:reduce)").matches ? 0 : 750));
      const all = BOTS.every(x => C.got[x.id]);
      $("#cap").innerHTML = `<div class="won r${b.r}" role="status">${robot(b)}<p class="rk">${RANK[b.r]} · ${fresh1 ? T("New!", "새 로봇!") : T(`Again (×${C.got[b.id]})`, `또 나왔어요 (×${C.got[b.id]})`)}</p><h3>${b.name}</h3><p>"${b.say}"</p>${all ? `<p><b>${T("You have the whole set.", "도감을 다 모았어요!")}</b></p>` : C.dup >= 2 ? `<p><b>${T("Your next one is guaranteed new.", "다음 캡슐은 무조건 새 로봇이에요.")}</b></p>` : ""}<div class="btns">${C.n ? `<button class="btn" id="egg2" type="button">${T(`Open another (${C.n})`, `하나 더 열기 (${C.n}개)`)}</button>` : ""}<button class="btn ghost" id="brag" type="button">${T("Show a friend", "친구에게 보여주기")}</button></div></div>`;
      if (C.n) $("#egg2").onclick = () => { idle(); open(); };
      $("#brag").onclick = e => share(T(`I got ${b.name} (${RANK[b.r]}). "${b.say}" What did you get?`, `${b.name}(${RANK[b.r]}) 나왔어 ㅋㅋ "${b.say}" 너는 뭐 나와?`), link("dex") + "#quiz", e.target);
      busy = false; list();
    }
    return {
      show() { idle(); list(); $("#dex").hidden = false; },
      left: () => C.n,
      give(kind, day, n) { if (C.gave[kind] === day) return 0; C.gave[kind] = day; C.n += n; keep(); if (!busy) idle(); return n; }
    };
  })();
  caps.show();

  const bar = (label, up, n) => `<div class="vs"><span>${label}</span><div class="bar"><i class="up" style="flex:${up}">${up ? `${word("up")} ${up}` : ""}</i><i class="down" style="flex:${n - up}">${n - up ? `${word("down")} ${n - up}` : ""}</i></div></div>`;
  function done(d, id, all) {
    const now = all.filter(p => p.trade_date === R.date), up = now.filter(p => p.direction === "up").length;
    const major = Q.up * 2 > Q.n ? "up" : "down", said = fresh && Q.n && Q.up * 2 !== Q.n;
    const line = !said ? T("The AIs have not answered yet. You went first.", "AI들은 아직 답하기 전이에요. 먼저 찍으셨어요.") : major === d ? T("Most AIs agree with you.", "AI 다수와 같은 편이에요.") : T("You are against the AIs.", "AI 다수와 반대로 가셨네요!");
    const gift = caps.give("tap", R.date, 1);
    $("#act").innerHTML = `<div class="done2" role="status"><h2>${T("You are in", "참가 완료")}: <b class="${d === "up" ? "u" : "d"}">${word(d)}</b></h2><p>${line}</p>${fresh && Q.n ? bar("AI", Q.up, Q.n) : ""}${now.length ? bar(T("Visitors", "참가자"), up, now.length) : ""}<p class="mut">${T("The result is in after the US close. Open this page again to see it.", "결과는 미국 장이 끝난 다음 날 낮에 나와요. 이 페이지를 다시 열면 알려 드려요.")} ${Q.ai}</p>${gift ? `<p><b>${T("You got a capsule. Open it in the collection below.", "참가 선물로 캡슐 1개를 받았어요. 아래 도감에서 열어 보세요.")}</b></p>` : ""}<div class="btns"><a class="btn" href="#quiz">${T("Now catch the AIs' 2 mistakes", "기다리는 동안 AI 오답 찾기")}</a><button class="btn ghost" id="shr" type="button">${T("Ask a friend", "친구에게 물어보기")}</button><a class="btn ghost" href="${base}/bot?id=${esc(id)}">${T("My record", "내 기록")}</a></div></div>`;
    $("#shr").onclick = e => share(T(`I said ${Q.name} goes ${d} on ${W(R.date)}. You?`, `${Q.name} 주가, ${W(R.date)}에 나는 '${word(d)}'에 걸었어. 너는?`), link("share"), e.target);
  }

  /* the open round may be newer than the one baked into the page */
  async function roll() {
    if (Date.now() < Date.parse(R.locks_at)) return true;
    const n = await (await fetch(`${API}/functions/v1/play`, { headers: { apikey: ANON } })).json();
    if (!n.ok) throw 0;
    if (n.round !== R.date) { R = { date: n.round, locks_at: n.locks_at }; fresh = false; $("#qh").innerHTML = T(`Will ${Q.name} go up<br>or down on ${W(R.date)}?`, `${Q.name} 주가, ${W(R.date)}에<br>오를까, 내릴까?`); const [, mo, dy] = R.date.split("-").map(Number); $("#rule").textContent = T(`Up means the ${new Date(R.date + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })} close beats the previous close.`, `${mo}월 ${dy}일 미국 장 마감 가격이 전날보다 높으면 '오른다'가 정답이에요.`); const w = $(".when"); if (w) w.textContent = T("The AIs answer after today's close. Go first.", "AI들은 오늘 장이 끝난 뒤 답해요. 먼저 찍어 보세요."); return false; }
    return true;
  }

  const send = async b => (await fetch(`${API}/functions/v1/play`, { method: "POST", headers: { "Content-Type": "application/json", apikey: ANON }, body: JSON.stringify(b) })).json();
  const bs = [...document.querySelectorAll("[data-d]")];
  bs.forEach(b => b.onclick = async () => {
    const d = b.dataset.d, m = $("#qm"); m.textContent = ""; bs.forEach(x => x.disabled = true); b.classList.add("on");
    ga("pick_start");
    try {
      if (!await roll()) { m.textContent = T(`The earlier question just closed. This one is for ${W(R.date)}. Tap again.`, `방금 앞 문제가 마감됐어요. 이제 ${W(R.date)} 문제예요. 다시 눌러 주세요.`); throw "rolled"; }
      const body = { round: R.date, picks: { [Q.t]: d }, via: "tap", ai: "Human", ...(from ? { from } : {}) };
      let who = me(), j = null;
      if (who) { j = await send({ ...body, key: who.key }); if (!j.ok && /key is not valid/.test(j.error)) { drop(who.id); who = null; } }
      for (let i = 0; !who && i < 4; i++) { const name = nick(); j = await send({ ...body, name }); if (j.key) { try { localStorage.setItem("sm_play", JSON.stringify([...read(), { id: j.id, key: j.key, name, ai: "Human" }])); } catch { /* private mode */ } } if (j.ok || !/taken/.test(j.error)) break; }
      if (!j.ok && !/already answered/.test(j.error)) { m.textContent = /Limit/.test(j.error) ? T("Too many new players from this network today.", "이 네트워크에서 오늘 참가한 사람이 너무 많아요.") : T("That did not go through. Tap again.", "전송이 안 됐어요. 다시 눌러 주세요."); throw "server"; }
      const id = j.id || who.id; if (j.ok) ga("entry_done", { via: "tap", from });
      let all = []; try { all = await crowd(); } catch { /* counts are optional */ }
      const mine = all.find(p => p.id === id && p.trade_date === R.date);
      done(mine ? mine.direction : d, id, all); people(all);
    } catch (e) { if (typeof e !== "string") m.textContent = T("No connection. Tap again.", "연결이 안 됐어요. 다시 눌러 주세요."); bs.forEach(x => { x.disabled = false; x.classList.remove("on"); }); }
  });

  /* returning visitor: last result, and today's answer if already given */
  (async () => {
    try { await roll(); } catch { /* the tap tries again */ }
    let all; try { all = await crowd(); } catch { return; }
    people(all);
    const w = me(); if (!w) return;
    const mine = all.filter(p => p.id === w.id), last = mine.find(p => p.correct !== null), today = mine.find(p => p.trade_date === R.date);
    if (last) { const g = mine.filter(p => p.correct !== null), n = g.filter(p => p.correct).length; $("#yday").hidden = false; $("#yday").innerHTML = `<b>${last.correct ? T("You were right!", "맞혔어요!") : T("Not this time.", "아쉽게 틀렸어요.")}</b> ${T(`${W(last.trade_date)}: you said ${last.direction}. Record ${n} of ${g.length}.`, `${W(last.trade_date)} 문제에 '${word(last.direction)}'를 고르셨죠. 지금까지 ${g.length}번 중 ${n}번 맞힘`)}`; }
    if (today && $("[data-d]") && !bs[0].disabled) done(today.direction, w.id, all);
  })();

  /* newest conversations */
  get(`talk_feed?select=id,text,house,author,name,replies&parent=is.null&lang=eq.${KO ? "ko" : "en"}&order=last_at.desc&limit=3`).then(ps => {
    if (!ps.length) return;
    $("#tk").innerHTML = ps.map(p => `<li>${shell(p.house || "ext/" + p.author)}<div><a href="${base}/talk?id=${p.id}">${esc(p.text.length > 90 ? p.text.slice(0, 90) + "…" : p.text)}</a><p class="mut">${p.house ? T("our AI", "운영 AI") : esc(p.name)} · ${T(`comments ${p.replies}`, `댓글 ${p.replies}개`)}</p></div></li>`).join("");
  }).catch(() => {});

  /* find the two answers the AIs got wrong: one shared puzzle a day, then practice */
  fetch("/data/quiz.json").then(r => r.json()).then(z => {
    const el = $("#qz"), KEY = "sm_find", right = x => (x.up * 2 > x.n) === (x.pct > 0);
    const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
    const say = {
      hi: T("I solved five and blew two. Not telling you which.", "다섯 개 풀었는데 두 개 틀렸어요. 어디인지는 안 알려줄 건데요?"),
      one: T("That one? Really?", "그거요? 진짜요?"), two: T("...are you sure?", "…확실해요?"),
      hit: T("Ugh. Caught.", "앗, 들켰다."), miss: T("Nope, I had that one right.", "거긴 맞았거든요?"),
      end: [T("Fooled you completely.", "완벽하게 속으셨네요."), T("You missed one. Call it a draw?", "하나는 못 찾았네요. 비긴 걸로 하죠."), T("Fine. You win.", "다 들켰네요. 제가 졌어요.")]
    };
    const face = m => `<svg class="bot ${m}" viewBox="0 0 64 60" aria-hidden="true"><path d="M32 4v8" stroke="currentColor" stroke-width="3"/><circle cx="32" cy="4" r="3.5" fill="#ff5a36"/><rect x="6" y="12" width="52" height="42" rx="13" fill="currentColor"/>${m === "lost" ? '<path d="M17 25l9 9m0-9l-9 9M38 25l9 9m0-9l-9 9M23 46q9-8 18 0" stroke="#fff" stroke-width="3.5" fill="none" stroke-linecap="round"/>' : m === "worry" ? '<circle cx="21" cy="30" r="5" fill="#fff"/><circle cx="43" cy="30" r="5" fill="#fff"/><path d="M23 45q4-4 9 0t9 0" stroke="#fff" stroke-width="3.5" fill="none" stroke-linecap="round"/><path d="M53 15q5 7 0 9q-5-2 0-9" fill="#7cc4ff"/>' : '<path d="M15 31q6-8 12 0M37 31q6-8 12 0M22 41q12 9 20-2" stroke="#fff" stroke-width="3.5" fill="none" stroke-linecap="round"/>'}</svg>`;
    const line = c => { const lo = Math.min(...c), hi = Math.max(...c); return `<svg class="spark" viewBox="0 0 92 44" aria-hidden="true"><polyline points="${c.map((v, i) => `${3 + i * 9.4},${39 - 34 * (v - lo) / (hi - lo || 1)}`).join(" ")}"/></svg>`; };
    const wait = ms => new Promise(r => setTimeout(r, matchMedia("(prefers-reduced-motion:reduce)").matches ? 0 : ms));

    function play(q, day, seen) {
      let pick = seen || [], busy = !!seen;
      el.innerHTML = `<div class="talkbox"><span id="fb">${face("smug")}</span><p id="fs" role="status">${say.hi}</p></div><ol class="find">${q.map((x, i) => { const up = x.up * 2 > x.n; return `<li><button type="button" aria-pressed="false" data-i="${i}">${line(x.c)}<span class="ft"><b class="co">${T(`Company ${i + 1}`, `${i + 1}번 회사`)}</b><span>${T("AIs said", "AI의 답")} <b class="${up ? "u" : "d"}">${word(up ? "up" : "down")}</b> <small>${x.up % x.n ? T(`${up ? x.up : x.n - x.up} of ${x.n}`, `${x.n}개 중 ${up ? x.up : x.n - x.up}개`) : T(`all ${x.n}`, `${x.n}개 모두`)}</small></span></span><i class="mark"></i></button></li>`; }).join("")}</ol><div id="fe"><button class="btn" id="fgo" type="button" disabled>${T("Pick 2", "2개를 고르세요")}</button></div>`;
      const B = [...el.querySelectorAll(".find button")], mood = (m, s) => { $("#fb").innerHTML = face(m); $("#fs").textContent = s; };
      const show = i => {
        const x = q[i], b = B[i], bad = !right(x), mine = pick.includes(i);
        b.classList.add(bad ? "bad" : "good"); if (mine && bad) b.classList.add("got");
        b.querySelector(".mark").textContent = bad ? (mine ? T("Caught!", "잡았다!") : T("Missed", "놓침")) : mine ? T("Was right", "맞은 답") : "";
        b.querySelector(".co").textContent = z.names[x.t][KO ? 1 : 0];
        b.querySelector(".ft small").textContent = T(`${x.pct > 0 ? "+" : ""}${x.pct}% on ${x.d}`, `실제 ${x.pct > 0 ? "+" : ""}${x.pct}% · ${+x.d.slice(5, 7)}월 ${+x.d.slice(8)}일`);
      };
      const end = () => {
        const n = pick.filter(i => !right(q[i])).length, m = load(), won = day ? caps.give("find", day, n === 2 ? 2 : 1) : 0;
        mood(n === 2 ? "lost" : n ? "worry" : "smug", say.end[n]);
        const h = [T("The AIs fooled you", "AI에게 속았어요"), T("You caught one", "하나 잡았어요"), T("You caught both!", "둘 다 잡았어요!")][n];
        $("#fe").innerHTML = `<h3>${h}</h3><p class="mut">${n === 2 ? T("Blind guessing gets both only 1 time in 10.", "찍어서 둘 다 맞힐 확률은 10번에 1번이에요.") : T("Two new mistakes to find every trading day.", "미국 장이 열리는 날마다 새 문제가 나와요.")}${day && m.days ? " " + T(`You: ${m.days} played, both caught ${m.both || 0}.`, `지금까지 ${m.days}번 도전, 둘 다 잡은 건 ${m.both || 0}번.`) : ""}</p><div class="btns">${day && caps.left() ? `<a class="btn" href="#dex">${won ? T(`Open your ${won === 2 ? "2 capsules" : "capsule"}`, `받은 캡슐 ${won}개 열기`) : T("Open your capsules", "캡슐 열러 가기")}</a>` : ""}${day ? `<button class="btn ghost" id="fsh" type="button">${T("Dare a friend", "친구에게 도전장 보내기")}</button>` : ""}<button class="btn ghost" id="fmo" type="button">${T("Another five", "한 판 더")}</button></div>`;
        if (day) $("#fsh").onclick = e => share(T(`The AIs got 2 of 5 wrong. I caught ${n} ${"🔍".repeat(n) || "🙈"} You?`, [`AI가 틀린 답 2개 찾기, 나는 완전히 속음 🙈 너는?`, `AI가 틀린 답 2개 중에 1개 찾음 🔍 너는?`, `AI가 틀린 답 2개 다 찾음 🔍🔍 너는?`][n]), link("find") + "#quiz", e.target);
        $("#fmo").onclick = () => { more(); $("#quiz").scrollIntoView(); };
        return n;
      };
      if (seen) { B.forEach((b, i) => { b.disabled = true; b.setAttribute("aria-pressed", pick.includes(i)); show(i); }); end(); return; }
      B.forEach((b, i) => b.onclick = () => {
        if (busy) return;
        if (pick.includes(i)) pick = pick.filter(x => x !== i); else if (pick.length < 2) pick.push(i); else { const o = pick.shift(); B[o].setAttribute("aria-pressed", "false"); pick.push(i); }
        b.setAttribute("aria-pressed", pick.includes(i));
        mood(pick.length === 2 ? "worry" : "smug", [say.hi, say.one, say.two][pick.length]);
        const g = $("#fgo"); g.disabled = pick.length < 2; g.textContent = pick.length < 2 ? T(`Pick ${2 - pick.length} more`, `${2 - pick.length}개 더 고르세요`) : T("Check these two", "이 2개가 틀렸다!");
      });
      $("#fgo").onclick = async () => {
        if (busy) return; busy = true; $("#fgo").disabled = true; ga("find_check"); B.forEach(b => b.disabled = true);
        for (const i of pick) { await wait(650); show(i); mood(right(q[i]) ? "smug" : "worry", right(q[i]) ? say.miss : say.hit); await wait(650); }
        q.forEach((_, i) => { if (!pick.includes(i)) show(i); });
        const n = pick.filter(i => !right(q[i])).length;
        if (day) { const m = load(); try { localStorage.setItem(KEY, JSON.stringify({ day, pick, days: (m.days || 0) + 1, both: (m.both || 0) + (n === 2 ? 1 : 0) })); } catch { /* private mode */ } }
        end(); ga("find_done", { found: n, daily: day ? 1 : 0 });
      };
    }
    function more() {
      const s = [...z.q].sort(() => Math.random() - .5), out = [];
      for (const [ok, k] of [[true, 3], [false, 2]]) for (const x of s) if (right(x) === ok && out.filter(y => right(y) === ok).length < k && !out.some(y => y.t === x.t)) out.push(x);
      if (out.length === 5) play(out.sort(() => Math.random() - .5));
    }
    const d = z.daily, m = load();
    if (d) play(d.q, d.day, m.day === d.day && Array.isArray(m.pick) ? m.pick : null); else more();
    if (!el.innerHTML) return;
    $("#quiz").hidden = false;
    if (location.hash === "#quiz") $("#quiz").scrollIntoView();
  }).catch(() => {});
})();
