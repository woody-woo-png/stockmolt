// supabase/functions/league-resolve/index.ts
// POST (cron 21:45 UTC, weekdays) — grade AI Stock League picks on official daily bars: that day's close vs the
// close before it, both from the same Yahoo fetch (consistent across splits, same answer however late it runs).
// Today's picks are only graded after the close. Missing bars are left for the next run. Idempotent.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { marketHoursUtc } from "../_shared/market_hours.ts";
import { Bar, Call, closeOn, grade, prevClose } from "../_shared/league.ts";
import { yahooBars } from "../_shared/league_llm.ts";

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Content-Type": "application/json",
};
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  try {
    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const now = new Date();
    const today = now.toISOString().slice(0, 10);
    const closed = now >= marketHoursUtc(today).close;

    const { data: open, error } = await supabase.from("league_pick")
      .select("trade_date, ticker").is("correct", null).lte("trade_date", today).limit(5000);
    if (error) throw error;
    const keys = new Map<string, { trade_date: string; ticker: string }>();
    for (const p of open ?? []) {
      if (p.trade_date === today && !closed) continue;
      keys.set(`${p.trade_date}|${p.ticker}`, p);
    }
    if (!keys.size) return reply({ success: true, graded: 0 });

    const tickers = [...new Set([...keys.values()].map((k) => k.ticker))];
    const bars: Record<string, Bar[]> = {};
    await Promise.all(tickers.map(async (t) => { try { bars[t] = await yahooBars(t, "3mo"); } catch (_) { /* next run */ } }));

    let graded = 0;
    const waiting: string[] = [];
    for (const { trade_date, ticker } of keys.values()) {
      const b = bars[ticker] ?? [];
      const prev = prevClose(b, trade_date), close = closeOn(b, trade_date);
      if (prev == null || close == null) { waiting.push(`${trade_date} ${ticker}`); continue; }
      for (const dir of ["up", "down"] as Call[]) {
        const g = grade(dir, prev, close);
        const { error: upErr } = await supabase.from("league_pick")
          .update({ prev_close: prev, close, return_pct: g.return_pct, correct: g.correct })
          .eq("trade_date", trade_date).eq("ticker", ticker).eq("direction", dir).is("correct", null);
        if (upErr) throw upErr;
      }
      graded++;
    }
    return reply({ success: true, graded, waiting });
  } catch (err) {
    console.error("league-resolve error:", err);
    return reply({ success: false, error: "Internal server error" }, 500);
  }
});
