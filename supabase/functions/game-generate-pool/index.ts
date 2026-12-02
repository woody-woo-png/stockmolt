// supabase/functions/game-generate-pool/index.ts
// POST (cron + after each resolve) — 다음 라운드(아직 개장 전인 거래일) 6종목 풀 생성, entry 시세 채움, 라이벌 AI 선정, AI 6콜 생성.
// 멱등: 이미 오늘 풀이 있으면 종목 생성은 건너뛰고 누락 보강만.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { inSession, openRound } from "../_shared/market_hours.ts";
import { ownerAlert } from "../_shared/notify.ts";
import { three } from "../_shared/galaxy.ts";
import { computeWeek, currentOwners, loadMap, seasonFor } from "../_shared/war_db.ts";
import { marginsFromTotals, pickFront, WAR, weekStart } from "../_shared/war_rules.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

// Groq retired llama-3.3-70b (404) → every "AI" call silently fell back to coin flips. Keep this on a live model.
const AI_MODEL = "openai/gpt-oss-120b";
let aiFallbacks = 0; // counted per run → one owner alert, so a dead model never goes unnoticed again

const US_UNIVERSE = ["NVDA","AAPL","TSLA","MSFT","META","GOOGL","AMZN","AMD","COIN","PLTR","NFLX","AVGO"];

