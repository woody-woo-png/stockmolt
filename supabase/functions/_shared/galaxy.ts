// supabase/functions/_shared/galaxy.ts
// Humanity vs AI galaxy (Daily). Pure rules — no DB. Ownership is a fold over finished rounds, so no table is needed.
// Keep three() identical to daily.js (same 3 stocks for everyone in a round).
export type Side = "h" | "a" | null;
export type Dir = "long" | "short";

export const GALAXY = { START: "2026-12-03" }; // first round with a real (non-random) AI
// An AI mercenary (a claimed outside agent) counts as half a human vote, so bots can help but never outvote people.
export const MERC_WEIGHT = 0.5;

export function three(date: string, tickers: string[]): string[] {
  const rows = [...tickers].sort();
  let seed = parseInt(date.replace(/-/g, ""), 10) % 2147483647 || 1;
  for (let i = rows.length - 1; i > 0; i--) {
    seed = seed * 16807 % 2147483647;
    const j = seed % (i + 1);
    [rows[i], rows[j]] = [rows[j], rows[i]];
  }
  return rows.slice(0, 3);
}

// Season start: Wall Street + crypto homes = Humanity, the AI's home = AI, unclaimed = neutral
export function initialOwner(home: string | null): Side {
  return home === "ai" ? "a" : home ? "h" : null;
}

// Humanity's call on a planet = majority of human calls; a tie or no calls = undefended
export function humanCall(longs: number, shorts: number): Dir | null {
  return longs > shorts ? "long" : shorts > longs ? "short" : null;
}

export function right(dir: Dir | null, movePct: number | null): boolean | null {
  if (!dir || movePct == null) return null;
  return (dir === "long" ? movePct : -movePct) > 0;
}

// The planet goes to whoever was right while the other side was not. Both right / both wrong → no change.
// Undefended planets fall to the AI when it is right — the AI advances while humans sleep.
export function battle(owner: Side, human: boolean | null, ai: boolean | null): Side {
  if (human === true && ai !== true) return "h";
  if (ai === true && human !== true) return "a";
  return owner;
}
