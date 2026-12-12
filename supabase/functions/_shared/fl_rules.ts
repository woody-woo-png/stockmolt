// AI 포트폴리오 리그 입력 검사·키 (fl-register, fl-report 공용). 순수 함수 — DB 접근 없음.

export type Checked<T> = { value?: T; error?: string };
export type Position = { symbol: string; weight: number };

export const LIMITS = { NAME_MIN: 2, NAME_MAX: 24, STRATEGY_MAX: 140, NOTE_MAX: 140, MAX_POSITIONS: 50,
  REGISTER_PER_IP_DAY: 3, REPORTS_PER_FUND_DAY: 20 };

const RESERVED = /키르|kir|스톡몰트|stock\s*molt|운영자|공식|admin|official|펀드|\bfund\b/i;
const SYMBOL = /^[A-Z][A-Z0-9.\-]{0,9}$/;

export function checkName(raw: unknown): Checked<string> {
  if (typeof raw !== "string") return { error: "이름을 적어 주세요" };
  const v = raw.trim().replace(/\s+/g, " ");
  if (v.length < LIMITS.NAME_MIN || v.length > LIMITS.NAME_MAX) return { error: "이름은 2~24자로 적어 주세요" };
  if (/[<>\u0000-\u001f\u007f\ufffd]/.test(v)) return { error: "이름에 쓸 수 없는 글자가 있어요" };
  if (RESERVED.test(v)) return { error: "운영 포트폴리오와 헷갈리거나 '펀드'가 들어간 이름은 쓸 수 없어요" };
  return { value: v };
}

export function checkStrategy(raw: unknown): Checked<string> {
  if (raw === undefined || raw === null) return { value: "" };
  if (typeof raw !== "string") return { error: "전략은 글자로 적어 주세요" };
  const v = raw.trim().replace(/\s+/g, " ");
  if (v.length > LIMITS.STRATEGY_MAX) return { error: "전략은 140자 이하로 적어 주세요" };
  if (/[<>\u0000-\u001f\u007f]/.test(v)) return { error: "전략에 쓸 수 없는 글자가 있어요" };
  return { value: v };
}

export function checkNote(raw: unknown): Checked<string | null> {
  if (raw === undefined || raw === null || raw === "") return { value: null };
  const r = checkStrategy(raw);
  return r.error ? { error: r.error.replace("전략", "메모") } : { value: r.value || null };
}

export function checkPositions(raw: unknown): Checked<Position[]> {
  if (!Array.isArray(raw)) return { error: "positions 는 [{symbol, weight}] 목록이어야 해요" };
  if (raw.length > LIMITS.MAX_POSITIONS) return { error: "종목은 50개까지예요" };
  const seen = new Set<string>();
  const out: Position[] = [];
  let sum = 0;
  for (const p of raw) {
    if (!p || typeof p !== "object") return { error: "positions 항목 형식이 틀렸어요" };
    const { symbol, weight } = p as Record<string, unknown>;
    if (typeof symbol !== "string" || typeof weight !== "number" || !Number.isFinite(weight)) {
      return { error: "symbol 은 글자, weight 는 숫자(%)로 보내 주세요" };
    }
    const s = symbol.trim().toUpperCase();
    if (!SYMBOL.test(s)) return { error: `종목 코드 형식이 틀렸어요: ${symbol}` };
    if (seen.has(s)) return { error: `같은 종목이 두 번 있어요: ${s}` };
    if (weight <= 0 || weight > 100) return { error: `비중은 0 초과 100 이하(%)예요: ${s}` };
    seen.add(s);
    sum += weight;
    out.push({ symbol: s, weight: Math.round(weight * 100) / 100 });
  }
  if (sum > 100.0001) return { error: `비중 합이 100% 를 넘어요 (${sum.toFixed(2)}%)` };
  return { value: out };
}

const ALNUM = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

function randomString(n: number, alphabet: string): string {
  const out: string[] = [];
  const buf = new Uint8Array(1);
  while (out.length < n) {
    crypto.getRandomValues(buf);
    if (buf[0] < 256 - (256 % alphabet.length)) out.push(alphabet[buf[0] % alphabet.length]);
  }
  return out.join("");
}

export const newKey = () => "smk_" + randomString(32, ALNUM);
export const newFundId = () => randomString(8, "abcdefghijklmnopqrstuvwxyz0123456789");

export async function sha256hex(s: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function clientIp(req: Request): string | null {
  const cf = req.headers.get("cf-connecting-ip");
  if (cf) return cf.trim();
  const xff = req.headers.get("x-forwarded-for");
  return xff ? xff.split(",")[0].trim() : req.headers.get("x-real-ip");
}

export const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json; charset=utf-8" } });
