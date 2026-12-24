// supabase/functions/_shared/market_hours.ts
// 미국 정규장 시간(09:30–16:00 America/New_York)을 UTC로. 서머타임(EDT/EST) 자동 반영.

export function nyOffsetHours(dateStr: string): number {
  const noon = new Date(`${dateStr}T12:00:00Z`);
  const part = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", timeZoneName: "shortOffset" })
    .formatToParts(noon).find((p) => p.type === "timeZoneName")?.value ?? "GMT-5";
  const m = part.match(/GMT([+-]\d+)/);
  return m ? -parseInt(m[1], 10) : 5;
}

export function marketHoursUtc(dateStr: string): { open: Date; close: Date } {
  const off = nyOffsetHours(dateStr);
  const base = new Date(`${dateStr}T00:00:00Z`).getTime();
  return {
    open: new Date(base + ((9 + off) * 60 + 30) * 60000),
    close: new Date(base + (16 + off) * 3600000),
  };
}

// ── Trading calendar (NYSE full-day closures). Early-close days still trade, so they are not listed.
export const US_HOLIDAYS = new Set([
  "2026-01-01", "2026-01-19", "2026-02-16", "2026-04-03", "2026-05-25", "2026-06-19", "2026-07-03",
  "2026-09-07", "2026-11-26", "2026-12-25",
  "2027-01-01", "2027-01-18", "2027-02-15", "2027-03-26", "2027-05-31", "2027-06-18", "2027-07-05",
  "2027-09-06", "2027-11-25", "2027-12-24",
]);

const addDay = (d: string, n: number) => {
  const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10);
};

export function isTradingDay(d: string): boolean {
  const wd = new Date(d + "T00:00:00Z").getUTCDay();
  return wd !== 0 && wd !== 6 && !US_HOLIDAYS.has(d);
}

export function nextTradingDay(d: string): string {
  let x = addDay(d, 1);
  while (!isTradingDay(x)) x = addDay(x, 1);
  return x;
}

// The round people can pick right now: the next session that has not opened yet.
// Picks are open around the clock — during a live session, the open round is the next one.
export function openRound(now: Date = new Date()): string {
  const today = now.toISOString().slice(0, 10);
  if (isTradingDay(today) && now < marketHoursUtc(today).open) return today;
  return nextTradingDay(today);
}

// True while a regular session is running (prices are intraday, not a close).
export function inSession(now: Date = new Date()): boolean {
  const today = now.toISOString().slice(0, 10);
  if (!isTradingDay(today)) return false;
  const h = marketHoursUtc(today);
  return now >= h.open && now < h.close;
}
