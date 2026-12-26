/* Fleet war screen: map, battles, panels. Rules live in fleet-core.js */
(async () => {
  const F = window.Fleet, $ = s => document.querySelector(s), cv = $("#cv"), c = cv.getContext("2d"), panel = $("#panel"), modal = $("#modal");
  const COL = ["#4fd1ff", "#ff6b57", "#b78bff", "#8fd94a"], GRAY = "#8593ad", SIDE = ["나", "GPT", "Qwen", "Nemotron"], col = s => s < 0 ? GRAY : COL[s];
  const SHIP = { f: "전투기", b: "폭격함", c: "전함" }, PLANET = ["내 본거지", "베가", "시리우스", "알타이르", "GPT 본거지", "Nemotron 본거지", "리겔", "데네브", "카펠라", "안타레스", "폴라리스", "Qwen 본거지", "중앙 성문"];
  const SV = "sm_fleet", save = () => { try { localStorage.setItem(SV, JSON.stringify({ v: 1, g, qi, seen, phase })); } catch { /* private mode */ } };
  const load = () => { try { const s = JSON.parse(localStorage.getItem(SV)); return s && s.v === 1 && s.g && !s.g.over ? s : null; } catch { return null; } };
  const calm = matchMedia("(prefers-reduced-motion:reduce)").matches, wait = ms => new Promise(r => setTimeout(r, ms));
  let D, g, qi = -1, seen = [], phase = "intro", sel = -1, tgt = -1, busy = true, W, H, map, fx = [], battle = null, T = 0;
  try { D = await (await fetch("/data/fleet.json")).json(); if (!D.q.length) throw 0; } catch { modal.hidden = false; modal.innerHTML = `<div class="card"><h2>문제를 불러오지 못했어요</h2><p>잠시 후 새로고침해 주세요.</p></div>`; return; }

  /* ---- sound ---- */
  let ac, mute = false; try { mute = localStorage.getItem("sm_fleet_mute") === "1"; } catch { /* ok */ }
  const snd = (f0, f1, d, type = "sawtooth", v = .04) => { if (mute) return; try { ac ||= new AudioContext(); const o = ac.createOscillator(), a = ac.createGain(), t = ac.currentTime; o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + d); a.gain.setValueAtTime(v, t); a.gain.exponentialRampToValueAtTime(.0001, t + d); o.connect(a).connect(ac.destination); o.start(); o.stop(t + d); } catch { /* no audio */ } };
  const sbtn = () => $("#snd").textContent = mute ? "소리 끔" : "소리 켬"; sbtn();
  $("#snd").onclick = () => { mute = !mute; try { localStorage.setItem("sm_fleet_mute", mute ? "1" : "0"); } catch { /* ok */ } sbtn(); };

  const F3 = !calm && window.Fleet3D ? window.Fleet3D($("#gl")) : null; // no 3D support: the flat battle below is used

  /* ---- pictures made once ---- */
  const hash = (x, y, s) => { let h = x * 374761393 + y * 668265263 + s * 1442695040; h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
  const noise = (x, y, s) => { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, k = t => t * t * (3 - 2 * t), a = hash(i, j, s), b = hash(i + 1, j, s), d = hash(i, j + 1, s), e = hash(i + 1, j + 1, s); return (a + (b - a) * k(u)) * (1 - k(v)) + (d + (e - d) * k(u)) * k(v); };
  const fbm = (x, y, s) => { let a = 0, w = .5; for (let i = 0; i < 5; i++) { a += w * noise(x, y, s + i); x *= 2.03; y *= 2.03; w /= 2; } return a; };
  const mk = (w, h) => Object.assign(document.createElement("canvas"), { width: w, height: h });
  const PAL = [[[20, 60, 120], [60, 140, 90], [230, 240, 250]], [[120, 70, 40], [210, 160, 100], [250, 225, 180]], [[50, 90, 130], [140, 190, 220], [240, 250, 255]], [[90, 40, 60], [200, 100, 90], [250, 190, 140]], [[70, 20, 20], [200, 70, 40], [255, 190, 90]], [[30, 60, 30], [110, 160, 60], [220, 235, 150]], [[60, 60, 75], [130, 130, 150], [210, 210, 225]], [[25, 80, 90], [70, 170, 170], [210, 250, 240]], [[90, 70, 30], [190, 150, 70], [250, 230, 170]], [[60, 40, 100], [130, 100, 180], [220, 200, 250]], [[30, 50, 90], [80, 120, 180], [200, 220, 250]], [[50, 25, 90], [140, 80, 200], [235, 200, 255]], [[120, 80, 20], [240, 170, 60], [255, 245, 200]]];
  const ball = (i, R = 72) => { const k = mk(R * 2, R * 2), x = k.getContext("2d"), im = x.createImageData(R * 2, R * 2), P = PAL[i], gas = [1, 3, 8, 12].includes(i);
    for (let py = 0; py < R * 2; py++) for (let px = 0; px < R * 2; px++) { const u = (px - R + .5) / R, v = (py - R + .5) / R, r = u * u + v * v, o = (py * R * 2 + px) * 4; if (r > 1) continue; const z = Math.sqrt(1 - r), lon = Math.atan2(u, z), lat = Math.asin(v); let n = gas ? fbm(lon * .8 + i, lat * 7 + fbm(lon * 3, lat * 3, i) * 1.3, i * 7) : fbm(lon * 2.4 + 9, lat * 2.4 + 9, i * 7); n = Math.min(1, Math.max(0, (n - .25) * 2)); const m = n < .5 ? [P[0], P[1], n * 2] : [P[1], P[2], n * 2 - 1], L = Math.max(.07, Math.min(1.15, (-u * .6 - v * .55 + z * .62) * 1.25)); for (let q = 0; q < 3; q++) im.data[o + q] = (m[0][q] + (m[1][q] - m[0][q]) * m[2]) * L + 26 * Math.pow(1 - z, 3); im.data[o + 3] = Math.min(255, (1 - Math.sqrt(r)) * R * 255); }
    x.putImageData(im, 0, 0); return k; };
  const BALL = F.POS.map((_, i) => ball(i));
  const poly = (x, p) => { x.beginPath(); p.forEach((q, i) => i ? x.lineTo(q[0], q[1]) : x.moveTo(q[0], q[1])); x.closePath(); }, mir = p => [...p, ...[...p].reverse().map(q => [-q[0], q[1]])];
  const HULL = { f: [mir([[0, -44], [6, -14], [34, 22], [32, 30], [10, 22], [8, 32]])], b: [mir([[0, -36], [12, -26], [15, 4], [40, 0], [42, 26], [16, 24], [12, 36]]), [[28, -14], [36, -14], [37, 30], [27, 30]], [[-28, -14], [-36, -14], [-37, 30], [-27, 30]]], c: [mir([[0, -48], [9, -40], [13, -12], [24, 0], [25, 28], [15, 32], [13, 46]]), mir([[0, -26], [6, -20], [7, 26], [0, 30]])] };
  const sprite = (t, s) => { const k = mk(108, 108), x = k.getContext("2d"); x.translate(54, 54); x.lineJoin = "round";
    for (const e of t === "f" ? [[0, 32, 7]] : t === "b" ? [[-7, 36, 6], [7, 36, 6]] : [[-9, 46, 6], [0, 46, 7], [9, 46, 6]]) { const G = x.createRadialGradient(e[0], e[1], 0, e[0], e[1], e[2] * 2.2); G.addColorStop(0, "#fff"); G.addColorStop(.3, col(s)); G.addColorStop(1, "transparent"); x.fillStyle = G; x.fillRect(-54, -54, 108, 108); }
    HULL[t].forEach((p, i) => { poly(x, p); const G = x.createLinearGradient(-34, -30, 34, 30); G.addColorStop(0, i ? "#f3f6fb" : "#dfe6f0"); G.addColorStop(.5, i ? "#a9b4c6" : "#8793a8"); G.addColorStop(1, "#3c465a"); x.fillStyle = G; x.fill(); x.lineWidth = 1.6; x.strokeStyle = "#141a28"; x.stroke(); });
    x.fillStyle = col(s); if (t === "f") { poly(x, [[14, 8], [31, 24], [22, 22], [9, 10]]); x.fill(); poly(x, [[-14, 8], [-31, 24], [-22, 22], [-9, 10]]); x.fill(); } else if (t === "b") { x.fillRect(29, 4, 7, 9); x.fillRect(-36, 4, 7, 9); x.fillRect(-10, 10, 20, 5); } else { x.fillRect(15, 6, 8, 14); x.fillRect(-23, 6, 8, 14); x.fillRect(-7, -34, 14, 4); }
    x.fillStyle = "#c9f1ff"; x.beginPath(); x.ellipse(0, t === "c" ? -8 : -12, 3, t === "f" ? 9 : 5, 0, 0, 7); x.fill();
    x.fillStyle = "#ffe9a8"; if (t === "c") for (let y = -4; y < 24; y += 6) { x.fillRect(-4, y, 2, 2); x.fillRect(2, y, 2, 2); } return k; };
  const SPR = Object.fromEntries(F.TYPES.map(t => [t, [-1, 0, 1, 2, 3].map(s => sprite(t, s))])), spr = (t, s) => SPR[t][s + 1];
  let sky;
  function resize() {
    const dp = Math.min(2, devicePixelRatio || 1); W = innerWidth; H = innerHeight; cv.width = W * dp; cv.height = H * dp; c.setTransform(dp, 0, 0, dp, 0, 0);
    const w = Math.ceil(W / 5), h = Math.ceil(H / 5), n = mk(w, h), x = n.getContext("2d"), im = x.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let i = 0; i < w; i++) { const a = fbm(i / 34, y / 34, 3), b = fbm(i / 26 + 40, y / 26, 9), k = Math.max(0, a - .42) * 2.1, q = Math.max(0, b - .45) * 2, o = (y * w + i) * 4; im.data[o] = 5 + q * 105 + k * 20; im.data[o + 1] = 7 + k * 62 + q * 18; im.data[o + 2] = 16 + k * 125 + q * 85; im.data[o + 3] = 255; }
    x.putImageData(im, 0, 0); sky = mk(W, H); const s = sky.getContext("2d"); s.imageSmoothingQuality = "high"; s.drawImage(n, 0, 0, W, H);
    for (let i = 0; i < W * H / 900; i++) { const r = hash(i, 1, 5), z = r > .97 ? 1.7 : r > .8 ? 1.1 : .6; s.globalAlpha = .25 + hash(i, 2, 5) * .75; s.fillStyle = ["#fff", "#cfe3ff", "#ffe8cf"][i % 3]; s.beginPath(); s.arc(hash(i, 3, 5) * W, hash(i, 4, 5) * H, z, 0, 7); s.fill(); }
    layout();
  }
  function layout() { const wide = W >= 900 || (W > H && H < 520), b = wide ? 24 : Math.max(216, panel.hidden ? 0 : panel.offsetHeight), t = 104; map = { x: 0, y: t, w: wide ? W - (W >= 900 ? 420 : 330) : W, h: H - t - b, wide }; }
  const at = i => { const [x, y] = F.POS[i], m = map; if (!m.wide) return { x: m.x + 14 + x * (m.w - 28), y: m.y + 2 + y * (m.h - 26) }; const w = Math.min(m.w - 60, m.h * 1.6); return { x: m.x + (m.w - w) / 2 + x * w, y: m.y + y * (m.h - 30) }; };
  const rad = i => Math.min(map.w, map.h * 1.1) * (F.HOMES.includes(i) ? .062 : i === 12 ? .056 : .043);
  const alpha = (h, a) => h + Math.round(a * 255).toString(16).padStart(2, "0");

  /* ---- drawing ---- */
  function drawMap() {
    c.drawImage(sky, 0, 0, W, H);
    for (const n of g.nodes) if (n.own >= 0) { const p = at(n.i), r = rad(n.i) * 3.6, G = c.createRadialGradient(p.x, p.y, 0, p.x, p.y, r); G.addColorStop(0, alpha(col(n.own), .38)); G.addColorStop(1, alpha(col(n.own), 0)); c.fillStyle = G; c.fillRect(p.x - r, p.y - r, r * 2, r * 2); }
    c.lineWidth = 1.5;
    for (const [a, b] of F.LINKS) { const p = at(a), q = at(b), s = g.nodes[a].own, on = s >= 0 && s === g.nodes[b].own; c.strokeStyle = on ? alpha(col(s), .75) : "#ffffff30"; c.setLineDash(on ? [] : [3, 6]); c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(q.x, q.y); c.stroke(); }
    c.setLineDash([]);
    for (const n of g.nodes) {
      const p = at(n.i), r = rad(n.i), can = !busy && phase === "act", hot = can && sel >= 0 && F.ADJ[sel].includes(n.i), mine = can && sel < 0 && n.own === 0;
      c.drawImage(BALL[n.i], p.x - r, p.y - r, r * 2, r * 2);
      c.lineWidth = n.home >= 0 ? 3 : 2; c.strokeStyle = n.own < 0 ? "#ffffff38" : col(n.own); c.beginPath(); c.arc(p.x, p.y, r + 3.5, 0, 7); c.stroke();
      if (n.i === sel || n.i === tgt) { c.lineWidth = 3; c.strokeStyle = n.i === tgt ? "#ff5b47" : "#fff"; c.setLineDash([r * .7, r * .5]); c.lineDashOffset = -T * 22; c.beginPath(); c.arc(p.x, p.y, r + 9, 0, 7); c.stroke(); c.setLineDash([]); c.lineDashOffset = 0; }
      else if (hot || mine) { const k = (Math.sin(T * 4) + 1) / 2; c.lineWidth = 2.5; c.strokeStyle = alpha(hot && n.own !== 0 ? "#ffd166" : "#ffffff", .35 + k * .6); c.beginPath(); c.arc(p.x, p.y, r + 7 + k * 5, 0, 7); c.stroke(); }
      const t = Math.round((F.sum(n.s) + n.wall) / 10), risk = n.own === 0 && F.ADJ[n.i].some(i => g.nodes[i].own > 0 && F.sum(g.nodes[i].s) > F.sum(n.s) + n.wall);
      c.font = "800 13px 'Pretendard Variable',Pretendard,sans-serif"; c.textAlign = "center"; const wd = c.measureText(t).width + 14, y = p.y + r + 9; c.fillStyle = risk ? "#c22b1b" : "#050a18e0"; c.beginPath(); c.roundRect(p.x - wd / 2, y, wd, 18, 9); c.fill(); c.lineWidth = 1; c.strokeStyle = alpha(col(n.own), .8); c.stroke(); c.fillStyle = "#fff"; c.fillText(t, p.x, y + 13.5);
      const k = Math.min(4, Math.ceil(F.count(n.s) / 3)); for (let i = 0; i < k; i++) { const a = T * .5 + i * 6.283 / k + n.i, z = r + 13; c.save(); c.translate(p.x + Math.cos(a) * z, p.y + Math.sin(a) * z * .8); c.rotate(a + Math.PI); c.drawImage(spr("f", n.own), -6, -6, 12, 12); c.restore(); }
    }
    fx = fx.filter(f => (f.t += f.dt / f.d) < 1 || (f.end?.(), false)); for (const f of fx) f.draw(Math.min(1, f.t));
  }
  const addFx = (d, draw) => new Promise(end => fx.push({ t: 0, d: calm ? .05 : d, dt: 0, draw, end }));
  const fly = (a, b, s, k) => addFx(.55, t => { const p = at(a), q = at(b), an = Math.atan2(q.y - p.y, q.x - p.x) + Math.PI / 2, e = t * t * (3 - 2 * t); for (let i = 0; i < Math.min(9, k); i++) { const o = (i % 3 - 1) * 11, v = Math.floor(i / 3) * 13, x = p.x + (q.x - p.x) * e + Math.cos(an) * o - Math.sin(an) * -v * -1, y = p.y + (q.y - p.y) * e + Math.sin(an) * o + Math.cos(an) * v; c.save(); c.translate(x, y); c.rotate(an); c.drawImage(spr("f", s), -10, -10, 20, 20); c.restore(); } });
  const boom = (i, color) => addFx(.6, t => { const p = at(i), r = rad(i); c.strokeStyle = alpha(color, 1 - t); c.lineWidth = 5 * (1 - t) + .5; c.beginPath(); c.arc(p.x, p.y, r + t * 46, 0, 7); c.stroke(); c.fillStyle = alpha("#ffffff", (1 - t) * .5); c.beginPath(); c.arc(p.x, p.y, r * (1 + t * .4), 0, 7); c.fill(); });

  async function battle3d(r) {
    const mine = r.s === 0, foe = mine ? r.was : r.s, me = mine ? r.a0 : r.d0, he = mine ? r.d0 : r.a0, won = mine ? r.win : !r.win, name = foe < 0 ? "해적" : SIDE[foe], tot = (s, w) => F.sum(s) + w, w1 = mine ? 0 : r.w0, w2 = mine ? r.w0 : 0, m0 = tot(me, w1), f0 = tot(he, w2);
    $("#top").hidden = $("#sides").hidden = panel.hidden = true; $("#bt").hidden = false; $("#kills").innerHTML = ""; $("#cap").style.color = ""; $("#cap").textContent = mine ? `${PLANET[r.to]} 공격` : `${name} 함대 습격! ${PLANET[r.to]} 방어`;
    for (const [i, s, n] of [[0, 0, "내 함대"], [1, foe, `${name} 함대`]]) { $("#hn" + i).textContent = n; $("#hp" + i).style.width = "100%"; $("#hp" + i).parentElement.style.setProperty("--c", col(s)); }
    setTimeout(() => { if (!$("#cap").dataset.end) $("#cap").textContent = ""; }, 2100); snd(60, 420, 1.1, "sawtooth", .05);
    await F3.battle({ mine: me, foe: he, mk: mine ? "a" : "d", fk: mine ? "d" : "a", log: r.log, mineColor: col(0), foeColor: foe < 0 ? "#ffb35c" : col(foe), planet: r.to, attack: mine, wall: r.w0 }, {
      open: skip => $("#skip").onclick = skip,
      hp: n => { const a = n[mine ? "a" : "d"], z = n[mine ? "d" : "a"]; $("#hp0").style.width = tot(a, mine ? 0 : n.w) / m0 * 100 + "%"; $("#hp1").style.width = tot(z, mine ? n.w : 0) / f0 * 100 + "%"; },
      kill: (theirs, what) => { const l = document.createElement("li"); l.textContent = `${theirs ? "적" : "아군"} ${what} 격침`; l.style.color = theirs ? "#9fe6ff" : "#ff9d8a"; $("#kills").prepend(l); while ($("#kills").children.length > 6) $("#kills").lastChild.remove(); snd(150, 35, .45, "square", .05); },
      shot: k => { if (Math.random() < .5) snd([1100, 420, 260][k], [260, 90, 70][k], [.09, .22, .32][k], "sawtooth", [.012, .02, .03][k]); },
      tags: t => $("#tags").innerHTML = t.filter(x => x.ok).map(x => `<div style="left:${x.x}px;top:${x.y}px;width:${x.z}px;height:${x.z}px"><span>${x.name}</span></div>`).join(""),
      end: () => { $("#cap").dataset.end = 1; $("#cap").textContent = mine ? won ? `승리! ${PLANET[r.to]} 점령` : "패배. 함대를 잃었어요" : won ? "막아냈어요!" : `${PLANET[r.to]} 빼앗겼어요`; $("#cap").style.color = won ? "#ffd166" : "#ff8a7a"; won ? snd(420, 840, .35, "triangle", .07) : snd(260, 90, .5, "triangle", .07); } });
    delete $("#cap").dataset.end; $("#cap").textContent = ""; $("#bt").hidden = true; $("#top").hidden = $("#sides").hidden = panel.hidden = false;
  }

  /* flat battle for devices without 3D: I am always at the bottom */
  function showBattle(r) {
    if (F3) return battle3d(r);
    return new Promise(res => {
      const mine = r.s === 0, me = mine ? r.a0 : r.d0, foe = mine ? r.d0 : r.a0, mk1 = (s, side, low) => { const out = [], cap = { f: 16, b: 9, c: 6 }; let y = 0; const w = map.wide ? 620 : W - 40; for (const t of ["f", "b", "c"]) { const n = Math.min(cap[t], s[t]), z = { f: 30, b: 42, c: 60 }[t], per = Math.max(1, Math.floor(w / (z + 10))); for (let i = 0; i < n; i++) { const row = Math.floor(i / per), inRow = Math.min(per, n - row * per); out.push({ t, z, side, k: i, n, x: W / 2 + (i % per - (inRow - 1) / 2) * (z + 10), y: y + row * (z + 4), low, ph: Math.random() * 6, on: 1 }); } if (n) y += Math.ceil(n / per) * (z + 4) + 4; } return out; };
      const key = mine ? ["a", "d"] : ["d", "a"], dur = calm ? .4 : Math.min(4.6, 2.2 + r.log.length * .12);
      battle = { r, mine, me: mk1(me, 0, 1), foe: mk1(foe, mine ? r.was : r.s, 0), m0: me, f0: foe, key, t: 0, dur, shots: [], sparks: [], res, wall: r.w0, won: mine ? r.win : !r.win };
      $("#cap").textContent = mine ? `${PLANET[r.to]} 공격!` : `${SIDE[r.s]} 함대가 쳐들어왔어요!`; $("#top").hidden = $("#sides").hidden = panel.hidden = true;
    });
  }
  function drawBattle(dt) {
    const b = battle; b.t += dt; const k = Math.min(1, Math.max(0, (b.t - .7) / b.dur)), L = b.r.log, now = k <= 0 ? null : L[Math.min(L.length - 1, Math.floor(k * L.length))], enter = Math.min(1, b.t / .7), e = 1 - (1 - enter) ** 3;
    c.drawImage(sky, 0, 0, W, H); c.fillStyle = "#02040c66"; c.fillRect(0, 0, W, H);
    const R = Math.min(W, H) * .62, pl = BALL[b.r.to]; c.save(); if (b.mine) c.drawImage(pl, W / 2 - R, -R * 1.35, R * 2, R * 2); else c.drawImage(pl, W / 2 - R, H - R * .65, R * 2, R * 2); c.restore();
    const place = s => { s.sx = s.x + Math.sin(b.t * 1.3 + s.ph) * 5; const off = (1 - e) * 260; s.sy = s.low ? H * .585 + s.y + off + Math.cos(b.t * 1.7 + s.ph) * 4 : H * .415 - s.y - off + Math.cos(b.t * 1.7 + s.ph) * 4; };
    const live = (arr, k0, s0) => arr.forEach(s => { place(s); if (!now) return; const rem = now[k0][s.t] / s0[s.t], on = s.k < Math.ceil(rem * s.n - 1e-6); if (s.on && !on) { for (let i = 0; i < 16; i++) { const a = Math.random() * 6.28, v = 30 + Math.random() * 120; b.sparks.push({ x: s.sx, y: s.sy, vx: Math.cos(a) * v, vy: Math.sin(a) * v, l: .5 + Math.random() * .5, z: 1.5 + Math.random() * 3 }); } b.sparks.push({ x: s.sx, y: s.sy, vx: 0, vy: 0, l: .45, z: s.z, big: 1 }); snd(170, 40, .3, "square", .045); } s.on = on; });
    live(b.me, b.key[0], b.m0); live(b.foe, b.key[1], b.f0); if (now) b.wall = now.w;
    const A = b.me.filter(s => s.on), Z = b.foe.filter(s => s.on), gun = { sx: W / 2, sy: b.mine ? H * .1 : H * .93, z: 30, side: b.r.was }, p1 = !b.mine && b.wall ? [...A, gun] : A, p2 = b.mine && b.wall ? [...Z, gun] : Z;
    if (k > 0 && k < 1) for (const [x, y] of [[p1, p2], [p2, p1]]) if (x.length && y.length && Math.random() < Math.min(.85, .15 + x.length * .06)) { const s = x[Math.random() * x.length | 0], q = y[Math.random() * y.length | 0]; b.shots.push({ s, q, l: .16, z: s.t === "c" || s === gun ? 4 : s.t === "b" ? 3 : 1.8 }); if (Math.random() < .35) snd(900 + Math.random() * 500, 180, .11, "sawtooth", .018); }
    for (const s of [...b.foe, ...b.me]) if (s.on) { c.save(); c.translate(s.sx, s.sy); if (!s.low) c.rotate(Math.PI); c.drawImage(spr(s.t, s.side), -s.z / 2, -s.z / 2, s.z, s.z); c.restore(); }
    c.globalCompositeOperation = "lighter"; c.lineCap = "round";
    b.shots = b.shots.filter(s => (s.l -= dt) > 0); for (const s of b.shots) { const a = s.l / .16; c.strokeStyle = alpha(col(s.s.side), a * .55); c.lineWidth = s.z * 2.6; c.beginPath(); c.moveTo(s.s.sx, s.s.sy); c.lineTo(s.q.sx, s.q.sy); c.stroke(); c.strokeStyle = alpha("#ffffff", a); c.lineWidth = s.z * .7; c.stroke(); }
    b.sparks = b.sparks.filter(s => (s.l -= dt) > 0); for (const s of b.sparks) { s.x += s.vx * dt; s.y += s.vy * dt; const r = s.big ? s.z * (1.5 - s.l) : s.z, a = Math.min(1, s.l * 2), G = c.createRadialGradient(s.x, s.y, 0, s.x, s.y, r * 1.6); G.addColorStop(0, alpha("#fff2c0", a)); G.addColorStop(.4, alpha("#ff8a2b", a * .8)); G.addColorStop(1, "#ff3b0000"); c.fillStyle = G; c.fillRect(s.x - r * 2, s.y - r * 2, r * 4, r * 4); }
    c.globalCompositeOperation = "source-over"; c.lineCap = "butt";
    if (b.t > .9 && k < 1) $("#cap").textContent = "";
    if (k >= 1 && !b.said) { b.said = 1; $("#cap").textContent = b.mine ? b.won ? `승리! ${PLANET[b.r.to]} 점령` : "패배… 함대를 잃었어요" : b.won ? "막아냈어요!" : `${PLANET[b.r.to]} 빼앗겼어요`; $("#cap").style.color = b.won ? "#ffd166" : "#ff8a7a"; b.won ? (snd(420, 840, .35, "triangle", .07)) : snd(260, 90, .5, "triangle", .07); }
    if (b.t > .7 + b.dur + (calm ? .3 : 1.25)) { const f = b.res; battle = null; $("#cap").textContent = ""; $("#cap").style.color = ""; $("#top").hidden = $("#sides").hidden = panel.hidden = false; f(); }
  }
  let lt = performance.now(); function frame(n) { const dt = Math.min(.05, (n - lt) / 1000); lt = n; T += dt; if (g && map && $("#gl").hidden) { if (battle) drawBattle(dt); else { fx.forEach(f => f.dt = dt); drawMap(); } } requestAnimationFrame(frame); }

  /* ---- panels ---- */
  let tt; const toast = m => { const t = $("#toast"); t.textContent = m; t.hidden = false; clearTimeout(tt); tt = setTimeout(() => t.hidden = true, 2600); };
  const small = (t, s) => { const k = mk(108, 108); k.getContext("2d").drawImage(spr(t, s), 0, 0); return k; };
  function hud() { $("#day").innerHTML = `${g.turn}일째 <small>/ ${g.cfg.turns}일</small>`; $("#money").textContent = `보급 ${g.sides[0].money}`; $("#sides").innerHTML = SIDE.map((n, i) => { const k = F.owned(g, i).length; return `<div class="sd ${k ? "" : "out"}" style="--c:${COL[i]}"><span>${n}</span><b>${k}</b></div>`; }).join(""); }
  const line = s => F.TYPES.filter(t => s[t]).map(t => `${SHIP[t]} ${s[t]}`).join(", ") || "함선 없음";
  function draw() {
    hud(); if (phase !== "act" || modal.hidden === false) return; panel.hidden = false; const me = g.sides[0];
    if (sel < 0) {
      const U = [["atk", "무기", "공격력 +15%"], ["def", "방어막", "체력 +15%"], ["eco", "채굴", "행성마다 +2"]];
      panel.innerHTML = `<h2>${me.money >= 10 ? "반짝이는 내 행성을 누르세요" : "공격할 행성이 있으면 내 행성을 누르세요"}</h2><p>숫자는 지키는 힘이에요. 낮은 곳을 노리고, <b style="color:#ff8a7a">빨간 숫자</b>인 내 행성은 지키세요.</p><div class="row3">${U.map(([k, n, d]) => { const p = F.upCost(g, 0, k); return `<button class="buy" data-up="${k}" ${!p || p > me.money ? "disabled" : ""}><span>${n} ${me[k] + 1}단계</span><br><small>${d}</small><br><b>${p || "최고"}</b></button>`; }).join("")}</div><div class="acts">${liveOpen() ? `<button class="btn" id="real">실전 문제 +30</button>` : ""}<button class="btn go" id="end">하루 마치기</button></div>`;
      panel.querySelectorAll("[data-up]").forEach(b => b.onclick = () => { if (busy) return; if (F.upgrade(g, 0, b.dataset.up)) { snd(500, 1000, .2, "triangle", .06); save(); draw(); } }); $("#end").onclick = endDay; if ($("#real")) $("#real").onclick = real;
    } else {
      const n = g.nodes[sel], x = F.ready(n), e = tgt >= 0 ? g.nodes[tgt] : null, best = e && e.own !== 0 ? F.bestCounter(e.s) : null; let ch = null; if (best) ch = F.count(x) ? F.chance(g, 0, x, tgt) : 0;
      const tired = F.count(n.tired) ? ` (${F.count(n.tired)}척은 내일 출격 가능)` : "";
      panel.innerHTML = `${best ? `<h2>${PLANET[tgt]} 공격, 이길 확률 ${Math.round(ch * 100)}%</h2><div class="odds"><i style="width:${ch * 100}%;background:${ch > .7 ? "#8fd94a" : ch > .4 ? "#ffd166" : "#ff5b47"}"></i></div><p>적: ${line(e.s)}, 포대 ${e.wall}. ${F.count(e.s) ? `<b style="color:var(--gold)">${SHIP[best]}</b>이 잘 통해요.`.replace("전투기</b>이", "전투기</b>가") : ""}</p>` : e ? `<h2>${PLANET[tgt]}로 함대 옮기기</h2><p>옮긴 함대는 내일부터 다시 움직여요.</p>` : `<h2>${PLANET[sel]}: ${line(n.s)}${tired}</h2><p>함선을 사고, 노랗게 빛나는 옆 행성을 누르면 공격해요.</p>`}
<div class="row3">${F.TYPES.map(t => `<button class="buy ${t === best ? "good" : ""}" data-b="${t}" ${me.money < F.COST[t] ? "disabled" : ""}><span class="i"></span>${SHIP[t]} <small>${x[t]}척</small><br><b>${F.COST[t]}</b></button>`).join("")}</div>
<div class="acts"><button class="btn" id="back">취소</button>${e ? `<button class="btn" id="half" ${F.count(x) > 1 ? "" : "disabled"}>절반만</button><button class="btn ${best ? "war" : "go"}" id="all" ${F.count(x) ? "" : "disabled"}>${best ? "전부 출격" : "전부 이동"}</button>` : ""}</div>`;
      panel.querySelectorAll("[data-b]").forEach(b => { b.querySelector(".i").append(small(b.dataset.b, 0)); const buy = () => { if (busy || sel < 0) return; if (F.build(g, 0, sel, b.dataset.b)) { snd(300, 620, .09, "triangle", .05); save(); draw(); } }; b.onclick = buy; });
      $("#back").onclick = () => { if (tgt >= 0) tgt = -1; else sel = -1; draw(); }; if (e) { $("#all").onclick = () => go(x); $("#half").onclick = () => go(Object.fromEntries(F.TYPES.map(t => [t, Math.floor(x[t] / 2) + (t === F.TYPES.find(u => x[u] % 2) && !F.TYPES.some(u => x[u] > 1) ? 1 : 0)]))); }
    }
    layout();
  }
  cv.addEventListener("pointerdown", e => {
    if (busy || phase !== "act" || !modal.hidden) return; let b = -1, bd = 34; for (const n of g.nodes) { const p = at(n.i), d = Math.hypot(p.x - e.clientX, p.y - e.clientY); if (d < bd) { bd = d; b = n.i; } }
    if (b < 0) { sel = tgt = -1; return draw(); } const n = g.nodes[b];
    if (sel >= 0 && b !== sel && F.ADJ[sel].includes(b)) tgt = b;
    else if (n.own === 0) { sel = b; tgt = -1; }
    else { const near = F.ADJ[b].filter(i => g.nodes[i].own === 0).sort((i, j) => F.sum(F.ready(g.nodes[j])) - F.sum(F.ready(g.nodes[i])))[0]; if (near === undefined) return toast(`${PLANET[b]}: 내 행성과 선으로 이어진 곳만 공격할 수 있어요.`); sel = near; tgt = b; }
    snd(700, 900, .05, "sine", .03); draw();
  });
  async function go(ships) { if (busy || sel < 0 || tgt < 0) return; busy = true; const a = sel, b = tgt; const r = F.send(g, a, b, ships); save(); await play(r); sel = g.nodes[b].own === 0 ? b : g.nodes[a].own === 0 ? a : -1; tgt = -1; if (sel >= 0 && !F.count(F.ready(g.nodes[sel])) && g.sides[0].money < 10) sel = -1; busy = false; if (g.over) return finish(); draw(); }
  async function play(r) { if (!r) return; await fly(r.from, r.to, r.s, r.move ? 4 : F.count(r.a0)); if (r.move) return; if (r.s === 0 || r.was === 0) await showBattle(r); else snd(200, 60, .25, "square", .02); boom(r.to, r.win ? col(r.s) : "#ffffff"); if (r.loot && r.s === 0) toast(`본거지 점령! 보급 +${g.cfg.loot}`); }
  async function endDay() {
    if (busy) return; busy = true; sel = tgt = -1; phase = "foe"; panel.innerHTML = `<h2>적들이 움직이는 중…</h2><p>지도를 지켜보세요.</p>`;
    /* show the enemy moves one by one on a copy of the old map, then switch to the real result */
    const old = JSON.parse(JSON.stringify(g)), ev = F.endTurn(g), real = g; phase = "q"; qi = -1; save(); phase = "foe"; g = old; g.sides = real.sides; hud();
    for (const r of ev) { const u = g.nodes[r.from], v = g.nodes[r.to]; await play(r); if (!r.move) { v.own = r.win ? r.s : r.was; v.s = r.win ? { ...r.a } : { ...r.d }; F.TYPES.forEach(t => u.s[t] = Math.max(0, u.s[t] - r.a0[t])); } hud(); await wait(calm ? 0 : 130); }
    g = real; Object.defineProperty(g, "rnd", { value: Math.random, enumerable: false, configurable: true }); hud(); busy = false; if (g.over) return finish(); ask();
  }

  /* ---- the question ---- */
  const chart = p => { const w = 320, h = 104, lo = Math.min(...p), hi = Math.max(...p), y = v => 14 + (h - 28) * (1 - (v - lo) / (hi - lo || 1)), x = i => 6 + i * (w - 44) / (p.length - 1), n = p.length - 1; return `<svg class="chart" viewBox="0 0 ${w} ${h}" role="img" aria-label="최근 10일 가격"><polyline points="${p.map((v, i) => x(i) + "," + y(v)).join(" ")}"/><circle cx="${x(n)}" cy="${y(p[n])}" r="5"/><text x="${x(n) + 10}" y="${y(p[n]) + 7}">?</text></svg>`; };
  function ask() {
    phase = "q"; if (qi < 0) { let left = D.q.map((_, i) => i).filter(i => !seen.includes(i)); if (!left.length) { seen = []; left = D.q.map((_, i) => i); } qi = left[Math.random() * left.length | 0]; } save(); hud(); panel.hidden = true;
    const q = D.q[qi]; modal.className = ""; modal.hidden = false; modal.innerHTML = `<div class="card"><p>${g.turn}일째 보급 문제</p><h2>${q.n} 주가, 다음 날 올랐을까 내렸을까?</h2>${chart(q.c)}<p>실제로 있었던 날의 10일치 가격이에요. 맞히면 보급 +${g.cfg.right + Math.min(g.sides[0].streak, g.cfg.streakMax) * g.cfg.streak}</p><div class="ans"><button class="up" type="button">▲ 올랐다</button><button class="dn" type="button">▼ 내렸다</button></div></div>`;
    const ans = up => { if (phase !== "q") return; const real = q.p > 0, r = [up === real, ...q.m.map(m => !!m === real)], pay = F.payday(g, r); seen.push(qi); qi = -1; phase = "act"; save(); hud(); snd(r[0] ? 520 : 240, r[0] ? 1040 : 120, .3, "triangle", .07);
      modal.innerHTML = `<div class="card"><h2 style="color:${r[0] ? "var(--gold)" : "#ff8a7a"}">${r[0] ? "맞혔어요!" : "틀렸어요"}</h2><p>${+q.d.slice(5, 7)}월 ${+q.d.slice(8)}일, ${q.n} 주가는 ${Math.abs(q.p)}% ${real ? "올랐어요" : "내렸어요"}.</p><ul class="pay">${SIDE.map((n, i) => F.owned(g, i).length ? `<li style="--c:${COL[i]}"><i></i><span>${n}</span><span>${r[i] ? "맞힘" : "틀림"}</span><b>+${pay[i].base + pay[i].bonus}</b></li>` : "").join("")}</ul><p>상대는 실제 AI가 그날 진짜로 낸 답이에요.</p><button class="btn go" type="button" id="ok">함대 지휘하기</button></div>`; $("#ok").onclick = () => { modal.hidden = true; busy = false; draw(); }; $("#ok").focus({ preventScroll: true }); };
    $(".ans .up").onclick = () => ans(true); $(".ans .dn").onclick = () => ans(false);
  }

  /* ---- today's real question: the same entry as the front page ---- */
  const API = "https://oyatbvqpilvbhqpiafwp.supabase.co/", KEY = "sb_publishable_8-tR6LbXU-l0qdgFmYnH-A_WxSuuBi0", HD = { apikey: KEY, "Content-Type": "application/json" };
  const ids = () => { try { return JSON.parse(localStorage.getItem("sm_play")) || []; } catch { return []; } }, bank = () => { try { return JSON.parse(localStorage.getItem("sm_fleet_real")) || {}; } catch { return {}; } }, setBank = o => { try { localStorage.setItem("sm_fleet_real", JSON.stringify(o)); } catch { /* ok */ } };
  const liveOpen = () => Date.now() < Date.parse(D.live.locks) && !bank()[D.live.date];
  const wd = d => "일월화수목금토"[new Date(d + "T12:00:00Z").getUTCDay()] + "요일";
  function real() {
    if (busy) return; const L = D.live; modal.hidden = false; modal.innerHTML = `<div class="card"><p>아직 아무도 답을 모르는 진짜 문제</p><h2>${L.n} 주가, ${wd(L.date)}에 오를까, 내릴까?</h2>${chart(L.c)}<p>참가하면 바로 보급 +30, 맞히면 다음에 왔을 때 +100. 스톡몰트 첫 화면 문제에도 함께 참가돼요.</p><div class="ans"><button class="up" type="button">▲ 오른다</button><button class="dn" type="button">▼ 내린다</button></div><p id="rm" role="alert"></p><button class="btn" type="button" id="no">나중에</button></div>`; $("#no").onclick = () => { modal.hidden = true; draw(); };
    const f = async up => { const bs = modal.querySelectorAll("button"); bs.forEach(b => b.disabled = true); try { const who = ids().filter(x => x.ai === "Human").pop(), body = { round: L.date, picks: { [L.t]: up ? "up" : "down" }, via: "tap", ai: "Human", from: "fleet" }; let j, name; const post = b => fetch(API + "functions/v1/play", { method: "POST", headers: HD, body: JSON.stringify(b) }).then(r => r.json()); if (who) j = await post({ ...body, key: who.key }); if (!who || /key is not valid/.test(j.error)) for (let i = 0; i < 4; i++) { name = `함장 ${1000 + Math.random() * 9000 | 0}`; j = await post({ ...body, name }); if (j.key) try { localStorage.setItem("sm_play", JSON.stringify([...ids().filter(x => x !== who), { id: j.id, key: j.key, name, ai: "Human" }])); } catch { /* ok */ } if (j.ok || !/taken/.test(j.error)) break; }
        if (!j.ok && !/already answered/.test(j.error)) throw 0; setBank({ ...bank(), [L.date]: { id: j.id || who?.id, paid: 0 } }); g.sides[0].money += 30; save(); modal.hidden = true; toast("참가 완료! 보급 +30. 결과는 다음 날 낮에 나와요."); draw(); } catch { $("#rm").textContent = "전송이 안 됐어요. 다시 눌러 주세요."; bs.forEach(b => b.disabled = false); } };
    modal.querySelector(".up").onclick = () => f(true); modal.querySelector(".dn").onclick = () => f(false);
  }
  async function reward() { const b = bank(); for (const [d, x] of Object.entries(b)) if (!x.paid && x.id) try { const r = await (await fetch(`${API}rest/v1/league_pick?model_id=eq.ext/${x.id}&ticker=eq.${D.live.t}&trade_date=eq.${d}&select=correct`, { headers: { apikey: KEY } })).json(); if (r[0] && r[0].correct !== null) { x.paid = 1; setBank(b); if (r[0].correct) { g.sides[0].money += 100; save(); hud(); toast(`${wd(d)} 실전 문제를 맞혔어요! 보급 +100`); } else toast(`${wd(d)} 실전 문제는 아쉽게 틀렸어요.`); } } catch { /* next time */ } }

  /* ---- start and end ---- */
  const HOW = `<ul class="how"><li><b>1</b><span>주가 문제를 맞히면 <strong>보급</strong>이 많이 들어와요.</span></li><li><b>2</b><span>보급으로 <strong>함선과 무기</strong>를 사요.</span></li><li><b>3</b><span>옆 행성을 공격해 뺏어요. ${F.CFG.turns}일 뒤 <strong>행성이 가장 많으면 승리!</strong></span></li></ul>`;
  const fresh = () => { g = F.create(); qi = -1; sel = tgt = -1; phase = "q"; busy = true; };
  function intro() { const s = load(); if (!g) g = F.create(); hud(); panel.hidden = true; F3?.idle(COL[0]); modal.className = "title"; modal.hidden = false; modal.innerHTML = `<div class="card"><h1>주가 함대전</h1><p>AI 함대 셋과 은하를 다투세요. 약 10분</p>${HOW}<button class="btn go" id="new" type="button">${s ? "새로 시작" : "출격하기"}</button>${s ? `<button class="btn go" id="cont" type="button">이어서 하기 (${s.g.turn}일째)</button>` : ""}<p style="font-size:13.5px">재미로 하는 게임이에요. 실제 돈은 쓰지 않아요.</p></div>`;
    $("#new").onclick = () => { F3?.stop(); if (s) seen = s.seen || []; fresh(); ask(); reward(); }; if (s) $("#cont").onclick = () => { F3?.stop(); g = s.g; Object.defineProperty(g, "rnd", { value: Math.random, enumerable: false, configurable: true }); qi = s.qi; seen = s.seen; phase = s.phase; busy = false; if (phase === "act") { modal.className = ""; modal.hidden = true; draw(); } else ask(); reward(); }; }
  $("#help").onclick = () => { if (busy || phase !== "act" || !modal.hidden) return; modal.hidden = false; modal.innerHTML = `<div class="card"><h2>도움말</h2>${HOW}<p style="text-align:left">전투기는 폭격함에, 폭격함은 전함에, 전함은 전투기에 강해요. 화면이 어떤 함선이 좋은지 금색으로 알려 줘요.</p><p style="text-align:left">${g.cfg.calm}일째까지는 적이 빈 행성만 노려요. 그 뒤부터 쳐들어와요.</p><button class="btn go" type="button" id="ok">닫기</button></div>`; $("#ok").onclick = () => { modal.hidden = true; draw(); }; };
  function finish() { phase = "end"; busy = true; panel.hidden = true; hud(); save(); const o = g.over, n = SIDE.map((_, i) => F.owned(g, i).length), S = g.sides[0]; modal.hidden = false;
    modal.innerHTML = `<div class="card"><h1 style="color:${o.win ? "var(--gold)" : "#ff8a7a"}">${o.win ? "은하를 차지했어요!" : o.tie ? "아깝다, 공동 1위!" : "이번엔 졌어요"}</h1><p>${o.why === "all" ? "적 함대를 모두 물리쳤어요." : o.why === "lost" ? "마지막 행성까지 빼앗겼어요." : `${g.cfg.turns}일이 지났어요.`}</p><ul class="pay">${SIDE.map((x, i) => `<li style="--c:${COL[i]}"><i></i><span>${x}</span><span>문제 ${g.sides[i].asked}개 중 ${g.sides[i].right}개</span><b>행성 ${n[i]}</b></li>`).join("")}</ul><button class="btn go" id="again" type="button">한 판 더</button><button class="btn" id="shr" type="button">친구에게 자랑하기</button></div>`;
    $("#again").onclick = () => { fresh(); ask(); }; $("#shr").onclick = async e => { const t = `주가 함대전: 주가 문제 ${S.asked}개 중 ${S.right}개 맞히고 행성 ${n[0]}개 ${o.win ? "차지, AI 함대 셋을 이겼어!" : "점령. AI한테 졌어."} 너는?\nhttps://stockmolt.ai/fleet?from=share`; if (navigator.share && matchMedia("(pointer:coarse)").matches) { try { await navigator.share({ text: t }); return; } catch (x) { if (x.name === "AbortError") return; } } try { await navigator.clipboard.writeText(t); e.target.textContent = "복사했어요"; } catch { window.prompt("복사해서 보내세요", t); } }; }
  addEventListener("resize", resize); resize(); intro(); requestAnimationFrame(frame);
  if (/[?&]test/.test(location.search)) window.__fl = { get g() { return g; }, at, F3, get s() { return { phase, busy, sel, tgt, battle: !!battle }; }, D };
})();
