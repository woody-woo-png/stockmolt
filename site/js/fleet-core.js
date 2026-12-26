/* Fleet war rules. No screen code, so scripts can play thousands of wars. */
(function (root) {
  const TYPES = ["f", "b", "c"]; // fighter, bomber, cruiser
  const COST = { f: 10, b: 25, c: 45 }, BEATS = { f: "b", b: "c", c: "f" }, COUNTER = 1.7;
  // four homes, every side of the map is the same
  const POS = [[.5, .93], [.2, .77], [.8, .77], [.5, .72], [.1, .5], [.9, .5], [.31, .5], [.69, .5], [.5, .28], [.2, .23], [.8, .23], [.5, .07], [.5, .5]];
  const LINKS = [[0, 1], [0, 2], [0, 3], [1, 4], [2, 5], [4, 6], [5, 7], [4, 9], [5, 10], [11, 8], [11, 9], [11, 10], [3, 6], [3, 7], [8, 6], [8, 7], [3, 12], [6, 12], [7, 12], [8, 12]];
  const HOMES = [0, 4, 11, 5], ADJ = POS.map((_, i) => LINKS.filter(l => l.includes(i)).map(l => l[0] === i ? l[1] : l[0]));
  const CFG = { turns: 12, home: 25, planet: 8, center: 16, right: 40, streak: 10, streakMax: 3, start: 60, loot: 50, foe: .7, homeWall: 180, wall: 25, need: 1.3, hits: 1, calm: 5, up: [50, 80, 120, 170, 230] };
  const sum = s => TYPES.reduce((a, t) => a + s[t] * COST[t], 0), count = s => s.f + s.b + s.c, none = () => ({ f: 0, b: 0, c: 0 });

  function create(o = {}) {
    const cfg = { ...CFG, ...o }, rnd = o.rnd || Math.random;
    const g = { cfg, turn: 1, over: null, sides: [0, 1, 2, 3].map(i => ({ id: i, money: cfg.start, atk: 0, def: 0, eco: 0, streak: 0, right: 0, asked: 0 })), nodes: POS.map((p, i) => ({ i, own: -1, s: none(), tired: none(), wall: cfg.wall * (i === 12 ? 2 : 1), home: -1 })) };
    HOMES.forEach((n, i) => Object.assign(g.nodes[n], { own: i, home: i, wall: cfg.homeWall, s: { f: 3, b: 1, c: 0 } }));
    [1, 2, 9, 10].forEach(n => g.nodes[n].s.f = 1); [3, 6, 7, 8].forEach(n => g.nodes[n].s = { f: 1, b: 1, c: 0 }); g.nodes[12].s = { f: 2, b: 1, c: 1 };
    Object.defineProperty(g, "rnd", { value: rnd, enumerable: false, configurable: true });
    return g;
  }
  const owned = (g, s) => g.nodes.filter(n => n.own === s);
  const income = (g, s) => owned(g, s).reduce((a, n) => a + (n.home >= 0 ? g.cfg.home : n.i === 12 ? g.cfg.center : g.cfg.planet) + g.sides[s].eco * 2, 0);
  /* right: [bool per side]; null = that AI gave no answer that day */
  function payday(g, right) {
    return g.sides.map((s, i) => {
      if (!owned(g, i).length) return { base: 0, bonus: 0 };
      const base = Math.round(income(g, i) * (i ? g.cfg.foe : 1)); let bonus = 0;
      if (right[i] !== null) { s.asked++; if (right[i]) { s.right++; bonus = g.cfg.right + Math.min(s.streak, g.cfg.streakMax) * g.cfg.streak; s.streak++; } else s.streak = 0; }
      s.money += base + bonus; return { base, bonus };
    });
  }
  function build(g, s, n, t, k = 1) {
    const S = g.sides[s]; k = Math.min(k, Math.floor(S.money / COST[t])); if (g.nodes[n].own !== s || k < 1) return 0;
    S.money -= k * COST[t]; g.nodes[n].s[t] += k; return k;
  }
  const upCost = (g, s, k) => g.cfg.up[g.sides[s][k]];
  function upgrade(g, s, k) { const c = upCost(g, s, k), S = g.sides[s]; if (!c || S.money < c) return false; S.money -= c; S[k]++; return true; }

  /* one battle. A and D: hit points per ship type; the planet's guns fight for D. rnd null = no luck, used for estimates */
  function fight(a, d, wall, A, D, rnd) {
    const ha = 1 + (A ? A.def : 0) * .15, hd = 1 + (D ? D.def : 0) * .15, aa = 1 + (A ? A.atk : 0) * .15, ad = 1 + (D ? D.atk : 0) * .15;
    const P = TYPES.map(t => a[t] * COST[t] * ha), Q = TYPES.map(t => d[t] * COST[t] * hd); let w = wall; const log = [];
    const tot = x => x[0] + x[1] + x[2], left = (x, h) => Object.fromEntries(TYPES.map((t, i) => [t, Math.ceil(x[i] / (COST[t] * h) - 1e-6)]));
    const hit = (X, hx, ax, Y, wallIn) => { // damage X deals to each type of Y
      const T = tot(Y) + wallIn, out = [0, 0, 0, 0]; if (T <= 0) return out;
      TYPES.forEach((t, i) => { const p = X[i] / hx * ax * .3 * (rnd ? .7 + rnd() * .6 : 1); TYPES.forEach((u, j) => out[j] += p * Y[j] / T * (BEATS[t] === u ? COUNTER : BEATS[u] === t ? 1 / COUNTER : 1)); out[3] += p * wallIn / T; });
      return out;
    };
    for (let r = 0; r < 40 && tot(P) > .01 && tot(Q) + w > .01; r++) {
      const x = hit(P, ha, aa, Q, w), y = hit(Q, hd, ad, P, 0), T = tot(P);
      for (let j = 0; j < 3; j++) { Q[j] = Math.max(0, Q[j] - x[j]); P[j] = Math.max(0, P[j] - y[j] - w * .3 * P[j] / T); if (P[j] < .5) P[j] = 0; if (Q[j] < .5) Q[j] = 0; }
      w = Math.max(0, w - x[3]); if (w < .5) w = 0;
      log.push({ a: left(P, ha), d: left(Q, hd), w });
    }
    return { win: tot(P) > 0 && tot(Q) + w <= .01, a: left(P, ha), d: left(Q, hd), log };
  }
  function chance(g, s, ships, to, runs = 60) {
    const n = g.nodes[to]; let k = 0; for (let i = 0; i < runs; i++) k += fight(ships, n.s, n.wall, g.sides[s], g.sides[n.own], Math.random).win; return k / runs;
  }
  const ready = n => Object.fromEntries(TYPES.map(t => [t, n.s[t] - n.tired[t]]));
  function send(g, from, to, ships) {
    const a = g.nodes[from], b = g.nodes[to], s = a.own, can = ready(a);
    if (g.over || s < 0 || !ADJ[from].includes(to) || count(ships) < 1 || TYPES.some(t => ships[t] < 0 || ships[t] > can[t])) return null;
    TYPES.forEach(t => a.s[t] -= ships[t]);
    if (b.own === s) { TYPES.forEach(t => { b.s[t] += ships[t]; b.tired[t] += ships[t]; }); return { move: true, from, to, s }; }
    const was = b.own, d0 = { ...b.s }, w0 = b.wall, r = fight(ships, b.s, b.wall, g.sides[s], g.sides[was], g.rnd);
    if (r.win) { b.own = s; b.s = r.a; b.tired = { ...r.a }; if (b.home >= 0 && b.home !== s) g.sides[s].money += g.cfg.loot; }
    else { b.s = r.d; b.tired = none(); }
    const out = { from, to, s, was, a0: ships, d0, w0, ...r, loot: r.win && b.home >= 0 && b.home !== s };
    check(g); return out;
  }
  function check(g) {
    if (g.over) return;
    if (!owned(g, 0).length) g.over = { win: false, why: "lost" };
    else if (![1, 2, 3].some(i => owned(g, i).length)) g.over = { win: true, why: "all" };
  }
  const bestCounter = d => { const v = TYPES.map(t => d[t] * COST[t]), i = v.indexOf(Math.max(...v)); return v[i] ? TYPES.find(t => BEATS[t] === TYPES[i]) : "f"; };

  /* computer admiral: finds the best reachable target it can pay for, attacks when likely to win, then guards its border */
  function think(g, s, o = {}) {
    const S = g.sides[s], out = [], need = o.need || 1.25; let hits = o.hits || 9; if (!owned(g, s).length) return out;
    if (g.turn > 2 && g.rnd() < .45) upgrade(g, s, ["atk", "def", "eco"][Math.floor(g.rnd() * (g.turn > 8 ? 2 : 3))]);
    for (let loop = 0; loop < 6 && !g.over; loop++) {
      if (hits <= 0) break; let best = null;
      for (const a of owned(g, s)) for (const t of ADJ[a.i]) {
        const b = g.nodes[t]; if (b.own === s || (o.calm && b.own >= 0)) continue;
        const have = ready(a), c = bestCounter(b.s), foe = (sum(b.s) + b.wall) * need; let buy = 0;
        const total = () => { const x = { ...have }; x[c] += buy; return x; };
        const okk = () => { const r = fight(total(), b.s, b.wall, S, g.sides[b.own], null); return r.win && sum(r.a) > foe * .12; };
        while (!okk() && (buy + 1) * COST[c] <= S.money && buy < 60) buy++;
        if (!okk()) continue;
        const val = (b.home >= 0 ? 60 : t === 12 ? 26 : 14) + (b.own >= 0 ? 6 : 0), sc = val / (15 + buy * COST[c] + foe * .3) * (.8 + g.rnd() * .4);
        if (!best || sc > best.sc) best = { sc, a: a.i, t, c, buy };
      }
      if (!best) break;
      build(g, s, best.a, best.c, best.buy); const x = ready(g.nodes[best.a]);
      const r = send(g, best.a, best.t, x); if (r) { out.push(r); hits--; }
    }
    if (g.over) return out;
    for (const a of owned(g, s)) if (!ADJ[a.i].some(t => g.nodes[t].own !== s)) { // far from the front: walk toward it
      const x = ready(a), to = ADJ[a.i].find(t => ADJ[t].some(u => g.nodes[u].own !== s)); if (count(x) && to !== undefined) { const r = send(g, a.i, to, x); if (r) out.push(r); }
    }
    const edge = owned(g, s).map(a => ({ a, risk: Math.max(0, ...ADJ[a.i].map(t => g.nodes[t].own >= 0 && g.nodes[t].own !== s ? sum(g.nodes[t].s) : 0)) - sum(a.s) + (a.home >= 0 ? 40 : 0) })).sort((x, y) => y.risk - x.risk)[0];
    if (edge && edge.risk > 0) for (let i = 0; S.money >= 45 && i < 8; i++) build(g, s, edge.a.i, TYPES[Math.floor(g.rnd() * 3)]);
    return out;
  }
  function endTurn(g) {
    const ev = []; const order = [1, 2, 3]; for (let i = 0; i < g.turn % 3; i++) order.push(order.shift());
    for (const s of order) if (!g.over) ev.push(...think(g, s, { need: g.cfg.need, hits: g.turn < 3 ? 1 : g.cfg.hits, calm: g.turn < g.cfg.calm }));
    if (!g.over && g.turn >= g.cfg.turns) { const n = [0, 1, 2, 3].map(i => owned(g, i).length); g.over = { win: n[0] > Math.max(n[1], n[2], n[3]), tie: n[0] === Math.max(n[1], n[2], n[3]), why: "time", n }; }
    if (!g.over) { g.turn++; g.nodes.forEach(n => n.tired = none()); }
    return ev;
  }
  const api = { TYPES, COST, BEATS, POS, LINKS, ADJ, HOMES, CFG, create, owned, income, payday, build, upgrade, upCost, fight, chance, ready, send, think, endTurn, sum, count, none, bestCounter };
  if (typeof module !== "undefined") module.exports = api; else root.Fleet = api;
})(this);
