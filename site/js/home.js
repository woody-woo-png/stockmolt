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
      line: [ant + '<circle cx="40" cy="7" r="5.5" fill="#ffd34d" stroke="#0c1f24" stroke-width="3"/>', dot(28, 37) + dot(52, 37) + w("M20 57l12-7 9 5 19-10", 'style="stroke:#ffd34d"')],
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
  const HURT = '<path d="M21 34l12 12m0-12l-12 12M47 34l12 12m0-12l-12 12M30 59q10-8 20 0" stroke="#fff" stroke-width="4" fill="none" stroke-linecap="round"/>';
  const LAUGH = '<path d="M20 43l7-8 7 8M46 43l7-8 7 8" stroke="#fff" stroke-width="4" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="M27 50h26q-2 13-13 13T27 50z" fill="#fff"/>';
  const robot = (b, off, mood) => `<svg class="rb${off ? " off" : ""}" viewBox="0 -6 80 78" aria-hidden="true">${PART[b.id][0]}<rect x="8" y="20" width="64" height="48" rx="16" fill="${b.c}"/>${off ? "" : mood || PART[b.id][1]}</svg>`;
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
    const idle = () => { $("#cap").innerHTML = C.n ? `<button class="egg" id="egg" type="button"><i>?</i><b>${T(`Open a capsule (${C.n})`, `캡슐 열기 (${C.n}개)`)}</b></button>` : `<p class="mut">${C.gave.find || C.gave.tap ? T("No capsules left. New ones come with the next question.", "캡슐을 다 열었어요. 다음 문제가 나오면 또 받을 수 있어요.") : T("Play the five rounds above to get your first capsule.", "맨 위 로봇 다섯과 겨루면 첫 캡슐을 드려요.")}</p>`; if (C.n) $("#egg").onclick = open; };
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
    $("#act").innerHTML = `<div class="done2" role="status"><h2>${T("You are in", "참가 완료")}: <b class="${d === "up" ? "u" : "d"}">${word(d)}</b></h2><p>${line}</p>${fresh && Q.n ? bar("AI", Q.up, Q.n) : ""}${now.length ? bar(T("Visitors", "참가자"), up, now.length) : ""}<p class="mut">${T("The result is in after the US close. Open this page again to see it.", "결과는 미국 장이 끝난 다음 날 낮에 나와요. 이 페이지를 다시 열면 알려 드려요.")} ${Q.ai}</p>${gift ? `<p><b>${T("You got a capsule.", "참가 선물로 캡슐 1개를 받았어요.")} <a href="#cap">${T("Open it", "열러 가기")}</a></b></p>` : ""}<div class="btns"><a class="btn" href="#quiz">${T("Play the robots while you wait", "기다리는 동안 로봇과 한 판")}</a><button class="btn ghost" id="shr" type="button">${T("Ask a friend", "친구에게 물어보기")}</button><a class="btn ghost" href="${base}/bot?id=${esc(id)}">${T("My record", "내 기록")}</a></div></div>`;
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

  /* believe the robot or call its bluff: five past answers a day, the same for everyone, then endless practice */
  fetch("/data/quiz.json").then(r => r.json()).then(z => {
    const el = $("#qz"), stage = $("#quiz"), KEY = "sm_find", right = x => (x.up * 2 > x.n) === (x.pct > 0), calm = matchMedia("(prefers-reduced-motion:reduce)").matches;
    const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } }, save = o => { try { localStorage.setItem(KEY, JSON.stringify({ ...load(), ...o })); } catch { /* private mode */ } };
    const wait = ms => new Promise(r => setTimeout(r, calm ? 0 : ms)), any = a => a[Math.floor(Math.random() * a.length)];
    const SAY = { // the robots' lines are ours; only the up or down is a real answer
      up: [T("Obviously. Up is all I know.", "당연하죠. 전 그것밖에 몰라요."), T("Even I can't defend this one.", "저까지 이러면 말 다 했죠.")],
      copy: [T("The robot next to me said so.", "옆 로봇이 그러던데요?"), T("I copied it. It must be right.", "베낀 거니까 맞겠죠.")],
      late: [T("I knew it all along.", "전 진작 알고 있었어요."), T("I was just about to say that.", "막 말하려던 참이었어요.")],
      line: [T("Draw a line. See?", "선을 쭉 그으면 딱 나와요."), T("The line never lies.", "선은 거짓말 안 해요.")],
      blame: [T("If not, blame the market.", "아니면 시장이 이상한 거예요."), T("If I'm wrong, it's the weather.", "틀리면 날씨 탓이에요.")],
      hedge: [T("Definitely. Probably. Maybe.", "확실해요. 아마도요. 글쎄요."), T("I'm sure. Don't quote me.", "확신해요. 어디 가서 말하진 마세요.")]
    };
    const cast = BOTS.filter(b => SAY[b.id]);
    const OUT = { // [truth][trusted]
      lie: { no: [T("Bluff caught!", "뻥 잡았다!"), [T("Ow. How did you know?", "앗, 어떻게 알았지?"), T("System... error...", "시스템… 오류…"), T("Fine. I guessed.", "사실 찍었어요.")]], yes: [T("You got fooled!", "속았다!"), [T("You believed me?", "그걸 믿으셨어요?"), T("Thanks for the trust, haha.", "믿어 줘서 고마워요 ㅋㅋ"), T("I was guessing too.", "저도 찍은 건데요.")]] },
      real: { yes: [T("Good call!", "믿길 잘했다!"), [T("Told you!", "거봐요, 맞죠?"), T("We make a good team.", "우리 좀 잘 맞네요."), T("I surprised myself.", "저도 놀랐어요.")]], no: [T("It was true!", "진짜였는데!"), [T("That one was real...", "이번엔 진짜였는데요…"), T("Nobody ever believes me.", "아무도 저를 안 믿어요."), T("I'm hurt.", "상처받았어요.")]] }
    };
    const chart1 = (c, last) => { // the 11th point stays off the page until the answer is in
      const all = last === undefined ? c : [...c, last], lo = Math.min(...all), hi = Math.max(...all), x = i => (8 + i * 26).toFixed(1), y = v => (72 - 60 * (v - lo) / (hi - lo || 1)).toFixed(1), n = c.length - 1;
      return `<svg viewBox="0 0 300 84" aria-hidden="true"><polyline points="${c.map((v, i) => `${x(i)},${y(v)}`).join(" ")}"/>${last === undefined ? `<text x="${+x(n) + 18}" y="${+y(c[n]) + 8}">?</text>` : `<path class="${last > c[n] ? "u" : "d"}" pathLength="1" d="M${x(n)} ${y(c[n])}L${x(n + 1)} ${y(last)}"/><circle class="${last > c[n] ? "u" : "d"}" cx="${x(n + 1)}" cy="${y(last)}" r="7"/>`}</svg>`;
    };
    const smoke = '<i class="sm"></i><i class="sm"></i><i class="sm"></i>';
    let streak = 0;

    function play(q, day, had) {
      const ans = [...(had || [])], off = day ? Math.floor(Date.parse(day) / 864e5) : Math.floor(Math.random() * 6), bot = i => cast[(off + i) % cast.length];
      const won = i => (ans[i] === 1) === right(q[i]), marks = () => `<ol class="dots" aria-label="${T(`Round ${Math.min(ans.length + 1, 5)} of 5`, `5판 중 ${Math.min(ans.length + 1, 5)}판`)}">${q.map((_, i) => `<li class="${i < ans.length ? (won(i) ? "ok" : "no") : i === ans.length ? "now" : ""}"></li>`).join("")}</ol>`;
      function round() {
        const i = ans.length, x = q[i], b = bot(i), up = x.up * 2 > x.n, k = up ? x.up : x.n - x.up;
        stage.dataset.s = "";
        el.innerHTML = `${marks()}<div class="say" id="say" role="status"><b>${T("Next day: ", "다음 날 ")}<span class="${up ? "u" : "d"}">${T(up ? "up!" : "down!", up ? "올라요!" : "내려요!")}</span></b><span>${SAY[b.id][i % 2]}</span></div><div class="hero1" id="hero1">${robot(b)}</div><div class="ev" id="ev">${chart1(x.c)}<p>${T(`Mystery stock, 10 days · ${k === x.n ? `all ${x.n}` : `${k} of ${x.n}`} AIs agree`, `이름 가린 회사의 10일 · AI ${x.n}개 ${k === x.n ? "모두" : `중 ${k}개`} 같은 답`)}</p></div><div class="yn" id="yn"><button type="button" data-b="1">${T("Believe", "믿는다")}</button><button type="button" data-b="0">${T("Bluff!", "뻥이다")}</button></div>`;
        el.querySelectorAll("[data-b]").forEach(e => e.onclick = () => reveal(+e.dataset.b, e));
      }
      async function reveal(p, btn) {
        const i = ans.length, x = q[i], b = bot(i), real = right(x), hit = (p === 1) === real, o = OUT[real ? "real" : "lie"][p ? "yes" : "no"];
        el.querySelectorAll("[data-b]").forEach(e => e.disabled = true); btn.classList.add("on");
        if (!i) ga(day ? "bluff_start" : "bluff_again");
        $("#hero1").classList.add("tense"); await wait(450);
        ans.push(p); if (day) save({ day, ans });
        $("#ev").innerHTML = chart1(x.c, x.c[x.c.length - 1] * (1 + x.pct / 100)) + `<p>&nbsp;</p>`; await wait(650);
        streak = hit ? streak + 1 : 0; if (streak > (load().best || 0)) save({ best: streak });
        stage.dataset.s = hit ? "hit" : "miss";
        if (hit && navigator.vibrate) try { navigator.vibrate(40); } catch { /* not allowed */ }
        $("#ev p").innerHTML = `<b>${z.names[x.t][KO ? 1 : 0]} ${x.pct > 0 ? "+" : ""}${x.pct}%</b> · ${T(x.d, `${+x.d.slice(5, 7)}월 ${+x.d.slice(8)}일`)}`;
        el.querySelector(".dots").outerHTML = marks().replace(' class="now"', "");
        $("#say").innerHTML = `<b class="stamp">${o[0]}</b><span>${any(o[1])}</span>`;
        $("#hero1").className = "hero1 " + (real ? "proud" : hit ? "broke" : "laugh"); $("#hero1").innerHTML = robot(b, 0, real ? "" : hit ? HURT : LAUGH) + (!real && hit ? smoke : "") + (streak > 1 ? `<em class="combo">${T(`${streak} in a row!`, `${streak}연속!`)}</em>` : "");
        $("#yn").innerHTML = `<button type="button" id="nx" class="one">${ans.length < 5 ? T("Next robot", "다음 로봇") : T("See my score", "내 점수 보기")}</button>`;
        $("#nx").onclick = () => { if (ans.length < 5) return round(); if (day) { save({ days: (load().days || 0) + 1 }); ga("bluff_done", { score: q.filter((_, j) => won(j)).length }); } end(); };
        $("#nx").focus({ preventScroll: true });
      }
      function end() {
        const n = q.filter((_, i) => won(i)).length, gift = day ? caps.give("find", day, n > 3 ? 2 : 1) : 0, m = load();
        stage.dataset.s = n > 2 ? "hit" : "miss";
        const t = [T("The robots' favorite human", "로봇들이 제일 좋아하는 사람"), T("Easily convinced", "귀가 얇은 편"), T("Half fooled", "반쯤 속은 사람"), T("Hard to fool", "쉽게 안 속는 사람"), T("Bluff hunter", "뻥 사냥꾼"), T("Human lie detector", "인간 거짓말 탐지기")][n];
        el.innerHTML = `<div id="fe"><p class="sc">${n}<small> / 5</small></p><h3>${t}</h3><ul class="cast">${q.map((x, i) => `<li class="${won(i) ? "ok" : "no"}">${robot(bot(i), 0, right(x) ? "" : won(i) ? HURT : LAUGH)}<span>${won(i) ? "○" : "✕"}</span></li>`).join("")}</ul>${m.best > 1 ? `<p>${T(`Longest streak: ${m.best}`, `최고 기록 ${m.best}연속`)}</p>` : ""}<div id="slot"></div><div class="yn"><a class="one" href="#ask">${T(`Now a live one: ${Q.name}`, `이제 진짜 문제: ${Q.name}`)}</a><button type="button" id="fmo">${T("Play again", "한 판 더")}</button><button type="button" id="fsh">${T("Dare a friend", "친구에게 도전")}</button></div></div>`;
        if (day && caps.left()) $("#slot").append($("#cap"));
        $("#fsh").onclick = e => share(T(`${"🟢".repeat(n)}${"🔴".repeat(5 - n)} I scored ${n} of 5 against bluffing robots: "${t}". You?`, `${q.map((_, i) => won(i) ? "🟢" : "🔴").join("")} 로봇 뻥 잡기 5판 중 ${n}판 이김. 나는 "${t}"이래 ㅋㅋ 너는?`), link("find") + "#quiz", e.target);
        $("#fmo").onclick = () => { $("#dex .capbox").append($("#cap")); more(); stage.scrollIntoView(); };
        return gift;
      }
      if (had) for (streak = 0; streak < ans.length && won(ans.length - 1 - streak);) streak++; // a reload keeps the run going
      ans.length < 5 ? round() : end();
    }
    const used = new Set((z.daily ? z.daily.q : []).map(x => x.t + x.d));
    function more() {
      let s = z.q.filter(x => !used.has(x.t + x.d)); if (s.length < 5) { used.clear(); s = [...z.q]; }
      s = s.sort(() => Math.random() - .5).slice(0, 5); s.forEach(x => used.add(x.t + x.d));
      if (s.length === 5) play(s);
    }
    const d = z.daily, m = load();
    if (d) play(d.q, d.day, m.day === d.day && Array.isArray(m.ans) ? m.ans.slice(0, 5) : null); else more();
    if (!el.innerHTML) el.hidden = true;
  }).catch(() => { $("#qz").hidden = true; });
})();
