// supabase/functions/_shared/league_run.ts
// One league round, shared by the league-generate function and the local dry-run script (same code path).
import {
  allUp, BASELINES, buildPrompt, Call, coinFlip, LEAGUE_MODELS, LEAGUE_TICKERS, lastCloses, parseCalls, RunStatus,
} from "./league.ts";
import { callModel, yahooBars } from "./league_llm.ts";

export interface Inputs { rows: { ticker: string; closes: number[] }[]; missing: string[] }

export interface ModelResult {
  model_id: string; status: RunStatus; calls: Record<string, Call>; latency_ms: number; error_text: string | null;
}

// Last 10 closes strictly before the trade date, per ticker. Fewer than 5 → ticker left out today.
export async function gatherInputs(tradeDate: string): Promise<Inputs> {
  const got = await Promise.all(LEAGUE_TICKERS.map(async (t) => {
    try {
      const closes = lastCloses(await yahooBars(t), tradeDate, 10).map((b) => b.close);
      return closes.length >= 5 ? { ticker: t, closes } : null;
    } catch (_) { return null; }
  }));
  const rows = got.filter((r): r is { ticker: string; closes: number[] } => r !== null);
  return { rows, missing: LEAGUE_TICKERS.filter((t) => !rows.find((r) => r.ticker === t)) };
}

// skip = model ids already settled today. Models run in parallel; baselines need no call.
export async function runRound(tradeDate: string, inputs: Inputs, skip: Set<string> = new Set()): Promise<ModelResult[]> {
  const tickers = inputs.rows.map((r) => r.ticker);
  const prompt = buildPrompt(inputs.rows);
  const models = await Promise.all(LEAGUE_MODELS.filter((m) => !skip.has(m.id)).map(async (m): Promise<ModelResult> => {
    const t0 = Date.now();
    try {
      const raw = await callModel(m, prompt);
      const p = parseCalls(raw, tickers);
      return { model_id: m.id, status: p.status, calls: p.calls, latency_ms: Date.now() - t0,
        error_text: p.status === "ok" ? null : raw.slice(0, 300) || "(empty reply)" };
    } catch (e) {
      return { model_id: m.id, status: "failed", calls: {}, latency_ms: Date.now() - t0,
        error_text: String((e as Error)?.message ?? e).slice(0, 300) };
    }
  }));
  const base: ModelResult[] = BASELINES.filter((id) => !skip.has(id)).map((id) => ({
    model_id: id, status: "ok", latency_ms: 0, error_text: null,
    calls: id === "baseline/coin-flip" ? coinFlip(tradeDate, tickers) : allUp(tickers),
  }));
  return [...models, ...base];
}
