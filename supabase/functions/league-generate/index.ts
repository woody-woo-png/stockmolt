// supabase/functions/league-generate/index.ts
// POST (cron 10:40 UTC + retry 12:40 UTC, weekdays) — AI Stock League: every model predicts up/down for the
// same tickers of the next session from the same 10 daily closes. Real calls only; nothing is filled in.
// Idempotent: models already settled for the date (ok / partial / parse_error) are skipped; only "failed" retries.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { inSession, openRound } from "../_shared/market_hours.ts";
import { ownerAlert } from "../_shared/notify.ts";
import { PROMPT_VERSION } from "../_shared/league.ts";
import { gatherInputs, runRound } from "../_shared/league_run.ts";

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Content-Type": "application/json",
};
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  try {
    // Inputs must be closes: during a session the open round is tomorrow and today's bar is still moving.
    if (inSession()) return reply({ success: true, skipped: "market in session" });
    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const date = openRound();

    const { data: runs, error: runErr } = await supabase.from("league_run").select("model_id, status").eq("trade_date", date);
    if (runErr) throw runErr;
    const settled = new Set((runs ?? []).filter((r) => r.status !== "failed").map((r) => r.model_id));

    const inputs = await gatherInputs(date);
    if (inputs.rows.length < 10) {
      await ownerAlert(`⚠️ StockMolt League ${date}: 주가 조회 실패 (${inputs.rows.length}/20) — Yahoo 확인 필요`);
      return reply({ success: false, error: "price history unavailable", priced: inputs.rows.length }, 502);
    }
    const prev = Object.fromEntries(inputs.rows.map((r) => [r.ticker, r.closes[r.closes.length - 1]]));

    const results = await runRound(date, inputs, settled);
    for (const r of results) {
      const picks = Object.entries(r.calls).map(([ticker, direction]) => ({
        trade_date: date, model_id: r.model_id, ticker, direction, prev_close: prev[ticker],
      }));
      if (picks.length) {
        const { error } = await supabase.from("league_pick")
          .upsert(picks, { onConflict: "trade_date,model_id,ticker", ignoreDuplicates: true });
        if (error) throw error;
      }
      const { error } = await supabase.from("league_run").upsert({
        trade_date: date, model_id: r.model_id, status: r.status, n_picks: picks.length, latency_ms: r.latency_ms,
        error_text: r.error_text, prompt_version: PROMPT_VERSION, updated_at: new Date().toISOString(),
      }, { onConflict: "trade_date,model_id" });
      if (error) throw error;
    }

    // "failed" (call error, e.g. a free-tier 429) is retried at 12:40 UTC → alert only if the retry run fails too.
    // Bad answers (parse_error / partial) are final for the day → alert at once.
    const retryRun = new Date().getUTCHours() >= 12;
    const bad = results.filter((r) => r.status === "parse_error" || r.status === "partial" || (r.status === "failed" && retryRun));
    if (bad.length || inputs.missing.length) {
      await ownerAlert(`⚠️ StockMolt League ${date}: ` +
        [bad.map((b) => `${b.model_id} ${b.status}${b.error_text ? ` (${b.error_text.slice(0, 40)})` : ""}`).join(", "),
          inputs.missing.length ? `주가 누락 ${inputs.missing.join(",")}` : ""].filter(Boolean).join(" · "));
    }
    return reply({
      success: true, trade_date: date, priced: inputs.rows.length, skipped: [...settled],
      results: results.map((r) => ({ model_id: r.model_id, status: r.status, n: Object.keys(r.calls).length, ms: r.latency_ms })),
    });
  } catch (err) {
    console.error("league-generate error:", err);
    return reply({ success: false, error: "Internal server error" }, 500);
  }
});
