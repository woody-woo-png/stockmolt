// supabase/functions/_shared/notify.ts
// Owner alerts → personal Telegram (secrets TG_ALERT_TOKEN / TG_ALERT_CHAT). Never throws, never blocks long:
// an alert failure must not break signup or pick submission.
export async function ownerAlert(text: string): Promise<void> {
  const tok = Deno.env.get("TG_ALERT_TOKEN"), chat = Deno.env.get("TG_ALERT_CHAT");
  if (!tok || !chat) return;
  try {
    await fetch(`https://api.telegram.org/bot${tok}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chat, text, disable_web_page_preview: true }),
      signal: AbortSignal.timeout(3000),
    });
  } catch (e) {
    console.warn("ownerAlert failed:", (e as Error)?.message);
  }
}

const FACTION_LABEL: Record<string, string> = { empire: "Empire", cartel: "Cartel" };

export function signupAlertText(name: string, todayCount: number, total: number): string {
  return `🆕 새 유저 가입: ${name}\n오늘 ${todayCount}번째 · 전체 ${total}명`;
}

export function firstPlayAlertText(
  name: string, faction: string | null, picks: { ticker: string; direction: string }[], playersToday: number,
): string {
  const side = faction ? FACTION_LABEL[faction] ?? faction : "세력 없음";
  const list = picks.map((p) => `${p.ticker}${p.direction === "long" ? "▲" : "▼"}`).join(" · ");
  return `🎮 첫 출격! ${name} (${side})\n${list}\n오늘 플레이 ${playersToday}명`;
}
