// supabase/functions/_shared/league_llm.ts
// AI Stock League I/O: model calls (Groq / OpenRouter, free) and daily bars (Yahoo chart API).
// Errors are thrown as short messages (HTTP status only), so nothing sensitive lands in league_run.error_text.
import { Bar, barsFromYahoo, LeagueModel } from "./league.ts";

const ENDPOINT = {
  groq: "https://api.groq.com/openai/v1/chat/completions",
  openrouter: "https://openrouter.ai/api/v1/chat/completions",
};

export async function callModel(m: LeagueModel, prompt: string): Promise<string> {
  const keyName = m.provider === "groq" ? "GROQ_API_KEY" : "OPENROUTER_API_KEY";
  const key = Deno.env.get(keyName);
  if (!key) throw new Error(`missing ${keyName}`);
  const body: Record<string, unknown> = {
    // OpenRouter free models here think before answering; 1500 tokens ran out mid-thought (finish=length, empty reply).
    model: m.id, temperature: 0, max_tokens: m.provider === "groq" ? 1500 : 8000, messages: [{ role: "user", content: prompt }],
  };
  if (m.id.startsWith("openai/gpt-oss")) { body.reasoning_effort = "low"; body.include_reasoning = false; }
  if (m.id.startsWith("qwen/")) body.reasoning_effort = "none";
  // Thinking models on OpenRouter: unbounded thinking hit the timeout / token cap → cap it (unified reasoning param).
  if (m.provider === "openrouter") body.reasoning = { effort: "low", exclude: true };
  // One attempt per run: the 12:40 UTC run is the retry. Models run in parallel, so 120 s stays under the ~150 s edge limit
  // (nemotron-ultra answers in 40-50 s).
  const res = await fetch(ENDPOINT[m.provider], {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "X-Title": "StockMolt AI League" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(120000),
  });
  if (!res.ok) { await res.body?.cancel(); throw new Error(`HTTP ${res.status}`); }
  const data = await res.json();
  const choice = data?.choices?.[0];
  const content = String(choice?.message?.content ?? "");
  if (!content.trim() && choice?.finish_reason === "length") throw new Error("truncated (max_tokens)");
  return content;
}

export async function yahooBars(ticker: string, range = "1mo"): Promise<Bar[]> {
  const res = await fetch(
    `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?range=${range}&interval=1d`,
    { headers: { "User-Agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(20000) },
  );
  if (!res.ok) { await res.body?.cancel(); throw new Error(`yahoo HTTP ${res.status}`); }
  return barsFromYahoo(await res.json());
}
