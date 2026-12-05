// scripts/league_dry_run.ts — run one league round against live providers, print results, write nothing.
// deno run --allow-net --allow-env --env-file=../stockmolt/.env scripts/league_dry_run.ts
import { openRound } from "../supabase/functions/_shared/market_hours.ts";
import { gatherInputs, runRound } from "../supabase/functions/_shared/league_run.ts";

const date = openRound();
const inputs = await gatherInputs(date);
console.log(`trade_date ${date} · priced ${inputs.rows.length}/20 · missing ${inputs.missing.join(",") || "-"}`);
const results = await runRound(date, inputs);
for (const r of results) {
  const v = Object.values(r.calls);
  const ups = v.filter((x) => x === "up").length;
  console.log(`${r.model_id.padEnd(42)} ${r.status.padEnd(11)} n=${String(v.length).padStart(2)} up=${String(ups).padStart(2)} ${String(r.latency_ms).padStart(6)}ms ${r.error_text ? "| " + r.error_text.slice(0, 80).replace(/\n/g, " ") : ""}`);
}
