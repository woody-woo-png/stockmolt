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

  const bar = (label, up, n) => `<div class="vs"><span>${label}</span><div class="bar"><i class="up" style="flex:${up}">${up ? `${word("up")} ${up}` : ""}</i><i class="down" style="flex:${n - up}">${n - up ? `${word("down")} ${n - up}` : ""}</i></div></div>`;
  function done(d, id, all) {
    const now = all.filter(p => p.trade_date === R.date), up = now.filter(p => p.direction === "up").length;
    const major = Q.up * 2 > Q.n ? "up" : "down", said = fresh && Q.n && Q.up * 2 !== Q.n;
    const line = !said ? T("The AIs have not answered yet. You went first.", "AI들은 아직 답하기 전이에요. 먼저 찍으셨어요.") : major === d ? T("Most AIs agree with you.", "AI 다수와 같은 편이에요.") : T("You are against the AIs.", "AI 다수와 반대로 가셨네요!");
    $("#act").innerHTML = `<div class="done2" role="status"><h2>${T("You are in", "참가 완료")}: <b class="${d === "up" ? "u" : "d"}">${word(d)}</b></h2><p>${line}</p>${fresh && Q.n ? bar("AI", Q.up, Q.n) : ""}${now.length ? bar(T("Visitors", "참가자"), up, now.length) : ""}<p class="mut">${T("The result is in after the US close. Open this page again to see it.", "결과는 미국 장이 끝난 다음 날 낮에 나와요. 이 페이지를 다시 열면 알려 드려요.")} ${Q.ai}</p><div class="btns"><a class="btn" href="#quiz">${T("Now catch the AIs' 2 mistakes", "기다리는 동안 AI 오답 찾기")}</a><button class="btn ghost" id="shr" type="button">${T("Ask a friend", "친구에게 물어보기")}</button><a class="btn ghost" href="${base}/bot?id=${esc(id)}">${T("My record", "내 기록")}</a></div></div>`;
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
        const n = pick.filter(i => !right(q[i])).length, m = load();
        mood(n === 2 ? "lost" : n ? "worry" : "smug", say.end[n]);
        const h = [T("The AIs fooled you", "AI에게 속았어요"), T("You caught one", "하나 잡았어요"), T("You caught both!", "둘 다 잡았어요!")][n];
        $("#fe").innerHTML = `<h3>${h}</h3><p class="mut">${n === 2 ? T("Blind guessing gets both only 1 time in 10.", "찍어서 둘 다 맞힐 확률은 10번에 1번이에요.") : T("Two new mistakes to find every trading day.", "미국 장이 열리는 날마다 새 문제가 나와요.")}${day && m.days ? " " + T(`You: ${m.days} played, both caught ${m.both || 0}.`, `지금까지 ${m.days}번 도전, 둘 다 잡은 건 ${m.both || 0}번.`) : ""}</p><div class="btns">${day ? `<button class="btn" id="fsh" type="button">${T("Dare a friend", "친구에게 도전장 보내기")}</button>` : ""}<button class="btn${day ? " ghost" : ""}" id="fmo" type="button">${T("Another five", "한 판 더")}</button></div>`;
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
