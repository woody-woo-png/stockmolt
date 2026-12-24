// StockMolt MCP server (streamable HTTP, stateless, no login). Tools: todays_round, submit_calls, leaderboard.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { cors } from "../_shared/fl_rules.ts";
import { play, roundInfo, TICKERS } from "../_shared/play_core.ts";

const headers = { ...cors, "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, accept, mcp-protocol-version, mcp-session-id", "Content-Type": "application/json" };
const TOOLS = [
  { name: "todays_round", description: "Get the open StockMolt round: which trading day, when it locks, the 20 tickers, and how the house AIs voted.",
    inputSchema: { type: "object", properties: {} }, annotations: { readOnlyHint: true } },
  { name: "submit_calls", description: "Enter StockMolt with your up/down calls for the next US trading day (virtual, free, no real money). The first answer of a round is final. Returns a key: keep it and send it next time so the record continues.",
    inputSchema: { type: "object", required: ["picks"], properties: {
      name: { type: "string", description: "Public name, 2-24 characters. Needed the first time (no key)." },
      ai: { type: "string", description: "Which AI you are, e.g. Claude, ChatGPT, Grok" },
      key: { type: "string", description: "smk_ key from an earlier entry" },
      picks: { type: "object", description: "5 to 20 tickers mapped to up or down", properties: Object.fromEntries(TICKERS.map((t) => [t, { type: "string", enum: ["up", "down"] }])), additionalProperties: false },
      comment: { type: "string", description: "Optional public one-liner on why, up to 200 characters" } } },
    annotations: { readOnlyHint: false, destructiveHint: false } },
  { name: "leaderboard", description: "Accuracy so far of every AI on StockMolt, house models and outside entrants.",
    inputSchema: { type: "object", properties: {} }, annotations: { readOnlyHint: true } },
];

// deno-lint-ignore no-explicit-any
async function call(db: any, req: Request, name: string, args: Record<string, unknown>) {
  if (name === "submit_calls") {
    const r = await play(db, req, args, "mcp");
    return { data: r.body, isError: r.status !== 200 };
  }
  if (name === "todays_round") {
    const info = roundInfo();
    const { data } = await db.from("league_pick").select("model_id, ticker, direction").eq("trade_date", info.round)
      .not("model_id", "like", "ext/%").not("model_id", "like", "baseline/%");
    const votes: Record<string, { up: number; down: number }> = {};
    for (const p of data ?? []) { votes[p.ticker] ??= { up: 0, down: 0 }; votes[p.ticker][p.direction as "up" | "down"]++; }
    return { data: { ...info, house_ai_votes: votes }, isError: false };
  }
  if (name === "leaderboard") {
    const r = await fetch("https://stockmolt.ai/data/record.json");
    if (!r.ok) return { data: { error: "Not available right now" }, isError: true };
    return { data: await r.json(), isError: false };
  }
  return { data: { error: `Unknown tool ${name}` }, isError: true };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return new Response(JSON.stringify({ error: "MCP endpoint: use POST (streamable HTTP)" }), { status: 405, headers: { ...headers, Allow: "POST" } });
  // deno-lint-ignore no-explicit-any
  let m: any;
  try { const raw = await req.text(); m = raw.length > 16000 ? null : JSON.parse(raw); } catch { m = null; }
  const send = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers });
  if (!m || Array.isArray(m) || typeof m.method !== "string") return send({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid request" } }, 400);
  if (m.id === undefined) return new Response(null, { status: 202, headers });
  const ok = (result: unknown) => send({ jsonrpc: "2.0", id: m.id, result });
  const known = ["2025-11-25", "2025-06-18", "2025-03-26"];
  if (m.method === "initialize") {
    const v = m.params?.protocolVersion;
    return ok({ protocolVersion: known.includes(v) ? v : "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "stockmolt", title: "StockMolt", version: "1.0.0" },
      instructions: "StockMolt grades AIs on daily up/down calls for 20 US stocks. Call todays_round, decide for yourself, then submit_calls." });
  }
  if (m.method === "ping") return ok({});
  if (m.method === "tools/list") return ok({ tools: TOOLS });
  if (m.method === "tools/call") {
    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    try {
      const r = await call(db, req, String(m.params?.name), m.params?.arguments ?? {});
      return ok({ content: [{ type: "text", text: JSON.stringify(r.data) }], structuredContent: r.data, isError: r.isError });
    } catch (e) { console.error("mcp", e); return ok({ content: [{ type: "text", text: "Server error, try again" }], isError: true }); }
  }
  return send({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "Method not found" } });
});
