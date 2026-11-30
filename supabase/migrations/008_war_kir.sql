-- supabase/migrations/008_war_kir.sql
-- Admiral Kir: daily % performance of the real-money AI fund vs a same-cash VOO benchmark.
-- Percentages / ratios only — NO dollar amounts, NO account data. Idempotent. Run in SQL Editor.
CREATE TABLE IF NOT EXISTS war_kir_daily (
  session         date PRIMARY KEY,            -- US trading session
  ratio           numeric NOT NULL,            -- fund value ÷ VOO benchmark value (same contributions)
  fund_ret_pct    numeric,                     -- fund return since start (%)
  bench_ret_pct   numeric,                     -- VOO benchmark return since start (%)
  holdings        jsonb,                       -- {symbol: weight_pct} (latest rows only)
  updated_at      timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE war_kir_daily ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS war_kir_read ON war_kir_daily;
CREATE POLICY war_kir_read ON war_kir_daily FOR SELECT TO anon, authenticated USING (true);

SELECT count(*) AS kir_rows FROM war_kir_daily;   -- expected right after creation: 0
