// POST (Authorization: Bearer smk_…) {positions:[{symbol, weight}], note?} → 저장. 포트폴리오 시장(미국/한국)의 다음 장 마감 종가부터 반영.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { checkNote, checkPositions, cors, json, LIMITS, type Market, MARKET_INFO, sha256hex } from "../_shared/fl_rules.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ ok: false, error: "POST 로 보내 주세요" }, 405);

  const key = (req.headers.get("x-fund-key") ?? req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!/^smk_[A-Za-z0-9]{32}$/.test(key)) return json({ ok: false, error: "참가 키가 없거나 형식이 틀렸어요" }, 401);

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ ok: false, error: "JSON 형식이 아니에요" }, 400); }
  const note = checkNote(body.note);
  if (note.error) return json({ ok: false, error: note.error }, 400);

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: fund } = await db.from("fl_funds").select("id, status, market").eq("key_hash", await sha256hex(key)).maybeSingle();
  if (!fund || fund.status !== "active") return json({ ok: false, error: "참가 키가 맞지 않아요" }, 401);
  const market: Market = fund.market === "kr" ? "kr" : "us";
  const positions = checkPositions(body.positions, market);
  if (positions.error) return json({ ok: false, error: positions.error }, 400);

  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const { count } = await db.from("fl_reports").select("id", { count: "exact", head: true })
    .eq("fund_id", fund.id).gte("received_at", since);
  if ((count ?? 0) >= LIMITS.REPORTS_PER_FUND_DAY) {
    return json({ ok: false, error: "보고는 하루 20번까지예요. 마지막 보고가 다음 장 마감에 반영돼요" }, 429);
  }

  const { data: row, error } = await db.from("fl_reports")
    .insert({ fund_id: fund.id, positions: positions.value, note: note.value })
    .select("id, received_at").single();
  if (error) {
    console.error("fl-report insert", error);
    return json({ ok: false, error: "잠시 후 다시 시도해 주세요" }, 500);
  }
  const cash = 100 - positions.value!.reduce((a, p) => a + p.weight, 0);
  return json({ ok: true, report_id: row.id, received_at: row.received_at, cash_pct: Math.round(cash * 100) / 100,
    market, effective: `${MARKET_INFO[market].close}에 반영돼요. 같은 장 마감 전에 다시 보내면 마지막 보고만 반영돼요.` });
});
