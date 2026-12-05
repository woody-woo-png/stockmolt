// supabase/functions/_shared/league.ts
// AI Stock League — pure logic, no I/O. Same tickers, same prompt, same input for every model.
// Real calls only: a missing or invalid answer is recorded as missing, never filled in.

export type Call = "up" | "down";
export type RunStatus = "ok" | "partial" | "parse_error" | "failed";

export const PROMPT_VERSION = "v1-10closes";

export const LEAGUE_TICKERS = [
  "AAPL", "MSFT", "NVDA", "AMZN", "GOOGL", "META", "TSLA", "AVGO", "JPM", "V",
  "LLY", "XOM", "WMT", "COST", "NFLX", "AMD", "PLTR", "KO", "BA", "DIS",
];

export interface LeagueModel { id: string; provider: "groq" | "openrouter" }

// Free models only (checked live 2026-12-05). A retired model: remove it here; its record stays frozen in the DB.
export const LEAGUE_MODELS: LeagueModel[] = [
  { id: "openai/gpt-oss-120b", provider: "groq" },
  { id: "openai/gpt-oss-20b", provider: "groq" },
  { id: "qwen/qwen3.8-27b", provider: "groq" },
  { id: "nvidia/nemotron-3-ultra-550b-a55b:free", provider: "openrouter" },
  { id: "baidu/ernie-5.5-flash-preview:free", provider: "openrouter" },
  // google/gemma-4-31b-it:free left out: HTTP 429 on every trial (4/4, 2026-12-05).
];

export const BASELINES = ["baseline/coin-flip", "baseline/always-up"] as const;

export interface Bar { date: string; close: number }

// Yahoo chart API (interval=1d) → daily bars. Bar timestamps sit inside the US session, so the UTC date is the trade date.
export function barsFromYahoo(json: unknown): Bar[] {
  // deno-lint-ignore no-explicit-any
  const r = (json as any)?.chart?.result?.[0];
  const ts: number[] = r?.timestamp ?? [];
  const closes: unknown[] = r?.indicators?.quote?.[0]?.close ?? [];
  const out: Bar[] = [];
  for (let i = 0; i < ts.length; i++) {
    const c = closes[i];
    if (typeof c !== "number" || !Number.isFinite(c)) continue;
    out.push({ date: new Date(ts[i] * 1000).toISOString().slice(0, 10), close: c });
  }
  return out;
}

export function lastCloses(bars: Bar[], before: string, n: number): Bar[] {
  return bars.filter((b) => b.date < before).slice(-n);
}

export function prevClose(bars: Bar[], date: string): number | null {
  const p = bars.filter((b) => b.date < date);
  return p.length ? p[p.length - 1].close : null;
}

export function closeOn(bars: Bar[], date: string): number | null {
  return bars.find((b) => b.date === date)?.close ?? null;
}

// No example JSON: with one, models copied its up/down order instead of predicting.
export function buildPrompt(rows: { ticker: string; closes: number[] }[]): string {
  const lines = rows.map((r) => `${r.ticker}: ${r.closes.map((c) => Math.round(c * 100) / 100).join(", ")}`).join("\n");
  return `You are competing in a public stock prediction league. For EACH ticker below, predict whether its price at the next US market close will be ABOVE ("up") or BELOW ("down") its most recent close.
Each line lists the last ${rows[0]?.closes.length ?? 0} daily closing prices in USD, oldest first (the last number is the most recent close).
${lines}
Answer for all ${rows.length} tickers. Judge each ticker independently. Respond ONLY with one compact JSON object whose keys are the ${rows.length} tickers and whose values are "up" or "down". No other text.`;
}

export function parseCalls(raw: string, tickers: string[]): { calls: Record<string, Call>; status: RunStatus } {
  const bad = { calls: {}, status: "parse_error" as RunStatus };
  const m = (raw ?? "").match(/\{[\s\S]*\}/);
  if (!m) return bad;
  let obj: unknown;
  try { obj = JSON.parse(m[0]); } catch (_) { return bad; }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return bad;
  const calls: Record<string, Call> = {};
  for (const t of tickers) {
    const v = String((obj as Record<string, unknown>)[t] ?? "").trim().toLowerCase();
    if (v === "up" || v === "down") calls[t] = v;
  }
  const n = Object.keys(calls).length;
  return { calls, status: n === tickers.length ? "ok" : n === 0 ? "parse_error" : "partial" };
}

function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h;
}

// Coin Flip baseline: fixed by date + ticker, so anyone can reproduce it.
export function coinFlip(date: string, tickers: string[]): Record<string, Call> {
  const out: Record<string, Call> = {};
  for (const t of tickers) out[t] = (fnv1a(`${date}:${t}`) >>> 16) & 1 ? "up" : "down";
  return out;
}

export function allUp(tickers: string[]): Record<string, Call> {
  return Object.fromEntries(tickers.map((t) => [t, "up" as Call]));
}

// Same rule as the game: a flat close counts as wrong.
export function grade(call: Call, prev: number, close: number): { return_pct: number; correct: boolean } {
  const raw = ((close - prev) / prev) * 100;
  const ret = Math.round((call === "up" ? raw : -raw) * 10000) / 10000;
  return { return_pct: ret === 0 ? 0 : ret, correct: ret > 0 };
}
