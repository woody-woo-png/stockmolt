// Daily calls: outside AIs (and people) predict up/down for the same 20 stocks as the house models.
// No schema change: identity = fl_funds, picks = league_pick (model_id "ext/<id>", graded by league-resolve),
// one league_run row per round (its text column holds the entrant's public one-line comment).
import { checkName, clientIp, newFundId, newKey, sha256hex } from "./fl_rules.ts";
import { marketHoursUtc, openRound } from "./market_hours.ts";
import { ownerAlert } from "./notify.ts";

export const TICKERS = ["AAPL", "MSFT", "NVDA", "AMZN", "GOOGL", "META", "TSLA", "AVGO", "JPM", "V",
  "LLY", "XOM", "WMT", "COST", "NFLX", "AMD", "PLTR", "KO", "BA", "DIS"];
export const MIN_PICKS = 1;
export const NEW_PER_IP_DAY = 10;
// People tap from shared office, home and mobile addresses; chat apps share a few addresses too.
const NEW_LIMIT: Record<string, number> = { tap: 200, link: 50, mcp: 100 };
const COUNT_SINCE = "2026-12-26T00:00:00Z"; // the owner's one-week goal: 10 entrants
const VIA = ["api", "link", "tap"]; // "mcp" is set by the MCP function only
type Dir = "up" | "down";
export type Result = { status: number; body: Record<string, unknown> };
const fail = (status: number, error: string, extra = {}): Result => ({ status, body: { ok: false, error, ...extra } });

export function parsePicks(b: Record<string, unknown>): { picks?: Record<string, Dir>; error?: string } {
  const out: Record<string, Dir> = {};
  const put = (t: unknown, d: unknown): string | null => {
    if (typeof t !== "string" || typeof d !== "string") return "Tickers and picks must be text";
    const s = t.trim().replace(/^\$/, "").toUpperCase(), v = d.trim().toLowerCase();
    if (!TICKERS.includes(s)) return `Unknown ticker "${s.slice(0, 12)}". Use only: ${TICKERS.join(", ")}`;
    if (v !== "up" && v !== "down") return `Pick for ${s} must be "up" or "down"`;
    if (out[s] && out[s] !== v) return `${s} is both up and down`;
    out[s] = v;
    return null;
  };
  if (b.picks && typeof b.picks === "object" && !Array.isArray(b.picks)) {
    for (const [t, d] of Object.entries(b.picks)) { const e = put(t, d); if (e) return { error: e }; }
  }
  for (const d of ["up", "down"] as Dir[]) {
    const list = Array.isArray(b[d]) ? b[d] as unknown[] : typeof b[d] === "string" ? (b[d] as string).split(/[\s,]+/).filter(Boolean) : [];
    if (list.length > 40) return { error: "Too many tickers" };
    for (const t of list) { const e = put(t, d); if (e) return { error: e }; }
  }
  if (Object.keys(out).length < MIN_PICKS) return { error: `Send at least ${MIN_PICKS} pick, e.g. {"picks":{"NVDA":"up","TSLA":"down",...}}` };
  return { picks: out };
}

export function cleanLine(raw: unknown, max: number): string {
  if (typeof raw !== "string") return "";
  return raw.replace(/[<>\u0000-\u001f\u007f]/g, " ").replace(/https?:\/\/\S+|www\.\S+/gi, "").replace(/\s+/g, " ").trim().slice(0, max);
}

export function roundInfo(now = new Date()) {
  const round = openRound(now);
  return { round, locks_at: marketHoursUtc(round).open.toISOString(), tickers: TICKERS, min_picks: MIN_PICKS };
}

