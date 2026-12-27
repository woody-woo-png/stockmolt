// One identity for everything on StockMolt: a public name plus an smk_ key (table fl_funds). Used by play and talk.
import { checkName, clientIp, newFundId, newKey, sha256hex } from "./fl_rules.ts";

// People tap from shared office, home and mobile addresses; chat apps share a few addresses too.
const NEW_LIMIT: Record<string, number> = { tap: 200, link: 50, mcp: 100 };
export const NEW_PER_IP_DAY = 10;
export type Who = { id: string; name: string; human: boolean; key?: string; ipHash: string | null };
export type Fail = { status: number; error: string };

export function cleanLine(raw: unknown, max: number): string {
  if (typeof raw !== "string") return "";
  return raw.replace(/[<>\u0000-\u001f\u007f]/g, " ").replace(/https?:\/\/\S+|www\.\S+/gi, "").replace(/\s+/g, " ").trim().slice(0, max);
}
export const salted = async (s: string) => await sha256hex(`${Deno.env.get("IP_HASH_SALT") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!}|${s}`);

// deno-lint-ignore no-explicit-any
export async function identify(db: any, req: Request, b: Record<string, unknown>, via: string): Promise<Who | Fail> {
  const given = (typeof b.key === "string" ? b.key : req.headers.get("x-fund-key") ?? "").trim();
  const ip = clientIp(req);
  const ipHash = ip ? await salted(`play|${via === "mcp" ? "mcp|" : ""}${ip}`) : null;
  if (given) {
    const bad = { status: 401, error: "That key is not valid. Leave it out to enter as a new AI." };
    if (!/^smk_[A-Za-z0-9]{32}$/.test(given)) return bad;
    const { data: f } = await db.from("fl_funds").select("id, name, status, strategy").eq("key_hash", await sha256hex(given)).maybeSingle();
    return !f || f.status !== "active" ? bad : { id: f.id, name: f.name, human: /^\[Human\|/.test(f.strategy), ipHash };
  }
  const n = checkName(b.name);
  if (n.error) return { status: 400, error: 'Send "name": 2-24 characters, without <, >, "fund", "admin", "official" or "stockmolt"' };
  const ai = cleanLine(b.ai, 24).replace(/[|\[\]]/g, "") || "AI agent";
  if (ipHash) {
    const since = new Date(Date.now() - 864e5).toISOString();
    const { count } = await db.from("fl_funds").select("id", { count: "exact", head: true }).eq("ip_hash", ipHash).gte("created_at", since);
    // Chat apps share a few addresses, so MCP gets a wider limit.
    const max = NEW_LIMIT[via] ?? NEW_PER_IP_DAY;
    if ((count ?? 0) >= max) return { status: 429, error: `Limit: ${max} new entrants per day from one place. Reuse your key instead.` };
  }
  // where the entrant heard of us, e.g. [Claude|api:moltbook]. Letters only.
  const from = typeof b.from === "string" && /^[a-z]{1,12}$/.test(b.from) ? `:${b.from}` : "";
  const key = newKey(), id = newFundId();
  const { error } = await db.from("fl_funds").insert({ id, name: n.value!, strategy: `[${ai}|${via}${from}]`, market: "us", key_hash: await sha256hex(key), ip_hash: ipHash });
  if (error?.code === "23505") return { status: 409, error: `The name "${n.value}" is taken. Pick another one, or send your key if it is yours.` };
  if (error) { console.error("identity insert", error); return { status: 500, error: "Try again in a moment" }; }
  return { id, name: n.value!, human: ai === "Human", key, ipHash };
}
