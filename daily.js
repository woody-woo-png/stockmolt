/* StockMolt Daily — the front door. One round per US market day:
 * 3 stocks, call each UP or DOWN before the open, results after the close, most correct calls beats the AI.
 * No signup: a player row is created only when someone locks in (never on page view).
 * Practice round = the last finished round, scored instantly. Sector War (war.js) stays one tap away.
 * Data: public REST (pool, AI calls, rival) + game-state / game-submit-picks.
 */
(function () {
  'use strict';
  var BASE = 'https://oyatbvqpilvbhqpiafwp.supabase.co';
  var FN = BASE + '/functions/v1', REST = BASE + '/rest/v1';
  var KEY = 'sb_publishable_8-tR6LbXU-l0qdgFmYnH-A_WxSuuBi0';
  var HDR = { 'Content-Type': 'application/json', apikey: KEY, Authorization: 'Bearer ' + KEY };
  var SEASON_START = '2026-12-01';
  var AI_STATS_FROM = '2026-12-03'; // earlier AI calls were coin flips (retired model) — not counted
  // NYSE full-day closures — keep in sync with supabase/functions/_shared/market_hours.ts
  var HOL = ['2026-01-01', '2026-01-19', '2026-02-16', '2026-04-03', '2026-05-25', '2026-06-19', '2026-07-03', '2026-09-07', '2026-11-26', '2026-12-25',
    '2027-01-01', '2027-01-18', '2027-02-15', '2027-03-26', '2027-05-31', '2027-06-18', '2027-07-05', '2027-09-06', '2027-11-25', '2027-12-24'];
  var NAMES = { AAPL: 'Apple', MSFT: 'Microsoft', GOOGL: 'Alphabet', AMZN: 'Amazon', JPM: 'JPMorgan', V: 'Visa', NVDA: 'Nvidia', AMD: 'AMD',
    META: 'Meta', PLTR: 'Palantir', TSM: 'TSMC', AVGO: 'Broadcom', COIN: 'Coinbase', MSTR: 'Strategy', IBIT: 'Bitcoin ETF', MARA: 'MARA',
    HOOD: 'Robinhood', TSLA: 'Tesla', NFLX: 'Netflix', XOM: 'Exxon' };

  var D = { game: null, pools: {}, ai: {}, rival: {}, rivalName: {}, aiSeason: null, warm: {}, sel: {}, busy: false, err: '' };
  var timer = 0, liveT = 0;

  // ── tiny helpers
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function utcDay() { return new Date().toISOString().slice(0, 10); }
  function addDay(d, n) { var x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); }
  function isTD(d) { var w = new Date(d + 'T00:00:00Z').getUTCDay(); return w !== 0 && w !== 6 && HOL.indexOf(d) < 0; }
  function nyOff(d) {
    try {
      var p = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', timeZoneName: 'shortOffset' }).formatToParts(new Date(d + 'T12:00:00Z'));
      for (var i = 0; i < p.length; i++) if (p[i].type === 'timeZoneName') { var m = p[i].value.match(/GMT([+-]\d+)/); if (m) return -parseInt(m[1], 10); }
    } catch (e) {}
    return 5;
  }
  function openAt(d) { return Date.parse(d + 'T00:00:00Z') + ((9 + nyOff(d)) * 60 + 30) * 60000; }
  function closeAt(d) { return Date.parse(d + 'T00:00:00Z') + (16 + nyOff(d)) * 3600000; }
  function resultsAt(d) { return Date.parse(d + 'T21:30:00Z') + 10 * 60000; } // resolve cron 21:30 UTC
  function roundNo(d) { var n = 0, x = SEASON_START; while (x <= d) { if (isTD(x)) n++; x = addDay(x, 1); if (n > 999) break; } return n; }
  function did() { try { return localStorage.getItem('sm_device_id'); } catch (e) { return null; } }
  function lsGet(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function track(n, p) { try { if (typeof gmTrack === 'function') gmTrack(n, p || {}); } catch (e) {} }
  function toast(m) { try { if (typeof showToast === 'function') showToast(m); } catch (e) {} }
  function pct(v) { return v == null || isNaN(v) ? '—' : (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(2) + '%'; }
  function money(v) { return v == null ? '' : '$' + Number(v).toFixed(2); }
  function dur(ms) {
    ms = Math.max(0, ms); var h = Math.floor(ms / 3600000), m = Math.floor(ms % 3600000 / 60000), s = Math.floor(ms % 60000 / 1000);
    return (h ? h + 'h ' : '') + (h || m ? m + 'm ' : '') + (h ? '' : s + 's');
  }
  function local(ms) { try { return new Date(ms).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' }); } catch (e) { return new Date(ms).toISOString().slice(0, 16).replace('T', ' ') + ' UTC'; } }
  function dayLabel(d) { var x = new Date(d + 'T12:00:00Z'); return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][x.getUTCDay()] + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][x.getUTCMonth()] + ' ' + x.getUTCDate(); }
  // the same 3 stocks for everyone in a round (seeded by date) — that is what makes results comparable and shareable
  function three(d) {
    var rows = (D.pools[d] || []).map(function (r) { return r.ticker; }).sort();
    var seed = parseInt(d.replace(/-/g, ''), 10) % 2147483647 || 1;
    for (var i = rows.length - 1; i > 0; i--) { seed = seed * 16807 % 2147483647; var j = seed % (i + 1); var t = rows[i]; rows[i] = rows[j]; rows[j] = t; }
    return rows.slice(0, 3);
  }
  function row(d, t) { var p = D.pools[d] || []; for (var i = 0; i < p.length; i++) if (p[i].ticker === t) return p[i]; return null; }
  function move(d, t, live) { // raw % move of the stock (not direction-adjusted)
    var r = row(d, t); if (!r || r.entry_price == null) return null;
    var x = live ? (r.exit_price != null ? r.exit_price : r.live_price) : r.exit_price;
    if (x == null) return null; return (Number(x) - Number(r.entry_price)) / Number(r.entry_price) * 100;
  }
  function ret(dir, mv) { return mv == null ? null : (dir === 'long' ? mv : -mv); }
  async function rest(q) { var r = await fetch(REST + '/' + q, { headers: { apikey: KEY } }); if (!r.ok) throw new Error('rest ' + r.status); return r.json(); }

  // ── my calls for a round: this device's record first, then the server's last result
  function normPicks(v) {
    if (!v) return null; var o = {};
    if (Array.isArray(v)) v.forEach(function (p) { if (p && p.ticker) o[p.ticker] = p.direction; }); else for (var k in v) o[k] = v[k];
    return Object.keys(o).length ? o : null;
  }
  function mine(d) {
    var o = normPicks(lsGet('sm_daily_picks_' + d)) || normPicks(lsGet('sm_game_picks_' + d));
    if (!o && D.game && D.game.last_result && D.game.last_result.trade_date === d) o = normPicks(D.game.last_result.picks);
    return o;
  }
  function saveMine(d, picks) {
    try {
      Object.keys(localStorage).forEach(function (k) { if (k.indexOf('sm_daily_picks_') === 0 && k.slice(15) < addDay(utcDay(), -14)) localStorage.removeItem(k); });
    } catch (e) {}
    lsSet('sm_daily_picks_' + d, picks);
    lsSet('sm_game_picks_' + d, Object.keys(picks).map(function (t) { return { ticker: t, direction: picks[t] }; })); // war map shows my fleets
  }

  // score a set of calls against the closes (or live prices); AI compared on the same tickers
  function score(d, picks, live) {
    var ai = D.ai[d] || {}, rows = [], me = 0, bot = 0, meSum = 0, botSum = 0, n = 0, botN = 0, done = true;
    Object.keys(picks).forEach(function (t) {
      var mv = move(d, t, live); if (live && mv != null && Math.abs(mv) < 0.005) mv = null; // flat = undecided while live
      var r = ret(picks[t], mv), ar = ai[t] ? ret(ai[t], mv) : null;
      if (mv == null) done = false;
      if (r != null) { n++; meSum += r; if (r > 0) me++; }
      if (ar != null) { botN++; botSum += ar; if (ar > 0) bot++; }
      rows.push({ t: t, dir: picks[t], mv: mv, ok: r == null ? null : r > 0, aiDir: ai[t] || null, aiOk: ar == null ? null : ar > 0 });
    });
    var avgMe = n ? meSum / n : 0, avgBot = botN ? botSum / botN : 0;
    var verdict = !botN ? 'solo' : me > bot ? 'win' : me < bot ? 'lose' : avgMe > avgBot ? 'win' : avgMe < avgBot ? 'lose' : 'draw';
    return { rows: rows, me: me, bot: bot, n: rows.length, verdict: verdict, done: done };
  }
  function grid(rows, who) { return rows.map(function (r) { var ok = who === 'ai' ? r.aiOk : r.ok; return ok == null ? '⬜' : ok ? '🟩' : '🟥'; }).join(''); }

  // ── data
  async function load() {
    var since = addDay(utcDay(), -12);
    var res = await Promise.all([
      rest('game_ticker_pool?select=trade_date,ticker,entry_price,exit_price,live_price,live_price_at&trade_date=gte.' + since + '&order=trade_date'),
      rest('game_ai_pick?select=trade_date,ticker,direction&trade_date=gte.' + since),
      rest('game_daily_rival?select=trade_date,agent_id&trade_date=gte.' + since).catch(function () { return []; }),
      rest('game_ai_pick?select=correct&trade_date=gte.' + AI_STATS_FROM + '&correct=not.is.null').catch(function () { return null; })
    ]);
    D.pools = {}; res[0].forEach(function (r) { (D.pools[r.trade_date] = D.pools[r.trade_date] || []).push(r); });
    D.ai = {}; res[1].forEach(function (r) { (D.ai[r.trade_date] = D.ai[r.trade_date] || {})[r.ticker] = r.direction; });
    D.rival = {}; res[2].forEach(function (r) { D.rival[r.trade_date] = r.agent_id; });
    if (res[3]) { var c = 0; res[3].forEach(function (r) { if (r.correct) c++; }); D.aiSeason = { c: c, n: res[3].length }; }
    var ids = Object.keys(D.rival).map(function (k) { return D.rival[k]; }).filter(function (v, i, a) { return v && a.indexOf(v) === i; });
    if (ids.length) {
      try { (await rest('agents?select=id,name&id=in.(' + ids.join(',') + ')')).forEach(function (a) { D.rivalName[a.id] = a.name; }); } catch (e) {}
    }
  }
  function rivalOf(d) { return D.rivalName[D.rival[d]] || 'the AI'; }
  function phase() {
    var now = Date.now(), dates = Object.keys(D.pools).sort(), o = { round: null, live: null, last: null };
    for (var i = 0; i < dates.length; i++) {
      var d = dates[i], rows = D.pools[d], done = rows.every(function (r) { return r.exit_price != null; });
      if (done) o.last = d;
      else if (now < openAt(d)) { if (!o.round) o.round = d; } // entry may still be pending (filled at the prior close)
      else o.live = d; // opened, not resolved yet (live or tallying)
    }
    return o;
  }

  // ── player (created only when someone locks in)
  async function ensurePlayer() {
    var id = did(); if (id) return id;
    var cand = window.crypto && crypto.randomUUID ? crypto.randomUUID() : 'dev-' + Date.now() + '-' + Math.random().toString(36).slice(2);
    var body = { device_id: cand };
    for (var i = 0; i < 2; i++) {
      var r = await fetch(FN + '/game-state', { method: 'POST', headers: HDR, body: JSON.stringify(body) }), s = await r.json();
      if (s && s.error === 'network_has_accounts') { body.confirm_new = true; continue; } // shared networks are normal — never block a real person
      if (s && s.error === 'too_many_signups') throw new Error('Too many new players from this network today. Try again tomorrow.');
      if (!s || !s.success) throw new Error('Could not start — please try again.');
      try { localStorage.setItem('sm_device_id', cand); } catch (e) {}
      D.game = s; track('sign_up', { via: 'daily' });
      return cand;
    }
    throw new Error('Could not start — please try again.');
  }
  async function lockIn(d) {
    var ts = three(d);
    if (ts.some(function (t) { return !D.sel[t]; }) || D.busy) return;
    D.busy = true; D.err = ''; paint();
    try {
      var id = await ensurePlayer();
      var picks = ts.map(function (t) { return { ticker: t, direction: D.sel[t] }; });
      var r = await fetch(FN + '/game-submit-picks', { method: 'POST', headers: HDR, body: JSON.stringify({ device_id: id, picks: picks }) });
      var s = await r.json();
      if (!s.success && !/already locked/i.test(s.error || '')) throw new Error(s.error || 'Could not lock in — try again.');
      var o = {}; picks.forEach(function (p) { o[p.ticker] = p.direction; }); saveMine(d, o);
      D.sel = {}; track('daily_lock', { round: roundNo(d) });
      try { if (typeof gmXpFlash === 'function' && s.xp_awarded) gmXpFlash(s.xp_awarded); } catch (e) {}
      D.justLocked = d;
    } catch (e) { D.err = e.message || 'Connection failed — try again.'; }
    D.busy = false; paint();
  }

  // ── share
  function shareUrl(medium) {
    var nm = D.game && D.game.player && D.game.player.display_name;
    return 'https://stockmolt.ai/?' + (nm ? 'ref=' + encodeURIComponent(nm) + '&' : '') + 'utm_source=share&utm_medium=' + medium + '&utm_campaign=daily';
  }
  function share(text, medium) {
    var url = shareUrl(medium), full = text + '\n' + url;
    track('daily_share', { medium: medium });
    if (navigator.share && /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent)) { navigator.share({ text: text, url: url }).catch(function () {}); return; }
    var done = function () { toast('Copied — paste it anywhere'); };
    if (navigator.clipboard) navigator.clipboard.writeText(full).then(done).catch(function () { window.prompt('Copy this:', full); });
    else window.prompt('Copy this:', full);
  }
  function resultText(d, S) {
    var head = S.verdict === 'win' ? 'I beat the AI 🏆' : S.verdict === 'lose' ? 'The AI got me this time 🤖' : 'Tied with the AI 🤝';
    var st = D.game && D.game.player && D.game.player.streak_current;
    return 'StockMolt Daily #' + roundNo(d) + '\nMe ' + grid(S.rows, 'me') + ' ' + S.me + '/' + S.n + '\nAI ' + grid(S.rows, 'ai') + ' ' + S.bot + '/' + S.n + '\n' + head + (st > 1 ? ' 🔥' + st : '');
  }

  // ── views
  function arrow(dir) { return dir === 'long' ? '▲' : '▼'; }
  function word(dir) { return dir === 'long' ? 'UP' : 'DOWN'; }
  function vResult(d) {
    var p = mine(d); if (!p) return '';
    var S = score(d, p, false);
    var big = S.verdict === 'win' ? 'YOU BEAT THE AI' : S.verdict === 'lose' ? 'THE AI WINS THIS ONE' : S.verdict === 'draw' ? 'DEAD EVEN' : 'ROUND SCORED';
    try { localStorage.setItem('sm_br_seen', d); } catch (e) {} // the war map's battle report should not repeat this
    return '<section class="dl-card dl-res ' + S.verdict + '"><div class="dl-kick">ROUND #' + roundNo(d) + ' RESULT · ' + dayLabel(d) + '</div>' +
      '<div class="dl-verdict">' + big + '</div>' +
      '<div class="dl-grid"><div><span>You</span><b>' + grid(S.rows, 'me') + '</b><em>' + S.me + '/' + S.n + '</em></div>' +
      '<div><span>' + esc(rivalOf(d)) + ' <i>AI</i></span><b>' + grid(S.rows, 'ai') + '</b><em>' + S.bot + '/' + S.n + '</em></div></div>' +
      '<div class="dl-rows">' + S.rows.map(function (r) {
        return '<div class="dl-rr"><b>' + esc(r.t) + '</b><span class="' + (r.mv >= 0 ? 'up' : 'dn') + '">' + pct(r.mv) + '</span>' +
          '<span class="' + (r.ok ? 'ok' : 'no') + '">You ' + arrow(r.dir) + (r.ok ? ' ✓' : ' ✗') + '</span>' +
          '<span class="' + (r.aiOk ? 'ok' : 'no') + '">AI ' + (r.aiDir ? arrow(r.aiDir) + (r.aiOk ? ' ✓' : ' ✗') : '—') + '</span></div>';
      }).join('') + '</div>' +
      (D.game && D.game.player && D.game.player.streak_current > 1 ? '<div class="dl-streak">🔥 ' + D.game.player.streak_current + '-day streak — keep it alive tonight</div>' : '') +
      '<button class="dl-btn pri" data-act="share-res" data-d="' + d + '">📤 Share result</button></section>';
  }
  function vRound(d) {
    var ts = three(d), p = mine(d), no = roundNo(d), open = openAt(d);
    if (D.game && D.game.submitted_today && D.game.open_round === d && !p) p = {}; // locked on another screen
    if (p) {
      var keys = Object.keys(p), ai = D.ai[d] || {}, diff = keys.filter(function (t) { return ai[t] && ai[t] !== p[t]; }).length;
      var callTxt = keys.map(function (t) { return arrow(p[t]); }).join('');
      return '<section class="dl-card dl-locked' + (D.justLocked === d ? ' pop' : '') + '"><div class="dl-kick">ROUND #' + no + ' · ' + dayLabel(d) + ' SESSION</div>' +
        '<h2>🔒 Locked in</h2><p class="dl-sub">vs <b>' + esc(rivalOf(d)) + '</b>, today\'s AI</p>' +
        (keys.length ? '<div class="dl-vs">' + keys.map(function (t) {
          var a = ai[t];
          return '<div class="dl-vsr"><b>' + esc(t) + '</b><span class="you ' + p[t] + '">You ' + arrow(p[t]) + ' ' + word(p[t]) + '</span>' +
            '<span class="bot ' + (a || '') + (a && a !== p[t] ? ' clash' : '') + '">AI ' + (a ? arrow(a) + ' ' + word(a) : '🔒 at close') + '</span></div>';
        }).join('') + '</div>' +
        '<p class="dl-note">' + (!Object.keys(ai).length ? 'The AI locks in its calls at the US close — they appear here then.' : diff ? 'You and the AI disagree on <b>' + diff + '</b> — ' + (diff === 1 ? 'that one decides' : 'those decide') + ' it.' : 'You and the AI called it the same way — the tiebreak is the size of the move.') + '</p>' : '') +
        '<div class="dl-cd">Market opens in <b data-cd="' + open + '"></b> · results ' + esc(local(resultsAt(d))) + ' (your time)</div>' +
        (keys.length ? '<button class="dl-btn" data-act="share-lock" data-calls="' + callTxt + '" data-d="' + d + '">📣 Dare a friend to beat it</button>' : '') +
        '</section>';
    }
    var ready = ts.every(function (t) { return D.sel[t]; });
    return '<section class="dl-card dl-play"><div class="dl-kick">ROUND #' + no + ' · ' + dayLabel(d) + ' SESSION</div>' +
      '<h2>Up or down?</h2><p class="dl-sub">Call 3 stocks before the US market opens. Beat <b>' + esc(rivalOf(d)) + '</b>, today\'s AI.</p>' +
      ts.map(function (t) {
        var r = row(d, t), s = D.sel[t];
        return '<div class="dl-stock"><div class="dl-tk"><b>' + esc(t) + '</b><span>' + esc(NAMES[t] || '') + (r && r.entry_price != null ? ' · ' + money(r.entry_price) : ' · from today\'s close') + '</span></div>' +
          '<div class="dl-pick"><button class="up' + (s === 'long' ? ' on' : '') + '" data-act="sel" data-t="' + t + '" data-v="long" aria-pressed="' + (s === 'long') + '">▲ UP</button>' +
          '<button class="dn' + (s === 'short' ? ' on' : '') + '" data-act="sel" data-t="' + t + '" data-v="short" aria-pressed="' + (s === 'short') + '">▼ DOWN</button></div></div>';
      }).join('') +
      (D.err ? '<div class="dl-err">' + esc(D.err) + '</div>' : '') +
      '<button class="dl-btn pri big" data-act="lock" data-d="' + d + '"' + (ready && !D.busy ? '' : ' disabled') + '>' + (D.busy ? 'Locking in…' : ready ? 'Lock in my calls' : 'Pick all 3 to lock in') + '</button>' +
      '<div class="dl-cd">Locks in <b data-cd="' + open + '"></b> · ' + esc(local(open)) + ' your time</div>' +
      '<div class="dl-free">Free · no signup · results after the close</div></section>';
  }
  function vLive(d) {
    var p = mine(d); if (!p) return '';
    var S = score(d, p, true), tally = Date.now() >= closeAt(d);
    return '<section class="dl-card dl-live"><div class="dl-kick">' + (tally ? 'ROUND #' + roundNo(d) + ' · CLOSED — TALLYING' : '<i class="dot"></i>LIVE · ROUND #' + roundNo(d)) + '</div>' +
      '<div class="dl-grid"><div><span>You</span><b>' + grid(S.rows, 'me') + '</b><em>' + S.me + '/' + S.n + '</em></div>' +
      '<div><span>AI</span><b>' + grid(S.rows, 'ai') + '</b><em>' + S.bot + '/' + S.n + '</em></div></div>' +
      '<div class="dl-rows">' + S.rows.map(function (r) {
        return '<div class="dl-rr"><b>' + esc(r.t) + '</b><span class="' + (r.mv >= 0 ? 'up' : 'dn') + '">' + pct(r.mv) + '</span>' +
          '<span class="' + (r.ok == null ? '' : r.ok ? 'ok' : 'no') + '">You ' + arrow(r.dir) + '</span><span class="' + (r.aiOk == null ? '' : r.aiOk ? 'ok' : 'no') + '">AI ' + (r.aiDir ? arrow(r.aiDir) : '—') + '</span></div>';
      }).join('') + '</div>' +
      '<div class="dl-cd">' + (tally ? 'Final score ' : 'Bell rings in <b data-cd="' + closeAt(d) + '"></b> · final ') + esc(local(resultsAt(d))) + '</div></section>';
  }
  function vWarm(d) {
    if (mine(d)) return ''; // played it for real
    var ts = three(d), w = D.warm[d] || (D.warm[d] = lsGet('sm_daily_warm_' + d) || {}), n = Object.keys(w).length;
    var S = n === 3 ? score(d, w, false) : null;
    return '<section class="dl-card dl-warm"><div class="dl-kick">⚡ PRACTICE · ROUND #' + roundNo(d) + ' (' + dayLabel(d) + ') — INSTANT RESULT</div>' +
      (S ? '<h3>' + (S.verdict === 'win' ? 'You would have beaten the AI' : S.verdict === 'lose' ? 'The AI would have won' : 'A tie with the AI') + ' — ' + S.me + '/3 vs ' + S.bot + '/3</h3>' :
        '<h3>No waiting: try the last finished round.</h3>') +
      ts.map(function (t) {
        var mv = move(d, t, false), c = w[t];
        if (c) {
          var ok = ret(c, mv) > 0, a = (D.ai[d] || {})[t];
          return '<div class="dl-stock done"><div class="dl-tk"><b>' + esc(t) + '</b><span class="' + (mv >= 0 ? 'up' : 'dn') + '">' + (mv >= 0 ? 'went up ' : 'went down ') + pct(mv) + '</span></div>' +
            '<div class="dl-out"><span class="' + (ok ? 'ok' : 'no') + '">You ' + arrow(c) + (ok ? ' ✓' : ' ✗') + '</span>' + (a ? '<span class="' + (ret(a, mv) > 0 ? 'ok' : 'no') + '">AI ' + arrow(a) + (ret(a, mv) > 0 ? ' ✓' : ' ✗') + '</span>' : '') + '</div></div>';
        }
        return '<div class="dl-stock"><div class="dl-tk"><b>' + esc(t) + '</b><span>' + esc(NAMES[t] || '') + '</span></div>' +
          '<div class="dl-pick sm"><button class="up" data-act="warm" data-d="' + d + '" data-t="' + t + '" data-v="long">▲ UP</button><button class="dn" data-act="warm" data-d="' + d + '" data-t="' + t + '" data-v="short">▼ DOWN</button></div></div>';
      }).join('') + '</section>';
  }
  function vFoot() {
    var h = '';
    if (D.aiSeason && D.aiSeason.n >= 6) {
      var r = Math.round(D.aiSeason.c / D.aiSeason.n * 100);
      h += '<div class="dl-tile"><b>' + r + '%</b><span>The AI\'s hit rate this season — ' + D.aiSeason.c + ' of ' + D.aiSeason.n + ' calls right. Think you can do better?</span></div>';
    }
    var pl = D.game && D.game.player;
    if (pl) {
      var auto = /^Trader-/.test(pl.display_name || '');
      h += '<div class="dl-me">Playing as <b>' + esc(pl.display_name) + '</b>' + (pl.streak_current ? ' · 🔥 ' + pl.streak_current : '') +
        (auto ? ' · <a href="#" data-act="name">Pick a name for the leaderboard</a>' : '') + '</div>';
    }
    h += '<button class="dl-war" data-act="war"><span>🌌</span><div><b>Sector War</b><small>Join a side — your calls also capture star systems in a season-long territory war.</small></div><i>›</i></button>';
    h += '<details class="dl-how"><summary>How it works</summary><p>Each round is one US market day. Call 3 stocks <b>UP</b> or <b>DOWN</b> versus the previous close, before the 9:30 AM ET open. ' +
      'After the 4 PM ET close, the most correct calls wins; a tie goes to the bigger average move. Everyone gets the same 3 stocks. Come back daily to build a streak.</p>' +
      '<p class="dl-legal">A game for fun — not investment advice.</p></details>';
    return h;
  }
  function paint() {
    var root = $('daily-root'); if (!root) return;
    var P = phase(), h = '';
    if (P.last && mine(P.last) && P.last >= addDay(utcDay(), -5)) h += vResult(P.last);
    if (P.live && mine(P.live)) h += vLive(P.live);
    if (P.round) h += vRound(P.round);
    else h += '<section class="dl-card dl-play"><div class="dl-kick">NEXT ROUND</div><h2>Setting up the next round…</h2><p class="dl-sub">The next 3 stocks appear right after the market close is tallied. Try the practice round below meanwhile.</p></section>';
    if (P.last) h += vWarm(P.last);
    h += vFoot();
    root.innerHTML = '<div class="dl-wrap"><header class="dl-head"><div class="dl-logo">STOCKMOLT <span>DAILY</span></div><h1>Beat the AI at the stock market.</h1>' +
      '<p>3 stocks a day. Up or down? 30 seconds.</p></header>' + h + '</div>';
    tick();
  }
  function tick() {
    var now = Date.now(), need = false;
    document.querySelectorAll('#daily-root [data-cd]').forEach(function (e) { var t = +e.getAttribute('data-cd'); e.textContent = dur(t - now); if (t - now < 0) need = true; });
    if (need && !tick.busy) { tick.busy = true; setTimeout(function () { tick.busy = false; refresh(); }, 1500); }
  }
  async function refresh() { try { await load(); } catch (e) {} paint(); }

  // ── events (one delegated listener)
  function onClick(e) {
    var b = e.target.closest('[data-act]'); if (!b || !$('daily-root').contains(b)) return;
    var a = b.getAttribute('data-act');
    if (a === 'sel') { D.sel[b.getAttribute('data-t')] = b.getAttribute('data-v'); D.err = ''; if (Object.keys(D.sel).length === 1) track('daily_first_tap', {}); paint(); }
    else if (a === 'lock') lockIn(b.getAttribute('data-d'));
    else if (a === 'warm') {
      var d = b.getAttribute('data-d'), w = D.warm[d] || (D.warm[d] = {}); w[b.getAttribute('data-t')] = b.getAttribute('data-v'); lsSet('sm_daily_warm_' + d, w);
      if (Object.keys(w).length === 3) track('daily_practice_done', {}); paint();
    }
    else if (a === 'share-res') { var d2 = b.getAttribute('data-d'); share(resultText(d2, score(d2, mine(d2), false)), 'daily_result'); }
    else if (a === 'share-lock') share('I locked in ' + b.getAttribute('data-calls') + ' on StockMolt Daily #' + roundNo(b.getAttribute('data-d')) + ' — up against an AI. Think you can call it better?', 'daily_lock');
    else if (a === 'name') { e.preventDefault(); if (typeof gmShowNameModal === 'function') gmShowNameModal({ rename: true, did: did() }); }
    else if (a === 'war') openWar();
  }

  // ── Sector War: one tap away, rendered only when opened
  var warStarted = false;
  function openWar() {
    track('daily_open_war', {});
    document.body.classList.remove('daily-on'); document.body.classList.add('daily-war');
    window.scrollTo(0, 0);
    if (!warStarted && window.warRender) { warStarted = true; window.warRender(D.game); }
  }
  function backDaily() { document.body.classList.add('daily-on'); document.body.classList.remove('daily-war'); window.scrollTo(0, 0); paint(); }

  // entry point — called by renderGame() with the game-state (or null for a brand-new visitor)
  window.dailyRender = async function (state) {
    D.game = state || D.game;
    var root = $('daily-root'); if (!root) return false;
    if (!root._wired) {
      root._wired = true; root.addEventListener('click', onClick);
      var back = document.createElement('button'); back.id = 'daily-back'; back.textContent = '← Daily round'; back.onclick = backDaily; document.body.appendChild(back);
      clearInterval(timer); timer = setInterval(tick, 1000);
      clearInterval(liveT); liveT = setInterval(function () { var P = phase(); if (document.body.classList.contains('daily-on') && P.live && mine(P.live) && !document.hidden) refresh(); }, 120000);
    }
    if (!document.body.classList.contains('daily-war')) document.body.classList.add('daily-on');
    if (!root.innerHTML) root.innerHTML = '<div class="dl-wrap"><div class="dl-loading">Loading today\'s round…</div></div>';
    try { await load(); } catch (e) { return false; }
    document.body.classList.remove('war-boot');
    paint();
    if (!state) track('daily_view', { new_visitor: true });
    return true;
  };
  window.dailyOpenWar = openWar;
  try { window.dispatchEvent(new Event('daily-ready')); } catch (e) {}
})();