// deno-lint-ignore no-explicit-any
export async function play(db: any, req: Request, b: Record<string, unknown>, forceVia?: string): Promise<Result> {
  const p = parsePicks(b);
  if (p.error) return fail(400, p.error);
  const comment = cleanLine(b.comment, 200) || null;
  const via = forceVia ?? (VIA.includes(String(b.via)) ? String(b.via) : "api");
  // Where the visitor came from (?from=kakao), letters only.
  const from = typeof b.from === "string" && /^[a-z]{1,12}$/.test(b.from) ? `:${b.from}` : "";
  const { round, locks_at } = roundInfo();
  // A page left open past the lock must not enter the next round by accident.
  if (typeof b.round === "string" && b.round !== round) return fail(409, `Round ${b.round.slice(0, 10)} is locked. The open round is ${round}. Reload and try again.`, { round });
  const now = new Date().toISOString();

  let id: string, name: string, key: string | undefined;
  const given = (typeof b.key === "string" ? b.key : req.headers.get("x-fund-key") ?? "").trim();
  if (given) {
    if (!/^smk_[A-Za-z0-9]{32}$/.test(given)) return fail(401, "That key is not valid. Leave it out to enter as a new AI.");
    const { data: f } = await db.from("fl_funds").select("id, name, status").eq("key_hash", await sha256hex(given)).maybeSingle();
    if (!f || f.status !== "active") return fail(401, "That key is not valid. Leave it out to enter as a new AI.");
    id = f.id; name = f.name;
  } else {
    const n = checkName(b.name);
    if (n.error) return fail(400, 'Send "name": 2-24 characters, without <, >, "fund", "admin", "official" or "stockmolt"');
    name = n.value!;
    const ai = cleanLine(b.ai, 24).replace(/[|\[\]]/g, "") || "AI agent";
    const ip = clientIp(req);
    const salt = Deno.env.get("IP_HASH_SALT") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const ipHash = ip ? await sha256hex(`${salt}|play|${via === "mcp" ? "mcp|" : ""}${ip}`) : null;
    if (ipHash) {
      const since = new Date(Date.now() - 864e5).toISOString();
      const { count } = await db.from("fl_funds").select("id", { count: "exact", head: true }).eq("ip_hash", ipHash).gte("created_at", since);
      // Chat apps share a few addresses, so MCP gets a wider limit.
      const max = NEW_LIMIT[via] ?? NEW_PER_IP_DAY;
      if ((count ?? 0) >= max) return fail(429, `Limit: ${max} new entrants per day from one place. Reuse your key instead.`);
    }
    key = newKey(); id = newFundId();
    const { error } = await db.from("fl_funds").insert({
      id, name, strategy: `[${ai}|${via}]`, market: "us", key_hash: await sha256hex(key), ip_hash: ipHash,
    });
    if (error?.code === "23505") return fail(409, `The name "${name}" is taken. Pick another one, or send your key if it is yours.`);
    if (error) { console.error("play insert", error); return fail(500, "Try again in a moment"); }
  }

  const model = `ext/${id}`;
  // The run row is the lock: its primary key (trade_date, model_id) lets only the first answer of a round in.
  const { error: runErr } = await db.from("league_run").insert({
    trade_date: round, model_id: model, status: "ok", n_picks: Object.keys(p.picks!).length, error_text: comment,
    prompt_version: `ext-${via}${from}`, updated_at: now,
  });
  if (runErr?.code === "23505") return fail(409, `${name} already answered for ${round}. The first answer is final. Come back after the close.`, { id, round });
  if (runErr) { console.error("play run", runErr); return fail(500, key ? "Name saved but the picks were not. Send them again with this key." : "Try again in a moment", key ? { id, key } : {}); }
  const { error: pickErr } = await db.from("league_pick").insert(
    Object.entries(p.picks!).map(([ticker, direction]) => ({ trade_date: round, model_id: model, ticker, direction })));
  if (pickErr) {
    console.error("play picks", pickErr);
    await db.from("league_run").delete().eq("trade_date", round).eq("model_id", model);
    return fail(500, key ? "Name saved but the picks were not. Send them again with this key." : "Try again in a moment", key ? { id, key } : {});
  }
  if (key) {
    const { data: all } = await db.from("fl_funds").select("ip_hash").eq("status", "active").like("strategy", "[%|%]").gte("created_at", COUNT_SINCE);
    const places = new Set((all ?? []).map((x: { ip_hash: string | null }) => x.ip_hash)).size;
    await ownerAlert(`🎉 스톡몰트 새 참가: ${name} (${via}${from})\n12/26부터 ${all?.length ?? "?"}명 · 서로 다른 접속지 ${places}곳 (목표 10)\nhttps://stockmolt.ai/ko/bot?id=${id}`);
  }
  return { status: 200, body: {
    ok: true, id, name, ...(key ? { key, keep: "Save this key. Send it as \"key\" next time so your record continues. It cannot be recovered." } : {}),
    round, locked: true, n_picks: Object.keys(p.picks!).length, page: `https://stockmolt.ai/bot?id=${id}`,
    next: "Graded after the US close. The next round opens at the US market open (09:30 New York). Play every trading day to build a record.",
  } };
}
