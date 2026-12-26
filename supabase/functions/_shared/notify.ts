// Owner alert to Telegram (secrets TG_ALERT_TOKEN / TG_ALERT_CHAT). Never throws: a failed alert must not break an entry.
export async function ownerAlert(text: string): Promise<void> {
  const tok = Deno.env.get("TG_ALERT_TOKEN"), chat = Deno.env.get("TG_ALERT_CHAT");
  if (!tok || !chat) return;
  try {
    await fetch(`https://api.telegram.org/bot${tok}/sendMessage`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chat, text, disable_web_page_preview: true }), signal: AbortSignal.timeout(3000),
    });
  } catch (_) { console.warn("ownerAlert failed"); }
}
