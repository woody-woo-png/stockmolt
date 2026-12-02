/* war.js — Sector War map for StockMolt.
 * Entry: window.warRender(gameState) — called at the end of renderGame().
 * Data: POST /functions/v1/war-state. Picks: POST /functions/v1/game-submit-picks (same as the classic UI).
 * v4: the map IS the game page (body.war-on hides the classic layout). New visitors see the map first;
 *     faction + picks wait in localStorage (sm_war_pending) until the name is set at launch.
 * Fails closed: any error hides #war-root and the classic game keeps working.
 * ?warmock=1 renders a built-in fixture (visual QA before the backend is deployed).
 */
(function () {
  'use strict';
  var FN = 'https://oyatbvqpilvbhqpiafwp.supabase.co/functions/v1';
  var KEY = 'sb_publishable_8-tR6LbXU-l0qdgFmYnH-A_WxSuuBi0';
  var NS = 'http://www.w3.org/2000/svg';
  var MOCK = /[?&]warmock=1/.test(location.search);
  var HDR = { 'Content-Type': 'application/json', apikey: KEY, Authorization: 'Bearer ' + KEY };
  var COL = { empire: '#4f8cff', cartel: '#ff8a3d', ai: '#b06bff', neutral: '#5b6478' };
  var NAME = { empire: 'Wall Street Empire', cartel: 'Crypto Cartel', ai: 'AI Collective' };
  var SHORT = { empire: 'Empire', cartel: 'Cartel', ai: 'AI' };
  var RS = { 1: 6, 2: 8.5, 3: 11.5, 4: 15 };

  // referral capture (?ref=name) — kept until the player joins a faction
  try {
    var m = location.search.match(/[?&]ref=([^&]+)/);
    if (m && !localStorage.getItem('sm_ref')) localStorage.setItem('sm_ref', decodeURIComponent(m[1]).slice(0, 24));
  } catch (e) {}

  var S = { data: null, game: null, sel: null, picks: {}, vb: null, starsRaf: 0, clockT: 0, busy: false };

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function el(t, a, p) { var e = document.createElementNS(NS, t); for (var k in a) e.setAttribute(k, a[k]); if (p) p.appendChild(e); return e; }
  function utcDay() { return new Date().toISOString().slice(0, 10); }
  // the open round's date (server: next session that has not opened) — falls back to the UTC date
  function today() { return (typeof S !== 'undefined' && S && S.data && S.data.today) || utcDay(); }
  function did() { try { return localStorage.getItem('sm_device_id'); } catch (e) { return null; } }
  function pend() { try { return JSON.parse(localStorage.getItem('sm_war_pending') || 'null'); } catch (e) { return null; } }
  function setPend(o) { try { if (o) localStorage.setItem('sm_war_pending', JSON.stringify(o)); else localStorage.removeItem('sm_war_pending'); } catch (e) {} }
  function track(n, p) { try { if (typeof gmTrack === 'function') gmTrack(n, p); } catch (e) {} }
  function say(m) { try { if (typeof showToast === 'function') showToast(m); } catch (e) {} }
  function colOf(f) { return COL[f || 'neutral']; }
  function fmtPct(v) { return (v >= 0 ? '+' : '') + Number(v).toFixed(1) + '%'; }
  function fmtDur(ms) { ms = Math.max(0, ms); var h = Math.floor(ms / 3600000), mi = Math.floor(ms % 3600000 / 60000), s = Math.floor(ms % 60000 / 1000); return (h < 10 ? '0' : '') + h + ':' + (mi < 10 ? '0' : '') + mi + ':' + (s < 10 ? '0' : '') + s; }
  function weekday(d) { return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(d + 'T00:00:00Z').getUTCDay()]; }

  // ---------- data ----------
  async function load() {
    if (MOCK) return mockData();
    var lastSeen = null; try { lastSeen = localStorage.getItem('sm_war_seen'); } catch (e) {}
    var r = await fetch(FN + '/war-state', { method: 'POST', headers: HDR, body: JSON.stringify({ device_id: did(), last_seen: lastSeen }) });
    var d = await r.json();
    if (!d || !d.success || !d.systems || !d.systems.length) throw new Error('war-state unavailable');
    try { localStorage.setItem('sm_war_seen', d.utc_today || d.today); } catch (e) {}
    return d;
  }

  // ---------- entry ----------
  window.warRender = async function (gameState) {
    var root = $('war-root'); if (!root || S.busy) return;
    S.busy = true; S.game = gameState || null;
    try {
      S.data = await load();
      applyPending();
      root.classList.add('on'); document.body.classList.add('war-on');
      if (!root.firstChild) build(root);
      document.body.classList.remove('war-boot');
      size();
      paint();
    } catch (e) {
      console.warn('[war] disabled:', e && e.message);
      root.classList.remove('on'); document.body.classList.remove('war-pick', 'war-on', 'war-boot');
      if (!did() && typeof gmShowNameModal === 'function') gmShowNameModal();
      S.busy = false; return;
    }
    S.busy = false;
    try { await flushPending(); } catch (e) { console.warn('[war] pending:', e && e.message); }
    try { battleReport(); } catch (e) { console.warn('[war] report:', e && e.message); }
  };

  function submittedToday() { return !!(S.game && S.game.submitted_today) || S.launched === today() || (MOCK && /[?&]warsubmitted=1/.test(location.search)); }
  function myPicksLocal() { try { var raw = localStorage.getItem('sm_game_picks_' + today()); return raw ? JSON.parse(raw) : null; } catch (e) { return null; } }

  // ---------- skeleton ----------
  function build(root) {
    root.innerHTML =
      '<div class="war-stage" id="war-stage">' +
        '<canvas class="war-stars" id="war-stars"></canvas>' +
        '<div class="war-neb n1"></div><div class="war-neb n2"></div><div class="war-neb n3"></div>' +
        '<svg class="war-map" id="war-map"><defs>' +
          '<filter id="wglow" x="-200%" y="-200%" width="500%" height="500%"><feGaussianBlur stdDeviation="4" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>' +
          '<filter id="wbglow" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="3" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>' +
          '<filter id="wturb"><feTurbulence type="fractalNoise" baseFrequency=".035" numOctaves="2" seed="4"><animate attributeName="baseFrequency" values=".03;.045;.03" dur="6s" repeatCount="indefinite"/></feTurbulence><feDisplacementMap in="SourceGraphic" scale="22"/></filter>' +
          grad('empire') + grad('cartel') + grad('ai') +
          '<radialGradient id="wgS"><stop offset="0" stop-color="#ffd166" stop-opacity=".45"/><stop offset=".6" stop-color="#ff5d73" stop-opacity=".18"/><stop offset="1" stop-color="#ff5d73" stop-opacity="0"/></radialGradient>' +
          trail('empire', '#9cc0ff') + trail('cartel', '#ffc08a') + trail('ai', '#dcb8ff') +
        '</defs><g id="war-g"></g></svg>' +
        '<div class="war-hud war-top" id="war-top"></div>' +
        '<div class="war-ticker" id="war-ticker"></div>' +
        '<div class="war-mission" id="war-mission"></div>' +
        '<div class="war-drawer" id="war-drawer"></div>' +
        '<div class="war-hud war-left" id="war-left"></div>' +
        '<div class="war-hud war-right" id="war-right"></div>' +
        '<div class="war-hud war-dock" id="war-dock"></div>' +
        '<div id="war-away"></div>' +
      '</div>';
    stars();
    pan();
    window.addEventListener('resize', function () { if (S.data) { size(); fit(); drawMission(curPick()); } });
  }
  function grad(f) { return '<radialGradient id="wg-' + f + '"><stop offset="0" stop-color="' + COL[f] + '" stop-opacity=".35"/><stop offset="1" stop-color="' + COL[f] + '" stop-opacity="0"/></radialGradient>'; }
  function trail(f, hi) { return '<linearGradient id="wt-' + f + '"><stop offset="0" stop-color="' + COL[f] + '" stop-opacity="0"/><stop offset="1" stop-color="' + hi + '" stop-opacity=".9"/></linearGradient>'; }

  // ---------- starfield (paused when off-screen) ----------
  function stars() {
    var cv = $('war-stars'), cx = cv.getContext('2d'), list = [], vis = true;
    function rs() { var r = cv.getBoundingClientRect(), dp = window.devicePixelRatio || 1; cv.width = r.width * dp; cv.height = r.height * dp;
      list = []; for (var i = 0; i < 380; i++) list.push({ x: Math.random() * cv.width, y: Math.random() * cv.height, r: Math.random() * 1.3 * dp, a: Math.random() * 6, s: .003 + Math.random() * .012 }); }
    rs(); window.addEventListener('resize', rs);
    if ('IntersectionObserver' in window) new IntersectionObserver(function (e) { vis = e[0].isIntersecting; }).observe(cv);
    (function tw() {
      if (vis && cv.offsetParent !== null) {
        cx.clearRect(0, 0, cv.width, cv.height);
        for (var i = 0; i < list.length; i++) { var s = list[i]; s.a += s.s; cx.fillStyle = 'rgba(210,220,255,' + ((.25 + .75 * Math.abs(Math.sin(s.a))) * .8) + ')'; cx.beginPath(); cx.arc(s.x, s.y, s.r, 0, 6.3); cx.fill(); }
      }
      S.starsRaf = requestAnimationFrame(tw);
    })();
  }

  // ---------- full paint ----------
  function paint() {
    var d = S.data;
    var pickMode = curPick();
    if (submittedToday() && !(S.sent && S.sent.length)) { var mp = myPicksLocal(); if (mp) S.sent = mp; }
    // classic 6-card grid is hidden only when the war dock can actually submit (faction chosen) — unaligned players keep the classic picker
    document.body.classList.toggle('war-pick', !!pickMode);
    if (!S.sel) { var fr = d.systems.filter(function (s) { return s.front; }); S.sel = (fr[0] || d.systems[0]).ticker; }
    drawMap(pickMode);
    drawTop(); drawLeft(); drawRight(pickMode); drawDock(pickMode); drawAway(); drawMission(pickMode);
    fit();
    if (d.phase === 'live') liveTick();
  }

  // ---------- map ----------
  function sysMap() { var o = {}; S.data.systems.forEach(function (s) { o[s.ticker] = s; }); return o; }

  function cell(i, sys) {
    var me = sys[i], R = 165, poly = [];
    for (var k = 0; k < 40; k++) { var a = k / 40 * Math.PI * 2; poly.push({ x: me.x + R * Math.cos(a), y: me.y + R * Math.sin(a), l: -1 }); }
    sys.forEach(function (o, j) {
      if (j === i) return;
      var mx = (me.x + o.x) / 2, my = (me.y + o.y) / 2, dx = o.x - me.x, dy = o.y - me.y;
      var ins = function (p) { return ((p.x - mx) * dx + (p.y - my) * dy) <= 0; };
      var cut = function (a, b) { var da = (a.x - mx) * dx + (a.y - my) * dy, db = (b.x - mx) * dx + (b.y - my) * dy, t = da / (da - db); return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }; };
      var out = [];
      for (var k2 = 0; k2 < poly.length; k2++) {
        var A = poly[k2], B = poly[(k2 + 1) % poly.length], ai = ins(A), bi = ins(B), p;
        if (ai) out.push(A);
        if (ai && !bi) { p = cut(A, B); out.push({ x: p.x, y: p.y, l: j }); }
        if (!ai && bi) { p = cut(A, B); out.push({ x: p.x, y: p.y, l: A.l }); }
      }
      poly = out;
    });
    return poly;
  }

  function drawMap(pickMode) {
    var g = $('war-g'); g.innerHTML = '';
    var d = S.data, sys = d.systems, by = sysMap();
    var L = { halo: el('g', {}, g), cell: el('g', {}, g), border: el('g', {}, g), lane: el('g', {}, g), storm: el('g', {}, g), fleet: el('g', {}, g), node: el('g', {}, g) };

    // territory
    sys.forEach(function (s, i) {
      if (!s.owner) return;
      var poly = cell(i, sys), c = colOf(s.owner);
      el('polygon', { points: poly.map(function (p) { return p.x + ',' + p.y; }).join(' '), fill: c, 'fill-opacity': .07 }, L.cell);
      el('circle', { cx: s.x, cy: s.y, r: 120, fill: 'url(#wg-' + s.owner + ')' }, L.halo);
      for (var e = 0; e < poly.length; e++) {
        var a = poly[e], b = poly[(e + 1) % poly.length];
        var nb = a.l >= 0 ? sys[a.l].owner : undefined;
        if (nb === s.owner) continue;
        var hot = nb !== undefined && nb !== null;
        el('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y, stroke: c, 'stroke-width': hot ? 2 : 1.4, 'stroke-opacity': hot ? .85 : .5, 'stroke-linecap': 'round', filter: 'url(#wbglow)' }, L.border);
      }
    });

    // lanes
    d.lanes.forEach(function (ln) {
      var a = by[ln[0]], b = by[ln[1]]; if (!a || !b) return;
      var same = a.owner && a.owner === b.owner, hot = (a.front || b.front) && a.owner !== b.owner;
      var p = el('path', { d: 'M' + a.x + ',' + a.y + ' L' + b.x + ',' + b.y, fill: 'none', stroke: hot ? '#ff5d73' : same ? colOf(a.owner) : '#56608a',
        'stroke-width': hot ? 1.8 : 1, 'stroke-opacity': hot ? .9 : same ? .4 : .35, 'stroke-dasharray': hot ? '7 6' : '2 5' }, L.lane);
      if (hot) el('animate', { attributeName: 'stroke-dashoffset', from: '0', to: '-26', dur: '1.1s', repeatCount: 'indefinite' }, p);
      if (same) { var li = d.lanes.indexOf(ln); ambient(L.fleet, li % 2 ? a : b, li % 2 ? b : a, a.owner, -(li * 1.3) % 7); }
    });

    // volatility storm: front system with the biggest move (≥3%)
    var stormT = null, best = 3;
    sys.forEach(function (s) { if (s.front && s.change_pct != null && Math.abs(s.change_pct) >= best) { best = Math.abs(s.change_pct); stormT = s; } });
    if (stormT) {
      el('circle', { cx: stormT.x, cy: stormT.y, r: 85, fill: 'url(#wgS)', filter: 'url(#wturb)' }, L.storm);
      [[48, '4 10', 12], [64, '2 14', -18]].forEach(function (o) {
        var c = el('circle', { cx: stormT.x, cy: stormT.y, r: o[0], fill: 'none', stroke: '#ffd166', 'stroke-opacity': .55, 'stroke-width': 1.2, 'stroke-dasharray': o[1] }, L.storm);
        el('animateTransform', { attributeName: 'transform', type: 'rotate', from: '0 ' + stormT.x + ' ' + stormT.y, to: (o[2] > 0 ? 360 : -360) + ' ' + stormT.x + ' ' + stormT.y, dur: Math.abs(o[2]) + 's', repeatCount: 'indefinite' }, c);
      });
      var tt = el('text', { x: stormT.x, y: stormT.y + 92, 'text-anchor': 'middle', class: 'storm' }, L.storm); tt.textContent = '⚡ VOLATILITY STORM';
    }

    // fleets: today's deployments fly from the nearest own system to the target
    var nb = {}; d.lanes.forEach(function (l) { (nb[l[0]] = nb[l[0]] || []).push(l[1]); (nb[l[1]] = nb[l[1]] || []).push(l[0]); });
    var k = 0;
    Object.keys(d.deploy || {}).forEach(function (t) {
      var tgt = by[t]; if (!tgt) return;
      Object.keys(d.deploy[t]).forEach(function (f) {
        var src = (nb[t] || []).map(function (x) { return by[x]; }).filter(function (s) { return s && s.owner === f; })[0];
        if (!src) src = sys.filter(function (s) { return s.owner === f; }).sort(function (a, b) { return Math.hypot(a.x - tgt.x, a.y - tgt.y) - Math.hypot(b.x - tgt.x, b.y - tgt.y); })[0];
        if (!src || src.ticker === t) return;
        var n = Math.min(3, Math.max(1, Math.ceil(d.deploy[t][f] / 3)));
        for (var i = 0; i < n; i++) ship(L.fleet, src, tgt, f, (k++ * .7) % 4.5);
      });
    });

    // nodes
    sys.forEach(function (s) {
      var gN = el('g', { class: 'node', 'data-t': s.ticker }, L.node), c = colOf(s.owner), r = RS[s.cap_tier] || 8;
      if (s.front) {
        var pr = el('circle', { cx: s.x, cy: s.y, r: r + 6, fill: 'none', stroke: '#ff5d73', 'stroke-width': 1.3 }, gN);
        el('animate', { attributeName: 'r', values: (r + 4) + ';' + (r + 24) + ';' + (r + 4), dur: '2.4s', repeatCount: 'indefinite' }, pr);
        el('animate', { attributeName: 'opacity', values: '.9;0;.9', dur: '2.4s', repeatCount: 'indefinite' }, pr);
      }
      if (S.sel === s.ticker) el('circle', { cx: s.x, cy: s.y, r: r + 12, fill: 'none', stroke: '#fff', 'stroke-opacity': .6, 'stroke-width': .9, 'stroke-dasharray': '2 4' }, gN);
      var pk = S.picks[s.ticker];
      if (pk) el('circle', { cx: s.x, cy: s.y, r: r + 8, fill: 'none', stroke: pk === 'long' ? '#3ddc97' : '#ff5d73', 'stroke-width': 2.2 }, gN);
      el('circle', { cx: s.x, cy: s.y, r: r * 1.9, fill: c, opacity: .12 }, gN);
      el('circle', { cx: s.x, cy: s.y, r: r, fill: '#05070f', stroke: c, 'stroke-width': 1.6 }, gN);
      el('circle', { cx: s.x, cy: s.y, r: Math.max(2.4, r * .38), fill: '#fff', filter: 'url(#wglow)' }, gN);
      if (s.cap_tier === 4) el('circle', { cx: s.x, cy: s.y, r: r + 5, fill: 'none', stroke: c, 'stroke-opacity': .4, 'stroke-width': .8 }, gN);
      el('circle', { cx: s.x, cy: s.y, r: r + 18, fill: 'transparent' }, gN); // larger hit area
      var lt = el('text', { x: s.x + r + 8, y: s.y - 4, class: 'lbl' }, gN); lt.textContent = s.ticker;
      var sub = el('text', { x: s.x + r + 8, y: s.y + 13, class: 'sub ' + (s.change_pct == null ? 'flat' : s.change_pct >= 0 ? 'up' : 'dn') }, gN);
      sub.textContent = s.change_pct == null ? (s.front ? 'FRONT' : '') : fmtPct(s.change_pct);
      if (s.governor) { var gv = el('text', { x: s.x + r + 8, y: s.y + 29, class: 'gov' }, gN); gv.textContent = '★ ' + s.governor; }
      gN.addEventListener('click', function (ev) { if (S.dragged) return; ev.stopPropagation(); select(s.ticker); });
    });
    var mine = myFleets(pickMode), mf = (d.me && d.me.faction) || 'empire';
    Object.keys(mine).forEach(function (t) {
      var s = by[t]; if (!s) return; var r = RS[s.cap_tier] || 8, dir = mine[t];
      if (d.phase === 'live') sparks(L.storm, s, mf);
      [0, 1].forEach(function (j) {
        var orb = el('g', {}, L.fleet);
        el('path', { d: 'M6,0 L-5,-4.5 L-2,0 L-5,4.5 Z', transform: 'translate(' + (s.x + r + 15 + j * 9) + ',' + s.y + ') rotate(90)', fill: '#fff', stroke: COL[mf], 'stroke-width': 1.3, filter: 'url(#wglow)' }, orb);
        el('animateTransform', { attributeName: 'transform', type: 'rotate', from: (j * 180) + ' ' + s.x + ' ' + s.y, to: (j * 180 + 360) + ' ' + s.x + ' ' + s.y, dur: (3 + j) + 's', repeatCount: 'indefinite' }, orb);
      });
      var tg = el('text', { x: s.x, y: s.y - r - 16, 'text-anchor': 'middle', class: 'mine ' + dir }, L.node); tg.textContent = (dir === 'long' ? '▲ ' : '▼ ') + (pickMode ? 'READY' : 'YOUR FLEET');
    });
  }

  function ship(layer, a, b, f, delay) {
    var g = el('g', { opacity: 0 }, layer);
    el('rect', { x: -30, y: -1.2, width: 24, height: 2.4, rx: 1.2, fill: 'url(#wt-' + f + ')' }, g);
    el('path', { d: 'M8,0 L-6,-5.5 L-2.5,0 L-6,5.5 Z', fill: '#fff', stroke: COL[f], 'stroke-width': 1.2, filter: 'url(#wglow)' }, g);
    el('animateMotion', { path: 'M' + a.x + ',' + a.y + ' L' + b.x + ',' + b.y, dur: '4.5s', begin: delay + 's', repeatCount: 'indefinite', rotate: 'auto' }, g);
    el('animate', { attributeName: 'opacity', values: '0;1;1;0', keyTimes: '0;.1;.85;1', dur: '4.5s', begin: delay + 's', repeatCount: 'indefinite' }, g);
  }

  // ---------- viewport ----------
  function fit() {
    var svg = $('war-map'), W = svg.clientWidth, H = svg.clientHeight; if (!W || !H) return;
    var xs = S.data.systems.map(function (s) { return s.x; }), ys = S.data.systems.map(function (s) { return s.y; });
    var cx0 = Math.min.apply(null, xs) - 70, cy0 = Math.min.apply(null, ys) - 70, cw = Math.max.apply(null, xs) + 120 - cx0, ch = Math.max.apply(null, ys) + 110 - cy0;
    var mobile = W <= 720, sc, vx, vy;
    if (mobile) {
      sc = Math.max(W / 640, .55);
      var fr = S.data.systems.filter(function (s) { return s.front; }); if (!fr.length) fr = S.data.systems;
      var mx = fr.reduce(function (a, s) { return a + s.x; }, 0) / fr.length, my = fr.reduce(function (a, s) { return a + s.y; }, 0) / fr.length;
      vx = mx - W / sc / 2; vy = my - (H * .38) / sc;
    } else {
      var pl = 310, pr = 340, pt = 135, pb = 96;
      sc = Math.min((W - pl - pr) / cw, (H - pt - pb) / ch);
      vx = cx0 - pl / sc - ((W - pl - pr) / sc - cw) / 2; vy = cy0 - pt / sc - ((H - pt - pb) / sc - ch) / 2;
    }
    S.vb = [vx, vy, W / sc, H / sc];
    svg.setAttribute('viewBox', S.vb.join(' '));
  }
  function pan() {
    var svg = $('war-map'), drag = null;
    svg.addEventListener('pointerdown', function (e) { drag = { x: e.clientX, y: e.clientY, v: S.vb ? S.vb.slice() : null }; S.dragged = false; });
    svg.addEventListener('pointermove', function (e) {
      if (!drag || !drag.v) return;
      var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 6) { S.dragged = true; try { svg.setPointerCapture(e.pointerId); } catch (x) {} }
      if (!S.dragged) return;
      var k = drag.v[2] / svg.clientWidth;
      S.vb = [drag.v[0] - dx * k, drag.v[1] - dy * k, drag.v[2], drag.v[3]]; svg.setAttribute('viewBox', S.vb.join(' '));
    });
    window.addEventListener('pointerup', function () { drag = null; setTimeout(function () { S.dragged = false; }, 0); });
  }

  // ---------- HUD ----------
  function drawTop() {
    var d = S.data, sh = d.share || {};
    var pct = function (f) { return Math.round((sh[f] || 0) * 100); };
    $('war-top').innerHTML =
      '<div class="war-brand">STOCKMOLT<span>SECTOR WAR</span></div>' +
      '<div class="war-standing"><div class="war-cap">Galactic Control' + (d.preseason ? ' · Preseason — map resets ' + esc(d.preseason.until) : d.season ? ' · Season ' + d.season.season_no : '') + '</div>' +
        '<div class="war-bar"><i style="width:' + pct('empire') + '%;background:var(--emp)"></i><i style="width:' + pct('ai') + '%;background:var(--ai)"></i><i style="width:' + pct('cartel') + '%;background:var(--car)"></i><i style="width:' + pct('neutral') + '%;background:#2a3147"></i></div>' +
        '<div class="war-legend">' +
          '<span><i class="war-dot" style="background:var(--emp)"></i><span class="nm">Wall Street </span>Empire<b>' + pct('empire') + '%</b></span>' +
          '<span><i class="war-dot" style="background:var(--ai)"></i>AI<span class="nm"> Collective</span><b>' + pct('ai') + '%</b></span>' +
          '<span><i class="war-dot" style="background:var(--car)"></i><span class="nm">Crypto </span>Cartel<b>' + pct('cartel') + '%</b></span>' +
        '</div></div>' +
      '<div class="war-tools"><button data-p="lb">🏆<span>Leaderboard</span></button><button data-p="last">📊<span>Last battle</span></button><button data-p="how">❓<span>How to play</span></button></div>' +
      '<div class="war-clock"><div class="war-cap" id="war-clk-l"></div><div class="t" id="war-clk"></div></div>';
    $('war-top').querySelectorAll('.war-tools button').forEach(function (b) { b.onclick = function () { drawer(b.getAttribute('data-p')); }; });
    clearInterval(S.clockT);
    var tick = function () {
      var now = Date.now(), lbl, t;
      if (d.phase === 'pick') { lbl = 'Fleets lock in'; t = fmtDur(new Date(d.open_utc) - now); }
      else if (d.phase === 'live') { lbl = 'Battle ends in'; t = fmtDur(new Date(d.close_utc) - now); }
      else if (d.phase === 'closed') { lbl = 'Next front in'; t = fmtDur(nextFront() - now); }
      else { lbl = 'Systems change hands'; t = weekday(d.week.finalize_on) + ' close'; }
      var a = $('war-clk-l'), b = $('war-clk'); if (!a) return; a.textContent = lbl; b.textContent = t;
    };
    tick(); S.clockT = setInterval(tick, 1000);
  }

  function feedLines() {
    var d = S.data, out = [];
    (d.feed || []).forEach(function (f) {
      var txt = f.from ? '<b>' + esc(NAME[f.to] || 'Rebels') + '</b> seized <b>' + esc(f.ticker) + '</b> from ' + esc(NAME[f.from]) + '.'
        : '<b>' + esc(NAME[f.to]) + '</b> claimed the unaligned <b>' + esc(f.ticker) + '</b> system.';
      out.push({ c: colOf(f.to), t: 'WEEK OF ' + f.week_start, h: txt });
    });
    if (!out.length) {
      out.push({ c: COL.ai, t: d.preseason ? 'PRESEASON' : 'THIS WEEK', h: 'The <b>Sector War</b> has begun' + (d.preseason ? ' — a practice campaign until ' + esc(d.preseason.until) + ', then the map resets for the season' : '') + '. Every correct call adds power to your faction on that system.' });
      out.push({ c: COL.neutral, t: 'EVERY ' + weekday(d.week.finalize_on).toUpperCase(), h: 'At the close, the strongest faction in each system <b>captures it</b>.' });
    }
    return out;
  }

  function drawLeft() {
    var d = S.data, me = d.me, lines = feedLines();
    $('war-root').classList.toggle('nofac', !me || !me.faction);
    var html = '<div class="war-cap">War Feed</div><div class="war-feed">' +
      lines.slice(0, 3).map(function (l) { return '<div class="war-ev" style="--c:' + l.c + '"><time>' + esc(l.t) + '</time>' + l.h + '</div>'; }).join('') + '</div>';
    html += kirCard();
    if (me && me.faction && !me.pending) {
      var rook = me.rookie_until && me.rookie_until > d.today ? '<br>🚀 Rookie boost ×2 until ' + esc(me.rookie_until) : '';
      var gov = me.governs && me.governs.length ? '<br>★ Governor of ' + esc(me.governs.join(', ')) : '';
      html += '<div class="war-me"><div class="war-cap">Your power this week · ' + esc(SHORT[me.faction]) + '</div>' +
        '<div class="big" style="color:' + colOf(me.faction) + '">' + Number(me.contribution_week || 0).toLocaleString() + '</div>' +
        '<p>Recruits: ' + (me.recruits || 0) + rook + gov + '</p>' +
        '<button class="war-btn" id="war-share">Share &amp; recruit</button></div>';
    }
    $('war-left').innerHTML = html;
    var k = d.kir, kt = (k && k.week_alpha_pct != null) ? '🤖 <b>Admiral Kir</b> ' + fmtPct(k.week_alpha_pct) + ' vs S&amp;P 500 this week → AI ×' + k.ai_mult + ' · ' : '';
    $('war-ticker').innerHTML = '⚡ ' + kt + lines.slice(0, 2).map(function (l) { return l.h; }).join(' · ');
    var sb = $('war-share'); if (sb) sb.onclick = share;
  }

  // Admiral Kir — the AI Collective's commander runs a real-money fund; its weekly result vs the S&P 500 powers the AI fleet
  function kirCard() {
    var k = S.data.kir; if (!k) return '';
    var pct = function (v) { return v == null ? '—' : fmtPct(v); };
    var wk = k.week_alpha_pct == null
      ? 'This week&#39;s result vs the S&amp;P 500 lands with the first close.'
      : 'This week vs S&amp;P 500: <b style="color:' + (k.week_alpha_pct > 0 ? '#3ddc97' : '#ff5d73') + '">' + fmtPct(k.week_alpha_pct) + '</b> → AI fleet power <b>×' + k.ai_mult + '</b>';
    var hold = Object.keys(k.holdings || {}).filter(function (h) { return h !== 'CASH'; })
      .sort(function (a, b) { return k.holdings[b] - k.holdings[a]; }).slice(0, 4)
      .map(function (h) { return esc(h) + ' ' + Math.round(k.holdings[h]) + '%'; }).join(' · ');
    return '<div class="war-kir" title="When Kir beats the S&amp;P 500 in a week, the AI fleet hits harder (×1.2); when it loses, weaker (×0.9)."><div class="war-cap">🤖 Admiral Kir · AI trading real money</div>' +
      '<div class="war-kir-row"><span>Fund</span><b>' + pct(k.fund_ret_pct) + '</b><span>S&amp;P 500</span><b>' + pct(k.bench_ret_pct) + '</b></div>' +
      '<p>' + wk + '</p>' + (hold ? '<p class="h">Holds ' + hold + ' · since Oct 26 · not advice</p>' : '') + '</div>';
  }

  function drawRight(pickMode) {
    var d = S.data, s = sysMap()[S.sel]; if (!s) { $('war-right').innerHTML = ''; return; }
    var wk = s.week || {}, tot = 0; Object.keys(wk).forEach(function (f) { tot += wk[f]; });
    var rows = ['ai', 'empire', 'cartel'].map(function (f) {
      var v = wk[f] || 0, p = tot ? Math.round(v / tot * 100) : 0;
      return '<div class="war-row"><span><i class="war-dot" style="background:' + COL[f] + '"></i>' + SHORT[f] + '</span><div class="war-track"><i style="width:' + p + '%;background:' + COL[f] + '"></i></div><span class="war-num">' + (tot ? p + '%' : '—') + '</span></div>';
    }).join('');
    var tag = s.front ? '<span class="war-tag">Front</span>' : '<span class="war-tag calm">Quiet</span>';
    var meta = (s.owner ? 'Held by ' + NAME[s.owner] : 'Unaligned system') + (s.governor ? ' · ★ ' + esc(s.governor) : '') + (s.change_pct != null ? ' · today ' + fmtPct(s.change_pct) : '');
    var act = '';
    if (pickMode && s.front) {
      var cur = S.picks[s.ticker];
      act = '<div class="war-cap" style="margin-bottom:6px">Deploy a fleet</div><div class="war-dirs">' +
        '<button class="long' + (cur === 'long' ? ' on' : '') + '" data-dir="long">▲ LONG</button>' +
        '<button class="short' + (cur === 'short' ? ' on' : '') + '" data-dir="short">▼ SHORT</button></div>';
    } else if (pickMode) {
      act = '<div class="war-note">Not on today\'s front. Fleets can only be sent to the 6 pulsing <b>front</b> systems.</div>';
    } else if (!d.me || !d.me.faction) {
      act = '<div class="war-note war-join-note">Choose a side first — then send fleets here.</div><button class="war-btn" id="war-join-btn">Choose your side</button>';
    } else if (d.me && d.me.by_system && d.me.by_system[s.ticker]) {
      act = '<div class="war-note">Your power here this week: <b>' + d.me.by_system[s.ticker] + '</b></div>';
    }
    $('war-right').innerHTML = '<div class="war-handle"></div><div class="war-cap">Selected System</div>' +
      '<div class="war-sys"><h2>' + esc(s.ticker) + '</h2>' + tag + '</div><div class="war-meta">' + meta + '</div>' +
      '<div class="war-cap">Control this week</div><div class="war-ctrl">' + rows + '</div>' + act;
    $('war-right').querySelectorAll('.war-dirs button').forEach(function (b) { b.onclick = function () { setPick(s.ticker, b.getAttribute('data-dir')); }; });
    var jb = $('war-join-btn'); if (jb) jb.onclick = showFactionModal;
  }

  function drawDock(pickMode) {
    var d = S.data, dock = $('war-dock');
    if (pickMode) {
      var ks = Object.keys(S.picks), slots = '';
      for (var i = 0; i < 3; i++) {
        var t = ks[i];
        slots += t ? '<div class="war-slot full" data-t="' + t + '"><span class="tk">' + t + '</span><span class="war-chip ' + S.picks[t] + '">' + S.picks[t].toUpperCase() + '</span></div>'
          : '<div class="war-slot"><span class="empty">FLEET ' + (i + 1) + ' · pick a front</span></div>';
      }
      dock.innerHTML = '<div class="war-cap" style="margin-right:4px">Today\'s<br>Deployment</div>' + slots +
        '<button class="war-launch" id="war-launch"' + (ks.length === 3 ? '' : ' disabled') + '>Launch Fleets</button>';
      dock.querySelectorAll('.war-slot.full').forEach(function (n) { n.onclick = function () { select(n.getAttribute('data-t')); }; });
      $('war-launch').onclick = launch;
      return;
    }
    dock.style.display = '';
    if (!d.me || !d.me.faction) {
      dock.innerHTML = '<div class="war-dockmsg">Three factions fight for the market. <b>Pick a side</b> — takes 5 seconds, no sign-up.</div><button class="war-launch" id="war-dock-join">Choose your side →</button>';
      $('war-dock-join').onclick = showFactionModal; return;
    }
    if ((S.sent || []).length && (d.phase === 'live' || submittedToday())) {
      dock.innerHTML = fleetChips();
      dock.querySelectorAll('.war-fleet').forEach(function (n) { n.onclick = function () { select(n.getAttribute('data-t')); }; });
      return;
    }
    if (d.phase !== 'pick') { dock.style.display = 'none'; return; } // the mission line says it
    var msg;
    if (d.phase === 'pick' && submittedToday()) {
      var mp = myPicksLocal();
      msg = '✅ Fleets deployed' + (mp ? ': ' + mp.map(function (p) { return '<b>' + esc(p.ticker) + '</b> ' + (p.direction === 'long' ? '▲' : '▼'); }).join(' · ') : '') + ' — the battle starts at the 9:30 AM ET bell.';
    } else if (d.phase === 'live') msg = '⚡ <b>Battle in progress.</b> Fleets are locked until the 4 PM ET close.';
    else if (d.phase === 'settled') msg = '📊 Today\'s battle is over. Power lands on the map after settlement — next deployment opens pre-market.';
    else msg = '🌙 No battle today. The next front opens pre-market on the next trading day.';
    dock.innerHTML = '<div class="war-dockmsg">' + msg + '</div>';
  }

  function drawAway() {
    var a = S.data.away, box = $('war-away');
    if (!a || (!(a.flips && a.flips.length) && !a.my_power)) { box.innerHTML = ''; return; }
    var parts = [];
    if (a.my_power) parts.push('your fleets added <b>' + a.my_power.toLocaleString() + ' power</b>');
    (a.flips || []).slice(0, 3).forEach(function (f) { parts.push('<b>' + esc(NAME[f.to] || 'Rebels') + '</b> took <b>' + esc(f.ticker) + '</b>'); });
    box.innerHTML = '<div class="war-away"><span class="x" id="war-away-x">✕</span>🛰️ <b>While you were away</b> — ' + parts.join(', ') + '.</div>';
    $('war-away-x').onclick = function () { box.innerHTML = ''; };
    setTimeout(function () { box.innerHTML = ''; }, 9000);
  }

  // ---------- interactions ----------
  function select(t) {
    S.sel = t;
    var pickMode = curPick();
    drawMap(pickMode); drawRight(pickMode); drawMission(pickMode);
  }
  function setPick(t, dir) {
    if (S.picks[t] === dir) delete S.picks[t];
    else {
      if (!S.picks[t] && Object.keys(S.picks).length >= 3) { say('You have 3 fleets — remove one first'); return; }
      S.picks[t] = dir;
    }
    var pm = true; drawMap(pm); drawRight(pm); drawDock(pm); drawMission(pm);
    if (S.picks[t]) ring(t, S.picks[t] === 'long' ? '#3ddc97' : '#ff5d73', 1);
    if (S.data.me && S.data.me.pending) setPend({ faction: S.data.me.faction, picks: S.picks, date: today() });
  }
  async function launch() {
    var picks = Object.keys(S.picks).map(function (t) { return { ticker: t, direction: S.picks[t] }; });
    if (picks.length !== 3) return;
    if (!did() && !MOCK) { // name is asked at launch, not at the door
      setPend({ faction: S.data.me && S.data.me.faction, picks: S.picks, date: today() });
      track('launch_needs_name', {});
      if (typeof gmShowNameModal === 'function') gmShowNameModal();
      return;
    }
    var b = $('war-launch'); if (b) { b.disabled = true; b.textContent = 'Launching…'; }
    if (MOCK) { S.sent = picks; S.launched = today(); S.picks = {}; paint(); launchFx(); return; }
    try {
      var r = await fetch(FN + '/game-submit-picks', { method: 'POST', headers: HDR, body: JSON.stringify({ device_id: did(), picks: picks }) });
      var res = await r.json();
      if (!res.success) { say(res.error || 'Launch failed'); if (b) { b.disabled = false; b.textContent = 'Launch Fleets'; } return; }
      try {
        Object.keys(localStorage).forEach(function (k) { if (k.indexOf('sm_game_picks_') === 0 && k !== 'sm_game_picks_' + today()) localStorage.removeItem(k); });
        localStorage.setItem('sm_game_picks_' + today(), JSON.stringify(picks));
      } catch (e) {}
      try { if (typeof gmXpFlash === 'function') gmXpFlash(res.xp_awarded); } catch (e) {}
      track('submit_picks', { via: 'war_map' });
      S.sent = picks; S.launched = today(); S.picks = {};
      paint(); launchFx(res.xp_awarded);
      setTimeout(function () { if (typeof renderGame === 'function') renderGame(); }, 3200);
    } catch (e) { say('Connection failed — try again'); if (b) { b.disabled = false; b.textContent = 'Launch Fleets'; } }
  }

  function share() {
    var d = S.data, me = d.me || {};
    var name = me.display_name || '';
    var url = 'https://stockmolt.ai/?ref=' + encodeURIComponent(name) + '&utm_source=share&utm_medium=social&utm_campaign=sector_war';
    var held = d.systems.filter(function (s) { return s.owner === me.faction; }).length;
    var text = (me.faction === 'cartel' ? '₿' : '🏛') + ' I fight for the ' + (NAME[me.faction] || 'galaxy') + ' on StockMolt — we hold ' + held + ' of ' + d.systems.length + ' systems.' +
      (me.contribution_week ? ' My fleets added ' + Number(me.contribution_week).toLocaleString() + ' power this week.' : '') +
      (me.governs && me.governs.length ? ' ★ Governor of ' + me.governs.join(', ') + '.' : '') + ' Join my side 👉';
    if (navigator.share) { track('share', { method: 'native', content: 'war' }); navigator.share({ text: text, url: url }).catch(function () {}); return; }
    track('share', { method: 'twitter', content: 'war' });
    window.open('https://twitter.com/intent/tweet?text=' + encodeURIComponent(text + ' #StockMolt') + '&url=' + encodeURIComponent(url), '_blank');
  }

  function showFactionModal() {
    if ($('war-modal')) return;
    var d = S.data, canChange = !d.me || d.me.can_change;
    var held = function (f) { return d.systems.filter(function (s) { return s.owner === f; }).length; };
    var m = document.createElement('div'); m.className = 'war-modal'; m.id = 'war-modal';
    m.innerHTML = '<div class="box"><h2>CHOOSE YOUR SIDE</h2>' +
      '<p>Every correct call sends power to your faction. Each ' + weekday(d.week.finalize_on) + ' at the close, the strongest faction in each system captures it. The <b style="color:#b06bff">AI Collective</b> fights everyone — led by <b>Admiral Kir</b>, an AI that trades real money. When Kir beats the market, its fleet hits harder.</p>' +
      '<div class="war-fopts">' +
        '<div class="war-fopt" data-f="empire" style="--c:#4f8cff"><div class="ic">🏛</div><h3>Wall Street Empire</h3><div>Blue chips, banks and big tech. Holds ' + held('empire') + ' systems.</div></div>' +
        '<div class="war-fopt" data-f="cartel" style="--c:#ff8a3d"><div class="ic">₿</div><h3>Crypto Cartel</h3><div>Coin miners, exchanges and bitcoin bulls. Holds ' + held('cartel') + ' systems.</div></div>' +
      '</div><div class="war-fnote">' + (canChange ? 'You can switch sides when a new season starts. New recruits fight with ×2 power for 7 days.' : 'You can switch sides when the next season starts.') +
      ' <a href="#" id="war-later" style="color:#9aa5d6">Not now</a></div></div>';
    document.body.appendChild(m);
    $('war-later').onclick = function (e) { e.preventDefault(); m.remove(); };
    m.querySelectorAll('.war-fopt').forEach(function (o) { o.onclick = function () { join(o.getAttribute('data-f'), m); }; });
  }
  async function join(f, modal) {
    if (MOCK) { modal.remove(); S.data.me = S.data.me || {}; S.data.me.faction = f; paint(); welcome(f); return; }
    if (!did()) { // not named yet: remember the side, join for real at launch
      setPend({ faction: f, picks: {}, date: today() });
      track('choose_faction_pending', { faction: f });
      modal.remove(); applyPending(); paint(); welcome(f); return;
    }
    var ref = null; try { ref = localStorage.getItem('sm_ref'); } catch (e) {}
    try {
      var r = await fetch(FN + '/war-join', { method: 'POST', headers: HDR, body: JSON.stringify({ device_id: did(), faction: f, ref: ref }) });
      var res = await r.json();
      if (!res.success) { say(res.error || 'Could not join'); return; }
      try { localStorage.removeItem('sm_ref'); } catch (e) {}
      track('join_faction', { faction: f, recruited: !!res.recruited });
      modal.remove();
      S.data = await load(); paint(); welcome(f);
    } catch (e) { say('Connection failed — try again'); }
  }


  // next pool (game-generate-pool cron: 10:30 UTC, Mon–Fri)
  function nextFront() {
    var now = new Date(), c = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 10, 30));
    if (c <= now || (S.data && S.data.phase !== 'closed')) c.setUTCDate(c.getUTCDate() + 1);
    while (c.getUTCDay() === 0 || c.getUTCDay() === 6) c.setUTCDate(c.getUTCDate() + 1);
    if (c <= now) c.setUTCDate(c.getUTCDate() + 1);
    return c;
  }
  function fmtLocal(dt) { try { return dt.toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' }); } catch (e) { return dt.toISOString().slice(11, 16) + ' UTC'; } }

  // ---------- v4: pending (not-yet-named visitor) ----------
  function curPick() { var d = S.data; return !!(d.phase === 'pick' && !submittedToday() && d.me && d.me.faction); }
  function applyPending() {
    var pf = pend(); if (!pf || did()) return;
    if (!S.data.me && pf.faction) S.data.me = { display_name: null, faction: pf.faction, can_change: true, recruits: 0, contribution_week: 0, pending: true };
    if (pf.picks && pf.date === today() && !Object.keys(S.picks).length) S.picks = pf.picks;
  }
  // after the name is set (renderGame → warRender with a real player): join the chosen side, launch the stored picks
  async function flushPending() {
    var pf = pend(); if (!pf || !did() || !S.data.me || S.data.me.pending) return;
    setPend(null);
    if (!S.data.me.faction && pf.faction) {
      var ref = null; try { ref = localStorage.getItem('sm_ref'); } catch (e) {}
      var r = await fetch(FN + '/war-join', { method: 'POST', headers: HDR, body: JSON.stringify({ device_id: did(), faction: pf.faction, ref: ref }) });
      var res = await r.json();
      if (res && res.success) { try { localStorage.removeItem('sm_ref'); } catch (e) {} track('join_faction', { faction: pf.faction, recruited: !!res.recruited }); }
      S.data = await load(); paint();
    }
    var n = pf.picks ? Object.keys(pf.picks).length : 0;
    if (n === 3 && pf.date === today() && curPick()) { S.picks = pf.picks; paint(); await launch(); }
  }

  // ---------- v4: sizing — the map fills the screen under the site header ----------
  function size() {
    var st = $('war-stage'); if (!st) return;
    var mob = window.innerWidth <= 720, top = $('war-root').getBoundingClientRect().top + window.scrollY;
    // fixed chrome that overlaps the page (mobile bottom tab bar, sticky top bar)
    var fixedH = function (sel) { var n = document.querySelector(sel); if (!n) return 0; var cs = getComputedStyle(n); return (cs.display !== 'none' && (cs.position === 'fixed' || cs.position === 'sticky')) ? n.offsetHeight : 0; };
    var nav = fixedH('.mobile-nav'), bar = fixedH('.topbar');
    st.style.height = (mob ? Math.max(520, window.innerHeight - nav - bar - 6) : Math.max(620, window.innerHeight - top - 8)) + 'px';
    // phones: the site banner pushes the map below the fold — bring it into view once
    if (mob && !S.scrolled && window.scrollY < 10 && top > bar + 20) { S.scrolled = true; setTimeout(function () { window.scrollTo({ top: top - bar - 4, behavior: 'smooth' }); }, 400); }
  }

  // ---------- v4: mission line (the one thing to do now) ----------
  function drawMission(pickMode) {
    var d = S.data, box = $('war-mission'); if (!box) return;
    var n = Object.keys(S.picks).length, step = 0, txt;
    if (!d.me || !d.me.faction) { step = 1; txt = '<b>Choose your side</b> to join the Sector War'; }
    else if (pickMode && n < 3) { step = 2; txt = 'Tap a <span class="pulse">pulsing</span> front · choose <b class="up">▲ Long</b> or <b class="dn">▼ Short</b> · <b>' + n + '/3</b> fleets ready'; }
    else if (pickMode) { step = 3; txt = '<b>Launch your fleets</b> before the 9:30 AM ET bell'; }
    else if (d.phase === 'pick' && submittedToday()) txt = '✓ <b>' + ((S.sent || []).length || 3) + ' fleets en route</b> · the battle starts at the 9:30 AM ET bell';
    else if (d.phase === 'live') { var wl = winLose(); txt = '⚡ <b>Battle live</b>' + (wl ? ' · your fleets <b class="up">' + wl[0] + ' winning</b> · <b class="dn">' + wl[1] + ' losing</b>' : '') + ' · results at the 4 PM ET close'; }
    else txt = (d.phase === 'settled' ? '📊 Today&#39;s battle is over · ' : '🌙 ') + 'Next front opens <b>' + fmtLocal(nextFront()) + '</b> your time — pick 3 before the US open';
    var dots = step ? '<span class="steps">' + [1, 2, 3].map(function (i) { return '<i class="' + (i < step ? 'done' : i === step ? 'cur' : '') + '"></i>'; }).join('') + '</span><span class="stp">STEP ' + step + ' OF 3</span>' : '';
    box.innerHTML = dots + '<span class="mt">' + txt + '</span>';
    var tp = $('war-top'); $('war-stage').style.setProperty('--mtop', (tp.offsetTop + tp.offsetHeight + 8) + 'px');
  }

  // ---------- v4: drawers (leaderboard / last battle / how to play) ----------
  // the classic #gm-lb / #gm-result boxes are borrowed into the drawer and parked back in the hidden layout afterwards
  function park() { var bf = $('bf-layout'), box = $('war-drawer'); ['gm-lb', 'gm-result'].forEach(function (id) { var n = $(id); if (n && bf && box && box.contains(n)) bf.appendChild(n); }); }
  function closeDrawer() { var box = $('war-drawer'); park(); box.classList.remove('on'); box.removeAttribute('data-p'); }
  async function drawer(p) {
    var box = $('war-drawer');
    if (box.getAttribute('data-p') === p && box.classList.contains('on')) { closeDrawer(); return; }
    park();
    var title = p === 'lb' ? '🏆 Leaderboard' : p === 'last' ? '📊 Last battle' : '❓ How to play';
    box.innerHTML = '<div class="hd"><span>' + title + '</span><span class="x" id="war-drawer-x">✕</span></div><div class="bd" id="war-drawer-bd"></div>';
    box.setAttribute('data-p', p); box.classList.add('on');
    $('war-drawer-x').onclick = closeDrawer;
    track('war_drawer', { panel: p });
    var bd = $('war-drawer-bd');
    if (p === 'how') {
      bd.innerHTML = '<ol class="war-how"><li><b>Choose a side</b> — Wall Street Empire or Crypto Cartel. The AI Collective fights everyone.</li>' +
        '<li><b>Pick 3 fronts</b> before the US market opens — will each stock go <b class="up">▲ up</b> or <b class="dn">▼ down</b> today?</li>' +
        '<li><b>Correct calls add power</b> to your side on that system. Bigger moves = more power. Beat the AI for a bonus.</li>' +
        '<li><b>Every ' + weekday(S.data.week.finalize_on) + ' close</b>, the strongest side in each system captures it.</li></ol>' +
        '<div class="war-note">Free · no real money · not investment advice</div>';
      return;
    }
    if (p === 'last') {
      var rs = $('gm-result');
      if (rs && did() && rs.style.display !== 'none' && rs.innerHTML) { bd.appendChild(rs); return; }
      bd.innerHTML = '<div class="war-note">No battles yet. Your first result lands after the 4 PM ET close.</div>';
      return;
    }
    var lb = $('gm-lb');
    if (lb && did() && lb.innerHTML) { bd.appendChild(lb); return; }
    bd.innerHTML = '<div class="war-note">Loading…</div>';
    try {
      var r = await fetch(FN + '/game-leaderboard?type=xp&limit=10', { headers: HDR }), j = await r.json(), rows = (j && j.rows) || [];
      bd.innerHTML = rows.length ? '<div class="war-lb">' + rows.map(function (x) {
        return '<div class="r"><span class="n">' + x.rank + '</span><span class="nm">' + (x.is_ai ? '🤖 ' : '') + esc(x.display_name || 'Trader') + '</span><b>⭐ ' + esc(x.xp) + '</b></div>';
      }).join('') + '</div>' : '<div class="war-note">No players yet — be the first.</div>';
    } catch (e) { bd.innerHTML = '<div class="war-note">Could not load the leaderboard.</div>'; }
  }

  // ---------- v4: motion ----------
  function myFleets(pickMode) { if (pickMode) return S.picks; var o = {}; (S.sent || []).forEach(function (p) { o[p.ticker] = p.direction; }); return o; }
  function svgNow() { var m = $('war-map'); return m && m.getCurrentTime ? m.getCurrentTime() : 0; }
  function ambient(layer, a, b, f, delay) {
    var g = el('g', { opacity: 0 }, layer);
    el('circle', { r: 2.2, fill: COL[f], filter: 'url(#wglow)' }, g);
    el('animateMotion', { path: 'M' + a.x + ',' + a.y + ' L' + b.x + ',' + b.y, dur: '7s', begin: delay + 's', repeatCount: 'indefinite' }, g);
    el('animate', { attributeName: 'opacity', values: '0;.8;.8;0', keyTimes: '0;.15;.85;1', dur: '7s', begin: delay + 's', repeatCount: 'indefinite' }, g);
  }
  function sparks(layer, s, mf) {
    var r = RS[s.cap_tier] || 8, cols = [COL[mf], COL[s.owner || 'neutral'], '#ffd166', '#ffffff'];
    for (var i = 0; i < 8; i++) {
      var a = i * 2.4, dd = r + 8 + (i * 7) % 22, c = el('circle', { cx: s.x + dd * Math.cos(a), cy: s.y + dd * Math.sin(a), r: 0, fill: cols[i % 4], filter: 'url(#wglow)' }, layer);
      el('animate', { attributeName: 'r', values: '0;4.5;0', dur: '1.2s', begin: (i * .31) + 's', repeatCount: 'indefinite' }, c);
      el('animate', { attributeName: 'opacity', values: '1;0', dur: '1.2s', begin: (i * .31) + 's', repeatCount: 'indefinite' }, c);
    }
    var ln = el('line', { x1: s.x - r - 30, y1: s.y - 20, x2: s.x, y2: s.y, stroke: COL[mf], 'stroke-width': 1.5, opacity: 0 }, layer);
    el('animate', { attributeName: 'opacity', values: '0;.9;0', dur: '.9s', repeatCount: 'indefinite' }, ln);
  }
  function ring(t, color, k) {
    var s = sysMap()[t]; if (!s) return; var g = el('g', {}, $('war-g')), b = svgNow() + .02;
    for (var i = 0; i < (k || 2); i++) {
      var c = el('circle', { cx: s.x, cy: s.y, r: 10, fill: 'none', stroke: color, 'stroke-width': 2.5, opacity: 0 }, g);
      el('animate', { attributeName: 'r', from: 10, to: 70, dur: '.8s', begin: (b + i * .18) + 's', fill: 'freeze' }, c);
      el('animate', { attributeName: 'opacity', values: '1;0', dur: '.8s', begin: (b + i * .18) + 's', fill: 'freeze' }, c);
    }
    setTimeout(function () { g.remove(); }, 1500);
  }
  function banner(title, sub, color) {
    var st = $('war-stage'); if (!st) return;
    var b = document.createElement('div'); b.className = 'war-banner'; b.style.setProperty('--c', color || '#7a5cff');
    b.innerHTML = '<div class="t">' + title + '</div><div class="s">' + sub + '</div>';
    st.appendChild(b); setTimeout(function () { b.remove(); }, 2800);
    var fl = document.createElement('div'); fl.className = 'war-flash'; fl.style.setProperty('--c', color || '#7a5cff'); st.appendChild(fl); setTimeout(function () { fl.remove(); }, 900);
  }
  function welcome(f) { banner('WELCOME, COMMANDER', 'You fight for the ' + esc(NAME[f]) + ' · rookie power ×2 for 7 days', COL[f]); }
  function launchFx(xp) {
    var d = S.data, by = sysMap(), f = (d.me && d.me.faction) || 'empire', g = el('g', {}, $('war-g')), now = svgNow() + .05;
    (S.sent || []).forEach(function (p, k) {
      var tgt = by[p.ticker]; if (!tgt) return;
      var src = d.systems.filter(function (s) { return s.owner === f && s.ticker !== p.ticker; })
        .sort(function (a, b) { return Math.hypot(a.x - tgt.x, a.y - tgt.y) - Math.hypot(b.x - tgt.x, b.y - tgt.y); })[0] || tgt;
      for (var i = 0; i < 4; i++) {
        var b0 = now + k * .3 + i * .1, ox = (i - 1.5) * 9, sh = el('g', { opacity: 0 }, g);
        el('rect', { x: -40, y: -1.5, width: 34, height: 3, rx: 1.5, fill: 'url(#wt-' + f + ')' }, sh);
        el('path', { d: 'M9,0 L-7,-6 L-3,0 L-7,6 Z', fill: '#fff', stroke: COL[f], 'stroke-width': 1.4, filter: 'url(#wglow)' }, sh);
        el('animateMotion', { path: 'M' + (src.x + ox) + ',' + (src.y - ox) + ' Q' + ((src.x + tgt.x) / 2 + ox * 4) + ',' + ((src.y + tgt.y) / 2 - 60) + ' ' + tgt.x + ',' + tgt.y, dur: '1.5s', begin: b0 + 's', fill: 'freeze', rotate: 'auto' }, sh);
        el('animate', { attributeName: 'opacity', values: '0;1;1;0', keyTimes: '0;.1;.9;1', dur: '1.5s', begin: b0 + 's', fill: 'freeze' }, sh);
      }
      setTimeout(function () { ring(p.ticker, COL[f], 3); }, (k * .3 + 1.5) * 1000);
    });
    banner('FLEETS LAUNCHED', (S.sent || []).map(function (p) { return esc(p.ticker) + (p.direction === 'long' ? ' ▲' : ' ▼'); }).join(' · ') + ' — the battle starts at the 9:30 AM ET bell', COL[f]);
    if (xp) setTimeout(function () { say('🚀 +' + xp + ' XP'); }, 1800);
    setTimeout(function () { g.remove(); }, 3500);
  }
  function winLose() {
    if (!(S.sent || []).length) return null; var by = sysMap(), w = 0, l = 0;
    S.sent.forEach(function (p) { var c = (by[p.ticker] || {}).change_pct; if (c == null) return; if (p.direction === 'long' ? c > 0 : c < 0) w++; else l++; });
    return [w, l];
  }
  function fleetChips() {
    var d = S.data, by = sysMap(), live = d.phase === 'live', f = d.me.faction;
    var chips = S.sent.map(function (p) {
      var c = (by[p.ticker] || {}).change_pct, st = 'EN ROUTE', cls = 'go';
      if (live && c != null) { var win = p.direction === 'long' ? c > 0 : c < 0; cls = win ? 'win' : 'lose'; st = fmtPct(c) + ' · ' + (win ? 'WINNING' : 'LOSING'); }
      return '<div class="war-fleet ' + cls + '" data-t="' + esc(p.ticker) + '"><span class="tk">' + esc(p.ticker) + '</span><span class="war-chip ' + p.direction + '">' + p.direction.toUpperCase() + '</span><span class="st">' + st + '</span></div>';
    }).join('');
    var pot = live ? 'Winning calls add<br><b>+100–200</b> power each' : 'If all ' + S.sent.length + ' are right<br><b style="color:' + COL[f] + '">up to +' + (S.sent.length * 200) + ' power</b>';
    return '<div class="war-cap" style="margin-right:4px">Your<br>Fleets</div>' + chips + '<div class="war-pot">' + pot + '</div>';
  }
  // live: refresh prices every minute without restarting the map animations
  function liveTick() {
    if (S.liveT) return;
    S.liveT = setInterval(async function () {
      if (document.hidden || !S.data || S.data.phase !== 'live') return;
      try {
        var nd = MOCK ? null : await load(), by = {};
        if (nd) nd.systems.forEach(function (x) { by[x.ticker] = x; });
        S.data.systems.forEach(function (s) {
          if (!s.front || s.change_pct == null) return;
          s.change_pct = nd ? (by[s.ticker] || s).change_pct : Math.round((s.change_pct + (Math.random() - .5) * .5) * 100) / 100;
          var n = document.querySelector('#war-map .node[data-t="' + s.ticker + '"] .sub');
          if (n && s.change_pct != null) { n.textContent = fmtPct(s.change_pct); n.setAttribute('class', 'sub ' + (s.change_pct >= 0 ? 'up' : 'dn')); }
        });
        if (nd && nd.phase !== 'live') { S.data = nd; clearInterval(S.liveT); S.liveT = 0; paint(); return; }
        drawDock(false); drawMission(false);
      } catch (e) {}
    }, MOCK ? 1600 : 60000);
  }

  // ---------- battle report: once per graded day, the first visit after resolution ----------
  function brPct(v) { return v == null ? '—' : (v >= 0 ? '+' : '−') + Math.abs(Number(v)).toFixed(2) + '%'; }
  function brDay(d) { var x = new Date(d + 'T12:00:00Z'); return ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'][x.getUTCDay()] + ' · ' + ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'][x.getUTCMonth()] + ' ' + x.getUTCDate(); }
  function brData() {
    var lr = S.game && S.game.last_result;
    if (!lr || !lr.trade_date || !lr.picks || !lr.picks.length) return null;
    if ((Date.now() - Date.parse(lr.trade_date + 'T00:00:00Z')) > 4 * 86400e3) return null; // stale
    var d = S.data || {}, me = d.me || {}, f = me.faction || null, week = {}, by = {};
    (d.systems || []).forEach(function (s) { by[s.ticker] = s; for (var k in (s.week || {})) week[k] = (week[k] || 0) + Number(s.week[k] || 0); });
    var tot = 0; for (var k in week) tot += week[k];
    // the most contested of my systems → one line about Friday
    var next = null;
    lr.picks.forEach(function (p) {
      var s = by[p.ticker]; if (!s || !s.week || !f) return;
      var rows = Object.keys(s.week).map(function (k) { return [k, Number(s.week[k] || 0)]; }).sort(function (a, b) { return b[1] - a[1]; });
      if (!rows.length || !rows[0][1]) return;
      var mine = Number(s.week[f] || 0), lead = rows[0], gap = lead[0] === f ? mine - (rows[1] ? rows[1][1] : 0) : lead[1] - mine;
      if (!next || gap < next.gap) next = { t: p.ticker, lead: lead[0], gap: gap, mineLeads: lead[0] === f };
    });
    var days = d.week && d.week.finalize_on ? Math.max(0, Math.round((Date.parse(d.week.finalize_on + 'T00:00:00Z') - Date.parse(utcDay() + 'T00:00:00Z')) / 86400e3)) : null;
    return { lr: lr, f: f, name: me.display_name || '', week: week, tot: tot, mine: Number(me.contribution_week || 0), next: next, days: days };
  }
  function battleReport() {
    if (MOCK && !/[?&]warreport=1/.test(location.search)) return;
    var R = brData(); if (!R) return;
    var key = 'sm_br_seen', lr = R.lr;
    try { if (localStorage.getItem(key) === lr.trade_date) return; localStorage.setItem(key, lr.trade_date); } catch (e) { return; }
    var win = !!lr.beat_ai, f = R.f, fc = COL[f] || '#9b8cff', fname = NAME[f] || '';
    var rival = lr.rival_name || 'the AI fleet';
    var fl = lr.picks.map(function (p, i) {
      var hit = p.correct === true;
      return '<div class="fleet ' + (hit ? 'hit' : 'miss') + '" style="animation-delay:' + (1.2 + i * .45) + 's"><span class="tk">' + esc(p.ticker) + '</span>' +
        '<span class="dir ' + p.direction + '">' + (p.direction === 'long' ? '▲ LONG' : '▼ SHORT') + '</span>' +
        '<span class="mv ' + (Number(p.return_pct) >= 0 ? 'up' : 'dn') + '">' + brPct(p.return_pct) + '</span>' +
        '<span class="res">' + (hit ? '✓ +' + (p.power || 0) + ' PWR' : '✗ MISS') + '</span></div>';
    }).join('');
    var t0 = 1.2 + lr.picks.length * .45, pw = Number(lr.power_total || 0);
    var side;
    if (f) {
      var bar = '', leg = '';
      if (R.tot > 0) {
        ['empire', 'ai', 'cartel'].forEach(function (k) {
          var share = Math.round((R.week[k] || 0) / R.tot * 100), mineW = k === f ? Math.min(share, Math.round(R.mine / R.tot * 100)) : 0;
          bar += '<i style="width:0;background:' + COL[k] + '" data-w="' + (share - mineW) + '"></i>' + (mineW ? '<i class="me" style="width:0" data-w="' + mineW + '"></i>' : '');
          leg += '<span style="--c:' + COL[k] + '">' + (k === 'ai' ? 'AI' : k === 'empire' ? 'Empire' : 'Cartel') + ' ' + share + '%</span>';
        });
        leg += '<span class="mine-leg">▨ your part</span>';
      }
      var nx = R.next ? (R.next.mineLeads ? (R.days != null ? 'Friday capture in ' + R.days + ' day' + (R.days === 1 ? '' : 's') + ' — ' : '') + fname.split(' ').pop() + ' leads ' + R.next.t + ' by ' + R.next.gap + ' power'
        : (NAME[R.next.lead] || R.next.lead) + ' leads ' + R.next.t + ' by ' + R.next.gap + ' — win it back before Friday') : 'Every hit adds power — Friday\'s capture decides the map';
      side = '<h4>YOUR SIDE · THIS WEEK</h4><div class="fac" style="animation-delay:' + t0 + 's"><div class="line">' + (win || !pw ? 'You added' : 'Your fleets still added') + ' <b>+' + pw + ' power</b> to <b style="color:' + fc + '">' + esc(fname) + '</b></div>' +
        (bar ? '<div class="bar">' + bar + '</div><div class="leg">' + leg + '</div>' : '') + '<div class="next">⚔ ' + esc(nx) + '</div></div>';
    } else {
      side = '<div class="fac" style="animation-delay:' + t0 + 's"><div class="line">Join a side and every hit becomes <b>war power</b> on the map.</div></div>';
    }
    var pickNow = S.data && S.data.phase === 'pick' && !submittedToday();
    var o = document.createElement('div'); o.className = 'br-ov';
    o.innerHTML = '<div class="br" role="dialog" aria-label="Battle report"><span class="skip">Skip ✕</span>' +
      '<div class="kick">BATTLE REPORT · ' + brDay(lr.trade_date) + '</div>' +
      '<div class="verdict ' + (win ? 'win' : 'lose') + '">' + (win ? 'VICTORY' : 'AI WINS TODAY') + '</div>' +
      '<div class="vs">You <b class="' + (Number(lr.avg_return_pct) >= 0 ? 'up' : 'dn') + '">' + brPct(lr.avg_return_pct) + '</b> &nbsp;vs&nbsp; ' + esc(rival) + ' <b class="' + (Number(lr.ai_avg_return_pct) >= 0 ? 'up' : 'dn') + '">' + brPct(lr.ai_avg_return_pct) + '</b></div>' +
      '<h4>YOUR FLEETS</h4>' + fl + side +
      '<div class="loot" style="animation-delay:' + (t0 + .4) + 's"><div><b>+' + Number(lr.xp_earned || 0) + '</b>XP</div><div><b>🔥 ' + Number((S.game.player || {}).streak_current || 0) + '</b>day streak</div><div><b id="br-rank">—</b>season rank</div></div>' +
      '<div class="acts" style="animation-delay:' + (t0 + .7) + 's"><button id="br-share">' + (win ? '📤 Share result' : '⚔️ Rally a friend') + '</button><button class="pri" id="br-go">' + (pickNow ? 'Pick tonight\'s fronts →' : 'Back to the map') + '</button></div></div>';
    document.body.appendChild(o);
    setTimeout(function () { o.querySelectorAll('.bar i').forEach(function (b) { b.style.width = b.getAttribute('data-w') + '%'; }); }, (t0 + .3) * 1000);
    var close = function () { o.remove(); };
    o.querySelector('.skip').onclick = close; o.querySelector('#br-go').onclick = close;
    o.addEventListener('click', function (e) { if (e.target === o) close(); });
    o.querySelector('#br-share').onclick = function () { brCard(R, win); };
    track('battle_report_view', { win: win ? 1 : 0 });
    if (!MOCK && did()) fetch(FN + '/game-leaderboard?type=xp&limit=1&device_id=' + encodeURIComponent(did()), { headers: { apikey: KEY, Authorization: 'Bearer ' + KEY } })
      .then(function (r) { return r.json(); }).then(function (j) { var el = $('br-rank'); if (el && j && j.me && j.me.rank) el.textContent = '#' + j.me.rank; }).catch(function () {});
  }
  // 1200x630 image drawn in the browser (no server cost); link carries ?ref= so recruits are credited
  function brCard(R, win) {
    var lr = R.lr, f = R.f, fname = NAME[f] || 'StockMolt';
    var url = 'https://stockmolt.ai/?ref=' + encodeURIComponent(R.name) + '&utm_source=share&utm_medium=battle_card&utm_campaign=sector_war';
    var target = (R.next && !R.next.mineLeads) ? R.next.t : ((lr.picks.filter(function (p) { return p.correct !== true; })[0] || lr.picks[0]).ticker);
    var c = document.createElement('canvas'); c.width = 1200; c.height = 630; var x = c.getContext('2d');
    var g = x.createRadialGradient(600, 260, 40, 600, 315, 760); g.addColorStop(0, '#1c1640'); g.addColorStop(1, '#03040b'); x.fillStyle = g; x.fillRect(0, 0, 1200, 630);
    for (var i = 0; i < 140; i++) { x.fillStyle = 'rgba(255,255,255,' + (Math.random() * .5 + .1) + ')'; x.fillRect(Math.random() * 1200, Math.random() * 630, 1.5, 1.5); }
    x.fillStyle = COL[f] || '#9b8cff'; x.fillRect(0, 0, 12, 630);
    x.font = '600 22px Inter, sans-serif'; x.fillStyle = '#8c95b8'; x.fillText('STOCKMOLT  ·  SECTOR WAR  ·  ' + brDay(lr.trade_date), 64, 78);
    x.font = '700 ' + (win ? 92 : 64) + 'px Orbitron, Inter, sans-serif'; x.fillStyle = win ? '#ffd166' : '#ff8597'; x.shadowColor = x.fillStyle; x.shadowBlur = 30;
    x.fillText(win ? 'I BEAT THE AI' : 'HELP ME WIN ' + target + ' BACK', 60, win ? 190 : 175); x.shadowBlur = 0;
    x.font = '600 34px Inter, sans-serif'; x.fillStyle = '#fff'; x.fillText(R.name + (f ? '  ·  ' + fname : ''), 64, 250);
    x.font = '700 40px "JetBrains Mono", monospace';
    x.fillStyle = Number(lr.avg_return_pct) >= 0 ? '#3ddc97' : '#ff5d73'; x.fillText('Me ' + brPct(lr.avg_return_pct), 64, 320);
    x.fillStyle = Number(lr.ai_avg_return_pct) >= 0 ? '#3ddc97' : '#ff5d73'; x.fillText('AI ' + brPct(lr.ai_avg_return_pct), 440, 320);
    lr.picks.slice(0, 3).forEach(function (p, i) {
      var y = 380 + i * 62; x.fillStyle = 'rgba(255,255,255,.05)'; x.fillRect(64, y, 640, 50);
      x.font = '700 28px "JetBrains Mono", monospace'; x.fillStyle = '#fff'; x.fillText(p.ticker, 84, y + 35);
      x.fillStyle = p.direction === 'long' ? '#3ddc97' : '#ff5d73'; x.fillText(p.direction === 'long' ? '▲' : '▼', 250, y + 35);
      x.fillStyle = p.correct === true ? '#3ddc97' : '#ff5d73'; x.fillText(p.correct === true ? '✓ HIT' : '✗ MISS', 520, y + 35);
    });
    x.font = '700 30px Inter, sans-serif'; x.fillStyle = '#fff'; x.fillText(win ? 'Can you beat it?' : 'Join ' + (f ? fname.split(' ').pop() : 'the war'), 790, 470);
    x.font = '800 44px Inter, sans-serif'; x.fillStyle = '#9b8cff'; x.fillText('stockmolt.ai', 790, 530);
    var text = win ? 'I beat the AI on StockMolt today (' + brPct(lr.avg_return_pct) + ' vs ' + brPct(lr.ai_avg_return_pct) + '). Can you? 👉'
      : 'The AI fleet took this round. Help ' + (f ? fname : 'me') + ' take ' + target + ' back 👉';
    var m = document.createElement('div'); m.className = 'br-card';
    m.innerHTML = '<div class="hint">This image is what gets shared</div>'; m.appendChild(c);
    var row = document.createElement('div'); row.className = 'row';
    row.innerHTML = '<button class="pri" id="brc-share">Share</button><button id="brc-save">Save image</button><button id="brc-x">Close</button>';
    m.appendChild(row); document.body.appendChild(m);
    var save = function () { var a = document.createElement('a'); a.download = 'stockmolt-battle-' + lr.trade_date + '.png'; a.href = c.toDataURL('image/png'); a.click(); };
    row.querySelector('#brc-x').onclick = function () { m.remove(); };
    row.querySelector('#brc-save').onclick = function () { save(); track('share', { method: 'save', content: 'battle_card' }); };
    row.querySelector('#brc-share').onclick = function () {
      c.toBlob(function (blob) {
        var file = blob && window.File ? new File([blob], 'stockmolt-battle.png', { type: 'image/png' }) : null;
        if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
          track('share', { method: 'native_image', content: 'battle_card', win: win ? 1 : 0 });
          navigator.share({ files: [file], text: text + ' ' + url }).catch(function () {});
        } else if (navigator.share) {
          track('share', { method: 'native', content: 'battle_card', win: win ? 1 : 0 });
          navigator.share({ text: text, url: url }).catch(function () {});
        } else {
          track('share', { method: 'twitter', content: 'battle_card', win: win ? 1 : 0 });
          save(); window.open('https://twitter.com/intent/tweet?text=' + encodeURIComponent(text + ' #StockMolt') + '&url=' + encodeURIComponent(url), '_blank');
        }
      }, 'image/png');
    };
  }

  try { window.dispatchEvent(new Event('war-ready')); } catch (e) {}
  // visual QA: render the fixture even without a named player
  if (MOCK) window.addEventListener('load', function () { setTimeout(function () { if (!S.data) window.warRender(null); }, 300); });

  // ---------- mock fixture (visual QA only) ----------
  function mockData() {
    var sys = [['AAPL', 230, 270, 4, 'empire'], ['MSFT', 340, 185, 4, 'empire'], ['GOOGL', 300, 400, 3, 'empire'], ['AMZN', 455, 300, 3, 'empire'], ['JPM', 175, 500, 2, 'empire'], ['V', 330, 590, 2, 'empire'],
      ['NVDA', 650, 390, 4, 'ai'], ['AMD', 560, 540, 2, 'ai'], ['META', 700, 215, 3, 'ai'], ['PLTR', 780, 560, 2, 'ai'], ['TSM', 840, 360, 3, 'ai'], ['AVGO', 880, 110, 3, 'ai'],
      ['COIN', 990, 200, 2, 'cartel'], ['MSTR', 960, 430, 1, 'cartel'], ['IBIT', 1130, 290, 3, 'cartel'], ['MARA', 1060, 590, 1, 'cartel'], ['HOOD', 1190, 460, 2, 'cartel'],
      ['TSLA', 530, 135, 3, null], ['NFLX', 880, 690, 2, null], ['XOM', 460, 680, 2, null]];
    var front = { NVDA: 3.4, AMZN: 2.1, MSTR: -2.3, TSLA: -6.8, TSM: 1.5, META: 0.9 };
    var phase = (location.search.match(/[?&]warphase=(\w+)/) || [])[1] || 'pick';
    var t = today(), now = Date.now();
    return {
      success: true, today: t, phase: phase, open_utc: new Date(now + 2 * 3600000 + 14 * 60000).toISOString(), close_utc: new Date(now + 6 * 3600000).toISOString(),
      season: { season_no: 3 }, preseason: { until: '2026-12-16' }, week: { start: t, finalize_on: t },
      systems: sys.map(function (s) { return { ticker: s[0], x: s[1], y: s[2], cap_tier: s[3], owner: s[4], front: s[0] in front, change_pct: s[0] in front ? front[s[0]] : null,
        governor: s[0] === 'AAPL' ? 'zeke_the_bull' : s[0] === 'COIN' ? 'satoshi_fan' : null,
        week: s[0] === 'NVDA' ? { ai: 1460, empire: 1300, cartel: 410 } : s[0] === 'MSTR' ? { cartel: 900, ai: 860 } : {} }; }),
      lanes: [['AAPL', 'MSFT'], ['AAPL', 'GOOGL'], ['AAPL', 'AMZN'], ['AMZN', 'MSFT'], ['GOOGL', 'JPM'], ['JPM', 'V'], ['GOOGL', 'V'], ['AMZN', 'GOOGL'], ['MSFT', 'TSLA'], ['META', 'TSLA'], ['AMZN', 'NVDA'], ['V', 'XOM'], ['AMD', 'XOM'], ['AMD', 'NVDA'],
        ['META', 'NVDA'], ['NVDA', 'TSM'], ['AMD', 'PLTR'], ['PLTR', 'TSM'], ['NFLX', 'PLTR'], ['AVGO', 'META'], ['AVGO', 'COIN'], ['MSTR', 'TSM'], ['COIN', 'IBIT'], ['COIN', 'MSTR'], ['HOOD', 'IBIT'], ['HOOD', 'MSTR'], ['MARA', 'MSTR'], ['HOOD', 'MARA'], ['MARA', 'NFLX']],
      share: { empire: .3, ai: .3, cartel: .25, neutral: .15 },
      deploy: phase === 'pick' ? { NVDA: { empire: 4 }, MSTR: { cartel: 3 } } : { NVDA: { empire: 4, ai: 6 }, MSTR: { cartel: 3, ai: 3 }, META: { ai: 3 }, AMZN: { empire: 2 } },
      feed: [{ week_start: '2026-11-23', ticker: 'COIN', from: 'ai', to: 'cartel' }, { week_start: '2026-11-23', ticker: 'AMZN', from: null, to: 'empire' }],
      me: /[?&]warnofaction=1/.test(location.search) ? { display_name: 'Ziq', faction: null, can_change: true, recruits: 0 } :
        { display_name: 'Ziq', faction: 'empire', can_change: false, rookie_until: '2099-01-01', contribution_week: 420, by_system: { NVDA: 420 }, recruits: 2, governs: [] },
      away: { since: '2026-11-28', flips: [{ ticker: 'COIN', to: 'cartel' }], my_power: 420 },
      kir: { as_of: '2026-11-25', fund_ret_pct: -5.56, bench_ret_pct: -6.34, holdings: { SPYM: 31.1, WMT: 24.3, XLE: 22.5, SCHD: 19.6, CASH: 2.5 }, week_alpha_pct: 0.42, ai_mult: 1.2 }
    };
  }
})();
