-- supabase/migrations/007_sector_war.sql
-- Sector War: 3 factions fight over a star map where each system = one ticker.
-- Idempotent — safe to re-run. Run in Supabase SQL Editor.
-- Writes are service-role (Edge Functions) only. anon may read the map + control snapshots.

-- 1) factions
CREATE TABLE IF NOT EXISTS war_factions (
  id      text PRIMARY KEY,           -- 'empire' | 'cartel' | 'ai'
  name    text NOT NULL,
  color   text NOT NULL,
  is_npc  boolean NOT NULL DEFAULT false,
  sort    int NOT NULL DEFAULT 0
);
INSERT INTO war_factions (id, name, color, is_npc, sort) VALUES
  ('empire', 'Wall Street Empire', '#4f8cff', false, 1),
  ('cartel', 'Crypto Cartel',      '#ff8a3d', false, 2),
  ('ai',     'AI Collective',      '#b06bff', true,  3)
ON CONFLICT (id) DO NOTHING;

-- 2) systems (map is data: add a row to add a system)
CREATE TABLE IF NOT EXISTS war_systems (
  ticker        text PRIMARY KEY,
  x             int NOT NULL,
  y             int NOT NULL,
  cap_tier      int NOT NULL DEFAULT 2 CHECK (cap_tier BETWEEN 1 AND 4),
  home_faction  text REFERENCES war_factions(id),   -- NULL = neutral
  active        boolean NOT NULL DEFAULT true
);
INSERT INTO war_systems (ticker, x, y, cap_tier, home_faction) VALUES
  ('AAPL', 230, 270, 4, 'empire'), ('MSFT', 340, 185, 4, 'empire'), ('GOOGL', 300, 400, 3, 'empire'),
  ('AMZN', 455, 300, 3, 'empire'), ('JPM',  175, 500, 2, 'empire'), ('V',     330, 590, 2, 'empire'),
  ('NVDA', 650, 390, 4, 'ai'),     ('AMD',  560, 540, 2, 'ai'),     ('META',  700, 215, 3, 'ai'),
  ('PLTR', 780, 560, 2, 'ai'),     ('TSM',  840, 360, 3, 'ai'),     ('AVGO',  880, 110, 3, 'ai'),
  ('COIN', 990, 200, 2, 'cartel'), ('MSTR', 960, 430, 1, 'cartel'), ('IBIT', 1130, 290, 3, 'cartel'),
  ('MARA', 1060, 590, 1, 'cartel'),('HOOD', 1190, 460, 2, 'cartel'),
  ('TSLA', 530, 135, 3, NULL),     ('NFLX', 880, 690, 2, NULL),     ('XOM',   460, 680, 2, NULL)
ON CONFLICT (ticker) DO NOTHING;

-- 3) lanes (undirected; store a < b)
CREATE TABLE IF NOT EXISTS war_lanes (
  a text NOT NULL REFERENCES war_systems(ticker),
  b text NOT NULL REFERENCES war_systems(ticker),
  PRIMARY KEY (a, b),
  CHECK (a < b)
);
INSERT INTO war_lanes (a, b) VALUES
  ('AAPL','MSFT'),('AAPL','GOOGL'),('AAPL','AMZN'),('AMZN','MSFT'),('GOOGL','JPM'),('JPM','V'),('GOOGL','V'),
  ('AMZN','GOOGL'),('MSFT','TSLA'),('META','TSLA'),('AMZN','NVDA'),('V','XOM'),('AMD','XOM'),('AMD','NVDA'),
  ('META','NVDA'),('NVDA','TSM'),('AMD','PLTR'),('PLTR','TSM'),('NFLX','PLTR'),('AVGO','META'),('AVGO','COIN'),
  ('MSTR','TSM'),('COIN','IBIT'),('COIN','MSTR'),('HOOD','IBIT'),('HOOD','MSTR'),('MARA','MSTR'),('HOOD','MARA'),
  ('MARA','NFLX')
ON CONFLICT DO NOTHING;

-- 4) weekly control snapshots (one row per system per finalized week) — timelapse source
CREATE TABLE IF NOT EXISTS war_control (
  season_no           int  NOT NULL,
  week_start          date NOT NULL,           -- Monday (UTC) of the war week
  ticker              text NOT NULL REFERENCES war_systems(ticker),
  owner               text REFERENCES war_factions(id),   -- NULL = neutral
  prev_owner          text REFERENCES war_factions(id),
  governor_player_id  uuid REFERENCES players(id) ON DELETE SET NULL,
  totals              jsonb NOT NULL DEFAULT '{}'::jsonb, -- {faction: power} after multipliers
  finalized_at        timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (season_no, week_start, ticker)
);

-- 5) power ledger (every contribution; rules can be recomputed from this)
CREATE TABLE IF NOT EXISTS war_power_ledger (
  id          bigserial PRIMARY KEY,
  trade_date  date NOT NULL,
  week_start  date NOT NULL,
  ticker      text NOT NULL,
  faction     text NOT NULL REFERENCES war_factions(id),
  player_id   uuid REFERENCES players(id) ON DELETE CASCADE,
  agent_id    uuid REFERENCES agents(id) ON DELETE CASCADE,
  base        int NOT NULL,
  mult        numeric NOT NULL DEFAULT 1,
  power       int NOT NULL,
  reason      text NOT NULL DEFAULT 'pick',
  created_at  timestamptz NOT NULL DEFAULT now(),
  CHECK ((player_id IS NULL) <> (agent_id IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS war_ledger_player_uniq ON war_power_ledger (trade_date, ticker, player_id) WHERE player_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS war_ledger_agent_uniq  ON war_power_ledger (trade_date, ticker, agent_id)  WHERE agent_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS war_ledger_week_idx ON war_power_ledger (week_start);

-- 6) players: faction membership + recruiter
ALTER TABLE players ADD COLUMN IF NOT EXISTS faction text REFERENCES war_factions(id);
ALTER TABLE players ADD COLUMN IF NOT EXISTS faction_joined_at timestamptz;
ALTER TABLE players ADD COLUMN IF NOT EXISTS recruited_by uuid REFERENCES players(id) ON DELETE SET NULL;

-- 7) RLS: map + snapshots readable by anon; ledger service-role only
ALTER TABLE war_factions     ENABLE ROW LEVEL SECURITY;
ALTER TABLE war_systems      ENABLE ROW LEVEL SECURITY;
ALTER TABLE war_lanes        ENABLE ROW LEVEL SECURITY;
ALTER TABLE war_control      ENABLE ROW LEVEL SECURITY;
ALTER TABLE war_power_ledger ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS war_factions_read ON war_factions;
CREATE POLICY war_factions_read ON war_factions FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS war_systems_read ON war_systems;
CREATE POLICY war_systems_read ON war_systems FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS war_lanes_read ON war_lanes;
CREATE POLICY war_lanes_read ON war_lanes FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS war_control_read ON war_control;
CREATE POLICY war_control_read ON war_control FOR SELECT TO anon, authenticated USING (true);

-- 8) verify (expected: 3 / 20 / 29)
SELECT (SELECT count(*) FROM war_factions) AS factions,
       (SELECT count(*) FROM war_systems)  AS systems,
       (SELECT count(*) FROM war_lanes)    AS lanes;
