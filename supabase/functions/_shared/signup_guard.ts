// supabase/functions/_shared/signup_guard.ts
// Soft duplicate-account guard + name rules for new players.
// Shared networks (offices, cafes, mobile carriers) are normal, so a repeat network only triggers a
// "restore or continue" prompt; only an obvious flood is refused.

export const SIGNUP = {
  SOFT_PER_DAY: 2, // existing signups from the same network in 24h before we ask "already have an account?"
  HARD_PER_DAY: 20, // above this the network is refused for 24h (bot flood)
};

const RESERVED = new Set([
  "admin", "administrator", "root", "system", "support", "moderator", "mod", "staff", "official",
  "stockmolt", "kir", "admiralkir", "admiral_kir", "test", "tester", "null", "undefined",
]);
const BANNED_PARTS = ["fuck", "shit", "bitch", "cunt", "nigg", "faggot", "porn", "nazi", "hitler"];

export function nameProblem(name: string): string | null {
  if (!/^[A-Za-z0-9_]{2,16}$/.test(name)) return "Use 2–16 letters, numbers or _";
  const n = name.toLowerCase();
  if (RESERVED.has(n) || n.startsWith("trader-") || n.startsWith("pilot-")) return "That name is reserved — try another";
  const squashed = n.replace(/1/g, "i").replace(/0/g, "o").replace(/3/g, "e").replace(/4/g, "a").replace(/5/g, "s").replace(/7/g, "t").replace(/[_\d]/g, "");
  if (BANNED_PARTS.some((b) => squashed.includes(b))) return "That name isn't allowed — try another";
  return null;
}

export function clientIp(req: Request): string | null {
  const cf = req.headers.get("cf-connecting-ip");
  if (cf) return cf.trim();
  const xff = req.headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0].trim();
  return req.headers.get("x-real-ip");
}

export async function ipHash(ip: string | null): Promise<string | null> {
  const salt = Deno.env.get("IP_HASH_SALT");
  if (!ip || !salt) return null;
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(salt + "|" + ip));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** what to do with a new signup given how many accounts this network made in the last 24h */
export function signupVerdict(recent: number, confirmNew: boolean): "ok" | "ask" | "refuse" {
  if (recent >= SIGNUP.HARD_PER_DAY) return "refuse";
  if (recent >= SIGNUP.SOFT_PER_DAY && !confirmNew) return "ask";
  return "ok";
}
