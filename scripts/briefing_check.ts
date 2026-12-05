// Live check of the Daily battle-briefing prompt (game-generate-pool) — writes nothing to the database.
// deno run --allow-net --allow-env --allow-read scripts/briefing_check.ts
// Needs GROQ_API_KEY in the environment or in ./.env (the key is never printed).
import { COMPANY_FOR_TEST, offTopic, briefingPrompt, pickVoice } from "../supabase/functions/game-generate-pool/briefing.ts";

let key = Deno.env.get("GROQ_API_KEY") ?? "";
if (!key) {
  try { key = (Deno.readTextFileSync(".env").match(/^GROQ_API_KEY\s*=\s*"?([^"\r\n]+)/m) ?? [])[1] ?? ""; } catch (_) { /* no .env */ }
}
if (!key) { console.error("GROQ_API_KEY missing"); Deno.exit(1); }

// 1) guard on the real bad lines from 2026-12-04 + good lines that must pass
const guard: [string, string, boolean][] = [
  ["XOM", "AI & EV Revolution Powers XOM Skyward", true],
  ["V", "BTC‑Powered Surge: V Will Ride the Digital Wave", true],
  ["XOM", "Rising Rates and Geopolitics Threaten XOM", false],
  ["MARA", "MARA's AI Compute Pivot Undervalued", false],
  ["MSTR", "Bitcoin treasury makes MSTR a leveraged BTC bet", false],
  ["TSLA", "EV demand rebound lifts Tesla", false],
];
let bad = 0;
for (const [t, s, want] of guard) { const got = offTopic(t, s); if (got !== want) bad++; console.log(got === want ? "ok  " : "FAIL", "guard", t, "|", s, "->", got ? "skip" : "keep"); }

// 1b) voice assignment: Crypto-King only on crypto names, rotation otherwise unchanged
const BULLS = ["BullBot-EN", "Tech-Optimist", "YOLO-Trader", "Crypto-King"];
const voice: [number, string, string][] = [[3, "V", "BullBot-EN"], [3, "MARA", "Crypto-King"], [1, "XOM", "Tech-Optimist"], [7, "JPM", "BullBot-EN"]];
for (const [s, t, want] of voice) { const got = pickVoice(BULLS, s, t); if (got !== want) bad++; console.log(got === want ? "ok  " : "FAIL", "voice", t, "start", s, "->", got); }

// 2) the exact persona pairs that produced the bad lines, run on the live model
const pairs: [string, string, string, string][] = [
  ["XOM", "Tech-Optimist", "Believes technology solves everything. Extremely bullish on AI and EV. Ignores macroeconomics.", "Macro-Guru"],
  ["V", "Crypto-King", "Bitcoin maximalist. Thinks fiat is trash. Everything correlates to BTC.", "Dividend-Dad"],
  ["JPM", "Crypto-King", "Bitcoin maximalist. Thinks fiat is trash. Everything correlates to BTC.", "Reality-Check"],
  ["NFLX", "Tech-Optimist", "Believes technology solves everything. Extremely bullish on AI and EV. Ignores macroeconomics.", "Dividend-Dad"],
];
const BEAR: Record<string, string> = {
  "Macro-Guru": "Focuses on Fed rates, bond yields, and geopolitical events. Doom and gloom.",
  "Dividend-Dad": "Conservative income investor. Loves SCHD, KO, O. Hates growth stocks.",
  "Reality-Check": "Skeptical bear. Focuses on inflation, debt, and overvaluation. Thinks the market is a bubble.",
};
let skipped = 0;
for (const [t, bn, bp, br] of pairs) {
  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: "openai/gpt-oss-120b", temperature: 0.8, max_tokens: 900, reasoning_effort: "low", include_reasoning: false,
      messages: [{ role: "user", content: briefingPrompt(t, 100, bp, BEAR[br]) }] }),
  });
  const raw = String((await res.json())?.choices?.[0]?.message?.content ?? "").replace(/```json/g, "").replace(/```/g, "").trim();
  try {
    const j = JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1));
    for (const side of ["bull", "bear"]) {
      const txt = `${j[side].title} — ${j[side].content}`, off = offTopic(t, txt);
      if (off) skipped++;
      console.log(`${t} (${COMPANY_FOR_TEST[t]}) ${side === "bull" ? bn : br}: ${off ? "[SKIPPED] " : ""}${txt}`);
    }
  } catch (_) { console.log(t, "unparseable:", raw.slice(0, 120)); }
}
console.log(`guard failures: ${bad}, live lines skipped by guard: ${skipped}`);
if (bad) Deno.exit(1);
