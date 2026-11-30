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
