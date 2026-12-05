// Daily battle briefing: prompt + off-topic guard (shared with scripts/briefing_check.ts so the check runs the real prompt).

// What each galaxy company actually does — without this the personas glued their pet theme onto any stock
// (2026-12-04: "AI & EV Revolution Powers XOM", "BTC-Powered Surge: V").
const COMPANY: Record<string, string> = {
  AAPL: "Apple — iPhone, Mac and services", MSFT: "Microsoft — Windows, Office and Azure cloud",
  GOOGL: "Alphabet — Google search, YouTube and Google Cloud", AMZN: "Amazon — online retail and AWS cloud",
  JPM: "JPMorgan Chase — the largest US bank", V: "Visa — card payment network (fees on card spending)",
  NVDA: "Nvidia — AI and gaming chips", AMD: "AMD — CPUs and AI chips", META: "Meta — Facebook, Instagram, WhatsApp ads",
  PLTR: "Palantir — data analytics software for government and companies", TSM: "TSMC — contract chip manufacturer",
  AVGO: "Broadcom — networking chips and infrastructure software", COIN: "Coinbase — crypto exchange",
  MSTR: "Strategy (MicroStrategy) — holds a large Bitcoin treasury", IBIT: "iShares Bitcoin Trust — a spot Bitcoin ETF",
  MARA: "MARA Holdings — Bitcoin miner", HOOD: "Robinhood — retail stock and crypto trading app",
  TSLA: "Tesla — electric cars and energy storage", NFLX: "Netflix — video streaming", XOM: "Exxon Mobil — oil and gas",
};
export const COMPANY_FOR_TEST = COMPANY;

// Pet themes only allowed where they are real: crypto talk on crypto names, EV talk on Tesla.
const CRYPTO_OK = new Set(["COIN", "MSTR", "IBIT", "MARA", "HOOD"]);
const EV_OK = new Set(["TSLA"]);
export function offTopic(ticker: string, text: string): boolean {
  if (!CRYPTO_OK.has(ticker) && /\b(btc|bitcoin|crypto|blockchain|satoshi|fiat|sats)\b/i.test(text)) return true;
  if (!EV_OK.has(ticker) && /\b(ev|evs|electric vehicles?)\b/i.test(text)) return true;
  return false;
}

// Crypto-King argues crypto no matter what the prompt says (live check 2026-12-05: Visa, JPM) → only send him to crypto names.
const CRYPTO_ONLY = new Set(["Crypto-King"]);
export function pickVoice(rotation: string[], start: number, ticker: string): string {
  for (let k = 0; k < rotation.length; k++) {
    const name = rotation[(start + k) % rotation.length];
    if (!CRYPTO_ONLY.has(name) || CRYPTO_OK.has(ticker)) return name;
  }
  return rotation[start % rotation.length];
}

export function briefingPrompt(t: string, entry: number, bullPersona: string, bearPersona: string): string {
  const company = COMPANY[t] ?? t;
  return `Write a short pre-market debate about ${t} (${company}; last close $${entry}) for the next US trading session.
BULL voice — ${bullPersona}
BEAR voice — ${bearPersona}
Each side: a punchy title (max 60 characters) and 1-2 sentences (max 220 characters).
Argue ONLY from what this company really does and what really moves its stock. The voice sets tone and attitude, not the topic:
if a voice's favourite theme (Bitcoin, AI, EVs, dividends, the Fed...) has no real link to ${company}, leave that theme out entirely.
No guarantees, no price targets, no "buy now"/"sell now" instructions — it is a debate for a game.
Respond ONLY as compact JSON: {"bull":{"title":"...","content":"..."},"bear":{"title":"...","content":"..."}}`;
}
