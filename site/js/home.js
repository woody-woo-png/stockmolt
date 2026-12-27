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
  const cap = c => `<figcaption>${T(`Last 10 trading days. Latest price $${c[c.length - 1].toLocaleString("en-US")}`, `최근 10일 가격 흐름 · 마지막 가격 ${c[c.length - 1].toLocaleString("en-US")}달러`)}</figcaption>`;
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
    $("#pl").innerHTML = all.slice(0, 10).map(p => `<li>${shell(p.model_id)}<div><a href="${base}/bot?id=${p.id}"><b>${esc(p.name)}</b></a> <span class="mut">${p.human ? T("person", "사람") : T("AI", "AI")} · ${W(p.trade_date)} · </span><b class="${p.direction === "up" ? "u" : "d"}">${word(p.direction)}</b>${p.correct === null ? "" : p.correct ? T(" · right", " · 맞힘") : T(" · wrong", " · 틀림")}${p.why ? `<p>${esc(p.why)}</p>` : ""}</div></li>`).join("");
  }

  const bar = (label, up, n) => `<div class="vs"><span>${label}</span><div class="bar"><i class="up" style="flex:${up}">${up ? `${word("up")} ${up}` : ""}</i><i class="down" style="flex:${n - up}">${n - up ? `${word("down")} ${n - up}` : ""}</i></div></div>`;
  function done(d, id, all) {
    const now = all.filter(p => p.trade_date === R.date), up = now.filter(p => p.direction === "up").length;
    const major = Q.up * 2 > Q.n ? "up" : "down", said = fresh && Q.n && Q.up * 2 !== Q.n;
    const line = !said ? T("The AIs have not answered yet. You went first.", "AI들은 아직 답하기 전이에요. 먼저 찍으셨어요.") : major === d ? T("Most AIs agree with you.", "AI 다수와 같은 편이에요.") : T("You are against the AIs.", "AI 다수와 반대로 가셨네요!");
    $("#act").innerHTML = `<div class="done2" role="status"><h2>${T("You are in", "참가 완료")}: <b class="${d === "up" ? "u" : "d"}">${word(d)}</b></h2><p>${line}</p>${fresh && Q.n ? bar("AI", Q.up, Q.n) : ""}${now.length ? bar(T("Visitors", "참가자"), up, now.length) : ""}<p class="mut">${T("The result is in after the US close. Open this page again to see it.", "결과는 미국 장이 끝난 다음 날 낮에 나와요. 이 페이지를 다시 열면 알려 드려요.")} ${Q.ai}</p><div class="btns"><button class="btn" id="shr" type="button">${T("Ask a friend", "친구에게 물어보기")}</button><a class="btn ghost" href="${base}/bot?id=${esc(id)}">${T("My record", "내 기록")}</a></div></div>`;
    $("#shr").onclick = e => share(T(`I said ${Q.name} goes ${d} on ${W(R.date)}. You?`, `${Q.name} 주가, ${W(R.date)}에 나는 '${word(d)}'에 걸었어. 너는?`), link("share"), e.target);
  }

  /* the open round may be newer than the one baked into the page */
  async function roll() {
    if (Date.now() < Date.parse(R.locks_at)) return true;
    const n = await (await fetch(`${API}/functions/v1/play`, { headers: { apikey: ANON } })).json();
    if (!n.ok) throw 0;
    if (n.round !== R.date) { R = { date: n.round, locks_at: n.locks_at }; fresh = false; $("#qh").innerHTML = T(`Will ${Q.name} go up<br>or down on ${W(R.date)}?`, `${Q.name} 주가, ${W(R.date)}에<br>오를까, 내릴까?`); const w = $(".when"); if (w) w.textContent = T("The AIs answer after today's close. Go first.", "AI들은 오늘 장이 끝난 뒤 답해요. 먼저 찍어 보세요."); return false; }
    return true;
  }

  const send = async b => (await fetch(`${API}/functions/v1/play`, { method: "POST", headers: { "Content-Type": "application/json", apikey: ANON }, body: JSON.stringify(b) })).json();
  const bs = [...document.querySelectorAll("[data-d]")];
  const hint = [...document.querySelectorAll("#ask p, #ask .mut, #ask .when")].find(el => KO ? el.textContent.includes("누르면 AI의 답이 보여요.") : /(?:tap|click|pick).*AI/i.test(el.textContent));
  const guide = [...document.querySelectorAll("h2, h3, summary")].reverse().find(el => !el.closest("#ask") && /(?:내 AI|나의 AI|AI 참가|your AI|my AI|bring an AI)/i.test(el.textContent));
  if (hint && guide) {
    if (!guide.id) guide.id = "join-ai";
    const a = document.createElement("a");
    a.href = `#${guide.id}`;
    a.textContent = T("Let my AI join too", "내 AI도 참가시키기");
    hint.after(a);
  }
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

  /* five past questions, scored at once */
  fetch("/data/quiz.json").then(r => r.json()).then(z => {
    if (z.q.length < 5) return;
    $("#quiz").hidden = false;
    const el = $("#qz"), start = () => {
      const q = [...z.q].sort(() => Math.random() - .5).slice(0, 5); let i = 0, a = 0, b = 0; ga("quiz_start");
      const ask = () => {
        const x = q[i], nm = z.names[x.t][KO ? 1 : 0];
        el.innerHTML = `<div class="card"><p class="mut">${i + 1} / 5</p><h3>${T(`${nm}: up or down the next day?`, `${nm}, 다음 날 올랐을까 내렸을까?`)}</h3><figure>${chart(x.c)}</figure><div class="big small"><button type="button" class="up">${T("Up", "올랐다")}</button><button type="button" class="down">${T("Down", "내렸다")}</button></div></div>`;
        el.querySelectorAll(".big button").forEach(k => k.onclick = () => {
          const mine = k.classList.contains("up"), real = x.pct > 0, ai = x.up * 2 > x.n; if (mine === real) a++; if (ai === real) b++; i++;
          el.querySelector(".big").outerHTML = `<div class="res" role="status"><p><b>${mine === real ? T("Right!", "맞았어요!") : T("Wrong.", "틀렸어요.")}</b> ${T(`It went ${real ? "up" : "down"} ${Math.abs(x.pct)}% on ${x.d}.`, `${+x.d.slice(5, 7)}월 ${+x.d.slice(8)}일에 ${Math.abs(x.pct)}% ${real ? "올랐어요" : "내렸어요"}.`)} ${ai === real ? T("Most AIs were right.", "AI 다수는 맞혔어요.") : T("Most AIs were wrong.", "AI 다수는 틀렸어요.")}</p><button class="btn" type="button">${i < 5 ? T("Next", "다음 문제") : T("See my score", "점수 보기")}</button></div>`;
          const nx = el.querySelector(".res .btn"); nx.onclick = () => i < 5 ? ask() : end(); nx.focus({ preventScroll: true });
        });
      };
      const end = () => {
        ga("quiz_done", { me: a, ai: b });
        el.innerHTML = `<div class="card end"><p class="score"><span>${T("You", "나")} <b>${a}</b></span><span>AI <b>${b}</b></span></p><h3>${a > b ? T("You beat the AIs!", "AI를 이겼어요!") : a === b ? T("A draw.", "비겼어요!") : T("The AIs won.", "AI가 이겼어요.")}</h3><div class="btns"><button class="btn" id="qs" type="button">${T("Challenge a friend", "친구에게 도전장 보내기")}</button><button class="btn ghost" id="qr" type="button">${T("Play again", "다시 하기")}</button></div></div>`;
        $("#qs").onclick = e => share(T(`Stock quiz against AI: me ${a}, AI ${b}. Your turn.`, `주가 맞히기 5문제, 나 ${a}개 AI ${b}개 맞혔어. 너는 몇 개?`), link("quiz") + "#quiz", e.target);
        $("#qr").onclick = start;
      };
      ask();
    };
    $("#qzgo").onclick = start;
    if (location.hash === "#quiz") $("#quiz").scrollIntoView();
  }).catch(() => {});
})();