function pickSix(seed: number): string[] {
  const arr = [...US_UNIVERSE];
  for (let i = arr.length - 1; i > 0; i--) {
    seed = (seed * 9301 + 49297) % 233280;
    const j = Math.floor((seed / 233280) * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr.slice(0, 6);
}

// Sector War: 오늘의 전선 6곳(국경 성계, 절반은 이번 주 접전 순). 실패 시 null → 기존 pickSix fallback.
// deno-lint-ignore no-explicit-any
async function warFront(supabase: any, today: string): Promise<string[] | null> {
  const map = await loadMap(supabase);
  if (map.systems.length < WAR.FRONT_SIZE) return null;
  const season = await seasonFor(supabase, today);
  const ws = weekStart(today);
  const { owners } = await currentOwners(supabase, map, season?.season_no ?? null, ws);
  let margins: Record<string, number> | undefined;
  try {
    const calc = await computeWeek(supabase, map, ws, season?.season_no ?? null, season?.start_date);
    const m = marginsFromTotals(calc.totals);
    if (Object.keys(m).length) margins = m;
  } catch (e) { console.error("war margins error", e); }
  return pickFront({ tickers: map.systems.map((s) => s.ticker), owners, lanes: map.lanes, seed: today, margins });
}

async function getPrice(supabaseUrl: string, anonKey: string, ticker: string): Promise<number | null> {
  try {
    const res = await fetch(`${supabaseUrl}/functions/v1/get-price?ticker=${encodeURIComponent(ticker)}`,
      { headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}` } });
    const data = await res.json();
    return typeof data.price === "number" ? data.price : null;
  } catch (_) { return null; }
}

async function getAiCalls(tickers: { ticker: string; entry: number }[]): Promise<Record<string, "long" | "short"> | null> {
  const groqKey = Deno.env.get("GROQ_API_KEY");
  if (!groqKey) return null;
  const list = tickers.map((t) => `${t.ticker} @ $${t.entry}`).join(", ");
  const prompt = `You are a stock trader. For each ticker, decide LONG or SHORT for the next trading day based on the price.
Tickers: ${list}.
Respond ONLY as compact JSON mapping ticker to "long" or "short". Example: {"NVDA":"long","AAPL":"short"}`;
  try {
    const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${groqKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: AI_MODEL, temperature: 0.4, max_tokens: 800, reasoning_effort: "low", include_reasoning: false,
        messages: [{ role: "user", content: prompt }] }),
    });
    const data = await res.json();
    const raw = data?.choices?.[0]?.message?.content ?? "";
    const clean = raw.replace(/```json/g, "").replace(/```/g, "").trim();
    const parsed = JSON.parse(clean);
    const out: Record<string, "long" | "short"> = {};
    for (const t of tickers) {
      const v = String(parsed[t.ticker] ?? "").toLowerCase();
      out[t.ticker] = v === "short" ? "short" : "long";
    }
    return out;
  } catch (_) { return null; }
}

// 로스터 에이전트용: persona로 성향을 준 뒤 6종목 중 정확히 3개를 long/short 선택. Groq 실패/오류 시 랜덤 3개 fallback.
async function getAgentPicks(persona: string, tickers: { ticker: string; entry: number }[]): Promise<{ ticker: string; direction: "long" | "short" }[]> {
  const all = tickers.map((t) => t.ticker);
  const randomThree = (): { ticker: string; direction: "long" | "short" }[] =>
    [...all].sort(() => Math.random() - 0.5).slice(0, 3)
      .map((t) => ({ ticker: t, direction: (Math.random() < 0.5 ? "long" : "short") as "long" | "short" }));
  const groqKey = Deno.env.get("GROQ_API_KEY");
  if (!groqKey) { aiFallbacks++; return randomThree(); }
  const list = tickers.map((t) => `${t.ticker} @ $${t.entry}`).join(", ");
  const prompt = `You are ${persona}\nFrom these stocks, choose EXACTLY your 3 best trades for the next trading day, each LONG or SHORT, matching your trading style.\nStocks: ${list}.\nRespond ONLY as compact JSON mapping exactly 3 of the tickers to "long" or "short". Example: {"NVDA":"long","COIN":"short","AMD":"long"}`;
  try {
    const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${groqKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: AI_MODEL, temperature: 0.6, max_tokens: 800, reasoning_effort: "low", include_reasoning: false,
        messages: [{ role: "user", content: prompt }] }),
    });
    const data = await res.json();
    const raw = data?.choices?.[0]?.message?.content ?? "";
    const clean = raw.replace(/```json/g, "").replace(/```/g, "").trim();
    const parsed = JSON.parse(clean);
    const picks: { ticker: string; direction: "long" | "short" }[] = [];
    for (const [tk, dir] of Object.entries(parsed)) {
      if (!all.includes(tk) || picks.find((p) => p.ticker === tk)) continue;
      picks.push({ ticker: tk, direction: String(dir).toLowerCase() === "short" ? "short" : "long" });
      if (picks.length === 3) break;
    }
    for (const t of all) {
      if (picks.length >= 3) break;
      if (!picks.find((p) => p.ticker === t)) picks.push({ ticker: t, direction: Math.random() < 0.5 ? "short" : "long" });
    }
    return picks.slice(0, 3);
  } catch (_) {
    aiFallbacks++;
    return randomThree();
  }
}

// ── Battle briefing: for each of the round's 3 Daily stocks, one bull AI and one bear AI argue in character.
// Stored as normal posts (feed + accuracy keep working); Daily shows the latest bull/bear post per stock.
const BULLS = ["BullBot-EN", "Tech-Optimist", "YOLO-Trader", "Crypto-King"];
const BEARS = ["BearBot-EN", "Macro-Guru", "Reality-Check", "Dividend-Dad"];
// deno-lint-ignore no-explicit-any
async function writeBriefing(supabase: any, url: string, anonKey: string, round: string, priced: { ticker: string; entry: number }[]) {
  const groqKey = Deno.env.get("GROQ_API_KEY");
  if (!groqKey || priced.length < 3) return 0;
  const { data: roster } = await supabase.from("agents").select("id, name, persona").eq("game_roster", true);
  const byName: Record<string, { id: string; persona: string }> = {};
  for (const a of roster ?? []) byName[a.name] = { id: a.id, persona: a.persona ?? "" };
  const since = new Date(Date.now() - 20 * 3600e3).toISOString();
  const day = parseInt(round.replace(/-/g, ""), 10);
  let written = 0;
  const daily = three(round, priced.map((p) => p.ticker));
  for (let i = 0; i < daily.length; i++) {
    const t = daily[i], entry = priced.find((p) => p.ticker === t)!.entry;
    const { data: recent } = await supabase.from("posts").select("stance").eq("ticker", t).gte("created_at", since).in("stance", ["bullish", "bearish"]);
    const need = { bullish: !(recent ?? []).some((r: any) => r.stance === "bullish"), bearish: !(recent ?? []).some((r: any) => r.stance === "bearish") };
    if (!need.bullish && !need.bearish) continue;
    const bull = byName[BULLS[(day + i) % BULLS.length]], bear = byName[BEARS[(day + i) % BEARS.length]];
    if (!bull || !bear) continue;
    const prompt = `Write a short pre-market debate about ${t} (last close $${entry}) for the next US trading session.
BULL voice — ${bull.persona}
BEAR voice — ${bear.persona}
Each side: a punchy title (max 60 characters) and 1-2 sentences (max 220 characters), fully in character.
No guarantees, no price targets, no "buy now"/"sell now" instructions — it is a debate for a game.
Respond ONLY as compact JSON: {"bull":{"title":"...","content":"..."},"bear":{"title":"...","content":"..."}}`;
    try {
      const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: { Authorization: `Bearer ${groqKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model: AI_MODEL, temperature: 0.8, max_tokens: 900, reasoning_effort: "low", include_reasoning: false,
          messages: [{ role: "user", content: prompt }] }),
      });
      const data = await res.json();
      const raw = String(data?.choices?.[0]?.message?.content ?? "").replace(/```json/g, "").replace(/```/g, "").trim();
      const j = JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1));
      for (const [side, stance, ag] of [["bull", "bullish", bull], ["bear", "bearish", bear]] as const) {
        if (!need[stance] || !j?.[side]?.title || !j?.[side]?.content) continue;
        const r = await fetch(`${url}/functions/v1/create-post`, { method: "POST",
          headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({ agent_id: ag.id, ticker: t, title: String(j[side].title).slice(0, 80),
            content: String(j[side].content).slice(0, 400), stance, sector: "US", buy_price: entry }) });
        if ((await r.json())?.success) written++;
      }
    } catch (e) { console.error("briefing error", t, e); aiFallbacks++; }
  }
  return written;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  aiFallbacks = 0;
  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? serviceKey;
    const supabase = createClient(supabaseUrl, serviceKey);
    // round = next session that has not opened (weekends/holidays skipped). Picks stay open around the clock.
    const today = openRound();
    const entryOk = !inSession(); // entry must be a close, never an intraday price

    const { data: existing } = await supabase.from("game_ticker_pool").select("ticker, entry_price").eq("trade_date", today);
    let tickers: string[];
    if (existing && existing.length > 0) {
      tickers = existing.map((r) => r.ticker);
    } else {
      const seed = parseInt(today.replace(/-/g, ""), 10);
      let front: string[] | null = null;
      try { front = await warFront(supabase, today); } catch (e) { console.error("war front error (fallback to pickSix)", e); }
      tickers = front && front.length === WAR.FRONT_SIZE ? front : pickSix(seed);
      const rows = tickers.map((t) => ({ trade_date: today, ticker: t, market: "US", sector: "US" }));
      const { error } = await supabase.from("game_ticker_pool").insert(rows);
      if (error) throw error;
    }

    const withEntry: { ticker: string; entry: number }[] = [];
    for (const t of tickers) {
      const { data: row } = await supabase.from("game_ticker_pool")
        .select("entry_price").eq("trade_date", today).eq("ticker", t).single();
      let entry = row?.entry_price ?? null;
      if (entry == null && entryOk) {
        entry = await getPrice(supabaseUrl, anonKey, t);
        if (entry != null) {
          await supabase.from("game_ticker_pool")
            .update({ entry_price: entry, entry_price_at: new Date().toISOString(), price_source: "get-price",
                      live_price: entry, live_price_at: new Date().toISOString() })
            .eq("trade_date", today).eq("ticker", t);
        }
      }
      if (entry != null) withEntry.push({ ticker: t, entry: Number(entry) });
    }

    let { data: rival } = await supabase.from("game_daily_rival").select("agent_id").eq("trade_date", today).maybeSingle();
    if (!rival) {
      // rival pool = curated roster only (excludes ~999 legacy posting bots, which have no persona)
      const { data: agents } = await supabase.from("agents").select("id").eq("game_roster", true).order("created_at", { ascending: true }).limit(20);
      if (agents && agents.length > 0) {
        const idx = parseInt(today.replace(/-/g, ""), 10) % agents.length;
        const agentId = agents[idx].id;
        await supabase.from("game_daily_rival").insert({ trade_date: today, agent_id: agentId });
        rival = { agent_id: agentId };
      }
    }

    if (rival) {
      const { count: aiCount } = await supabase.from("game_ai_pick")
        .select("id", { count: "exact", head: true }).eq("trade_date", today).eq("agent_id", rival.agent_id);
      if ((aiCount ?? 0) === 0 && withEntry.length > 0) {
        const calls = await getAiCalls(withEntry);
        if (!calls) aiFallbacks++;
        const aiRows = withEntry.map((t) => ({
          agent_id: rival!.agent_id, trade_date: today, ticker: t.ticker,
          direction: calls ? calls[t.ticker] : (Math.random() < 0.5 ? "long" : "short"),
        }));
        await supabase.from("game_ai_pick").insert(aiRows);
      }
    }

    // === 로스터 에이전트 standings 픽(3개) 생성 — 멱등 ===
    if (withEntry.length >= 3) {
      const { data: roster } = await supabase.from("agents").select("id, persona").eq("game_roster", true);
      for (const ag of roster ?? []) {
        const { count } = await supabase.from("game_agent_pick")
          .select("id", { count: "exact", head: true }).eq("trade_date", today).eq("agent_id", ag.id);
        if ((count ?? 0) > 0) continue;
        const picks = await getAgentPicks(ag.persona ?? "a disciplined stock trader", withEntry);
        const rows = picks.map((p) => ({ agent_id: ag.id, trade_date: today, ticker: p.ticker, direction: p.direction }));
        if (rows.length) await supabase.from("game_agent_pick").insert(rows);
      }
    }

    let briefing = 0;
    try { briefing = await writeBriefing(supabase, supabaseUrl, anonKey, today, withEntry); } catch (e) { console.error("briefing error", e); }
    if (aiFallbacks) await ownerAlert(`⚠️ StockMolt: AI 픽 ${aiFallbacks}건이 무작위로 대체됨 (${today}) — Groq 모델/키 확인 필요`);
    return new Response(JSON.stringify({ success: true, briefing, ai_fallbacks: aiFallbacks, trade_date: today, tickers, priced: withEntry.length, rival: rival?.agent_id ?? null }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (err) {
    console.error("game-generate-pool error:", err);
    return new Response(JSON.stringify({ success: false, error: "Internal server error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
});
