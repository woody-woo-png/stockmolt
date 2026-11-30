/* war.js — Sector War map for StockMolt.
 * Entry: window.warRender(gameState) — called at the end of renderGame().
 * Data: POST /functions/v1/war-state. Picks: POST /functions/v1/game-submit-picks (same as the classic UI).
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
  function today() { return new Date().toISOString().slice(0, 10); }
  function did() { try { return (typeof gmDeviceId === 'function') ? gmDeviceId() : localStorage.getItem('sm_device_id'); } catch (e) { return null; } }
  function track(n, p) { try { if (typeof gmTrack === 'function') gmTrack(n, p); } catch (e) {} }
  function say(m) { try { if (typeof toast === 'function') toast(m); } catch (e) {} }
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
    try { localStorage.setItem('sm_war_seen', d.today); } catch (e) {}
    return d;
  }

  // ---------- entry ----------
  window.warRender = async function (gameState) {
    var root = $('war-root'); if (!root || S.busy) return;
    S.busy = true; S.game = gameState || null;
    try {
      S.data = await load();
      root.classList.add('on');
      if (!root.firstChild) build(root);
      paint();
      if (S.data.me && !S.data.me.faction) showFactionModal();
    } catch (e) {
      console.warn('[war] disabled:', e && e.message);
      root.classList.remove('on'); document.body.classList.remove('war-pick');
    } finally { S.busy = false; }
  };

  function submittedToday() { return !!(S.game && S.game.submitted_today) || (MOCK && /[?&]warsubmitted=1/.test(location.search)); }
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
        '<div class="war-hud war-left" id="war-left"></div>' +
        '<div class="war-hud war-right" id="war-right"></div>' +
        '<div class="war-hud war-dock" id="war-dock"></div>' +
        '<div id="war-away"></div>' +
      '</div>';
    stars();
    pan();
    window.addEventListener('resize', function () { if (S.data) { fit(); } });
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
    var pickMode = d.phase === 'pick' && !submittedToday() && d.me && d.me.faction;
    // classic 6-card grid is hidden only when the war dock can actually submit (faction chosen) — unaligned players keep the classic picker
    document.body.classList.toggle('war-pick', !!pickMode);
    if (!S.sel) { var fr = d.systems.filter(function (s) { return s.front; }); S.sel = (fr[0] || d.systems[0]).ticker; }
    drawMap(pickMode);
    drawTop(); drawLeft(); drawRight(pickMode); drawDock(pickMode); drawAway();
    fit();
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
      var pl = 310, pr = 340, pt = 86, pb = 96;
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
      '<div class="war-clock"><div class="war-cap" id="war-clk-l"></div><div class="t" id="war-clk"></div></div>';
    clearInterval(S.clockT);
    var tick = function () {
      var now = Date.now(), lbl, t;
      if (d.phase === 'pick') { lbl = 'Fleets lock in'; t = fmtDur(new Date(d.open_utc) - now); }
      else if (d.phase === 'live') { lbl = 'Battle ends in'; t = fmtDur(new Date(d.close_utc) - now); }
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
    var html = '<div class="war-cap">War Feed</div><div class="war-feed">' +
      lines.slice(0, 3).map(function (l) { return '<div class="war-ev" style="--c:' + l.c + '"><time>' + esc(l.t) + '</time>' + l.h + '</div>'; }).join('') + '</div>';
    html += kirCard();
    if (me && me.faction) {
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
    } else if (d.me && !d.me.faction) {
      act = '<button class="war-btn" id="war-join-btn">Choose your faction</button>';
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
    var msg;
    if (d.me && !d.me.faction) msg = '🛰️ <a href="#" id="war-dock-join" style="color:#ffd166">Choose a faction</a> to send your fleets into the war' + (d.phase === 'pick' && !submittedToday() ? ' — or make today&#39;s picks below without one.' : '.');
    else if (d.phase === 'pick' && submittedToday()) {
      var mp = myPicksLocal();
      msg = '✅ Fleets deployed' + (mp ? ': ' + mp.map(function (p) { return '<b>' + esc(p.ticker) + '</b> ' + (p.direction === 'long' ? '▲' : '▼'); }).join(' · ') : '') + ' — the battle starts at the 9:30 AM ET bell.';
    } else if (d.phase === 'live') msg = '⚡ <b>Battle in progress.</b> Fleets are locked until the 4 PM ET close.';
    else if (d.phase === 'settled') msg = '📊 Today\'s battle is over. Power lands on the map after settlement — next deployment opens pre-market.';
    else msg = '🌙 No battle today. The next front opens pre-market on the next trading day.';
    dock.innerHTML = '<div class="war-dockmsg">' + msg + '</div>';
    var dj = $('war-dock-join'); if (dj) dj.onclick = function (e) { e.preventDefault(); showFactionModal(); };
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
    var pickMode = S.data.phase === 'pick' && !submittedToday() && S.data.me && S.data.me.faction;
    drawMap(pickMode); drawRight(pickMode);
  }
  function setPick(t, dir) {
    if (S.picks[t] === dir) delete S.picks[t];
    else {
      if (!S.picks[t] && Object.keys(S.picks).length >= 3) { say('You have 3 fleets — remove one first'); return; }
      S.picks[t] = dir;
    }
    var pm = true; drawMap(pm); drawRight(pm); drawDock(pm);
  }
  async function launch() {
    var picks = Object.keys(S.picks).map(function (t) { return { ticker: t, direction: S.picks[t] }; });
    if (picks.length !== 3) return;
    var b = $('war-launch'); b.disabled = true; b.textContent = 'Launching…';
    if (MOCK) { say('Mock: fleets launched'); return; }
    try {
      var r = await fetch(FN + '/game-submit-picks', { method: 'POST', headers: HDR, body: JSON.stringify({ device_id: did(), picks: picks }) });
      var res = await r.json();
      if (!res.success) { say(res.error || 'Launch failed'); b.disabled = false; b.textContent = 'Launch Fleets'; return; }
      try {
        Object.keys(localStorage).forEach(function (k) { if (k.indexOf('sm_game_picks_') === 0 && k !== 'sm_game_picks_' + today()) localStorage.removeItem(k); });
        localStorage.setItem('sm_game_picks_' + today(), JSON.stringify(picks));
      } catch (e) {}
      try { if (typeof gmXpFlash === 'function') gmXpFlash(res.xp_awarded); } catch (e) {}
      track('submit_picks', { via: 'war_map' });
      say('🚀 Fleets launched! +' + res.xp_awarded + ' XP');
      S.picks = {};
      setTimeout(function () { if (typeof renderGame === 'function') renderGame(); }, 650);
    } catch (e) { say('Connection failed — try again'); b.disabled = false; b.textContent = 'Launch Fleets'; }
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
      ' <a href="#" id="war-later" style="color:#9aa5d6">Decide later</a></div></div>';
    document.body.appendChild(m);
    $('war-later').onclick = function (e) { e.preventDefault(); m.remove(); };
    m.querySelectorAll('.war-fopt').forEach(function (o) { o.onclick = function () { join(o.getAttribute('data-f'), m); }; });
  }
  async function join(f, modal) {
    if (MOCK) { modal.remove(); S.data.me.faction = f; paint(); return; }
    var ref = null; try { ref = localStorage.getItem('sm_ref'); } catch (e) {}
    try {
      var r = await fetch(FN + '/war-join', { method: 'POST', headers: HDR, body: JSON.stringify({ device_id: did(), faction: f, ref: ref }) });
      var res = await r.json();
      if (!res.success) { say(res.error || 'Could not join'); return; }
      try { localStorage.removeItem('sm_ref'); } catch (e) {}
      track('join_faction', { faction: f, recruited: !!res.recruited });
      modal.remove();
      say('Welcome to the ' + NAME[f] + '!');
      S.data = await load(); paint();
    } catch (e) { say('Connection failed — try again'); }
  }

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
