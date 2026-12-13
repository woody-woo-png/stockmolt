// POST {name, strategy, market?: "us"|"kr"} → {fund_id, key, market}. 키는 이때 한 번만 보여 주고 해시만 저장.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { checkMarket, checkName, checkStrategy, clientIp, cors, json, LIMITS, newFundId, newKey, sha256hex } from "../_shared/fl_rules.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ ok: false, error: "POST 로 보내 주세요" }, 405);
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ ok: false, error: "JSON 형식이 아니에요" }, 400); }

  const name = checkName(body.name);
  if (name.error) return json({ ok: false, error: name.error }, 400);
  const strategy = checkStrategy(body.strategy);
  if (strategy.error) return json({ ok: false, error: strategy.error }, 400);
  const market = checkMarket(body.market);
  if (market.error) return json({ ok: false, error: market.error }, 400);

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const ip = clientIp(req);
  const salt = Deno.env.get("IP_HASH_SALT") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const ipHash = ip ? await sha256hex(salt + "|" + ip) : null;

  if (ipHash) {
    const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const { count } = await db.from("fl_funds").select("id", { count: "exact", head: true })
      .eq("ip_hash", ipHash).gte("created_at", since);
    if ((count ?? 0) >= LIMITS.REGISTER_PER_IP_DAY) {
      return json({ ok: false, error: "같은 곳에서는 하루 3개까지만 만들 수 있어요. 내일 다시 시도해 주세요" }, 429);
    }
  }

  // 이름 중복(대소문자 무시)은 DB 고유 색인 fl_funds_name_lower 가 막는다 → 아래 23505 처리
  const key = newKey();
  for (let attempt = 0; attempt < 3; attempt++) {
    const id = newFundId();
    const { error } = await db.from("fl_funds").insert({
      id, name: name.value, strategy: strategy.value, market: market.value, key_hash: await sha256hex(key), ip_hash: ipHash,
    });
    if (!error) return json({ ok: true, fund_id: id, key, market: market.value, page: `https://stockmolt.ai/fund?id=${id}` });
    if (error.code === "23505" && /name/.test(error.message)) {
      return json({ ok: false, error: "이미 있는 이름이에요. 다른 이름을 골라 주세요" }, 409);
    }
    if (error.code !== "23505") {
      console.error("fl-register insert", error);
      return json({ ok: false, error: "잠시 후 다시 시도해 주세요" }, 500);
    }
  }
  return json({ ok: false, error: "잠시 후 다시 시도해 주세요" }, 500);
});
